"""`cad.export_asbuilt` of a row with a drawing model (ADR-097), end to end against a real PostGIS
(never mocked): the revision's own drawing, turned, in inches, with its frozen corrections."""

from __future__ import annotations

import hashlib
import math
import uuid
from pathlib import Path
from typing import Any

import psycopg
import pytest

from cad_worker.adapters.export_process import SubprocessModelWriter
from cad_worker.adapters.ezdxf_writer import EzdxfDxfWriter
from cad_worker.adapters.postgres_export_repo import PostgresExportRepository
from cad_worker.adapters.storage import FsStorage
from cad_worker.application.export_asbuilt import ExportDeps, run_export
from tests.support.asbuilt import QueuedExport, SeededProject, make_user, queue_export
from tests.support.network_drawing import (
    NETWORK,
    RULES,
    TURNED,
    NetworkDrawing,
    at,
    element,
    model,
    network_drawing,
    read_clean,
)
from tests.support.revisions import SeededFile, publish, queue_revision, seed_processed_file

INCH = 0.0254
FIX = str(uuid.uuid4())


@pytest.fixture
def storage_root(tmp_path: Path) -> Path:
    return tmp_path / "storage"


@pytest.fixture
def deps(database_url: str, storage_root: Path) -> ExportDeps:
    return ExportDeps(
        PostgresExportRepository(database_url),
        FsStorage(storage_root),
        EzdxfDxfWriter(),
        SubprocessModelWriter(timeout_s=120),
    )


@pytest.fixture
def drawing() -> NetworkDrawing:
    return network_drawing(INCH, TURNED)


def seed(
    db: psycopg.Connection[Any], drawing: NetworkDrawing, storage_root: Path | None
) -> SeededProject:
    """The published revision of `drawing`; `storage_root` None: its DXF is not in the storage."""
    file = seed_processed_file(db)
    key = f"projects/{file.project_id}/cad/{file.cad_file_id}/converted.dxf"
    db.execute(
        "UPDATE cad_files SET converted_storage_key = %s WHERE id = %s", (key, file.cad_file_id)
    )
    if storage_root is not None:
        path = storage_root / key
        path.parent.mkdir(parents=True)
        drawing.save(path)
    x, y = drawing.placer.to_drawing(at(80, 0))
    x2, y2 = drawing.placer.to_drawing(at(80, 9))
    curve = {"kind": "add_curve", "layer": "SINGLE", "closed": False, "points": [[x, y], [x2, y2]]}
    corrections = [{"id": FIX, "correction": curve}]
    revision = queue_revision(
        db, file, rules=RULES, unit="in", placement=TURNED, corrections=corrections
    )
    publish(db, revision)
    return SeededProject(file.project_id, revision.revision_id, make_user(db))


def row_of(db: psycopg.Connection[Any], q: QueuedExport) -> tuple[Any, ...]:
    row = db.execute(
        "SELECT status, error_code, storage_key, size_bytes, sha256, stats FROM asbuilt_exports "
        "WHERE id = %s",
        (q.export_id,),
    ).fetchone()
    assert row is not None
    return tuple(row)


def test_the_model_is_drawn_into_the_drawing_of_its_revision(
    db: psycopg.Connection[Any], deps: ExportDeps, drawing: NetworkDrawing, storage_root: Path
) -> None:
    seeded = seed(db, drawing, storage_root)
    moved = {
        "elementId": element(), "type": "box", "layer": "BOX", "at": at(60, 40), "look": "strong",
        "copyOf": {"handles": [drawing["b1"]], "at": at(40, 30)},
    }  # fmt: skip
    wanted = model(
        kind="certificate",
        clearLayers=NETWORK,
        keep=[drawing["duct"], drawing["spare"], f"FIX-{FIX}"],
        counts=[{"handle": drawing["spare"], "was": 5, "now": 4}],
        symbols=[moved],
    )
    q = queue_export(db, seeded, model=wanted)

    assert run_export(q.job(), deps, "w1") == "done"

    status, error, key, size, sha256, stats = row_of(db, q)
    assert (status, error) == ("done", None)
    assert key == f"projects/{seeded.project_id}/asbuilt/{q.export_id}.dxf"
    data = (storage_root / key).read_bytes()
    assert (size, sha256) == (len(data), hashlib.sha256(data).hexdigest())
    assert stats == {"designFeatures": 3, "editedFeatures": 1, "addedFeatures": 0}
    doc = read_clean(data)
    left = [e for e in doc.modelspace() if e.dxf.layer in NETWORK]
    assert sorted(e.dxf.layer for e in left) == ["BOX", "DUCT", "LABELS", "SINGLE"]
    by_layer = {e.dxf.layer: e for e in left}
    assert by_layer["LABELS"].dxf.text == "SP4(7/3.5)"
    place = by_layer["BOX"].dxf.insert
    assert math.dist(drawing.placer.to_project((place.x, place.y)), at(60, 40)) < 0.01
    assert len([e for e in doc.modelspace() if e.dxf.layer == "ROADS"]) == 4
    types = db.execute(
        "SELECT type FROM events WHERE entity = 'asbuilt_export' AND entity_id = %s",
        (str(q.export_id),),
    ).fetchall()
    assert types == [("asbuilt_export.done",)]
    # Delivered again: nothing is written twice.
    assert run_export(q.job(attempt=2), deps, "w2") == "superseded"


def test_an_older_published_revision_is_still_written(
    db: psycopg.Connection[Any], deps: ExportDeps, drawing: NetworkDrawing, storage_root: Path
) -> None:
    seeded = seed(db, drawing, storage_root)
    first = db.execute(
        "SELECT cad_file_id FROM design_revisions WHERE id = %s", (seeded.revision_id,)
    ).fetchone()
    assert first is not None
    later = queue_revision(
        db,
        SeededFile(project_id=seeded.project_id, cad_file_id=first[0]),
        base_revision_id=seeded.revision_id,
    )
    publish(db, later, rev_no=2)
    q = queue_export(db, seeded, model=model(remove=[drawing["s2"]]))
    assert run_export(q.job(), deps, "w1") == "done"
    data = (storage_root / row_of(db, q)[2]).read_bytes()
    assert drawing["s2"] not in read_clean(data).entitydb


@pytest.mark.parametrize(
    ("wanted", "stored", "code"),
    [
        (model(format=2), True, "MODEL_INVALID"),
        ({}, True, "MODEL_INVALID"),
        (model(), False, "FILE_MISSING"),
    ],
)
def test_what_cannot_be_written_fails_with_its_code(
    db: psycopg.Connection[Any],
    deps: ExportDeps,
    drawing: NetworkDrawing,
    storage_root: Path,
    wanted: object,
    stored: bool,
    code: str,
) -> None:
    seeded = seed(db, drawing, storage_root if stored else None)
    q = queue_export(db, seeded, model=wanted)
    assert run_export(q.job(), deps, "w1") == "failed"
    assert row_of(db, q) == ("failed", code, None, None, None, None)
    assert not (storage_root / f"projects/{seeded.project_id}/asbuilt").exists()
