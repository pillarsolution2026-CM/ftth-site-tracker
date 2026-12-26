# CAD worker

Python worker for server-side CAD processing (ADR-002, ADR-013). Four job types on the same Redis
protocol:

- `cad.import` (Phase 1a): DWG/DXF import into raw extraction tables (SRID 0, drawing units), plus
  the CRS detection stored on `cad_files.crs_detection` (Phase 1b).
- `cad.build_revision` (Phase 1b, ADR-017..021): mapping rules -> design features, text links,
  diff against the base revision and a PMTiles archive; the revision ends `draft` (or `failed`).
  Every coordinate is scaled by the revision's `metres_per_unit` (ADR-018: no unit is assumed).
  The revision's frozen drawing corrections (ADR-038, `domain/corrections.py`) are applied to the
  rows first, so features, text links and problems see the corrected drawing; an invalid or
  inapplicable correction fails the revision `MAPPING_INVALID`. The background tile layer is
  rendered from the raw rows and does not show corrections.
- `cad.export_asbuilt` (Phase 4, ADR-030): As-Built DXF (R2018, metres) of the export's published
  revision plus the approved As-Built state: design entities on their original layers, approved
  edits on `ASBUILT_EDITS`, added features on `ASBUILT_ADDED`, status texts; written to
  `projects/<projectId>/asbuilt/<exportId>.dxf`, row `done` (or `failed`). Layer names are checked
  and texts sanitised in `domain/asbuilt_drawing.py`.
  A row with a drawing `model` (ADR-097, `DrawingExportModel` of `packages/shared`, mirrored in
  `domain/export_model.py`) is written into the revision's own `converted.dxf` instead: first the
  frozen corrections (`adapters/ezdxf_corrections.py`), then the model
  (`adapters/ezdxf_model.py`); everything the model does not name stays as it is, but for what is
  drawn around an element on an ignored or cleared layer (frames, leaders, circles), which shares its
  fate (`domain/companions.py`). What could not be drawn is a warning in the log (`HANDLE_NOT_FOUND`, `COUNT_NOT_FOUND`, `CORRECTION_NOT_DRAWN` …).
  It runs in a child process (`adapters/export_process.py`) with `EXPORT_TIMEOUT_S` (300) and
  `EXPORT_MAX_MEMORY_MB` (3072, Linux); failures: `MODEL_INVALID`, `FILE_MISSING`, `READ_FAILED`,
  `TOO_LARGE`, `TIMEOUT`, `STORAGE_FAILED`, `INTERNAL`.
- `cad.render_view` (ADR-039): the drawing view («عارض الرسومات») of a processed file. Every
  model-space entity is flattened on its own with `ezdxf.disassemble` (blocks exploded, curves and
  bulges to vertices, hatch outlines, texts kept) and grouped under its top-level handle
  (`adapters/ezdxf_view.py`, `domain/drawing_view.py`); gzip JSON (`DrawingView`) written to the
  per-job key `projects/<projectId>/cad/<cadFileId>/view-<jobId>.json.gz` before a short guarded
  transaction sets `cad_files.view_status` `ready` (or `failed`: `FILE_NOT_PROCESSED`,
  `FILE_MISSING`, `READ_FAILED`, `TOO_LARGE`, `TIMEOUT`, `STORAGE_FAILED`,
  `MAX_ATTEMPTS_EXCEEDED`, `INTERNAL`). Guarded by `view_job_id`; drawing units. Bounded work:
  caps (vertices, texts, decomposed parts, text length, 96 MiB uncompressed JSON) are applied while
  decomposing, and the render runs in a child process (`adapters/view_process.py`) with
  `VIEW_TIMEOUT_S` (300) and an address-space limit `VIEW_MAX_MEMORY_MB` (3072, Linux).

Layout:

- `cad_worker/domain`: pure logic (no I/O, no ezdxf): model, flattening, extents, warnings, text
  decoding (`shx_arabic.json` = the owner-confirmed lowercase Arabic 101 table, ADR-019),
  `crs_detect.py`, `design_build.py` (rules -> features), `text_links.py` (ADR-019),
  `revision_match.py` (ADR-020), `asbuilt_drawing.py` (As-Built DXF model), `geo.py` = the only
  place for CRS transforms.
- `cad_worker/application`: use cases (`import_job`, `extract`, `build_revision`,
  `export_asbuilt`, `render_view`), consumer loop,
  ports.
- `cad_worker/adapters`: ezdxf reader, LibreDWG-WASM converter (Node subprocess), PostgreSQL
  (psycopg, COPY; `postgres_revision_repo.py` for revisions, `postgres_export_repo.py` for As-Built
  exports), `ezdxf_writer.py` (As-Built DXF), `pmtiles_writer.py` (ST_AsMVT in the
  build transaction, z12-18, gzip), Redis broker (ADR-013), `fs`/`s3` storage, settings.
- `converter/`: `dwg2dxf.mjs` + pinned `@mlightcad/libredwg-web@0.8.2` (`npm ci --omit=dev`).

Settings (env): `DATABASE_URL`, `REDIS_URL`, `WORKER_ID` (default hostname), `STORAGE_DRIVER`
(`fs`|`s3`), `STORAGE_FS_ROOT`, `S3_ENDPOINT|BUCKET|ACCESS_KEY|SECRET_KEY|REGION`,
`CONVERTER_TIMEOUT_S`, `CONVERTER_MAX_OLD_SPACE_MB`.

```
(cd converter && npm ci --omit=dev)
uv sync
uv run ruff check . && uv run ruff format --check . && uv run mypy . && uv run pytest --cov=cad_worker
uv run python -m cad_worker --health
uv run python -m cad_worker          # consumer loop
```

Tests need a real PostGIS and Redis: set `TEST_DATABASE_URL` / `TEST_REDIS_URL`, otherwise
docker is used (`postgis/postgis:16-3.4`, `redis:7.4-alpine`).

## Golden run (real drawings)

Golden tests on the client's drawings read `fixtures/cad/` (git-ignored; override with
`CAD_FIXTURES_DIR`) and are skipped when absent. One command runs them:

```
workers/cad/scripts/golden.sh                     # or CAD_FIXTURES_DIR=/path scripts/golden.sh
UPDATE_GOLDEN=1 workers/cad/scripts/golden.sh     # rewrite the committed counts
```

It checks that the directory has `.dwg`/`.dxf` files, installs the converter (`npm ci --omit=dev`)
when `converter/node_modules` is missing, runs `uv sync --frozen`, then
`uv run pytest tests/test_golden.py -v -s` (docker PostGIS unless `TEST_DATABASE_URL` is set).
It imports every drawing named in `tests/golden/*.json` and, for Qalyub sector 1, builds a design
revision with `tests/golden/qalyub_sector1_mapping.json`, printing routes, route metres, boxes,
HHI, joints, the suggested EPSG, the units conflict and the seconds (asserted: 17 boxes, 4 joints,
6 HHI, EPSG 32636, build < 60 s). That mapping uses the drawing unit `m` as a test parameter only,
not as a product default (ADR-018). Golden values that are `null` (route count/metres, and the
`unreadable_texts` counts made stale by the SHX table) are printed instead of compared until they
are regenerated with `UPDATE_GOLDEN=1`.
