"""PMTiles archive of a built revision: read back with `pmtiles.reader` (round trip)."""

from __future__ import annotations

import gzip
import uuid
from pathlib import Path
from typing import Any

import psycopg
from pmtiles.reader import MmapSource, Reader, all_tiles
from pmtiles.tile import Compression, TileType

from cad_worker.adapters.postgres_revision_repo import PostgresRevisionRepository
from cad_worker.adapters.storage import FsStorage
from cad_worker.application.build_revision import BuildDeps, run_build
from tests.support.revisions import queue_revision, seed_processed_file


def test_archive_round_trips_with_network_and_background_layers(
    db: psycopg.Connection[Any], database_url: str, tmp_path: Path
) -> None:
    revision = queue_revision(db, seed_processed_file(db))
    deps = BuildDeps(PostgresRevisionRepository(database_url), FsStorage(tmp_path))
    assert run_build(revision.job(), deps, "w1") == "built"
    row = db.execute(
        "SELECT tiles_storage_key FROM design_revisions WHERE id = %s", (revision.revision_id,)
    ).fetchone()
    assert row is not None and row[0] is not None
    archive = tmp_path / row[0]

    with archive.open("rb") as f:
        get_bytes = MmapSource(f)
        header = Reader(get_bytes).header()
        assert header["tile_type"] == TileType.MVT
        assert header["tile_compression"] == Compression.GZIP
        assert (header["min_zoom"], header["max_zoom"]) == (12, 18)
        # Qalyub-like UTM 36N origin -> about 31.18 E, 30.18 N
        assert 31.1e7 < header["min_lon_e7"] <= header["max_lon_e7"] < 31.3e7
        assert 30.1e7 < header["min_lat_e7"] <= header["max_lat_e7"] < 30.3e7
        tiles = list(all_tiles(get_bytes))
        assert len(tiles) > 0 and header["addressed_tiles_count"] == len(tiles)
        assert {z for (z, _, _), _ in tiles} == set(range(12, 19))
        decoded = [gzip.decompress(data) for _, data in tiles]
        assert all(decoded)  # empty tiles are skipped
        assert any(b"network" in d for d in decoded)
        assert any(b"background" in d for d in decoded)
        z12 = [d for (zxy, _), d in zip(tiles, decoded, strict=True) if zxy[0] == 12]
        assert any(b"N_DUC_CBL" in d and b"building" in d for d in z12)
        metadata = Reader(get_bytes).metadata()
        assert [layer["id"] for layer in metadata["vector_layers"]] == ["network", "background"]


def test_revision_without_anything_to_draw_has_no_archive(
    db: psycopg.Connection[Any], database_url: str, tmp_path: Path
) -> None:
    rules = [{"source": "layer", "layer": "nothing-here", "target": "route"}]
    revision = queue_revision(db, seed_processed_file(db), rules=rules)
    deps = BuildDeps(PostgresRevisionRepository(database_url), FsStorage(tmp_path))
    assert run_build(revision.job(), deps, "w1") == "built"
    row = db.execute(
        "SELECT status, tiles_storage_key, counts FROM design_revisions WHERE id = %s",
        (revision.revision_id,),
    ).fetchone()
    assert row is not None and row[:2] == ("draft", None)
    assert row[2]["routeLengthM"] == "0.000"
    assert not (tmp_path / "projects").exists()


def _status(db: psycopg.Connection[Any], revision_id: object) -> tuple[Any, ...]:
    row = db.execute(
        "SELECT status, error_code, error_message, tiles_storage_key FROM design_revisions "
        "WHERE id = %s",
        (revision_id,),
    ).fetchone()
    assert row is not None
    return tuple(row)


def test_too_many_tiles_fails_the_build_instead_of_running_unbounded(
    db: psycopg.Connection[Any], database_url: str, tmp_path: Path, monkeypatch: Any
) -> None:
    """Security review M1: a drawing spread over a huge area must not stall the worker."""
    from cad_worker.adapters import pmtiles_writer

    monkeypatch.setattr(pmtiles_writer, "MAX_TILES", 3)
    revision = queue_revision(db, seed_processed_file(db))
    deps = BuildDeps(PostgresRevisionRepository(database_url), FsStorage(tmp_path))
    assert run_build(revision.job(), deps, "w1") == "failed"
    status, code, message, key = _status(db, revision.revision_id)
    assert (status, code, key) == ("failed", "TILES_FAILED", None)
    # Security review L3: a fixed message, no exception text, paths or SQL for readers.
    assert message == "Tile generation failed: the drawing covers too many tiles."


def test_too_many_seed_tiles_fails_before_cutting(
    db: psycopg.Connection[Any], database_url: str, tmp_path: Path, monkeypatch: Any
) -> None:
    from cad_worker.adapters import pmtiles_writer

    monkeypatch.setattr(pmtiles_writer, "MAX_SEED_TILES", 0)
    revision = queue_revision(db, seed_processed_file(db))
    deps = BuildDeps(PostgresRevisionRepository(database_url), FsStorage(tmp_path))
    assert run_build(revision.job(), deps, "w1") == "failed"
    assert _status(db, revision.revision_id)[1] == "TILES_FAILED"


def test_temp_tables_never_touch_a_permanent_table_of_the_same_name(
    db: psycopg.Connection[Any], database_url: str, tmp_path: Path
) -> None:
    """Security review L2: `DROP TABLE IF EXISTS pm_network` must not resolve to `public`."""
    db.execute("CREATE TABLE IF NOT EXISTS public.pm_network (keep int)")
    try:
        revision = queue_revision(db, seed_processed_file(db))
        deps = BuildDeps(PostgresRevisionRepository(database_url), FsStorage(tmp_path))
        assert run_build(revision.job(), deps, "w1") == "built"
        assert db.execute("SELECT to_regclass('public.pm_network')").fetchone() == ("pm_network",)
    finally:
        db.execute("DROP TABLE IF EXISTS public.pm_network")


def test_background_block_with_a_far_base_point_is_tiled_where_it_draws(
    db: psycopg.Connection[Any], database_url: str, tmp_path: Path
) -> None:
    """«New CH or HH» in «أ-1 رئيسي»: the base point lies ~5,000 km from what the block draws.
    The background layer must use the drawn centre (ADR-032), or the extent covers a continent
    and the build fails with too many seed tiles."""
    seeded = seed_processed_file(db)
    db.execute(
        "UPDATE cad_inserts SET centre = position, "
        "position = ST_Translate(position, -3000000, -4000000) "
        "WHERE cad_file_id = %s AND handle = 'I5'",
        (seeded.cad_file_id,),
    )
    revision = queue_revision(db, seeded)
    deps = BuildDeps(PostgresRevisionRepository(database_url), FsStorage(tmp_path))
    assert run_build(revision.job(), deps, "w1") == "built"


def test_stray_erased_on_the_page_is_left_out_of_the_background_tiles(
    db: psycopg.Connection[Any], database_url: str, tmp_path: Path
) -> None:
    """A stray far outside the drawing on a background layer would stretch the tiles over a
    continent; once the owner chose «تجاهل وكمّل» (an `erase_item`), the build leaves it out."""
    seeded = seed_processed_file(db)
    db.execute(
        "INSERT INTO cad_curves (project_id, cad_file_id, handle, entity_type, layer, geom) "
        "VALUES (%s, %s, 'FAR', 'LINE', 'building', "
        "ST_GeomFromText('LINESTRINGZ(-3000000 -4000000 0, -2999990 -4000000 0)', 0))",
        (seeded.project_id, seeded.cad_file_id),
    )
    erase = {"id": str(uuid.uuid4()), "correction": {"kind": "erase_item", "handle": "FAR"}}
    revision = queue_revision(db, seeded, corrections=[erase])
    deps = BuildDeps(PostgresRevisionRepository(database_url), FsStorage(tmp_path))
    assert run_build(revision.job(), deps, "w1") == "built"
