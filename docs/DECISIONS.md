# Architecture Decision Records

Short ADRs. Format: context → decision → consequences. Status: Accepted / Superseded.

## ADR-001: Cloud storage and hosting — Accepted (2026-10-27)
**Context:** The brainstorming doc left storage open (cloud vs on-prem vs hybrid).
**Decision:** Cloud (provider and topology in ADR-009). PostgreSQL 16 + PostGIS with daily backups and point-in-time recovery; S3-compatible object storage for CAD files, tiles and photos (MinIO locally); services run as Docker containers.
**Consequences:** No on-prem servers to maintain. Original CAD files are kept read-only in object storage; As-Built versions are separate objects. Internet is needed for the web app; the mobile app works offline and syncs.

## ADR-002: AutoCAD processing on the server only — Accepted (2026-10-27)
**Context:** Open question whether AutoCAD is needed on user machines.
**Decision:** v1 is web + mobile only. DWG/DXF is read and written by the Python worker (ODA File Converter / LibreDWG for DWG→DXF, ezdxf for parsing and As-Built DXF export). No local AutoCAD plugin.
**Consequences:** Users do not need AutoCAD licences to use the platform. Exported As-Built DXF must be verified in AutoCAD/BricsCAD as part of acceptance. A local plugin can be added later behind the same API.

## ADR-003: Technology stack — Accepted (2026-10-27)
**Decision:** As defined in the build plan: pnpm + Turborepo monorepo; NestJS API; Next.js web; Expo React Native mobile with MapLibre + Skia + WatermelonDB; Python 3.12 CAD worker; PostgreSQL/PostGIS; Redis/BullMQ; Martin/PMTiles; GitHub Actions.
**Consequences:** Shared TypeScript contracts across web, mobile and API; Python is limited to the CAD worker.

## ADR-004: Clean architecture + modular monolith — Accepted (2026-10-27)
**Decision:** One NestJS module per bounded context with domain / application / infrastructure / interface layers (see `docs/ARCHITECTURE.md`). Contract-first schemas in `packages/shared`.
**Consequences:** Modules can be developed in parallel by separate agents against fixed contracts, and can be split into services later if needed.

## ADR-005: Agent and model routing — Accepted (2026-10-27)
**Decision:** Hard reasoning (architecture, finance, geometry, sync, security) → Opus; feature implementation and tests → Sonnet; mechanical work (scaffolding, i18n, lint, docs, search) → Haiku. Agents are defined in `.claude/agents/`. Contracts are fixed first so implementation agents can run in parallel worktrees.
**Consequences:** Most tokens are spent on Sonnet/Haiku; Opus is used where a mistake is expensive.

## ADR-006: Drizzle ORM with explicit SQL migrations — Accepted (2026-10-27)
**Decision:** Drizzle for typed queries; migrations are plain SQL files (so PostGIS types, extensions, triggers and constraints are explicit and reviewable).
**Consequences:** No ORM magic around geometry; spatial queries use `sql` templates in repository implementations only.

## ADR-007: Authentication and authorization — Accepted (2026-10-27)
**Decision:** Short-lived JWT access token (15 min, claims: `sub`, `isAdmin`) + opaque refresh token (30 days) stored as SHA-256 hash, rotated on every use; reuse of a rotated token revokes the whole token family. Passwords hashed with argon2id. Authorization = role per project (`assignments`) + optional zone scope; `admin`, `pm`, `qc` are project-wide. Memberships are resolved per request, not baked into the token.
**Consequences:** Revoking access takes effect within one access-token lifetime. Web stores tokens in httpOnly cookies via the Next.js server; mobile stores them in the OS secure store.

## ADR-008: Python worker tooling — Accepted (2026-10-27)
**Decision:** `uv` for dependency management, Python ≥ 3.12, `ruff` + `mypy --strict` + `pytest`.

## ADR-009: Hosting on Hetzner Cloud under ftthtracker.projectflow.site — Accepted (2026-10-27)
**Context:** ADR-001 chose cloud hosting; the provider and domain are now fixed.
**Decision:** Hetzner Cloud. Production on one dedicated-vCPU VPS (e.g. CCX23) and staging on a smaller VPS (e.g. CPX21), both running Docker Compose behind Caddy with automatic Let's Encrypt certificates. Hetzner has no managed PostgreSQL, so PostgreSQL/PostGIS runs in a container on a Hetzner Volume with daily base backups and WAL archiving (WAL-G or pgBackRest) to Hetzner Object Storage, giving point-in-time recovery; a restore is tested monthly. Files, CAD drawings, tiles and photos go to Hetzner Object Storage (S3-compatible), replacing MinIO outside local development. Images are built in GitHub Actions, pushed to GHCR, deployed to staging automatically and to production after manual approval.
Hostnames (A records at the `projectflow.site` registrar):
- `ftthtracker.projectflow.site` — web app
- `api.ftthtracker.projectflow.site` — API (used by web server and mobile app)
- `tiles.ftthtracker.projectflow.site` — vector tiles
- `staging.ftthtracker.projectflow.site` — staging (API and tiles under `api.staging…` / `tiles.staging…`)
**Consequences:** Low monthly cost and EU data location. We operate the database ourselves, so backups, restore drills, monitoring and security updates are our responsibility (scripts and runbook delivered in Phase 7). The code stays provider-neutral: everything is configured by env vars (`DATABASE_URL`, `S3_ENDPOINT`, `CORS_ORIGINS`, …), so moving to a managed database later needs no code change.

## ADR-010: Early staging environment on the shared Hetzner server — Accepted (2026-10-27)
**Context:** The owner wants a reachable environment now, before Phase 1, on the existing Hetzner server `49.13.167.124`, which already runs other apps (invoices, app, n8n) behind a host-level Caddy that imports one snippet per app. The owner has no deploy keys set up and prefers not to manage server secrets.
**Decision:** Pull-based staging that follows the server's conventions.
- `infra/staging/bootstrap.sh` is run once as root from the Hetzner web console (and is safe to re-run). It:
  - creates user `ftth-deploy`, `/srv/ftth`, a clone of the public repo and generated secrets in `/srv/ftth/.env`;
  - renders `/srv/ftth/ftthtracker.caddy` and adds a single `import` to `/etc/caddy/Caddyfile`, with a backup, `caddy validate` and automatic rollback;
  - installs `ftth-autodeploy` and its systemd timer, then deploys and creates the first admin with a random password.
- Every 2 minutes `ftth-autodeploy` compares `origin/main` with the deployed commit. When the matching GHCR images (`<sha>`, published by `publish-images.yml`) exist, it checks the commit out, runs `compose up --wait`, and rolls back to the previous commit on failure.
- The stack (`ftth-staging`) runs its own PostGIS, Redis (password), api, web, cad-worker and a nightly `pg_dump` kept 7 days. Only web and api listen, on loopback ports chosen by bootstrap (3310/3311 by default).
- Martin and MinIO are not deployed until tiles are gated and uploads exist (Phase 1). Staging uses `NODE_ENV=production`, so the dev seed is refused. Login and refresh are rate-limited.
**Consequences:**
- No GitHub secrets, no inbound deploy SSH, no new public ports, and no edits to other apps' config.
- Each merge to `main` reaches staging within a few minutes.
- GHCR packages must be public for anonymous pulls.
- Resources are shared with other apps, so heavy CAD processing may need its own server later.
- Off-site backups, WAL/PITR, monitoring and production remain Phase 7 work.

## ADR-011: Work orders, money and Excel import — Accepted, assumptions pending owner confirmation (2026-10-27)
**Context:** A project has several work orders (أوامر التكليف), each with its own items, quantities, prices and value (brainstorming §4, §7, §8 rules 1–2). Required item fields, duplicate handling and file formats are open questions (§11).
**Decision:**
- Tables `work_orders`, `work_order_items`, `work_order_attachments` (migration 0003, columns in `docs/phase-1a-data-model.md`). Unique `(project_id, number)`; unique line number per order; children reference `(project_id, work_order_id)`.
- Money and quantities: decimal **strings** in the API (`Decimal4StringSchema`: ≥ 0, ≤ 14 integer and ≤ 4 fraction digits), `numeric(18,4)` in PostgreSQL, a bigint-backed `Decimal` value object in the API domain. No `number` arithmetic. Line amount = quantity × unit_price, **exact** (scale 8, `numeric(36,8)` generated column), never rounded in 1a; work-order total = Σ amount computed in the domain and checked against `SUM(amount)` in a DB-level test. Currency is copied from the project when the order is created and is immutable (trigger).
- Entry: manual CRUD; Excel import = stateless preview (detect header row, suggest mapping from Arabic/English/French synonyms, per-row issues) then an atomic commit that re-parses the same file (sha256 must match) and creates one new work order. The xlsx is kept as an `import_source` attachment. PDF attachments are stored, not parsed.
- Every change appends to `events` (types in `packages/shared/src/events/domain-events.ts`). Header edits use optimistic concurrency (`version`).
- Permissions: `packages/shared/src/auth/permissions.ts` (role → permission strings) checked by a permission guard after `ProjectScopeGuard`, and `project_id` in every repository query.
**Assumptions the owner must confirm:**
1. Required item fields are code, description, unit, quantity, unit price. Quantity and price ≥ 0, at most 4 decimals.
2. Duplicate codes in one work order are never merged. In the import they are warnings that block the commit until the user excludes rows or explicitly keeps each code as separate lines; the same explicit acceptance applies to manual entry.
3. Line amounts are kept exact; the rounding rule (and currency decimals) is decided before invoicing (Phase 5). A sheet "amount" column is only cross-checked (warning), never stored.
4. Only the work-order number is required on the header; title, issue date and notes are optional.
5. A work order can be hard-deleted while nothing references its items (the event keeps a full snapshot). From Phase 2 on, references will block deletion.
6. Permissions: admin and pm write; admin, pm, qc and supervisor read (supervisors see prices project-wide, not limited to their zones); contractor has no access yet.
**Consequences:** Clients never parse money as floats. Rounding is an explicit later decision, not an accident of storage. Re-parsing on commit avoids server-side temp state at the cost of uploading the file twice.

## ADR-012: Storage port (fs | s3) and API-mediated uploads — Accepted (2026-10-27)
**Context:** ADR-001/009 store files in S3-compatible storage, but staging has no object storage yet (ADR-010). The roadmap planned presigned uploads; web tokens, however, live in httpOnly cookies behind Next.js route handlers (ADR-007), so the browser cannot sign S3 requests itself, and the worker must read the same files.
**Decision:**
- One `ObjectStorage` port (`apps/api/src/common/object-storage.port.ts`): `put` (streamed, write-once, size-limited, returns size and sha256), `get`, `stat`, `delete`. Adapters: `fs` (a directory volume mounted in both api and cad-worker, used on staging now) and `s3` (Hetzner Object Storage / MinIO later). Selected by `STORAGE_DRIVER=fs|s3`; `STORAGE_FS_ROOT` (default `/var/lib/ftth/storage`); S3 settings are required only for `s3`. The worker gets the same variables.
- Keys are generated, never user-supplied: `projects/<projectId>/cad/<fileId>/original.<dwg|dxf>`, `…/cad/<fileId>/converted.dxf`, `projects/<projectId>/work-orders/<workOrderId>/attachments/<attachmentId>.<pdf|xlsx>`. Original names stay in the DB.
- **Deviation from the roadmap:** in 1a uploads go through the API as streamed multipart (`MAX_UPLOAD_MB`, default 100) — no presigned URLs. The Next.js route handler streams the body through without buffering. Downloads are streamed by the API after the permission check.
- Originals are immutable: write-once keys plus a DB trigger that rejects changes to the original's name, key, size and hash.
**Consequences:** One code path for staging and production; uploads cost API bandwidth and a long-lived request (acceptable at ≤ 100 MB and few users). Presigned uploads can be added later behind the same port for the mobile app (photos) without changing keys. The fs volume must be backed up with the database until s3 is used.

## ADR-013: Redis-list job protocol for the Python CAD worker (not BullMQ) — Accepted (2026-10-27)
**Context:** ADR-003 lists BullMQ, but BullMQ's data layout is a Node implementation detail; the CAD worker is Python (ADR-002/008). We need at-least-once delivery that survives worker crashes, without a second broker.
**Decision:**
- Message: JSON `{id, type:'cad.import', cadFileId, projectId, storageKey, format, attempt, enqueuedAt}` — `CadImportJobSchema` (Zod, `packages/shared`) mirrored by a pydantic model (`workers/cad/cad_worker/adapters/job_message.py`). The Phase 0 `health` job stays.
- Producer (API): in one transaction set `cad_files.status='queued'` and a new `current_job_id`, append the event, commit; then `LPUSH cad:jobs <json>`. If the push fails, mark the file `failed` (`ENQUEUE_FAILED`) so the user can reprocess.
- Consumer: `BLMOVE cad:jobs cad:processing:<workerId> RIGHT LEFT <timeout>` (FIFO). Heartbeat `SET cad:worker:<workerId> … EX 30` every 10 s. Ack = `LREM cad:processing:<workerId> 1 <raw>` **after** the final DB commit. A per-worker in-flight list (instead of one shared `cad:processing`) lets a restarted or second worker recover only the work of dead workers.
- Recovery (on start and every 60 s): for every `cad:processing:*` whose heartbeat key is missing (or is this worker's own list on start), move each item back with a Lua script (atomic `LREM` + `LPUSH` with `attempt + 1`). At `attempt = 3` the file is marked `failed` (`MAX_ATTEMPTS_EXCEEDED`) instead. Malformed messages go to `cad:dead`.
- The database is the source of truth and the worker writes it directly via psycopg: `processing` is set with `UPDATE … WHERE id = $1 AND current_job_id = $2 AND status IN ('queued','processing')`; zero rows → the job was superseded, ack and drop. Results replace previous extraction rows (DELETE + INSERT/COPY) and set `processed` in **one** transaction guarded by the same `current_job_id`, and append the event (actor NULL). Handled failures set `failed` and are not retried automatically; only crashes are redelivered.
- A file stuck in `queued`/`processing` for more than 15 min can be reprocessed manually (new job id supersedes the old one).
**Consequences:** No BullMQ in 1a; Node-side job features (delays, repeat, UI) are not available for CAD jobs. Delivery is at-least-once and processing is idempotent per job id. BullMQ remains an option for Node-only jobs later.

## ADR-014: DWG conversion with LibreDWG (WASM) only — Accepted (2026-10-27)
**Context:** ADR-002 planned ODA File Converter with LibreDWG as a fallback. ODA needs a manual download and licence acceptance, and the build sandbox cannot reach apt mirrors.
**Decision:** The worker converts DWG to DXF with `@mlightcad/libredwg-web` 0.8.2 (LibreDWG compiled to WebAssembly), run by a small pinned Node script (`workers/cad/converter/dwg2dxf.mjs`), then reads the DXF with ezdxf. Verified on three real AutoCAD 2018 (AC1032) drawings up to 3.8 MB: same entity counts as reading the DWG directly and zero audit errors. Node is copied into the worker image from the pinned `node:22-slim` stage.
**Consequences:** No licence or system packages are needed. Node peaks near 0.9 GB RSS on the largest drawing, so the worker container needs about 1.5 GB. If a future drawing fails to convert, the file is marked `failed` (`CONVERTER_FAILED`) and the user can supply a DXF; ODA can be added behind the same `ConverterPort`.

## ADR-015: Redis client timeouts (lesson from the first end-to-end run) — Accepted (2026-10-27)
**Context:** redis-py 8 applies a 5 s socket timeout by default. The worker blocks in `BLMOVE` for 5 s, so an idle worker died with "Timeout reading from socket" and queued files stayed `queued`. The unit and integration tests used 1 s waits and did not see it.
**Decision:** The broker sets a 35 s socket timeout (longer than any blocking wait), a 5 s connect timeout and a health-check interval; the consumer loop converts Redis connection errors into `BrokerUnavailableError` and retries with exponential backoff (1 s up to 30 s) instead of crashing. Regression tests cover both.
**Consequences:** An idle worker survives indefinitely and recovers from a Redis restart. Lesson recorded: run the full API → Redis → worker → database path before closing a phase.

## ADR-016: Item work type, unit-price decimals and unit length — Accepted (2026-10-28)
**Context:** Testing the owner's real BOQ sheet (`boq_restored3_errors_yellow.xlsx`, 199 rows) against the 1a import rules showed three gaps: its "نوع الاعمال" column was ignored, 22 unit prices have 5 decimals (e.g. 5.59936), and 6 units are longer than 32 characters (e.g. "BULDING (more than 8 unit/flat per building)", 45 characters). The owner decided (2026-10-28):
1. Every item has a **work type** from a fixed list: `civil` (مدني), `installation` (تركيبات), `planning` (تخطيط). It is required on every item that has code, description, unit, quantity and price; it will be used for payment certificates, invoices, filtering and reports. The Arabic labels in the sheet are kept as they are, including items under section 2 labelled مدني.
2. **Unit prices** keep up to **6 decimals**; quantities stay at 4.
3. **Units** may be up to **64 characters**, and tables wrap long units instead of widening.
Section headings (rows without unit, quantity and price), empty quantities and the "مسلسل" header (not a code synonym) stay as they are.

**Decision:**
- Contracts (`packages/shared`): `WORK_TYPES` / `WorkTypeSchema`; `WorkOrderItemInputSchema.workType` required; `Decimal6StringSchema` for unit prices (`Decimal4StringSchema` stays for quantities); `ITEM_TEXT_LIMITS.unit = 64`. Import: `workType` is a required import field with header synonyms (نوع الأعمال, نوع العمل, work type, type of work, type de travaux); cell values must match `WORK_TYPE_SYNONYMS` after header normalisation, else the new row error `INVALID_WORK_TYPE`. `TOO_MANY_DECIMALS` carries `params.max` (4 or 6).
- Migration `0004`: `unit_price numeric(20,6)`; `amount` recreated as `numeric(38,10)` generated (4 + 6 decimals, still exact, never rounded); unit CHECK ≤ 64; `work_type text` with CHECK on the three codes and an index `(work_order_id, work_type)`.
- Items saved before 0004 have `work_type NULL` (no value is invented). The API returns `workType: null` for them and refuses an edit that does not set one (`VALIDATION_FAILED`, `reason: WORK_TYPE_REQUIRED`); the web form makes the user pick one.
- Web: work type select in the item form, a work type column in the item and import tables, and the unit column wraps (`max-w-48 wrap-break-word`). Mobile has no work-order screens yet; the same wrapping applies when they are built (Phase 3).
**Consequences:** Old Excel files without a work type column now fail with `REQUIRED_FIELD_UNMAPPED` (intended: the field is required). Line amounts may show up to 10 decimals until the rounding rule is decided for invoicing (Phase 5). Per-type totals and filters are built in Phases 2 and 5 on top of this column.

## ADR-017: CAD mapping and design revisions — Accepted (2026-10-28)
**Context:** Phase 1b turns a processed drawing (raw `cad_*` rows, SRID 0) into design features. The build plan asks for a mapping screen (layer/block → feature type, suggested from names), immutable published revisions, and stable feature ids across revisions.
**Decision:**
- Feature types: `route` (line), `box`, `hhi`, `joint`, `mh` (points) — `packages/shared/src/design/feature-types.ts`.
- Mapping (`cad_mappings`, one per CAD file, optimistic `version`): rules by `layer`, `block` (wins over its layer for inserts) or `text` (exact text on one layer, e.g. `NEW-HHI` on `RRR` → hhi). Targets are a feature type, `label` (texts are link candidates), `background` (tiles only) or `ignore`; layers without a rule are ignored. The PM also confirms `crsEpsg` (WGS 84 / UTM only) and picks the drawing unit (ADR-018). Name-based suggestions come from the plan's examples only and are never applied without the PM saving them.
- `POST /design-revisions` freezes the mapping (rules, EPSG, unit, factor) on a new `design_revisions` row and enqueues `cad.build_revision` on the existing Redis protocol (ADR-013; same reliability rules, guard = `design_revisions.current_job_id`). The worker builds features, text links (ADR-019), the diff (ADR-020) and a PMTiles archive, and leaves the revision `draft`. The PM reviews, then publishes: `rev_no` = next number in the project, and the revision is locked.
- Stable ids: `features` (identity, never updated) + `design_features` (one row per feature per revision, PK `(revision_id, feature_id)`). As-Built (Phase 4) will key on `features.id`.
- Immutability is enforced in the database: triggers reject any change to a published or discarded revision and to its features, text links and diff rows, and reject changes to a revision's frozen inputs at any time. At most one revision per project is `queued`/`building`/`draft` (partial unique index).
- Geometry: drawing coordinates × `metres_per_unit`, SRID = revision EPSG, 2D. `length_m` is a generated column (`ST_Length`, 3 decimals).
**Consequences:** Reprocessing a CAD file never changes a revision (revisions copy what they need, and the file cannot be deleted while a revision uses it). Fixing a published revision means building a new one. Drawings in local coordinates (not UTM) cannot become revisions until georeferencing is built (out of scope v1).

## ADR-018: Drawing units are a per-drawing setting — Accepted; Qalyub drawings are metres (owner, 2026-10-28)
**Context:** The Qalyub drawings declare `$INSUNITS=1` (inches), but their coordinates are clearly metres on UTM zone 36N (easting ≈ 325,000, northing ≈ 3,340,000; routes ≈ 3,700 m as planned). The owner has asked the technical office which is right; until then neither may be hard-coded.
**Owner decision (2026-10-28):** the drawings are in **metres**. `$INSUNITS=1` in the files is wrong and must not be used for lengths; the PM picks `m` on the mapping screen.
**Decision:**
- The drawing unit (`m`, `cm`, `mm`, `km`, `in`, `ft`) is chosen by the PM on the mapping screen, with **no default**. It is stored on the mapping and copied, with its exact factor (`metres_per_unit`, e.g. 0.0254), onto every design revision; the database checks factor = unit.
- The worker's CRS detection records the unit implied by the extents (UTM → metres) and the unit declared by `$INSUNITS`. When they differ it sets `unitsConflict` and adds the file warning `UNITS_CRS_MISMATCH`; the mapping screen shows both and the revision keeps `units_conflict`.
- Every metric value (feature geometry, `length_m`, link distances, matching tolerances) is computed after scaling by the revision factor, so later quantities go through this setting.
**Open:** whether `m` should become a per-project default (pre-selected on the mapping screen) instead of a choice with no default. Not implemented; the per-drawing choice and the `UNITS_CRS_MISMATCH` warning stay, so a future drawing in another unit is still caught. Revisions keep the unit they were built with.
**Closed by ADR-032 (owner, 2026-11-01):** drawing lengths are always metres; the per-drawing unit choice goes away when ADR-032 is implemented. Revisions already built keep their unit.

## ADR-019: Text linking and Arabic SHX conversion — Accepted (2026-10-28)
**Context:** Free texts near features carry their data (`F 36 C`, `1X2Way16/12`, `150.0M`, box ids `1-1`, B/P/U codes). Street names on layer `tx` use the legacy `xarb.shx` font and are stored as ASCII key codes.
**Decision:**
- Candidate texts = texts on layers mapped to a feature type or `label`, excluding texts consumed by `text` rules. Each is classified by the plan's patterns (whole text): `cable`, `duct`, `length` → routes; `box_id`, `box_bpu` → boxes; else `other` (listed, not linked). The meaning of B/P/U is not interpreted.
- Link = nearest feature of an allowed type within radius `15 × text height` (min 1 m), in metres. Confidence = `0.5 × (1 − d1/radius) + 0.5 × (1 − d1/d2)` (second term 1 without a second candidate). ≥ 0.8 → `auto`, else `review`; no candidate → `review` without a feature. These are tuning parameters, not business rules.
- A box's `code` is its best `box_id` link (auto or confirmed); the API recomputes it when the PM confirms, reassigns or rejects a box-id link.
- Unreadable texts (`readable=false`) become `unreadable` links in `review`: they can be linked or rejected, but their text is never guessed.
- SHX: the owner chose the conversion-table approach. `shx_arabic.json` `mappings` now holds the lowercase keys of the Arabic 101 layout (q→ض … /→ظ, b→لا). A text in a legacy font is decoded only when every character is a digit, space or a key in the table; any other character (upper-case keys, punctuation such as `U`, `H`, `F`) keeps the whole text `readable=false` for review. The backtick key (ذ on the layout) is not in the table yet because it was not observed in the drawings.
**Consequences:** Some street names become readable; the rest stay in the review list until the table is extended with confirmed upper-case forms. The 1a golden count of unreadable texts no longer applies and must be regenerated with the drawings.

## ADR-020: Revision matching and diff report — Accepted (2026-10-28)
**Context:** `features.id` must stay the same across design revisions; a new revision is matched to the old one by position, type and code, and conflicts go to the PM.
**Decision:** The worker matches each new feature to the base revision (last published) of the same type, one-to-one, in this order: (1) same source handle and within tolerance; (2) same non-empty code, unique on both sides; (3) nearest within tolerance (points: distance; routes: Hausdorff distance — or, for a route that was extended or shortened, the deviation of the shorter route from the longer one when it lies within tolerance of it and the shared part covers ≥ 80 % of the longer route), greedy by ascending distance. Tolerance 5 m. (The partial-overlap rule was added after the end-to-end run showed an 80 m route extended to 90 m losing its id.) When the second-best unmatched candidate is within tolerance and no farther than the best + 0.5 m, the match is a `conflict` (it still takes the nearest id and lists the others). Matched features are `unchanged` (≤ 1 mm and same code), `moved` (points), `reshaped` (routes), or `attributes_changed`; leftovers are `added` (new id) or `removed`. The diff is stored per revision (`revision_diff_items`) with counts on the revision. Publishing with conflicts or texts still in review needs an explicit acknowledgement.
**Consequences:** Ids survive small edits and re-saves; large moves (> 5 m) appear as removed + added and must be checked by the PM. Manual conflict resolution in the UI is a later task.

## ADR-021: Tile serving and its security — Accepted (2026-10-28)
**Context:** Design data must be visible on maps without exposing other projects. Martin can auto-publish every table it can read, which would leak all projects.
**Decision:**
- Martin runs with `auto_publish: false` and only the function source `tiles.design_features(z, x, y, query_params)` (`infra/martin/config.yaml`). It connects as `ftth_tiles`: no table privileges, `USAGE` on schema `tiles`, `EXECUTE` on that function only, read-only transactions. The function is `SECURITY DEFINER`, requires `p` (project) and `r` (revision) to match, serves only `draft` and `published` revisions, and returns an empty tile otherwise.
- Tile URLs are signed by the API: `POST …/design-revisions/:id/tile-url` (permission `design:read`) returns `{TILES_PUBLIC_URL}/design_features/{z}/{x}/{y}?p=…&r=…&exp=…&sig=…`, HMAC-SHA256 with `TILE_URL_SECRET`, valid 1 h. Caddy protects the tiles host with `forward_auth` to the API's `GET /tiles/verify`, which checks the signature and expiry from `X-Forwarded-Uri` in constant time (204, else 401).
- Offline/mobile: each built revision also gets a PMTiles archive (`network` and `background` layers, zoom 12–18, WGS 84 web mercator) in object storage, streamed by `GET …/design-revisions/:id/tiles.pmtiles` with HTTP Range support after the normal permission checks.
- Limits (security review): an archive is capped at 1,024 z12 seed tiles, 100,000 tiles and 256 MiB, else the build fails with `TILES_FAILED`; build statements time out after 120 s, and API requests waiting for a revision row being built give up after 5 s (409 `REVISION_BUSY`).
**Consequences:** No table is ever published by accident; a leaked URL works for one revision for at most an hour. The `ftth_tiles` login password and `TILE_URL_SECRET` are deployment secrets. Martin and the tiles host are not deployed on staging yet (ADR-010) — the deploy steps are listed in `docs/DEPLOY.md`.

## ADR-022: Push deploy over SSH alongside the pull-based autodeploy — Accepted (2026-10-30)
**Context:** The owner cannot reach the server console to run `bootstrap.sh` (ADR-010) and asked to bring the SSH deploy back. The previous SSH workflow (PR #7) deployed bare Node processes and failed ("node is not available"); it was removed on 2026-10-28.
**Decision:** `.github/workflows/deploy.yml` (**Deploy (SSH)**) runs after a successful **Publish images** on `main` and on manual dispatch. It uploads `infra/staging/ssh-deploy.sh` and runs it for that commit. With root or passwordless sudo the script runs that commit's `bootstrap.sh`. Because `bootstrap.sh` can be re-run, the same path does the first setup and every later deploy. As `ftth-deploy` it runs `ftth-autodeploy`. The Docker stack stays the only runtime. Secrets: `FTTH_HOST`, `FTTH_USER`, `FTTH_SSH_KEY`, `FTTH_KNOWN_HOSTS`. The optional `FTTH_ADMIN_EMAIL` and `FTTH_ADMIN_PASSWORD` create the first admin. The password goes over stdin into a 0600 file and is never printed, because the repository and its Actions logs are public.
**Consequences:** This partly supersedes ADR-010's "no server secrets in GitHub": a key with root on the shared server now lives in GitHub secrets, so a compromise of the repository's write access or Actions is a compromise of that server. The workflow never runs on `pull_request`. The timer stays as a fallback, and `flock` keeps the two from overlapping.


## ADR-023: Phase 3 starts before Phase 2 (owner request) — Accepted (2026-10-30)
**Context:** The roadmap orders Phase 2 (contract, BOQ, `type_rules`, zones/assignment UI) before Phase 3 (offline supervisor app). A Phase 2 cloud session produced nothing, and on 2026-10-30 the owner asked to go ahead with Phase 3 without it. Phase 1b is merged but still awaits approval (Qalyub golden run and open owner questions).
**Decision:**
- Phase 3 is built on top of `main` without Phase 2. Phases 1b and 2 are **not** marked approved.
- No Phase 2 feature is built here: no BOQ CRUD/import, no design-item matching, no client prices, no `type_rules`, no zones/assignment UI.
- The suggested quantity sits behind a port (`SuggestedQuantityPort`) whose only implementation answers "unavailable" until Phase 2 delivers `type_rules`/BOQ matching. The update tool works without it; nothing is invented.
- Zones and assignment use what Phase 0 already has (`assignment_zones`, membership zone). Anything missing is only in seed/test data, marked as such, never a production fallback.
**Consequences:** When Phase 2 lands, it plugs a real `SuggestedQuantityPort` implementation in and adds the zones UI; sync contracts do not change.

## ADR-024: Offline sync — outbox, `client_op_id`, conflict rules, resumable photos — Accepted (2026-10-30)
**Context:** Supervisors record work in the street with weak or no network (Phase 3). Every write must survive airplane mode, app restarts and retries, and never be counted twice (plan: "المزامنة", CLAUDE.md rule 4). Contracts: `packages/shared/src/execution/*`, detailed in `docs/phase-3-contracts.md`.
**Decision:**
- **Outbox on the device.** Saving an update writes one row to the local outbox (WatermelonDB) in the same local transaction as the update and its photo records. The outbox is drained in creation order, in batches of ≤ 50 operations, by `POST /projects/:projectId/sync/push`. Retries use exponential backoff with jitter (2 s → 5 min cap); network errors and 5xx/429 are retried, per-operation rejections are not.
- **Idempotency.** Every operation carries a client-generated UUID `clientOpId`. The server keeps `sync_operations (client_op_id PK, project, user, device, kind, payload sha256, result)` and inserts it in the same transaction as the update. A resend with the same id, user, device and payload hash answers `duplicate` with the first result; the same id with anything else is `rejected / OP_ID_REUSED` (never applied, never leaks the other row). Concurrent resends serialise on the primary key.
- **Records are immutable.** An execution update is an append-only fact (`execution_updates`, `execution_update_lines`), plus an `execution_update.recorded` event. Corrections are new updates (Phase 5 QC handles review); nothing is edited in place.
- **Conflict rules.** Updates on the same feature from several devices are **additive**: each is its own record and quantities add up (plan: "بجمع الكميات للتحديثات"). The server never rejects for business reasons it cannot judge; it attaches **flags** for QC instead: `ITEM_OVERRUN`, `GPS_FAR`, `GPS_MISSING`, `CLOCK_AHEAD`, `CLOCK_BEHIND`, `REVISION_OUTDATED`, `FEATURE_REMOVED`. Shape edits (last-writer-wins by server order) arrive with Phase 4. Hard rejections are limited to integrity and security: unknown feature/item/revision, feature outside the caller's zones, item of another work type, reused ids.
- **Clocks.** Ordering and cursors use only the server: `received_at` and a database sequence (`sync_seq`). The device clock (`capturedAt`) is kept as evidence and flagged when it is later than receipt + 5 min (`CLOCK_AHEAD`) or earlier than the publication of the revision the device used (`CLOCK_BEHIND`).
- **Pull.** `GET …/sync/changes?cursor=` returns updates in the caller's scope with `sync_seq > cursor` (status changes from Phase 5 QC bump the sequence). `GET …/sync/bootstrap` returns the offline bundle: latest published revision, its features in the caller's zones (project-CRS coordinates), the work-order items (no prices) with the recorded quantity, and settings. The PMTiles archive stays on its existing endpoint (ADR-021).
- **Zone scope.** Until Phase 2 adds feature-to-zone assignment, a feature is in a zone when its design geometry intersects the zone polygon (`ST_Intersects`). A zone without geometry contains nothing (fail closed). Project-wide roles see every feature.
- **Photos.** Metadata (id, requirement key, sha256, size) travels inside the update operation; bytes follow separately through a resumable upload: `GET …/sync/photos/:photoId` (received bytes) and `PUT …/content` with `Upload-Offset` and ≤ 1 MiB chunks. Only the user who recorded the update may upload; the server checks the offset, the declared size, the sha256 and the JPEG signature before writing the object (write-once key) and recording `execution_photo.stored`. On the device a photo is compressed (long side 1,600 px, JPEG 80 %, plan), watermarked (feature code, time, GPS) before hashing, and kept until the server confirms it is stored.
**Consequences:** A device can resend anything at any time. Updates whose photos are still uploading are visible to QC as such (`photos[].stored`). Partial uploads are kept in the database (`execution_photo_chunks`) until complete, bounded per user (`SYNC_UPLOAD_BACKLOG_MB`, default 64 MiB; finishing an upload is never refused) and discarded after `SYNC_STALE_UPLOAD_HOURS` (default 24 h) without a new chunk, by an hourly sweep — the device then restarts that photo. The sync routes are rate limited per user (`SYNC_RATE_LIMIT` 120/min for push, changes and bootstrap; `SYNC_UPLOAD_RATE_LIMIT` 600/min for photos; in-memory, single API instance like the auth limiter), and a push waits at most `SYNC_LOCK_TIMEOUT_MS` (5 s) for the project lock before answering 429; devices treat 429 as retry with backoff. All five are technical values the owner may tune. Open items for the owner are listed in `docs/PROGRESS.md` (Phase 3).

## ADR-025: Encryption of data kept on the phone — Accepted (2026-10-30)
**Context:** The supervisor app keeps photos, the offline drawing and work-order catalog, and the unsent updates (GPS, notes, quantities) on the phone, sometimes for days (Phase 3 security review, item 12). WatermelonDB's SQLite adapter has no database-file encryption (no SQLCipher), and patching its native code cannot be verified without a device.
**Decision:**
- Application-level encryption with XChaCha20-Poly1305 (`@noble/ciphers`, audited, pure JS): authenticated, and its 24-byte nonces are safe to draw at random for every message. Format: `0x01 | nonce | ciphertext+tag`; text columns store `v1:` + base64.
- One 32-byte key per installation, generated with the OS random source and kept only in the OS keystore (`expo-secure-store`, `WHEN_UNLOCKED_THIS_DEVICE_ONLY`: not in backups, not moved to another device, readable while the phone is unlocked).
- Sealed: photo files (`photos/<id>.sealed`; the sha256 sent to the server is of the plain JPEG, taken before sealing; the camera original and the resized copy are deleted), the cached offline bundle, the outbox `op_json` and the pulled updates' `json`. Readable: ids, project/user, feature id, states, attempt counts and the sync cursor — the outbox queries filter on them.
**Consequences:** A copied or rooted file system does not reveal photos, locations or notes without the keystore. Uninstalling the app (or a keystore reset) makes unsent local data unreadable; the outbox should be synced before. Plain data still exists briefly in memory and in the camera's temporary files until they are deleted. Encrypting a photo costs a few tens of milliseconds in JS; not measured on a device.

## ADR-026: Admin setup — projects, users and assignments from the web (owner request) — Accepted (2026-10-30)
**Context:** On staging the owner logged in as admin and found an empty project list with no way to fill it: no route or screen created a project, a user or an assignment, the home page listed memberships only, and the dev seed is not allowed on staging (ADR-010). The owner asked for this on 2026-10-30. It is **outside the roadmap's listed tasks** and does not approve or start any phase.
**Decision:**
- New `admin` NestJS module, interface only: it owns no tables and calls application services exported by `identity` (users, assignments) and `projects` (projects, zones). Contracts in `packages/shared/src/admin/admin.schemas.ts`.
- Every `/admin/*` route is platform-admin only, enforced on the server by `PlatformAdminGuard`, which re-reads the user so a deactivated or demoted admin is refused at once (not after the 15-minute token of ADR-007). The web reaches them through a BFF proxy limited to `/admin/projects` and `/admin/users`.
- **No admin can be created from the web.** Request bodies are strict (`isAdmin` → 400); the `admin` assignment role is not assignable; admins cannot be deactivated, reactivated or assigned from the web, and an admin cannot change their own account there. Platform admins stay CLI-only (`create-admin`).
- Users: email + display name + initial password (12–128 chars, the `create-admin` rule), hashed with argon2id like `create-admin`. No email is sent. Deactivation revokes refresh tokens; a deactivated user's assignments stay in the table but grant nothing (the membership query joins active users only), so project routes answer 403 immediately; reactivation restores them.
- Projects: name, client, CRS (WGS 84 / UTM only, the existing `ProjectEpsgSchema`), currency (ISO code), locale. The form suggests the values existing projects use (the seed's 32636 / EGP / ar when none exist); the client is never pre-filled. **CRS and currency are fixed after creation** (geometry is stored in the CRS; work orders copy the currency).
- Zones (minimum for zone-scoped roles, Phase 0 fail-closed rule): name only, unique per project ignoring case; no boundary. Supervisor and contractor assignments need one zone of the same project (composite FK, migration 0002); pm and qc must not have one. No migration was needed.
- Every change writes an event (`project.*`, `zone.created`, `user.*`, `assignment.*`); passwords and hashes are never in events.
**Consequences:** Staging can be set up without the seed. A supervisor or contractor assigned to a name-only zone can open the project, but zone-scoped features (Phase 3 sync uses `ST_Intersects` with the zone polygon) give them nothing until the Phase 2 zones screen draws the boundary. Open (owner): see the "Decisions to confirm" list in `docs/PROGRESS.md`.

## ADR-027: Contract and BOQ above projects; one project = one work order (owner, 2026-10-31) — Accepted (2026-10-31)
**Context:** Phase 2 starts (owner, 2026-10-31). The owner explained that the names were swapped from the start: what the app calls a "project" (client, currency) is really the contract, and the work order is the real project (drawing, CRS, zones, supervisors). A second work order in the same area is another place with a completely different design. Earlier owner rules (2026-10-28): work-order items come from the contract at the contract price; an item outside the contract and a quantity above the contract are blocked; the quantity is reserved when the work order is saved; the BOQ is locked after approval; contract fields: name, number, client, currency, dates/duration, PDF. Real sample: `contract boq.xlsx` (199 rows, same layout as the work-order sheet).
**Decision:**
- New top level **contract** (`contracts`, `contract_items`, `contract_attachments`, migration 0007; contracts in `packages/shared/src/contracts/contract.schemas.ts`). Contracts are not project-scoped. **Only platform admins** create a contract, import or edit its BOQ and approve it; PMs read the contract of their project.
- The existing **project** row stays the place where the drawing, CRS, zones, team and execution live (nothing in Phases 1b/3 changes). It now belongs to one contract (`projects.contract_id`, fixed once set) and copies the contract's client and currency at creation (DB trigger checks the currency). Each project holds **exactly one work order**; the UI calls it «أمر التكليف / المشروع». (Enforced with the work-order link in the next Phase 2 step.)
- BOQ lines are `item` (code, description, unit, contract quantity ≥ 0, unit price ≤ 6 decimals, work type) or `heading` (code, optional title). Hierarchy comes from the code (`parentCodeOf`: `2-9-1-1` → `2-9-1`); a priced item may have priced children.
- **Approval is final.** A trigger rejects any insert/update/delete of the lines of an approved contract, a status change back, a currency change and deleting an approved contract. Header fields other than the currency stay editable. Approval needs at least one priced item and writes a full BOQ snapshot event.
- BOQ import reuses the work-order import pipeline (preview → commit, same issues and duplicate decisions); the commit replaces every line of a draft contract. Owner rules on the sample file (2026-10-31), applied to both imports: `مسلسل` is a code header; a row without unit and price (quantity/amount empty or 0) is a **heading** (never a work-order item); zero-quantity items are imported; the work type of each row is authoritative; units typed differently only by spaces/line breaks get the warning `UNIT_FORM_VARIANT` and are kept as typed.
- Prices are in the contract currency without tax; tax and the discount percentages for incomplete items belong to invoicing (Phase 5).
**Consequences:** Admin project creation now takes a contract instead of client and currency. Projects created before Phase 2 have no contract (staging test data «test» / work order 123 is to be deleted, owner 2026-10-31). Next step: link work-order items to contract items (price from the contract, reservation across all work orders of the contract, block outside/over-quantity), then `type_rules`, zones, design-item matching and the web CAD viewer.

## ADR-028: Work-order lines come from the approved contract (Phase 2 step 2) — Accepted (2026-10-31)
**Context:** ADR-027 put the contract above projects (one project = one work order). Owner rules (2026-10-28 / 2026-10-31): same price as the contract; an item outside the contract is blocked; a quantity above the contract is fully blocked; the quantity is reserved when the work order is saved; one work order per project; a draft contract gives nothing ("approve it first"); each contract item at most once per work order; in an Excel import, any difference from the contract (price, description, unit, work type) is an error and the file must be fixed.
**Decision:**
- A work-order line is `{contractItemId, quantity}`. Code, description, unit, unit price and work type are copied from the contract item and cannot be edited; editing a line changes only its quantity. Lines saved before this ADR (no contract item) are read-only (`LEGACY_ITEM`).
- `work_orders` is unique per project. Creating or importing a work order needs the project's contract to be approved; otherwise 409 `NO_CONTRACT` / `CONTRACT_NOT_APPROVED` / `WORK_ORDER_EXISTS`.
- **Reservation:** Σ quantity of every line of a contract item, over every work order of the contract, ≤ the contract quantity. Checked by the application (409 `QUANTITY_EXCEEDS_CONTRACT` with contract/reserved/requested/available) and guaranteed by a trigger (migration 0008) that locks the contract row, so concurrent saves are serialised. Deleting a line or a work order frees its quantity.
- The trigger also rejects a new line without a contract item, a line of another contract, a heading, a draft contract and any copied field that differs from the contract item.
- **Excel import of a work order** keeps the preview → commit flow; each item row is matched by code to the approved contract: `NOT_IN_CONTRACT`, `CONTRACT_MISMATCH` (one per differing field, with the contract value), `CODE_REPEATED`, `QUANTITY_EXCEEDS_CONTRACT` are errors (exclude the row or fix the file). Headings are skipped, and so is an item row with an empty quantity cell (`kind: 'skipped'`, warning `EMPTY_QUANTITY_SKIPPED`, owner 2026-10-31). `acceptedDuplicateCodes` is ignored.
- Line picker: `GET /projects/:projectId/work-orders/contract-items` (`work_orders:write`) lists the priced contract items with contract, reserved and available quantity.
**Consequences:** Phase 3 execution keeps referencing work-order items (no sync change). Tests and the dev seed now create an approved contract before a work order. Next Phase 2 steps: `type_rules`, zones, design-item matching, web CAD viewer.

## ADR-029: The rest of Phase 4 (As-Built editing) starts before Phases 1b, 2 and 3 are approved (owner request) — Accepted (2026-11-01)
**Context:** On 2026-11-01 the owner asked to finish Phase 4 now. The roadmap orders phases strictly. At that date: Phases 0 and 1a are approved; 1b (PR #10) and 3 (PR #17) are merged but **not approved**; Phase 2 is in progress by another account (`sabahyafro-sys`; steps 1–2 merged as PRs #20 and #21; `type_rules`, zones, matching and the web CAD viewer not built); the Phase 4 geometry engine `@ftth/geo` was merged early (PR #5); Phase 5 (quantities) does not exist.
**Decision:**
- The remaining Phase 4 tasks (As-Built contracts, mobile tools, web comparison and approval, As-Built DXF export, property-based tests) are built on `main` at `460b4aa`. No phase is marked approved by this work.
- Phase 2 work is not touched: no contract, BOQ, work-order, `type_rules`, zone-drawing or matching code. Since the Phase 2 web CAD viewer (MapLibre + deck.gl) has not landed, the web gets only the smallest design-vs-As-Built comparison view Phase 4 needs, in its own feature folder (`apps/web/src/features/asbuilt-review`), to be replaced by or moved onto the Phase 2 viewer when it lands.
- Phase 5 does not exist: the approved As-Built length is exposed through a read model and an exported application port (`AsBuiltLengthsPort`), tested against PostGIS; the quantity takeoff itself is not built. The acceptance "takeoff length = approved As-Built length" can only be fully checked in Phase 5.
- Business rules not settled by the owner are taken in their most restrictive form and listed in `docs/PROGRESS.md` (Phase 4) for the owner.
**Consequences:** When Phase 2 lands its viewer, the comparison view should be rebuilt on it; when Phase 5 lands, the takeoff reads route lengths through `AsBuiltLengthsPort` only.

## ADR-030: As-Built edits — immutable edit records, separate approval, approved-state projection — Accepted (2026-11-01)
**Context:** Phase 4 lets supervisors change the drawing As-Built on the phone (move a symbol, edit a route, draw a route, insert a symbol, change a label) and lets the web approve each edit; quantities (Phase 5) must use the approved As-Built route length; the As-Built must export as DXF. Rules: design revisions are immutable; As-Built is separate state with the same feature ids; every change is an immutable event; every mobile write carries `client_op_id`; geometry in the project CRS (plan "قرارات معمارية", CLAUDE.md 3–5). Contracts: `packages/shared/src/asbuilt/asbuilt.schemas.ts`, `docs/phase-4-contracts.md`. Migration `0009_asbuilt.sql`.
**Decision:**
- **One edit = one immutable record** (`asbuilt_edits`, the plan's `geometry_edits`), sent as the sync operation `asbuilt_edit.record` through the Phase 3 push path: same `sync_operations` idempotency (duplicate / `OP_ID_REUSED`), same per-project lock, same pull cursor (`execution_sync_seq`). An edit carries the **full proposed geometry** (project-CRS metres), not a delta: the device collapses an editing session (`@ftth/geo` `EditSession`) into the final shape per feature on save. Kinds: `move` (point), `reshape` (route), `add_route`, `add_symbol`, `label`. No delete tool (not in the roadmap).
- **Separate approval.** An edit changes nothing until approved on the web (plan: "تعديلات الـAs-Built على الشكل ليها اعتماد منفصل"). Approve / reject are final; a rejection needs a reason; nobody reviews their own edit. Approval writes the projection `asbuilt_features` (approved state; a trigger accepts only geometry and labels coming from an approved edit) and an event; both review writes take the project lock and bump the edit's sync sequence so devices learn the decision.
- **Versions instead of silent last-writer-wins.** Each feature has an approved geometry version and label version (0 = design). An edit records the version it was drawn on (`baseVersion`). The server never rejects an edit for a stale base (ADR-024: business conflicts go to review); it flags `BASE_OUTDATED`, and approval of a stale edit is refused (409 `STALE_BASE`): the reviewer rejects it and the supervisor redraws on the current state. This is the most restrictive reading of the plan's "last-writer-wins للشكل": no approved shape is ever overwritten by an edit drawn on an older shape.
- **Added features** get a client-generated UUID that must not exist (`FEATURE_ID_REUSED`); an add is approved like any edit; later edits of an added feature need its add approved first. A rejected add keeps its id; a new attempt uses a new id.
- **Scope.** Recording needs `asbuilt:write` from an assignment; zone-scoped users may edit only features whose design geometry is in their zones (as in Phase 3) **and** whose proposed geometry lies entirely inside their zones (security review M1); adds must lie in their zones. Reviewing needs `asbuilt:review` (qc, pm, admin — assumption); exporting `asbuilt:export` (pm, admin — assumption).
- **Length.** Lengths are PostGIS `ST_Length` on project-CRS geometry rounded to 3 decimals (mm), stored as generated columns like `design_features.length_m`; the device's own length (`@ftth/geo polylineLength`) is display only. The read model "approved route length" = approved As-Built length if the feature has an approved geometry, else the design length of the latest published revision; added routes count once approved. Phase 5 reads it through `AsBuiltLengthsPort` only.
- **DXF export** runs in the CAD worker (job `cad.export_asbuilt`): design features of the latest published revision on their original layers, approved edited geometry on `ASBUILT_EDITS`, approved added features on `ASBUILT_ADDED`, with status texts; written once to storage and downloaded by pm/admin.
**Consequences:** Devices on Phase 3 builds keep working (new response fields default to empty). A newer design revision does not move As-Built geometry: approved edits stay keyed by feature id, and edits of a feature missing from the latest revision are flagged `FEATURE_REMOVED` and left out of the length read model. Open owner decisions are listed in `docs/PROGRESS.md` (Phase 4).

## ADR-031: Martin on staging, on the API host, started apart from the deploy — Accepted (2026-11-01)
**Context:** The owner asked to enable the tile server on staging. ADR-021 and the old `docs/DEPLOY.md` steps assumed a separate `tiles.` host, a DNS record and manual commands on the server. Martin's config had never run against a real server.
**Decision:**
- Martin (`ghcr.io/maplibre/martin:1.14.0`, pinned; 1.16.1 failed to install on the staging server: "failed to extract layer ... UtimesNanoAt .../boot", and 1.15.0 and 1.16.0 share that base layer) joins the staging compose in the `tiles` profile. `bootstrap.sh`, which `Deploy (SSH)` runs on every deploy, adds the missing secrets, sets the `ftth_tiles` password and starts it. Existing secrets are never changed.
- Tiles are served at `/design_features/*` on the API host, so no new DNS record or certificate. Security stays as in ADR-021: Caddy `forward_auth` to `/tiles/verify`, signed one-hour URLs, restricted role, loopback port, nothing else of Martin exposed.
- A Martin failure only warns. Because of the profile, `up --wait` in `ftth-autodeploy` never depends on it, so it cannot roll the app back.
- `bootstrap.sh` checks itself in the public log with an all-zero project and revision: catalog, unsigned 401, signed 200/204, and that the role cannot read tables.
**Consequences:** Production (`infra/ftth.caddy`, Phase 7) may still use a separate host; only `TILES_PUBLIC_URL` differs. The web viewer (Phase 2) still has to be built; it is the first screen that uses `tile-url`. Next ADR: 033 (032 is drawing placement), next migration: 0010.

## ADR-032: Drawing placement — always UTM, always metres, foreign georeference ignored, symbol position from its geometry, correction by control points — Accepted (owner, 2026-10-30 / 2026-11-01); not implemented yet (issue #27)
**Context:** Two real drawings showed placement problems that the current pipeline (ADR-017, ADR-018) does not handle. «مساحى الدراويش» is UTM 36N but carries a CAD-Earth XRECORD (X offset −1540.42, Y offset +3031.79, code 70 = 32636) that made CAD-Earth show it ~3.4 km away; after resetting it, the drawing was still 11.4 m off and was fixed with one GPS point (cabinet 4-5 at 31.016593, 33.015613 → shift −8.61 E / +7.50 N). «مساحي بالم بلازا» (El Arish) is in Egypt 1907 / Red Belt (E ≈ 877,000, N ≈ 937,000), not UTM, although CAD-Earth tags it 32636; its `new-box` block has its geometry ~1,000 km from the block base point, so the insertion points of all 160 boxes are meaningless while the drawing looks right in AutoCAD. The worker reads symbol positions from `e.dxf.insert` (`workers/cad/cad_worker/adapters/ezdxf_reader.py`).
**Decision:**
- **Project CRS is always WGS 84 / UTM** (sites so far: zone 36N, EPSG 32636). A drawing in another CRS (e.g. Egypt 1907 belts) is converted to the project's UTM zone with a datum transformation; it is not rejected. Supersedes the "local coordinates cannot become revisions" consequence of ADR-017 for drawings whose source CRS is known.
- **Drawing lengths are always metres**, whatever `$INSUNITS` declares. This closes the open point of ADR-018: the unit is no longer a PM choice; `$INSUNITS` is kept as information only and a mismatch stays a warning.
- **Georeference stored by other tools is ignored** (CAD-Earth XRECORDs, AutoCAD GEODATA and similar). Only the drawing's own coordinates are used. Reason: such data is hidden from the user, can be stale, wrong (wrong EPSG tag) or applied twice.
- **A symbol's position is the centre of its drawn geometry** (the rendered block's extents), never the INSERT insertion point. This applies to boxes, cabinets and every other block-based feature.
- **Location correction by control points.** The user picks a point on the drawing and enters its Lat/Lon (converted to the project UTM):
  - 1 point → translation only.
  - 2 points (preferred) → translation + rotation; scale too when the user reports a scale problem (two points fix a similarity transform).
  - 3 or more points → translation + rotation + scale, least-squares fit, with the residual of each point in metres.
  - A scale factor further than 0.1 % from 1 shows a warning before it is applied.
- **The original file is never changed.** The correction (control points, transform, author, time) is stored with the mapping and frozen on the design revision like the unit and EPSG (ADR-017); a new correction means a new revision. Corrected copies of a drawing are exported as DXF only.
**Open:**
- Datum parameters Egypt 1907 → WGS 84: the published regional values (ΔX −130, ΔY +110, ΔZ −13 m, accuracy of a few metres) unless the survey office provides local parameters. The control-point correction removes the remaining offset either way.
- Who may correct a drawing's location: PM only, or also supervisors sending GPS points from site for PM approval.
**Consequences:** The mapping screen loses the unit picker and gains a placement panel (source CRS, conversion, control points, residuals). The worker needs the source-CRS detection for Egyptian belts, the datum conversion, geometry-based symbol positions and the removal of foreign georeference. Acceptance and test cases: the two drawings above (cabinet 4-5 within 0.5 m after a one-point correction; all 167 Palm Plaza boxes at their drawn positions).

## ADR-033: Cabinets, rings, shape-based point items, microduct kinds, drawing warnings — Accepted (owner, 2026-11-03); not implemented yet (issue #32)
**Context:** The owner chose the Darawish drawing (`مساحى الدراويش.dwg`) for the golden run instead of Qalyub, whose drawing has known problems. Its content: 5 cabinets (4-4 … 4-8) drawn as circles, lines and text on layer `CAB`; 157 house boxes (124 blocks `box c` / `1-8` / `1-16` on layer `BOX`, one label set each: number, cabinet, fiber type `F4C`, fiber length); 33 rings (thin closed rectangles on layer `BOX`, labels starting with `R`, fiber length `xx M`); 106 joints / connectors (HATCH on layer `Joint`); microduct bundles on layers `1X12w Line` (9,834 m), `1X7w Line` (2,391 m), `1X4w Line` (294 m) and `Single 1w Line` (3,899 m drawn). The program knows only `route`, `box`, `hhi`, `joint`, `mh` (`packages/shared/src/design/feature-types.ts`, migration `0005`), and point items come only from INSERTs or exact texts (`cad-mapping.schemas.ts`). Qalyub also showed routes drawn as several touching pieces (31 curves instead of ~25 routes) and its 17 `sub` blocks are cabinets, not boxes.
**Decision:**
- **New feature types `cabinet` and `ring`** (points). A ring is a single-way microduct laid to a house with no box and no fiber yet; it is its own type and is not counted as a box (owner). Turning a ring into a box later is an As-Built change, not part of this ADR.
- **Cabinets are drawn in different ways** (block, circle + number on a layer, or anything else); the PM maps them on the mapping screen like other items. Qalyub `sub` is mapped to `cabinet`; the plan's "17 boxes" becomes "17 cabinets".
- **Points from shapes:** a `layer` rule to a point type also takes the layer's closed shapes (CIRCLE, HATCH, closed polyline). Shapes on the same layer that touch or overlap form one item (a Darawish cabinet is two circles, two lines and a polyline). `block` rules still win over the layer rule. Every point item's position is the centre of its drawn geometry (ADR-032), including blocks.
- **Microduct kind on routes:** a `layer` → `route` rule carries a `kind` (default: the layer name, editable by the PM, e.g. `1x12w`). Every route keeps its kind; revision totals give the drawn length per kind. Drawn length is used; written length labels are information only (drawings are as-planned and bundles may overlap, e.g. a 4w on part of a 12w).
- **Warnings (the import continues, the user is told):**
  - `ROUTE_SPLIT`: a route drawn as separate pieces meeting end to end away from any item; the message names the nearest cabinet or box and says the lines are broken and must be connected. It does not tell the user how to fix it.
  - `RING_LABEL_MISMATCH`: ring shapes and ring labels do not match one to one (Darawish: 33 shapes, 32 `R` labels).
- **Box type and splitter count are not inferred.** Block names such as `1-8` / `1-16` probably mean the splitter, but the drawing has no legend; the block name is kept as information only until the owner gives the rule.
**Consequences:** Migration `0010` extends the `feature_type` checks (design and As-Built tables). Shared contracts, worker reader, mapping screen (cabinet, ring, route kind) and the revision summary change; i18n keys in ar/en/fr. Golden run on Darawish: 5 cabinets, 124 boxes, 33 rings with one `RING_LABEL_MISMATCH`, 106 joints, drawn length per kind (± 0.01 m), EPSG 32636, under 60 s. Next ADR: 034, next migration: 0011.

## ADR-034: Rabaa golden drawing — main/sub cabinets, existing items, drawing-problem warnings with location and ignore — Accepted (owner, 2026-11-04); amends ADR-033; not implemented yet (issue #32)
**Context:** The owner replaced the Darawish drawing with Rabaa (`جنرال رابعة معدل بعد اضافة الفتح.dwg`) for the golden run. Rabaa is a primary/secondary network: 3 `Main Cab` blocks (Main 1, 3, 4; Outdoor GPON), 73 `Sub Cab` blocks on `CABINET SITE SUB CABINET` plus 8 sub cabinets drawn as block `Sap` on layer `Sap` by mistake (1-1 … 1-8), 50 new handholes (`New CH or HH`) and 15 existing (`Exist CH or HH`, text CH / OLD), joints as hatches (`jont 144`, `joint 36`) and blocks (`JONT 36`), ducts `OUTER DUCT 4 WAY PRIMARY` and `OUTER DUCT 2 WAY PRIMARY`, cable type/length only as labels. Review with the owner found: a joint-144 symbol without a label, a "Joint 144" label on the joint-36 layer, three `JONT 36` blocks labelled "Joint 144" (they are 144), and the 8 cabinets on the wrong layer. The owner fixed these in a corrected copy (`... - مصحح.dxf`, DXF; the original is unchanged). The drawing has local coordinates (≈ 0–8,850 × 0–8,060, `$INSUNITS=1`, no georeference).
**Decision:**
- **Main and sub cabinets are different.** A main cabinet can feed several sub cabinets (here the main is an Outdoor GPON). `cabinet` keeps one feature type with a required role `main` | `sub`, chosen in the mapping rule. The main → sub link is not read from the drawing in this ADR.
- **Existing items are counted** like new ones, with their status recorded (`new` | `existing`), e.g. 50 new and 15 existing handholes. Status comes from the mapping rule.
- **Counting is by the drawn symbol** (block, hatch, closed shape); labels name the item and are checked against it.
- **Every drawing problem names where it is** (coordinates, nearest cabinet / handhole / box) so the user can find it. The import continues. For each problem the user either fixes the drawing and uploads it again, or presses **Ignore on their own responsibility**, after a confirmation saying so; who ignored what and when is recorded. New problems, besides `ROUTE_SPLIT` and `RING_LABEL_MISMATCH` (ADR-033):
  - `WRONG_LAYER`: an item or label on the layer of another type, or one type spread over several layers (e.g. part of the boxes on one layer, the rest on another). Suggestion: move it / unify the layers.
  - `LABEL_MISSING`: a symbol with no label. Suggestion: add the label of its type.
  - `LABEL_TYPE_MISMATCH` (shown as an error): the block name says one type, the label another (`JONT 36` labelled "Joint 144"). Suggestion: correct the symbol or the label.
  - `LABEL_LENGTH_MISSING` (information): a cable label with the type but no length (Rabaa: 44 of 154); lengths written on labels are information only.
- **Rabaa placement:** the owner confirmed the drawing's location and waived the control points for this drawing only. The UTM rule of ADR-032 stays for every other drawing. **Superseded 2026-11-05 (owner):** the location was wrong; the drawing is placed in UTM 36N with one control point, cabinet 1-7 on the owner's KMZ point (30.984507, 32.783249): shift only, dE +472,019.99 m, dN +3,423,813.34 m (four KMZ points that agree fit at rotation 0.04° and scale 1.005; three other KMZ handholes lie 54–239 m from their drawn places and were left out). The golden run uses UTM copies; the originals are unchanged. Trial (owner idea): control points may come from an uploaded KML / KMZ, each placemark matched to a drawing item; adopted if it proves itself (ADR-032 screens).
**Consequences:** The golden run uses two files kept outside the repo: the corrected copy must give 3 main + 81 sub cabinets, 50 new + 15 existing handholes, 24 joint 144, 13 joint 36, drawn length per duct kind (4 way ≈ 23,094 m, 2 way ≈ 11,269 m; ± 0.01 m once recorded), no `WRONG_LAYER` / `LABEL_*` errors, under 60 s; the original must report the 8 `WRONG_LAYER` cabinets, 1 `LABEL_MISSING`, 1 `WRONG_LAYER` label and 3 `LABEL_TYPE_MISMATCH` at their locations. The Darawish drawing was an early trial only and is set aside: ADR-033's Darawish acceptance is replaced by this one. Box type and splitter count are still not inferred (ADR-033). Next ADR: 035.

## ADR-035: Placing a drawing in the program — Red Belt conversion, control points from Lat/Lon or KML/KMZ, map preview with Move / Rotate / Scale, PM and supervisor roles — Accepted (owner, 2026-11-04 / 2026-11-05); completes ADR-032; not implemented yet (issue #27)
**Context:** ADR-032 fixed the rules (UTM, metres, foreign georeference ignored, symbol at its drawn centre, 1 / 2 / 3+ control points) and left two questions open. Placing Rabaa by hand on 2026-11-05 showed the rest of the flow: its local drawing was put in UTM 36N with one KMZ point (cabinet 1-7), and of six other KMZ points three agreed within ~12 m while three were 54–239 m off. The owner then decided how users place a drawing in the program.
**Decision:**
- **Red Belt (Egypt 1907) conversion** uses the published general parameters (ΔX −130, ΔY +110, ΔZ −13 m; a few metres). No local parameters are sought: the control points remove what is left. Drawings already in a UTM zone are not converted. ADR-032's first open question is closed.
- **Control points come from two inputs:**
  - typed Lat/Lon against a drawing item picked from a list (cabinet, handhole, joint, box …) or a point clicked on the drawing;
  - an uploaded **KML / KMZ**: its Point placemarks are listed and the user matches each to a drawing item; a placemark whose name equals an item's code or label is suggested (e.g. "Cab 1-7" ↔ cabinet 1-7, "04B" ↔ handhole 04B). KML / KMZ is an input only; corrected drawings are still exported as DXF only.
- **Transform** as ADR-032: 1 point = shift; 2 = shift + rotation (scale only on request); 3 or more = best fit. Every point shows its error in metres; a point far from the others is flagged and the user can leave it out (Rabaa: three KMZ handholes). A scale change above 0.1 % is warned before saving.
- **Map preview before saving:** the drawing is shown over a map at its new place with the points and their errors, so the user checks it carefully. Next to it three tools — **Move, Rotate, Scale** (as in CAD-Earth) — adjust the placement by hand; a hand adjustment is recorded as such, on top of the points. **Base map:** OpenStreetMap for now (free, no account; owner 2026-11-05). The base map is a switchable list so satellite imagery can be added later without changing the screen: Esri World Imagery (free account) or Google satellite (official Map Tiles API: key and billing account, owner's choice). Unofficial Google Earth tiles are not used.
- **Who:** a PM (`design:write`) places a drawing directly. A supervisor may send a GPS point from site for an item; it waits as a proposal until a PM accepts it (then it becomes a control point) or rejects it. ADR-032's second open question is closed.
- **Recorded and frozen:** the placement (source CRS, conversion, points with their source — typed, KMZ placemark, supervisor GPS — errors, hand adjustment, author, time) is stored with the mapping and frozen on the design revision; changing it builds a new revision. The drawing file itself never changes.
- **Always metres:** the drawing-unit picker leaves the mapping screen; `$INSUNITS` is shown as information only (ADR-032).
**Consequences:** shared contracts and migration `0012` (placement on the mapping and the revision; supervisor point proposals); worker: source-CRS detection for the Egyptian belts, the general-parameter conversion and the transform at build; web: placement panel, KML / KMZ reading and matching, a map preview (MapLibre, ahead of the Phase 2 CAD viewer) with Move / Rotate / Scale; mobile: "send my GPS point for this item". Acceptance: Rabaa built from its original local file with cabinet 1-7's KMZ point equals the UTM golden run (counts, lengths, problems; cabinet 1-7 within 0.01 m); Palm Plaza (Red Belt) lands within a few metres of its true place before any point and within 0.5 m at its control points after them. Next ADR: 036, next migration: 0013.

## ADR-036: Subcontractors — shared list, registration on a work order, capped quantities, dated prices — Accepted (owner, 2026-11-07); part 1 of 3
**Context:** Phase 2 lists "client and subcontractor prices". The client price is the contract price (ADR-027, ADR-028). Before this ADR a subcontractor existed only as a user role (`contractor`, no permissions) assigned to a zone; there was no company record to carry prices. The owner answered nine questions on 2026-11-07, one at a time.
**Decision (owner):**
- Only platform admins register a contractor and later edit its quantities and prices; PMs read (`contractors:read`).
- Contractors are a **shared list**, entered once: name, contact person and phone (required), commercial register and tax card (optional). On each work order (أمر التكليف / المشروع) the admin picks a contractor from the list and records the **registration date** and the **lines** (required).
- A contractor line is a **work-order line** (so the contract's description and unit) plus a **scope of work** (نطاق الشغل, free text; empty = the whole line). One contract line can be split between contractors by scope (owner's example: box item 2-12-4-8 → fix bracket / install box / splice box). The owner has no predefined breakdown per item, so the scope is written in the contractor's sheet.
- **Quantity:** per work-order line and scope, Σ over every contractor ≤ work-order quantity. A line given whole and scoped lines never mix on one work-order line.
- **Price:** the scopes' prices on one work-order line add up to **at most the contract price** (owner). A scope counts at the highest price ever recorded on it (any contractor, any date); a whole line counts as one scope.
- Contract BOQ, work-order lists and **contractor lists are uploaded as sheets**, never typed line by line (owner). Contractor sheet columns: code, description, unit, scope, quantity, price; a split line appears on several rows with the same code. Rows are checked like the work order against the contract (any difference in description or unit is an error) plus the scope rules, before saving.
- **A price can change from a date**; work before that date keeps the old price. Prices are a dated history, never overwritten.
- (Part 2) In each execution update the **supervisor picks the contractor** who did the work, among the contractors on that line. A quantity above that contractor's quantity is **rejected** (not flagged), and the contractor's quantity must be raised first.
- (Part 3) The contractor gets a **read-only login**: its own lines, quantities, prices, recorded work with QC status and reason, and its invoices (Phase 5). Never client prices or other contractors; enforced on the server.
- Active / suspended status was offered; the owner left it out.
**Confirmed by the owner (2026-11-07):** scopes are compared after normalising spaces, case and Arabic letter forms (`scopeKeyOf`); heading rows and rows with an empty quantity in a contractor sheet are skipped as in the work-order import; an uploaded sheet is kept when its registration is removed. **Assumptions (most restrictive reading, to confirm):** contractor names are unique ignoring case and outer spaces; a line quantity is above 0; the registration date never changes (remove and register again); the first price starts on the registration date and each new price strictly after the latest one (no back-dating); a registration or line can be removed while no work is recorded on it (part 2 adds that check); a work-order line given to a contractor cannot be removed, nor reduced below the contractors' sum, and a work order with contractors cannot be deleted.
**Consequences:** shared contracts `packages/shared/src/contractors/contractor.schemas.ts` and the import field `scope`; migration `0013_subcontractors.sql` (0012 is PR #42's placement) with triggers that lock the work-order row for the per-scope quantity cap and the scope price sum, check dates, keep prices append-only and require a price on every line, plus `contractor_import_files`; API module `contractors` (contractor list, sheet preview / commit, quantity edit, dated price, removals, PM read route); admin screens (contractor list, contractors section, upload page) and a PM read-only page. Part 2 changes the execution sync contract (Phase 3) and the mobile update flow; part 3 the permissions of the `contractor` role and a link from user to contractor. Next ADR: 037, next migration: 0014.


## ADR-037: Placement items read from the uploaded file; supervisor GPS point proposals — Accepted (owner, 2026-11-08); completes ADR-035
**Context:** Placing Rabaa on staging (2026-11-08) showed that the placement screen listed items only from a built revision of the file, while a project allows one draft at a time: the user had to build, pick, discard and build again. ADR-035 also left the supervisor's "send my GPS point" undone. The owner answered the open questions one at a time on 2026-11-08.
**Decision:**
- **Items from the file:** the placement screen lists point items from the uploaded file itself — its extracted rows (`cad_inserts`, `cad_texts`, `cad_curves`) classified by the file's **saved mapping rules** exactly as the build does (block rule before layer rule for inserts; text rules; closed shapes on a point layer grouped when their extents are within 0.05 m, keyed by the smallest handle, centred on the joint extents). No revision is needed: link the points, then build once. Codes found by the build are not known yet; nearby texts (`names`) still drive the KML / KMZ suggestions. Route lines for the preview are the curves on route layers. Without a saved mapping the list is empty and the screen asks to save the rules first.
- **Supervisor GPS point (owner):**
  - Any supervisor assigned to the project may send a point, for an item in any zone (zones have names only; revisit with the zone boundaries, point 2-ج).
  - Only for point items: cabinet, handhole (hhi), manhole (mh), joint, box. Never routes. (`ring` excluded — assumption.)
  - The phone refuses a fix whose reported accuracy is worse than **±5 m** and shows the live accuracy; the server refuses it too.
  - A photo is **optional**; when attached it is a watermarked photo like update photos and is shown to the PM.
  - The point is sent offline-first like any update (`client_op_id`, idempotent), for an item of the **published** revision on the phone.
  - A PM (`cad_files:write`) accepts or rejects (with a reason). Accepting adds a control point (`source: gps`) to the mapping of the file that revision was built from (a new mapping version); it does **not** build — the PM presses «ابني» when ready, e.g. after several points.
  - Several accepted points on the same item: the **last accepted** counts; it replaces earlier GPS points on that item in the mapping, and every proposal stays in history.
**Security review (2026-11-08):** proposals and their photos are read by PMs only (`cad_files:write`), as they carry other supervisors' fixes and site photos from every zone; a push answer reveals whether a feature id exists in the project (accepted with "any zone").
**Assumptions (to confirm):** `ring` is not offered; an accepted GPS point replaces only earlier GPS points on the item, not typed or KML points (the PM can exclude those); a proposal can be decided once.
**Consequences:** shared contracts (`placement.schemas.ts`: `PlacementDrawing.mappingVersion` replaces `revisionId`; new `gps-proposal.schemas.ts`; sync op `placement_point.propose` and rejection codes); migration `0014_gps_proposals.sql` (`gps_point_proposals`, append-only decisions; `execution_photos` may belong to a proposal instead of an update); API: placement items from the file, proposals list / accept / reject, sync handling; web: placement list without a revision, a proposals panel on the mapping screen; mobile: «ابعت نقطتي» on a point item with a live accuracy gate and an optional photo. Next ADR: 038, next migration: 0015.

## ADR-038: Drawing errors block publishing; fix on the program page or in AutoCAD; publish checklist — Accepted (owner, 2026-11-08); amends ADR-034 (no more Ignore) and ADR-017 (publish conditions)
**Context:** Reviewing Rabaa's draft on staging (131 problems: 59 `ROUTE_SPLIT`, 9 `WRONG_LAYER`, 7 `LABEL_MISSING`, 3 `LABEL_TYPE_MISMATCH`, 53 `LABEL_LENGTH_MISSING`) the owner decided that a drawing with problems cannot be adopted, that coordinates must be right first, and how problems get fixed.
**Decision (owner):**
- **Every problem is an error.** Severity no longer decides anything: any problem the build finds blocks publishing. **Ignore on the user's own responsibility (ADR-034) is withdrawn**; ignores already recorded no longer count.
- **The upload is accepted** and a report lists every error with its **type, description, what is required to fix it, and where** (drawing and project coordinates, nearest named item).
- **Fix on the program page.** The PM corrects errors in the program; the drawing file never changes. Each correction is stored separately (who, when) with the file's mapping and applied at build, then frozen on the revision. Tools, one per problem:
  - `WRONG_LAYER`: move the item or label to the suggested layer (or another chosen layer). **Only to a layer whose rule makes it a feature type or a label** (owner 2026-11-09): a layer without a rule, or with `ignore` / `background`, would drop the item before the checks and hide its error; the API refuses it (`LAYER_HAS_NO_RULE`) and the build fails on it with the frozen rules;
  - `LABEL_MISSING`: type the label;
  - `LABEL_TYPE_MISMATCH`: edit the label, or place an item of the label's type at the spot;
  - `LABEL_LENGTH_MISSING`: type the length into the label;
  - `ROUTE_SPLIT`: merge the pieces that meet end to end into one route; a route that needs a new path is fixed in AutoCAD.
- **Fix in AutoCAD when needed.** «نزّل الملف بالتصليحات» exports a **DXF** = the original drawing + every correction made on the page + a layer `ERRORS` with a marker and description at each remaining error. The drafter fixes the rest and the PM uploads it as a **new version of the same drawing**: mapping rules and control points are carried over; corrections already inside the file are not applied again. The system warns when a new version lacks corrections made earlier on the page. The cycle repeats until no error is left.
- **Publish only when every condition holds**, shown as a ✅ / ❌ checklist before «نشر» (button locked until all ✅); the server refuses with a clear reason:
  - coordinates right, as agreed in ADR-032 / ADR-035: project UTM or Red Belt converted (unknown source CRS refused); a placement frozen on the revision with at least one control point in use (1 shift, 2 shift + rotation preferred, 3+ best fit; error per point shown, far points flagged and left out; scale change above 0.1 % warned; map preview checked);
  - **zero drawing errors** after the corrections;
  - open items acknowledged (as today) and the PM's review.
- No metre limit for control-point errors was agreed; none is set.
- Published revisions are not affected.
**Consequences:** shared contracts (problem report with description / required fix per code in ar/en/fr; drawing corrections; publish blockers `PROBLEMS_OPEN`, `PLACEMENT_MISSING`, `CRS_UNKNOWN`; CAD file `previousCadFileId`); migration `0015` (append-only `cad_file_corrections`, frozen on the revision; `cad_files.previous_cad_file_id`); worker: apply corrections before classification and checks, DXF export job with corrections and `ERRORS`; API: corrections add / withdraw, export, upload as new version (copy mapping and placement, missing-corrections warning), publish gate, Ignore routes removed; web: error report, fix tools on the problems page, publish checklist. Point 1-ب (un-ignore) is dropped. Next ADR: 039, next migration: 0016.

## ADR-039: «عارض الرسومات» — the drawing viewer canvas on the design revision page, fixing errors on the drawing — Accepted (owner, 2026-11-09); builds on ADR-038
**Context:** The owner wants to fix drawing errors while seeing them on the drawing, not only from the error table. The existing map on the mapping screen («عارض الإحداثيات و KMZ», ADR-035) shows routes as lines and items as dots over OpenStreetMap; it is not a drawing viewer. The owner placed the viewer in Phase 1 (drawing upload) and in every later phase that needs it.
**Decision (owner):**
- **A canvas at the top of the design revision (draft) review page**, for every drawing, shows «عارض الرسومات»: the drawing exactly as drawn — symbols and blocks with their real shapes, lines, polylines, circles and arcs, hatch outlines, texts — in the drawing's colours; a layer list with on/off toggles; zoom and pan.
- **«اعرض الموضع على الرسمة»** beside every problem place zooms the canvas to that place and marks it. Problem places are marked on the drawing.
- **Fix on the drawing:** clicking a marked place opens the same ADR-038 tools (move to a layer with a rule, type a label, edit a label or place an item, type a length, merge route pieces), for every problem type. A correction saved from the canvas is the same correction as from the table (one list, same rules: file unchanged, who / when, withdrawable, applied at «طبّق التصحيحات وابنِ من جديد», no publishing until zero errors).
- **Immediate preview (owner: «أ طبعا»):** after saving, the canvas shows the corrected drawing at once (an item moved to a layer takes that layer's colour and its error mark goes; typed labels appear); the correction becomes official only after the rebuild.
- Not free CAD editing: drawing from scratch, advanced commands and printing stay in AutoCAD (ADR-038 part 3).
**Technical choices:** the worker job `cad.render_view` flattens model space with ezdxf (blocks exploded, curves to polylines, texts kept), groups shapes by top-level handle and stores gzip JSON (`DrawingView`) per CAD file; the API queues it on request and serves it (`cad_files.view_*` columns); the web draws it on an HTML canvas (no new map library), drawing units, with picking by handle. Background tiles are not used for it.
**Consequences:** shared contracts `drawing-view.schemas.ts`, job `cad.render_view`; migration `0016` (`cad_files.view_status / view_job_id / view_storage_key / view_size_bytes / view_error_code / view_rendered_at`); worker render job; API `GET/POST …/cad-files/:f/view`, `GET …/view/status`; web canvas viewer and «اعرض الموضع على الرسمة» on the problems table. Next ADR: 040, next migration: 0017.

## ADR-040: Two drawings per work order — General (رئيسي) and Secondary (ثانوي); their reading rules, checks and quantities — Accepted (owner, 2026-11-11); extends ADR-032/035/038/039
**Context:** Until now a project had one CAD file per design revision and one draft at a time. The owner explained (2026-11-11) that every work order has two drawings, the General (main network: handholes, joints, the feeder cable to every cabinet) and the Secondary (from each cabinet to the building boxes), and walked through both drawings of Al-Fath (Rabaa) screenshot by screenshot. Layer, block and text-layer names below are the Al-Fath examples: they change from drawing to drawing; the PM maps them per file (ADR-014/033), the rules are about meaning.
**Decision (owner):**
- **Structure.** Contract → several work orders; work order = project. Each work order has exactly **one General and one Secondary** (one file per kind). Uploading a General when one exists asks «is this a new version of this work order's General?»: yes = new version, no = refused; same for the Secondary. Both go through the normal processing (upload, mapping, placement, build, errors, corrections, publish conditions of ADR-032/035/038). One can be uploaded and corrected before the other exists, but **publishing is only for both together**, with zero errors in both. The Secondary's placement is set automatically from the cabinets shared with the placed General (same name → control point), with the per-point error of ADR-035; the PM can add or remove points. After publishing, the supervisor is asked «رئيسي ولا ثانوي» and works on the chosen drawing.
- **Shared cabinets.** A cabinet appears in both drawings and is matched **by its name** (label, e.g. 1-7). A name in one drawing but not in the other, or a different cabinet count, is an error. Work recorded on a shared cabinet in one drawing cannot be recorded again in the other.
- **Upload questions per kind.** General: «is the whole route pulled through existing pipes, or is there a part with new pipes that needs trenching?». No = the whole route is *pull*; yes = the trench parts are marked on «عارض الرسومات» with their length, the rest stays *pull* (one route can mix both). Secondary: no question; everything is *trench*; a different case shows up when the supervisor records the work.
- **General reading:** duct routes (any layer the PM maps); handholes = symbol + number (e.g. 04A) + type from the list DH (70×70×70 cm inside), HH-I, HH-II (CH), MH-I…MH-IV; joints inside handholes (e.g. joint up to 144 fibres); the main cable (e.g. 144 or 36 core) is branched at each joint into one cable per cabinet (e.g. 12 core) and continues with the remaining fibres; every segment between two points carries a **bundle label** (length, type, duct size, e.g. «500M/4way 16/12») and a **cable label** (length, cores, e.g. «520M/144Core F.O»); «SP n» on the main cable = spare cores.
- **Secondary reading:** box = box symbol; its **name is its number** under the cabinet written next to it (e.g. cabinet 1-3, box 9); a box belongs to the cabinet written on it even if it sits in the neighbouring zone. Box **type comes from the symbol's drawn shape** (not its block name, not global): the program groups boxes by shape with a picture and a count, the PM picks the type for each shape (e.g. «بوكس 8 فرعة بسبليتر 4»), and a type text is shown next to each box in the viewer and in the downloaded DXF. Fibre cable per box (e.g. F4C = 4 core) with its length from the cabinet. Bundles 1way / 7way / 12way / 24way with a label = type + duct size + length; the **written length counts**. One **connector per 1way** leaving another bundle (two drops from one point = two connectors, whatever the symbols drawn). Bundle end «SPn(7/3.5)» = n spare singles; every spare gets **two end caps** of its size (bundle end + cabinet side). Cabinet circles: name, type (e.g. 22U = body 22), number of boxes (e.g. 22B); «nP» is information only. Every cabinet has a **zone** (any line around the cabinet and its boxes; open lines allowed; colour free; display only). One box protector («خوصة») per box, not drawn.
- **Cabinet contents (secondary quantities), example 1-7:** body (22U), concrete base, Main ODF, one fusion splice + pigtail + coupler per core of the incoming cable terminated on the ODF (12), LGX splitters (ratio = total split 1:32 or 1:64 ÷ box splitter ratio, e.g. 1:8; count = ceil(boxes ÷ outputs), e.g. 3) on a 4U rack chassis (up to 12 LGX), patch cords Main ODF → each LGX, Secondary ODF (≥ outputs), patch cords for the **used** LGX outputs (22), one 4-core building cable and one box (splitter 1:4) per box, 88 subscriber outputs.
- **Trench / pull quantities:** trench length = bundle length − 4 m (connector → box) or − 3 m (cabinet → connector); a shared path is dug once; volume = length × width × depth of the excavation item (m³). *Pull* segments have no trench quantity.
- **Checks — errors (block publishing):** any text whose content contradicts its layer's type (e.g. «Joint 144» on a joint-36 layer, a bundle label type ≠ the line's layer); handhole without a type or with a type outside the list; handhole written but not drawn; two boxes with the same number under one cabinet; a box without a 1way reaching it; cabinet box count written ≠ boxes drawn under it; cabinet without a zone; spare cores written ≠ main cores − branch cores; cable shorter than its bundle or spare under 15 m; shared-cabinet name or count mismatch between the two drawings. **Warning only:** cable longer than its bundle by more than 30 m. **No check:** written bundle length vs drawn length (written counts); zone shape.
**Consequences:** delivered in parts, each with its own PR: (A) structure — drawing kind per CAD file, versions, one draft per kind, publish both together, supervisor choice; (B/C) reading the General and the Secondary; (D) the General upload question and trench marking on the viewer; (E) box type by shape; (F) the checks; (G) automatic Secondary placement; (H) quantities against the work-order items (with Phase 2 points 2-ب and 2-د). Next ADR: 041, next migration: 0018.

## ADR-041: Reading the General and the Secondary by meaning — text roles, zone layers, feature readings, the ADR-040 checks — Proposed (architect, 2026-11-11); technical design of ADR-040 parts B, C and F; open questions below go to the owner
**Context:** ADR-040 gave the owner's meaning of both drawings. The mapping (`cad-mapping.schemas.ts`) only says which layers are which feature type or `label`; a label layer has no meaning, so a box code is "any N-N text near the box" (ADR-019) — wrong for the Secondary, where that text is the cabinet name. Layer and block names change between drawings; the PM maps them per file. The design therefore puts the meaning on the **mapping rules**, read by the worker per drawing kind; the business rules are ADR-040's, only the mechanics are decided here.
**Decision (technical):**
- **Mapping additions** (`layer` rules only; `cad-mapping.schemas.ts`, `text-roles.ts`):
  - `textRoles: TextRole[]` (≥ 1, unique) — what the layer's texts mean. Roles: `box_number`, `box_cabinet`, `box_cable_type`, `box_cable_length`, `bundle_label`, `bundle_spare`, `cable_label`, `cable_spare`, `handhole_number`, `handhole_type`, `cabinet_info`. Allowed when the target is `label` or the role's own feature type (`TEXT_ROLE_FEATURE`, e.g. `cabinet_info` on the cabinet layer CABINA). One layer may carry several roles (Al-Fath EXCH = bundle_label + cable_label + cable_spare). `cabinet.role` (main/sub) is unchanged; the new key is separate on purpose.
  - `ways: 1…288` on `route` rules — the bundle type (1way, 7way, 12way, 24way; General «4 way»). Suggested from the layer name (`suggestBundleWays`). `kind` stays free text for totals.
  - target `zone` (Secondary): curves around a cabinet and its boxes; never a feature, not a move-layer target.
  - Roles allowed per kind (`TEXT_ROLES_BY_KIND`); `zone` only in a Secondary. The API refuses others on PUT …/mapping (422, `ROLE_NOT_FOR_KIND` / `ZONE_NOT_FOR_KIND`, `mappingKindProblems`). Role suggestions come from the layer's sample texts (`suggestTextRoles`, ≥ 30 % of samples read).
  - **Reading mode** (`readingModeOf`): `legacy` when no rule has `textRoles` and none targets `zone` — the build is exactly Phase 1; `roles` otherwise. Old mappings and revisions keep working unchanged; the web must keep `textRoles` / `ways` when it re-saves a rule.
- **Reading a text** (`readRoleText`): whole trimmed text, the first role in `TEXT_ROLES` order (among the layer's roles) whose pattern matches; no match = the text means nothing (never guessed). Formats are the owner's examples: «9», «1-3», «F4C», «398M», «1way 7/3.5» + «10.0M» (Secondary length is its own text), «500M/4way 16/12», «520M/144Core F.O(…)», «SP 48», «SP3(7/3.5)», «04A» / «CH01», «HH1» / «DH» / «CH» / «MH-IV», «1-7» «22U» «22B» «2P». Written lengths become metres with 3 decimals as strings (`writtenMetres3`, no floats). TS (`text-roles.ts`) and Python (`text_roles.py`) carry the same patterns and the same test table.
- **Linking role texts to features** (worker, after corrections are applied): candidates are features of `TEXT_ROLE_FEATURE[role]`; radius = ADR-019 `link_radius_m(text height)`; distance to the point, or to the line for routes (STRtree as `text_links.py`). Per role, pairs are made **one-to-one, nearest first** (the `pair_labels` algorithm, ties by handles): a feature takes at most one text per role — except `bundle_label`, where a route takes one type text and one length-only text, and `bundle_spare`, which a route takes up to two (one per end). A text goes to at most one feature. Texts on role layers are **not** written to `text_links` (no review items) and are left out of the Phase-1 `labels_for` pairing and `_labels_without_length`; every other Phase-1 check runs as before in both modes.
- **What is stored** (`feature-reading.schemas.ts`): `design_features.attrs.reading` = `{of: 'box', cabinet, number, cableCores, cableLengthM}` | `{of: 'route', ways, labelWays, ductSize, writtenLengthM, cableCores, cableLengthM, spareCores, spares[], connectors}` | `{of: 'hhi', number, type, typeText}` | `{of: 'cabinet', name, type, boxCount, ports, boxesDrawn, zoneHandle}`, each with `texts` (handles per role). Feature `code` in roles mode: box = `boxCode(cabinet, number)` ("1-3/9"; a box belongs to the cabinet written on it wherever it sits), hhi = number, cabinet = name. `design_revisions.counts.reading` (`ReadingTotalsSchema`) = bundles per ways/duct size with Σ **written** length, connectors, spares and end caps per size, cables per cores, handholes per type — kept for part H. No new columns.
- **Counting (Secondary):** a **connector** = a 1way route (rule `ways` = 1) end lying within `CONNECTOR_TOUCH_M` of a route of another `ways` (anywhere on it, not only its ends); each end counts once, two drops from one point = two, drawn connector symbols are not used. A **spare** «SPn(size)» = n singles of that size; **end caps** = `END_CAPS_PER_SPARE` (2) × n. A **zone**: zone curves touching within 0.05 m form one group; its area is the convex hull of its vertices (open lines allowed); a cabinet has a zone when it lies in a group's hull (smallest hull wins → `zoneHandle`). `boxesDrawn` = boxes whose `box_cabinet` has the cabinet's `cabinetNameKey`. `CONNECTOR_TOUCH_M` and `BOX_REACH_M` are technical tolerances, set and recorded by the worker on the Al-Fath golden run.
- **Checks** (worker, roles mode; codes in `drawing-problems.ts`; `params` per place in `DrawingProblemParamsSchema`). Place `handle` = the text to fix for text-fixed problems, else the symbol; `params.featureHandle` names the other one.
  Each line: code — drawing kind — when — place → fix tool (ADR-038). All block publishing except the last.
  - `LABEL_TYPE_MISMATCH` (Phase-1 code, extended) — both — a route's `labelWays` ≠ its rule `ways` (`params` role, expected, found); points as in Phase 1 («Joint 144» on a joint-36 layer) — label text → `set_text`, or `move_layer` of the route.
  - `LABEL_MISSING` (extended) — both — a required role text is missing: box `box_number` / `box_cabinet`; hhi `handhole_number`; **sub** cabinet `cabinet_info` name (`params.role`, `field`); `suggestedLayer` = a layer carrying the role — symbol → `add_text` on `suggestedLayer`.
  - `LABEL_LENGTH_MISSING` (extended) — both — a route with a bundle type but no written length, or a cable label without length — type text → `set_text` (the combined «455M/12way 7/3.5» form is accepted).
  - `HANDHOLE_TYPE_MISSING` — general — hhi without a type text — symbol → `add_text`.
  - `HANDHOLE_TYPE_UNKNOWN` — general — type text outside DH, HH-I (HH1), HH-II (CH), MH-I…MH-IV — text → `set_text`.
  - `HANDHOLE_NOT_DRAWN` — general — `handhole_number` text with no hhi within its radius — text → `add_item` on a hhi layer.
  - `BOX_NUMBER_DUPLICATE` — secondary — same `number` under the same `cabinetNameKey`; one place per box — number text → `set_text`.
  - `BOX_NOT_REACHED` — secondary — no 1way end within `BOX_REACH_M` of the box — symbol → AutoCAD.
  - `CABINET_BOX_COUNT_MISMATCH` — secondary — written «nB» ≠ `boxesDrawn` — «nB» text → `set_text`.
  - `CABINET_ZONE_MISSING` — secondary — cabinet inside no zone group (also when no `zone` layer is mapped) — symbol → AutoCAD, or map the zone layer.
  - `SPARE_CORES_MISMATCH` — general — «SP n» ≠ main cores − Σ branch cores (`expected`, `found`, `mainCores`) — SP text → `set_text`.
  - `CABLE_SLACK_TOO_SHORT` — general — per route with both lengths, cable − bundle < `CABLE_SLACK_MIN_M` (15; a shorter cable included) — cable label → `set_text`.
  - `CABLE_SLACK_TOO_LONG` — general — cable − bundle > `CABLE_SLACK_WARN_ABOVE_M` (30) — cable label → `set_text`. **Warning: does not block.**
  Compared as decimals; 15 and 30 themselves pass. *Spare cores (provisional, see Q4):* main cores = cores of the cable label on the route the «SP n» text links to; branch cores = Σ cores of the cable labels (one per route) with fewer cores than the main.
- **Blocking is decided by the code** (`DRAWING_PROBLEM_BLOCKS`, `blocksPublishing`), never by the stored severity (Phase-1 codes are stored `warning` and still block, ADR-038). `DrawingProblemList.total` and the readiness counts are **blocking places only**; `warningTotal` / `PublishReadiness.warningCount` show the rest.
- **Cross-drawing check (API, needs both drafts):** at readiness and publish the API reads the **sub** cabinets' `code` of both open drafts and runs `compareCabinets`: ok when both counts are equal, no cabinet is unnamed and every name (`cabinetNameKey`) is in both. New check key `cabinets_match` (not ok without the other draft; count = unnamed + names missing, both sides) and `PublishReadiness.cabinets`; publish refuses with `CABINETS_MISMATCH` + the comparison, checked after both drawings' own blockers and before `OPEN_ITEMS`. A legacy-mode drawing has no cabinet names, so it cannot pass: the PM maps a `cabinet_info` layer (or names the cabinets with `add_text`).
- **Database:** migration `0020_drawing_problem_codes.sql` widens the `cad_file_corrections.problem_code` check to the new codes. Everything else uses existing jsonb columns.
**Golden run (fixtures `fixtures/cad/alfath/*.dxf`, local only, skipped when absent):** Secondary — 197 boxes, every one under 8 cabinets 1-1…1-8 with «nB» = boxes drawn (0 `CABINET_BOX_COUNT_MISMATCH`), 13 `LABEL_TYPE_MISMATCH` (bundle labels), 0 `BOX_NOT_REACHED`, 187 connectors (drawn symbols: 150, not used), 187 spare singles → 374 end caps; `BOX_NUMBER_DUPLICATE`, `CABINET_ZONE_MISSING` and the Phase-1 counts are recorded on the first run. General — 7 handholes (3 HH-I, 4 DH), 0 `HANDHOLE_TYPE_*`, 1 `HANDHOLE_NOT_DRAWN` (CH01), 4 `LABEL_TYPE_MISMATCH` («Joint 144» on jont 36), 12 bundle/cable pairs with 1 `CABLE_SLACK_TOO_LONG` (450 vs 670 m) and 0 `CABLE_SLACK_TOO_SHORT`, `SPARE_CORES_MISMATCH` 0 (48 = 144 − 8 × 12), 8 sub cabinets on layer Sap with no name → 8 `LABEL_MISSING` (cabinet_info / name) and `cabinets_match` not ok (general 8 unnamed, secondary 8 named) until named.
**Open questions (owner; not built until answered, the safe reading is used meanwhile):**
1. Main cabinets: are only sub cabinets shared and compared between the drawings, and do main cabinets need a name? (Now: sub only.)
2. Other spellings of handhole types: HH2, MH1…MH4, «HH I»? (Now: canonical names + HH1, CH only; others = unknown type, an error.)
3. A route with no bundle label, or a General segment without its cable label: error? (Now: not checked; counted as `withoutLength` in the totals.)
4. Spare cores with several main cables, a main cable relabelled with fewer cores after a joint, or several «SP» texts: which cables are the branches? (Now: the provisional rule above.)
5. A box whose written cabinet is not a cabinet of the drawing, a cabinet without a written box count, a box without its cable type / length: errors? (Now: not checked.)
6. Two cabinets with the same name in one drawing: error? (Now: not checked per drawing; the count comparison still runs.)
7. Box numbers «09» and «9»: the same box? (Now: compared as written.) Display of a box identity: «1-3/9»?
8. Connector and end-cap size: the 1way's duct size from its label — confirm. (Now: from the label; null when the 1way has no size.)
**Consequences:** shared contracts (this change): `cad/text-roles.ts`, mapping `textRoles` / `ways` / `zone`, `design/feature-reading.schemas.ts`, ten new problem codes with params and blocking flags, `counts.reading`, check key `cabinets_match`, blocker `CABINETS_MISMATCH`, readiness `cabinets` / `warningCount`, list `warningTotal`. Worker: `text_roles.py`, role linking, readings, codes, counts and checks per kind. API: kind validation of the mapping, blocking totals, the cabinets comparison in readiness and publish. Web: roles / ways / zone on the mapping screen, fix tools and messages for the new codes, warnings shown apart, the cabinets row of the checklist; i18n ar/en/fr. Next ADR: 042, next migration: 0021.
**Owner answers to the open questions (2026-11-11) — principle: anything unclear is an error and is flagged:**
1. Only **sub** cabinets are compared between the drawings (as built).
2. A handhole type written another way («HH2», «MH1», «HH I») stays HANDHOLE_TYPE_UNKNOWN until the PM confirms which list type it is; the confirmation (`handholeTypeAliases` on the handhole_type layer rule) applies to every handhole with that spelling in that drawing.
3. A route with no bundle label, and a General segment with no cable label: LABEL_MISSING (error).
4. Several main cables: each main cable's spare cores are computed from the branch cables leaving that cable only.
5. A box naming a cabinet that is not in the drawing: BOX_CABINET_UNKNOWN; a cabinet with no written box count: LABEL_MISSING (`field` box_count) with the boxes drawn under it as `suggested`; a box with no cable type or length: LABEL_MISSING.
6. Two cabinets with the same name in one drawing: CABINET_NAME_DUPLICATE.
7. Box numbers equal once leading zeros are dropped («09» and «9») under one cabinet: BOX_NUMBER_DUPLICATE.
8. Connector and end-cap size = the 1way's duct size from its label; a 1way label with no size: CONNECTOR_SIZE_MISSING.
Migration `0021` widens the correction problem codes.
Implementation of the answers: one LABEL_MISSING place per feature (it names the first missing text: identity first, then cable / label); a route with only a length text has no bundle label; spare cores are checked per route network (route ends within 0.5 m, or ends of two routes within 6 m of the same joint / handhole symbol — `NODE_REACH_M`, tuned on Al-Fath where the main is cut at handhole 04B) and, when a network holds several main cables, each route goes to the main cable it is fewest pieces away from; an alias written two ways with different types is dropped (text stays unknown); BOX_CABINET_UNKNOWN and CABINET_NAME_DUPLICATE consider main cabinets too; `found` of BOX_NUMBER_DUPLICATE lists the written forms («01, 1»). Al-Fath: Secondary +4 LABEL_MISSING (unlabelled 1way pieces carrying the 3 connectors of unknown size), General +7 LABEL_MISSING (the seven unlabelled drops from the main to the cabinets); SP 48 still matches.
**Implementation notes (2026-11-11, tested on the Al-Fath fixtures):**
- Role texts link within **20 text heights** (not ADR-019's 15): on the Al-Fath Secondary some box numbers, cabinet names and cable lengths stand 15.1–18.4 heights from their own box while the next box is at least 17.8 away; pairing stays one-to-one, nearest first.
- A **cable label follows its bundle label**: each cable text is paired with the nearest bundle text and goes to that bundle's route, so the slack check compares the right pair when one drawn line carries two segments.
- The bundle label also reads «1x4 way» (one bundle of 4 ways), as written on the Al-Fath General.
- Technical constants: a 1way end touches another bundle within 0.5 m (connector), a box is reached by a 1way end within 2.5 m, zone lines touch within 0.05 m.
- A text on the wrong layer (e.g. «SP 48» on a joint layer, a «Joint 144» text nearest a joint-144 symbol but on a joint-36 layer) is reported by the Phase-1 checks (WRONG_LAYER / LABEL_TYPE_MISMATCH) and fixed with move_layer; it is read by its role once moved.
- Al-Fath results: Secondary 197 boxes (24, 24, 27, 13, 28, 36, 22, 23 = each «nB»), 13 LABEL_TYPE_MISMATCH, 187 connectors, 187 spares → 374 end caps, 0 BOX_NOT_REACHED / CABINET_BOX_COUNT_MISMATCH / BOX_NUMBER_DUPLICATE / CABINET_ZONE_MISSING; General 7 handholes (3 HH-I, 4 DH), 1 HANDHOLE_NOT_DRAWN (CH01), 3 LABEL_TYPE_MISMATCH + 1 WRONG_LAYER («Joint 144»), 1 CABLE_SLACK_TOO_LONG warning (450 / 670), SP 48 = 144 − 8 × 12 once «SP 48» is on the label layer; the General's cabinet names are on layer P_CAB_TEXTB (map it as cabinet_info).

## ADR-042: The General's installation question and trench marks; automatic Secondary placement from the General's cabinets — Proposed (architect, 2026-11-12); technical design of ADR-040 parts D and G; open questions below go to the owner
**Context:** ADR-040 (owner, G14–G17): bundles are installed by **trench** (dig, lay, backfill, blow the cable) or **pull** (pull through existing pipes, then blow the cable). The General is pull; after uploading it the PM is asked «المسار كله سحب في مواسير قديمة، ولا فيه جزء محتاج حفر وتركيب مواسير؟»; no new pipes = all pull; yes = the trench parts are marked on «عارض الرسومات» (ADR-039) with their written length, the rest stays pull, one route can mix both. The Secondary is not asked: all trench (exceptions come from the supervisor's records later). ADR-040 Q9: the Secondary's placement is set automatically from the cabinets shared with the placed General, with the per-point error of ADR-035, and the PM can add or remove points. Owner principle: anything unclear is an error.
**Decision (technical, part D — `cad/installation.schemas.ts`):**
- **The answer and the marks belong to the General CAD file**, not to the mapping: they are site facts about that file's route and reference its drawing handles; the mapping stays the reading rules. Both are append-only with who / when, like ADR-038 corrections, and are **frozen on the design revision at creation** (`design_revisions.installation` = `FrozenInstallation` {answer, answerId, marks [{id, routeHandle, lengthM}]}); a later answer or mark needs a rebuild («طبّق وابنِ من جديد»; `installationChangedSince` tells the web). Null on a Secondary and on revisions built before 0022 (a General then reads as unanswered).
- **Answer** `pull_only` | `has_trench`: each change is a new row (`cad_file_installation_answers`, never updated or deleted, latest in force, ≤ 100 per file). `pull_only` is refused while marks are in force (`TRENCH_MARKS_ACTIVE`: withdraw them first).
- **Trench mark** = a route piece picked on the canvas (its top-level drawing handle) + the trench length **written** by the PM (metres, decimal string, > 0, ≤ 100,000, ≤ 3 decimals; `TrenchLengthSchema`). Several marks may sit on one route; no position along the route is stored (length only, see Q3). Added only while the answer is `has_trench` (`ANSWER_NOT_TRENCH`), only on a processed, current General (`NOT_GENERAL_DRAWING`, `FILE_SUPERSEDED`, `NOT_PROCESSED`), with a handle that is a curve of the file's extraction (`ROUTE_NOT_FOUND`); withdrawable once, never deleted (`cad_file_trench_marks`, ≤ 2,000 in force, ≤ 8,000 rows per file). Permission `design:write` (as corrections); reads `cad_files:read`.
- **Check** (`evaluateInstallation`, pure, used by readiness, publish and part H) on the revision's frozen installation and its route features; a marked handle resolves through the frozen `merge_routes` corrections to the smallest piece handle (`routeKeyResolver`, as the worker's `merge_curves`). Issues, all blocking: `QUESTION_UNANSWERED`, `TRENCH_NOT_MARKED` (`has_trench` with zero marks), `MARKS_WITH_PULL_ONLY` (defence; the API prevents it), `MARK_ROUTE_MISSING` (handle is no route of the revision), `ROUTE_LENGTH_UNKNOWN` (marked route without a written bundle length), `TRENCH_LONGER_THAN_ROUTE` (Σ marks on a route > its written length; equal passes). Compared as decimals (millimetres in bigint), never floats.
- **Publish:** new check key `installation` (General: issues count; Secondary: always ok, count null; `other_drawing` also needs the other General's installation clear) and blocker `INSTALLATION_UNCLEAR` {issueCount, issues} after the drawing's own `PROBLEMS_OPEN`, before `CABINETS_MISMATCH`; `PublishReadiness.installation` carries the report.
- **Totals for part H are derived, not stored:** `InstallationTotals` {trenchM = Σ marks, pullM = Σ written lengths of every route − trenchM, routesWithoutLength, marked routes with trench / pull}, only when the check is ok; computed from the published revision, whose inputs are immutable. The Secondary's trench comes from its own reading totals (ADR-041) in part H.
- **Events:** `installation_answer.answered` {cadFileId, answer, previousAnswer}, `trench_mark.added` / `trench_mark.withdrawn` {cadFileId, routeHandle, lengthM}.
- **API:** `GET …/cad-files/:f/installation` (`InstallationState`), `PUT …/installation/answer` (`SetInstallationAnswerRequest` → `InstallationAnswerRecord`), `POST …/installation/trench-marks` (`CreateTrenchMarkRequest` → 201 `TrenchMark`), `POST …/installation/trench-marks/:markId/withdraw` (→ `TrenchMark`), `GET …/design-revisions/:r/installation` (`InstallationReport`); refusals in `INSTALLATION_WRITE_REFUSALS`. Revision create / rebuild freeze the installation in the same transaction as the corrections.
- **Web:** a question card on the General's file / mapping page and on the draft page while unanswered (two buttons, the owner's wording); with `has_trench` the canvas gets a «حفر جديد» tool: select a route piece → type the length → saved; marks are drawn on their route with their length and listed under the canvas with withdraw; a «rebuild needed» notice when the live state differs from the draft; the checklist row `installation` lists the issues with «اعرض الموضع على الرسمة».
**Decision (technical, part G — `cad/secondary-placement.schemas.ts`):**
- **New control-point source `general_cabinet`** (Secondary files only: the API refuses it in a General's mapping, `POINT_SOURCE_NOT_FOR_KIND`, `placementKindProblems`). `MAX_CONTROL_POINTS` 50 → 200 (one point per shared cabinet; Rabaa has 81).
- **Where the positions come from:** General = the latest `draft` or `published` revision of the **current** General file, which must carry a placement with a control point in use; its **sub** cabinets' `code` (name) and `anchor` (project CRS) are converted to Lat/Lon by the API through `@ftth/geo` (`createProjectCrs().toWgs84`; ControlPoint stores Lat/Lon). Secondary = the latest `draft` or `published` revision of the current Secondary file: its sub cabinets' `code` (read by roles, so a name added by a correction counts) and their **drawn centre in drawing units**, stored by the worker from now on as `attrs.drawingAt` on every point feature (after corrections, before placement — the point the placement screen lists). The extraction-based placement items (ADR-037) are not used: their `names` are nearby-text hints, not the read name (no guess).
- **Matching** (`matchSharedCabinets`, pure): same `cabinetNameKey`, sub cabinets only (owner answer 1 of ADR-041); a name drawn twice on either side, an unnamed cabinet, a name in one drawing only, or a Secondary cabinet without `drawingAt` gives no point and is listed (`unmatched`). Points are sorted by name, ids `gc-<name>` so a new suggestion replaces the old (`withGeneralCabinetPoints` keeps the PM's typed / KML / GPS points first and a cabinet the PM left out stays left out), capped at 200 (`truncated`).
- **Errors per point** as ADR-035: the web fits with `solvePlacement` and flags far points; the PM leaves them out (`excluded`) or adds / removes points; Al-Fath's 6–8 m (1-2 ≈ 22 m) differences between the drawings will show and are expected.
- **API:** `GET …/cad-files/:f/placement/general-cabinets` → `SecondaryPlacementSuggestion` (read-only, no event), or 409 `SecondaryPlacementRefusedDetails`: `NOT_SECONDARY`, `NOT_CURRENT`, `SECONDARY_BUILDING`, `SECONDARY_NOT_BUILT`, `SECONDARY_REBUILD_NEEDED` (no `drawingAt`), `GENERAL_BUILDING`, `GENERAL_NOT_BUILT`, `GENERAL_NOT_PLACED` — each a clear message, nothing guessed.
- **Web:** on the Secondary's placement panel, «من كبائن الرئيسي»: fetched automatically when the placement has no point yet (else on the button), filled into the panel unsaved, map preview with errors per point, lists of unmatched names; the PM saves the mapping and rebuilds as today. `general_cabinet` points are read-only except exclude / remove.
**Database:** migration `0022_installation_trench_marks.sql`: `cad_file_installation_answers` (append-only), `cad_file_trench_marks` (withdraw once), both General-only by trigger; `design_revisions.installation` (General only) added to the frozen-inputs guard. Part G needs no table (`attrs.drawingAt` is jsonb).
**Open questions (owner; the cautious reading is used meanwhile):**
1. A new version of the General: are the answer and the marks carried over? (Now: no — handles can change; the question is asked again and the previous version's marks are shown as information.)
2. Is the trench length compared with the route's written bundle length (Σ marks ≤ written), or may it exceed it? (Now: may not; `TRENCH_LONGER_THAN_ROUTE` is an error.)
3. Must the PM show where along the route the trench part lies (two points on the line), or is route + length enough? (Now: route + length.)
4. After the General's placement changes, must the Secondary's `general_cabinet` points be refreshed before publishing? (Now: the panel warns when a new suggestion differs from the saved points; not blocking.)
5. Should the automatic points be saved without the PM's save click? (Now: filled in, the PM checks the map preview and saves — ADR-035.)
6. Main cabinets present in both drawings: also control points? (Now: sub cabinets only.)
**Consequences:** shared contracts (this change): `installation.schemas.ts`, `secondary-placement.schemas.ts`, control-point source `general_cabinet`, `MAX_CONTROL_POINTS` 200, revision detail `installation`, check key `installation`, blocker `INSTALLATION_UNCLEAR`, readiness `installation`, three events. Worker: `attrs.drawingAt` on point features (no change for part D). API: installation module use cases and routes, freezing on create / rebuild, readiness and publish, the suggestion route, the kind check of `general_cabinet` points. Web: question card, «حفر جديد» on the canvas, marks list, checklist row, «من كبائن الرئيسي» on the placement panel; i18n ar/en/fr. Next ADR: 043, next migration: 0023.

## ADR-043: Box type by the drawn shape — shape signatures, a gallery per revision, a work-order line per shape — Proposed (architect, 2026-11-12); technical design of ADR-040 part E
**Context:** ADR-040 (owner, C21/C22, 2026-11-12): there are many box types and each should have its own symbol, but drawings use symbols freely — the same symbol means «بوكس 8 فرعة بسبليتر 4» in one drawing and «بوكس 4 فرعة بسبليتر 4» in another, so the meaning is **per drawing**. Boxes carry no type text or attribute (Al-Fath Secondary: 197 boxes, one block `box c`, no attributes). The program groups the boxes by the **drawn shape** of their symbol (how it looks, not the block name), shows a picture and a count per shape, and the PM picks the type in front of each shape. Owner decision 2026-11-12 (option أ): the type list is the **lines of the project's work order** (BOQ); the PM picks a work-order line per shape, so part H counts the boxes on that line. The type then shows as a text next to every box in «عارض الرسومات» and in the DXF downloaded from the program. Owner principle: anything unclear is an error. Contracts: `packages/shared/src/cad/box-types.schemas.ts`.
**Decision (technical):**
- **Shape signature (worker, `domain/box_shapes.py`, pure):** per box, from what is drawn — `block`: the INSERT's geometry exploded (nested blocks included, ATTRIBs left out, constant TEXT / MTEXT kept as text + position + height), taken relative to the insertion point with the **insert rotation undone** (mirroring, non-uniform scale and OCS flips are kept: they look different); `shapes` (ADR-033 closed-shape groups): their geometry as drawn (no rotation is known, none is removed); `text` (`text` rule): the trimmed upper-cased text; `none` (`add_item` correction): nothing drawn, signature `none`. Then: curves flattened (circles / arcs at a fixed 64 segments per full turn, splines and bulges as `flatten.py`), hatches as their boundary loops + a solid/pattern flag; everything broken into segments; moved so the bbox centre is 0,0; divided by the larger bbox side (uniform size removed); coordinates quantized to 1/1000; zero-length and duplicate segments dropped, each segment's ends ordered, the list sorted; SHA-256 of the canonical text with the source and `BOX_SHAPE_ALGORITHM_VERSION` → `v1-<hex>`. Colour and layer are not part of the shape. **When in doubt it splits, never merges**: two drawings of one look that differ (e.g. a symbol drawn as a polyline vs separate lines with a split segment, or a closed-shape group rotated) give two shapes; the PM picks the same line for both. Two block names drawn alike give one shape.
- **Where it is computed and stored:** INSERT signatures at **import** (the extraction already explodes each insert for its drawn centre, ADR-032): `cad_inserts.shape_signature` and, per distinct signature of the file, its preview in `cad_file_shapes` (≤ `MAX_FILE_SHAPES` 2,000 previews; beyond, signatures still stored, preview null). Closed-shape groups, text-rule and added boxes at **build** from the extracted rows. The build writes the **gallery** of a roles-mode Secondary to `design_revisions.box_shapes` (`BoxShapeGallery`: every distinct shape of the revision's boxes with its source, count, ≤ 20 block names, ≤ 5 sample handles, preview; sorted by count; ≤ `MAX_BOX_SHAPES` 200 listed, `shapeCount` exact; `boxesWithoutShape` for inserts of files processed before 0023) and `attrs.reading.shape` on each box. Previews are normalized paths (≤ 256 vertices, ≤ 128 paths, ≤ 8 texts of ≤ 32 characters, `truncated`), drawn by the web as canvas / SVG elements, never injected as markup. The gallery is not in `counts` (revision lists stay small); it is served by its own route.
- **The PM's choice belongs to the Secondary CAD file, in an append-only table** (`cad_file_box_type_choices`: shape, `work_order_item_id` or null = cleared, who / when; never updated or deleted; the latest row per shape is in force; ≤ 1,000 in force, ≤ 4,000 rows per file) and is **frozen on the revision at creation** (`design_revisions.box_types` = `FrozenBoxTypes`: choice id, shape, line id and a snapshot of the line's code, description and label), like ADR-042's answer and marks. Not a mapping section, because: the choice references another module's rows (work-order lines) that can be removed later, so it is validated at write against the work-orders module's exported service and again at publish — not a free document the web re-saves whole; quantities depend on it, so each choice keeps its own author, time and event; the gallery only exists after a build, while the mapping is edited before one, and a choice must not bump the mapping version (control points, GPS proposals and the rebuild flow key on it). A later choice needs «طبّق وابنِ من جديد» (`boxTypesChangedSince` tells the web), as corrections.
- **Validation at write** (`POST …/cad-files/:f/box-types`, `design:write`): the file is a Secondary (`NOT_SECONDARY_DRAWING`; also a DB trigger), current (`FILE_SUPERSEDED`), has a built revision with a gallery (`NOT_BUILT`); every shape is in the gallery of the file's latest draft or published revision (`SHAPE_NOT_FOUND`, 422); the project has a work order (`NO_WORK_ORDER`) and every line is a line of **this project's** work order (`LINE_NOT_IN_WORK_ORDER`, 422; also a DB trigger joining `work_order_items` → `work_orders.project_id`). No FK to `work_order_items`: a line may still be removed in the work-orders module (ADR-028); that case is caught by the check below. Any line of the work order may be chosen (no list of "box items" exists; none is invented); one line may serve several shapes. A choice equal to the one in force writes nothing.
- **Check** (`evaluateBoxTypes`, pure, used by readiness, publish and part H) on the revision's gallery and frozen choices against the work order's lines **now**. Applies to a Secondary in roles mode (`boxTypesApply`). Issues, all blocking: `WORK_ORDER_MISSING`, `BOX_SHAPES_NOT_READ` (no gallery: rebuild), `BOX_SHAPE_UNKNOWN` (boxes without a signature: reprocess the file, then rebuild), `BOX_SHAPES_TOO_MANY` (more than 200 shapes: unify the symbols in AutoCAD), `BOX_TYPE_UNSET` (one per shape with boxes and no choice — the owner's «shape with no type»), `BOX_TYPE_LINE_MISSING` (the chosen line is no longer in the work order). A choice for a shape absent from the drawing is ignored. These are **not drawing problems** (`DRAWING_PROBLEM_CODES`): the drawing is not wrong, a PM decision is missing, and a line removed after the build can only be seen by the API at readiness / publish, while drawing problems are frozen at build. They are shown on the problems page in their own section «أنواع البوكسات» next to the drawing problems, each with «اختر البند» (opens the gallery at that shape) and «اعرض على الرسمة» (zooms to a sample box).
- **Publish:** check key `box_types` (Secondary roles mode: issue count; General / legacy: ok, count null; `other_drawing` on the General also needs the Secondary's box types clear) and blocker `BOX_TYPES_UNCLEAR` {drawingKind `secondary`, issueCount, issues} after the drawing's own `PROBLEMS_OPEN` (and the General's `INSTALLATION_UNCLEAR`), before `CABINETS_MISMATCH`; `PublishReadiness.boxTypes` carries the report.
- **On each box** (`attrs.reading`, worker, from the frozen choices): `shape` and `boxType` {workOrderLineId, code, label} (null when unset). **Totals for part H are derived** (`BoxTypesReport.totals`: boxes per work-order line with its shapes), only when the check is ok, from the published revision (immutable inputs).
- **The type text:** label = the line's description, whitespace collapsed, cut to 80 characters (`boxTypeLabel`); the code is shown apart, LTR. **Now:** «عارض الرسومات» draws the label (and code) next to every box at its `attrs.drawingAt` (ADR-042) as an overlay — the frozen type of the draft, or the live choice not yet built marked «لم يُبنَ بعد» (ADR-039 immediate preview); a box with no type shows «بدون نوع» with an icon (not colour alone). The **As-Built DXF** (`cad.export_asbuilt`, ADR-030, the only DXF the program writes today) gets one MTEXT per box of the published Secondary on layer `BOX_TYPE` («code\Plabel», TrueType style so Arabic shows). **Deferred:** the corrected-drawing DXF of ADR-038 part 3 («نزّل الملف بالتصليحات») is not built; when it is, it writes the same `BOX_TYPE` texts.
- **API:** `GET …/cad-files/:f/box-types` (`cad_files:read` → `BoxTypeState`: in force, history, the previous version's choices), `POST …/cad-files/:f/box-types` (`design:write`, `SetBoxTypesRequest` → `BoxTypeState`; refusals `BOX_TYPE_WRITE_REFUSALS`), `GET …/design-revisions/:r/box-types` (`design:read` → `BoxTypesReport` with gallery, frozen choices, issues, totals, `changedSinceBuild`). The line picker uses the existing work-order read. Revision create / rebuild freeze the choices in the same transaction as the corrections and the installation.
- **New version of a Secondary** (ADR-038): choices are **not** carried over automatically; `BoxTypeState.previousVersion` offers them and «استخدم اختيارات النسخة السابقة» writes them as new rows (`fromPreviousVersion`) — only shapes present in the new gallery.
- **Events:** `box_type_choice.chosen` per row written {cadFileId, shape, workOrderLineId (null = cleared), previousWorkOrderLineId, fromPreviousVersion}. The worker's gallery is part of `design_revision.built`.
- **Web:** on the Secondary's draft page, a section «أنواع البوكسات»: a card per shape (picture, count, block names, «اعرض على الرسمة») with a work-order line picker (code LTR + description) and save; a rebuild notice when the live choices differ from the draft; the checklist row `box_types`; the label overlay on the canvas.
**Database:** migration `0023_box_types.sql`: `cad_inserts.shape_signature` (format check); `cad_file_shapes` (import output, replaced with the extraction on reprocess); `cad_file_box_type_choices` (append-only, Secondary-only and same-project-line triggers); `design_revisions.box_shapes` (build output) and `design_revisions.box_types` (frozen input, added to the frozen-inputs guard), both Secondary only.
**Golden run (Al-Fath Secondary, local fixtures):** 197 boxes → 1 shape (`box c`), count 197; before a choice 1 `BOX_TYPE_UNSET`; after one choice and a rebuild 0 issues and totals {line: 197}. A synthetic DXF test: the same geometry under two block names → 1 shape; the block rotated 90° and scaled ×2 → same shape; mirrored → 2 shapes; a box added on the page → `none`.
**Open questions (owner; the cautious reading is used meanwhile):**
1. Do two symbols that look the same but have different colours count as one type? (Now: yes — colour is not part of the shape.)
2. The text next to each box: the line's description (cut to 80 characters) with its code, or a short name typed by the PM? (Now: description + code.)
3. May any work-order line be chosen, or only some (e.g. items counted per piece)? (Now: any line of the work order.)
4. A new version of the Secondary: reuse the previous version's choices automatically? (Now: offered, applied only on the PM's click.)
5. After publishing, may a work-order line chosen for a box type be removed? (Now: not blocked; part H decides; before publishing it is `BOX_TYPE_LINE_MISSING`.)
6. Boxes in the General (if any are drawn there): typed too? (Now: no — box types are a Secondary reading, ADR-040.)
**Owner decision and review fixes (2026-11-12):** a Secondary mapped without text roles (legacy reading) is not exempt: `box_types` applies and gives the single blocking issue `READING_ROLES_MISSING` (owner: anything unclear is an error). The worker bounds symbol explosion (per-symbol and per-drawing entity budgets shared by shape and drawn centre; past them the symbol has no shape and its insertion point is used) and keeps only signatures in a bounded cache, a preview per new signature.
**Consequences:** shared contracts (this change): `box-types.schemas.ts`, `BoxReading.shape` / `boxType`, revision detail `boxTypes`, check key `box_types`, blocker `BOX_TYPES_UNCLEAR`, readiness `boxTypes`, event `box_type_choice.chosen`. Worker: signatures and previews at import, gallery and readings at build, `BOX_TYPE` texts in the As-Built DXF. API: box-types use cases and routes in the `cad` module (work-order lines through the work-orders module's exported service), freezing on create / rebuild, readiness and publish. Web: the gallery and picker, the checklist row and the problems-page section, the canvas labels; i18n ar/en/fr. Next ADR: 044, next migration: 0024.

## ADR-044: Work-order import takes only the code and the quantity; everything else comes from the contract — Accepted (owner, 2026-11-12)
**Context:** the owner's real El Fath work-order file (160 items, 31 with a quantity) failed the import with 142 error rows although its codes, quantities and prices all match the approved contract: descriptions written shorter than the contract, section headings without a unit, prices as Excel formulas without a saved result, no work-type column, quantities with Excel float noise (`1536.6644999999996`), totals and tax rows without a code. Owner: the import must fit **any** real work-order file, not need hand fixes.
**Decision (owner, 2026-11-12, one question at a time):**
1. From a work-order file only the **code** and the **quantity** are taken. Description, unit, unit price and work type come from the contract item with that code (as ADR-028 already stores them). Only `code` and `quantity` columns are required; the others are optional and used only for comparison.
2. Description, unit, unit price or work type in the file different from the contract → **warning** on the review screen (`CONTRACT_MISMATCH`, now a warning), never blocks.
3. Quantity **0** → the line is added to the work order with quantity 0.
4. **Empty** quantity cell → unchanged (2026-10-31): skipped with the warning `EMPTY_QUANTITY_SKIPPED`.
5. A row whose code is a **heading** of the contract → skipped silently (no error, no warning). The work order shows the contract's headings itself.
6. A quantity with more than 4 decimals → **rounded** half-up to 4 decimals, no warning.
7. A row **without a code** (totals, tax, grand-total rows) → skipped silently.
8. Still errors: code not a priced contract item (`NOT_IN_CONTRACT`; a heading code with a non-zero quantity is this error), quantity above what is left of the contract (`QUANTITY_EXCEEDS_CONTRACT`), repeated code (`CODE_REPEATED`), quantity that cannot be read (formula without a saved result, text, negative) — owner principle: anything unclear is an error.
10. (owner, 2026-11-12, after the El Fath preview on staging) A **heading of the file only** — a code that is neither an item nor a heading of the contract, with no unit and an empty or 0 quantity (e.g. El Fath `2-14`, `3`, `4-1`) → skipped silently. With a unit or a quantity it stays `NOT_IN_CONTRACT`.
9. Cells of the optional columns are never errors in a work-order import (missing, formula without a result, too long, invalid number): they are only compared when readable.
**Scope:** the work-order import only. The contract import (ADR-027) and the contractor sheet import (ADR-036) keep their rules.
**Consequences:** shared: `WORK_ORDER_REQUIRED_IMPORT_FIELDS` (`code`, `quantity`), `WorkOrderConfirmedColumnMappingSchema` used by the work-order commit, `CONTRACT_MISMATCH` severity `warning`, summary `skippedCount`. API: work-order parser profile. Web: the work-order wizard requires only code and quantity and shows contract differences as warnings; ar/en/fr.

## ADR-045: No quantity takeoff from the drawings; three upload steps switched off — Accepted (owner, 2026-11-16); changes ADR-040 parts D, E and H
**Context:** ADR-040 planned quantities from the two drawings against the work-order lines (part H), which needed the General's installation question (part D, ADR-042), a work-order line per box shape (part E, ADR-043) and the drawing totals (ADR-041). Discussing point 2-ب (type rules), the owner changed direction.
**Decision (owner, 2026-11-16):**
- Drawings are uploaded and processed as today (upload, processing, layer mapping and text meanings, placement, building the features, errors and corrections, publishing both drawings together). There is **no quantity takeoff from the drawing and no comparison with the work-order BOQ**.
- The link element → BOQ line is made only when the **supervisor records work**: he picks the line he is working on from a fixed list per drawn element that the owner will give once (Phase 2 point 2-ب; list not received yet).
- Upload steps **switched off** (owner: keep them for later, do not delete): the General's «سحب ولا حفر» question and trench marks (part D); a work-order line per box shape (part E); the drawing totals summary. The readiness checklist keeps: no drawing errors (both drawings), the other drawing present, shared cabinets match.
- A Secondary mapped without text roles (`READING_ROLES_MISSING`) still blocks publishing: it is a reading error, not a box-type choice.
- Part H (quantities from the drawings) is dropped. Part I (supervisor picks General or Secondary) stays.
**Mechanism:** API env switches `DRAWING_INSTALLATION_QUESTION`, `DRAWING_BOX_TYPES`, `DRAWING_READING_TOTALS` (`on` / `off`, default `off`); `on` brings the step back unchanged. Shared `DrawingFlow` is passed to `installationQuestionApplies`, `evaluateInstallation` and `boxTypesApply`; readiness lists `switchedOff` checks, which the web hides while ok; `counts.reading` is not sent when totals are off. Stored answers, marks and choices stay untouched; no migration. Integration tests run with all switches on, plus tests for the off behaviour.
**Consequences:** code of parts D and E stays and is tested; switching it on needs no code change. Next ADR: 046, next migration: 0024.

## ADR-046: Dismiss a misread drawing error (✕ with a reason); a mismatch fixed by moving the item — Accepted (owner, 2026-11-17); amends ADR-038
**Context:** Fixing Rabaa's errors on staging the owner met two cases the ADR-038 tools could not answer: a `LABEL_TYPE_MISMATCH` where the label is right and the **item** sits on the wrong layer (box `283A` on layer `txt12way` labelled "7way 7/3.5"), and places the build misread (a cable with no label of its own reported as `LABEL_MISSING`, "ناقص نص الباندل").
**Decision (owner):**
- `LABEL_TYPE_MISMATCH` gets a third choice beside "edit the label" and "place an item of the label's type": **"the label is right: move the item to another layer"** — a `move_layer` of the item to a layer mapped to a point type (not the one it is on).
- **Every error place has a ✕ "dismiss this error"** for a PM (`design:write`, as every correction), with a **required reason** (up to 255 characters). It is a drawing correction like the others (`dismiss_problem {code, handle, reason}`): stored apart from the drawing with who and when, listed with the corrections, withdrawable, frozen on the revision and applied at «طبّق التصحيحات وابنِ من جديد». The build drops that place (problem code + place handle) from the problems, so **a dismissed place no longer blocks publishing**. This brings back ADR-034's Ignore in this form; ADR-038's "every problem is an error" still holds for every place not dismissed.
**Consequences:** shared correction kind `dismiss_problem`; API records the dismissed place as the correction's problem; worker parses it, changes no row and filters the place out of the problems after the checks (log line "dismissed problem places"); web: third mismatch choice, ✕ with a reason on every place (also those fixed in AutoCAD), dismissals shown in the corrections list. No migration (the correction is JSON). Next ADR: 047, next migration: 0024.

## ADR-047: Edit mode on the drawing canvas (pen, pick, change layer, edit text, save / cancel, refresh errors) — Accepted (owner, 2026-11-17); builds on ADR-038 and ADR-039
**Context:** The fix tools of one error place (ADR-038/046) answer only the place the build reported. In the `LABEL_TYPE_MISMATCH` case the wrong thing is often another element (the bundle polyline on a wrong layer, while the label is right), so the owner wants to pick any element on the canvas and change it, AutoCAD-like.
**Decision (owner, 2026-11-17):**
- A **pen** at the top right of the drawing starts the edit mode; only the PM (`design:write`, draft) sees it.
- Tools: **move to layer** (pick → popup of the new layer), **edit text** (pick a text → type the new one), **move** and **rotate** (part 2, AutoCAD-like: pick → base point → second point; for a rotation the direction from the base point, or an angle typed, counter-clockwise).
- Picking: a **click**, or a **box around several elements** (AutoCAD rule: dragged right = only what is wholly inside; dragged left = also what it touches); Shift / Ctrl adds. Any element may be picked (owner answer 1).
- Edits are drawn at once but stay in the page; the pen becomes **«حفظ»** (all edits sent together; all kept or none) with **«إلغاء»** beside it (drops the unsaved edits). Leaving the page with unsaved edits asks first.
- A floating **«تحديث الأخطاء»** button at the bottom right rebuilds the draft with the saved corrections (the ADR-038 rebuild) so the errors are checked again; it waits while there are unsaved edits.
- Edits are ordinary corrections (`move_layer`, `set_text`): the original drawing is never changed, they are listed, withdrawable and frozen on the revision as before. The cap of 5000 corrections in force per file stays.
**Mechanism:** shared `CreateDrawingCorrectionsRequestSchema` (1 to `MAX_CORRECTIONS_PER_SAVE` = 200 items) and `DrawingCorrectionsSavedSchema`; API `POST /projects/:p/cad-files/:f/corrections/batch` (`design:write`) runs every check of a single correction for all items in one transaction under the file lock, records them 1 ms apart in the order sent, one `drawing_correction.added` event each. Web: `model/canvas-edit.ts` (edits, box picking, preview of unsaved edits), `use-canvas-edit`, pen / panel / refresh button. No migration.
**Part 2 — new correction kinds:** `move_item {handle, dx, dy}` and `rotate_item {handle, x, y, angle}` (degrees, ±360) for an insert, text or curve (API checks the handle as for `move_layer`). The worker moves / turns the points it reads: an insert's or text's point and every point of a curve (an insert or text keeps no orientation in the build; the canvas turns its drawing too). Moves and turns of one handle add up in order. The canvas draws a moved item where it now is (and hits and box-picks it there); while the second point is chosen the picked items follow the pointer, dashed.
**Consequences:** an element the extraction does not keep (e.g. a hatch) or a non-text cannot be saved: the save is refused with the existing «That element is not in the drawing» and the edits stay for the user to cancel. Next ADR: 048, next migration: 0024.

## ADR-048: Item groups of the contract BOQ are a system rule, not an upload; the admin can change them at any time — Accepted (owner, 2026-11-18); Phase 2 point 2-ب
**Context:** the supervisor will pick the BOQ line he works on by groups (main group → sub group → line, owner 2026-11-16), and takeoff and certificates read the same grouped BOQ. The owner made a groups draft for the contract BOQ (main group in column C, sub group in D, «اقتراح جروبات العقد - في C و D.xlsx») and first accepted it «مبدئياً».
**Decision (owner, 2026-11-18):**
- The groups are **not a file uploaded with each contract**. They are a **fixed rule in the system**: for every contract BOQ (uploaded now or already in the system, approved or not) the system reads each priced line's description, the headings above it and its unit, and derives the main group and the sub group. The result is the grouped copy of the BOQ that execution, takeoff and certificates use (later phases).
- A priced line **no rule can group** is an error shown to the admin, who sets its groups by hand.
- The **admin can change the groups of any line at any time**, also after approval. Each change is recorded. Quantities stay on the line, so a group change never moves a recorded quantity.
- Contracts already in the system get their groups automatically.
- Headings have no groups. Work-order lines show the groups of their contract line.
**Design (Claude):**
- `packages/shared/src/contracts/item-groups.ts`: ordered rules (first match wins) on normalised text (letter forms, digits, spaces, case). Each rule has an id (e.g. `bundles`, `dig.directBurial`, `crossings`). The sub group of bundles is the capacity («12 انبوبة»); digging subs are role × soil («ثانوي ت عاديه», soil from the nearest text, «عدا التربة الصخرية» = normal); crossings take the method from the nearest heading (HDD, بريمة, Endless, معلقة). Golden test: the 160 priced lines of the owner's draft get the draft's groups; short descriptions under full headings (work-order papers) are tested too.
- The group of a line is computed **when read**: the admin's latest choice, else the rule, else «no group». So existing contracts need no backfill, and a better rule reaches every line nobody chose by hand. Only the admin's choices are stored (append-only table, latest wins; choosing «back to the rule» is also a stored choice).
- Labels follow the draft, with two changes: the draft's «خرائط من [client name]» is «خرائط من العميل» (no client names in the system), and rack heights are written as in the description («ارتفاع 15-16»).
**Assumptions (most restrictive reading, to confirm):** a draft contract with an ungrouped priced line cannot be approved (CONFLICT `CONTRACT_ITEMS_UNGROUPED`, the admin groups it by hand first); an already approved contract shows the ungrouped lines as an error list and keeps working; group names are free text (1–80 characters) with the existing names offered as suggestions; only platform admins change groups, PMs see them.
**Consequences:** shared `item-groups.ts` (rules, `deriveItemGroup`, `effectiveItemGroup`, `contractItemGroupInputs`, `SetItemGroupRequestSchema`), `ContractItem.group`, `ContractDetail.ungroupedItemCount`, `WorkOrderItem.group`, event `contract_item.group_set`; migration `0024_contract_item_groups.sql` (append-only manual choices); API `PUT /admin/contracts/:contractId/items/:itemId/group`, groups in the contract detail and work-order lines, approval check; web: group columns, «no group» errors and an edit dialog on the contract page, group columns on work-order lines. Next ADR: 049, next migration: 0025.

## ADR-049: The work order holds its central and its sites; drawings belong to a site — Accepted (owner, 2026-11-18); program walkthrough step 2
**Context:** one client paper can hold several work orders. Each work order has one central and its own sites (e.g. 3 sites, or about 11). A certificate can cover part of a work order's sites. Today the work order has no central or sites, and a work order has one General and one Secondary drawing.
**Decision (owner, 2026-11-18):**
- The work order stores its **central** (one) and its **list of sites**. Each certificate will pick its sites from that list (Phase 5).
- The **PM and the admin** enter them (the same people who open the work order).
- Sites enter in **two ways**: **upload a table** of site names, or **type them** in the work order. They are not read from the work-order PDF.
- **Drawings belong to a site**: every site has **one General** drawing and **one or more Secondary** drawings. At upload the user **picks the site from the work order's list** (not from the file name).
- A **cabinet belongs to exactly one site**: the site of its Secondary drawing.
**Part A (this change) — central and sites:**
- `work_orders.central` (optional text, up to 200 characters), set when the work order is opened or edited like the other header fields.
- Table `work_order_sites` (id, project, work order, name, position). A site keeps its id when renamed, so drawings (part B) and certificates can point at it. `PUT /projects/:p/work-orders/:w/sites` replaces the list in one go (sites with an id are kept or renamed, sites without an id are added, missing ones are removed) under the work-order version. One event `work_order.sites_changed` with the names before and after.
- Two names are the same site when they match after trimming, collapsing spaces, ignoring case and Arabic letter forms (same comparison as contractor scopes); a repeat is refused. Up to 500 sites per work order, 200 characters per name (technical limits).
- The table: `POST /projects/:p/work-orders/:w/sites/preview` with an `.xlsx` returns the names from the **first column that has text** of the first sheet, skipping a first row that reads «اسم الموقع» / «الموقع» / «المواقع» / «site» / «sites» and empty rows. Nothing is saved: the names fill the list on the page, and «حفظ» saves them with the typed ones.
**Part B (next change) — drawings per site:** `cad_files.site_id` and `design_revisions.site_id`; one General per site, one or more Secondary per site; the upload asks for the site; Secondary placement uses the General cabinets of the same site; the supervisor picks the site, then the drawing. Questions for the owner before building: whether a site's drawings are published on their own (site by site), and which site gets each drawing already uploaded (El Fath on staging).
**Consequences (part A):** shared `work-order-sites.schemas.ts` (`siteKeyOf`, `ReplaceWorkOrderSitesRequestSchema`, `WorkOrderSiteListResponseSchema`, `WorkOrderSitesPreviewResponseSchema`), `central` in the work-order header schemas; migration `0025_work_order_sites.sql`; API sites endpoints (`work_orders:read` / `work_orders:write`); web: central field, sites panel on the work-order page (type, upload a table, remove, save). Next ADR: 050, next migration: 0026.

### ADR-049 part B design: drawings belong to a site of the work order — Accepted (owner, 2026-11-18)
**Owner decisions (2026-11-18):** every site has one General and one or more Secondaries; the user picks the site at upload; a cabinet belongs to the site of its Secondary; each site publishes on its own; existing drawings move to a new site named after the work order, published revisions keep working; site ids stay stable (Phase 5 certificates).
**Data model — migration `0026_drawings_per_site.sql`:**
- New table **`site_drawings`** (one row per drawing; its files are its versions): `id`, `project_id`, `site_id` (FK `work_order_sites`, RESTRICT; NULL only for the legacy unassigned rows below), `drawing_kind`, `ordinal` (General 1; Secondary 1, 2, … per site), `withdrawn_at/by`, `created_by/at`. `UNIQUE (project_id, id)`; `UNIQUE (site_id, drawing_kind, ordinal)`; partial unique `(site_id) WHERE drawing_kind = 'general' AND withdrawn_at IS NULL` (one General per site). Trigger: the site's work order is in `project_id`; kind and project never change; `site_id` changes only NULL → site, once; withdraw only while the drawing has no published revision; no delete / truncate.
- **`cad_files.drawing_id`** NOT NULL, FK `(project_id, drawing_id)`, immutable; trigger: file kind = drawing kind. The supersede rule (0018) becomes "same drawing". **Current file:** partial unique `(drawing_id) WHERE superseded_at IS NULL` (safe after 0019 + backfill).
- **`design_revisions.drawing_id`** NOT NULL, set and checked from the file by the 0018 insert trigger, added to the frozen-inputs guard. **One open revision per drawing:** `design_revisions_one_open_idx` → `(drawing_id) WHERE status IN (queued, building, draft)`. `base_revision_id` = latest published revision **of the same drawing** (feature identity and diff stay within one drawing).
- **No `site_id` on files or revisions:** the site is read through the drawing, so linking a legacy drawing to a site never touches an immutable published revision.
- **`rev_no` per site:** one site publication = one number shared by every revision it publishes = max over the site's drawings + 1, under a lock on the site's `site_drawings` rows (id order). Constraint `(project_id, drawing_kind, rev_no)` → `UNIQUE (drawing_id, rev_no)`; a drawing's numbers may skip (General 1, 3).
- **Backfill (decision 5), idempotent (rows with `drawing_id IS NULL`):** a project with exactly one work order gets a new `work_order_sites` row named `number — title` (number alone when no title); one General drawing takes every General file of the project (current and superseded), one Secondary every Secondary file. Projects with no work order (test project Rabaa) or with several get the same drawings with `site_id NULL` ("بدون موقع"). Revisions get the drawing of their file with `design_revisions_immutable` disabled for that one UPDATE inside the migration transaction; ids, `rev_no`, features, tiles unchanged, so devices and pending ops keep working with no re-upload.
**Upload:** query `siteId`, `kind`, `target` (`new_drawing` | `new_version`), `drawingId` (required with `new_version`, a drawing of that site and kind). `new_drawing` of a General where the site has one → 409 `GENERAL_EXISTS`; a new Secondary is always allowed (ordinal + 1). A new version supersedes the drawing's current file and discards that drawing's open revision only. Unassigned drawings take no upload until linked.
**Publish per site:** «نشر» on any draft publishes **all drafts of that site together**, one `rev_no`. Refused when: the site lacks a General or a Secondary (`SITE_INCOMPLETE`); a drawing of the site (not withdrawn) has neither a draft nor a published revision, or is building (`DRAWING_NOT_READY`); a draft fails its own checks (`CRS_UNKNOWN`, `PLACEMENT_MISSING`, `PROBLEMS_OPEN`, switched-off `INSTALLATION_UNCLEAR` / `BOX_TYPES_UNCLEAR`); cabinets mismatch on the effective set (draft, else latest published, per drawing): the General's sub cabinets = disjoint union of the Secondaries' (a name in two Secondaries, missing in the General or in every Secondary is an error); `OPEN_ITEMS` summed. So a new version of one Secondary publishes alone when the rest is published and cabinets still match. `OTHER_DRAWING_MISSING` is removed; unassigned drawings never publish (`SITE_UNASSIGNED`).
**Elsewhere:** Secondary placement uses the General **of the same site**, matched against this Secondary's cabinets only (General cabinets of other Secondaries listed as information). Box types and installation stay per file. As-Built: "latest published General of the project" becomes "latest published revision of each drawing"; export per site. Sync: bootstrap takes `drawingId`; the bundle lists every published drawing; `REVISION_OUTDATED` / `FEATURE_REMOVED` compare with the latest published revision **of the same drawing**; recording stays on General features until part I's shared-cabinet rule is designed. Mobile: site → General / Secondary (n) pick. Worker: reads `base_revision_id` as today; only test fixtures change.
**Contracts (`packages/shared`):** new `cad/site-drawings.schemas.ts`: `SiteDrawingSchema` {id, siteId|null, siteName|null, kind, ordinal, currentFileId|null, currentFileName|null, openRevision {id, status}|null, latestPublished {id, revNo, publishedAt}|null, withdrawnAt}, `SiteDrawingsResponseSchema` {sites [{siteId, name, drawings}], unassigned}, `AssignDrawingSiteRequestSchema` {siteId}, `UploadRefusedDetailsSchema` (`GENERAL_EXISTS`, `SITE_NOT_FOUND`, `DRAWING_NOT_IN_SITE`, `DRAWING_UNASSIGNED`). `UploadCadFileQuerySchema` as above (`newVersion` and `KindExistsDetailsSchema` removed). `CadFile` and `DesignRevision` + `drawingId`, `siteId|null`, `drawingOrdinal`. `PublishBlockedDetailsSchema`: per-drawing reasons + `drawingId`, `ordinal`; new `SITE_INCOMPLETE` {siteId, missingKinds}, `DRAWING_NOT_READY` {drawingId, drawingKind, ordinal, state}, `SITE_UNASSIGNED`; `CABINETS_MISMATCH` carries `SiteCabinetsComparisonSchema` {ok, general, secondaries [{drawingId, ordinal, side}], inSeveralSecondaries, missingInGeneral, missingInSecondaries}. `PublishReadiness`: `siteId`, `drawings[]` with their checks; check `other_drawing` → `site_drawings`. Sync: `SyncBootstrapQuery.drawingId?`, `OfflineBundle.drawings` (`OfflineDrawingSchema`). Events `site_drawing.created` / `.assigned` / `.withdrawn`; `design_revision.published` {revNo, drawingId, siteId, siteRevisionIds}.
**API:** `GET /projects/:p/site-drawings`; `POST /projects/:p/cad-files?siteId&kind&target&drawingId`; `POST …/site-drawings/:d/assign-site`, `POST …/site-drawings/:d/withdraw` (`design:write`); `GET …/sites/:s/publish-readiness`; existing revision readiness / publish routes act on the revision's site; `GET …/sync/bootstrap?drawingId=`; As-Built export `?siteId=`. Sites are read through a `WorkOrderSites` port (work-orders module's exported service).
**Owner answers (2026-11-18):** (1) the same cabinet name in two sites of one work order is forbidden: blocking error `CABINET_IN_OTHER_SITE`. (2) a Secondary of the site that is not correct holds back the whole site; a drawing never published can be withdrawn from the site. (3) drawings of a project without a work order (e.g. Rabaa) stay «بدون موقع», their published revision keeps syncing, and the PM links each drawing once to a site with «اربط بموقع»; a drawing without a site cannot be published.
**Consequences:** next ADR 050, next migration 0027.

**Implementation notes (API, 2026-11-18):** migration file `0026_site_drawings.sql`. Deviations from the text above: (1) `PublishReadiness` keeps every check at the site level (counts summed over the drafts) and adds `drawings[]`, `siteRevisionIds`, `revisionId`, `cabinetsInOtherSites`; the check keys are `crs_known, control_point, no_problems, open_items, site_drawings, cabinets_match, cabinets_other_site, installation, box_types`; `drawingKind` is nullable (null on the site route). (2) A new version supersedes the older file BEFORE the new row is inserted (one current file per drawing is a unique index), so `cad_files_superseded_by_fkey` is DEFERRABLE INITIALLY DEFERRED and "same drawing" is a deferred constraint trigger. (3) Linking a legacy drawing to a site gives it the next number of that site (the guard allows the number to change only in that NULL to site step). (4) `cad_files_supersede_legacy()` (0019) is dropped at the end of 0026. (5) `GET …/site-drawings` leaves withdrawn drawings out. (6) Without `drawingId`, `GET …/sync/bootstrap` carries the General published last; `OfflineBundle.drawings` lists every published drawing; As-Built state, lengths and edit scope read the latest published revision of each General (`revisionIds`), the export takes `?siteId=` (that site's General).

## ADR-050: CAD ribbon on the drawing — erase, copy, mirror, scale, draw lines, layers, command line; errors as a work list — Accepted (owner, 2026-11-18); builds on ADR-047
**Context:** the edit mode of ADR-047 had four tools. The owner wants to work on the drawing as in AutoCAD: draw a missing route, erase or copy an element, change the layers, with a command line.
**Decision (owner, 2026-11-18):**
- **Part 1 — new correction kinds** (all on an insert, text or curve of the extracted rows; API checks the handle as for `move_layer`): `erase_item {handle}`; `copy_item {handle, dx, dy}` (the copy gets the handle `FIX-<correction id>` and keeps layer, block and attributes); `mirror_item {handle, x1, y1, x2, y2}` (two different points); `scale_item {handle, x, y, factor}` (0.001–1000, a text's height too); `add_curve {layer, points (2–2000), closed}` (handle `FIX-<id>`, read with the rule of its layer, e.g. a route); `add_layer {layer, like}` (a new layer that takes the mapping rule of `like`); `rename_layer {from, to}` (every row of `from` moves to `to`, which keeps the rule of `from`); `delete_layer {layer}` (every row on it is removed). A line may only be drawn on, and a layer only added like, a layer whose rule makes it a feature type or label (owner rule of 2026-11-09); added or renamed layers count with their source's rule, also within one save (`layerAliases`, `moveLayerTargets` in the contract; `layer_aliases`, `with_layer_aliases` in the worker).
- **Part 2 — the ribbon:** the pen opens a light ribbon: Draw (line, polyline, text, item), Modify (move, copy, rotate, mirror, scale, erase, to layer, edit text), Layers (current layer, new / rename / delete), Undo, Save, Cancel, and a command line under the drawing saying what each command waits for (keys M C R I S E L P T, Enter, Esc, Ctrl+Z, Delete). The preview draws erased, copied, mirrored, scaled items and new lines at once.
- **Part 3 — errors as a work list:** the drawing errors move into a tab beside the canvas: progress line, filters (all / errors / warnings / fixed), one row per place, a card with what to do, its fix tool, dismiss, «show on the drawing», previous / next. A place counts as **fixed only for a correction made after the draft was created** (a correction the build already applied showed a false «fixed»).
**Consequences:** corrections stay JSON on `cad_file_corrections` (no migration); the original file never changes; every kind is withdrawable and frozen on the revision. A correction cannot name a `FIX-` handle of an earlier save (only extracted rows), as before. Next ADR: 051, next migration: 0027 (0026 was taken by ADR-049 part B).

## ADR-051: AutoCAD-like drawing workspace — curve edits, notes and styles as corrections — Accepted (owner, 2026-11-19); builds on ADR-050
**Context:** the owner wants the drawing screen to look and work like AutoCAD (black canvas, Home-tab ribbon, command line with AutoCAD names and prompts, Trim / Fillet / Offset / Stretch, dimensions and leaders, layer and property controls).
**Decision (owner, 2026-11-19):**
- **Annotation and style commands are saved as notes that the build ignores** (dimension, leader, colour, line type, line weight, Match Properties).
- **Layer on / freeze / lock / colour are for the user's screen only** (not saved).
- **Errors and corrections become side palettes** beside the drawing.
- No Table, no Array.
**Part 1 — new correction kinds (this change):**
- `set_curve {handle, points (2–2000), closed}` — a curve's points are replaced; handle and layer stay. The result of Trim, Fillet, Stretch or Extend, computed on the screen. API: the handle must be a curve of the extracted rows. Worker: replaces the points before classification (the curve is read even on a layer without a rule, as for a move).
- `add_note {note: dimension | leader, layer, points (1–50), text | null}` — saved and drawn on the screen; **the worker checks it and ignores it** (no item, quantity or error). Any layer (no rule needed).
- `set_style {handle, color: #rrggbb | null, linetype: continuous | dashed | dotted | center | null, lineweight: mm 0–10 | null}` — null = by layer; the latest style of an item wins. API: the handle must be an insert, text or curve. Saved and drawn; **the worker ignores it**.
- `SCREEN_ONLY_CORRECTION_KINDS = [add_note, set_style]` in the contract. The web preview keeps `curveOf`, `notes`, `styleOf` for the canvas.
**Part 2 — geometry (pure TS, `model/geometry.ts`):** circle (64-point closed polyline), arc through three points, rectangle; nearest place and crossings along a curve; TRIM (the clicked piece between cutting edges goes; an open curve may leave two pieces → `set_curve` + `add_curve` on its layer, none → `erase_item`; a closed one opens); OFFSET (sharp corners, side picked → `add_curve` on the source layer); FILLET (radius 0 trims or extends both to their corner; a radius adds a tangent arc to the first curve → `set_curve` on both); STRETCH (vertices in the crossing window move → `set_curve`; blocks and texts whose point is inside → `move_item`); JOIN → `merge_routes`; DIMLINEAR placement (above/below measures X, beside measures Y). Trim / Fillet / Offset on lines and polylines only.
**Part 3 — the screen:** black canvas across the whole width, crosshair cursor, colours as AutoCAD on black (a black stroke is drawn white like colour 7); the pen opens a dark ribbon laid out as AutoCAD's Home tab — Draw (Line, Polyline, Circle, Arc, Rectangle, Point), Modify (Move, Copy, Stretch, Rotate, Mirror, Scale, Trim, Fillet, Join, Erase, Offset), Annotation (Text, Dimension, Leader, Edit Text), Layers (Layer Properties, the layer drop-down with on / freeze / lock / colour, Make Current, Match Layer), Properties (Match Properties, colour, line type, line weight) — with this program's own icons; no Table, no Array. The command line under the canvas takes AutoCAD names and aliases (LINE/L, PLINE/PL, CIRCLE/C, ARC/A, RECTANG/REC, POINT/PO, MOVE/M, COPY/CO, STRETCH/S, ROTATE/RO, MIRROR/MI, SCALE/SC, TRIM/TR, FILLET/F, ERASE/E, OFFSET/O, JOIN/J, TEXT/T, TEXTEDIT/ED, DIMLINEAR/DLI, LEADER/LE, LAYER/LA, MATCHPROP/MA, LAYMCUR, LAYMCH), shows AutoCAD's prompts and option words (clickable), takes `x,y`, `@dx,dy`, `@d<angle`, a number (direct distance or value), Enter / Space = confirm, Esc = cancel, Enter on an empty line repeats the last command, Ctrl+Z undoes; typing anywhere on the canvas goes to the command line; objects may be picked first (noun-verb: then a command, the layer drop-down, the properties, Delete) or when asked (verb-noun). Errors, corrections and layers are palettes beside the drawing that open and close. Layer on / freeze / lock / colour are for the user's screen only. AutoCAD's own prompt and message text is English in ar and en (as AutoCAD), French in fr; the program's own advice is Arabic in ar. MIRROR changes the original (no «keep source», since a copy's handle is unknown before saving); TEXT asks start point, height, text (no rotation: `add_text` has none).
**Part 4:** run locally with Docker for the owner.
**Part 5 — draw on any layer; the layer's meaning decides (owner 2026-11-19, after trying it):** a line, polyline, circle, text or point may be drawn on any layer. On a layer without a rule it is **drawing only** (e.g. a house): the build ignores it and it hides no error (the command line says so once per layer). For the build to understand what was drawn, the layer gets a **meaning** in the Layer Properties Manager: «like <mapped layer>» (`add_layer {layer, like}`, also for a layer of the drawing that has no rule — everything on it is then read as that layer, e.g. a new cable layer read as a route). A new layer may be created «drawing only» (`add_layer {like: null}`). A layer with a rule of its own keeps it (API `moveLayerTargets` and the worker agree). Moving an existing item to a layer still needs a usable rule (owner rule of 2026-11-09: an item never drops out of the checks with its error). The program does not guess a type from the shape: the meaning is the user's choice (CLAUDE.md rule 10). Also: LAYER / LA and the Layers button open a pop-up like AutoCAD's Layer Properties Manager (status, name, on, freeze, lock, colour, meaning; new, delete, set current, rename; search) instead of a side list; between commands a click in the edit mode picks the item and shows its panel and error tools as in the normal view.
**Part 6 — the command-line options of each command (owner 2026-11-19: «as if I am working in AutoCAD»):** MOVE / STRETCH Displacement and «use first point as displacement»; COPY Displacement, mOde (Single / Multiple, kept), Exit / Undo; ROTATE Copy and Reference (angle or Points); SCALE Copy and Reference (length or Points); MIRROR «Erase source objects? [Yes/No] <No>» (No keeps a copy where the objects were: `copy_item` 0,0 and the original turns, since a copy's handle is unknown before saving — the same for ROTATE / SCALE Copy); LINE Close / Undo; PLINE Arc (tangent arcs: endpoint, Line, Second pt, CLose, Undo), Close, Length, Undo; CIRCLE 3P / 2P / Ttr / Diameter; ARC Center (start, end or included Angle) and End (Radius, Angle, centre); RECTANG Chamfer and Fillet (kept), Area, Dimensions, Rotation; TRIM shift-select to extend, cuTting edges, eRase, Undo; FILLET Undo, Polyline, Radius, Trim (Trim / No trim, kept), Multiple, shift-select for a sharp corner; OFFSET Through, Erase (Yes / No), Layer (Current / Source), Multiple, Undo; DIMLINEAR <select object>, Mtext / Text, Horizontal / Vertical; LEADER Annotation / Undo; LAYMCH Name; «Select objects:» ALL, Previous, Remove, Add. AutoCAD's settings lines are printed as AutoCAD does (copy mode, fillet mode and radius, offset settings, text style, point modes). Not offered, because the build keeps nothing of them: PLINE / RECTANG Width and Halfwidth, RECTANG Elevation / Thickness, TEXT Justify / Style / rotation, DIMLINEAR Angle / Rotated, LEADER Format, MATCHPROP Settings; Array and Table stay out (owner).
**Consequences:** no migration (corrections are JSON). Notes and styles count against the cap of 5000 corrections per file. Next ADR: 052, next migration: 0027.

## ADR-052: The supervisor picks the contractor of each work line — Accepted (owner, 2026-11-21); subcontractors part 2 of 3, completes ADR-036 (part 2)
**Context:** ADR-036 part 1 registers contractors on a work order with lines (work-order line + scope), quantities and dated prices. Part 2 attributes recorded work to them. The owner answered six questions one at a time on 2026-11-21.
**Decision (owner):**
- The contractor is picked **per work line**, not once per update. One update may carry several lines and several contractors, and the **same work-order line may be split** between contractors in one update (owner example: 100 m = 20 + 30 + 50), each part with its own contractor (and so its scope) and quantity.
- Only the contractors registered on that work-order line are offered, as **contractor lines** (contractor + scope). **«الشركة نفسها» (own crew)** is always offered on every work line, also on lines that have contractors; a line with no contractor is recorded as «الشركة نفسها». Own-crew work counts for no contractor; it has no scope and no cap of its own (the work-order overrun flag of ADR-024 still applies).
- **Material lines carry no contractor**: they are recorded on the update's work as a whole (owner example: bundle 7-way 120 m).
- A quantity above **what is left** of the contractor line is **rejected** (not flagged): left = contractor quantity − (pending + approved work on it); **rejected work does not count**. The phone blocks it when it knows (its bundle numbers plus its own unsent updates); otherwise the server rejects at sync (`CONTRACTOR_QUANTITY_EXCEEDED`) and the phone shows it in «في الانتظار» with the reason. The admin raises the contractor's quantity first.
- **Correcting a wrong contractor** is done by the PM while reviewing, keeping the old choice in history, and must respect the new contractor's cap. The review screen (QC inbox) is Phase 5, so **the correction is postponed to Phase 5** (owner 2026-11-21).
- Updates recorded before this ADR are trial data (owner): their work lines simply stay without a performer.
**Mechanism:** shared `LinePerformerSchema` (`{kind:'contractor', contractorLineId}` | `{kind:'self'}`) on `UpdateLineInputSchema.performer` — required on work lines, null on material lines; a work-order line may repeat in the work step once per performer. Rejection codes `CONTRACTOR_LINE_NOT_FOUND`, `CONTRACTOR_QUANTITY_EXCEEDED`. Bundle `CatalogItem.contractors[]` (contractor line id, contractor id and name, scope, quantity, recorded quantity; never prices). Contractor conflicts `QUANTITY_BELOW_RECORDED` (the admin cannot lower a contractor line under its pending + approved work) and `LINE_HAS_WORK` (a contractor line or registration with recorded work cannot be removed). Migration `0027_update_line_performer.sql`: `execution_update_lines.performer` / `contractor_line_id` (same project and same work-order line as the update line, checked by trigger), the per-update uniqueness widened to the performer, and a trigger that locks the contractor line and refuses work above its quantity (backstop to the API check); the push is already serialised per project (ADR-024).
**Security review (2026-11-21):** no High; one Medium fixed (updates saved on a phone before this ADR: stored ops are read with work lines as «الشركة نفسها», and a line with `performer: null` hashes as before, so an old resend stays a duplicate). Lows fixed: registration removal locks its contractor lines in id order like the push (no deadlock); a trigger/FK violation of the cap backstop rejects the op instead of failing the batch. Lows accepted: QC users (`execution:read`) can read the bundle's contractor names, scopes and quantities (no prices, no contact data) — part 3 must not give the contractor role `execution:read` without filtering; the DB cap backstop covers INSERT only, so a Phase 5 "un-reject" must re-check the cap. An app version from before this ADR gets its work updates refused as invalid (trial devices are upgraded).
**Not in this part:** the PM correction (Phase 5 with the QC inbox); part 3 (read-only contractor login).
**Consequences:** Next ADR: 053, next migration: 0028.

## ADR-053: Read-only contractor login (web and phone) — Accepted (owner, 2026-11-21); subcontractors part 3 of 3, completes ADR-036 (part 3)
**Context:** ADR-036 Q9 gave the contractor a read-only login (account linked to the contractor record, several per company; its own lines, quantities, prices, recorded work with QC status and reason; never client prices or other contractors; server-enforced). The owner answered six more questions on 2026-11-21.
**Decision (owner):**
- **Accounts** are created, stopped and restarted **by the platform admin only**. The owner first chose "admin and PM" (2026-11-21), then changed it after the security review (High: an account sees every project of its contractor, so the PM of one project who typed its password could read the contractor's other projects). The initial password is typed by the admin; stopping revokes its sessions.
- The contractor logs in on the **web and in the mobile app** (read-only, readable offline on the phone).
- He sees, for every work order he is registered on, his lines, quantities and prices (dated history), and the work recorded on him as a **list, no drawing**: element (type + code), date, quantity, review status and reason, and its **value** = quantity × his price. **No photos, no supervisor name, no GPS**; never client prices, other contractors or own-crew («الشركة نفسها») work.
- The price of a work line is his price in force on the day the supervisor **recorded it on site** (`capturedAt`, device time). ASSUMPTION: that day is read in Africa/Cairo (no project time zone yet); a day before his first price uses the first price.
- **Three separate totals**: approved, pending, rejected (per currency). Until the QC inbox (Phase 5) every work line shows as pending.
**Mechanism:** shared `contractor-portal.schemas.ts`; `MeResponse.contractor`. Migration `0028_contractor_accounts.sql`: `contractor_accounts (user_id PK → users, contractor_id → contractors, created_by, created_at)`. A contractor account is never admin and never holds a project assignment (both refused). Routes (platform admin): `GET|POST /admin/projects/:projectId/contractors/:registrationId/accounts`, `PATCH …/accounts/:userId`; `GET /contractor/me` (only an active contractor account; every query filtered by its contractor id). Values computed in SQL numeric (exact, never floats). Web: accounts section on the admin project contractors section; a contractor home page. Mobile: a contractor login lands on a read-only screen cached in the encrypted vault.
**Consequences:** Next ADR: 054, next migration: 0029.

## ADR-054: Supervisors work by site; zones retired — Accepted (owner, 2026-11-21); Phase 2 point 2-ج; changes ADR-049 (names of all sites) and ADR-037 (GPS point from any zone)
**Context:** zones had names only and no boundaries; the phone kept a supervisor's features inside his zone polygons, so a supervisor on a name-only zone saw nothing (fail closed). ADR-049 put central and sites in the work order, each site with its drawings. The owner answered four questions on 2026-11-21.
**Decision (owner):**
- Work is split between supervisors **by site**: each supervisor holds one or more sites of the work order; **a site may have several supervisors**. Name-only zones are retired (no longer used for anyone).
- A supervisor **does not see other sites at all**: the phone gets only the names and drawings of his sites, and he records (updates, As-Built edits, GPS points) only on them. This replaces ADR-049's "every supervisor sees every site name" (2026-11-18) and ADR-037's "a GPS point from any zone". Drawings without a site («بدون موقع», trial data) are never sent to a supervisor.
- The **admin and the PM** (within his project) give supervisors their sites. Accounts and the supervisor's assignment to the project stay with the admin.
- PM and QC stay project-wide. A supervisor with no site sees nothing. Taking a site away makes his unsent updates on it fail at sync (`FEATURE_OUT_OF_SCOPE`, shown in «في الانتظار»).
**Mechanism:** shared `work-orders/supervisor-sites.schemas.ts` (`SupervisorSitesResponse`, `ReplaceSupervisorSitesRequest`, event `supervisor.sites_changed`), permission `supervisor_sites:manage` (admin, pm), `ProjectMembership.siteIds`, bundle scope `{kind:'sites', siteIds}` (replaces `zones`), assignments take no zone and `contractor` is no longer assignable (ADR-053 accounts). Migration `0029_supervisor_sites.sql`: `supervisor_sites (project_id, user_id, site_id → work_order_sites ON DELETE CASCADE, created_by, created_at, PK (user_id, site_id))`; trigger: the user holds a supervisor assignment in that project and the site is the project's; removing the assignment removes his sites. Scope: a design feature is in a supervisor's scope when the drawing of its revision belongs to one of his sites; an As-Built added feature through the drawing it was added on (else out of scope, fail closed). Routes `GET /projects/:p/supervisor-sites`, `PUT /projects/:p/supervisors/:userId/sites`.
**Security review (2026-11-21):** High fixed — a supervisor read project-wide REST routes (CAD files, revisions, tiles, site and drawing lists, work orders); the supervisor role now holds only `execution:*` and `asbuilt:*`, both filtered by his sites (the phone uses nothing else). Medium fixed — the bundle catalog lists only lines of work orders that hold one of his sites (none without sites). Medium mitigated — sites have no boundary, so a supervisor's As-Built geometry outside the extent of the drawing it is recorded on (+ tolerance) is flagged `OUTSIDE_DRAWING` for review, never refused. Lows fixed: sites replacement locks the supervisor's assignment (no orphan rows, no duplicate-key 500); the web proxy passes only the two routes; the phone deletes cached drawings of sites taken away.
**Consequences:** Next ADR: 055, next migration: 0030.

## ADR-055: More of AutoCAD on the drawing screen — tab-strip buttons, full screen, OpenStreetMap, right-click menu, more Draw / Modify commands — Accepted (owner, 2026-11-24); builds on ADR-051
**Context:** the owner listed what the AutoCAD-like screen still lacks, with screenshots of AutoCAD's panels, and approved a plan in six parts (built in order, each committed alone).
**Decision (owner, 2026-11-24):**
- **Part 1 — tab strip next to «Home»:** Undo (Ctrl+Z), Redo (Ctrl+Y; a new edit empties it, as AutoCAD), and a button that hides / shows the error markers on the drawing. The owner dropped the «back to zero» button.
- **Part 2 — full screen and OpenStreetMap:** a canvas button puts the whole workspace on the screen (browser Fullscreen API). An «OpenStreetMap» button in the Annotation panel shows OSM under the drawing in place of the black background; **tiles load only when it is pressed**. Drawing point → project CRS (unit + placement, as the build) → WGS84 for display only → Web Mercator tiles. Off until the file's mapping has its CRS. Attribution shown (OSM tile policy).
- **Part 3 — right-click menu on picked objects:** Isolate (Isolate / Hide / End Object Isolation, screen only), Erase, Move, Copy Selection, Scale, Rotate, Draw Order, Group, Add Selected, Select Similar, Deselect All, Properties — only these. Right button no longer pans or picks.
- **Part 4 — Draw and Modify:** Draw slide-out (Spline Fit / CV, Ray, Construction Line, Multiple Points, Divide, Measure, Region, Wipeout, Helix, Donut, Polygon), Hatch ▾ (Hatch, Gradient, Boundary), Ellipse ▾ (Center, Axis-End, Elliptical Arc); Modify slide-out (Break, Break at Point, Lengthen, Reverse, Array (rectangular), Delete Duplicates (OVERKILL), Draw Order ▾). Two new **screen-only** correction kinds, checked by the API and the worker and ignored by the build: `add_shape {shape: hatch | gradient | wipeout | donut | xline | ray, layer, points, pattern (SOLID / ANSI31 / ANSI37 / DOTS) | null, scale, angle, color | null, color2 | null, inner | null, outer | null}` and `set_order {handle, order}` (drawn lowest first; latest wins). Curves (spline, ellipse, polygon, helix, boundary, region) are `add_curve` polylines, so the layer's meaning decides what the build reads; Break / Lengthen / Reverse are `set_curve` (+ `add_curve` for a second piece); Divide / Measure are `add_item` points on the current layer; Array is `copy_item`; Overkill is `erase_item`. ADR-051's «no Array» is lifted by the owner.
- **Part 5 — the full Layers panel + FIND:** Off, Isolate, Freeze, Lock, Turn All On, Unisolate, Thaw All, Unlock, Previous, named layer states (kept in the browser), Layer Walk and locked layer fading are for the screen (as ADR-051). Saved: Change to Current (`move_layer`), Copy Objects to New Layer (`copy_item` gains `toLayer`, null = the original's), Merge (`merge_layer {from, to}`: rows of `from` move to `to`, which keeps its own rule and must have a usable one; the worker also reads the curves of `from` even without a rule), Delete (`delete_layer`). FIND finds texts and block values and replaces them (`set_text`, `set_attribute`).
- **Part 6 — Groups and Block:** `set_group {name, handles, block}` (screen only; latest of a name wins; no handles = ungroup); PICKSTYLE picks a whole group. INSERT places a copy of a block reference of the drawing (`copy_item`); BLOCK makes a named block of the page (`set_group` with `block: true`); EATTEDIT changes a value (`set_attribute {handle, from, to}`: the insert's first attribute with that value; the view has no tags). Block Edit, Define / Manage Attributes and Synchronize need block definitions: shown greyed, done in AutoCAD.
- **Part 7 — the Text panel (Express Tools) and TABLE (owner 2026-11-26; Arc Aligned and Remote Text dropped; ADR-051's «no Table» lifted):** Modify Text ▾ = Change Case (TCASE: `set_text`), Rotate (TORIENT, «Most Readable» turns texts between 90° and 270° by 180°: `rotate_item` about each text's point), Fit (TEXTFIT); Explode and Justify are greyed (no font outlines nor justification in the view). Convert to Mtext (TXT2MTXT; Settings: Combine — the texts top to bottom joined into the first with `set_text`, the others `erase_item`, the result wrapped at the widest of them), Auto Number (TCOUNT exactly: «Sort selected objects by [X/Y/Select-order] <Y>», «(Start,increment) <1,1>», «[Overwrite/Prefix/Suffix/Find&replace..] <Prefix>»; texts by `set_text`, block values by `set_attribute`; a Find&replace text without the string takes no number), Enclose in Object (TCIRCLE: offset factor <0.35>, Circles / Slots / Rectangles, Variable / Constant → `add_curve` closed on the current layer), Text Mask / Unmask (TEXTMASK: Wipeout or Solid of an ACI colour, offset factor <0.35>). New screen-only kind `set_text_format {handle, widthFactor | null, mtext, wrap | null, mask {offset 0-5, color | null} | null}` (texts of the drawing only; latest wins). TABLE opens AutoCAD's Insert Table dialog (Standard style of acadiso: text 4.5, title 6, margins 1.5, column width 63.5; Start from empty table; insertion point or window; columns, column width, data rows, row height in lines; cell styles of row 1 / row 2 / the others; preview; «From a data link» and «Data Extraction» greyed), then the command line asks the insertion point (or the window) and each cell in turn (Enter skips, Esc keeps the table) → screen-only `add_table {layer, x, y, columns[], rows[], height, styles[3], cells}`. A saved table is not edited again on the page (withdraw it and draw it again). Text lengths are estimated (0.6 × height per character), so TEXTFIT and frames are as exact as that estimate.
- **Part 8 — HATCH as AutoCAD with the «Hatch Creation» tab:** `add_shape` gains `loops` (more boundaries of one hatch, ≤100), `island` (normal / outer / ignore), `background`, `transparency` (0-90), `origin`, `double` (user-defined) and `drawOrder` (none / back / front / behind / above; default behind), and the patterns grow to AutoCAD's acad.pat ANGLE, ANSI31-38, AR-B816, AR-B88, AR-BRSTD, AR-HBONE, BRICK, CROSS, DASH, DOTS, EARTH, GRASS, HEX, HONEY, LINE, NET, NET3, SQUARE, STARS, TRIANG, ZIGZAG, USER and the gradients GR_LINEAR … GR_INVCUR (GR_ only for a gradient). All checked by the API (no handle) and the worker, ignored by the build; saved hatches without the new fields keep AutoCAD's defaults. While HATCH / GRADIENT runs, the ribbon shows the contextual «Hatch Creation» tab instead of the Home panels: Boundaries (Pick Points, Select, Remove; Recreate greyed — it edits an existing hatch), the Pattern gallery (swatches drawn from the patterns; the gradients when the type is Gradient), Properties (Pattern / Solid / Gradient / User defined, colour «Use Current», background «None» or gradient colour 2, transparency, angle, scale or spacing + Double), Origin (Set Origin, back to 0,0), Options (Associative, Annotative and Match Properties greyed with the reason; ▾ gap tolerance, Create Separate Hatches, island detection, draw order) and Close Hatch Creation. «Pick internal point or [Select objects/Undo/Remove boundaries]:» — each pick adds its boundary and, unless Ignore, the loops inside it as islands, to ONE hatch drawn at once as a preview with the tab's values; Undo takes back the last pick; Enter or Close makes the hatch (one per pick with Create Separate Hatches); Esc drops it. The command line's old Pattern / Scale / Angle options moved to the tab.
- **Part 9 — every existing command reviewed against AutoCAD 2D (owner 2026-11-26, «exactly as AutoCAD»):** question prompts list options without «or»; ROTATE / SCALE / CIRCLE Diameter and Ttr / TEXT height offer the last value; OFFSET starts at <Through>; LINE Enter continues from the last line; COPY Array (count, Fit); TEXT goes on line after line (5/3 of the height lower); TEXTEDIT Edit mode = Multiple; TRIM offers Undo after a trim; LAYOFF / LAYFRZ pick one object at a time with Undo, LAYLCK / LAYULK one object; SPLINE, DONUT, ELLIPSE Arc and HELIX (height or Turns) prompts as AutoCAD; DIVIDE 2–32767; LENGTHEN Undo; aliases BPOLY, DIMLIN, PAINTER. Still different (no data in corrections or not built): T is TEXT (no MTEXT), one-line LEADER text, LENGTHEN DYnamic, RECTANG Pick points, XLINE Ang / Bisect / Offset.
- **Part 10 — layout, selection, grips and Properties as AutoCAD (owner 2026-11-26):** the tab strip is always shown (Home; the pen, which becomes «حفظ» / «إلغاء» in the edit mode in place of the big buttons at the ribbon's right end; Undo, Redo, error markers, +, −, fit, full screen, crosshair, Layers, Errors, Corrections, Properties — the canvas buttons moved there). **Full screen is now an in-page full window** (fixed, covers the page; Esc only cancels the command; leave by its button) in place of Part 2's browser Fullscreen API. The ribbon is one row: panels shrink from the right into «Open the X panel» flyouts; OpenStreetMap has its own «Map» panel. Crosshair small (CURSORSIZE 5 with the pick box) ⇄ full, kept in the browser; zoom out to fit / 100000. Selection: window adds (PICKADD 2), Shift + window removes, a page block is picked whole. Grips as AutoCAD (line ends + mid, polyline vertices + segment mids, circle centre + quadrants, arc ends / mid / centre, ellipse centre + axes, one insertion grip for a text or a block, one grip at the box middle for a group; GRIPOBJLIMIT 100; blue / pink hover / red hot) and grip STRETCH «** STRETCH ** Specify stretch point or [Base point/Copy/Undo/eXit]:» → `set_curve`, `move_item` or `scale_item`. Properties palette (right-click, Ctrl+1, strip button): type drop-down (one type / All (n)), General, Geometry, Text, Misc, Attributes; its cells make the same unsaved edits as the commands; a value the web view does not carry or no correction can change is read-only with the reason in its tooltip. Contract: view entities may carry `insert {x, y, rotation, scaleX, scaleY, name}` (the worker writes it for INSERTs); views prepared before have none, so the block grip is hidden and Position / Name are read-only until the view is prepared again. **Limits:** arc end / mid, ellipse axis and spline end grips are shown but not stretched («do it in AutoCAD»); Enter / Space in grip mode exits (AutoCAD cycles MOVE / ROTATE / SCALE / MIRROR); Shift + click on an unpicked object adds; no implicit click-click window; added curves have no grips; text height / rotation, block scale, arc angles, linetype scale, transparency and text style are read-only in Properties.
- **Part 11 — the status bar (2D) and one Undo / Redo for everything:** coordinates (AutoCAD unit formats), MODEL, Grid, Snap ▾, Ortho (F8), Polar ▾ (F10, PolarSnap), Object Snap ▾ with the 14 2D modes in AutoCAD's order (OSMODE bits, default 4133; Settings / F3; AutoSnap markers as AutoCAD, Tab cycles; typed END / MID / … / NON overrides), Object Snap Tracking (F11, acquired after 500 ms), Dynamic Input (F12), Lineweight (LWDISPLAY), Transparency (TRANSPARENCYDISPLAY: off draws hatches opaque), Selection Cycling, Units, Quick Properties (read-only), Isolate Objects, Clean Screen (Ctrl+0 hides the ribbon and the palettes), the customisation gear and the Drafting Settings dialog; settings kept in the browser. The snapped point feeds every command's clicks and rubber band (order osnap > tracking > snap + ortho / polar). Selection Filter (3D sub-object filters) and Annotation Scale (no annotative objects) are greyed with the reason. Undo / Redo: one timeline of edits and screen states (layer on / off / freeze / lock / colour, isolate / hide, layer states, locked fading); a whole command is one step (AutoCAD U) and echoes its name; a new step empties Redo; zoom and pan are not steps; «حفظ» and «إلغاء» empty it, so Undo stops at the last save. **Limits:** Insertion snap works on texts only (the view has no block insertion points); the grid is drawn over the drawing; Ortho / Polar have no last point for added commands that keep their points in flags; Undo does not bring back the layer panel's current state name or LAYUNISO's memory; the old coordinate box at the canvas corner is still shown next to the status bar's.
**Consequences:** no migration (corrections are JSON). Shapes, orders, groups, text formats and tables count against the 5000 corrections per file and 200 per save. Parts 7-11 were built in four parallel branches (`feat/cad-exact-1` … `-4`) and merged together in `feat/cad-exact` (2026-11-26). ADR-056 and ADR-057 were taken on main meanwhile; next ADR: 058, next migration: 0032.

## ADR-056: Supervisor picks the BOQ line by element → main group → sub group; digging L × W × D; «التخطيط» button — Accepted (owner, 2026-11-25); Phase 2 point 2-ب; builds on ADR-048 (groups) and ADR-052 (performer)

**Context:** the owner set, element by element (2026-11-21 … 2026-11-25), which main groups the supervisor sees when he taps an element of the drawing. The map is one system-level rule (by ADR-048 main-group name), not per contract.

**Decision:**
- **Map (seeded):** route on a General drawing = حفر، بنادل، طبقة خرسانية، كونيكتور، طبات، تخطيات، عدايات، مواسير، SUBDUCT، كابلات ألياف ضوئية، أعمال الدفع الهوائي، مانع تسريب، طبقة إحلال، H.C، كابلات نحاس (15); route on a Secondary drawing = the same without كابلات نحاس (14); a ring is recorded as a route; cabinet = قاعدة كابينة، كابينه، ODF، مقسم اشارة، RACK; box = BOX، أعمال الدفع الهوائي، مقسم اشارة; room (DH, HH-I, HH-II, MH-I…IV, new or existing) = غرف، لحام في الغرف (cleaning, raising, frame & cover … stay sub groups of غرف); joint = لحام في الغرف; the «التخطيط» button of each drawing (both kinds, no element tapped) = As Built، GIS، AS PLAN.
- **Flow:** tap element → main groups of that element that have lines in the bundle's work orders → sub group (lines without a sub group show directly) → line → performer (ADR-052) → quantity. Lines whose main group no element offers are not reachable; an older server (no map) keeps the flat list.
- **New main group:** a main group used by some contract line and linked to no element is a warning on the admin screen «العناصر والمجموعات» (platform admin), which replaces an element's list; the change applies to all contracts and is an event (`element_groups.changed`). The map only guides the device: the server never refuses a line because of the map (devices may be offline with an older map).
- **Digging L × W × D (owner 2026-11-17):** a line whose unit is m3 and whose main group is حفر or طبقة خرسانية (owner confirmed the concrete layer 2026-11-25) takes length, width and depth from the supervisor; quantity = L × W × D rounded half up to 4 decimals (`volumeOf`). The catalog says which lines (`needsDimensions`); the server refuses missing dimensions (`DIMENSIONS_REQUIRED`), dimensions on another line (`DIMENSIONS_NOT_ALLOWED`) and a quantity that is not the product (schema). Dimensions are stored on the update line and shown in QC.
- **«التخطيط» update:** `featureId = null`, `drawingId` = the published drawing; scope = that drawing's site (ADR-054; `DRAWING_NOT_FOUND`, `DRAWING_OUT_OF_SCOPE`); no GPS distance flag (no element).

**Mechanism:** shared `execution/element-groups.ts` (`ELEMENT_KEYS`, `elementKeyOf`, `DEFAULT_ELEMENT_GROUPS`, `groupsForElement`, `lineNeedsDimensions`, `volumeOf`, admin schemas); `CatalogItem.group` / `needsDimensions`; `OfflineBundle.elementGroups`; `UpdateLineInput.dimensions`; `RecordUpdatePayload.featureId` nullable + `drawingId`. Migration `0030_element_groups.sql`: `element_group_map (element PK, mains text[], version, updated_by, updated_at)` seeded with the map; `execution_update_lines` + `length_m`, `width_m`, `depth_m` numeric(18,4) (all or none); `execution_updates.feature_id` nullable + `drawing_id` (exactly one of the two). Routes `GET /admin/element-groups`, `PUT /admin/element-groups/:element`.

**Security review (2026-11-25):** no High. **M1 (already on main):** push checked work-order lines by project only, so a supervisor could record on a line of a work order outside his sites (and on its contractor) → `findItems` now takes the scope like the catalog (ITEM_NOT_FOUND). Defence in depth: today a project has one work order (`work_orders_one_per_project`), so every site of the project is on the same work order and no int test can build the case. **L1:** a payload with both `featureId` and `drawingId` is refused. **L3:** group names refuse control and bidi-override characters. **L2 (open):** dimension rules come from the server's current group, so an admin group change while a phone is offline can refuse its queued op for good. L4 (whole map sent to every bundle) accepted: names only. Next ADR: 057, next migration: 0031.

## ADR-057: The work date of an update — chosen by the supervisor, read in Cairo; the contractor price follows it — Accepted (owner, 2026-11-25); closes the two ADR-053 assumptions
**Context:** ADR-053 priced a contractor's work on the day the supervisor recorded it on the phone (`capturedAt`, device time) and left two assumptions: that day is read in Africa/Cairo, and a day before the contractor's first price uses the first price. The owner answered on 2026-11-25 and added that the supervisor enters work under the date it was done (e.g. today is the 11th, he enters work of the 10th: the 10th counts).
**Decision (owner, 2026-11-25):**
- Every work update carries a **work date** (`workDate`, a calendar day). On the phone it starts at today and the supervisor may pick an **earlier** day, with **no limit** on how far back.
- The day is read in **Africa/Cairo** (confirmed).
- A work date **after today** (Cairo, by the server's clock when the op arrives) is refused: `WORK_DATE_IN_FUTURE`.
- The contractor price is his price in force on the **work date** (not the day of saving or sending).
- A contractor picked on a work line whose work date is **before his registration date** on the work order is refused: `CONTRACTOR_NOT_REGISTERED_ON_DATE` («المقاول ما كانش متسجل في التاريخ ده»). Work by «الشركة نفسها» on that date is accepted. This replaces the "first price" assumption: no contractor work can predate his first price (it is dated on his registration day, ADR-036).
**Mechanism:** shared `RecordUpdatePayload.workDate` (ISO date; null only from phones built before this ADR → the Cairo day of `capturedAt`, no future check), `ExecutionUpdate.workDate`, `CatalogContractor.registeredOn`, `WORK_DAY_TIME_ZONE`, `workDayOf(instant)`, new rejection codes. Migration `0031_update_work_date.sql`: `execution_updates.work_date date NOT NULL` (existing rows = Cairo day of `captured_at`); DB backstop on `execution_update_lines`: a contractor line's registration date ≤ the update's work date. Contractor portal prices by `work_date`. Phone: work-date field in the update wizard (today, earlier days only); contractors registered after the chosen day are not offered.
**Security review (2026-11-25):** no High. **M1 fixed:** a phone a few minutes fast at midnight sent "tomorrow" and got a final refusal; the future check now allows the clock tolerance (`CLOCK_SKEW_TOLERANCE_MS`, 5 min). **Fixed (Low):** an invalid or future typed date blocks the work step; a date change that drops contractor lines shows a notice; `workDayOf` falls back to Egypt's offset rule when the phone's engine has no Intl time zones (checked hour by hour against Intl, 2024–2027). **Found in the same pass:** updates a phone stored before ADR-057 have no `workDate`, so `ExecutionUpdate.workDate` accepts null when read back. **Accepted / open:** a phone still on the old app offers every contractor, so its work dated before a contractor's registration is now refused (update phones with this release); migration 0031 and the new API must go out together (the column is NOT NULL); backfilled rows are not resent to phones (they need no work date); a typo in the year (e.g. 2016) is a valid earlier day — a «far back» confirmation or a QC flag is a possible mitigation for the owner to decide.
**Consequences:** the work date is part of the op hash only when set (older ops resend unchanged). Next ADR: 058, next migration: 0032.

## ADR-058: The supervisor records on the Secondary drawings too; a shared cabinet takes its work in one drawing — Accepted (owner «نفذ», 2026-11-26); ADR-040 part I (recording half)
**Context:** since ADR-049 part B the phone lists every published drawing of the supervisor's sites (General and Secondary) and ADR-056 maps groups to Secondary elements (box, Secondary route), but the push still accepted elements of a General revision only (`REVISION_NOT_PUBLISHED` on a Secondary element, ADR-040 security note L1). The ADR-040 rule decided by the owner on 2026-11-11 was not built: a cabinet shared by both drawings (same name) is recorded in one drawing only, first one wins, no double counting.
**Decision:**
- An `execution_update.record` op may target an element of any published revision of a drawing in the caller's sites, General or Secondary (site scope, revision and «outdated» rules unchanged).
- **Shared cabinet:** a cabinet whose name (`cabinetNameKey`: trimmed, upper case, no whitespace) is also a cabinet of another drawing of the same site belongs to the first of those drawings that holds work on it that is not rejected. An update on the namesake in any other drawing is refused: `CABINET_RECORDED_IN_OTHER_DRAWING` («الكابينة دي متسجل عليها شغل في الرسمة التانية»). When all the work in the owning drawing is rejected, the cabinet is free again. Checked under the project lock, so two pushes cannot both be first. A cabinet without a name is not matched (publishing already refuses unmatched cabinets).
**Not changed (still General only):** As-Built edits, As-Built export and GPS point proposals (the Secondary is placed from the General's cabinets, ADR-042).
**Open:** the phone does not block a shared cabinet in advance; the refusal shows in «في الانتظار». A phone-side hint needs the other drawing's cabinets and updates in the bundle.
**Consequences:** no migration. Next ADR: 059, next migration: 0032.

## ADR-060: AutoCAD-exact drawing screen, round 2 — pointer speed, Object Snap at every point prompt, shortcuts, icon tab strip — Accepted (owner «نفذ كل حاجة للآخر», 2026-11-26); builds on ADR-055
**Context:** with OpenStreetMap and Grid on and zoomed far out, every command (MOVE above all) froze for seconds when the pointer neared objects: the 10 px snap aperture covered thousands of objects and each pointer move built their shapes, crossed all segments and sorted all hits.
**Decision:** (1) A grid-bucket spatial index of entity boxes (`model/entity-grid.ts`) serves snaps and hit-testing; shapes are cached per entity; snap work is bounded (300 nearest objects, 48 nearest segments crossed, one Nearest, 16 hits per mode). The pointer lives in a store outside React (`createPointStore`); only `DrawingCanvas` subscribes; hover work runs once per frame; the base layer is cached from 300 entities (and notices layer colours / note height / locked fade); big MOVE ghosts are capped; the grid is memoised and hidden with «Grid too dense to display». (2) Grips take Object Snap (Ortho / Polar from the grip base) — the cause of vertices not landing on another vertex; JOIN checks the worker's rule on the page before queuing. (3) FROM and M2P overrides, Shift+right-click snap menu, Arabic-layout typing via `event.code` / key map. (4) Ribbon panels that do not fit collapse under ▾; floating translucent command line; icons-only tab strip with English tooltips; no focus ring on the canvas; one side palette at a time, full height; AutoCAD shortcuts (Ctrl+C/X/V/Shift+C/A/S/1/9, F1/F2…) with an in-page clipboard (`model/cad-shortcuts.ts`).
**Consequences:** no migration, no API change. Limits: deferred PER/TAN at a first point, Temporary Track point and Point Filters are not built; the clipboard is in-page (resets when the viewer remounts); cut-then-paste in one save (`erase_item` + `copy_item` of the same handle) was only checked in the web preview; with Ctrl+9 off the command line's error notice is hidden. Not tried in a browser by the owner. Next ADR: 061.

## ADR-059: A read-only web page lists the work recorded on the phones — Accepted (owner «نفذ», 2026-11-26)
**Context:** before the Phase 2 trials the web had display parts for updates (`features/execution-updates`) but no page and no API to list them; only the phone sync routes returned updates. A phone trial could not be checked from the web.
**Decision:**
- New page «الشغل المسجّل» in the project menu (`execution:read`), read only. Each update shows its element (or «التخطيط») and code, site, drawing kind and number, revision, work type, supervisor, work date, received and phone times, the raw GPS fix (WGS84 for display), its accuracy and distance from the element, flags, lines (item, quantity or L × W × D, work order, contractor and scope or «الشركة نفسها»), label, note, rejection reason and photos.
- Filters: status (default all) and site; newest received first; 20 per page (100 at most per request, technical).
- Reach: the same as the sync feed (ADR-054). PM, QC and admin see the whole project; a supervisor only his sites. The site of an update is the site of its drawing (the planning update's drawing, else the drawing of its revision).
- Photos are served by the API through the web proxy; a photo outside the caller's reach, unknown, or still uploading answers 404.
**Not in scope:** approving or rejecting updates (QC review), quantities and money.
**Mechanism:** shared `execution/update-list.schemas.ts`; routes `GET /projects/:id/execution-updates` and `GET /projects/:id/execution-updates/photos/:photoId` (sync rate limits); proxy resource `execution-updates`. No migration. Next ADR: 060, next migration: 0032.

## ADR-061: Items drawn on the page are objects — later corrections may edit them; withdrawing cascades — Accepted (owner item 36, «نفذ كل حاجة للآخر», 2026-11-26); builds on ADR-050, ADR-051
**Context:** items drawn on the drawing page are corrections (`add_curve`, `add_text`, `add_item`, `copy_item` add a row with handle `FIX-<correction id>`; `add_note`, `add_shape`, `add_table` are screen only and have no row). Until now the API refused any correction that named a `FIX-` handle (it checked only the extracted rows), so what the owner had drawn could not be moved, copied, erased or restyled after saving, unlike AutoCAD.
**Decision:**
- **Handles.** A correction may name `FIX-<id>` of a correction in force that added an item. The API accepts it only if the item exists at the point the request applies: computed from the corrections in force plus the earlier requests of the same save, in order (an item erased earlier is gone). The kind rules are those of extracted rows (`correctionTargets`): `set_text` needs a text, `set_curve` and `merge_routes` a curve, `move_layer` a row (not a screen item). A copy has the kind of its source.
- **Inside one save** the web names an added item `NEW-<ref>` (the `ref` it gave that request); the API rewrites it to `FIX-<id>` before saving, and `ref` is not stored. An unknown, later or duplicated `ref` answers 422 `HANDLE_NOT_FOUND`. A save over 200 edits is sent by the web in chunks of 200; a `NEW-<ref>` of an earlier chunk is rewritten by the web to the `FIX-<id>` that chunk returned.
- **Screen-only kinds** (`add_note`, `add_shape`, `add_table`, and copies of them) have the kind `screen`: they can be moved, rotated, copied, mirrored, scaled, erased, styled, ordered and grouped. The worker checks those corrections and ignores them, as it ignores the item; an erase drops the item.
- **Withdraw takes its dependants with it.** Withdrawing a correction also withdraws the corrections in force that depend on it (edits of its added item, copies of it, edits of those copies), in one transaction, newest first, each with its own `drawing_correction.withdrawn` event (dependants carry `because: <id>`); all stay in history. Refusing would leave the owner stuck, and in AutoCAD erasing an object takes its later edits with it.
- **Worker.** A correction naming a `FIX-` handle that has no row any more (its layer was deleted by `delete_layer`, it was erased) is skipped, not an error. Handles of extracted rows that are gone still fail the revision loudly, as before.
- **Owner defaults, pending his answers («until he says otherwise»):** (1) withdraw cascades to dependants, all stay in history; (2) «حفظ» keeps the edit mode open, like QSAVE; (3) circles and arcs drawn on the page are true circles / arcs: `add_curve` may carry `arc {x, y, r, start, end}` (degrees counter-clockwise, `start` / `end` within -360..720); the worker validates it and ignores it for rows, `points` stay the path.

**Consequences:** no migration; no change to stored rows (`ref` is never stored, `arc` lives in the correction JSON). Corrections saved before this ADR keep their meaning. Withdrawing one early correction can withdraw several (the web lists again to show it).

## ADR-062: Real vertices, arcs and ellipses in the drawing view; AutoCAD grips complete; round-3 command line and autosave — Accepted (owner items 33, 37, «نفذ كل حاجة للآخر», 2026-11-26); builds on ADR-060, ADR-061
**Context:** the drawing view carried only flattened paths, so a polyline with arcs showed a grip on every flattened point and arcs / ellipses could not be stretched (item 33, audit 3). The gap audit (item 37, phase 2B / 2C / 3E) also listed grip modes, multi-hot grips, grip menus, ARRAYPOLAR / ARRAYPATH / CHAMFER and the lack of any recovery of unsaved edits.
**Decision:**
- **View contract (additive).** A view entity may carry `vertices [{x, y, bulge}]` + `closed` (2D LWPOLYLINE / POLYLINE, at most 2,000 vertices, |bulge| ≤ 1000), `arc {x, y, r, start, end}` (CIRCLE / ARC, degrees counter-clockwise) and `ellipse {x, y, majorX, majorY, ratio, start, end}` (WCS). The worker writes them only for 2D entities (default or flipped extrusion); spline-fit / 3D polylines and tilted entities keep their paths only. Views rendered before have none and keep today's grips.
- **Corrections.** `set_curve` and `add_curve` may carry `vertices [[x, y, bulge]]` and `set_curve` also `arc`; only the screen reads them, `points` stay the flattened path the build reads (no change for the worker's rows).
- **Grips (web).** Grips sit on the real vertices and on the middle of each segment (on the arc for an arc segment); a vertex stretch keeps the bulges, an arc segment's middle bends the arc through the new point; arc ends / middle stretch the arc through its three grips (sent as `set_curve.arc`). Enter / Space cycles STRETCH → MOVE → ROTATE → SCALE → MIRROR (typed ST / MO / RO / SC / MI too) with Base point / Copy / Undo / Reference / eXit; MOVE / ROTATE / SCALE / MIRROR act on all picked objects; Copy makes each result on a copy (`copy_item` + edit of its `NEW-` handle) and keeps the mode. Shift+click makes several grips hot; a click on one of them stretches them together. Hovering a polyline grip shows the multifunctional menu (Stretch Vertex / Add Vertex / Remove Vertex; Stretch / Add Vertex / Convert to Arc or Line).
- **Commands.** ARRAYPOLAR and ARRAYPATH are made as AutoCAD's «Associative = No» (separate copies; Rows / Levels / Base point / Axis say they stay in AutoCAD); CHAMFER with Distance / Angle / Trim / Multiple and shift-select corner.
- **Autosave (SAVETIME + Drawing Recovery).** The unsaved edits are kept in the browser (localStorage, per drawing file, each with its `ref`); entering edit mode with nothing pending brings them back as one Undo step. «حفظ» or discarding clears them.

**Consequences:** no migration, no API change beyond the shared schemas; old views and corrections keep their meaning. Ellipse axes and spline ends are still not stretched on the web (AutoCAD keeps them as their own objects; the corrections have no ellipse / spline kind). Autosave lives in one browser only.

## ADR-063: Phase 5 — per-line QC review, takeoff, client and contractor certificates (contracts first) — Accepted (owner «نفذ», 2026-11-28)
**Context:** Phase 5 (QC, takeoff, certificates) was planned on 2026-11-26 and its open questions were answered by the owner one at a time on 2026-11-28 (the cross-connection and materials design too, recorded with the type-rules discussion). Today an update has one status (`execution_updates.status`), nobody can review it (QC has `asbuilt:review` only), and there is no takeoff, no certificate, no governorate and no VAT % on the contract. The Android app is on hold and is not touched.

**Decision (owner, 2026-11-28):**
- **Who reviews:** any one of QC, the PM or the admin (`execution:review`), one level; a PM / admin may approve work he recorded himself.
- **Per line, not per update:** each line is approved, rejected with a reason (back to the supervisor, its quantity no longer counts), or **returned** for a quantity correction. QC never types the accepted quantity: the line stays pending until the supervisor records the right quantity, then it is reviewed again. Bulk approval over many lines. A decision may be **changed, with a reason, until the line is in a client certificate**; every decision and correction is kept (append-only). Approving above the work-order quantity is a **warning the reviewer confirms**, never a block (build plan).
- **Supervisor on the web:** the supervisor already reads «الشغل المسجّل» for his sites (ADR-059). He corrects a returned line there, and completes the material details of his updates there (drum start / end and address optional; bundle no. among the cabinet's bundles; tube colour; patch cords), with the agreed checks on save. Photos and GPS stay phone-only.
- **Takeoff:** accepted quantities only. Per item: contract, work order, executed, accepted, previous (invoiced), current, cumulative, remaining, % done. Accepted quantity beyond the work-order quantity is shown apart as «تجاوز أمر التكليف» and is never invoiced until the work-order quantity is raised. The printed invoice shows the current quantity only (like the client's invoice 55); the screen shows the full view.
- **Client certificate:** made and issued by the PM or the admin. Scope = sites of the work order + Secondary cabinets as a whole (civil, installations or both) + Main routes by choice. It takes **all accepted quantity not yet invoiced** in that scope, up to the work-order quantity; **no period**, an issue date only. Lifecycle: **draft → issue** (next number per contract, gap-free; frozen version 1; documents made) → **edits after issue are new frozen versions under the same number, with a reason** → **client approval** (client quantity per item) → final. **Never cancelled.** What the client cut stays «مخصوم من العميل» and comes back only when the PM adds it to a later certificate.
- **Money:** exact decimals, **no rounding in any calculation** («زي الإكسيل بالظبط»); only the display rounds (lines 2 decimals, totals 3, half away from zero). Totals in the client's order: works per section → علاوة (only when the contract has one; its design stays parked) → **VAT % stored on the contract** → grand total; the amount in words is before VAT. No discount % for incomplete items (a recorded item means its conditions are met) and no payment terms (90/10, guarantee, delay penalty): the certificate carries the works value only.
- **Files:** civil and installations sheets (layouts confirmed 2026-11-17). The works invoice fills the **client's own empty Excel template, uploaded per contract**: the system finds its places from the labels already in it (no markers; a missing label is reported to the admin), writes code / description / unit / qty / price / line total from the system and keeps the client's total formulas. Word documents come from per-type letterhead templates, with an optional download → edit → upload, then a frozen PDF. Plus the materials sheet.
- **Contractor certificate:** independent, made any time; the PM / admin picks the contractor and the cabinets / Main routes. It takes his accepted work not yet in a contractor certificate × **his price in force on the work day** (one row per price). **Own numbering per contractor per contract**, gap-free; **no deductions**; fixed system layout, Excel + PDF, seen from his account. It shows the work order, site, cabinets and **the supervisors, also to the contractor** (changes P3-3 of ADR-053 for the certificate only).
- **Work order:** a **governorate** field next to the central, typed once by the PM / admin.
- **Removed / later:** no variation orders (work with no BOQ item is handled administratively; the system records BOQ items only). The dashboard and the daily PM report come after the certificates.

**Contracts (this change, `packages/shared`):**
- `common/exact-decimal.ts`: `addExact`, `subtractExact`, `multiplyExact`, `percentOfExact`, `compareExact`, `minExact` / `maxExact` / `clampAtZero`, `roundForDisplay`, `percentage`; golden numbers from invoice 55.
- `execution/line-review.schemas.ts`: `LINE_REVIEW_STATUSES` (pending / approved / rejected / returned), decisions, `ReviewLinesRequestSchema` with `expectedDecisionCount` / `expectedCorrectionCount` and `confirmAboveWorkOrder`, `CorrectReturnedLineRequestSchema`, line state with decision and correction history, `updateStatusOf`, conflict reasons.
- `finance/takeoff.schemas.ts`: `takeoffFigures`, query and rows.
- `finance/certificate.schemas.ts`: scope; draft, issue, revise and client-approval requests; `certificateTotals`; frozen lines, totals, history; conflict reasons.
- `finance/contractor-certificate.schemas.ts`.
- Permissions `execution:review` (qc, pm, admin) and `certificates:read` / `certificates:write` (admin, pm).
- `governorate` on the work-order header and summary; `vatPercent` on the contract header and summary.
- Domain events for line decisions / corrections and both certificate lifecycles.

**Build parts (one PR each, after this one):**
2. QC review: API, web inbox, supervisor correction on the web.
3. Takeoff.
4. Client certificate, with the governorate and the contract VAT %.
5. Certificate files: sheets, client Excel template, Word → PDF.
6. Contractor certificate.
7. Materials: the link, the per-contract materials sheet, material details on the web, the cross-connection export.

**Assumptions (to confirm):**
- The update-level status the phone still reads is derived from its lines: any pending / returned → pending; all rejected → rejected; else approved.
- Material lines are reviewed like work lines.
- A draft whose quantities another open draft of the work order already holds is refused (`OVERLAPS_DRAFT`).
- VAT % is needed to issue (`VAT_PERCENT_MISSING`).
- An issued contractor certificate may be edited as a new version, and has no final step yet.

**Part 4 decisions (owner, 2026-11-29):**
- **Secondary element → cabinet:** a box belongs to the cabinet written on it; any other Secondary element (route, joint, room…) belongs to the cabinet whose zone holds it (route: the zone with the largest part of its length). The worker writes it as `design_features.attrs.zoneCabinet`. Accepted, not-invoiced work on an element outside every zone is an **error before issue** (`OUTSIDE_ZONE_WORK`), «علشان ما يتنسيش».
- **التخطيط:** never picked on its own. A certificate that takes work of a drawing takes **automatically** all accepted, not-yet-invoiced planning of that drawing, up to the work-order quantity; none → a **warning** the PM confirms at issue (`PLANNING_MISSING`, `confirmNoPlanning`). The As-Built export stays at the latest approved update.
- **General scope:** any element of the General (route, room, joint…), one by one, civil / installations / both (`mainElements`, was `mainRoutes`).

**Part 5 decisions (owner, 2026-11-29):**
- Part 5 is split: **5-A** works invoice on the client's empty Excel template; **5-B** civil and installations sheets; **5-C** Word → PDF documents (own ADR for the converter); the materials sheet moves to part 7.
- **Planning in the invoice:** when the certificate has planning lines the system adds their section by itself under civil and installations («ثالثاً: أعمال التخطيط», with its subtotal in the works total); none → the invoice as usual. The template needs no label for it.
- **علاوة and VAT:** the علاوة differs by place (some places have one, others not), so «نسبة العلاوة %» is on the **work order** (next to central / governorate, PM / admin; empty = no allowance line). VAT is fixed (14 today) and stays the contract field. Totals: works → علاوة → VAT on both → grand total. The invoice writes the work order's allowance % and the contract VAT % into the client's formulas (no allowance → that row is 0), so the Excel total equals the frozen total.
- Contract `finance/invoice-template.schemas.ts`: labels, upload / read of the template per contract, the invoice file per issued certificate version (each version keeps the template it was issued with).

**Part 6 decisions (plan accepted by the owner, «نفذ», 2026-11-30):**
- **Planning** recorded on the contractor is never picked. It comes automatically with its drawing: a drawing is covered when one of his lines in it is taken, or when a picked cabinet (Secondary) / Main element is drawn in it, so a contractor who only did the planning is paid too. Own section «ثالثاً: أعمال التخطيط».
- **Outside every zone:** his accepted work on such elements of the picked sites stops the issue (`OUTSIDE_ZONE_WORK`).
- **Lock:** a line in an issued contractor certificate locks its review decision (`LINE_IN_CERTIFICATE`), like the client certificate.
- **No final step:** an issued contractor certificate may be revised at any time, with a reason, as a new version under the same number.
- **Price:** one shared SQL for the price in force on the work day, used by the contractor portal and the certificate. A revision is priced from the price table as it stands then; frozen versions never change.
- **Files:** fixed Excel layout (sheets «مستخلص المقاول» and «تفصيل حسب الكابينة») and its PDF, converted once per version by LibreOffice (`libreoffice-calc-nogui` added to the API image, ADR-064 converter) and stored.
- **Detail place** follows the drawing: work on a cabinet symbol of the General is taken by the cabinet pick and printed under «رئيسي», as in the takeoff sheets.

**Consequences:**
- No migration and no API behaviour change in this part (next migration 0032).
- The new output fields `WorkOrderSummary.governorate` and `ContractSummary.vatPercent` default to null until the API sends them; the web test fixtures gained them.
- Word → PDF needs a converter on the server (LibreOffice headless, its own ADR when part 5 starts).
- Client Excel templates must open clean after filling.
- Gap-free numbering needs a lock per contract (per contractor for contractor certificates).
- A security review comes before the phase closes, in particular for the supervisor's web writes (his own lines, his sites only).

## ADR-064: Phase 5 part 5-C — certificate Word documents and a frozen PDF made by LibreOffice on the server — Accepted (owner «نفذ», 2026-11-29); builds on ADR-063
**Context:** an issued client certificate goes to the client with three documents (owner samples of certificate 71):
- «شهادة الضمان» and «الخطاب لرئيس القطاع», on the company letterhead;
- «شهادة التسليم الابتدائي», on the client letterhead.

Today they are typed by hand in Word.

**Decision:**
- **Templates:** each type has a Word (.docx) template per contract, uploaded by the admin, append-only, latest is current. The fixed text is already in it.
- **Finding the places:** the system finds where to write from the words already in the text, never from markers (owner 2026-11-29 «ايوه»).
  - Labels: «مستخلص … رقم», «أمر تكليف رقم», «سنترال», «محافظة», «مواقع», «إجمالي قيمة».
  - The value replaces the brackets' content or the dots right after the label.
  - A required label with no place is reported to the admin by name at upload, and that document cannot be made until the template is fixed.
- **Values** (from the frozen certificate version):
  - certificate number;
  - work-order number, central and governorate;
  - the certificate's site names;
  - total before VAT including the علاوة, in digits like the sample: «91,798.577».

  Date blanks stay empty.
- **Flow per issued version and type:**
  - download the system's Word;
  - optionally upload an edited Word;
  - freeze a PDF from the latest Word.

  Edited uploads and PDFs are append-only rows with sha256, and each one is a domain event.
- **Converter:** LibreOffice headless (`soffice --headless --convert-to pdf`) in the API image, with Arabic-capable fonts (Noto Naskh / Noto Sans Arabic, Liberation, DejaVu, Amiri).
  - The API runs one conversion at a time, in a fresh temporary profile directory, with a timeout.
  - No converter → 503 `CONVERTER_UNAVAILABLE`.
  - Chosen over a separate worker because the conversion is short and the user waits for the file.

**Contracts:** `packages/shared/src/finance/certificate-documents.schemas.ts` and events `contract.document_template_uploaded`, `certificate.document_edited` and `certificate.document_pdf_frozen`.

**Consequences:**
- The API image grows by about 300–400 MB.
- LibreOffice's Arabic layout may differ slightly from Word, so the first real template must be checked by eye.
- The warranty sample has its site and central without a label word before them («ام شيحان – العوجة»). They are filled only if the template writes «مواقع (…)» / «سنترال …» there; otherwise they stay as typed.
- Migration 0036.

## ADR-065: Phase 5 part 7 — materials (المهمات) and the cross-connection export — Accepted (owner «نفذ», 2026-11-30); builds on ADR-048, ADR-056 and ADR-063
**Context:** the certificate needs «كشف المهمات المستخدمة بالمستخلص» and each cabinet needs a cross-connection file. Both need the materials with their specs. The phone's material step records a work-order line with no kind or specs, so it cannot feed them; it is left as it is.

**Decision (owner, 2026-11-27 … 2026-11-30):**
- Four parts: **7-A** materials lists, **7-B** the supervisor's materials on the web, **7-C** the materials sheet, **7-D** the cross-connection export.
- Materials are tracked only as installed with the works: no store issue, no balance, no prices.
- **7-A:**
  - One system rule reads a material's kind and specs from its name (Arabic / English) and links the kind to a works main group (ADR-048).
  - A name with «PLC» is the box splitter; any other splitter is the cabinet's (LGX). The patch cord goes with the cabinet's splitter group; the box riser with BOX; a single microduct with بنادل.
  - The material is the physical capacity, the works line is what is spliced: neither is derived from the other.
  - Base list: the 43 names and units of the owner's `material.xlsx`, plus the admin's additions. A contract may upload its own sheet (الصنف / الوحدة), which replaces the base list for that contract.
  - A name that cannot be read in full (a missing spec too) is a warning, never a guess. The admin sets it once, for every contract. Warnings never block the contract's approval.
  - All of it is append-only and evented; a change never alters a recorded material.
- **7-B (installed materials):**
  - The supervisor records them on the web, on an update he recorded himself, his sites only. Offered: the contract's list limited to the works main groups of the update's not-rejected lines; a splitter or patch cord also needs its place (cabinet / box).
  - A line keeps the name, unit, kind, specs and group it was recorded with. Append-only versions and decisions; QC / PM / admin decides per line. An approved or rejected line cannot be edited.
  - Blown cable (ABF, all capacities together) = the update's blowing lines, exactly; otherwise the save is refused, and so is approving the cable when a blowing line changed later. A save that touches no blown cable is not blocked by a cable already approved (it cannot be edited; the warning stays until QC returns it). The traditional cable (كابل فيبر) is not blown, so it has no works comparison; its drum check stays.
  - Drum start / end (cable, bundle) optional; when entered |end − start| = the line's length exactly.
  - Bundle number among the cabinet's bundles: required on a bundle whose element belongs to a cabinet, and on a box with its tube colour. Address (box, cabinet) optional.
  - Patch cords, cumulative per cabinet, rejected out: minimum = LGX count + boxes with a BOX work line. A save that adds or changes patch cords below it is refused; anything else is accepted and the cabinet shows how many are missing.
- **7-B … 7-D:** rules accepted with the plan (2026-11-30): materials reviewed per line like work lines; cable length = blowing length exactly, drum |end − start| = length exactly when entered; patch cords a cumulative minimum per cabinet; the sheet takes accepted materials of the certificate's scope that are not in an earlier one; cross-connection ports are sequential, GPS of the last accepted installation update, codes and the central side empty. Details are added with each part.
- **7-C (the certificate's materials sheet):**
  - It takes the approved material lines of the updates the scope picks (civil / installation part by the update's work type) that are in no other issued certificate; whole lines, frozen with the version at issue and revision. A draft shows them live.
  - Rows: one per name and unit, summed; الصنف / الوحدة / الكمية / ملاحظات (empty), no prices, no codes; header and two signatures as the owner's sample.
  - A taken line is locked. Materials never block a certificate: lines not accepted yet are only counted as a warning.

**Contracts (7-A):** `packages/shared/src/materials/` and events `material.choice_set`, `material.base_changed`, `contract.materials_uploaded`, `contract.materials_removed`. Migration 0038.

**Contracts (7-B):** `materials/installed-materials.ts` and events `update_materials.saved`, `update_material.decided`. Migration 0039.

**Contracts (7-C):** `finance/certificate-materials.ts`; the issue / revision events also hold the materials. Migration 0040.

## ADR-066: one recording — a works line and its materials, on the phone and on the web — Accepted (owner «نفذ», 2026-11-30); changes ADR-065 7-B / 7-C
**Context:** 7-B recorded materials on the web after the works were recorded on the phone, with a review of their own. The owner corrected it: web and mobile are one system (same functions and rules, two screens), and a material is accepted or rejected with its works.

**Decision:**
- **One operation:** a works line carries its materials in `execution_update.record`; they are stored with the update in one transaction (client_op_id as before). The phone and the web send the same operation; the bundle carries the contract's materials list.
- **No review of its own:** the status of a material is its line's (accepted, rejected, returned). The separate material save and review endpoints, their filter and counts are removed; their decisions stay as history.
- **Changes:** only while the line is returned, in the correction, with the line's quantity.
- **Checks per line:** the ABF total = the quantity of its blowing line exactly; drum; bundle number and tube colour; patch cords cumulative per cabinet as before. A line with no material is accepted; the reviewer sees a warning when materials are offered under it.
- **Certificate:** the sheet takes the materials of the work lines the version took, whole, with the first certificate that takes the line. «Not accepted» no longer exists.
- **Web recording (next part):** the same steps as the phone, photos (at least one) and GPS included, for who holds `execution:write`, a supervisor in his sites only.

**Contracts:** `materials/installed-materials.ts`, `UpdateLineInput.materials`, `OfflineBundle.materials`, the correction's `materials`. Migration 0041.

**Consequences:** the phone screen follows when Android is reopened; the server needs no change for it.

## ADR-067: the web recording screen — Accepted (owner «نفذ», 2026-11-30)
**Context:** ADR-066 made recording one operation for the phone and the web; the web needs its screen.

**Decision:**
- The web uses the phone's contract unchanged (`sync/bootstrap`, `sync/push`, `sync/photos`), with the phone's rules: the same steps, `execution:write`, a supervisor in his sites, at least one photo, GPS warnings accepted before saving. Lines carry their materials; the old `material` lines are never sent from the web.
- The BFF exposes exactly those routes; a raw body is accepted only on the photo chunk, same origin.
- **Outbox in the browser:** the operation and its photos are stored (IndexedDB, per user and project) before the push and removed when it is applied and every photo stored. A retry keeps its `clientOpId`; a refused save is corrected under new ids. A browser without storage or over plain http cannot record.
- **Photos:** resized and watermarked as on the phone. A picked file keeps its own time; the GPS fix is put on a photo only when the file is at most 5 minutes old.
- Another element or drawing starts a new recording (after a confirmation): the photos carry the old element in their watermark, and the GPS fix is asked again.
- GPS distance on the screen is measured to the approved As-Built geometry when there is one; the server's own flag is unchanged.

**Consequences:** no migration, no API change.

## ADR-068: the cross-connection sheet (part 7-D) — Accepted (owner «نفذ», 2026-12-01)
**Context:** the handover needs, per cabinet, the path of every box. The owner chose one template of our own (2026-11-28), filled outside for any client.

**Decision:**
- One Excel file per cabinet, read live at any time: the agreed template, one row per box, plus a sheet of what is missing and why (with the reviewer's comment on a returned or rejected line).
- Only accepted lines give values. Boxes and numbers: the latest published Secondary. GPS: the last accepted installation line.
- Ports are sequential by box number: LGX outputs as recorded, 12-port cassettes, the cores of the box's cable. Boxes of different cores, or LGX of different outputs: those ports stay empty.
- ODF1 = the cabinet ODF with the feeder cable's cores, the other is ODF2. Feeder cable and bundle: recorded on the one General route that ends at the cabinet. Anything unclear stays empty.
- A box's bundle = the cabinet's bundle recorded with the same number: lengths added; drum start / end only from a single record.
- Codes, the central side and GPON are exported empty.
- Read and download: `execution:read` (admin, pm, qc, and the supervisor for his sites only; owner 2026-12-01). No prices.

**Contracts:** `materials/cross-connection.ts`.

**Consequences:** no migration, no phone change; materials are recorded on the web only for now.

## ADR-069: security fixes of Phase 5 — Accepted (owner «نفذ الكل», 2026-12-01)
**Context:** the security review of Phase 5 (PR #81 to #95) found 5 High, 11 Medium and 8 Low issues. Next.js is not upgraded (owner).

**Decision:**
- **Files:** every xlsx / docx is checked before it is read (entries, real inflated size, references and ranges, active content); Excel imports take 10 MB. A broken or aborted upload is a 400 and leaves nothing behind. The Word scanner and the template formulas run in bounded time.
- **Word to PDF:** no external links, embedded objects or other formats; the converter runs without the API's secrets, with a hardened profile, killed with its whole process group, behind a short queue.
- **Limits:** uploads, exports and conversions have a per-user rate (`FILE_RATE_LIMIT`).
- **Review:** a rejected line that counts again is checked again: the contractor's quantity, and one drawing per cabinet.
- **Certificates:** ids are read in one case; added-back cuts stay inside the work-order quantity; a work-order line never goes below what is invoiced (assumption told to the owner). The header and the document templates are frozen with each client version. The database seals client versions as it does the contractor's.
- **Work date:** the future is refused also when the day comes from the device time (ADR-057).
- **Sessions:** signing out clears the browser's data; a queued recording is only sent as the user who recorded it (`x-expected-user`); a stopped or demoted platform admin loses the projects at once.
- **Other:** sheets print corrected dimensions; a contractor PDF has its event; photos over 4096 px on a side are refused (EXIF is not: the sha256 of the sent file is kept, and both apps send none); frozen files are checked against their sha256; a supervisor without sites gets no materials.

**Open for the owner:** QC reads the work order's prices (ADR-011 assumption). Unsent recordings stay unencrypted in the browser (a warning at sign-out).

**Migration:** 0042.

## ADR-070: the phone records materials under their works line (mobile M1) — Accepted (owner «شيلها وابدأ في M1», 2026-12-01); completes ADR-066 on the phone
**Context:** ADR-066 made a works line carry its materials and the web screen (ADR-067) follows it. The phone still had a separate «المهمات» step that sent BOQ `material` lines, so its materials reached neither the certificate's materials sheet nor the cross-connection sheet. The server needed no change: the bundle already carries the contract's list (`OfflineBundle.materials`) and `hasCabinet`.

**Decision:**
- The separate materials step is removed (owner 2026-12-01). The update tool has 5 steps: activity › works lines with their materials › label & location › photos › review. The phone never sends `material` lines; old ones still waiting in a phone's outbox stay valid for the server.
- Under a works line that has a quantity, the supervisor adds materials from the contract's list of the line's main group and the element's type (`offeredForLine`); nothing on «التخطيط». Each material takes only the fields its kind allows; the required ones are marked from the start.
- The draft rules (typed texts, checks, the request, refusal messages) moved from the web to `packages/shared/src/materials/material-drafts.ts`, so the phone, the web and the server check the same way; the web keeps a thin adapter. `normalizeDecimalInput` moved to `@ftth/shared` too.
- The work step is blocked while a material is incomplete or the shared line check fails (drum, blown cable against the blowing quantity, a detail): `MATERIALS`. An update records at least one works line (`NO_LINES` moved to the work step).
- The materials of a line are kept apart from the line itself, so stepping a quantity down to zero and back (or retyping dimensions) does not lose them; only the materials of lines still in the update are checked and sent.
- A refusal of the materials by the server shows its own message in «في الانتظار» (ar / en / fr). The phone keeps the refusal code only, not its numbers, so the message is general; the supervisor records the update again.

**Contracts:** `materials/material-drafts.ts`, `common/decimal.ts` (`normalizeDecimalInput`). No migration, no API change.

**Consequences:** correcting a returned line from the phone is still not possible (mobile M2, owner to choose); the phone was not run on a device.

## ADR-071: the phone corrects a returned line offline (mobile M2, option B) — Accepted (owner «ابدأ في M2 بالاختيار (ب)», 2026-12-01); builds on ADR-063 part 2, ADR-024 and ADR-066
**Context:** a reviewer may return a line for a quantity correction (ADR-063). Only the web could answer it, and the phone never learnt that a line was returned: the pull carried the update's status only, and the update's `sync_seq` moved only when that status changed (one line returned among pending ones changed nothing). A correction from the phone must carry a `client_op_id` (CLAUDE.md rule 4); the web endpoint has none.

**Decision:**
- **Pull:** every line of a pulled update carries `review` — its number, status, quantity in force, decision and correction counts, the reason of a reject / return, and its materials in force (ids kept). Optional, so older servers and a phone's older copies still read.
- **Every decision and correction bumps the update's `sync_seq`** (the API updates the row even when the update's own status stays the same; its review columns still change only with the status). Migration 0043 bumps once the updates that already hold a returned line.
- **Push:** a new op `execution_line.correct` (`updateId`, `lineNo` and the web's correction request: quantity, dimensions, note, materials as they should be, `expectedDecisionCount`). The server runs the web's own function (`correctReturnedLine`) in the op's transaction, so the op record and the correction commit together; a resend is a duplicate. Refusals: `LINE_NOT_FOUND` (unknown or outside his sites), `NOT_OWN_LINE`, `LINE_NOT_RETURNED`, `DECISION_CHANGED`, `QUANTITY_NOT_VOLUME`, `MATERIAL_NOT_FOUND`, plus the existing dimension, contractor-cap and materials codes, with their numbers as text details. A busy project fails the push (the phone retries) instead of refusing the op. Migration 0043 allows the op kind in `sync_operations`.
- **Phone:** «في الانتظار» shows each line of an update with its state and reason; on his own returned line the supervisor presses «صحّح البند»: the right quantity (or L × W × D), a note, the materials (same editor and checks as recording, ADR-069). The correction is saved in the outbox and sent with the next sync; a correction of the same return is not offered twice. No local database migration (pulled updates are stored as JSON).

**Contracts:** `execution.schemas.ts` (`UpdateLineReviewSchema`, `SyncLineMaterialSchema`), `sync.schemas.ts` (`CorrectLineOpSchema`, op kind, refusal codes). Migration 0043.

**Consequences:** a returned line is listed on the phone only under an update saved on that phone (the list is the phone's outbox); an update recorded on the web or another phone is corrected on the web. The web endpoint is unchanged.

## ADR-072: the supervisor app also runs as a web app (PWA) for iPhone, the Android app stays — Accepted (owner «نفذ ولكن مع الاحتفاظ برضه بلينك تطبيق الاندرويد والمستخدم يبقى ليه الحرية فى الاختيار», 2026-12-02)
**Context:** some supervisors use iPhones. A native iOS build needs an Apple Developer account (99 $ a year) and TestFlight. The web «سجّل شغل» screen (ADR-067) records work but has no As-Built tools, and the owner said an iPhone supervisor **must edit routes**. The phone app (`apps/mobile`) is Expo + react-native-web, its database already runs on LokiJS in the tests, and its drawing and As-Built tools are `react-native-svg` over `@ftth/geo`.

**Decision:**
- **The same app, built for the web.** `expo export --platform web` of `apps/mobile` is the PWA. No second code base: every screen, rule, sync op and As-Built tool is the phone's own. Only the pieces a browser lacks get a web twin next to them (`*.web.ts`, picked by Metro for web only; Android is unchanged):
  - database: WatermelonDB on LokiJS with incremental IndexedDB, same schema and migrations;
  - files and photos: IndexedDB (`files.web.ts`), still sealed with the device key (ADR-025);
  - secure storage (tokens, language, device id, data key): IndexedDB. **Weaker than the OS keystore**: the key sits in the same browser profile as the data it seals, so on the web the seal protects against a copied export, not against someone who holds the unlocked phone;
  - photo: the browser's camera through a file input with `capture`, resized and watermarked on a canvas (`usePhotoCapture.web.tsx`), the same lines, size and JPEG quality; hash over the exact bytes sent;
  - API URL: `EXPO_PUBLIC_API_URL` when set at build, else `https://api.<host>` of the page (staging → `api.staging.ftthtracker.projectflow.site`, production → `api.ftthtracker.projectflow.site`), so one image serves both.
- **Where it lives:** `https://<web domain>/field/` (Expo `experiments.baseUrl`). The web image builds it into `apps/web/public/field`; Next.js serves its files and sends every other `/field/…` path to its `index.html`. Same origin as the web, so the API's CORS already allows it; no DNS, no Caddy change.
- **PWA:** a manifest (standalone, portrait, RTL, Arabic name), icons, iOS meta tags (`apple-mobile-web-app-capable`, touch icon), and a service worker that keeps the app shell and its hashed files so the app opens with no network. The drawing and the work are in IndexedDB (as on the phone).
- **The choice stays with the user:** the login page offers both: «تطبيق أندرويد» (the APK, ADR as before) and «نسخة الويب (آيفون أو أي جهاز)» with the steps to add it to the home screen. Neither is pushed on anyone.

**Limits (iOS, not ours):** sync runs only while the app is open (no background sync in Safari); the supervisor opens it when the network is back, and the pending count is shown. Data is kept only when the app is **added to the home screen** (Safari may clear a site's storage after days without a visit). GPS and camera work while the app is open. Performance on a large drawing is to be measured.

**Found while trying it in a browser, fixed for the phone too (same code):**
- The drawing re-fitted ("عرض الكل") whenever its area changed size — the element card showing under it is enough — so the element slipped from under the crosshair and the pan was lost. Now it fits once per drawing; a size change keeps the point under the crosshair and the scale.
- Moves arriving faster than renders lost part of a drag (drawing and As-Built). Each step now builds on the last one emitted.
- The drawing's top buttons were one row: on a phone-width screen «عرض الكل» was cut and «وضع As-Built» fell off the screen. The row wraps.
- **A supervisor who opened the app with no network was sent to the sign-in screen** (only a contractor's saved answer opened offline, ADR-053). The profile of the last online start is now kept sealed with the device key for 7 days (TUNABLE, like the contractor's) and opens the app offline only for the user of the stored session; it is wiped on sign-out and when the server ends the session. This is also Phase 3's "restart in airplane mode" step.
- A screen opened straight from its address (a reload on the web) went nowhere on save or back: it now returns to the project's drawing.
- On the web the language direction applies at once; no "restart the app" message.

**Consequences:** the Android app and its EAS builds are unchanged except for the fixes above (they ship as an EAS Update, JS only). The web image build installs and exports the mobile app (slower build). A native iOS build (TestFlight) stays possible later on the same code. The As-Built panel is at most 35 % of the screen height on short screens.

## ADR-073: the phone app (Android and the iPhone web app) also serves the platform admin — Accepted (owner «عايز دلوقتي تخلي تطبيق الاندرويد وتطبيق الاي او اس نقدر نستخدمه كادمن، مش مشرف بس… ابدأ طبق على طول», 2026-12-03); builds on ADR-054 and ADR-072
**Context:** the phone app was built for the supervisor: its home lists the user's memberships (`/auth/me`). A platform admin holds no membership (he is admin by `users.is_admin`, not by an assignment), so he signed in to an empty home, although the API already gives him the whole project on every route (`ResolveProjectAccessUseCase`, `scopeForPermission`). The same app is the Android APK and the iPhone web app (ADR-072), so one change serves both.

**Decision (in steps, one PR each):**
- **Step 1 (this ADR's first PR): the admin opens every project.** `GET /auth/me` adds `adminProjects` (`{ projectId, projectName }[]`, by name) for an active platform admin only, empty for everyone else; ids and names only, the same as a membership shows. The phone's home lists the memberships, then every other project as «مدير النظام». Opening one is the same project screen as a supervisor's, with the whole project in reach (all sites and drawings in the offline bundle, the server's own rule): download the drawing, record work, take photos, GPS points, As-Built edits, correct a returned line. The list is kept in the sealed profile (ADR-072), so it opens offline too. A profile saved before the field existed still opens (the field is optional).
- **Step 2:** review recorded work on the phone: approve / reject / return lines with a reason (`execution:review`, the same API as the web's «الشغل المسجّل», ADR-063 part 2). Online only.
- **Step 3:** review As-Built edits on the phone (`asbuilt:review`, never one's own edit): a second tab on the same screen, the edit's facts and flags in words, approve or reject with a reason; the comparison drawing stays on the web. Online only.
- **Not on the phone:** contracts, BOQ, prices, certificates, users and assignments, drawing upload and publishing stay on the web (large screens and files, prices). **Changed by ADR-074:** the owner wants them on the phone too.

**Assumptions (owner may change):** an admin sees every project, not a chosen subset; a PM / QC keeps only his assigned projects (unchanged).

**Consequences:** shared `MeResponseSchema.adminProjects` (optional); `MembershipRepository.listAllProjects`; the phone change ships as an EAS Update (JS only) and with the web image for the iPhone app. A large project downloaded by an admin is the whole project's bundle (every site), so it is bigger than a supervisor's.

## ADR-074: the web's management sections as native phone screens — Accepted (owner chose «شاشات جديدة للتطبيق» over opening the web pages inside the app, 2026-12-03); changes ADR-073 «Not on the phone»
**Context:** ADR-073 left contracts, BOQ and prices; takeoff and certificates; users, assignments and contractors; drawing upload, placement and publishing; and the As-Built comparison drawing on the web. The owner wants them in the phone app (Android and the iPhone web app, ADR-072), as screens of the app itself, not the web pages in a browser view.

**Decision:**
- **The same API, new phone screens.** Every screen calls the routes the web already calls, with the same permissions (the server decides; the phone only hides what the user may not do). No new business rule on the phone: totals, caps and checks come from the server or from `@ftth/shared`, exactly like the web. Online only (management is not offline work); a clear «محتاج نت» message otherwise.
- **Where:** a «الإدارة» section opened from the home screen (platform admin: the platform parts; PM: his project's parts), and per-project sections from the project card. Arabic first, RTL, ar / en / fr.
- **Order, one PR each (or more):**
  1. As-Built comparison drawing (design / current / proposed, the web's drawing math) in the phone's review screen.
  2. Takeoff and certificates: the takeoff per work order; client and contractor certificates: list, draft, issue, revisions, client approval; files downloaded and shared from the phone.
  3. Users, assignments, supervisor sites and contractors (registrations, lines, accounts).
  4. Contracts, BOQ and prices: contract header, lines, approval, VAT %; Excel import as on the web.
  5. Drawings: upload (a file from the phone's storage), reading results and problems, placement (control points, KML/KMZ, map preview) and publishing.
- **Assumptions (owner may change):** files picked from the phone with the system file picker; large drawing files upload on Wi-Fi or mobile data alike (no limit set by the phone); screens are built for a phone first and also work on a tablet.

**Consequences:** the phone app grows a management part; it ships to Android as a new APK / EAS Update and to the iPhone app with the web image. Each part lists in PROGRESS.md what was tried and what was not. Part 2-B adds the native `expo-sharing` module (files to the share sheet), so its file buttons need a new APK; on an older APK they say so instead of failing, and the rest ships as an EAS Update.

## ADR-075: the project, its work order and the work order's sites on the phone — Accepted (owner «انا شايف نعمل كل المؤجلات لاني حابب اشتغل امر التكليف علي التطبيق او سفاري», 2026-12-08); completes ADR-074
**Context:** ADR-074 left two things on the web: creating a project under a contract (part 4), and making the project's work order, by hand or from Excel (part 5-D2). During his Safari trial of the iPhone app (2026-12-07/08), the owner found that the work-order step still needed the web. He wants to run the work order from the app or from Safari.

**Decision:** the ADR-074 rule applies unchanged:
- the same routes and permissions as the web;
- no new business rule on the phone;
- online only, with the «محتاج نت» message otherwise.

The phone gets these screens:
- **«المشاريع» in «الإدارة» (platform admin).**
  - It lists every project with its contract.
  - **«مشروع جديد»** has the web's fields: the name, the contract, EPSG and language. EPSG and language are suggested from the existing projects, like the web. The client and the currency come from the contract (ADR-027).
- **«أمر التكليف» on a project card.** It is shown to whoever may write work orders (`work_orders:write`: platform admin, project admin, PM).
  - A project has one work order (ADR-028).
  - When there is none and the contract is approved, the user picks one of two ways:
    - **by hand:** the header, then lines picked from the approved contract, a quantity each. Going above what is left of the contract is a warning, and the server decides.
    - **«استيراد من Excel»:** the header, then the same wizard as the BOQ import, with the «الجدول وتنسيق الأعمدة» screen. Only `code` and `quantity` must be mapped (ADR-044); everything else comes from the contract.
  - When a work order cannot be made, the screen gives the web's reason (no contract, contract not approved).
- **The work-order page.**
  - The header: number, title, issue date, central, governorate, allowance % and notes. It can be edited; a change made meanwhile by someone else gives the web's «reload» message.
  - The lines: code, description, unit, quantity, unit price and amount, plus the contract quantity and what is left. A quantity can be changed, lines can be added from the contract, and a line can be deleted after a confirmation.
  - The PDF attachments: upload, open or share, and delete.
- **«تعديل المواقع» (ADR-049).** The user picks either way («الطريقتين ويختار بينهم»):
  - typing the names one by one;
  - uploading an `.xlsx` with the names in its first column. The server reads it and nothing is saved; at most 500 names; repeats are refused like on the web.
  - The names join the list, and saving replaces the list.

Stays on the web:
- deleting a whole work order;
- renaming a project or changing its language after creation (the team stays in «فريق المشروع», ADR-074 part 3-A).

**Consequences:**
- No API, shared-schema or database change.
- The iPhone app gets it with the web image. Android gets it as an EAS Update: no native change, so no new APK.
- Next ADR: 076. Next migration: 0044.

## ADR-076: «موقع» / «مواقع» in the Word documents follows the number of sites — Accepted (owner «يغير اكلمه علي حسب العدد», 2026-12-08); changes ADR-064
**Context:** ADR-064 finds the sites place by the plural «مواقع» only. In his templates the owner also writes the singular («بموقع ……»), and a certificate may hold one site or several.

**Decision:**
- The `sites` label is either word:
  - the plural «مواقع», as before (it may sit inside «لمواقع», «بالمواقع» …);
  - the singular «موقع» as a word of its own, alone or with «ب» / «ل» joined before it: «موقع», «بموقع», «لموقع», «في موقع».
- Words that only contain the singular are not the label: «الموقع أدناه», «الموقعين», «موقعه».
- A place is still the label followed by brackets or dots (ADR-064). The site names are written there.
- The word itself becomes «موقع» for one site and «مواقع» for two or more. The letters joined before it stay («لمواقع» → «لموقع»). With no site the word stays as typed.
- When the word already fits, it is left byte-identical.

**Consequences:**
- Server only: `documentSiteWord` in `@ftth/shared`, the matching and the switch in `word-document.ts`. No API, schema or database change.
- The upload hint (ar / en / fr) names both words. The phone shows that hint too, so the new text reaches Android with the next EAS update.
- Documents already frozen as PDF are not changed; the switch applies to Word files made from now on.
- Next ADR: 077. Next migration: 0044.

## ADR-077: «عارض الرسومات» on the phone, reading only — Accepted (owner «ضيفه للمؤجل», then «ابدأ» after the advice to start without a new APK, 2026-12-10); builds on ADR-039 and ADR-074 part 5
**Context:** From his iPhone the owner asked «هفتح الرسم ازاي بعد مارفعت ؟». On the phone a drawing could only be seen after publishing, in the CAD screen. Before that, «افتح المراجعة» showed a text summary only. The drawing as drawn was on the web only (ADR-039).

**Decision:**
- **The button.** «افتح الرسمة» appears on every drawing whose current file the server has read («تمت المعالجة»). It opens «عارض الرسومات» as an inner page of «الرسومات».
- **No new API.** The phone uses the web's view of the file:
  - `GET …/cad-files/:id/view/status`;
  - `POST …/view`;
  - `GET …/view`.
- **A view not prepared yet.** Admin and PM press «جهّز العرض». QC is told to ask for it.
- **What is shown:**
  - the shapes in the drawing's colours on black, and the texts big enough to read;
  - layers on / off, with a search; layers that are off in the drawing start hidden.
- **How it moves:**
  - zoom with two fingers or + / −;
  - move with one finger;
  - «عرض الرسمة كاملة» shows the whole drawing.
- **The draft's errors.** When the draft was built from this very file, its errors show as rings: red for errors that block publishing, amber for warnings. «الخطأ التالي» and «الخطأ اللي قبله» zoom on each place and name the error.
- **Reading only.** Fixing stays on the web (as ADR-074 part 5-B).
- **Large drawings (technical, not a business rule):**
  - one frame draws at most 60 000 points and 400 texts;
  - past that, the screen says to zoom in for the rest.
- **How it draws:**
  - on the iPhone (Safari /field/), on the browser's canvas;
  - on Android, with react-native-svg, which is already in the APK.

**Consequences:**
- No API, shared-schema or database change.
- No native change: Android gets it with an EAS update, and no new APK is needed.
- Not on the phone:
  - the fixing tools;
  - «اعرض الموضع على الرسمة» from the error list;
  - the map behind the drawing;
  - the box types and trench labels of the web viewer.
- Next ADR: 078. Next migration: 0044.

## ADR-078: «خريطة الموقع» fills the screen with the drawing; «تحديث» becomes «سجّل شغل» — Accepted (owner's iPhone trial notes, postponed with «خليهم مؤجل», then «صلح كل المؤجلات مع الوضع في الاعتبار ان لو في حاجه مشابهه في اي حاجه تانيه حتي لو ما وصلتلهاش لسه في التيست تعدلها», 2026-12-21); changes the full-screen part of the 2026-12-20 phone drawing work
**Context:** The owner tried the supervisor's screens on his iPhone (Safari /field/). His notes on «خريطة الموقع»:
- The drawing had a small area, under a header, the sync bar and a row of tools.
- The «ملء الشاشة» button opened a native full-screen window. A page opened from it («سجّل شغل», «ابعت نقطتي», «التخطيط») opened under that window, so he had to leave full screen first (item 13).
- The button «تحديث» should be renamed.
- A tap sometimes landed beside the element (touch offset, note 4).
- With the drawing switched off, the element codes piled on each other (note 8).
He agreed a page mockup («تصور صفحة خريطة الموقع») and asked to keep it for later. Then he asked to build every postponed item.

**Decision:**
- **Layout (the agreed mockup):**
  - The drawing fills the whole screen.
  - Over it floats one top bar:
    - back;
    - «الموقع · الرسمة» (for example «رئيسي (جينيرال)» or «ثانوي 2»): a tap opens the site and drawing list;
    - «خريطة الموقع · اسم المشروع»;
    - a sync button whose colour and icon show the sync state.
  - A side rail on the reading side has: الطبقات، نهار / ليل، عرض الكل، بحث، As-Built.
  - The element card sits at the bottom:
    - the element, E/N, the design length and the updates on it;
    - «سجّل شغل», «التخطيط» and «ابعت نقطتي»;
    - a handle folds it to one row (the element and «سجّل شغل») to show more drawing.
- **No full-screen window.** The site and drawing list, the layers, the sync details and the search open as panels over the drawing, inside the page. A page opened from the screen always shows on top.
- **Sync panel:** the waiting updates and photos, the last sync, «زامن الآن», «حدّث البيانات», and a tap to the waiting list.
- **«تحديث» → «سجّل شغل»** on the phone, the same as the web's «سجّل شغل» page. Arabic, English and French.
- **Search:** by element code or type, the same as the web's «ابحث بالكود أو النوع». Arabic digits and spaces are ignored. A result is selected and brought to the middle of the free part of the screen.
- **Touches:** the position of a finger is its place on the page minus where the drawing sits in the window (measured, not taken from the parent). The position inside the touched shape is never used. As-Built is measured the same way.
- **Codes:** when the drawing is off, codes that would overlap are left out. The selected element always shows its code.
- **«صندوق» → «بوكس»** in the 4 Arabic labels that still said «صندوق» (the element type, two drawing-review labels and one drawing error), the same as the other 62.
- **Showing everything** («عرض الكل», and the first view) fits the elements into the part of the screen the bars leave free.

**Consequences:**
- No API, shared-schema or database change.
- No native change: Android gets it with an EAS update.
- Web: it already says «سجّل شغل» and has the code search. Its element map shows only the selected code, so codes cannot overlap. The web CAD screen's full screen is part of the page and hides nothing. Nothing changes on the web.
- Next ADR: 079. Next migration: 0044.

## ADR-079: a required photo can be taken or picked from the phone's photos — Accepted (owner «هي الصوره المطلوبه لازم تصوير فوري بالكاميرا مش رفع من الفايل المفروض الاختيارين !!», then «ضيفها للمؤجل» and «صلح كل المؤجلات», 2026-12-21); changes the camera-only part of ADR-024
**Context:** On the phone a required photo could only be taken with the camera, at that moment. The web recording page already offered «الكاميرا» and «ملف». The owner wants both choices on the phone too.

**Decision:**
- Every photo spot on the phone (the recording's photo step and «ابعت نقطتي») offers «صوّر بالكاميرا» and «من الصور».
- **Android:** the system photo picker, one image. It needs no new permission.
- **iPhone (Safari /field/):** the same file chooser without «camera», so Safari offers the photo library, the camera or a file.
- **A picked photo goes through the same path as a camera photo:**
  - it is resized;
  - the watermark is burnt in (element, time, GPS, author);
  - it is saved as JPEG 80 % and its sha256 taken;
  - it is sealed on the phone (ADR-025).
- **Time on the watermark.** It is the time the photo was added, the same as the web's «ملف». It is not the time the picture was taken.
- No mark tells QC whether a photo was taken live or picked. That was not asked; a later decision can add it.

**Consequences:**
- No API, schema or database change.
- No native change: Android gets it with an EAS update.
- The picker's temporary copy is deleted after sealing, the same as the camera original. The user's own photo is never touched.
- Next ADR: 080. Next migration: 0044.

## ADR-080: a decimal typed as «.35» means 0.35 — Accepted (owner «.35=0.35 دي مشكله عايزين نحلها عموما بس اجلها», then «صلح كل المؤجلات», 2026-12-21)
**Context:** On the iPhone the owner typed a dig width as «.35» and it was refused. Some web fields also refused it, and some sent the typed text as it was.

**Decision:**
- Every typed decimal on the web and the phone is cleaned in one place (`normalizeDecimalInput`, `packages/shared`) before it is checked and sent:
  - «.35», «٫٣٥» and «،35» become «0.35»;
  - «35.» becomes «35»;
  - a lone «.» is still refused.
- **Web fields that now use it:**
  - the certificate's cut and client quantity;
  - the work order's allowance %;
  - the contract's VAT % (and its duration, with Arabic digits);
  - the installation length;
  - the drawing placement's X / Y (Arabic digits and «٫»).
- What is sent is the clean number («0.35»), never the typed text.
- **Not changed:** whole-number fields, the web CAD editor's command line (it already reads «.35»), and the Excel and server readers.

**Consequences:**
- No API, schema or database change: the server rules for decimals stay the same.
- The phone gets it with an EAS update.
- Next ADR: 081. Next migration: 0044.

## ADR-081: the open drawing's data is refreshed quietly on the phone — Accepted (owner «انا سجلت اعمال و ماظهرش معايا اي مقاول !!», then «صلح كل المؤجلات», 2026-12-21); changes the download rule of ADR-024 / ADR-054
**Context:** The owner registered subcontractors on the work order, then recorded work on the iPhone. Only «الشركة نفسها» was offered. The phone keeps each drawing's data (elements, work order lines, contractors, recorded quantities) and downloaded it again only for a newly published revision. Contractors added after the first download never arrived. The web page reads fresh data each time it opens.

**Decision:**
- **When.** The phone downloads the open drawing's data again, quietly, while «خريطة الموقع» is in front:
  - when the page comes into view;
  - after a sync that reached the server;
  - when the network comes back;
  - when the app comes back in front;
  - after opening a drawing already on the phone.
- **Limits:**
  - at most once per drawing every 30 seconds, never two at once;
  - not while As-Built editing is open;
  - nothing changes on the screen while it loads or if it fails (offline, server down); the next trigger tries again.
- **What stays on screen.** The same revision keeps the map's view and the selected element. A newly published revision brings its own elements.
- **Sync panel.** It has «حدّث البيانات» for a refresh by hand.
- **Recorded quantities stay right.** The phone counts its own unsent work on top of the server's numbers. Work the server already applied is not counted twice. The phone compares the server's clocks (the sync answer's time and the data's time), never the phone's own clock, which may be wrong.
- «مستنيك دلوقتي» on the project page reads the drawings again when the page comes back into view.

**Consequences:**
- No API or server schema change. The phone's local database goes to version 3 (one column for the sync answer's time) with a JS migration; data on the phone is kept.
- No native change: Android gets it with an EAS update.
- More downloads of the open drawing's data, bounded by the 30-second limit and only while the map is open.
- Next ADR: 082. Next migration: 0044.

## ADR-082: a route end counts at a symbol within 1 m of what the symbol draws — Accepted (owner «الحل الأول», 2026-12-23); changes the end rule of ADR-068 and of the takeoff sheets
**Context:** Claude's user test of the trial work order «تجربه أ» (2026-12-23) found every cabinet of its General with «no_route» for the feeder. The rule found the element at a route end within 1 m of the element's point. The point is the centre of what the symbol draws (ADR-032). In this drawing a cabinet's symbol is about 17 × 22 m, and each feeder route stops on the symbol's outline (0.0–0.4 m from it), 9–11 m from its centre. The owner chose to count the whole drawn symbol, not to widen the distance.

**Decision:**
- **Drawn area.** Every point item keeps the rectangle of what its symbol draws, in the drawing, without the block's attributes (the same box its centre comes from):
  - a block: its drawn extents, read at import;
  - closed shapes on a point layer: the joint extents of the group.
  
  An item added by a drawing correction, an item from a text rule, a symbol too complex to read and a symbol with no width or no height have no area. A correction that moves, rotates, scales, mirrors or copies an item does the same to its area. The area is placed like the point (ADR-035).
- **Route ends.** An element counts at a route end when the end lies within 1 m of its drawn area, or of its point when it has none. The nearest wins: by distance to the area, then to the point.
  - Same rule for the cross-connection feeder (ADR-068), the nodes of the takeoff sheets and the drawing check `ROUTE_SPLIT` (two lines meeting at a symbol are not a broken route).
  - A ring on a route keeps its 1 m from the route (unchanged).
- **Old drawings.** A file read before this change has no areas and keeps the old rule until it is processed again and rebuilt.

**Consequences:**
- Migration `0044`: `cad_inserts.drawn_area` (polygon, drawing units) and `design_features.drawn_area` (polygon, project CRS, points only), with a GiST index on the area-or-point expression.
- Worker: the reader keeps the drawn box, the build places it, corrections move it, the check reads it. API: `nearestEndElement` (`apps/api/src/db/route-ends.ts`).
- Joints of the trial drawing are small symbols (1.3 m); their routes stop 3.5–4.8 m away. They stay bare nodes: the drawn area does not reach them.
- No change on the phone or the web screens: the server computes the sheets; web, Android and iPhone show the same result.
- Next ADR: 083. Next migration: 0045.

## ADR-083: a work-order line split by scope counts once per element for the client, when every part is done; the own crew names its part — Accepted (owner «لما الاتنين يخلصوا» and «المشرف يختار الجزء», 2026-12-23); refines ADR-036 and ADR-052
**Context:** Claude's user test of the trial work order «تجربه أ» (2026-12-23) found its box line counted twice in the client takeoff: 3 boxes were shown as 5. The line was split between two contractors by scope (تركيب and لحام, ADR-036). The takeoff, the client certificate, the bundle's «المسجّل», the overrun flag and the approval warning added every line of the work-order line, whatever its scope. Under ADR-036 the scopes are parts of one client unit: their prices add up to the contract price.

**Decision:**
- **Client count.** On a work-order line its contractors split by scope (any contractor line with a scope), an element counts for the client once, and only as far as every part is done on it. Per element, the count is the least of what each part holds there; the elements' counts are then added.
  - Executed uses the lines not rejected; accepted uses the approved lines.
  - Quantities inside one part still add up (ADR-052: 20 + 30 + 50 m of one part are 100 m).
  - A line not split counts every line, as before.
  - An element is the update's feature, or the drawing of a «التخطيط» update.
- **Where.** The takeoff (and the sheets built on it), the client certificate's open quantity per line, and «المسجّل» in the bundle. A contractor's own takeoff (`contractorId` filter) counts his lines as they are. Contractor certificates are unchanged: each contractor is paid for his own part.
- **Client certificate.** On a split line an element is open as far as the least of its parts' approved quantity, less what certificates already took from any of its lines. The open quantity goes to the element's lines in allocation order (work date, received, update, line).
- **Overrun and approval warning.** On a split line each part is compared with the work-order quantity on its own: `ITEM_OVERRUN` when recording, and `ABOVE_WORK_ORDER` when approving (the part that goes highest is reported).
- **Own crew.** «الشركة نفسها» on a split line names the part it did. It is offered once per part, as the contractors first wrote it. On a line not split it is offered once, without a part.
  - The server refuses own-crew work on a split line without a part (`OWN_CREW_PART_REQUIRED`).
  - It refuses a part the line does not have, or any part on a line not split (`OWN_CREW_PART_NOT_FOUND`).
  - The part is stored as the contractors wrote it.

**Consequences:**
- Shared: the self performer takes an optional `scope`; `performerKeyOf` keys each part apart (`self:<scope key>`); `ownCrewPerformers`; the two rejection codes. Old ops hash unchanged: the scope is left out when absent.
- Migration `0045`: `execution_update_lines.own_scope` / `own_scope_key` (self lines only, set together). The line key index takes the part. The view `execution_line_state` adds `own_scope_key`.
- API: the part check in the push; the count helper `apps/api/src/db/split-lines.ts` used by the takeoff and the catalog; the certificate's per-element open quantity; per-part overrun and approval warning; the part in the changes feed and the updates list.
- Web: the line picker offers «الشركة نفسها (part)» per part; the updates list shows the part.
- Phone (Android and iPhone `/field/`): one stepper per part with «نطاق العمل: part»; the review shows the part of each line.
- An Android app older than this update offers «الشركة نفسها» without a part. On a split line its op is refused with `OWN_CREW_PART_REQUIRED` until the teammate's EAS update reaches the phone.
- Next ADR: 084. Next migration: 0046.

## ADR-084: a box is not saved as installed without its box material — Accepted (owner «امنع الحفظ», «تركيب البوكس بس», «من اسمه», then «نفّذ», 2026-12-24); extends ADR-066 / ADR-069
**Context:** Claude's user test of the trial work order «تجربه أ» (2026-12-23) recorded a box installation with no box material, and nothing was said on the web, Android or iPhone. Under ADR-066 a works line's materials are optional: only what is typed is checked.

**Decision:**
- **Rule.** On a box element, a line of the BOX main group that installs the box needs at least one material of kind `box` under it. «طالعة بوكس» (`box_riser`) alone is not enough. Without it the line is not saved (owner «امنع الحفظ»: blocked, not a warning).
- **Which line installs the box** (owner «تركيب البوكس بس», «من اسمه»):
  - A BOX line given whole (the contractor line or the own crew has no part).
  - The part named «تركيب البوكس», read by its name with `scopeKeyOf` (spaces, diacritics and letter forms ignored), from the contractor line or the own crew's part (ADR-083).
  - Other parts («تركيب الخوصة», «لحام البوكس», …) save freely.
- **Guard (technical, not a business rule).** The box is asked only when the contract's materials list offers a box material under the line (`offeredForLine`). A supervisor is never blocked when the list has no box to pick.
- **Where.**
  - Recording: web line picker, phone work step (Android and iPhone `/field/`); the message is at the line's materials.
  - Correction of a returned line (web and phone): the box cannot be removed, and a line returned without one must get it.
  - Server: `record` and `correct` refuse with `BOX_MATERIAL_REQUIRED` (same shared check, `lineMaterialsProblem` with `needsBox`).
- Approval does not check it again.

**Consequences:**
- Shared: `box-install.ts` (`installsBox`, `offersBox`, `needsBoxMaterial`, `performerScopeOf`, `BOX_INSTALL_SCOPE`); `BOX_MATERIAL_REQUIRED` in `LINE_MATERIAL_PROBLEMS`, so it is also an op rejection code and a line-review conflict reason; `MaterialsLine.needsBox`.
- API: the line context reads the contractor line's scope or the own crew's part; the push reads the scope of each locked contractor line; a correction with no materials sent still checks the box kept.
- No migration. Existing records are not checked again.
- An Android app older than this update does not block at the line; the server refuses the op and «في الانتظار» shows `field.pending.rejections.BOX_MATERIAL_REQUIRED` until the teammate's EAS update reaches the phone.
- Next ADR: 085. Next migration: 0046 (both taken by ADR-085).

## ADR-085: the supervisor records the box's ODF ports by hand — Accepted (owner «المشرف يسجلهم بايده», «يتحفظ والبوكس يطلع في شيت الناقص», then «نفّذ», 2026-12-24); changes ADR-068
**Context:** Claude's user test of the trial work order «تجربه أ» (2026-12-23), item 4: the cross-connection Excel (ADR-068) computed the ODF2 ports of each box in box-number order, a new 12-port cassette for each box. A cabinet ODF that is already crowded, or boxes spliced out of order, cannot be computed: the sheet would show ports that are not the real ones.

**Decision:**
- **By hand.** The supervisor records where the box's cable lands in the cabinet: ODF number, cassette number, ports from–to. One row per cassette; a box over two cassettes takes two rows («+ كاسيت آخر»). The Excel stops computing ODF2 ports.
- **Which line** (owner): only a BOX line on a box, given whole («تركيب ولحام البوكس كامل») or its part «لحام البوكس» (read by name like ADR-084, from the contractor line or the own crew's part). Never on «تركيب البوكس», «تركيب الخوصة», another element or «التخطيط».
- **Simple screen** (owner): nothing shows until that line is picked. Then one small block «البورتات في الكابينة (اختياري)» with four boxes ODF / كاسيت / من / إلى, plus «+ كاسيت آخر».
- **Optional** (owner «يتحفظ»): a line without ports saves. The box shows in the Excel missing sheet as «بورتات البوكس في ODF2 — لم تُسجَّل» until its ports are recorded.
- **Checks at save** (web, phone and server, one shared reader):
  - Whole numbers; ODF 1–99, cassette 1–999, port 1–12 (a 12-port cassette), from ≤ to; a row half typed or two rows sharing a port are refused. Arabic digits are read.
  - **No two boxes on one port** of the same ODF and cassette in one cabinet (lines not rejected, of another box element of the same site and cabinet). Refused with `ODF_PORTS_TAKEN`, naming the box, ODF, cassette and port. Project ops are serialised (`lockProject`), so two saves cannot both pass.
  - Ports on a line that takes none: `ODF_PORTS_NOT_ALLOWED`.
  - Not compared with the cores of the box's cable (owner).
- **The Excel writes only what was recorded** (approved lines): cassettes «ODF2/C1 + ODF2/C2», the first port, and the spans «1-8 + 1-4». Two approved records of one box with different ports: empty, «غير واضح». Two boxes on one port (a rejected line revived, say): empty on both, «نفس البورت مسجّل على بوكس آخر». A cassette beyond the recorded ODF2 capacity: kept, and listed as «رقم الكاسيت أكبر من سعة ODF2 المسجّلة» (checked in the sheet, not at save: the capacity is recorded on another line, maybe later).
- **Review and correction:** the reviewer sees the ports on the web and the phone. The correction of a returned line edits them (web and phone); sending none keeps the ports in force, an empty list clears them.

**Consequences:**
- Shared: `materials/odf-ports.ts` (`recordsOdfPorts`, `OdfPortsSchema`, `readOdfPortDrafts`, `formatOdfPorts`, `firstSharedPort`); `odfPorts` on a record line, on the correction and on the review; `ODF_PORT_PROBLEMS` as op rejection codes and line-review conflict reasons; cross-connection field `box_ports`, reasons `clash` and `over_capacity` (`too_many_cores` and `boxOdf2Ports` removed).
- Migration 0046: `odf_ports jsonb` on `execution_update_lines` and `execution_line_corrections`; the view `execution_line_state` takes the latest correction's ports, else the line's own.
- The phone outbox keeps only the rejection code, so «في الانتظار» says a port is taken without the box name (the web names it). No phone database change.
- Boxes recorded before this show as missing ports until recorded (staging data is trial data).
- An Android app older than this update shows no ports block; its lines save without ports, until the teammate's EAS update reaches the phone.
- Next ADR: 086 (taken by ADR-086). Next migration: 0047.

## ADR-086: a box is named «Box 1 (1-4/1)» in the ports refusal and the missing sheet — Accepted (owner «Box 1 (1-4/1)», then «نفّذ», 2026-12-24); changes ADR-085

**Context:** on the staging trial of ADR-085 the refusal of a taken port said «… مسجّل على Box 1»: the drawing's reading, which the cross-connection sheet goes by. The supervisor picks the box by its code «1-4/1» and had to work out that both are the same box. The phone said no box at all (ADR-085: its outbox kept only the rejection code).

**Decision:**
- **The box label** is the reading, then the code in brackets: «Box 1 (1-4/1)». A box with no code keeps «Box 1»; a box with no reading is already named by its code alone, so it is not repeated.
- **Where:** the ODF ports refusal (recording and the correction of a returned line, web and phone) and the missing list (cross-connection page and the Excel «النواقص» sheet). The page search finds a box by its code too.
- **Unchanged:** the main sheet's «رقم البوكس» column stays the number alone, as the template has it; the takeoff and certificate sheets keep their own names.
- **The phone names the box:** the outbox keeps the refusal's details next to its code, sealed like the operation (ADR-025), so «في الانتظار» reads «البورت 4 في ODF2 كاسيت 1 مسجّل على Box 1 (1-4/1) …», after a restart too. A refusal kept before this, without details, keeps the general text.

**Consequences:**
- API: `materials/domain/box-label.ts` (`boxLabel`), used by the cross-connection query and the cabinet ports query. No migration.
- Sync package: `OutboxEntry.rejectionDetails`, `SyncStore.markRejected(…, details)`; the engine passes the push answer's `details`.
- Phone: local schema version 4 adds `rejection_details` to the outbox (JS migration, EAS update only, no new APK); i18n `field.pending.portsTaken`.
- Next ADR: 087 (taken by ADR-087). Next migration: 0047.

## ADR-087: the ODFs wait for the feeder cable instead of «different values» — Accepted (owner «نفّذ», 2026-12-24); changes ADR-068

**Context:** user test item 5. The cross-connection sheet tells ODF1 from ODF2 by the feeder cable's cores (the ODF with the feeder's capacity is ODF1). With no feeder cores known, it listed both as «غير واضح (قيم مختلفة مُسجَّلة)», even with one ODF recorded. The real cause is the missing feeder, as in cabinet 1-4 of the trial before ADR-082.

**Decision:**
- New reason `needs_feeder`, «يتحدد بعد تسجيل كابل التغذية», on ODF1 and ODF2 when the feeder's cores are not known: no feeder route, its cable not recorded or not approved yet, or its cable unclear. Both ODF capacities stay empty until then.
- «غير واضح» stays for values unclear on their own: more than two ODF capacities, an ODF without capacity, or two ODFs with the feeder's capacity.
- Web page (reason filter and list) and the Excel «النواقص» sheet. The phone has no cross-connection screen (user test item 8).

**Consequences:**
- Shared: `needs_feeder` in `CROSS_CONNECTION_REASONS`. API: the ODF block of `buildCrossConnection`; the Excel label. i18n `crossConnection.reason.needs_feeder` (ar/en/fr). No migration.
- Next ADR: 088 (taken by ADR-088). Next migration: 0047.

## ADR-088: a box installed and approved without its box material is not «not recorded» — Accepted (owner «نفّذ», 2026-12-25); changes ADR-068, follows ADR-084

**Context:** user test item 6. The cross-connection sheet gave the box's «البوكس (النوع والسعة)» the reason «لم يُسجَّل» when the box's installation was approved with no box material, as for a box nobody worked on (box 1-4/3 of the trial). ADR-084 now refuses such a record when the contract's materials list offers a box material under the line; it can still happen when the list offers none, and on records from before ADR-084.

**Decision:**
- New reason `no_box_material`, «التركيب معتمد بدون مهمة البوكس (النوع والسعة)», on the box field when no approved box material is found, an approved line installs the box (`installsBox`, ADR-084: a BOX line given whole or its part «تركيب البوكس»), and the latest BOX line is approved.
- «لم يُسجَّل» stays for a box whose installation is not recorded, including a box with only «لحام البوكس» or «تركيب الخوصة» approved. A newer pending, returned or rejected BOX line keeps its own reason.
- Web page (reason filter and list) and the Excel «النواقص» sheet. The phone has no cross-connection screen (user test item 8).

**Consequences:**
- Shared: `no_box_material` in `CROSS_CONNECTION_REASONS`. API: `LineFact.installsBox`, read with the shared `installsBox` from the line's main group and performer part; the box block of `buildCrossConnection`; the Excel label. i18n `crossConnection.reason.no_box_material` (ar/en/fr). No migration.
- Next ADR: 089 (taken by ADR-089). Next migration: 0047.

## ADR-089: the values of a cabinet's cross-connection sheet on their own web page — Accepted (owner «اشتغل فيه», 2026-12-25); follows ADR-068

**Context:** user test item 7. The web cross-connection page showed only each cabinet's missing list; its accepted values (ports, box type and capacity, address, coordinates, cables) were seen only by downloading the Excel. The owner asked for an easy, suitable display with no overlapping text that does not pile onto other pages.

**Decision:**
- A read-only page per cabinet, opened from the cabinet's card by «عرض الشيت»: `/projects/:projectId/cross-connection/:siteId?cabinet=KEY`, with a link back to the cross-connection page and «تنزيل Excel» for the same cabinet.
- The values are the ones the Excel main sheet fills from the system (approved lines only, ADR-068); the columns left empty in the Excel for outside values (codes, central side, GPON) are not shown. An empty value shows «—»; its reason is in the missing list.
- The cabinet values in four small groups: the cabinet (coordinates, address, box count), the feeder cable, the cabinet's main bundle, and inside the cabinet (ODF1, connection, LGX, ODF2).
- The boxes in one table, one row per box, its columns split into three views: «البورتات», «البوكس», «الكابل والباندل». The box column stays in place while the rest scrolls sideways inside the table; values never wrap except the address. Codes, numbers and coordinates stay LTR.
- Same access as the Excel: `execution:read`, scoped to the user's sites.
- The phone has no cross-connection screen (user test item 8).

**Consequences:**
- Shared: `CrossConnectionSheetResponseSchema` (+ cable, bundle and box values). API: `GET /projects/:projectId/cross-connection/:siteId/sheet?cabinet=KEY`, `sheetValues` in the cross-connection domain, `GetCrossConnectionSheetUseCase`. Web: the BFF allow-list adds `/sheet` (GET only); the cabinet sheet page and its route; «عرض الشيت» on the cabinet card. i18n `crossConnection.openSheet`, `crossConnection.sheet.*` (ar/en/fr). No migration.
- Next ADR: 090 (taken by ADR-090). Next migration: 0047.

## ADR-090: the cross-connection on the phone (Android and iPhone `/field/`) — Accepted (owner, 2026-12-25: the section as proposed, then «نفذ التقسيم ال ٧»); follows ADR-068 and ADR-089

**Context:** user test item 8. The phone app had no cross-connection screen: the missing list and the sheet values were on the web only, so a supervisor on site could not see what his cabinets still miss.

**Decision:**
- A project section «الكروس كونكشن» on the phone for whoever reads it (`execution:read`): admin, PM, QC and the site supervisor (his sites only, as on the web). Online only, read only.
- The section lists the cabinets by site, each with its box count and «N ناقص» or «كامل». A cabinet opens one screen with two tabs: «الناقص» (box or the cabinet itself, field, reason, the reviewer comment and the work date) and «قيم الشيت» (the web's groups, ADR-089). It opens on «الناقص» when something is missing, else on the values.
- On the phone the boxes are cards, one per box, in the web's three views («البورتات», «البوكس», «الكابل والباندل»), so nothing scrolls sideways. «—» marks an empty value, read as «فارغ». Box and cabinet names start on the reading side and keep their left-to-right order.
- The Excel file stays on the web; the section says so.
- With a second section, a site supervisor now opens a project on its page (map and cross-connection) instead of straight on the map: the rule of 2026-12-12 opens a project directly only when it has one section. Owner 2026-12-25: «خليه بصفحة المشروع بالمربعين». «كمّل من مكان ما وقفت» still goes back to the last section.

**Consequences:**
- Phone: `features/cross-connection` (API client on the existing routes, model, two screens), routes `/cross-connection/[projectId]` and `/cross-connection/[projectId]/cabinet`, the section in `projectSections` and «كمّل من مكان ما وقفت». i18n `mobileUx.project.crossConnection(Hint)`, `crossConnection.phone.*` (ar/en/fr). No server change, no migration.
- Android waits for the teammate's EAS update; the iPhone web app has it on the next deploy.
- Next ADR: 091 (taken by ADR-091). Next migration: 0047.

## ADR-091: element names — the type before the code, a route by its ends and length, codes in reading order — Accepted (owner, 2026-12-25: «بطرفيه وطوله، نفّذ»); follows ADR-082

**Context:** user test items 10, 20, 34, 35 and 36. A route has no code in the drawing, so every route showed as «مسار» (235 on the web record page, 12 in the phone scope picker, the phone review cards). The phone review card showed the code alone («1-4/3»); the web scope pickers showed the raw type word («route R-9»). Inside an Arabic sentence a code such as «1-4/1» read «4/1-1» on the web («تسجّل على: بوكس 1-4/1»). Element lists were in text order (1-4/10 before 1-4/2).

**Decision:**
- An element is named by its type, then its code kept left-to-right: «بوكس 1-4/3», «كابينة 1-4», «وصلة J1». Without a code, the type alone.
- A route is named by the codes of the elements at its two ends and its design length in whole metres: «مسار من 1-4 إلى 1-4/3 · 85 م». An end is the nearest cabinet / box / joint / hhi / mh within 1 m (the ADR-082 rule of the takeoff and the cross-connection, no new rule); «…» where there is none or it has no code. «من» is the route's first drawn point, «إلى» its last.
- Codes inside a sentence are isolated left-to-right (the web record page, the port refusal).
- Element lists are by type, then codes in reading order: runs of digits compare as numbers (1-4/2 before 1-4/10); a route by the code at its first end, then its last; an element without a code last.
- One name everywhere: web recording (list, «تسجّل على», summary, waiting list), web review list, web scope pickers (client and contractor), phone review cards, phone scope pickers and checks, phone map (selected element, search) and the recording header. A route is also found by the codes at its ends.

**Consequences:**
- Shared: `RouteEndsSchema`, `compareCodes`, `compareElements`; `routeEnds` on `OfflineFeature`, `UpdateListItem` (+ `featureLengthM`) and `CertificateOptionElement` (+ `lengthM`), optional (an older server sends none; the clients then show «مسار» as before).
- i18n: `elementName(locale, element)`, `plainText`, keys `elementName.route`, `routeNoLength`, `noEnd` (ar/en/fr).
- API: `ROUTE_FROM_CODE` / `ROUTE_TO_CODE` in `db/route-ends.ts` (same end element as `nearestEndElement`) in the offline package, the update list and both certificate option queries. No migration (the 0044 index serves the search).
- Android waits for the teammate's EAS update; the iPhone web app and the web have it on the next deploy.
- Next ADR: 092 (taken by ADR-092). Next migration: 0047.

## ADR-092: the review card shows the whole work, approving asks first and says «تم», a corrected line says so — Accepted (owner, 2026-12-25: «نفذ التقسيم ال ٧» then «ابدا» for PR 3); follows ADR-063, ADR-066 and ADR-073

**Context:** user test items 9, 11 and 12. On the phone review card (Android and iPhone) there were no photos and no materials (box, ABF, drum, bundle, colour), so two box lines differed only by the contractor name. «اعتماد» and «اعتماد كل البنود» approved on one tap, with no question and no word after; the web approved one line, or the selection, on one click too. A line the supervisor corrected (returned for 70, corrected to 68) came back to review looking like a new line; the web showed it only in the folded history, with «الكمية المعتمدة: 68» while it was not approved yet.

**Decision:**
- The phone review card shows what the web shows: each line's materials as ADR-066 records them (name, quantity, drum start and end with the difference, bundle number, tube colour, address; a warning when materials are offered and none is recorded), the part each contractor did (ADR-083), and the photos of the update. Photos are loaded only when the reviewer asks («عرض الصور (N)»), to spare mobile data; a photo still being sent, or one that cannot be read, says so.
- Approving asks first, on the phone and on the web: one line («اعتماد البند {code} بكمية {quantity} {unit}؟»), every line of an element on the phone, and the selection on the web («اعتماد البنود المحددة (N)؟»). Rejecting and returning already ask for their reason. Re-approving a decided line still needs its reason (ADR-063).
- Every decision that goes through is said: «تم اعتماد البند», «تم اعتماد البنود (N)», «تم رفض البند», «تم إرجاع البند لتصحيح الكمية», with the element name when one element. On the phone the word stays where the card was (the card leaves the list once none of its lines waits); on the web it stays on top of the list. It goes at the next decision.
- A corrected line says so on its face, on both: who corrected, the quantity before and after (the last correction), the reason of the return it answered, and the supervisor's note. The web shows «الكمية المعتمدة» only once the line is approved.

**Consequences:**
- Shared: `correctionSignOf(review)` (the last correction and the return just before it).
- Phone: the review API reads a stored photo with the session (`GET /projects/:projectId/execution-updates/photos/:photoId`, the web's route) and gives it to the image as `data:`; `LineMaterials`, `UpdatePhotos`; the review screen asks before approving and keeps the done word.
- Web: the line form asks before approving; «اعتماد المحدد» asks; the review controller keeps the last decision for the done notice; `CorrectedSign` on the line.
- i18n `updatesList.review.confirmApprove`, `confirmApproveMany`, `confirmApproveAll`, `confirmYes`, `done.*`, `corrected.*`; `mobileReview.showPhotos`, `hidePhotos`, `photo`, `photoFailed` (ar/en/fr). No server change, no migration.
- Android waits for the teammate's EAS update; the iPhone web app and the web have it on the next deploy.
- Next ADR: 093. Next migration: 0047.

## ADR-093: certificates ask before issue and say «تم», show Cairo time, name the contractor's scope; the takeoff shows the lines with work first — Accepted (owner, 2026-12-25: «نفذ التقسيم ال ٧», then «ابدأ» for PR 4, 2026-12-26); follows ADR-063 and ADR-074

**Context:** user test items 13–19, 21 and 22 (phone certificates and takeoff). «إصدار» froze a client or contractor certificate on one tap, with no question (the web on one click too). The version history showed the UTC time (15:22 when it was 17:22 in Cairo). A contractor's splice row read «تركيب بوكسيات توزيع سعة 4 فرعة» with nothing saying «لحام البوكس»; two scopes of one item at one price were even added into one row. The title read «مستخلص مقاول 1#» (the «#» moved to the wrong side on an Arabic line). A draft was headed «مسودة» twice with no contractor, and the new contractor certificate page had «المقاول» twice and flashed «لا يوجد مقاولون مسجلون…» while the list loaded. The takeoff listed all 143 lines of the work order, most of them zero. On the iPhone the contractor list was out of reach of tools that read the screen.

**Decision:**
- **Issue asks first**, for client and contractor certificates, on the phone and on the web: «إصدار المستخلص بتاريخ {date}؟ بعد الإصدار يأخذ رقمه ويُثبَّت ولا يمكن حذفه، وأي تعديل بعده يكون نسخة جديدة بسبب.» with «نعم، إصدار» / «إلغاء». Once issued: «تم إصدار المستخلص رقم {n}».
- **Times in Cairo:** the phone shows a history time as `YYYY-MM-DD HH:mm` in Africa/Cairo, with Egypt's summer-time rule when the phone has no time-zone data (as ADR-057's day). The web already shows the computer's own time.
- **A contractor certificate row is per item, scope and price** (was item and price): the row names the scope of the contractor line as typed («نطاق العمل: لحام البوكس») on the phone, on the web, in his portal and in the Excel / PDF (description cell «… — نطاق العمل: لحام البوكس»). Two scopes of one item are two rows even at one price. Rows frozen before keep no scope. Money is unchanged: each row is still quantity × his price.
- **Title and number:** «مستخلص مقاول 1» with the number kept left to right, no «#»; a list says «الرقم 1». A draft has no number yet: its title is the kind, the phone shows the contractor under it and the web heading adds him; «مسودة» is said once, by the status.
- **New contractor certificate (phone):** «المقاول» once (the list's own label); «جارٍ تحميل المقاولين…» while the list loads; «لا يوجد مقاولون…» only when it is known. The web already waited for the list.
- **Takeoff, phone and web:** the lines with work come first («البنود التي فيها عمل: N من M»): something executed, accepted, invoiced or cut by the client. «عرض كل البنود (M)» shows every line. A work order with no work yet says so.
- **iPhone list:** the browser's list over the box keeps only its own text transparent (no opacity 0), so tools that read the screen reach it by its label.
- **Not changed (item 16):** totals keep 3 decimals and lines 2, the owner's rule of 2026-11-28 (Q6, «زي الإكسيل بالظبط»), as in the client's invoice.

**Consequences:**
- Shared: `cairoDateTimeOf` / `cairoDateTimeByRule`; `takeoffRowHasWork`; `ContractorCertificateLineSchema.scope` (nullable, default null; detail rows have it too).
- Migration `0047`: `contractor_certificate_lines.scope` and `scope_key` ('' = the whole line), `scope_key` on `contractor_certificate_details` and `contractor_certificate_sources`; the unique key of a frozen row and both references to it take `scope_key`; the issue check adds up each row's sources and detail per scope.
- API: the candidate lines carry the contractor line's scope; rows and detail rows are keyed by scope; frozen and read back with it; the Excel description names it.
- Web: the issue question and done notice on both certificate pages; contractor heading with the contractor; scope under the description (company and portal); takeoff checkbox «البنود التي فيها عمل فقط».
- Phone (Android and iPhone `/field/`): the issue question and done word on both certificates; titles and list numbers; Cairo history time; scope on the lines and detail; the scope picker's label and loading line; the takeoff toggle; the iPhone select.
- i18n: `certificates.issueConfirm`, `issueYes`, `issuedDone`; the same under `contractorCertificates`, plus `scope` and `picker.loadingContractors`; `takeoff.withWork`, `shownWithWork`, `showAll`, `noWork` (ar/en/fr).
- Android waits for the teammate's EAS update; the iPhone web app and the web have it on the next deploy.
- Next ADR: 094. Next migration: 0048.

## ADR-094: the phone recording — quantity typed, errors after «التالي», a full review, no developer notes, Cairo times, a still screen under the search — Accepted (owner, 2026-12-25: «نفذ التقسيم ال ٧», then «ابدا» for PR 5, 2026-12-26); follows ADR-056, ADR-066 and ADR-078

**Context:** user test items 23–31, on Android and the iPhone `/field/`. Opening «بحث» on the site map moved the whole screen right (back button and title cut). The search box kept the last code, so typing added to it. The work step showed two developer notes («… المرحلة 2»), the photos step a third and «مطلوب 1 (general)». Red errors showed before anything was entered (activity, lines, photos). A quantity could only be stepped with ±1 / ±10 (70 m = 7 taps). The review step showed counts only («1 بند · 0 مهمة · 1 صورة»). The tool rail cut «As-Built» into «As-» / «Built». The sync time read «4:46:47 PM» in English, as did the times of the waiting list and of the As-Built edits.

**Decision:**
- **Quantity typed or stepped:** a box between the buttons takes the quantity (decimal keypad; Arabic digits and decimal marks accepted; up to 4 decimals). Empty or zero clears the line, as the buttons do. A value that is not a quantity says so under the box and keeps «التالي» closed. A digging line keeps its length × width × depth.
- **Errors after «التالي»:** «nothing chosen yet» (no activity, no line, a required photo missing) is not shown before the supervisor presses «التالي»; «التالي» stays open to say it, at the step. A problem from what was typed (contractor above what is left, materials, ports, a wrong quantity) shows at once and keeps «التالي» closed, as before.
- **Review line by line:** each line with its code and description, who did it (and the part), «الكمية: N — الوحدة: …», and its materials; then the label and the note. The counts and warnings stay above it.
- **No developer notes** on the phone. The generic photo rule (ADR-023, no Phase 2 photo rules: ADR-045) reads «الصور المطلوبة: 1 على الأقل».
- **Times in Cairo**, 24-hour digits: the last sync (the time alone on the same day, the date before it on another), the waiting list and the As-Built edits (`YYYY-MM-DD HH:mm`).
- **Search:** opens empty each time. The drawing is clipped inside its own area, so the screen cannot scroll sideways when the search box takes the focus.
- **Tool names:** a hyphenated word stays whole on a tile («As‑Built»).

**Consequences:**
- Phone model: `parseTypedQuantity`, `setWorkQuantity`, `visibleProblems`, `nextBlocked`; phone helper `clockText`.
- Phone screens: the recording wizard (quantity box, errors, review, photos text); the site map (search, drawing area); the tool tile; the sync bar, the waiting list and the As-Built edits.
- i18n: `field.update.photoGeneral`, `quantity`, `reviewQuantity`, `reviewMaterials` (ar/en/fr); `phase2Items`, `suggestedUnavailable`, `phase2Photos` removed. No server change, no migration.
- Android waits for the teammate's EAS update; the iPhone web app has it on the next deploy. The web recording page is PR 6 (items 32, 33, 37–41).

## ADR-095: a cable offered only inside the capacity of its line, the tube colour picked from twelve, every material problem at once, and the web recording page cleaned up — Accepted (owner, 2026-12-26: «تحت البند ده، القائمة تعرض الكوابل اللي جوه المدى بس», «خلينا نخليها الالوان و هو يختار علشان يبقي الموضوع مرن»); follows ADR-048, ADR-066, ADR-067 and ADR-084

**Context:** user test items 32, 33 and 37–41. Under «تركيب كوابل … بسعات من 2 الي 12» the list offered every cable of the blowing group, ABF 144 too. The tube colour of a box was typed by hand, so one colour came in several spellings. The web materials editor showed one problem at a time; a drum difference hid the cable total. On the web recording page a pick from the list only panned the map. «العقد N» was the work-order quantity, not the contract's. The old «تم الحفظ والإرسال» stayed while the next recording was typed. «فهمت التحذيرات وعايز أحفظ» was colloquial.

**Decision:**
- **Cables by the capacity of the line (item 32):** a works line that names a capacity offers only the cables inside it. It is read from its description when the description speaks of a capacity («سعات», «فرعة», cores): «من A الي B», «أكبر من A لحد B» (A + 1 to B), «لحد / حتى N» (1 to N). Otherwise it is read from its sub group, which for the blowing works is a capacity by itself (ADR-048). A cable whose cores are not a whole number stays offered. Only cables (ABF, fiber cable) are filtered. A box, an ODF and a joint are the physical capacity, and the works line is what is used or spliced (owner rule, 2026-11-27), so a box of 24 under «4 فرعة» stays offered. Bundles are not filtered: the answer was about cables. The phone, the web and the server read the same rule (`coreRangeOfLine`, `offeredForLine`). The server refuses a cable outside the range as `MATERIAL_NOT_OFFERED`, on recording and on correction.
- **Tube colour from a list (item 33):** the supervisor picks one of the owner's twelve, in his order: أزرق، برتقالي، أخضر، بني، رمادي، أبيض، أحمر، أسود، أصفر، بنفسجي، وردي، تركواز. The record keeps the code (blue … aqua), which is also what the cross-connection Excel writes, as in the customer's sheet. Every screen shows the name in its language. A colour typed before the list is kept and shown as typed. The server still takes any text, so an older phone app keeps working.
- **All problems at once (item 39):** the phone and web editors show every problem of the line together: an unknown material, a cable total that is not the line's, a box installation without its box. A drum difference still shows beside its own material.
- **Web recording page:**
  - Item 37: a pick from the list zooms the map to the element, in the middle with about 60 m around it. A click on the map leaves the map where it is.
  - Item 38: a line reads «المسجّل X من Y م.ط», the phone's words. Zero-quantity lines stay offered: they belong to the work order (ADR-044 rule 3), and recording on one raises `ITEM_OVERRUN`.
  - Item 40: the result of the last save goes once the next recording has a line, a photo or a note.
  - Item 41: «فهمت التحذيرات، احفظ رغم ذلك». The colloquial-words test now catches «عايز» / «عاوز», also after «و».

**Consequences:**
- Shared: `coreRangeOfLine`, `CoreRange`, the capacity argument of `offeredForLine`, `TUBE_COLOURS` / `isTubeColour`, `lineProblemsOf`.
- Server: work-order items and line contexts carry `cores`. `offeredUnder` takes it on recording, on correction and in the update list. No migration.
- Phone: the offers of the wizard and of a correction; a colour picker (12 choices with a swatch); every problem at once; the colour name on the review card and the cross-connection values.
- Web: the offer of the recording page; a colour select; every problem at once; the colour name in the materials view and on the cross-connection values page; list pick zoom; «المسجّل … من …»; the result cleared; the formal acknowledgement.
- i18n: `installedMaterials.tubeColours.*`, `installedMaterials.edit.pickColour`, `typedColour`; `recording.lines.contract` became `recording.lines.recordedOf`; `recording.review.acknowledge` reworded (ar).
- Android waits for the teammate's EAS update; the iPhone web app and the web have it on the next deploy.
- Next ADR: 096. Next migration: 0048.

## ADR-096: the last user-test items: a record's state from its lines, a word after a correction, the project menu on a phone, the drawings page after «نشر الموقع», smaller wording — Accepted (owner, 2026-12-25: «نفذ التقسيم ال ٧», then «ابدأ PR 7», 2026-12-26); follows ADR-065, ADR-071, ADR-078 and ADR-094

**Decision:**
- **A record's state from its lines (item 42, web «العمل المسجّل» and the phone waiting list):**
  - When all lines are in the same state, the record shows one word.
  - Otherwise it shows each state with its count, in this order: awaiting review, returned, approved, rejected («مقبول (1) · مُرجَع للتصحيح (1)»).
  - «بانتظار المراجعة» no longer stands over lines that are already decided.
  - A record whose server sends no line states keeps its own state.
- **The web page:**
  - It no longer says «للقراءة فقط», since it reviews and corrects. It now reads «ما سجّله المشرفون كما وصل إلى الخادم، وحالة مراجعة كل بند».
  - After «إرسال التصحيح» it says «تم إرسال التصحيح، والبند عاد إلى انتظار المراجعة»: a correction makes a returned line pending again (ADR-071).
- **The project menu at phone width (item 43, web):**
  - One button names the current page («قائمة المشروع» then «ملفات الكاد») and opens the whole list, one item per row. Picking a page closes it.
  - From tablet width up, the side menu stays as before. Nothing scrolls sideways.
- **The patch-cord banner (item 44): checked, no change.** «كابينة 1-4: ناقص 5 باتش كورد» follows the ADR-065 rule: 2 LGX plus 3 boxes with a BOX works line (Box 1–3 of 1-4), none rejected, and no patch cord recorded.
- **The phone drawings page after «نشر الموقع» (item 45, Android and iPhone):** the open review reads its revision again («منشورة»), and the build notice gives way to «تم نشر الموقع. سيراه المشرفون فور فتح التطبيق».
- **Certificate header (web):** a draft's «رقم المستخلص» reads «يأخذ رقمه عند الإصدار», not «مسودة» a second time beside its state. The phone already shows «مسودة» once (ADR-093).
- **Colour wording:** the placeholder reads «اختر لون الأنبوب», the word of its label «لون الأنبوب».
- **Phone material fields (Android and iPhone):**
  - A required field of a material that is still empty («اكتب الكمية», «هذا الحقل مطلوب») is not red before «التالي», like «nothing chosen yet» in ADR-094.
  - «التالي» stays open to say it: the step shows «خانة مطلوبة في المهمات لم تُكتب بعد …», and the field turns red.
  - A wrong value (zero, a bad number, a drum difference) shows at once and keeps «التالي» closed. Saving still needs every field.
  - The correction screen has no «التالي»: its fields stay marked from the start, and its save stays closed until they are filled.
  - The web already waited for a save try.

**Consequences:**
- Shared: `lineStateCounts`.
- Web:
  - the line states on the record card and the correction notice;
  - the page text;
  - the folded project menu (a menu icon, the existing `nav.menu` words);
  - the certificate header;
  - the colour placeholder.
- Phone:
  - the line states on the waiting list;
  - the review panel reads again after a publish, with the published notice;
  - the step problem `MATERIALS_EMPTY`, which waits for «التالي»;
  - `showEmpty` on the materials of a line.
- i18n: `updatesList.hint` reworded, `updatesList.review.done.correct`, `contractorCertificates.header.numberOnIssue`, `field.problems.MATERIALS_EMPTY`, `installedMaterials.edit.pickColour` (ar).
- No server change and no migration. Android waits for the teammate's EAS update. The iPhone web app and the web get it on the next deploy.
- Next ADR: 097. Next migration: 0048.

## ADR-097: the As-Built is a copy of the design filled by the recorded work; a cabinet enters a certificate only when finished; the certificate drawing is a DXF on the original file — Accepted (owner, 2026-12-26: decisions one by one, then «نفذ كل الاجزاء»); extends ADR-030, ADR-033, ADR-041, ADR-063 and ADR-066

**Context:**
- Recorded work is tied to an element, but nothing of it reached the drawing. The As-Built held shape and label edits only.
- Its DXF export wrote generic symbols in a new file and failed on any drawing with a cabinet.
- The certificate had no drawing, and an unfinished cabinet could be invoiced.

**Decision (owner):**
- **One drawing.** The As-Built is a copy of the As-Plan: same shapes and colours, faded. Executed work takes the strong colour, «كأنه بار بيتملي». Design revisions stay immutable.
- **Executed part.** On a route every works line says which part was done: the first and last point, or the whole route. The parts of a work-order line add up. The typed quantity counts; the part gives the place only.
- **Strong colour** only when the drawn element itself is installed (the bundle, the box, the cabinet). Digging or the base before that is text.
- **Texts on screen.** Above the line: type and digging size. Below: «As Built X» over «As Plan Y». Each part with another digging kind carries its own size. Pulling is written «Pulling …». The As-Plan length is the written one. A changed value shows the new one as «As Built» over the old one as «As Plan».
- **Review.** Work shows at once with «بانتظار المراجعة». Accepted: the mark goes. Rejected: the element returns to what it was.
- **Finished.**
  - The unit of a Secondary is the way cabinet → connector → box. Its civil is finished when the bundle (laid and dug) reaches the connector, and the connector, the single (laid and dug) and the end caps of the spares are done.
  - It is «متكامل» when the cable is blown from the cabinet to the box and the box is installed. Installations are never finished before civil.
  - The cabinet has its own state: base = civil; body, ODF and splitters = installations.
  - In the General the supervisor ticks «المدني خلص», then «التركيبات خلصت».
- **Cancelled.** It stays on the system: faint, dashed, ✕, «ملغي». It is absent from the certificate drawing and never holds its cabinet.
- **رينج** (`ring`, ADR-033). A single dug and laid with its connector, ready for a box that will not be installed. Civil only, own numbers R1, R2…, drawn with a T end.
- **Numbers.** Boxes run in sequence with no gap. As-Plan and As-Built numbers both show. The As-Built numbers are given when the certificate is created and can be edited by hand.
- **Certificate.** A cabinet of a Secondary enters whole: civil when the civil of all its ways and its base is finished, installations likewise. An unfinished cabinet cannot be picked, and the screen names what is left. General elements enter one by one when finished. Accepted work only.
- **Certificate drawing.** A DXF for AutoCAD on the original drawing: the certificate's elements only, executed lengths only, no As Plan, no cancelled elements. Bundle: «7 Way * 0.35*0.70» above, the length below. Single, one line: «1 Way 74m* 0.35*0.70». Fibre beside its box: «ABF 4 Core *495». A civil-only certificate shows boxes and cabinet faint and no fibre.

**Decision (assumptions told to the owner with the plan, accepted with it):**
1. After issue the As-Built number is used in the sheets and the cross-connection. LGX number and port are computed from the box number, so they follow it.
2. An element with recorded work that is not rejected is not cancelled. A box with installations recorded does not become a رينج.
3. Spares are counted again: the ways of the bundle less its boxes and رينج. A cancelled box adds one spare, so two end caps.
4. Installation work on a way whose civil is not finished is kept with the flag `CIVIL_NOT_FINISHED` (ADR-024: the phone may be offline).
5. A single without its own digging gets one question: «الحفر مشترك مع مسار تاني؟».
6. Work is recorded on a new element at once; its lines are accepted only after the element is.
7. Cancelling, رينج, number, type and new elements go through the As-Built review. Nobody reviews his own.
8. The proposed numbers follow the As-Plan order; the next certificate starts after the numbers already issued.
9. A single that starts on another single shares its way (drawn once).
10. A single whose start the marks do not explain is an error before publishing (`SINGLE_START_UNCLEAR`).
11. An existing route has no civil.
12. The typed quantity is what is written and invoiced.
13. The DXF keeps the coordinates, the base map and the layers of the original file.

**Decision (technical):**
- **One implementation.** `buildDrawingState` of `@ftth/shared` (geometry in `@ftth/geo`) turns one answer of the server into the drawing: strong stretches, texts, what is finished and what is left. The web, the phone (offline, with its own unsent work) and the server draw and judge with it. No total is stored.
- **A part is kept as the marked points** (`part` jsonb, project CRS), never as measures. It is placed again on the shape the route has now. A point more than 2 m from every shape of the route is kept with `PART_OFF_ROUTE`, never refused and never moved in silence. A works line without a part carries `PART_MISSING`.
- **«خلص» is an append-only record** (`element_state.set`). The last one the server received counts. The server refuses a tick while something else is left (`STAGE_NOT_READY`); taking it back always goes through. The ways of a Secondary need no tick.
- **Cancel, restore, convert and change are As-Built edits** on an axis of their own (`data_version`), so a waiting shape edit does not go stale with them. The server judges them when they arrive and again when they are approved. ADR-030's «no delete tool» stays true of the data: a cancelled element is an edit, nothing is deleted.
- **A new element has its identity from the moment it arrives** (`features.origin = 'asbuilt'`) and the attributes the drawing would have read: kind and ways by its layer, its number, and the cabinet around it.
- **`revision_elements`** is the view of a published drawing as it stands: the design under its approved data changes, and the elements added on it. Every query where recorded work meets its element reads it. A cabinet keeps its design name there, because that name ties its boxes and its other drawing to it; a changed name is shown on the drawing only.
- **A Secondary takes As-Built edits** like a General (ADR-040's limit ends).
- **Where a single starts** is read by the CAD worker from the connector marks (mapping target `connector_mark`, Secondary only) and kept on the route (`reading.start`). A drawing whose marks are not mapped keeps the contact rule of ADR-041.
- **Limits** (technical, security review). Operations judged on the whole drawing («خلص», cancel, رينج, installations) have a budget of 300 a minute per user apart from the pushes; the client certificate routes have one of `SYNC_RATE_LIMIT`. Both answer 429 and the phone sends the rest later.
- **Older phones.** A client says what it reads (`asBuilt=2` on push, pull and bundle). A phone that does not gets the old edit kinds, the old flags, the design elements and the refusal codes it knows.
- **What was there already asks for nothing.** An existing cabinet or route has no civil, and no list of parts to install. What is added to it is finished when the supervisor says so. An existing box or joint waits for nothing.
- **«الحفر مشترك»** is offered on any route, not on a single alone (assumption 5): the owner's rule is that the largest bundle of a trench takes the digging, so a smaller bundle beside it has none either. It changes no quantity; only the digging of that route is not asked for.
- **The gate of a certificate** is the same `buildDrawingState`, on accepted work: `CABINET_NOT_FINISHED` and `ELEMENT_NOT_FINISHED` name each pick with what is left. It holds on create, on a change of the scope, on issue and on revision. A draft whose cabinet is open again says so and is not issued.
- **The cabinet of a line is the one its element has in the last published revision that still has it**, the same reading the gate judges. A box the design gave to another cabinet, or a cabinet it renamed, is judged and invoiced under the new name; the sheets of an issued version keep the names of its day. A pick no published drawing has any more is never ready (`holdingCount` 0): nothing can say that it is finished.
- **A contract line with no main group (ADR-048) finishes nothing:** the system cannot know that it is a cable or a base. Its cabinet stays open until the line has its group.
- **Numbers.** Proposed per cabinet in the order of the As-Plan numbers, boxes and رينج apart, after the numbers already issued. Typing a number another element holds swaps the two, so there is no gap. A draft keeps only what was typed; the issue freezes every row (`client_certificate_numbers`, append-only). The number in force is the one of the latest version (`built_number`), and `revision_elements` shows it wherever an element is named. The sheets of a version always read their own frozen numbers.
- **The drawing of a certificate is frozen as a model, not as a query.** Issue and revision build, in the same transaction, what each drawing shows (`buildCertificateExport`) and keep it on the row of its file (`asbuilt_exports.model`). The worker writes the DXF from that model on a copy of the original file. What is recorded later never changes it, and a failed file is written again from the same model (a new row; a finished row is final). Only the last file of a drawing is asked for again; one still queued after 10 minutes never reached the worker and is taken as failed. The drawing of an issued certificate cannot be deleted.
- **The As-Built file** uses the same writer, for a General or a Secondary (`?drawingId=`). It shows approved changes and accepted work only. The old writer, which failed on any drawing with a cabinet, stays for rows made before this ADR.
- **What is drawn around an element shares its fate in the file**: the frame round a box's texts, the leader that points at it, the circles round a cabinet's name. They are on ignored layers and no element names them, so the worker finds them by what they enclose or touch. A box that is not in the file leaves no empty frame. A frame larger than 25 text heights is never one of these.
- **The text of the spares belongs to the bundle**, wherever the drawing puts it (usually at the last connector). Its number changes only by the boxes and رينج that came or went. A bundle with two such texts keeps both as they are.
- **Texts of a DXF are Latin and digits** («74m»), in the text style of the original, because its fonts may have no Arabic. Items that have only an Arabic name (the concrete layer, a room, the ODF…) are not written in the file; they are on the screen and in the sheets.
- **The rules of an edit are not the rules of an answer.** A design route is shown as it was drawn, repeated points and any number of vertices included; only what a user draws is refused for them.
- **Without the original drawing** (not prepared, still downloading, not fitting, or switched off) the scene draws every element itself, faint as designed, so no part of the network is missing from the screen.
- **The original is prepared when the site is published**, for every drawing of the site, because a supervisor's phone cannot ask for it. A failure to ask never undoes the publish. For a drawing published before this, the As-Built page asks once (whoever may write designs) and shows it when it is ready.
- **Permissions.** The files of a certificate are read under `certificates:read` through the certificate, written again under `certificates:write`, and never listed among the files of the As-Built page (`asbuilt:export`).

**Consequences:** migrations `0048` and `0049`. ADR-041's connector count reads the marks when their layer is mapped. The single line diagram («SLD») gets its own ADR later. Next ADR: 098. Next migration: 0050.
