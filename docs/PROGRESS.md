# Progress

Updated at the end of every phase (see `docs/ROADMAP.md`). Each phase waits for approval before the next starts.

| Phase | Status | Approved |
| --- | --- | --- |
| −1 Planning docs (ROADMAP, ARCHITECTURE, DECISIONS, agents) | Done | — |
| 0 Foundation | Done — merged (PR #1, #2) | 2026-10-28 (owner) |
| Staging (Hetzner) | Running on the real server: `Deploy (SSH)` (ADR-022) runs after each image publish; `/health` reported `8f0a7e7` on 2026-11-08. Tile server (Martin) added by ADR-031, running since 2026-11-01 (Deploy log: catalog has `design_features`, unsigned tile 401, signed 204) | — |
| Admin setup: projects, zone names, users, assignments | Done — merged (PR #18, ADR-026), added at the owner's request outside the roadmap tasks. Owner decisions open; not yet tried on staging; zones have names only until Phase 2 draws boundaries | — |
| 1a Work orders + CAD upload & extraction | Done — merged | 2026-10-28 (owner) |
| 1b Mapping, text linking, features, tiles | Done — merged (PR #10; follow-ups #35–#39: cabinets, rings, shape symbols, drawing problems, screens). Golden run on Rabaa (replaced Qalyub, ADR-034) and staging test passed | 2026-11-05 (owner) |
| Drawing placement (ADR-032, ADR-035) | Core and screens merged (PR #42, #43): Red Belt conversion, control points typed or from KML/KMZ, map preview (OpenStreetMap) with Move / Rotate / Scale. Placement items without a build and supervisor GPS points (ADR-037) merged (PR #46, proxy fix #47) and on staging; items tried on staging, GPS point not yet on a real phone. Not done: satellite base maps; issue #27 still open | — |
| 2 Contract, BOQ & rules | In progress — step 1 (contract + BOQ, ADR-027) merged (PR #20) and on staging; step 2 (work-order lines from the contract, ADR-028) merged (PR #21) and on staging; subcontractors part 1 (ADR-036) merged (PR #44), not tried on staging; subcontractors part 2 (ADR-052) merged (PR #68) and on staging; part 3 (ADR-053) merged (PR #69) and on staging; supervisors by site (ADR-054) merged (PR #70) and on staging; supervisor BOQ picking by element → group (ADR-056) merged (PR #72) and on staging (`/health` b37805d); contractor-login assumptions answered and work date added (ADR-057) merged (PR #74) and on staging (`/health` 068c6dc); next: phase trial on staging and the owner's approval | — |
| 3 Supervisor app (offline) | Done — merged (PR #17), awaiting approval. Started 2026-10-30 at the owner's request **before Phase 2** (ADR-023); Phase 1b approved since (2026-11-05). Not run on a device; the airplane-mode acceptance was simulated | — |
| Supervisor app on the web / iPhone (ADR-072) | Built on branch `claude/amazing-cerf-nhq3f9`, PR open: the same app as a PWA under `/field/`, Android APK kept; the login page offers both. Tried in Chromium and WebKit at iPhone size against a local API; not yet on a real iPhone or staging | — |
| Admin on the phone app (ADR-073) | Step 1 on branch `feat/mobile-admin`, PR open: the admin's phone lists every project and opens it with the whole project in reach (Android and the iPhone web app). Step 2 (review recorded work) and step 3 (review As-Built edits) on the phone, branches `feat/mobile-admin-review` and `feat/mobile-admin-asbuilt`, PRs open. Not tried on a phone | — |
| Management screens on the phone (ADR-074) | Part 1 (As-Built comparison drawing) merged (#103); part 2-A (takeoff and client certificates) merged (#104); part 2-B (revisions, client cuts, files, contractor certificates) merged (#105), its file sharing is in APK 0.2.0; part 3 (users, project team, supervisor sites, contractors) merged (#107, #108); part 4 (contracts, BOQ, groups, VAT, approval) merged (#109); part 5-A (file picker, drawings upload and reading result) merged (#110) — the picker needs a new APK; part 5-B (site publishing, revisions) merged (#111); part 5-C1 (layer mapping, build, rebuild) merged (#112); part 5-C2 (placement: control points, KML / KMZ, preview, General cabinets) merged (#113); part 5-D1 (invoice and Word templates, contract attachments, edited Word) merged (#114); part 5-D2 (BOQ and contractor Excel imports) merged (#115) — part 5 complete; APK 0.3.0 with the file picker built (EAS 978175a3), link on the web login page. Not tried on a phone | — |
| 4 As-Built editing | Done — merged (PR #5, PR #22), awaiting approval. The rest started 2026-11-01 at the owner's request (ADR-029, ADR-030). Phase 3 merged but **not approved** (1b approved 2026-11-05), Phase 2 in progress. Not run on a device; DXF not opened in AutoCAD; takeoff half of the acceptance waits for Phase 5 | — |
| 5 QC, quantities, changes & invoicing | In progress — parts 1–7 and the security review merged (PR #81–#97); left: staging trials, then the dashboard / KPIs and the daily report (after the certificates, ADR-063) | — |
| 6 Full testing | Not started | — |
| 7 Cloud launch & pilot | Not started | — |

## Phase template

### Phase N — <name>
- **Done:**
- **Not done:**
- **Test report:** (command, pass/fail counts, coverage)
- **Known issues:**
- **Acceptance criteria met:** yes / no

### Phase 0 — Foundation
- **Done:**
  - pnpm + Turborepo monorepo, TypeScript strict, ESLint + Prettier, Ruff + mypy strict, pre-commit config.
  - `packages/shared` (Zod auth contracts, roles, error codes, env schema), `packages/i18n` (ar/en/fr + RTL helpers), `packages/ui-tokens`.
  - `apps/api` (NestJS): clean-architecture `identity` and `projects` modules; login / refresh (rotation + reuse detection revoking the family) / logout / me; `JwtAuthGuard`, `RolesGuard`, `ProjectScopeGuard`; SQL migration `0001_foundation.sql` (PostGIS, append-only `events` trigger); idempotent dev seed (Qalyub project, EPSG:32636); OpenAPI at `/docs`; `/health`.
  - `apps/web` (Next.js 16): RTL-first layout, ar/en/fr switcher, login with tokens kept in httpOnly cookies behind Next route handlers, protected home.
  - `apps/mobile` (Expo 58): login, tokens in secure store, refresh-once client, RTL handling, 44dp targets.
  - `workers/cad` (Python, uv): layered skeleton, `ProjectCrs` (single CRS conversion point), Redis job consumer, `--health`.
  - `infra/docker-compose.yml`; GitHub Actions CI (Node, Python, Docker image builds).
- **Not done:**
  - Mobile not run on a device/emulator; dev client not built.
  - Full `docker compose up` not verified here: redis/minio/martin images could not be pulled in the build sandbox (registry rate limits / blocked hosts). postgis + api were verified via compose (`/health` ok, admin login ok).
  - MinIO and Martin images use `latest` tags; pin them once a tag is verified (MinIO is local-dev only; production uses Hetzner Object Storage, ADR-009).
- **Test report (local):**
  - `pnpm lint`, `pnpm typecheck`, `pnpm build`, `pnpm format:check`: pass.
  - Unit: shared 7, i18n 4, ui-tokens 2, api 43, web 15, mobile 11 — all pass (82).
  - API integration (real PostGIS via Testcontainers): 42 pass (incl. rate limiting, create-admin).
  - Web e2e (Playwright, mock API): 4 pass.
  - CAD worker: ruff, mypy --strict, pytest 8 pass (coverage 50%: Redis adapter and entry point untested); Docker image builds and `--health` returns ok.
- **Known issues:**
  - i18n has overlapping keys from web and mobile (`home.projects` vs `auth.projects`); unify in Phase 1.
  - `ProjectResponseSchema` lives in the API; move to `packages/shared` when the web needs it.
  - Next 16 warns that `middleware.ts` is deprecated in favour of `proxy.ts`.
  - Login/refresh rate limiting done (in-memory, single instance). Security headers are set by Caddy on staging. `__Host-` cookies, least-privilege DB role, JWT iss/aud: deferred to Phase 7.
  - Deactivated/demoted admins keep their access token up to 15 min (accepted in ADR-007).
- **Security review (Opus) — fixed in this phase:**
  - Production rejects the dev JWT secret; dev seed no longer runs on container start and needs `ALLOW_DEV_SEED=true`.
  - Data services bound to 127.0.0.1, Redis password; Martin dev-only until tiles are gated (Phase 1 task added).
  - Zone scope fails closed (zoneless supervisor/contractor → 403); refresh-token 30 s grace window (no family revoke on benign races).
  - Composite FK keeps assignment zones inside the same project (migration 0002).
  - `/docs` hidden in production; CORS without credentials; web login/logout reject cross-site and non-JSON requests (login CSRF).
  - Compose web service now gets `API_URL`.
- **Acceptance criteria met:** login works on web (e2e) and mobile (component tests) against the API contract; CI green on every commit; `docker compose up` partially verified locally (see above); the full staging stack was verified on a simulated server.

### Staging on Hetzner (before Phase 1) — ADR-010, `docs/DEPLOY.md`
- **Done:**
  - `publish-images.yml`: every push to `main` publishes api/web/cad-worker to GHCR (first run on merge `297c61b` succeeded; images pull anonymously).
  - `infra/staging/bootstrap.sh` (one command from the Hetzner console), `autodeploy.sh` + systemd timer (pull every 2 min, rollback on failure), Caddy snippet imported into the host Caddy with validate + automatic rollback.
  - API: `create-admin` CLI, login/refresh rate limiting (429 `RATE_LIMITED`), `/health` reports the deployed version.
  - DNS: `staging.ftthtracker` and `api.staging.ftthtracker` → `49.13.167.124`.
- **Verified:** simulated Ubuntu server with real Caddy and a second site: bootstrap end-to-end (healthy stack, login page 200, admin created), idempotent re-run, Caddy rollback byte-for-byte, autodeploy waits when images are missing, other site untouched.
- **Not done:** bootstrap has not been run on the real server yet (needs the owner in the Hetzner web console; SSH from the build sandbox is blocked and no existing key has admin access).


### Phase 1a — Work orders and CAD import (upload + extraction)
- **Done:**
  - Contracts (`packages/shared`), ADR-011..015, migration 0003 (8 tables, verified on PostGIS 16).
  - API: work orders (CRUD, items, PDF attachments), Excel import (preview → commit, Arabic/English/French headers, Arabic-Indic digits, formulas, duplicate codes, exact decimal money), CAD upload (streamed, content-sniffed, write-once storage `fs`/`s3`), extraction read endpoints, permission guard.
  - Worker: LibreDWG-WASM DWG→DXF + ezdxf extraction (layers, inserts+attributes, texts, curves as LineStringZ), reliable Redis job loop (per-worker in-flight list, heartbeat, orphan requeue, 3 attempts), single-transaction write.
  - Web: work-order screens, import wizard, CAD list/detail with layers/inserts/texts/curves, BFF proxy streaming uploads and downloads.
- **Verified end to end (local, real PostGIS + Redis + API + worker):** the sector-1 DWG uploaded through the API became `processed` with 81 layers, 47 inserts, 672 texts, 3,786 curves; an Arabic xlsx (header on row 3, Arabic-Indic digits, formulas, a duplicate code, a bad row) previewed correctly with total 99,382.375; supervisor upload → 403, list → 200.
- **Test report:** unit shared 84, i18n, ui-tokens, api 194, web 110, mobile 11; API integration 89 (PostGIS + Redis); web e2e 9; worker 89 (94% coverage; golden runs on three real drawings: 8–13 s each, largest has 5,755 inserts and 13,725 texts).
- **Bug found by the end-to-end run and fixed:** redis-py's default 5 s socket timeout equal to the blocking claim crashed an idle worker (ADR-015).
- **Not done / open:**
  - One CAD job disappeared from Redis during manual process-killing in the end-to-end run (file stayed `queued`). Not reproduced; recovery paths are covered by tests, and a stale `queued` file can be re-queued with Reprocess after 15 min. Watch for it on staging.
  - Arabic street names (legacy `xarb.shx` fonts) are stored as raw ASCII key codes and flagged `readable=false`; a full character table is needed (the lowercase keys follow the Arabic 101 keyboard layout). Alternative: re-export those texts as Unicode from AutoCAD.
  - Drawing units are inches (`$INSUNITS=1`) while the plan assumes metres: confirm in 1b before lengths are used for quantities. **Resolved 2026-10-28: owner confirmed metres (ADR-018).**
  - S3 adapter only unit-tested; the web was tested against a mock API only (the API path above was checked with curl).
  - Owner decisions pending (ADR-011): visibility of prices to supervisors, header fields, hard delete. Confirmed 2026-10-28: required item fields (plus work type, ADR-016) and duplicate-code handling (never merged, explicit decision). The real work-order Excel sample was received and tested.
- **Change after review — ADR-016 (2026-10-28, branch `feat/work-order-work-type`):**
  - Item work type (مدني / تركيبات / تخطيط) required on every item and in the import; unit prices with 6 decimals (quantities stay at 4); units up to 64 characters, wrapped in web tables. Migration `0004`.
  - Owner's sheet (199 rows): 153 clean rows (was 129), total 78,900,610.328; the 46 remaining error rows are section headings, empty quantities and one heading without description — left as they are by the owner's decision. Work type column detected automatically.
  - Test report (local, Windows + Docker): unit shared 103, i18n 4, ui-tokens 2, api 202, web 115; web e2e 9; API integration 91 (Linux container + PostGIS 16 + Redis, like CI). Build, typecheck, lint and format check pass.
  - Note: API integration tests cannot run directly on a Windows host (`STORAGE_FS_ROOT` must be a POSIX path); run them in Linux/CI.

### Phase 1b — Mapping, text linking, design revisions, tiles
Contracts: `docs/phase-1b-contracts.md`. ADRs: 017 (mapping, revisions), 018 (drawing units — **Accepted: metres, owner 2026-10-28**), 019 (text linking, SHX), 020 (matching), 021 (tiles). Migration `0005`.
- **Done:**
  - **Mapping** (`cad_mappings`, one per file, versioned): rules by layer, block or exact text on a layer → `route` / `box` / `hhi` / `joint` / `mh`, or `label` / `background` / `ignore`. Name suggestions from the plan's examples only (`N_DUC_CBL` → route, `sub` → box, `NEW-HHI` → hhi, `JONT 144` → joint); the PM saves every rule.
  - **EPSG detection** at import (`cad_files.crs_detection`): UTM ranges + the project's zone → suggested EPSG; lon/lat, local and unknown are recognised and not offered. The PM confirms the EPSG (WGS 84 / UTM only).
  - **Drawing units (owner confirmed metres, 2026-10-28):** a per-drawing setting with no default (`m`, `cm`, `mm`, `km`, `in`, `ft`), stored with the exact factor on the mapping and on every revision. When `$INSUNITS` disagrees with the CRS detection, the file gets `UNITS_CRS_MISMATCH`, the mapping screen shows a warning and the revision keeps `units_conflict`. All geometry and lengths are scaled by the chosen factor.
  - **Arabic SHX** (`xarb.shx`): conversion table = the 33 lowercase keys of the Arabic 101 layout. Any other character keeps the whole text `readable=false`; unreadable texts go to the review list and are never guessed.
  - **Text linking**: plan patterns (`F 36 C`, `1X2Way16/12`, `150.0M`, `1-1`, `12B`), nearest allowed feature within 15 × text height, confidence 0..1; ≥ 0.8 auto, else review. Box codes come from their best `1-1`-style link.
  - **Design revisions**: build job `cad.build_revision` on the existing Redis protocol → `draft` with features, text links, diff and a PMTiles archive; review list (least confident first), confirm / reassign / reject; publish → `rev_no`, locked by database triggers (revision, its features, links and diff). Stable feature ids (`features` + `design_features`).
  - **Revision matching** against the last published revision (handle → code → distance, 5 m) with a diff report: added, removed, unchanged, moved, reshaped, attributes changed, conflict.
  - **Tiles**: PMTiles per revision (layers `network` and `background`, zoom 12–18) streamed with HTTP Range; Martin config with `auto_publish: false` and only the function source `tiles.design_features`, read-only role `ftth_tiles` (execute that function only), signed tile URLs (HMAC, 1 h) checked by the API at `/tiles/verify` for Caddy `forward_auth`.
  - **Web**: mapping screen (CRS/unit panel with the units warning, layers, blocks, text rules, save, build) and design-revision list/detail (counts, text review list, diff, publish with acknowledgement, discard). ar/en/fr.
- **Verified end to end (local, real PostGIS + Redis + built API + worker, synthetic DXF on UTM 36N with `$INSUNITS=1`):** import → `projected_utm`, suggested 32636, `unitsConflict=true`, warning `UNITS_CRS_MISMATCH`; mapping saved with unit `m`; revision built: 2 routes (180 m), 1 box coded `1-1` from its linked text, 1 HHI from the `NEW-HHI` text rule, 2 links auto; PMTiles Range request → 206; signed tile URL → `/tiles/verify` 204, tampered → 401; publish → rev 1; a direct `UPDATE` on a published feature → rejected by the trigger. Second drawing (box moved 3 m, one route extended 10 m) → box `moved` and route `reshaped`, both kept their ids; published as rev 2.
- **Bug found by the end-to-end run and fixed (failing test first):** a route extended from 80 m to 90 m lost its id (removed + added) because its Hausdorff distance exceeded the 5 m tolerance. Routes now also match when the shorter lies within tolerance of the longer and covers ≥ 80 % of it (ADR-020).
- **Security review (Opus) — no critical or high findings; fixed in this phase (each with a failing test first):**
  - M1: tile generation is capped (≤ 1,024 z12 seed tiles, ≤ 100,000 tiles, ≤ 256 MiB) and fails with `TILES_FAILED`; build statements time out after 120 s; API requests that need a revision row being built wait at most 5 s and answer 409 `REVISION_BUSY` instead of hanging.
  - L1: a `change-me` `TILE_URL_SECRET` is refused in production; empty `TILE_URL_SECRET=` / `TILES_PUBLIC_URL=` lines mean "not set" instead of stopping the API.
  - L2: temporary tile tables are dropped schema-qualified (`pg_temp.`), so a permanent table of the same name can never be dropped.
  - L3: `TILES_FAILED` and `INTERNAL` build failures show a fixed message; exception text (paths, SQL) goes to the revision log only.
  - L4: the PMTiles archive is served only for `draft`/`published` revisions, like the tile URL and the SQL function.
  - L5: `TRUNCATE` is rejected on every design table.
  - Accepted as is (documented): tile signatures appear in tile-server access logs (valid 1 h); the read-only setting of `ftth_tiles` is not the boundary (its missing privileges are); supervisors read design data project-wide (ADR-011 assumption); the app still connects as the table owner (least-privilege roles are Phase 7).
- **Test report (local, Linux, PostGIS 16-3.4, Redis 7):**
  - `pnpm format:check`, `pnpm build`, `pnpm lint`, `pnpm typecheck`: pass.
  - Unit: shared 137, i18n 4, ui-tokens 2, geo 60, api 282, web 179, mobile 11 — all pass.
  - API integration (real PostGIS + Redis): 131 pass (30 new for 1b, incl. RBAC/IDOR, publish lock, rev numbers, Range download, signed URLs, and the `ftth_tiles` role: table reads denied, matching tile non-empty, other project empty).
  - Web e2e (Playwright, mock API): 10 pass (new: mapping → unit → save → build → review → publish).
  - CAD worker: ruff, ruff format, mypy --strict: pass; pytest 208 pass, 5 skipped (golden — drawings not in the repo); coverage 95 %.
  - Docker images: not built here (Docker Hub rate limit in the sandbox); checked by CI.
- **Golden run on the real drawings (one command, for someone who has them):**
  ```bash
  CAD_FIXTURES_DIR=/path/to/drawings workers/cad/scripts/golden.sh
  ```
  It needs Docker (or `TEST_DATABASE_URL`) and Node 22, installs the DWG converter if missing, imports every drawing named in `workers/cad/tests/golden/*.json`, and for Qalyub sector 1 builds a revision with `tests/golden/qalyub_sector1_mapping.json` (drawing unit `m` as a **test parameter** only) and prints routes, route metres, boxes, HHI, joints, EPSG, units conflict and seconds. Add `UPDATE_GOLDEN=1` once to record the route count, route metres and the new unreadable-text counts (left empty in the repo because the drawings were not available).
- **Not done:**
  - Golden run against the real Qalyub drawings (not in the repo).
  - Martin not run (image could not be pulled here); its config follows the docs and is untested. The SQL function and role were tested directly in PostGIS. Martin and the tiles host are not deployed on staging (steps in `docs/DEPLOY.md`).
  - No map preview on the mapping screen (MapLibre comes with Phase 2's CAD viewer); the web was tested against a mock API only (the API path was checked with curl, above).
  - Manual resolution of diff conflicts (choose another base feature) — conflicts are listed and must be acknowledged on publish.
  - Correcting the text of an unreadable label by hand.
  - Street-name texts (`tx`) are not drawn in the background tiles yet (curves and blocks only).
- **Known issues:**
  - `Deploy` workflow failed on every push to `main` ("node is not available" for the server SSH user); removed after 1b and replaced by the Docker-based `Deploy (SSH)` (ADR-022).
  - `design_features.attrs.texts` records the links found at build time; after the PM's review only box codes are recomputed (diff rows keep the build-time code).
  - API integration tests need a fresh database per run (a 1a test leaves memberships behind) — CI uses a fresh service database.
  - Revision `warnings` may contain `ROUTE_ZERO_LENGTH_SKIPPED`, which has no shared enum yet (not shown in the UI).
- **Approved 2026-11-05 (owner).** The acceptance drawing became Rabaa (ADR-034): golden run 4/4 on its UTM copies and the same numbers on staging (see "staging test" below). Still open outside the approval: the rest of ADR-032 (placement panel, control points incl. KML/KMZ, datum conversion), box type / splitter rule (no legend), un-ignoring a place.
- **Acceptance criteria met (original Qalyub wording, kept for history):** **not verified — needs the drawings.** Qalyub → ~25 routes (~3,700 m), 17 boxes, 6 HHI, 4 joints, UTM 36N in under a minute: the golden test asserts 17 boxes, 4 joints, 6 HHI, EPSG 32636 and < 60 s, and prints routes/metres, but it has not been run against the real files. From the 1a extraction, layer `N_DUC_CBL` has 28 polylines, 3 lines and 1 arc (32 curves, 3,782.53 drawing units), so the route count will likely be 32 rather than ~25 unless the technical office says some of them are not routes.

#### Phase 1b follow-up — reading cabinets, rings, shapes; drawing problems (ADR-032 part, ADR-033, ADR-034; issue #32)
The owner replaced Qalyub (known drawing problems) and the Darawish trial with **Rabaa** for the golden run.
- **Done (reading; screens follow in a second change):**
  - Feature types `cabinet` (role `main` | `sub`, required) and `ring`; rules may carry `kind` (e.g. `4 way`, `144`) and `status` (`new` | `existing`). Shared contract, Python mirror, migration `0010` (feature-type checks, `cad_curves` `HATCH`, `cad_inserts.centre`), i18n ar/en/fr, CAD palette colours.
  - Worker: hatches kept as their closed outer boundary; a block's position is the centre of what it draws (ADR-032; old files fall back to the insertion point); a point layer also takes its closed shapes, touching shapes = one symbol (`SHAPE_TOUCH_M` 0.05 m); revision `counts.groups` per type / kind / role / status with length per route kind.
  - Drawing problems in `design_revisions.warnings` with places (revision + drawing coordinates, nearest named item): `ROUTE_SPLIT`, `RING_LABEL_MISMATCH`, `WRONG_LAYER`, `LABEL_MISSING`, `LABEL_TYPE_MISMATCH` (error), `LABEL_LENGTH_MISSING` (info). Counting is by symbol; labels are paired one-to-one with symbols of their type.
  - Bug fixed (failing test first): a DWG whose layer true colour keeps LibreDWG's colour-method byte (negative 32-bit value) failed the whole import on `cad_layers.true_color`; the RGB part is kept now. The original Rabaa DWG hit it.
  - Mobile: As-Built "insert symbol" stays on box / hhi / joint / mh (cabinets and rings come from the drawing until the owner decides).
- **Golden run (Rabaa, 2026-11-04, this machine, Docker PostGIS):** `CAD_FIXTURES_DIR=<copies> uv run pytest tests/test_golden.py -k rabaa` → 4 passed. Corrected copy: 3 main + 81 sub cabinets, 50 new + 15 existing handholes, 24 joint 144, 13 joint 36, duct 4 way 23,094.401 m (77), duct 2 way 11,270.702 m (113), no `WRONG_LAYER` / `LABEL_TYPE_MISMATCH`; import 12 s + build 2.4 s. Original DWG: the problems found with the owner at their places — 9 `WRONG_LAYER` (8 sub cabinets on `Sap`, 1 label on the joint-36 layer), 3 `LABEL_TYPE_MISMATCH` (`JONT 36` labelled "Joint 144"), the unlabelled joint 144 among 7 `LABEL_MISSING`; import 16 s + build 2.4 s. Both: 53 `LABEL_LENGTH_MISSING` (cable labels without length; 44 was a miscount in chat). **2026-11-05:** the drawing is now placed in UTM 36N by cabinet 1-7's KMZ point (see ADR-034) and the golden run uses UTM copies (`rabaa_*_utm.dxf`); counts and lengths are unchanged; `ROUTE_SPLIT` is 59 in both after two fixes found by the staging test: each split place has its own id (a line broken at both ends gave two places one id, so one Ignore hid both), and route ends are matched by distance, not by grid cell (ends a few mm apart across a cell line were missed: 57 was an undercount, and the count changed with the drawing's position).
- **Test report:** worker ruff, format, mypy (linux platform): pass; pytest 284 passed (8 converter tests deselected on Windows: fake node script) + golden 4 passed; shared 176, api 407, web 300, mobile 99, i18n, ui-tokens, sync, geo: pass (two web/mobile UI tests timed out once on this machine and passed alone); typecheck and lint: 13/13.
- **Not done:** mapping screen (cabinet role, ring, status, kind), problems list with Ignore on the user's responsibility (who/when), API exposure of `counts.groups` / problems; rest of ADR-032 (no unit picker, placement panel, control points, datum conversion); plan/roadmap still say "17 صندوق" for Qalyub (ADR-033: cabinets) — wording change waits for the owner.
- **Open (owner):** box type / splitter count (no legend); review the 57 split routes and 14 unlabelled symbols in the corrected copy (13 sub cabinets without "xx SP", 1 joint 36). **Decided 2026-11-04:** supervisors may not add cabinets or rings on site (the As-Built list stays box / hhi / joint / mh).

#### Phase 1b follow-up, screens (PR 2; ADR-033, ADR-034)
- **Done:**
  - Mapping screen: a rule to a feature type gets new / existing and a free kind (e.g. `4 way`, `144`); a cabinet rule needs main or sub — no default, Save stays off and names the rows until chosen.
  - Revision page: "Drawing problems" section — each problem with its severity (icon + word), explanation, and places (drawing coordinates with the `ZOOM C x,y` to type in AutoCAD, layer, the layer it belongs on, label, nearest item). A user with `design:write` on a draft ignores a place only after confirming it is on their own responsibility; the place then shows "ignored on the user's responsibility" with the time. Summary shows the totals by type / role / kind / status with duct lengths.
  - API: `GET …/design-revisions/:id/problems`, `POST …/problems/ignore` (`acceptResponsibility: true` required; draft only; only places the worker listed; idempotent); migration `0011` (`drawing_problem_ignores`, who / when, frozen with the revision); event `design_revision.problem_ignored`.
  - i18n ar/en/fr.
- **Test report:** shared and API unit tests (problems list, ignore once with one event, refused for unknown place / other project / published revision), API integration test (supervisor 403, missing consent 400, unknown place 404, PM 200 + event) — runs on CI (needs Linux paths); web: mapping form (attributes, missing role), editor (role required then saved), problems section (places, ignore after consent, none); typecheck and lint 13/13.
- **Not done:** un-ignoring a place; the rest of ADR-032 (unit picker removal, placement panel, control points, datum conversion).

#### Phase 1b — staging test with the real Rabaa drawing (2026-11-05, owner present)
- **Staging** `6fd70fb` (PRs #35–#38), project `test`, user Administrator. The Rabaa UTM copy (`… - UTM.dxf`, 9.2 MB) was uploaded through the web page, mapped like the golden run (EPSG 32636, metres, the same rules) and built.
- **Result = golden run, exactly:** 65 layers / 175 blocks / 1,038 texts / 23,083 curves; 3 main + 81 sub cabinets; 50 new + 15 existing handholes; joint 144 = 21, joint 36 = 16; duct 2 way 113 · 11,270.702 m, 4 way 77 · 23,094.401 m; problems 59 split routes, 9 wrong layer, 7 without label, 3 symbol / label disagree (error, at the three `JONT 36` places in UTM), 53 cable labels without length.
- **Ignore:** one place ignored after the responsibility confirmation → "1 of 59", time recorded, kept after reload.
- **Bugs found by this test and fixed (failing test first):** a line broken at both ends gave two split places one id, so one Ignore hid both (#37); route ends across a grid line were missed, 57 instead of 59 and position-dependent (#37); the file extents used a block's base point (153 Rabaa symbols have it millions of metres away), so the extents spanned ~10,000 km and the CRS detection could not see UTM (this change; Rabaa now E 472,044–480,870 / N 3,423,825–3,431,875, detected as UTM 36N matching the project).
- The earlier DWG draft of the same test (local coordinates) was discarded with the owner's approval; the project keeps both files.

#### Placement inside the program — PR 1: core (ADR-035; issue #27; branch `feat/placement-core`)
- **Done:**
  - Contracts (`@ftth/shared`): `PlacementSchema` (source CRS project | Egypt Red Belt, up to 50 control points from typed / KML / GPS with drawing x/y and Lat/Lon, fit scale with two points, hand adjustment dx / dy / rotation / scale about a pivot); `placement` on the mapping input, the mapping and the revision detail; CRS detection kind `egypt_red_belt` (reason `EGYPT_RED_BELT_RANGE`) and `suggestedSourceCrs`.
  - Solver in `@ftth/geo` (`solvePlacement`) and its Python mirror (`cad_worker/domain/placement.py`), same test values: 1 point = shift, 2 points = rotation (scale only when asked), 3+ = least squares with scale; residual per point, outliers flagged, scale change above 0.1 % warned. Red Belt with the general parameters (−130, +110, −13).
  - Migration `0012`: `placement` jsonb on `cad_mappings` and `design_revisions`, frozen with the other revision inputs (trigger updated). API saves it on the mapping, freezes it on the revision, returns it; a rules save from the web keeps the saved placement.
  - Worker: the build places routes, symbols, shapes, texts, links and problem places with the placement (problems keep their drawing x/y); tiles run `ST_Transform` (Red Belt) then `ST_Affine` in PostGIS; an invalid placement fails the revision with `MAPPING_INVALID`. Red Belt detected only when its conversion lands in Egypt and in the project's zone (Red Belt values also read as UTM near latitude 8-12°).
- **Test report:** geo 72, shared 177, API unit 411, web 308; worker 304 (PostGIS included). Golden: Rabaa from the owner's **local** file with cabinet 1-7's KMZ point only = the UTM golden run (counts, lengths, problems, places in UTM). PostGIS: the same drawing written in Red Belt lands within 0.01 m of the UTM one, tiles included; a 90° hand turn moves features and tiles together. Typecheck and lint clean.
- **Not done:** Screens (PR 2: placement panel, KML / KMZ, MapLibre + OpenStreetMap preview with Move / Rotate / Scale, unit picker removal); supervisor GPS proposals (PR 3). API integration tests run on CI only (Windows paths).

#### Placement inside the program — PR 2: screens (ADR-035; branch `feat/placement-screens`, on top of PR 1)
- **Done:**
  - API `GET /projects/:p/cad-files/:f/mapping/placement-drawing` (`cad_files:read`): the point items and route lines of the newest built revision of the file **in drawing units**, from the extracted entities (insert / text position, centre of a shape group: the same place the build starts from). Each item lists the short texts written around it (each text goes to its nearest item within 80 m; a hint for finding and matching only, never stored): Rabaa's cabinet 1-7 has its name on another layer 33 m away. Lines are simplified (0.5 m) and capped at 5000.
  - Web mapping screen: the drawing-unit picker is gone (always metres; `$INSUNITS` shown as information; a mapping saved with another unit keeps it). New **placement panel**: source CRS (Red Belt preselected on a first visit when detection suggests it), control points from a drawing item (or typed drawing X / Y) + typed Lat/Lon, or from a **KML / KMZ** (Point placemarks; a placemark whose name equals an item's code or a text around it is matched for the user, ambiguous names are not); each point shows its error in metres and an outlier mark, can be left out or removed; "fit scale with two points"; points used, scale, rotation, scale warning (> 0.1 %). Solved in the browser with the same `@ftth/geo` solver the build mirrors.
  - **Map preview** (MapLibre 6.15, OpenStreetMap tiles, base maps kept as a list for satellite later): routes, items, control points at their Lat/Lon and where the drawing puts them, error lines; **Move / Rotate / Scale** by dragging on the map or typing dx / dy / rotation / scale (rotation and scale about the drawing's centre, composed on top of the earlier hand adjustment, one pivot kept). Falls back to a notice without WebGL.
  - The placement is saved with the mapping (Save) and frozen on the next revision (PR 1). ar / en / fr strings.
- **Test report:** shared 177, geo 72, API unit 413, web 327 (new: KML / KMZ reading, name matching, tool maths against the solver, preview, the editor flows: typed point saved with the mapping, invalid Lat/Lon, KML match "Cab 1-7" ↔ cabinet, Red Belt preselected, read-only). API integration (PostGIS + Redis, run locally with the storage-path check relaxed for Windows, not committed): 33/33 in `design-revisions.int-spec.ts`, incl. the new endpoint (empty before a build, drawing units, shape-group centre, names within 80 m, simplification, roles, other project 404). Worker unchanged (304). Lint, typecheck, web build clean.
- **Tried in the real app** (local Docker stack: PostGIS, API, worker, web; dev seed PM account signed in by the owner): Rabaa's **local** drawing uploaded, mapped with the golden rules (no placement), built; on the mapping screen cabinet #16993 is listed with "22U · 1-7 · …", its KMZ Lat/Lon typed → error 0.00 m; the map (OpenStreetMap) shows the whole network on Bir Qatia's streets; a typed 100 m east shift moves the drawing and draws the error line; "remove hand adjustment" brings it back. Nothing was saved. Fixed on the way (each with a test where it is code): items now use an insert's **drawn centre** like the worker (141 of 186 were at their insertion points, millions of metres away); the names query took 20-50 s (now 0.1 s); MapLibre's worker is served from `/public` (bundling broke its URL; `scripts/copy-map-worker.mjs` before dev / build); the map fits again when control points change; the item list no longer sticks to "typed by hand" when items arrive after the form; the dev compose sets `APP_ORIGIN` for the web container (login was refused behind Docker).
- **Not done:** supervisor GPS proposals (PR 3). Satellite base maps (owner's choice later). The table's error column is the error of the points' fit; a hand adjustment is seen on the map (error lines), not in that column. Drag tools (Move / Rotate / Scale by mouse) were not exercised by hand in the browser; their maths are unit-tested and the typed fields were tried. Two web tests outside this work (`create-work-order.spec.tsx`, `contracts-admin.spec.tsx`) time out under load locally when every package runs at once; all 327 pass when the web tests run alone.

#### Placement — PR 3: items from the file and supervisor GPS proposals (ADR-037; PR #46, fix PR #47)
- **Owner decisions 2026-11-08:** placement items without a build; GPS point only for cabinet / hhi / mh / joint / box; ±5 m accuracy limit (phone and server); photo optional; any supervisor of the project, any zone (revisit with zone boundaries); accepting adds a `gps` control point and never builds (the PM presses «ابني»); several accepted points on one item → the last counts, history kept.
- **Done:**
  - Contracts: `PlacementDrawing.mappingVersion` (replaces `revisionId`); `gps-proposal.schemas.ts`; sync op `placement_point.propose`, rejection codes `FEATURE_TYPE_NOT_ALLOWED`, `GPS_ACCURACY_TOO_LOW`; `gps_proposal.*` events.
  - API: placement items classified in PostGIS from the saved mapping rules and the extracted rows, like the build (block before layer, text rules, touching shapes within 0.05 m, smallest handle); migration `0014_gps_proposals.sql` (append-only proposals, one decision, `execution_photos` belong to an update or a proposal); sync op idempotent with no zone check; PM routes list / photo / accept / reject (`cad_files:write`), accept locks file → mapping, checks the version, replaces earlier GPS points of the item, saves a new mapping version and builds nothing.
  - Web: placement list asks to save the rules first instead of building; GPS proposals panel on the mapping screen (photo when uploaded, accuracy, accept, reject with a reason, 409 messages); GPS points labelled in the control-point list.
  - Mobile: «ابعت نقطتي» on point items of the published drawing; live accuracy, send blocked above ±5 m with a hint; optional watermarked photo and note; outbox op; «في الانتظار» lists proposals with reasons.
  - Security review: no High. Fixed: list and photo for PMs only (M1), list capped at 200 newest (M2), accept refuses a file being re-extracted (L1), over-long handle / code no longer breaks sync (L2). Noted: a push answer shows whether a feature id exists in the project (L3, acceptable with "any zone").
- **Tests:** shared 188, sync 20, mobile 112, web and API unit suites green; API integration tests (24 new) need Linux paths and run on CI.
- **Staging test (2026-11-08, `8f0a7e7`):** Rabaa's placement items are listed from the uploaded file with no build: 84 cabinets, 65 handholes, 37 joints (same as the build), 190 route lines; cabinet #16993 (1-7) at the same drawn centre as the saved KMZ point (7284.286, 4091.719; error 0.00 m). The mapping screen shows the «نقاط GPS من المشرفين» panel (empty). Found and fixed: the web proxy did not expose `gps-proposals` (404); PR #47 adds it, test first.
- **Not done:** the GPS point on a real phone (needs the app installed and a **published** drawing; Rabaa's draft 1baed379 is not published). Proposal marker on the placement map not added. Codes of items are not known before a build (nearby texts still match KMZ names).

#### Drawing errors and publish gate — part 1 of 3 (ADR-038; branch `feat/drawing-fix-cycle`)
- **Owner decisions 2026-11-08:** every drawing problem is an error and blocks publishing; Ignore is withdrawn; the upload is accepted with an error report; errors are fixed on the program page or in AutoCAD (cycle: report → fix on the page → export DXF with fixes and `ERRORS` layer → fix in AutoCAD → upload as a new version → repeat); publish only when coordinates are right (ADR-032 / ADR-035), errors are zero and open items are acknowledged.
- **Done (part 1):** API publish gate (`CRS_UNKNOWN`, `PLACEMENT_MISSING`, `PROBLEMS_OPEN`, then `OPEN_ITEMS`) with one rule set shared by `GET …/publish-readiness`; Ignore route and reads removed (table and history kept); problems list returns `total`. Web: error report with type, description, required fix and every place; publish checklist ✅ / ❌ with the button locked until the first three checks pass, links to the mapping screen for coordinates.
- **Tests:** API unit 472, web 413 (one spec times out under full load, passes alone), shared 188, i18n; API integration tests run on CI.
- **Not done:** part 2 (fix tools on the page, applied at build) and part 3 (DXF export with fixes, upload as new version). Until part 2 lands, a drawing with problems cannot be published (intended). Point 1-ب (un-ignore) dropped.

#### Drawing errors — part 2 of 3: fix tools on the program page (ADR-038; branch `feat/drawing-corrections`)
- **Done:**
  - Contracts: `drawing-corrections.schemas.ts` (`move_layer`, `set_text`, `add_text`, `add_item`, `merge_routes`; frozen list; rebuild request), events `drawing_correction.added/withdrawn`.
  - Migration `0015_drawing_corrections.sql`: append-only `cad_file_corrections` (one withdraw allowed), `design_revisions.corrections` frozen with the other build inputs.
  - API: list / add / withdraw corrections on a CAD file (`design:write` to change), handles checked against the file's rows, cap 5000 in force and 20000 rows in all; corrections frozen on revision create; `POST …/design-revisions/:r/rebuild` discards the draft and builds again in one step.
  - Worker: applies the frozen corrections to the drawing rows before classification and checks (route pieces chained end to end; any correction that cannot be applied fails the revision with its id); background tiles still show the raw drawing.
  - Web: a fix tool per problem place (move to suggested layer, type a label, edit a label or place an item, type the length, merge route pieces), «fixed — disappears after rebuild», corrections panel with withdraw, «طبّق التصليحات وابنِ من جديد».
  - Security review: no High. Fixed: default label height no longer quadratic (M1), total rows cap (M2), coordinate bound and no control characters (L3, L4). Open to the owner: moving an item to a layer without a rule removes it before the checks (audited, but it can hide an error).
- **Tests:** shared, API unit (incl. caps), web, worker 124 touched tests on real PostGIS (incl. 5000 labels on 100 000 texts < 2 s); API integration tests on CI.
- **Not done:** part 3 (DXF export with corrections and `ERRORS`, upload as a new version); the Rabaa fix on staging after merge.

#### «عارض الرسومات» — the drawing viewer canvas (ADR-039; branch `feat/drawing-viewer`)
- **Owner 2026-11-09:** a canvas at the top of the design revision page, for every drawing: the drawing as drawn (blocks with their shapes, lines, texts, colours, layers on / off, zoom / pan); «اعرض الموضع على الرسمة» beside every problem place; fixing on the drawing with the ADR-038 tools; immediate preview after saving. Belongs to Phase 1 (drawing upload) and to later phases that need it.
- **Done:** contracts `drawing-view.schemas.ts` and job `cad.render_view`; migrations `0016` (view columns) and `0017` (`view_queued_at`); worker render job (ezdxf flatten per top-level handle, child process with time and memory limits, per-job key, caps on vertices, texts, parts and uncompressed size); API view status / request (rate-limited, stale requeue) / gzip content; web canvas viewer (no new dependency), layer panel, problem marks, show place, fix popover, client-side preview; proxy drops a stale `content-length` for decoded gzip bodies.
- **Security review:** no High; M1 (worker exhaustion), L1–L5 and the event-size note fixed.
- **Tests:** shared, API unit, web unit and Playwright `work-orders-cad`, worker unit (bombs, caps, child process); DB tests on CI. Palm Plaza view: 4 s, 309 KB gzip.
- **Not done:** trial on staging with Rabaa by the owner (Rabaa stays at 131 errors until he fixes it by hand); performance on a real browser not measured yet.

#### General and Secondary drawings — part A, structure (ADR-040; branch `feat/general-secondary-drawings`)
- **Owner 2026-11-11:** every work order has one General (رئيسي) and one Secondary (ثانوي); both go through the normal processing and are published together; the supervisor picks the drawing (part I). The owner explained both Al-Fath (Rabaa) drawings screenshot by screenshot; all reading rules, checks and quantities are recorded in ADR-040 (parts B–H not built).
- **Done (part A):** contracts `drawing-kind.schemas.ts` (kind, upload query, `KIND_EXISTS`), `drawingKind` / `supersededAt` / `supersededById` on CAD files, `drawingKind` on revisions, pair publishing (`OTHER_DRAWING_MISSING`, blockers per drawing, `other_drawing` check); migration `0018` (kind on files and revisions, immutable; superseded pair; one open revision per kind; `rev_no` unique per kind; guard trigger freezes the kind); API upload with `?kind&newVersion` under a project lock, supersede, `NOT_CURRENT_VERSION`, per-kind open / base revision, pair publish with the same `revNo`, readiness with the other drawing; sync bundle and As-Built read the General until part I; web kind choice on upload, «ده نسخة جديدة من الجينيرال؟» confirm, list split General / Secondary with «نسخة قديمة», kind badge on revisions, fifth checklist row, ar/en/fr.
- **Tests (local, 2026-11-11):** build, typecheck, lint, format: pass. Unit: shared 193, API 526, web 524, i18n 4 (all 13 tasks pass). Web e2e (mock API): 20. API integration (real PostGIS, Windows run): 354 pass, 1 fail (`sync.int-spec` photo upload `ECONNRESET`, not related; to confirm on CI/Linux); new `drawing-kinds.int-spec.ts` 21.
- **Security review:** no High. M1 (a draft of a replaced file could still be published) fixed with the owner's choice: accepting a new version discards the open revision of that kind in the same upload. L1 (sync writes only on the General until part I), L2 (a file is superseded only by one of the same kind, trigger), L3 (KIND_EXISTS checked before storing the file) fixed. After the fixes: API unit 531, API integration 356 pass + the same unrelated `ECONNRESET`.
- **Merged:** PR #53 (541c348), live on staging.
- **Follow-up (owner 2026-11-11, branch `fix/hide-old-drawing-versions`):** older versions are not shown («النسخ القديمة ماتتشافش»; they stay in the system as history, not deleted). The file list returns current files only (an old file stays readable by id). Migration `0019` fixes files uploaded before ADR-040: per project and kind, the file of the open revision (else of the latest revision, else the newest) stays current, the others become older versions — on staging the Rabaa project keeps «جنرال رابعة معدل بعد اضافة الفتح.dwg» and hides the UTM copy and Palm Plaza.
- **Note:** existing projects keep their files and revisions as General; publishing now needs a Secondary draft too (Rabaa on staging cannot be published until its Secondary is uploaded and fixed).
- **Not done:** parts B–I of ADR-040; supervisor choice (part I).

#### Reading the General and the Secondary by meaning — parts B, C, F (ADR-041; branch `feat/drawing-reading-rules`)
- **Done:** contracts `text-roles.ts` (text roles on layer rules, bundle ways, `zone` target, roles per drawing kind, readers), `feature-reading.schemas.ts` (readings on features, reading totals), ten new problem codes (`CABLE_SLACK_TOO_LONG` is a warning, the rest block), blocking by code, check `cabinets_match` / blocker `CABINETS_MISMATCH`; migration `0020` (correction problem codes). Worker: role linking (20 text heights, one-to-one), box = cabinet/number, handhole number and type, cabinet name / type / box count, bundles by ways with written lengths, cable labels paired through their bundle label, connectors per 1way junction, spares and end caps, zones, the new checks, totals in `counts.reading`; legacy mode byte-identical. API: mapping kind validation (422 `ROLE_NOT_FOR_KIND` / `ZONE_NOT_FOR_KIND`), blocking totals with `warningTotal`, cabinets comparison in readiness and publish. Web: «معنى النصوص» per layer, «عدد المخارج», zone target (Secondary), messages from params, warnings apart, checklist row for the cabinets, reading summary; ar/en/fr.
- **Al-Fath (local fixtures):** Secondary 197 boxes (each cabinet's «nB» matches), 13 label type errors, 187 connectors, 374 end caps; General 7 handholes (3 HH-I, 4 DH), CH01 written not drawn, 4 «Joint 144» errors (3 type + 1 wrong layer), 1 warning 450 / 670, SP 48 = 144 − 8 × 12 once moved to the label layer.
- **Tests (local, 2026-11-11):** build, typecheck, lint, format: pass. Unit: shared 221, API 541, web 599, worker 495 (+ Al-Fath golden). Web e2e 20. API integration: new `drawing-reading.int-spec.ts` 13 pass (Windows harness; full run on CI).
- **Security review:** no High. M1 (regex backtracking on crafted texts) fixed in TS and Python (`\s*(?:-\s*)?`, role texts over 64 characters unread); M2 (worker CPU / memory on crafted drawings) fixed — role link radius capped at 250 m, 16 nearest candidates per text, cable pairing and zones without all-pairs loops, prefix sums for spare cores; M3 (a malformed problem entry hidden from the publish gate) fixed — totals fail closed, values read from texts are bounded; L1–L3 fixed (bounded lengths, per-name cabinet counts, `js_trim`). After the fixes: shared 237, API 545, web 599, worker 511 (+ synthetic load tests); Al-Fath golden unchanged.
- **Merged:** PR #55 (7d767c7), live on staging. Staging trial on the Rabaa project (Al-Fath files): General draft 8 errors + 1 warning, Secondary 15 errors, cabinets 8 = 8 ✓ (no corrections added).
- **Owner answers (2026-11-11, branch `feat/reading-owner-answers`):** anything unclear is an error. Sub cabinets only compared; unknown handhole type spellings confirmed by the PM («تأكيد النوع», saved as `handholeTypeAliases`, per drawing); route without bundle label / segment without cable label, cabinet without «nB» (with a suggested count), box without cable type or length = LABEL_MISSING; spare cores per main cable; new codes BOX_CABINET_UNKNOWN, CABINET_NAME_DUPLICATE, CONNECTOR_SIZE_MISSING; «09» = «9» duplicate. Migration `0021`. Tests: shared 239, API 545 (+ integration 17 in drawing-reading), web 611, worker 534 (+ Al-Fath golden re-pinned: Secondary +4, General +7 LABEL_MISSING). Security review: no High; M1/M2 (route-network building could be made quadratic by a crafted drawing) fixed with node vertices, 16 nearest per end/node, chunked queries, a pair budget and fail-closed SPARE_CORES_MISMATCH past the caps; L1 (alias saved on the text's own layer) and L2 (bounded params) fixed. After: shared 240, web 613, worker 539 (+ load tests), Al-Fath golden unchanged.

#### The General's pipes question and trench marks; Secondary placement from the General — parts D and G (ADR-042; branch `feat/general-pipes-and-secondary-placement`)
- **Done:** contracts `installation.schemas.ts` (answer `pull_only` / `has_trench`, trench marks = route piece + written length, `evaluateInstallation`, totals for part H) and `secondary-placement.schemas.ts` (control points from the General's sub cabinets by name, source `general_cabinet`, unmatched lists, refusals); migration `0022` (append-only answers and marks, General files only, withdraw once, caps; `design_revisions.installation` frozen like the corrections). API: installation routes, freeze on create / rebuild, blocking `installation` check (`INSTALLATION_UNCLEAR` after the drawing problems, before the cabinets check; always ok on a Secondary), suggestion route converting the General's cabinet anchors to WGS 84 (`@ftth/geo`), `general_cabinet` points refused on a General. Worker: `attrs.drawingAt` (drawn centre in drawing units) on every point feature. Web: the question card on the General, «حفر جديد» on the drawing canvas (route + length, marks list with withdraw, rebuild notice), checklist row, «من كبائن الرئيسي» on the Secondary's placement panel; ar/en/fr.
- **Owner open points kept at the cautious default:** a new General version asks the question again; Σ marks on a route ≤ its written length; route + length (no position along the route); a changed General placement only warns on the Secondary panel; suggested points are saved only when the PM saves; sub cabinets only.
- **Tests (local, 2026-11-12):** build, typecheck, lint, format: pass. Unit: shared 271, API 577, web 712, worker 541 (+ Al-Fath). Web e2e 20. API integration: new `installation.int-spec.ts` 26 (Windows run; full run on CI).

#### Box type by the drawn shape — part E (ADR-043; branch `feat/box-type-by-shape`)
- **Owner 2026-11-12:** the type of each box shape is a **line of the project's work order** (option أ), chosen per drawing; anything unclear blocks publishing.
- **Done:** worker shape signature per box symbol (geometry, not block name; rotation / uniform scale removed, mirroring kept) with bounded previews (`cad_inserts.shape_signature`, `cad_file_shapes`), gallery per revision (`design_revisions.box_shapes`), `reading.shape` / `boxType` on boxes, As-Built DXF text per typed box (layer `BOX_TYPE`); API append-only choices (`cad_file_box_type_choices`, Secondary only, line of the same project), frozen with a line snapshot on create / rebuild (`design_revisions.box_types`), check `box_types` and blocker `BOX_TYPES_UNCLEAR`, work-orders lines port; web «أنواع البوكسات» (shape cards with picture, count, line picker, previous-version choices, rebuild notice), checklist row, labels on the drawing viewer; ar/en/fr. Migration `0023`.
- **Al-Fath:** Secondary 197 boxes = 1 shape × 197.
- **Owner open points (cautious defaults):** colour not part of the shape; label = line code + description; any work-order line; previous choices applied only on click; line deleted after publishing → part H; General boxes not typed.
- **Tests (local, 2026-11-12):** build, typecheck, lint, format: pass; unit 13 tasks (shared 294, API 598, web 746), worker 558 (+ PG on the real migrations, Al-Fath). API integration `box-types.int-spec.ts` 16 (Windows; full run on CI).
- **Security review (Opus) — fixed:** M1 the symbol explosion has a budget (20,000 entities per symbol, 20,000,000 per drawing, 1,000 texts per symbol, shared by shape and drawn centre; a symbol past it gets no shape, its insertion point is its position, and the import log counts it); M2 the shape cache holds signatures only (10k LRU, scales rounded to 6 significant digits) and a preview is made once per new signature; L1 preview texts and block names cut by UTF-16 length. Timings: a hostile nested block went from minutes / never ending to under 1 s; 20k jittered inserts 36 MB peak.
- **Owner 2026-11-12 (review L3):** a Secondary mapped without text roles (legacy reading) is an **error that blocks publishing**: issue `READING_ROLES_MISSING` (first in the box-types issues) → `box_types` check, the General's `other_drawing` and `BOX_TYPES_UNCLEAR` at publish. ar/en/fr message: set the layer text meanings on the mapping screen and rebuild.
- **Follow-up (not done):** boxes whose symbol was too complex are counted in `boxesWithoutShape` (they still block publishing, correct) but the message says «reprocess the file» instead of «the symbol is too complex»; telling them apart needs a file warning code or an insert column. Worker extraction is not yet in a child process with a time / memory limit (the budgets bound it meanwhile).
- **Tests after the review (local, 2026-11-12):** build, typecheck, lint, format: pass; unit all packages pass (shared 295, API 599, web 747, i18n 4); worker ruff, mypy strict, pytest 564 pass / 14 skipped (13 goldens without their drawings, 1 Linux-only). API integration on the touched specs 187 pass, 6 fail on Windows storage paths only (full run on CI, Linux).

#### Work-order import from any real file (ADR-044; branch `feat/work-order-import-contract-reference`)
- **Why:** the owner's El Fath work order (160 items, codes / quantities / prices matching contract 232-2022-4-4) failed the import with 142 error rows (shorter descriptions, headings without a unit, price formulas without a saved result, no work-type column, float-noise quantities, totals rows).
- **Owner 2026-11-12:** only the code and the quantity are taken from the file, everything else from the contract; differences → warning; quantity 0 → line with 0; empty quantity → skipped with a warning (unchanged); contract headings and rows without a code → skipped silently; > 4 decimals → rounded half-up, no warning; still errors: not in contract, above the contract, repeated code, unreadable quantity.
- **Done:** shared `WORK_ORDER_REQUIRED_IMPORT_FIELDS`, `WorkOrderConfirmedColumnMappingSchema`, `CONTRACT_MISMATCH` warning, `skippedCount`; API `workOrder` parser profile, contract heading codes, contract price × quantity; web wizard requires code + quantity, contract differences as warnings, skipped rows / count; ar/en/fr. Contract and contractor imports unchanged.
- **Tests (local, 2026-11-12):** build, typecheck, lint, format, all unit tests pass (API 610, web 754); API integration work-orders + contracts + contractors 88 pass (with a local-only Windows `STORAGE_FS_ROOT` workaround, not committed); web e2e import specs 7 pass.
- **Staging preview of the real El Fath file after #59:** 142 → 3 error rows (64 skipped, 46 description warnings, 11 empty-quantity warnings, total 2,000,900.346695). The 3 were headings of the file only (`2-14`, `3`, `4-1`, not in the contract, quantity 0) → owner: skip silently (ADR-044 rule 10, branch `fix/work-order-import-file-headings`).
- **Not done:** header auto-detection still needs 3 matching headers (a file with only code + quantity headers needs the header row chosen by hand); the real El Fath file is to be previewed on staging after deploy.
- **Staging (2026-11-12, owner «نفذ»):** contract 232-2022-4-4 «عقد التجربه -SAB» (client SAB-TEST, EGP, 160 items, 236,701,830.984) imported and approved; project «سنترال الفتح» (EPSG 32636) created on it; work order not yet imported.

### Phase 3 — Supervisor app (offline) — started before Phase 2 (ADR-023)
Started 2026-10-30 at the owner's request, before Phase 2 (contract, BOQ, `type_rules`, zones UI), which was not built. Phase 1b is still awaiting approval; neither 1b nor 2 is marked approved here. Contracts: `docs/phase-3-contracts.md`. ADRs: 023 (order of phases), 024 (sync design), 025 (on-device encryption). Migration `0006`.
- **Done:**
  - **Contracts** (`packages/shared/src/execution`): operation `execution_update.record` with `clientOpId`, push/pull/bundle/photo-upload schemas, rejection codes, QC flags; permissions `execution:read` / `execution:write` (assumption below).
  - **API** (`execution` module): `POST sync/push` (idempotent by `clientOpId` + payload hash, one transaction per operation, per-project advisory lock so the pull cursor never skips a commit), `GET sync/bootstrap` (latest published revision's features in the caller's zones, in project-CRS metres; work-order items without prices; Phase 2 capabilities marked unavailable), `GET sync/changes` (server cursor), `GET/PUT sync/photos/:photoId` (resumable upload: offset check, ≤ 1 MiB chunks, sha256 + JPEG check, write-once storage key). Tables are append-only by trigger; only review fields of an update may change (Phase 5). Deleting a work-order item with recorded execution now answers 409 instead of 500.
  - **Conflict rules (ADR-024):** updates from several devices on the same feature add up; the server rejects only integrity/security problems and otherwise attaches flags for QC (`ITEM_OVERRUN`, `GPS_FAR`, `GPS_MISSING`, `CLOCK_AHEAD`, `CLOCK_BEHIND`, `REVISION_OUTDATED`, `FEATURE_REMOVED`). Ordering uses the server only.
  - **`@ftth/sync`** (new package, pure TS): sync engine (push in batches → resumable photo upload → pull), HTTP transport, backoff (2 s → 5 min, jitter), in-memory reference store.
  - **Mobile:** WatermelonDB outbox (`outbox_ops`, `local_photos`, `remote_updates`, `key_values`, all per user and project); sync scheduler (backoff, one token refresh on 401, stop on 403; triggers on save, network back, app in front); CAD screen (vector drawing of the network features in project CRS, pan / pinch-zoom with rotation locked, crosshair pick, E/N, layers, day/night palettes checked for WCAG AA contrast, feature card); the 6-step update tool (activity › work items › materials › label & location › photos › review) with stepper buttons, progress bar, back on every step, GPS-distance and overrun warnings that must be acknowledged, mandatory photos; camera pipeline (≤ 1600 px, watermark burnt in: feature, time, GPS, author; JPEG 80 %; sha256 of the stored bytes); «في الانتظار» screen with sync state, rejection reasons and QC status pulled from the server. ar/en/fr strings.
  - **Suggested quantity:** behind `ExecutionCapabilities` (API) / `settings.suggestedQuantity` (bundle); the only implementation answers `unavailable` until Phase 2 `type_rules` exist. Nothing is guessed.
  - **Zones:** read from the Phase 0 `zones` / `assignments` tables. Until Phase 2 assigns features to zones, a feature is in a zone when its design geometry intersects the zone polygon; a zone without a polygon contains nothing (fail closed). Zone polygons in the tests are **test data only** (`apps/api/test/support/execution-fixtures.ts`); the dev seed is unchanged.
- **Test report (local, Linux, PostGIS 16 + Redis 7, Node 22):**
  - `pnpm format:check`, `pnpm build`, `pnpm lint`, `pnpm typecheck`: pass.
  - Unit: shared 147, i18n 4, ui-tokens 3, geo 60, sync 19 (coverage ≥ 90 % lines), api 300, web 179, mobile 50 (Jest, incl. WatermelonDB on the LokiJS adapter and the full field flow on the real components against a fake API).
  - API integration (real PostGIS + Redis): 167 pass (32 new: idempotency incl. 10 concurrent resends, reused ids, zone scope/IDOR, RBAC, flags, immutability, bootstrap, cursor paging, resumable upload incl. checksum failure and non-JPEG, plus the security-review cases: mixed roles, upper-case UUIDs, old revision, rate limits, lock timeout, upload cap and idle sweep).
  - **Sync tests with the real engine over HTTP against the real API** (`apps/api/test/sync-devices.int-spec.ts`): 20 updates in airplane mode then online → exactly 20 updates and 20 stored photos; 3 devices on the same box with 20 % lost requests and 25 % lost responses → 30 updates once each, quantities added exactly, every device sees all 30; device clocks +3 days and 1970 → accepted, flagged, ordered by the server; network cut in the middle of a photo upload → resumed from the server offset, byte-identical file.
- **Acceptance criterion** ("20 updates in airplane mode sync with no duplicates"): **simulated only** — the airplane mode is a simulated network in front of the real sync engine and the real API/PostGIS. **Not run on a real Android device or emulator**; the dev client was not built (no device/emulator in the build sandbox).
- **Security review (Opus, sync endpoints and photo upload)** — all high and medium findings fixed in this phase (with tests):
  - H1: a user with a read-only project-wide role (qc) plus a zone-scoped supervisor role could write in every zone → the write scope now comes only from assignments whose role grants `execution:write`.
  - H2: the device outbox was not tied to a user, so on a shared phone the next user's token would send the previous user's updates → outbox, photos, pulled updates, cursor and cached bundle are kept per user.
  - L5 (UUID case), L6 (photo-id race across projects → 500), L8 (older revision used to reach a feature now outside the zone), L12 (Android backups off, release builds require https).
  - M3: unfinished uploads are capped per user (64 MiB, the last chunk of an upload always accepted) and an hourly sweep discards uploads idle for 24 h (the device restarts them); new column `execution_photos.last_chunk_at`.
  - M4: per-user rate limits on the sync routes (120/min push, changes, bootstrap; 600/min photo requests; 429 with `Retry-After`) and a 5 s timeout on the project lock (429 instead of waiting). All values are environment settings (`SYNC_*`) the owner may tune. The limiter is in memory, like the auth limiter: one API instance only (Phase 7 if the API is scaled out).
  - **Documented, not changed:** completing a photo reads its ≤ 8 MiB into memory once. Info: Phase 5 review writes must take the same project lock; a stored photo does not bump the pull cursor (`photos[].stored` can be stale on devices); zone-scoped users see every work-order item and recorded quantity of the project, and other users' notes in their zone; the JPEG check is signature-only (serve photos with `nosniff` / `attachment` later); `deviceId` is client-chosen evidence; photos, the offline bundle and the outbox content are encrypted on the device (ADR-025; ids and states stay readable for queries).
- **Not done:**
  - Not run on a device; the WatermelonDB Expo plugin, SQLite JSI adapter, camera, view-shot watermark, GPS and NetInfo are wired but untested on hardware.
  - Background CAD layer (PMTiles) not shown on the phone: the CAD screen draws the network features from the bundle; original ACI layer colours are not in the bundle (feature-type palette instead).
  - Push notifications for rejected updates: the rejection and reason appear in «في الانتظار» after a pull, no OS notification.
  - Suggested quantity, per-activity photo requirements, work/material split of items, items filtered by feature type: wait for Phase 2.
  - Free-space warning for unsent photos (needs a threshold from the owner) and deleting uploaded photos from the phone.
  - Large projects: the bundle is not paginated (fine for Qalyub's size; revisit for 50,000 features).
- **Decisions waiting for the owner:** who may record updates (assumed supervisor, pm, admin; qc read-only; contractor nothing); one photo minimum per update until Phase 2 rules (from the plan's "every quantity with its photos"); feature-in-zone by polygon intersection; the 5-minute clock tolerance and the 50 m GPS distance (plan default); whether supervisors may see work-order quantities of the whole project; the open 1b questions (route count, permissions, B/P/U codes, tuning values, publishing with unreviewed items) are unchanged.
- **Infrastructure note:** commits from the build sandbox are pushed unsigned; signed pushes were refused by GitHub ("fatal error in commit_refs_rules"). The API Dockerfile now copies `packages/sync` (dev dependency of the API tests). No change to `infra/staging` or the deploy workflows.

#### Mobile M1 — materials under each works line (ADR-070; owner «شيلها وابدأ في M1», 2026-12-01)
The phone catches up with the server (ADR-066): mobile plan M1 of 3 (M2 returned lines on the phone — owner to choose; M3 first run on a real phone).
- **Done:**
  - Shared: the draft rules of a line's materials moved from the web to `packages/shared/src/materials/material-drafts.ts` (and `normalizeDecimalInput` to `common/decimal.ts`); the web model is a thin adapter with the same exports, its screens unchanged.
  - Phone: the separate «المهمات» step removed (5 steps); under each works line with a quantity, «ضيف مهمة» from the contract's list of the line's main group; only the fields of the material's kind, required ones marked; live checks (drum, blown cable against the blowing quantity, details); `MATERIALS` blocks the work step; materials sent with their line, never as `material` lines; the review counts the materials.
  - «في الانتظار»: messages for the 5 materials refusal codes (ar / en / fr). `CABINET_RECORDED_IN_OTHER_DRAWING` already had one.
- **Not done / limits:**
  - Not run on a phone or emulator (M3); the screens were checked by component tests only.
  - A materials refusal shows a general message: the phone's outbox keeps the code, not its numbers.
  - A returned line cannot be corrected on the phone yet (M2).
- **Test report (local, Linux):** `turbo run typecheck lint test` for shared, i18n, mobile, web and API: shared 686, i18n 4, mobile 188, web 1711, API unit 1020, all passed; lint and Prettier clean. API integration tests not run (no API change).

#### Mobile M2 — a returned line corrected on the phone, offline (ADR-071; owner «ابدأ في M2 بالاختيار (ب)», 2026-12-01)
- **Done:**
  - Shared: each pulled line carries its review (status, quantity in force, counts, reason, materials); new sync op `execution_line.correct` and its refusal codes.
  - API: the correction rules extracted to `correctReturnedLine` (web endpoint unchanged) and run inside the push transaction; every decision and correction bumps the update's `sync_seq`; the pull reads each line's review and materials. Migration `0043_line_correction_sync.sql` (op kind; one bump of updates that already hold a returned line).
  - Phone: «في الانتظار» lists each line's state and reason; «صحّح البند» opens the correction (quantity or L × W × D, note, materials with the same checks as recording); saved in the outbox, sent on the next sync, not offered twice for the same return.
  - i18n ar / en / fr: the correction screen, line states, 6 refusal codes (phone and web).
- **Not done / limits:**
  - Not run on a phone or emulator (M3).
  - Only returned lines of updates saved on this phone are listed; others are corrected on the web.
- **Test report (local, Linux, PostgreSQL 16 + PostGIS 3 + Redis 7 installed in the build container):**
  - `turbo run typecheck lint test` for shared, i18n, sync, mobile, web and API: shared 692, i18n 4, sync 20, mobile 196, web 1711, API unit 1030, all passed; lint and Prettier clean.
  - API integration, full suite on real PostGIS: 45 files, 710 tests passed (new `line-correction-sync.int-spec.ts` 3; migration 0043 applied).

#### Mobile M3 — first run on a real phone: build ready, device test pending (owner «ابدأ في M3», 2026-12-01)
- **Done (in the build container, no device):**
  - `apps/mobile/eas.json`: profiles `development` (dev client) and `preview` (installable APK), both pointing at the staging API over https. A release build refuses a non-https API URL (`requireHttpsOutsideDev`), so the URL lives in the profile.
  - `app.json`: version 0.1.0 / versionCode 1; the unused microphone permission removed (`microphonePermission: false`, photos only).
  - `expo-system-ui@58.0.7` added: Android follows the phone's dark mode (`userInterfaceStyle: automatic` needs it).
  - `android/` and `ios/` ignored (generated by prebuild / EAS).
  - Checked: `expo export --platform android` bundles the app (1,899 modules); `expo prebuild --platform android` runs every config plugin (WatermelonDB, build properties, location, image picker) and the merged manifest has location, internet and the library's camera permission, microphone removed. Mobile typecheck, lint and tests 196 / 196.
  - `docs/MOBILE-DEVICE-TEST.md`: how to build with EAS and the device checklist (34 steps: login, drawing, recording with M1 materials, the Phase 3 acceptance of 20 updates in airplane mode, M2 correction, permissions refused, wrong clock).
- **APK built in the build container (2026-12-02, owner «اعمل انت بنفسك»):** no Expo account needed; Android SDK + Gradle locally, `assembleRelease` for arm64-v8a, signed with the debug key (test build), staging API over https. 34 MB, version 0.1.0 (1), target API 36; contains `libwatermelondb-jsi.so`; no microphone permission. Sent to the owner with `docs/MOBILE-INSTALL-SIMPLE.md`.
  - A personal environment `ftth-site-tracker` allows `dl.google.com`, `maven.google.com`, `www.jitpack.io` and `repo.reactnative.dev` (Maven Central redirects React Native's Android library there). Java 17 installed (React Native's Gradle plugin asks for it). Maven Central throttled parallel downloads through the session proxy (429): a local serial caching mirror served Gradle (session tooling only, not in the repo).
  - **Real build bugs found and fixed in the repo** (an EAS build would hit them too): WatermelonDB's JSI CMake needs React Native next to it under pnpm (`packageExtensions` peer); `babel-preset-expo` declared (the release bundle could not find it under pnpm); config plugin `plugins/with-watermelondb-android.js` turns on `BuildConfig` for WatermelonDB under Android Gradle Plugin 9 and registers `WatermelonDBJSIPackage` on the new app template (the morrowdigital plugin imported the removed `JSIModulePackage` and never registered it); plugin unit-tested.
- **EAS (owner's Expo account pillarsolution, 2026-12-02, owner «Expo (EAS Update)»):** project @pillarsolution/ftth-site-tracker; robot token saved as a network secret of the session environment (never in the repo). `expo-updates` 58.0.23, runtime version = app version, channel `staging` for the preview build; staging API URL as an EAS environment variable. `eas-build-post-install` builds the workspace packages (their `dist/` is git-ignored, so the first cloud build could not bundle). First cloud build: EAS build b0de41d8, keystore kept by Expo. Its APK link is the «تحميل التطبيق» card on the web login page (`apps/web/src/shared/config/mobile-app.ts`, ar / en / fr, 3 tests). `docs/MOBILE-UPDATES.md` explains updates and new builds.
  - The earlier APK built in the container (debug key) does not update itself and has another signature: uninstall it before installing the EAS one.
- **APK 0.2.0 (2026-12-03, owner «اعمل الـ APK» / «اعمله انت»):** the signed-in Expo account `pillarsolution2026` has no access to the `pillarsolution` organization, so the app moved to a new EAS project **@pillarsolution2026/ftth-site-tracker** (id 7b53b580…, `app.json` owner, project id and updates URL). Version 0.2.0, versionCode 2 (the `expo-sharing` module of ADR-074 part 2-B). EAS build 6bed350c, preview profile, channel `staging` (created on the new project), keystore generated and kept by Expo — a new signature, so 0.1.0 must be uninstalled first (send what is on the phone before). The build waited ~1 h 40 min in the free queue. Its APK is the «تحميل التطبيق» card. Not yet installed on a phone.
- **APK 0.3.0 (2026-12-06, owner «ابني الـAPK»):** version 0.3.0, versionCode 3, for the file picker (`expo-document-picker`) of ADR-074 part 5. EAS build 978175a3, preview profile, channel `staging`, project @pillarsolution2026, same Expo-kept keystore as 0.2.0 (installs over it; the runtime version is new, so 0.2.0 phones keep 0.2.0 updates). Started without a queue wait. Its APK is the «تحميل التطبيق» card. Not yet installed on a phone.
- **APK 0.3.0 rebuild (2026-12-10, owner «اعمل نسخة جديدة من expo»):** an Android phone stayed on an old bundle after the update without the API URL, so the same version 0.3.0 / versionCode 3 was rebuilt from main 58193b3 (EAS build 727ea7ed, about an hour in the free queue). It already holds #118–#127, the drawing viewer included, and installs over 978175a3. The «تحميل التطبيق» card now points at it. Not yet installed on a phone.
- **APK 0.3.0 rebuild (2026-12-12, owner «اعمل نسخة APK جديدة بالحاجة الجديدة»):** rebuilt from main a067c6a (EAS build a6e20673) for the mobile UX work: clearer navigation, step-by-step drawings, dark mode. Same version and key, installs over 727ea7ed. The «تحميل التطبيق» card now points at it. Not yet installed on a phone.
- **APK 0.3.0 second rebuild (2026-12-12, owner «اعمل نسخة APK جديدة بالحاجة الجديدة»):** rebuilt from main 63f1728 (EAS build 06835d76) so the header and bottom bar stay clear of the phone's system bars. Same version and key, installs over a6e20673. The «تحميل التطبيق» card now points at it. Not yet installed on a phone.
- **APK 0.3.0 third rebuild (2026-12-21, owner «أيوه، ابني»):** rebuilt from main 2745647 (#135, EAS build 7d02dc88): the site map draws the drawing like the CAD screen, full screen, tap to select. Same version and key, installs over 06835d76. The «تحميل التطبيق» card now points at it. The iPhone web app (/field/) already had these changes from the deploy. Not yet installed on a phone.
- **Not done (needs a phone in someone's hand):**
  - The device checklist (`docs/MOBILE-DEVICE-TEST.md`), including whether the JSI adapter installs on the device (WatermelonDB falls back to the slower bridge if not).
  - Staging health could not be checked from the container.

### Phase 2 — Contract, BOQ & rules (started 2026-10-31, owner)
- **Plan:** step 1 contract + BOQ (this step); step 2 work-order items from the contract (price from the contract, quantity reserved across the contract's work orders, items outside or above the contract blocked, one work order per project); step 3 `type_rules` + the real `SuggestedQuantityPort`; step 4 zones (draw/import boundaries, assignment); step 5 design-item ↔ BOQ matching; step 6 web CAD viewer. Acceptance: PM prepares the Qalyub project from the UI (needs the Qalyub drawings).
- **Owner decisions (2026-10-31):** names were swapped — the old «project» is really the contract, the work order is the real project; contract → project (= exactly one work order); drawing CRS on the work order/project; contracts written by platform admins only, PM reads; staging test data («test» / work order 123) to be deleted when Phase 2 lands. Sample BOQ rules (applied to both imports): `مسلسل` = code, row without unit and price = heading, zero quantity/price imported, work type per row, priced item may have priced children, heading without title shown by code, unit typed differently → warning only, prices EGP excl. tax (tax → Phase 5), discount table for incomplete items → Phase 5.
- **Step 1 delivered (ADR-027, `docs/phase-2-contracts.md`, migration 0007):** contracts + BOQ lines (item/heading) + PDF/xlsx attachments; admin routes and screens (create, edit header, add/edit/remove lines, Excel import replacing the draft BOQ, approve = final, BOQ locked by DB trigger); PM read-only contract page (`contract:read`); admin project creation picks a contract and copies its client and currency (trigger checks the currency); import: `مسلسل` synonym, heading rows (`kind`, `summary.headingCount`; skipped by the work-order import), `UNIT_FORM_VARIANT` warning. ar/en/fr.
- **Test report (local, 2026-10-31):** `pnpm typecheck`, `lint`, `format:check`: pass. Unit: shared 165, api 349, web 243, sync 19, geo 60, i18n 4, ui-tokens 3. API integration (real PostGIS in Docker, Linux, full `pnpm build` first): 206 pass (14 files; new `contracts.int-spec.ts`). Web e2e (mock API): 14 pass. Owner's real `contract boq.xlsx` through the new parser (copy, not committed): 199 rows → 160 items + 39 headings, 0 errors, total 236701830.984, `UNIT_FORM_VARIANT` on rows 192–195, 199, 200.
- **Step 1 status:** merged as PR #20 and deployed to staging (2026-10-31, `/health` 48339d1); contracts screen visible. Staging test work order 123 deleted by the owner; project «test» kept (no project delete; its events are append-only).
- **Step 2 delivered (ADR-028, migration 0008):** a work-order line is a contract item + quantity (code, description, unit, price, work type copied; edit = quantity only); one work order per project; approved contract required; each contract item once per work order; quantity reserved across every work order of the contract (app check + trigger locking the contract row); availability endpoint and line picker; Excel import matched to the contract by code (`NOT_IN_CONTRACT`, `CONTRACT_MISMATCH`, `CODE_REPEATED`, `QUANTITY_EXCEEDS_CONTRACT` = errors; empty quantity → skipped with a warning, owner 2026-10-31). Dev seed and test fixtures build an approved contract first.
- **Step 2 test report (local, 2026-10-31):** typecheck, lint, format: pass. Unit: shared 165, api 378, web 268, sync 19, geo 60, i18n 4, ui-tokens 3. API integration (real PostGIS, Linux, full build): 227 pass. Web e2e (mock API): 15. Owner's real files: work order vs contract → 0 errors, 153 lines, 7 skipped (empty quantity), total 78900610.328; reservation verified (a fourth identical work order is refused).
- **Not done / not verified:** no security review yet (planned before the phase closes); steps 3–6 not started.
- **Subcontractors part 1 (point 2-أ, ADR-036, migration 0013), owner decisions 2026-11-07:**
  - Shared contractor list (admin only): name, contact person and phone required; commercial register and tax card optional.
  - Registration on the project's work order with a registration date; its lines are **uploaded from a sheet** (code, description, unit, scope of work, quantity, price), preview then commit, and more lines can be appended by another upload. No line-by-line entry.
  - **Scope of work:** one contract line can be split between contractors (e.g. bracket / box / splicing). Quantity capped per scope at the work-order quantity; whole and scoped lines never mix; the scopes' prices add up to at most the contract price.
  - Dated price history (append-only, each new date after the latest); quantity edit per line; the last line cannot be removed (`LAST_LINE`); work-order lines held by contractors cannot be removed or reduced below the largest scope sum; a work order with contractors cannot be deleted.
  - Web: admin contractor list, «المقاولين الباطن» section and upload page on the admin project page, PM read-only page. ar/en/fr.
  - **Confirmed by the owner (2026-11-07):** scope comparison ignores spaces, case and Arabic letter forms; empty-quantity and heading rows skipped as in the work-order import; the stored sheet is kept when a registration is removed.
  - **Assumptions to confirm:** names unique ignoring case; quantity > 0; registration date fixed; first price on the registration date, no back-dating; removal allowed while no work is recorded.
  - **Test report (local, 2026-11-07):** build, typecheck, lint, format: pass. Unit: shared 188, api 451, web 375, sync 20, geo 72, i18n 4, ui-tokens 3. API integration (Linux, real PostGIS 16, full build): 287 pass (16 files; `contractors.int-spec.ts` 23). Web e2e (mock API): 20 pass. Migration rules also checked by hand on PostGIS with the owner's box example.
  - **Not done:** part 2 (supervisor picks the contractor and scope in each update; overrun refused) and part 3 (read-only contractor login); not tried on staging.
- **Subcontractors part 2 (ADR-052, migration 0027), owner decisions 2026-11-21; branch `feat/contractor-per-update-line`:**
  - Phone, work step: each work line has its performer — a contractor line of that work-order line (name, scope or «البند كله», quantity left) or «الشركة نفسها» (always offered). One line can be split between several performers in one update. Material lines carry no contractor.
  - Cap: quantity left = contractor quantity − pending and approved work (rejected work does not count). The phone blocks it with its bundle and its own unsent updates; the server rejects `CONTRACTOR_QUANTITY_EXCEEDED` (or `CONTRACTOR_LINE_NOT_FOUND`) under lock, shown in «في الانتظار»; DB triggers are the backstop.
  - Admin: a contractor line cannot be lowered under its recorded work (`QUANTITY_BELOW_RECORDED`) nor removed with work on it (`LINE_HAS_WORK`); ar/en/fr messages on the web.
  - Bundle: `contractors[]` per catalog item, never prices.
  - **Postponed by the owner:** PM correction of a wrong contractor → Phase 5 with the QC inbox. Part 3 (read-only contractor login) next.
  - **Test report (local, 2026-11-21):** typecheck, lint, unit tests of every package pass (turbo 29/29; api 667, mobile 136). API integration tests (incl. new `update-line-performer.int-spec.ts`) **not run locally** (no Docker on this machine): CI. Not run on a device.
- **Subcontractors part 3 (ADR-053, migration 0028), owner decisions 2026-11-21; branch `feat/contractor-login`:**
  - Login accounts linked to a contractor (several per company), created, listed, stopped and restarted by the platform admin only («حسابات دخول المقاول» on the admin project page; the owner first chose admin and PM, then changed it after the security review found a PM-made account would read the contractor's other projects). A contractor account is never admin and never holds a project role (API + DB triggers).
  - The contractor logs in on the web (`/[locale]/contractor`, every other page redirects) and in the app (read-only screen, sealed offline cache). He sees his lines, quantities, dated prices, and the work recorded on him as a list: element, day recorded on site, quantity, review status and reason, his price that day and the value; three separate totals (approved / pending / rejected) per currency. No drawing, photos, supervisor, GPS, client prices, other contractors or own-crew work (`GET /contractor/me`, filtered on the server).
  - Phone: the offline copy is sealed, refused after 7 days without a refresh, and used only for the same user as the stored session.
  - **Assumptions answered by the owner (2026-11-25, ADR-057):** the day is read in Africa/Cairo (confirmed); the "first price" fallback is replaced — see the work date entry below.
- **Supervisors work by site, zones retired (point 2-ج, ADR-054, migration 0029), owner decisions 2026-11-21; branch `feat/supervisor-sites`:**
  - Each supervisor holds one or more sites of the work order (a site may have several supervisors); the admin and the PM give them on «توزيع المواقع على المشرفين». A supervisor sees only the names and drawings of his sites and records (updates, As-Built, GPS points) only on them; with no site he sees nothing (the phone says so). PM and QC stay project-wide.
  - Zones are gone from the admin screens; assignments take no zone; `contractor` is no longer assigned (ADR-053 accounts).
  - Changes ADR-049 (every supervisor saw every site name) and ADR-037 (GPS point from any zone).
- **Supervisor picks the BOQ line by element → main group → sub group (point 2-ب, ADR-056, migration 0030), owner decisions 2026-11-21 … 2026-11-25; branch `feat/element-group-map`:**
  - System map element → main groups (route General 15 / Secondary 14, cabinet, box, room, joint, «التخطيط» button), seeded and edited by the admin on «العناصر والمجموعات»; main groups linked to no element are a warning there. Under an element the phone shows only the groups with lines in the work order.
  - Digging and concrete-layer m3 lines: the supervisor types length × width × depth, the quantity is their product (server checks `DIMENSIONS_REQUIRED` / `DIMENSIONS_NOT_ALLOWED`). «التخطيط» updates are recorded on the drawing (no element), scope = the drawing's site; the contractor portal lists them as «التخطيط».
  - Security review: no High; Medium (push accepted lines of a work order outside the supervisor's sites, already on main) fixed in push (defence in depth: one work order per project today); Lows fixed: one target only, no control / bidi characters in group names. Open Low: an admin group change while a phone is offline can make its queued op be refused (dimensions).
  - Tests: shared 26 unit, API unit 716, web 991, mobile 176 pass locally; integration tests (new `element-groups.int-spec.ts`) run in CI only. Not tried on staging or a real phone. Web has no QC update screen yet: dimension / «التخطيط» display parts are built and tested but not mounted.
- **Work date of an update (ADR-057, migration 0031), owner decisions 2026-11-25; branch `feat/work-date`:**
  - The supervisor picks «تاريخ العمل» on the work step: today or any earlier day, no limit; a later day is refused (`WORK_DATE_IN_FUTURE`, server clock, Cairo day). The contractor price follows the work date.
  - A contractor picked for a work date before his registration on the work order is refused (`CONTRACTOR_NOT_REGISTERED_ON_DATE`; the phone does not offer him on that day); «الشركة نفسها» is accepted. DB trigger backstop.
  - Existing updates keep the Cairo day of `capturedAt`; ops from older phones (no work date) too.
  - Security review: no High; the Medium (phone clock a few minutes fast at midnight) and the Lows on the phone fixed; open points in ADR-057 (old phones must update; year typo accepted as an earlier day).
  - Tests: shared work-date unit tests, API unit, mobile pass locally; CI green on PR #74 after the review fixes (integration tests included). Merged (068c6dc) and on staging 2026-11-25. Not tried on a real phone.

- **Recording on the Secondary drawings; a shared cabinet in one drawing only (ADR-058), owner «نفذ» 2026-11-26; branch `feat/secondary-recording`:**
  - Found before the Phase 2 trials: the phone offered Secondary drawings but the server refused every element on them. Now any published drawing of the supervisor's sites takes updates; a cabinet shared by the General and a Secondary (same name, same site) is refused in the drawing that did not get its work first (`CABINET_RECORDED_IN_OTHER_DRAWING`, ar/en/fr message on the phone).
  - As-Built and GPS proposals stay General only.
  - Tests: API unit (execution 76, 3 new), new `secondary-recording.int-spec.ts` 4 pass locally on PostGIS (Windows run with a local storage-path patch, not committed); CI green on PR #77. Merged (bc606b0) and on staging 2026-11-26. Not tried on a phone.

- **Web list of the work recorded on the phones (ADR-059), owner «نفذ» 2026-11-26; branch `feat/updates-page`:**
  - Found before the Phase 2 trials: the web had no page showing what the supervisors recorded, so a phone trial could not be checked. New read-only page «الشغل المسجّل» (`/projects/:id/updates`): every update with its element and code, site, drawing (General / Secondary n, revision), work type, supervisor, work date, received and phone times, GPS (WGS84, accuracy, distance from the element), flags, lines (item, quantity or L × W × D, work order, contractor or «الشركة نفسها»), note and photos. Filters: status and site; 20 per page, newest received first.
  - API: `GET /projects/:id/execution-updates` and `GET …/execution-updates/photos/:photoId` (`execution:read`; PM, QC and admin see the project, a supervisor his sites only; a photo outside the reach answers 404). No write, no migration.
  - Tests: shared/API unit (4 new), new `execution-updates-list.int-spec.ts` 5 pass locally on PostGIS, web unit (view, nav, proxy). Not tried on staging.

### Phase 4 — As-Built editing (rest of the phase, started 2026-11-01, owner request; ADR-029, ADR-030)
Started with Phases 1b and 3 merged but **not approved** and Phase 2 still in progress (account `sabahyafro-sys`; PRs #20, #21). No phase is marked approved by this work. Contracts: `docs/phase-4-contracts.md`. Migration `0009_asbuilt.sql`. Built on `main` at `460b4aa`, delivered as one PR (not merged by the session).
- **Done:**
  - **Contracts** (`packages/shared/src/asbuilt`): sync operation `asbuilt_edit.record` (kinds `move`, `reshape`, `add_route`, `add_symbol`, `label`; full proposed geometry in project-CRS metres; `baseVersion`), server record, approved state, review requests and refusals, approved-length read model, DXF export, CAD job `cad.export_asbuilt`; permissions `asbuilt:read|write|review|export`; events `asbuilt_edit.*`, `asbuilt_export.*`; new rejection codes `FEATURE_ID_REUSED`, `GEOMETRY_KIND_MISMATCH`, `GEOMETRY_INVALID`. Phase 3 devices stay compatible (`asBuiltEdits` / `asBuilt` default to empty).
  - **Database (0009):** `asbuilt_edits` (immutable; only the one review may change it, and it bumps the pull cursor), `asbuilt_features` (projection of approved state; a trigger accepts geometry and labels only from an approved edit with the matching version), `asbuilt_exports`. Lengths are generated `ST_Length` columns (3 dp). No delete or truncate on any of them.
  - **API:** As-Built ops through the Phase 3 push path (same idempotency, project lock and cursor); pull and bootstrap carry As-Built edits and approved state; new `asbuilt` module: edit list/detail, approve, reject, approved state, `GET lengths` and the exported `AsBuiltLengthsPort` (for Phase 5), DXF export request/list/status/download. `RequirePermission` now accepts alternative permissions (used only by the push route).
  - **`@ftth/geo`:** `toAsBuiltRoute` (route sent after a session), coordinate helpers; `@ftth/sync`: `applyRemoteAsBuiltEdits`.
  - **Mobile:** As-Built mode on the CAD screen with the five tools on `@ftth/geo` (snap 14 px, grips, midpoint insert, vertex delete, live length, draw, insert symbol, label), undo/redo, one op per changed feature on save into the encrypted outbox, design dashed under the As-Built, own pending edits marked, edit status in «في الانتظار». WatermelonDB schema v2 (`remote_asbuilt_edits`). ar/en/fr.
  - **Web:** `/projects/:id/asbuilt` list and comparison page (design dashed under the approved state and the proposal, lengths and difference, flags in words), approve / reject with reason, DXF export panel. The Phase 2 web CAD viewer has **not** landed, so the comparison is a minimal inline SVG in its own folder (`features/asbuilt-review`, component `ComparisonDrawing`), to be replaced by the Phase 2 viewer. ar/en/fr.
  - **CAD worker:** job `cad.export_asbuilt`: DXF R2018, metres; design features on their original layers, approved edited geometry on `ASBUILT_EDITS` (red), added features on `ASBUILT_ADDED` (green), labels and status texts; text sanitised (control characters, `%%` codes, no MTEXT), unsafe layer names replaced; job guard and 3-attempt recovery like the other durable jobs.
- **Bug found by testing and fixed:** the review guard of `asbuilt_edits` compared the generated `length_m` column, which is not computed yet in a BEFORE UPDATE trigger, so every approval or rejection of a route edit was refused (fixed in 0009 before merge; the migration was never deployed).
- **Test report (local, Linux, Node 22, PostGIS 16 + Redis 7 in Docker, 2026-11-01):**
  - `pnpm format:check`, `pnpm build`, `pnpm lint`, `pnpm typecheck`: pass.
  - Unit: shared 173, geo 66 (incl. 5 new fast-check properties at 10,000 runs: route after any session valid with the same length, idempotent normalisation, exact coordinate round trip, undo restores the design, snapped symbol within 14 px), sync 20, i18n 4, ui-tokens 3, api 407, web 300, mobile 99 (49 new).
  - API integration (real PostGIS + Redis, fresh database): 261 pass (34 in the new `asbuilt.int-spec.ts`).
  - CAD worker: ruff, ruff format, mypy --strict pass; pytest 274 pass, 7 skipped here (DWG converter not installed locally; CI installs it), coverage 96%.
  - Web e2e (Playwright, mock API): 18 pass in CI after the owner's PR #23 fix was merged in (before it: 16 pass, 1 fail, 1 did not run — see Known issues); the 3 new As-Built e2e tests pass.
- **Acceptance criteria:**
  - "A route edit appears after sync": **met in tests** — a reshape pushed through the real sync path appears in `sync/changes` and in the web review list (API integration); on the phone only in Jest with a fake transport.
  - "Takeoff length = approved As-Built length": **half met** — `GET lengths` / `AsBuiltLengthsPort` return exactly the PostGIS `ST_Length` (3 dp) of the approved geometry, checked against an independent PostGIS computation; pending edits never count. The quantity takeoff is Phase 5 and does not exist, so the full criterion can only be checked in Phase 5.
  - "DXF opens in AutoCAD": **not verified** — the export passes `ezdxf` recover/audit with 0 errors and reads back through the worker's own reader; it was **not opened in real AutoCAD** (manual check, Phase 6).
- **Security review (Opus; auth, zone scope/IDOR, approval permissions, DXF export access and injection)** — no High findings; fixed in this phase, each with a test written first and seen failing:
  - M1: a zone supervisor could add or reshape a route that only touched their zone and ran on into other zones → the whole proposed geometry must now lie inside the caller's zones (`ST_CoveredBy`).
  - M2: As-Built routes had no rate limit and exports could flood the shared CAD queue → one open export per project (unique index, 409 `EXPORT_IN_PROGRESS`) and a per-user limit on every `/asbuilt/…` route (`SYNC_RATE_LIMIT`/min, own counter).
  - L1: the database did not itself forbid self-review or version jumps → CHECK `reviewed_by <> user_id`; versions move one step per approval; a label must match its edit's approved version.
  - L4 (schema half): labels refuse bidi embedding/override/isolate characters (U+202A–202E, U+2066–2069); LRM/RLM marks are still allowed.
  - **Documented, not changed:** L2 pull pages and the bootstrap have no byte/vertex budget (a page of 500 edits with 2,049-vertex routes can reach ~25 MB; paging by size and a cap on pending edits per user are left for later); L3 the check order (from the contract, as in Phase 3) lets a zone supervisor who already holds a feature UUID learn whether it exists and its type; L4 (worker half) AutoCAD may interpret `\U+XXXX` and `^X` sequences inside TEXT at display time (cosmetic; no DXF tag injection is possible); S1 (not verified, Phase 3 pattern) a revision CRS different from the project CRS would make zone checks fail with "mixed SRID" (500); S2 the export reads design and As-Built data in two statements without REPEATABLE READ, so an approval committed in between could give a slightly mixed snapshot; Info: `FEATURE_ID_REUSED` reveals that a UUID exists in another project; pulled edits carry other supervisors' device id and name, as Phase 3 updates do.
  - Checked and sound: the permission guard change (alternatives only on the push route), write scope only from roles granting `asbuilt:write`, scope filters inside the SQL of every route, approval under the project lock with `FOR UPDATE` and a final-review trigger, idempotency hash over the whole operation, export access only for `asbuilt:export`, ASCII file name, storage key from database ids, `nosniff`/`attachment`/`no-store`, text and layer-name sanitising in the worker, React escaping and `<bdi>` on the web, sealed per-user storage on the phone.
- **Not verified / not done:**
  - **Nothing ran on a real phone or emulator** (touch, rendering, SQLite JSI and the v1 → v2 local migration, GPS, RTL layout).
  - The web comparison was checked at DOM level only, not by eye in a browser; no pan/zoom until the Phase 2 viewer.
  - No delete-feature tool (not in the roadmap). Storage is not strictly write-once for exports (a database lock keeps a finished export from being rewritten).
- **Known issues:**
  - `apps/web/e2e/work-orders-contract.spec.ts:68` (Phase 2 area) failed in every full e2e run, here and on `main` (`460b4aa`): after a successful create, `useCreateWorkOrder`'s own `onSuccess` refetched the work-order list, the create page switched to «This project already has a work order» and unmounted the form, and TanStack Query skipped the `mutate()` callback holding the redirect. **Fixed on `main` by the owner (PR #23, navigate after `mutateAsync`)** and merged into this branch; CI then passed the full e2e suite.
  - CI once timed out the Phase 3 mobile test `field-flow.test.tsx` (Jest's 5 s default) on a loaded runner; it passed on re-run and takes ~0.3 s locally. The two long full-screen flow tests now set a 30 s timeout.

- **Decisions waiting for the owner** (each taken in its most restrictive form; nothing from earlier phases was decided here):
  1. Who may record As-Built edits: supervisor, pm, admin (same as execution updates); qc never.
  2. Who may approve/reject: qc, pm, admin; nobody reviews their own edit.
  3. Who may export the DXF: pm and admin only.
  4. A review is final: a rejected edit cannot be resubmitted; the supervisor records a new edit on the current state. A rejection needs a reason.
  5. An edit drawn on an older approved state cannot be approved (`STALE_BASE`), instead of last-writer-wins; geometry and label have separate versions.
  6. No length tolerance: the approved length is PostGIS `ST_Length` rounded to the millimetre; there is no check of how far a route may move or change length.
  7. No delete tool; an added feature must be approved before it can be edited again; a rejected add's id is never reused.
  8. All four point types (box, hhi, joint, mh) may be inserted until Phase 2 `type_rules` say which are allowed.
  9. Zone-scoped users may edit only inside their zones (the feature's design geometry and the new geometry), and may not move a feature out of their zone.
  10. A label cannot be cleared (1–200 characters); a moved and relabelled feature sends two edits.
  11. Edits of a feature missing from the latest revision are flagged `FEATURE_REMOVED`, left out of the lengths and of the DXF export.
  12. DXF presentation (not business rules, owner may change): edits red (ACI 1), added green (ACI 3), text 0.5 m, symbols 1 m, status text `AS-BUILT G<n> L<n>` / `AS-BUILT ADDED`; only network features are exported (no background drawing entities).

### Phase 4 (early start) — Geometry engine `packages/geo` (PR #5)
Started ahead of Phases 1b–3 at the owner's request; only the part with no dependency on CAD mapping or the mobile app. Package decisions G-1..G-7 are in `packages/geo/DECISIONS.md`.
- **Done:**
  - `@ftth/geo`: pure TypeScript, no DOM or DB; the only runtime dependency is `proj4`.
  - Measure: `polylineLength` in planar metres in the project CRS (same as PostGIS `ST_Length`), `distanceToSegment`, `closestPointOnSegment`.
  - Grips and edits: vertex and segment-midpoint grips; `EditOperation` (move, insert, remove vertex, translate) as plain data, applied immutably; a route never drops below 2 vertices.
  - Snap: endpoint / vertex / symbol, nearest within tolerance wins; `SNAP_TOLERANCE_PX = 14` converted to metres per zoom with `toleranceFromPixels`; the dragged feature or vertex is excluded.
  - History: `EditSession` with unlimited, exact undo (stored snapshots, no float drift) and deterministic redo; `appliedOperations` are what the device will send as As-Built events.
  - Arc/bulge flattening ported from `workers/cad/cad_worker/domain/flatten.py` (1 mm sagitta, max 2048 segments), so devices and the worker produce the same vertices; exact arc length via `bulgePolylineLength`.
  - CRS: project CRS ↔ WGS84 for WGS 84 / UTM (EPSG 326xx / 327xx) only; the single TypeScript CRS conversion point.
  - Typed `GeometryError` codes: `NON_FINITE_COORDINATE`, `TOO_FEW_VERTICES`, `VERTEX_OUT_OF_RANGE`, `INVALID_TOLERANCE`, `INVALID_BULGE`, `UNSUPPORTED_CRS`, `COORDINATE_OUT_OF_RANGE`.
- **Bug found by testing and fixed:** proj4 silently returns a wrong point for impossible WGS84 input (e.g. lat 1e10, lon 213, as a GPS glitch could produce); `fromWgs84` now rejects it with `COORDINATE_OUT_OF_RANGE`.
- **Test report:** `pnpm --filter @ftth/geo test:cov` — 60 tests pass, 11 of them fast-check properties at 10,000 runs each; CRS matches pyproj 3.8 to the millimetre; coverage 100% (threshold 90%). Lint, typecheck, build, format: pass. `pnpm test` (whole repo): 10/10 tasks pass. CI green on merge `a1e766b`.
- **Not done (blocked on Phase 3):** mobile editing tools, web design-vs-As-Built review, As-Built DXF export.
- **Decisions to confirm (owner):**
  - Snap tie order endpoint → symbol → vertex (a UX choice, not in the plan).
  - Supported CRSs limited to WGS 84 / UTM; other EPSG codes are rejected until a project needs them.
- **Note:** PR #6 is an earlier, smaller version of the same package and conflicts with `main`; it is superseded by PR #5.

### Admin setup (owner request, 2026-10-30) — outside the roadmap's listed tasks (ADR-026)
Added because staging had no way to create a project, a user or an assignment. It does not approve or start any phase.
- **Done:**
  - Contracts `packages/shared/src/admin/admin.schemas.ts`; API `admin` module (interface only) over `identity` (users, assignments) and `projects` (projects, zones). No migration.
  - Routes (all platform-admin only, re-checked against the database by `PlatformAdminGuard`): `GET/POST /admin/projects`, `PATCH /admin/projects/:id`, `GET/POST …/:id/zones`, `GET/POST …/:id/assignments`, `DELETE …/:id/assignments/:assignmentId`, `GET/POST /admin/users`, `POST /admin/users/:id/deactivate|reactivate`. Every change writes an event.
  - Web: `/{locale}/admin/projects`, `/admin/projects/:id` (edit, zone names, team), `/admin/users`; BFF proxy `/api/admin/*`. Home: an admin sees every project, each opening its page; the project switcher lists every project for admins. Non-admins unchanged. ar/en/fr strings.
  - Checked: `ProjectScopeGuard` already let admins in (integration test `GET /projects/:id` as admin = 200); only the web lacked the project name and switcher for admins (fixed).
  - Deactivated users: their assignments grant nothing (membership query joins active users), refresh tokens revoked.
- **Test report (local, 2026-10-30):** `pnpm lint`, `typecheck`, `test`, `format:check`: pass. Unit: shared 146, api 299, web 191, mobile 11, geo 60, i18n 4, ui-tokens 2. API integration (real PostGIS + Redis): 152 pass (17 new in `admin.int-spec.ts`, incl. 401/403 for every admin route as PM and supervisor). Web e2e: 12 pass (2 new admin flows, mock API).
- **Security review (Opus):** no high/medium findings. Fixed: password hash could reach error logs through drizzle's query-param message; concurrent assignment removal could write two events; re-deactivation now always revokes sessions; the web drops the password from the mutation cache. Accepted and documented: zone-name uniqueness is enforced in code under a project-row lock (no DB index; Unicode forms not normalised); admin access on project routes trusts the JWT `isAdmin` for up to 15 min (ADR-007; `/admin` routes re-check at once); no rate limit on user creation (admin-only, argon2 ~19 MiB per call); reactivation restores previous assignments.
- **Not done / not verified:** not tried on the real staging server. No password reset for non-admin users, no forced password change at first login, no zone boundary drawing or zone rename/delete (Phase 2), no `contractor_id` (contractors table comes with Phase 2). A supervisor or subcontractor on a name-only zone can open the project but gets no zone-scoped features until the boundary is drawn.
- **Decisions to confirm (owner):**
  1. CRS and currency cannot be changed after a project is created.
  2. Project CRS limited to WGS 84 / UTM (same rule as the mapping screen).
  3. PM and QC are whole-project (no zone); supervisor and subcontractor need exactly one zone per assignment (several zones = several assignments).
  4. Platform admins only from the server command: the web cannot create, deactivate or assign admins, and the project `admin` role cannot be assigned.
  5. Deactivation keeps assignments (hidden); reactivation brings them back. Reactivation was added although only deactivation was asked for.
  6. Zone names are unique per project, ignoring case.
  7. The initial password is handed over by the admin in person (no email); the user is not forced to change it.
- **Note:** merged with `main` after PR #17 (Phase 3); ADR renumbered to 026 because #17 used 025. No migration added.


#### Three drawing-upload steps switched off (ADR-045; branch `feat/drawing-flow-switch-off`)
- **Owner 2026-11-16:** no quantity takeoff from the drawings and no comparison with the work-order BOQ; the supervisor picks the BOQ line when recording work (list per element still to come from the owner). Switched off, not deleted: the General's installation question and trench marks (part D), a work-order line per box shape (part E), the drawing totals. Readiness keeps drawing errors (both), other drawing, cabinets match. `READING_ROLES_MISSING` still blocks. Part H dropped.
- **Done:** shared `DrawingFlow` and env switches `DRAWING_INSTALLATION_QUESTION`, `DRAWING_BOX_TYPES`, `DRAWING_READING_TOTALS` (`on`/`off`, default `off`), passed to `installationQuestionApplies`, `evaluateInstallation`, `boxTypesApply`; readiness `switchedOff`. API token `DRAWING_FLOW` injected in the cad use cases and presenters (writes refused like on the other drawing kind, nothing frozen, `counts.reading` not sent). Web hides switched-off rows while ok. Stored answers, marks and choices untouched; no migration. Env examples list the switches at `off`.
- **Tests (local, 2026-11-16):** typecheck, lint, unit (turbo, 29 tasks) and format: pass; shared 304, API 618. API integration (Docker, Windows with a local storage-path patch not committed): 430 / 431 pass, the 1 failure is the known `sync.int-spec` photo upload `ECONNRESET`; new `drawing-flow-off.int-spec.ts` 5 pass. Web e2e not run.

#### Dismiss a misread error; fix a mismatch by moving the item (ADR-046; branch `feat/fix-tools-move-ignore`)
- **Owner 2026-11-17** (Rabaa on staging): a `LABEL_TYPE_MISMATCH` whose label is right but whose item is on the wrong layer; places the build misread (a cable without its own label reported as missing).
- **Done:** correction kind `dismiss_problem {code, handle, reason}` (shared, API records the place as its problem, worker drops dismissed places from the problems after the checks, so they no longer block publishing); web: ✕ «تجاهل الخطأ ده» with a required reason on every error place (PM), shown in the corrections list and withdrawable; third mismatch choice «التسمية صح: انقل العنصر لطبقة تانية» (`move_layer` of the item to a point layer). ar / en / fr.
- **Tests:** shared (contract), API unit (dismissal stored with its place), worker (parse, no row changed, only that place dropped, other codes kept), web (move the item, dismiss with a required reason, long place handle cut to 64, list shows the dismissal).
- **Not done:** trial on staging with Rabaa by the owner after merge.

#### Edit mode on the drawing — part 1: pen, pick, layer, text, save / cancel, refresh errors (ADR-047; branch `feat/canvas-edit-mode`)
- **Owner 2026-11-17:** pick any element on the canvas and change it (the bundle polyline on a wrong layer while the label is right); answers: any element, PM only, click and box picking.
- **Done:** pen at the top right (PM, draft) → tools «نقل لـ Layer» and «تعديل نص»; picking by click or box (window / crossing like AutoCAD, Shift / Ctrl adds); edits drawn at once; «حفظ (n)» saves all at once through the new `POST …/corrections/batch` (all or none), «إلغاء» drops them, leaving the page warns; floating «تحديث الأخطاء» at the bottom right rebuilds the draft (waits for unsaved edits). ar / en / fr.
- **Tests:** shared (batch contract), API unit (order and 1 ms apart, all-or-none, cap), API integration (batch route, refusal keeps none, 400 / 403) — runs on CI, web (model: one edit per handle, window vs crossing, tight text boxes, preview; viewer: pen only for PM, move a line and save, box pick, edit a text and cancel, refused save keeps the edits; page: refresh button and unsaved count).
- **Part 2 done (same branch):** tools «تحريك» and «تدوير»: pick → «حدد نقطة البداية» → click the base point → click the new place (move) or point the direction / type the angle (rotate); the picked items follow the pointer dashed. New correction kinds `move_item` and `rotate_item` (shared, API handle check, worker moves the points it reads; canvas draws, hits and box-picks moved items where they are now; corrections list describes them). Tests: shared, API unit + integration, worker (parse, move / turn of insert, text and curve, missing handle fails loudly), web (affine maths, preview, hit test, move and rotate flows).
- **Not done:** trial on staging by the owner.

#### Item groups of the contract BOQ as a system rule (ADR-048; branch `feat/contract-item-groups`)
- **Owner 2026-11-18:** groups are not uploaded per contract; the system derives the main and sub group of every priced line from its description (rules written from the owner's draft). A line no rule groups is an error for the admin; the admin can change any line's groups at any time, also after approval; existing contracts get groups automatically. Owner said «نفذ».
- **Done:** shared rules (`item-groups.ts`, ordered, normalised text, ids), `ContractItem.group`, `ContractDetail.ungroupedItemCount`, `WorkOrderItem.group`, event `contract_item.group_set`; migration `0024_contract_item_groups.sql` (append-only admin choices, cascade only with the line or contract); API `PUT /admin/contracts/:contractId/items/:itemId/group` (admin, draft and approved), groups computed on read for the contract detail and work-order lines, approval refused with `CONTRACT_ITEMS_UNGROUPED`; web: main/sub group columns with «تلقائي» / «يدوي» / «من غير جروب», ungrouped summary and filter, edit panel with suggestions and «رجوع للقاعدة», group columns on work-order lines. ar / en / fr.
- **Tests (local, 2026-11-18):** shared golden test — the 160 priced lines of the owner's draft get the draft's groups — plus short descriptions under full headings; API unit 629 (6 new); API integration: new `contract-item-groups.int-spec.ts` 9 pass, related suites 151 pass (Windows storage-path patch not committed); web 793 (14 new), `next build` passes.
- **Assumptions to confirm:** a draft with an ungrouped line cannot be approved; group names are free text 1–80 with suggestions; only platform admins change groups. Labels: «خرائط من العميل» instead of a client name; rack heights as in the description.
- **Not done:** trial on staging (El Fath contract should show its groups with no upload).

#### Central and sites on the work order — part A (ADR-049; branch `feat/work-order-sites`)
- **Owner 2026-11-18** (program walkthrough, step 2): the work order holds one central and a list of sites; each certificate will pick its sites; PM and admin enter them, by typing or by uploading a table; drawings belong to a site (one General, one or more Secondary per site), the site picked from the list at upload. Owner said «نفذ».
- **Done (part A):** `central` on the work-order header (create, edit, import, events, snapshot); migration `0025_work_order_sites.sql` (`work_orders.central`, table `work_order_sites`, deferred unique name key, cascade with the work order); shared `work-order-sites.schemas.ts` (`siteKeyOf`, replace request, list and table-preview responses, `siteNamesFromColumn`), event `work_order.sites_changed`; API `GET` / `PUT /projects/:p/work-orders/:w/sites` (replace in one go, ids kept on rename, version bumped, no event when nothing changed) and `POST …/sites/preview` (.xlsx, first column with text, header row skipped, nothing saved); web: central field and value, «المواقع» panel on the work-order page (type, add, remove, upload a table, save). ar / en / fr.
- **Tests (local, 2026-11-18):** typecheck, lint and unit (turbo) pass — API 55 files, web 79 files, shared incl. new `work-order-sites.schemas.spec.ts`; new API unit (replacement plan, table reading) and web model test. New `test/work-order-sites.int-spec.ts` (central on create/edit, add/rename/swap/remove, no-op, repeated name, stale version, foreign id, QC read-only, table preview, cascade) — runs on CI (local run blocked by the Windows storage path).
- **Not done:** part B (drawings per site: `site_id` on drawings and revisions, upload asks for the site, Secondary placement per site, supervisor picks the site) — waits for owner answers (publish site by site? which site gets the drawings already uploaded?). Certificates picking sites: Phase 5.

#### Drawings per site — part B (ADR-049; branch `feat/drawings-per-site`)
- **Owner 2026-11-18:** each site of the work order has one General and one or more Secondary drawings; the site is picked at upload; a site publishes on its own when all its drawings are correct (a Secondary with errors holds the site back); the same cabinet name in two sites of one work order is forbidden; drawings already uploaded move to a new site named after the work order; projects without a work order keep their drawings «بدون موقع» until the PM links them. Mobile: auto-download of every published drawing when online, and a clear «محتاج نت» message when a drawing not on the phone is picked offline.
- **Done:** shared `cad/site-drawings.schemas.ts` and changed cad / design / sync / as-built contracts; migration `0026_site_drawings.sql` (`site_drawings`, `drawing_id` on files and revisions, one current file per drawing, `rev_no` per site, backfill); API upload by site, kind and target, `GET site-drawings`, assign-site, withdraw, site publish-readiness, publish per site (`SITE_UNASSIGNED`, `SITE_INCOMPLETE`, `DRAWING_NOT_READY`, `CABINETS_MISMATCH`, `CABINET_IN_OTHER_SITE`), Secondary placement from the same site's General, a site with drawings cannot be removed (`SITE_HAS_DRAWINGS`), sync and As-Built per drawing, export per site; web upload dialog, drawings grouped by site, «بدون موقع» with «اربط بموقع» / «سحب من الموقع», «نشر الموقع» checklist; mobile site → drawing picker, per-drawing cache, auto-download, offline message. ar / en / fr.
- **Tests (local, 2026-11-18):** `turbo typecheck lint test` 29 / 29 tasks pass on the merged branch (shared, API, web, mobile, i18n, worker unit). API integration 457 / 458 on PostGIS with a local uncommitted storage-path patch (the 1 failure is the known Windows `sync.int-spec` `ECONNRESET`); new `site-drawings.int-spec.ts` (backfill, upload rules, per-site publish, cabinet in another site, Secondary holding the site back, withdraw / assign, sync without a site). Web e2e and next build: run on CI.
- **Not done:** trial on staging (El Fath moved to its site, upload by site, publish a site) and on a real phone. Recording still on the General features only (ADR-040 part I).

#### CAD ribbon, errors as a work list (ADR-050; branch `feat/cad-ribbon`)
- **Owner 2026-11-18:** work on the drawing as in AutoCAD.
- **Done:** part 1 — correction kinds `erase_item`, `copy_item`, `mirror_item`, `scale_item`, `add_curve`, `add_layer`, `rename_layer`, `delete_layer` (shared, API handle and layer-rule checks, worker); part 2 — light CAD ribbon and command line on the canvas; part 3 — errors as a work list beside the drawing, «fixed» only for corrections after the draft.
- **Not done:** see the ADR-051 entry below (same branch).

#### AutoCAD-like drawing workspace — part 1: curve edits, notes, styles (ADR-051; branch `feat/cad-ribbon`)
- **Owner 2026-11-19:** the screen should look and work like AutoCAD; annotation and styles saved as notes the build ignores; layer on / freeze / lock / colour for the screen only; errors and corrections as side palettes.
- **Done (part 1):** correction kinds `set_curve` (curve points replaced; API: a curve; worker replaces the points), `add_note` (dimension / leader; worker ignores), `set_style` (colour / line type / line weight; API: an item; worker ignores); web corrections list names them (ar / en / fr), preview keeps new curve points, notes and styles for the canvas.
- **Tests:** shared contract, API unit + `drawing-corrections.int-spec.ts` (16 pass locally on Docker), worker `test_corrections.py`, web preview.
- **Part 2 done:** `model/geometry.ts` — circle, arc, rectangle, trim, offset, fillet, stretch, crossings, linear dimension; 17 unit tests.
- **Part 3 done:** the AutoCAD-like workspace — black full-width canvas with crosshair, dark Home ribbon (own icons), command line with AutoCAD names, aliases, prompts, typed points and options, noun-verb and verb-noun picking, layer drop-down and Layer Properties palette (on / freeze / lock / colour for the screen), properties (colour, line type, line weight, Match Properties as styles), errors / corrections / layers as palettes. `model/cad-commands.ts` (names, aliases, entries), engine `hooks/use-canvas-edit.ts`, drawing of styles, new curve points and notes in `model/drawing-draw.ts`. ar / en / fr.
- **Tests (local, 2026-11-19):** web 81 files / 841 tests pass (edit-mode tests rewritten: 18 flows — move, rotate, scale, erase, line, polyline, circle, rectangle, arc, trim, offset, fillet, stretch, join, dimension, leader, text edit, styles, match properties, freeze / lock, layer palette, unknown command, refused save), lint, typecheck, `next build` compiles.
- **Part 4 done:** Docker stack built from this branch and running for the owner (http://localhost:3000).
- **Part 5 done (owner 2026-11-19 after trying it):** drawing on any layer (without a rule = drawing only, the build ignores it); a layer's meaning («like <mapped layer>», or a new layer «drawing only») set in the Layer Properties Manager pop-up (AutoCAD-like); a click between commands shows the item's panel. Tests: shared, API unit (any layer, drawing-only layer, a layer's own rule wins), API int 16 pass, worker (drawing-only layer changes no feature or problem; meaning copies the rule), web 844 pass.
- **Part 6 done (owner 2026-11-19):** the AutoCAD command-line options of every command (ADR-051 part 6): `model/geometry-options.ts` (tangent arcs, polyline fillet, chamfer, rotated / sized rectangles, Ttr circle, arcs by centre / radius / angle, extend, through distance) and the engine's sub-options; the command line takes keywords such as `3P`, `TTR`; it no longer scrolls the page when it takes the keyboard. Tests: web 82 files / 862 pass (8 new option flows, 10 geometry tests), lint, typecheck.
- **Not done:** trial by the owner on staging after merge. Pull request opened 2026-11-19 (branch `feat/cad-ribbon`, merged with `main` after ADR-049 part B).

#### More of AutoCAD on the drawing screen (ADR-055; branch `feat/cad-ribbon`, owner requests of 2026-11-24)
- **Part 1:** Undo, Redo (Ctrl+Y) and hide / show the error markers on the tab strip next to «Home».
- **Part 2:** full screen (Fullscreen API) and an OpenStreetMap background loaded only when its Annotation button is pressed (drawing → project CRS → WGS84 → Web Mercator tiles; off until the mapping has a CRS).
- **Part 3:** the right-click menu on picked objects (Isolate / Hide / End Object Isolation, Erase, Move, Copy Selection, Scale, Rotate, Draw Order, Group, Add Selected, Select Similar, Deselect All, Properties).
- **Part 4:** Draw (Spline Fit / CV, Ellipse ×3, Polygon, Ray, Construction Line, Multiple Points, Divide, Measure, Region, Hatch, Gradient, Boundary, Wipeout, Helix, Donut) and Modify (Break, Break at Point, Lengthen, Reverse, Array, Overkill, Draw Order); new screen-only corrections `add_shape`, `set_order`.
- **Part 5:** the full Layers panel (Off, Isolate, Freeze, Lock, Turn All On, Unisolate, Thaw All, Unlock, named layer states in the browser, Previous, Change to Current, Copy Objects to New Layer, Layer Walk, Merge, Delete, locked layer fading) and FIND (find / replace text and block values). New corrections `merge_layer`, `copy_item.toLayer`.
- **Part 6:** Groups (Group, Ungroup, Group Edit, Group Selection On/Off) and Block (Insert = a copy of a block reference, Create = a named block of the page, Edit Attributes). New corrections `set_group` (screen only), `set_attribute`.
- **Tests:** web 85 files / 943 pass, API cad 269, shared 533, worker 506 (the 4 converter tests that need Linux fail on Windows only), lint, typecheck, ruff, mypy.
- **Not done / limits:** not tried in a browser by the owner. Block Edit, Define / Manage Attributes and Synchronize need block definitions the web view does not carry: shown greyed with the reason. INSERT copies a block that is in the drawing (no block list by name). Layer states are kept in the browser, not on the server.
- **AutoCAD-exact phase 7 (session D, 2026-11-26, branch feat/cad-exact-4):** every existing command reviewed against AutoCAD 2D and the gaps fixed (ADR-055 part 9). Tests: web 95 files / 990 pass, tsc, eslint. Not tried in a browser by the owner.
- **AutoCAD-exact drawing screen, all four parts merged (session E, 2026-11-26, branch `feat/cad-exact`):** A = layout, selection, grips, Properties palette (ADR-055 part 10); B = status bar 2D with object snaps / tracking / Ortho / Polar / Dynamic Input and one Undo / Redo for edits and screen states (part 11); C = Text panel (TCASE, TORIENT, TEXTFIT, TXT2MTXT, TCOUNT, TCIRCLE, TEXTMASK), TABLE with the Insert Table dialog and HATCH with the «Hatch Creation» tab, new screen-only corrections `set_text_format`, `add_table` and the wider `add_shape` (parts 7-8); D = every existing command reviewed against AutoCAD 2D (part 9). The status bar's Transparency toggle now draws hatches opaque when off. Tests: web 107 files / 1096 pass, tsc, eslint; API 59 files / 724 pass, tsc; shared 575; i18n 4; mobile tsc; worker ruff + format clean, pytest 506 pass / 106 skipped / 4 fail (the Linux-only converter tests on Windows), mypy 2 errors in `view_process.py` (Windows-only `resource`). Limits are listed in ADR-055 parts 7-11. Not tried in a browser by the owner.

#### AutoCAD-exact drawing screen, round 2 (ADR-060; branch `feat/cad-r2`, 2026-11-26)
- **Speed (items 26, 30):** spatial index, bounded snaps, pointer store outside React, once-per-frame hover, cached base layer from 300 entities, capped ghosts, grid hidden when too dense. On a 60,000-object scene a snap query went from ~3 s to ~5-8 ms warm.
- **Snaps (25, 27, 28):** grips take Object Snap; JOIN pre-check; FROM, M2P, Shift+right-click menu; Arabic keyboard layout. **Screen (20-24, 29):** ribbon ▾ slide-out, floating command line, icons-only tab strip, no canvas focus ring, one palette at a time, AutoCAD shortcuts and in-page clipboard.
- **Tests:** web 116 files / 1155 pass, tsc, eslint, i18n 4, prettier clean. API / shared / mobile / worker untouched. Not done: deferred PER/TAN at the first point, TT, point filters. Not tried in a browser by the owner.

#### AutoCAD-exact drawing screen, round 3 (ADR-061, ADR-062; branch `claude/cad-r3-solo-c9328a` = `feat/cad-r3` + phases 2B / 2C / 3E, 2026-11-27)
- **Objects (item 36, ADR-061):** items drawn, pasted or copied on the page are objects: picked, gripped, snapped, styled and edited by every Modify command, before and after «حفظ» (`NEW-<ref>` / `FIX-<id>` handles); withdrawing cascades to dependants; true circles / arcs; QSAVE keeps edit mode.
- **Speed (audit 10):** saves in chunks of 200, selection layer, wheel bursts, crosshair outside React, culling by where objects are now.
- **Selection / Properties (2A, 2D, items 31, 31b, 32, 34, 35):** equal-width ribbon panels with ▾ for what does not fit, map-pin markers icon, Properties and MATCHPROP as AutoCAD with current properties for new objects, a pick in edit mode shows grips only.
- **Grips (2B, item 33, ADR-062):** real vertices and arc-segment middles, bulges kept, arc grips, grip modes cycled by Enter / Space with Base point / Copy / Undo / Reference / eXit, Shift+click hot grips, polyline grip menu.
- **Command line (2C):** AutoComplete, input recall and recent commands, ZOOM / PAN / REGEN / U / UNDO / REDO / OOPS, transparent 'ZOOM / 'PAN, ID / DIST / AREA / LIST / MEASUREGEOM, QSELECT, EXTEND, EXPLODE, PEDIT basics, ARRAYPOLAR, ARRAYPATH, CHAMFER, Utilities and Clipboard panels.
- **Robustness (3E):** autosave of unsaved edits per drawing file with recovery on entering edit mode.
- **Not done (still different from AutoCAD):** see `round3-done.md` in the session notes and ADR-062 consequences: MTEXT in-place editor, more dimension kinds, HATCHEDIT, table cells after save, Dynamic Input fields, ellipse / spline grips, associative arrays. Not tried in a browser by the owner.

### Phase 5 — QC, takeoff and certificates (started 2026-11-28, owner «نفذ»; ADR-063)
- **Plan:** all owner questions were answered on 2026-11-28, one at a time. The work is in 7 parts, one PR each. Android is not touched.
- **Done (part 1, contracts):** shared contracts and ADR-063:
  - exact decimal math (no rounding; rounding for display only);
  - per-line review: approve / reject / return, the history, the supervisor's correction on the web;
  - takeoff figures;
  - client certificate: scope, draft → issue → versions → client approval, totals;
  - contractor certificate;
  - permissions `execution:review` / `certificates:read` / `certificates:write`;
  - work-order governorate, contract VAT %, domain events.
- **Not done:**
  - parts 2–7: QC review API + web, takeoff, client certificate, certificate files, contractor certificate, materials + cross-connection;
  - the dashboard and the daily report, which come after the certificates.
- **Test report:**
  - `turbo run typecheck lint test` for shared + web: shared 611 / 611, web 1300 / 1300.
  - API unit tests: 738 / 738.
  - API and mobile typecheck pass.
  - API integration tests run in CI (Docker).
- **Known issues:** the assumptions in ADR-063: update status derived from its lines, material lines reviewed, overlapping drafts refused, VAT % needed to issue, contractor certificate edits.
- **Acceptance criteria met:** not yet (phase in progress).
- **Part 1 merged:** PR #81 (merge 4266846), 2026-11-28.
- **Done (part 2, QC review):**
  - migration `0032_line_review.sql`: append-only `execution_line_decisions` and `execution_line_corrections`, view `execution_line_state`, backfill of old update-level decisions, contractor-cap triggers per line;
  - `POST /projects/:p/execution-review/decisions` (bulk, all or nothing, ABOVE_WORK_ORDER confirm) and the supervisor's `PUT …/execution-updates/:u/lines/:n/correction`;
  - the update list carries the line state, history, `canReview` / `canCorrect` and the `lineStatus` filter;
  - per-line quantities in the contractor cap, ITEM_OVERRUN, the catalog and the contractor portal;
  - web: per-line review on «الشغل المسجّل» (status, history, approve / reject / return with reason, bulk approval, above-work-order warning, supervisor «صحّح الكمية»), proxy allow-list, ar / en / fr.
- **Part 2 tests:** shared 611, API unit 757, web 1326, mobile 181 (unchanged app); new `line-review.int-spec.ts` 18 / 18 on PostGIS. Locally one older test (`sync.int-spec.ts` oversized photo upload) ends with ECONNRESET on Windows; CI is the judge.
- **Part 2 assumptions:** a returned line still counts toward the caps (only rejected frees quantity); a correction over the contractor cap → `CONTRACTOR_QUANTITY_EXCEEDED`; LINE_IN_CERTIFICATE is enforced from part 4.
- **Part 2 merged:** PR #82 (merge bf34b41), 2026-11-29.
- **Done (part 3, takeoff; branch `feat/phase5-takeoff`):**
  - contract: takeoff per work order (`GET /projects/:p/work-orders/:wo/takeoff`), `lineNo` on each row, contract quantity / work type null when a line has no contract item;
  - API: new `finance` module; per item executed (lines not rejected) and accepted (approved) at the quantity in force, kept apart; current / cumulative / remaining / % / «تجاوز أمر التكليف» only from the shared `takeoffFigures`; filters work type, site, contractor (they narrow executed / accepted only); `certificates:read` (admin, pm);
  - previous (invoiced) and «مخصوم من العميل» are 0 until part 4 (one port, `InvoicedQuantitiesPort`, swapped there);
  - web: «الحصر» page from the work-order page (shown with `certificates:read`), exact quantities (no rounding), above-work-order rows marked, filters in the query string, ar / en / fr.
- **Part 3 tests:** new `takeoff.int-spec.ts` 12 / 12 on PostGIS; use-case unit spec 3; API unit 760; web 1334.
- **Part 3 merged:** PR #83 (merge 59d4ad3), 2026-11-29.
- **Part 4 owner decisions (2026-11-29, in ADR-063):** Secondary element → cabinet by its zone (route: largest length share); work outside every zone blocks the issue; التخطيط taken automatically with its drawing's work, warning when missing; General scope = any element.
- **Done (part 4, client certificate; branch `feat/phase5-client-certificate`):**
  - contract: `mainElements` (was `mainRoutes`), `confirmNoPlanning`, `checks` (planningMissing / outsideZone), reasons `ELEMENT_NOT_FOUND` / `OUTSIDE_ZONE_WORK` / `PLANNING_MISSING`, certificate options, `attrs.zoneCabinet`;
  - worker: `zoneCabinet` from zone FACES (polygonize of the noded zone lines; a face owns a cabinet when it holds exactly one); Al-Fath: 7 / 8 cabinets, 208 / 237 routes; cabinet 1-2's zone line stops 0.84 m short, so its 29 routes are outside every zone (shown as the error);
  - migration `0033_client_certificates.sql`: contract VAT %, work-order governorate, certificates, gap-free counter per contract, frozen versions / lines / sources (append-only), client approval columns set once;
  - API: options, list, detail, draft create / edit / delete, issue, revisions (same number, reason), client approval (final); planning auto, outside-zone error, cap at the work-order quantity, add-back cuts, exact money (`certificateTotals`, علاوة null); real invoiced / «مخصوم من العميل» in the takeoff; LINE_IN_CERTIFICATE locks review decisions;
  - web: «المستخلصات» (list, picker, certificate page with totals rounded for display only, checks, issue, revision, client approval, history), contract VAT % field, work-order governorate field, ar / en / fr.
- **Part 4 merged:** PR #84 (merge ceebcff), 2026-11-29.
- **Part 5 split (owner, 2026-11-29):** 5-A works invoice on the client's Excel; 5-B civil and installations sheets; 5-C Word → PDF documents; the materials sheet moves to part 7.
- **Done (part 5-A, client invoice Excel; branch `feat/phase5-invoice-excel`):**
  - contract `finance/invoice-template.schemas.ts` (labels, normalised matching, template, invoice file, conflict reasons); work-order `allowancePercent`; event `contract.invoice_template_uploaded`;
  - migrations `0034_contract_invoice_templates.sql` (append-only templates per contract, version keeps its template) and `0035_work_order_allowance.sql` (work-order علاوة %, frozen on each certificate version);
  - API: `PUT` / `GET /admin/contracts/:c/invoice-template` (labels found / missing), `GET /projects/:p/certificates/:id/invoice.xlsx?version=` — header values after the labels, civil / installation rows inserted with the template's style, planning section «ثالثاً: أعمال التخطيط» added only when there are planning lines, client formulas kept with ranges extended, allowance % (work order) and VAT % (contract) written into the client's formulas, cached results = frozen totals, recalculation on open;
  - web: «قالب فاتورة العميل» card on the contract page, «تنزيل فاتورة الإكسيل» per version on the certificate page, «نسبة العلاوة %» on the work order, ar / en / fr.
- **Part 5-A not checked:** opening a filled file in real Excel (only structural checks: exceljs reload, well-formed XML, shared formulas).
- **Part 5-A tests:** shared 619, API unit 832, web 1396 / 1398 in the full run (2 drawing-viewer tests timed out under load, 118 / 118 when run alone; no change in that area); int specs invoice-excel + client-certificate + work-orders 72 / 73 (the work-orders delete test needs TEMP on the same drive locally).
- **Part 5-A merged:** PR #85 (merge d4170cd), 2026-11-29.
- **Done (part 5-B, takeoff sheets; branch `feat/phase5-takeoff-sheets`):**
  - owner 2026-11-29: work recorded on the cabinet itself is its own row «الكابينة» in both sheets;
  - contract `finance/takeoff-sheets.schemas.ts` (kinds civil / installation, `?version=`, reasons `NOT_ISSUED` / `VERSION_NOT_FOUND` / `NOTHING_OF_KIND`, file name); no migration (0036 still free);
  - API: `GET /projects/:p/certificates/:id/sheets/:kind.xlsx?version=` from the version's frozen sources only. Route ends → the cabinet / box / joint / room within 1 m (PostGIS, nearest), else a bare node; a ring counts as the route it sits on. Civil: per cabinet one page per «مسار في الكابينة» (routes reached from one route leaving the cabinet, walked outward, pages ordered by their lowest box), rows from → to, box / joint work on the row of the route reaching it, L / W / D shown when the lines were typed with dimensions and taken whole; cabinet page = one row per page + «الكابينة» + total. Installations: rows «الكابينة», then Cab → element (route and box work together), A4 pages (25 rows portrait, 14 landscape above 8 item columns) with page totals; cabinet page = one row per page + total. General = «رئيسي» (rows walked from the end element of the lowest name, A4 pages). «الإجمالي» = one row per cabinet + «رئيسي» + client cut added back; the builder refuses a book that does not equal the certificate lines. Only used item columns per page; header site / central / governorate / cabinet / WO / certificate no. / «صفحة رقم X من Y»; footer signatures (no names stored); RTL, A4, fit to one page wide, a page break per page;
  - web: «حصر الأعمال المدنية (Excel)» / «حصر التركيبات (Excel)» next to the invoice on an issued certificate (hidden when the certificate has no line of that kind), 409 messages, ar / en / fr.
- **Part 5-B assumptions (told to the owner):** elements of a cabinet zone not reached from its routes go to a page «عناصر غير متصلة بمسار من الكابينة»; planning lines are not in these sheets; issued versions only; no per-version sheet button in the history (current version only).
- **Part 5-B not checked:** opening the files in real Excel / printing on paper (structural checks only).
- **Part 5-B tests:** shared 622, API unit 848, web 1405 / 1406 in the full run (1 corrections-panel test timed out under load, 12 / 12 when run alone; no change in that area); int specs takeoff-sheets + client-certificate + invoice-excel 28 / 28, line-review passes (work-orders delete test needs TEMP on the same drive locally); lint and format clean.
- **Part 5-B merged:** PR #86 (merge 0ec266a), 2026-11-29.
- **Owner decision (part 5-C, 2026-11-29):** «ايوه». The places in the Word template are found from the words already in its text. The value replaces the brackets or the dots after the word, and a missing word is reported to the admin by name. Plan accepted («نفذ»).
- **Done (part 5-C, Word documents → PDF; ADR-064; branch `feat/phase5-word-pdf`):**
  - Contract `finance/certificate-documents.schemas.ts`:
    - 3 types: warranty / sectorLetter / handover;
    - labels and the required labels per type;
    - the place rule;
    - `formatDocumentTotal` (digits, thousands «,», 3 decimals);
    - normalisation that also unifies Persian ی / ک / ھ;
    - endpoints and conflict reasons.
  - 3 events.
  - Migration `0036_certificate_documents.sql`:
    - `contract_document_templates`, append-only per contract and type;
    - `certificate_document_files`: edited uploads and frozen PDFs per certificate version and type, append-only, with sha256 and the template used.
  - API:
    - `PUT` / `GET /admin/contracts/:c/document-templates[/:type]` (labels found / missing);
    - `/projects/:p/certificates/:id/documents`: status list, `GET` / `PUT :type.docx`, `POST :type/pdf`, `GET :type.pdf`, with `?version=`, issued only;
    - JSZip filling of word/document.xml plus headers and footers, across split runs;
    - LibreOffice headless converter: one at a time, fresh profile, 60 s timeout, 503 `CONVERTER_UNAVAILABLE`.
  - API image: `libreoffice-writer-nogui` plus Noto / Liberation / DejaVu / Amiri fonts. CI installs LibreOffice, so the real conversion test runs there.
  - Web:
    - a «قوالب المستندات» card on the contract page: 3 types, missing words named, .docx upload;
    - a «المستندات» block on the issued certificate: per type, Word download / upload of an edited Word / make PDF with a confirmation / PDF download, and 409 / 503 messages;
    - ar / en / fr.
- **Part 5-C assumptions:**
  - The system's Word is not stored; it is made again from the contract's current template on each download. PDF rows record the template used.
  - A null central or governorate leaves its place empty.
  - Date blanks stay empty.
  - File names carry no version.
  - In the warranty sample the sites and central have no label word before them, so they are filled only if the template writes «مواقع (…)» / «سنترال ……».
- **Part 5-C not checked:**
  - a real client / company template (only fixtures built like the 3 samples of certificate 71);
  - the look of the PDF against Word, beyond a LibreOffice run in Docker on the fixtures.

- **Part 5-C merged:** PR #87 (merge 21097ea), 2026-11-30.
- **Done (part 6, contractor certificate; ADR-063 part 6; branch `feat/phase5-contractor-certificate`):**
  - Contract `finance/contractor-certificate.schemas.ts`: header, sections, detail by place, checks, options, files, the contractor's own view; `OUTSIDE_ZONE_WORK` and `VERSION_NOT_FOUND`.
  - Migration `0037_contractor_certificates.sql`: gap-free counter per contractor per contract, frozen versions / lines / detail / sources / PDFs (append-only, sealed once in force), DB checks that a version adds up and takes only the contractor's accepted work.
  - API: `/projects/:p/contractor-certificates` (list, options, draft, issue, revisions, `certificate.xlsx` / `.pdf`), `/contractor/me/certificates` (issued only, latest version); review decisions locked by contractor certificates too.
  - Web: «مستخلصات المقاولين» from the work-order page (list, picker, certificate page, downloads), «مستخلصاتي» in the contractor's home; a revision keeps stored picks the options no longer list; ar / en / fr.
- **Part 6 not checked:** the Excel in real Excel; the screens in a browser against the real API; the PDF by eye on staging (one sample was converted in a container with the same packages).
- **Part 6 tests:** full local run typecheck + lint + test 29 / 29 tasks: shared 628, API unit 934, web 1476 passed (1476); `contractor-certificate.int-spec.ts` 24 passed, 1 skipped (no LibreOffice locally). Ten related int specs together: 150 passed, 2 skipped, 1 failed (`contractors.int-spec`, Windows storage path); `sync.int-spec` photo upload fails locally (path / ECONNRESET, base commit not compared). CI is the judge.
- **Part 6 merged:** PR #88 (merge 7351cfa), 2026-11-30.
- **Fix (client certificate, 2026-11-30):** an edit or revision dropped, without any message, (1) a stored cabinet / element that a newer published version of its drawing removed or renamed and (2) a client cut the issued certificate itself had added back (or refused it as above the open cut). The picker now offers what the certificate already holds; a cabinet kept this way is shown and can be removed (contractor certificates too). A Main element kept this way is not shown.

- **Fix merged:** PR #89 (merge f13862a), 2026-11-30.
- **Done (part 7-A, materials lists; ADR-065; branch `feat/phase5-materials-list`):**
  - Rule and contracts in `packages/shared/src/materials/`: kind and specs read from the name, works main group per kind, base list of 43 names.
  - Migration `0038_materials.sql` (append-only): admin choices, base-list changes, a contract's own sheet and its rows.
  - API `modules/materials`: `/admin/materials` (list, choice, base), `/admin/contracts/:id/materials` (read, upload, remove the sheet); one shared read of the BOQ main groups with the element-groups page.
  - Web: admin page «المهمات» with a badge of the unread names, the choice editor, and a materials card on the contract's admin page; ar / en / fr.
- **Part 7-A not checked:** the screens in a browser.
- **Found, not changed:** no Excel upload checks for macros or a zip bomb; every importer has the same limits (extension, zip signature, size). For the security review before the phase closes.
- **Part 7-A tests:** shared, API unit and web suites; `materials.int-spec.ts` 29 passed.
- **Part 7-A merged:** PR #90 (merge 4c544d6), on staging, 2026-11-30.
- **Done (part 7-B, installed materials; ADR-065; branch `feat/phase5-installed-materials`):**
  - Contracts and checks in `materials/installed-materials.ts`; migration `0039_installed_materials.sql` (append-only lines, saves, versions, decisions).
  - API: read / save an update's materials, QC decisions per line, cabinets short of patch cords; counts and filter on the updates list.
  - Web: «المهمات» section in each card of «الشغل المسجّل», the review, the filter and the cabinet warning; ar / en / fr.
- **Part 7-B not checked:** the screens in a browser.
- **Part 7-B limit:** a cabinet or box added by As-Built is not in the design, so it has no cabinet key (same as the certificates): no bundle number asked and no patch cord total.
- **Part 7-B tests:** shared, API unit and web suites; `installed-materials.int-spec.ts` 21 passed.
- **Part 7-B merged:** PR #91 (merge dc5d312), on staging, 2026-11-30.
- **Done (part 7-C, the certificate's materials sheet; ADR-065; branch `feat/phase5-certificate-materials`):**
  - Contracts in `finance/certificate-materials.ts`; migration `0040_certificate_materials.sql` (frozen rows per version).
  - API: live rows of a draft, frozen rows of a version, the Excel sheet, and the lock of a taken material line.
  - Web: «المهمات المستخدمة» on the certificate page, the sheet's download, the «في مستخلص» badge; ar / en / fr.
- **Part 7-C not checked:** the screens in a browser and the sheet in real Excel.
- **Part 7-C limit:** a material accepted after its certificate became final, with no works left on that cabinet and part, enters no sheet (owner to decide).
- **Part 7-C tests:** shared, API unit and web suites; `certificate-materials.int-spec.ts` 16 passed.
- **Part 7-C merged:** PR #92 (merge 78b1464), on staging, 2026-11-30. Its limit is gone with ADR-066.
- **Done (one recording, part 1; ADR-066; branch `feat/phase5-one-recording`):**
  - Contracts: a works line carries its materials; migration `0041_line_materials.sql`. The phone code is untouched (the new fields are optional).
  - API: materials stored and checked with the recording, followed by the line's review and certificate; corrected with the returned line; the separate 7-B save / review removed.
  - Web: materials under each works line, corrected with its quantity; ar / en / fr.
- **One recording, part 1 not checked:** the screens in a browser.
- **One recording, part 1 tests:** shared 675, API unit and web suites; `installed-materials.int-spec.ts` 22 and `certificate-materials.int-spec.ts` 18 passed.
- **One recording, part 1 merged:** PR #93 (merge 0db8836), on staging, 2026-12-01.
- **Done (one recording, part 2, the web recording screen; ADR-067; branch `feat/phase5-web-recording`):**
  - Web: «سجّل شغل» (site, drawing, element on the map or list, activity, lines with contractor and materials, date, photos, GPS, save) over the phone's own sync contract; the BFF opens only bootstrap, push and the photo routes; ar / en / fr. No API or migration change.
  - Unfinished saves stay in the browser (IndexedDB) with their photos and are sent again with the same client_op_id.
- **One recording, part 2 checked in a browser (local API, real PostGIS, desktop and phone width):** element from the map, Arabic digits, cable mismatch blocked, photo resized and watermarked, upload cut and finished after a reload, the recording with its materials in «الشغل المسجّل».
- **One recording, part 2 not checked:** a real camera and a real GPS fix, EXIF rotation, staging.
- **One recording, part 2 limit:** an element added by As-Built (not in the design) cannot be picked; a retry is a button, not automatic.
- **Build warning (for the security review):** `next build` warned in an agent's run that Next 16.4.3 has a known vulnerability; not upgraded.
- **One recording, part 2 merged:** PR #94 (merge c4a7905), on staging, 2026-12-01.
- **Done (part 7-D, the cross-connection sheet; ADR-068; branch `feat/phase5-cross-connection`):**
  - Contracts and port rules in `materials/cross-connection.ts`; no migration.
  - API: the list of cabinets with what is missing, and the Excel sheet of a cabinet, read live from the accepted lines; a supervisor only his sites. The takeoff sheets share the route-end reading (`db/route-ends.ts`).
  - Web: «الكروس كونكشن» page (cabinets, missing list with the reviewer's comment, search and reason filter, download); ar / en / fr.
- **Part 7-D checked locally:** the page as a supervisor at phone width, the download through the BFF, the file opened in real Excel.
- **Part 7-D not checked:** staging, a real published drawing.
- **Part 7-D limit:** the phone does not record materials yet, so their columns come from web recordings only; boxes added by As-Built are not in the sheet.
- **Part 7-D tests:** shared, API unit and web suites; `cross-connection.int-spec.ts` 12 passed.
- **Found (for the security review):** Next 16.4.3 has 7 published advisories (medium), fixed in 16.4.5; `next build` and `next dev` stop once with this message in an agent's run. Not upgraded.
- **Part 7-D merged:** PR #95 (merge e66f71f), on staging, 2026-12-01.
- **Done (security review and fixes of Phase 5; ADR-069; branch `fix/phase5-security-review`):**
  - Review of PR #81 to #95: 5 High, 11 Medium, 8 Low; every one fixed except the two left to the owner (below).
  - Migration `0042_phase5_security_fixes.sql`: cap of a revived line, invoiced floor, frozen header and templates of a client version, seals, counters.
  - Files: one guard before every xlsx / docx is read, plain XML only, bounded Word scanner and formulas, LibreOffice without links, secrets or an endless queue, rate limits, uploads cut short.
  - Sessions: cleared browser data, `x-expected-user`, the admin re-read; web messages ar / en / fr.
- **Security fixes checked:** 185 real Excel / Word files on this machine (read only): the project's own files are read; a conversion in Docker made no request to an outside server.
- **Security fixes not checked:** staging; a real client Word template; the converter's timeout kill in the API image; the recording screens in a browser.
- **Security fixes tests:** shared 686, API unit 1133, web and int suites (730 passed, 2 skipped; the 1 failure is the known Windows-only photo upload test).
- **Left to the owner:** QC reads the work order's prices (ADR-011 assumption); Next 16.4.3 is not upgraded (owner); unsent recordings are unencrypted in the browser (a warning at sign-out).
- **Next:** staging trials.

- **Part 4 assumptions:** material lines are not priced; a draft's version counts its edits and issue restarts at version 1; DELETE takes `?expectedVersion=`; approving an item not in the certificate → 422 ITEM_NOT_IN_CERTIFICATE; PLANNING_MISSING also when that drawing's planning was invoiced earlier; the zone snap stays 0.05 m.

### Supervisor app on the web / iPhone (ADR-072; branch `claude/amazing-cerf-nhq3f9`, owner «نفذ ولكن مع الاحتفاظ برضه بلينك تطبيق الاندرويد والمستخدم يبقى ليه الحرية فى الاختيار», 2026-12-02)
- **Why:** iPhone supervisors, no Apple account; the owner needs As-Built editing on iPhone, which the web «سجّل شغل» screen does not have.
- **Done:**
  - `apps/mobile` built for the browser (`expo export --platform web`, base `/field`): web twins `*.web.ts` for the database (WatermelonDB on LokiJS + IndexedDB), files and photos, secure values, the camera (file input with `capture`, canvas watermark, same size / quality / hash), the API address (`https://api.<host>`) and the writing direction. `app.config.js` adds the base only for the web export, so Android reads app.json as before.
  - PWA: manifest (Arabic, RTL, standalone), icons, iOS meta tags, a generated service worker (`scripts/pwa.js`: the export's exact files, versioned by content; network first for pages, cache first for hashed files; never touches the API), no page scroll / zoom on the drawing.
  - Web app: serves `/field/…` (rewrite to its `index.html`, middleware skips it, `sw.js` / `index.html` never cached, hashed files immutable, trailing slash kept); the login card offers «تطبيق أندرويد» and «نسخة الويب (آيفون أو أي جهاز)» with the iPhone steps; ar / en / fr. The web image builds the export (Dockerfile).
  - Fixed on both platforms (found in the browser): re-fit on resize lost the pan; fast moves lost distance; the drawing toolbar now wraps («وضع As-Built» was off-screen); **a supervisor opening offline was sent to sign-in** — the last online profile is kept sealed 7 days (TUNABLE) for the same session user; back / save on a screen opened from its address goes to the drawing; the As-Built panel ≤ 35 % of a short screen.
  - `docs/MOBILE-WEB-APP.md` (Arabic install steps for iPhone).
- **Checked (local API on PostGIS, Chromium with touch at iPhone 15 size; WebKit at iPhone size):** login card with both choices; sign-in, project, drawing download (WebKit too); pick a box under the crosshair; the 5 steps with a work line, GPS 0.1 m / ±4 m, photo from the camera input — the server copy is 1200 × 1600 with the watermark; saved and «وصل للخادم»; As-Built: a new route drawn (78.59 m) and saved, on the server as `add_route` with its note; offline: the app opens from the service worker still signed in, an update with a photo saved offline («لم يُرسل»), the GPS warning above 50 m accepted, sent by itself when the network returned (`GPS_FAR`, 1 photo).
- **Not checked:** a real iPhone (Safari, «Add to Home Screen», camera, GPS, storage kept); offline reload in WebKit (Playwright's WebKit cannot emulate it with a service worker; the worker installs and activates there); staging; pinch zoom with two real fingers.
- **Tests:** turbo typecheck + lint + test 29 / 29 tasks: mobile 226 (new: gestures, resize, profile cache, offline start, service worker generator, web storage, API address, direction, back), web 1756, API unit 1143, shared 700, sync 20, geo 72, i18n 4, ui-tokens 3.
- **Limits (Apple):** sync only while the app is open; data kept only when added to the home screen; the data key lives in the browser (weaker than the phone's keystore).

- **Redesign of the supervisor app (owner 2026-12-02: «تصميم جذاب وسهل للمستخدم واحترافى»; Android and web, same code):**
  - Palette day / night in `shared/ui/theme.ts` (screen canvas, cards, muted text, tinted brand, success / warning / danger with soft backgrounds, soft shadows); a lighter brand blue at night for contrast.
  - New shared parts: `Icon` (line icons on react-native-svg, no new native module, so it ships as an EAS Update), `Card`, `Pill`, `IconBadge`, `SectionTitle`; `Button` with icons and variants primary / secondary (tinted) / outline / danger / ghost; filled `TextField` with icon and focus colour; the language as one segmented control.
  - Screens: sign-in (app mark, card), projects (header with initials, project cards with role, chevron), sync bar (icon by state: synced / waiting / offline / problem), drawing (icon chips, layers as chips with their colours, a bottom sheet with the element and its length, «التخطيط» and «ابعت نقطتي» side by side so the drawing keeps more room), the update wizard (step bar of 5, choice cards with a radio, tinted notices, warnings and problems with an icon, a fixed footer of two equal buttons, the work date on its own line), «في الانتظار» (cards with a coloured edge by state), As-Built tools as chips.
  - No text, test id, rule or flow changed; status is still never colour alone. Checked at iPhone size in day and dark mode (20 screenshots). Mobile 226 and web 1756 tests pass.

### Admin on the phone app (ADR-073; branch `feat/mobile-admin`, owner «ابدأ طبق على طول», 2026-12-03)
- **Done (step 1):** `GET /auth/me` returns `adminProjects` (every project, ids and names) for an active platform admin, empty for others; `MembershipRepository.listAllProjects`; the phone's home (`homeProjects`) lists memberships, then every other project as «مدير النظام», and opens it with the project-wide bundle the server already gives an admin.
- **Tests:** API unit `get-me.use-case.spec.ts` (+2: admin gets every project by name; a non-admin gets none); `auth.int-spec.ts` (admin's `/auth/me` lists the seeded project, the PM's list is empty); mobile `home-projects.test.ts` (3).
- **Not checked:** on a real phone or the iPhone web app against staging; the size of a whole-project bundle on a large project.
- **Done (step 2, branch `feat/mobile-admin-review`, on top of step 1):** «مراجعة الشغل» on the phone: a button on each project card for a platform admin or a PM / QC / admin of the project (`mayReviewProject`), opening a screen outside the project's layout (no bundle download) that lists the updates with pending lines (`GET …/execution-updates?lineStatus=pending`, 20 a page) and decides a line or a whole update (`POST …/execution-review/decisions`): approve, reject or return with a reason, the counts the reviewer saw sent as the lock, the ABOVE_WORK_ORDER warning confirmed on the screen, the web's conflict texts. Online only. The phone's API client gained `call` (any authenticated JSON call, same refresh) and `ApiError.details`.
- **Step 2 tests:** mobile `review-inbox.test.ts` (who may review, lines to review, decision input, reason required, conflict reasons) and `review-api.test.ts` (paths and bodies).
- **Step 2 not checked:** the screen on a phone against staging; the material problems of a line (ADR-066) are shown as a general failure on the phone (fixed on the web).
- **Done (step 3, branch `feat/mobile-admin-asbuilt`, on top of step 2):** a second tab «تعديلات As-Built» on the same review screen: the pending edits (`GET …/asbuilt/edits?status=pending`, 20 a page) with the tool, element type, supervisor, proposed length and label, the note, and each flag with the web's explanation; approve (`POST …/approve`) or reject with a reason (`POST …/reject`). One's own edit shows no buttons (SELF_REVIEW); an edit flagged BASE_OUTDATED can only be rejected; NOT_PENDING / STALE_BASE / SELF_REVIEW refusals show the web's texts and reload the list. The comparison drawing stays on the web. Online only.
- **Step 3 tests:** mobile `asbuilt-review.test.ts`, `asbuilt-review-api.test.ts`, and `ReviewScreen.test.tsx` (approve one line with the lock counts, reason required to reject, the whole update sent again after confirming ABOVE_WORK_ORDER). Local run: mobile typecheck and lint clean, `src/features/review` 19 / 19, `auth` / `contractor` / `projects` suites pass; API typecheck clean, identity unit tests 77 / 77.
- **Not checked:** on a phone or the iPhone web app against staging.

### Management screens on the phone (ADR-074; owner «شاشات جديدة للتطبيق», 2026-12-03)
- **Plan:** five parts, one PR or more each: 1 As-Built comparison drawing; 2 takeoff and certificates; 3 users, assignments and contractors; 4 contracts, BOQ and prices; 5 drawings (upload, placement, publishing). Same API routes and permissions as the web; online only.
- **Done (part 1, branch `feat/mobile-admin-asbuilt-drawing`):** «اعرض الرسمة» on each As-Built edit of the phone's review screen loads `GET …/asbuilt/edits/:id` and draws the design (dashed, squares), the approved state (thin, circles) and the proposal (thick, diamonds) with `react-native-svg`, north up, a scale bar, the web's legend texts, the design code and length, and the exact signed difference (`subtractExact`).
- **Part 1 tests:** `comparison-drawing.test.ts` (fit and north up, single-point window, scale bar, signed exact difference); `src/features/review` 23 / 23; mobile `tsc` and `eslint` clean.
- **Part 1 not checked:** on a phone against staging.
- **Done (part 2-A, branch `feat/mobile-admin-certificates`):** «المستخلصات والحصر» on the project card for a platform admin or the project's admin / PM (`certificates:read` / `write`), opened outside the project layout (no bundle download). Tabs: the client certificates (number or «مسودة», status, grand total, lines, version) and the takeoff (the only work order opens at once; else pick one; per item: work-order quantity, executed, accepted, previous, current, cumulative, remaining, % done, open client cut, «تجاوز أمر التكليف»). A certificate shows its checks (outside zone, planning missing, VAT % missing), totals (3 decimals) and lines (2 decimals), and history; a draft is issued (date, confirm no planning; blocked like the web) or deleted after a confirmation; an issued one gets the client approval (date, quantity per line, note; above the line or a bad number refused before sending). «مستخلص جديد»: sites, then the Secondary cabinets and General elements with their part (a part offered only when open), saved as a draft that opens. A VERSION_CHANGED answer reads the certificate again and keeps the message. `AuthApi.call` now sends PUT / DELETE and reads a 204 as null.
- **Part 2-A tests:** `finance.test.ts` (who sees it, conflict reasons, scope, approval, Cairo date), `finance-api.test.ts` (routes and bodies), `FinanceScreen`, `CertificateScreen`, `NewCertificateScreen` tests, the client's DELETE / 204 test; mobile 275 / 275, `tsc` and `eslint` clean.
- **Part 2-A left to 2-B:** revisions, client cuts, draft scope edits, files, contractor certificates. **Not checked:** on a phone against staging.
- **Done (part 2-B, branch `feat/mobile-admin-certificates-2b`):** a draft's «تعديل المحتوى» (`PUT …/scope` with the version read) and an issued certificate's «تعديل» (`POST …/revisions`: reason required, optional issue date, the no-planning confirmation when the server answers PLANNING_MISSING); client cuts added back (exact compare with what is open, zero refused); the stored scope kept as on the web (`optionsWithStored`, a stored General element the options no longer list is not dropped). Files of an issued certificate, per version: the Excel invoice, the civil / installation takeoff sheets, the materials sheet, and the three Word documents with their PDF; «عمل PDF» after a confirmation. Each file is downloaded with the token (`AuthApi.download`, one refresh on TOKEN_EXPIRED, the 409 reason kept) and handed to the system share sheet (`expo-sharing` 58.0.20, loaded on first use so an older APK only says «نزّل آخر APK»; the iPhone web app saves the file instead). Contractor certificates: a third tab with the list; the page (header, totals per section, lines, detail per place, outside-zone check, history), issue / delete / edit of a draft, revision of an issued one, its Excel / PDF; the scope screen picks the contractor first (fixed after creation), then whole cabinets and General elements with his open work.
- **Part 2-B tests:** `files.test.ts` (names as the web, each family's 409 reasons, converter down, old app, offline), `contractor.test.ts`, more `finance.test.ts` (cuts, stored scope), `finance-api.test.ts` (every new route and file path), `CertificateScreen` (share the invoice, old app, make a PDF), `NewCertificateScreen` (edit, revise needs a reason), `ContractorCertificateScreen`, `ContractorScopeScreen`, `FinanceScreen` (contractor tab), the client's download test; mobile 301 / 301, `tsc` and `eslint` clean.
- **Part 2-B not done:** uploading an edited Word from the phone (needs a file picker; part 5 brings one). **Not checked:** on a phone against staging; the share sheet on a real Android needs the new APK.
- **Done (part 3-A, branch `feat/mobile-admin-people`):** «الإدارة» on the home screen for a platform admin only (route guarded too): every user (active first), search by name or email, «مستخدم جديد» with the web's checks (`CreateUserRequestSchema`: email, name, initial password 12–128, language; no email is sent), stop after a confirmation and restart; platform admins get no button (managed by the server command). «فريق المشروع» on the project card for a platform admin or the project's admin / PM, outside the project layout (no bundle download): the admin sees the team (role, email, stopped flag), adds an active non-admin user with a role (PM, supervisor, QC; a user already holding that role is not offered) and removes one after a confirmation; the admin and the PM see the supervisors' sites (ADR-054), grouped by work order, one save replacing a supervisor's sites. The server's reasons (EMAIL_TAKEN, ALREADY_ASSIGNED, USER_INACTIVE, USER_IS_ADMIN, CONTRACTOR_ACCOUNT, not a supervisor, a site of another project) show in words; the web's texts are reused, new ones under `mobilePeople`.
- **Part 3-A tests:** `people.test.ts` (who sees it, the user checks, error texts, who may be assigned, team order, site toggle), `people-api.test.ts` (routes, methods, bodies), `UsersScreen` (list, create with a server reason, stop needs the confirm, restart), `ProjectTeamScreen` (a PM sees only sites and saves, a failed save, an admin assigns and removes); mobile 314 / 314, `tsc` and `eslint` clean.
- **Part 3-A left to 3-B:** contractors (list, new, edit), their registrations on a work order, lines (quantity, dated price, remove) and login accounts. The contractor Excel import needs a file picker (part 5). **Not checked:** on a phone against staging.
- **Done (part 3-B, branch `feat/mobile-admin-contractors`):** «الإدارة» has two tabs, users and «المقاولين الباطن»: the shared list (name, contact, phone, register, tax card, work orders), a new contractor and an edit with the web's checks; the edit sends the version read, so another user's change answers STALE_VERSION in words with a reload. «فريق المشروع» has a third tab, the project's contractors: each registration (date, contact, exact total = Σ quantity × latest price) and its lines (code, description, scope or whole line, quantity, current price and date, price history). A platform admin changes a quantity (capped at what is free for the scope plus what the line holds), adds a dated price (after the latest date, at most the room left under the contract price), removes a line (not the last one) or the registration after a confirmation, and manages the contractor's login accounts (list, new with the initial password, stop / restart). A PM reads only (`GET /projects/:id/contractors`). Every 409 reason shows in words with its figures (the web's texts). `AuthApi.call` now sends PATCH.
- **Part 3-B tests:** `contractors.test.ts` (contractor checks, quantity cap with Arabic digits, dated price, exact total, 409 texts), `contractors-api.test.ts` (every route, method and body), `ContractorsScreens.test.tsx` (create, stale edit, PM read-only, quantity / price / remove line, a 409 reason, accounts), the 3-A tests moved to `AdminScreen`; mobile 326 / 326, `tsc` and `eslint` clean.
- **Part 3-B not done:** registering a contractor and uploading his lines need the Excel sheet: on the web until part 5 brings a file picker (the screen says so). **Not checked:** on a phone against staging.
- **Done (part 4, branch `feat/mobile-admin-contracts`):** «الإدارة» has a third tab, «العقود»: every contract (number, name, status, client, total, items, projects, VAT %) and a new empty draft that opens at once (the web's checks; the currency upper-cased and fixed). A contract page shows the header and VAT % (missing VAT said in words, since certificates need it) with an edit; the BOQ line by line, indented under its parent codes, with search, «only ungrouped» and 40 lines at a time; on a draft: add a priced item or a heading, edit, delete after a confirmation, and a repeated code needs «إبقاء كبند منفصل» (asked before sending, or when the server answers DUPLICATE_CODE); each priced line's group (main / sub, rule or manual, the rule's suggestion, the names already used as quick picks, back to the rule), on a draft or an approved contract; the final approval after the web's explanation, and when the server refuses it the ungrouped codes are listed. Every write sends the version read; STALE_VERSION offers a reload.
- **Part 4 tests:** `contracts.test.ts` (new / edit checks with Arabic digits, line and heading checks, repeated code, depth, groups, server answers), `contracts-api.test.ts` (every route, method and body), `ContractScreens.test.tsx` (create opens, stale VAT edit reloads, repeated code needs «keep separate», delete and group, approval lists ungrouped codes, approved contract locked); mobile 338 / 338, `tsc` and `eslint` clean.
- **Part 4 not done:** the BOQ Excel import, the invoice and Word templates and the contract attachments need a file picker (part 5; the screen says so). Creating a project (work order) under a contract stays on the web. **Not checked:** on a phone against staging.
- **Done (part 5-A, branch `feat/mobile-file-picker`):** a file picker on the phone (`expo-document-picker` 58.0.5, loaded on first use: an APK without it only says «نزّل آخر نسخة APK»; the iPhone web app uses a hidden file input). It answers the picked file or tells a wrong extension (Android does not know .dwg / .dxf types, so the name is checked). `AuthApi.upload` sends a multipart form with the token and builds the form again for the one retry after TOKEN_EXPIRED. «الرسومات» on the project card for whoever reads drawings (platform admin, project admin / PM / QC), outside the project layout: every site of the work order with its drawings (General / Secondary n, publishing state, current file and how far the server got reading it), what the site still lacks, and the page asks again every 5 s while a file is being read. An admin / PM uploads into a site: the site's General (only when it has none), a new Secondary, or a new version of one of its drawings, then a .dwg / .dxf picked from the phone (`POST …/cad-files?siteId&kind&target[&drawingId]`); each refusal (GENERAL_EXISTS with the current file, DRAWING_UNASSIGNED…) shows the web's words. A file's reading result: status, format, size, counts, warnings with their figures, the failure reason, the converter log, and «إعادة المعالجة» for admin / PM. Drawings from before sites are linked to a site; an unpublished drawing is withdrawn after a confirmation. QC reads only. New texts under `mobileDrawings` (ar / en / fr).
- **Part 5-A tests:** `pick-file.test.ts` (picked, cancelled, wrong extension, old app), the client's upload test (multipart, form rebuilt on retry), `drawings.test.ts` (who reads / writes, upload choices, states, refusal texts), `drawings-api.test.ts` (routes, upload query and form), `DrawingsScreen.test.tsx` (upload a new Secondary, a new version refused in words, wrong file and old app, QC reads warnings only, failed file and reprocess, withdraw refused, link a drawing to a site); mobile 356 / 356, `tsc` and `eslint` clean.
- **Part 5-A not done:** building and publishing revisions (5-B), placement — control points, KML / KMZ, map preview (5-C), and the uploads waiting for the picker: BOQ and contractor Excel, invoice and Word templates, contract attachments, an edited Word (5-D). **Needs a new APK** (the picker is a native module; app version not bumped in this PR). **Not checked:** on a phone against staging.
- **Done (part 5-B, branch `feat/mobile-drawings-publish`):** on «الرسومات», each drawing opens its revision (the open one, else the last published): state, failure reason, counts per feature type and route length, changes against the last published revision, text links to review, and the drawing errors per code with what fixes them (blocking first). A draft or failed build is discarded by admin / PM after a confirmation. Each site opens «قائمة فحص النشر» (`GET …/sites/:siteId/publish-readiness`): the drawings that go out together (draft / published / not ready), every check with ✅ / ❌ and a word (switched-off steps hidden while ok), the installation and box-type issues, the cabinets comparison and names in other sites, the warnings; open items need the acknowledgement switch; «نشر الموقع» (admin / PM) publishes all the site's drafts with one number (`POST …/design-revisions/:id/publish` on the site's first draft), and every 409 reason shows the web's words with figures. The page asks again while a revision is queued or building. QC reads only. Texts under `mobileDrawings`.
- **Part 5-B tests:** `publish.test.ts` (publish allowed, hidden checks, states, refusal texts), `publish-api.test.ts` (routes, methods, bodies), `DrawingsScreen.test.tsx` (+4: checklist and publish after the acknowledgement, refused publish in words, QC reads a locked checklist, a draft's errors and discard); mobile 365 / 365 (5 older screen suites only time out under full-run load and pass alone), `tsc` and `eslint` clean.
- **Part 5-B not done:** building a revision and rebuilding need the saved mapping (5-C, with placement); fixing drawing errors, text-link review and the drawing viewer stay on the web (the screen says so). **Not checked:** on a phone against staging.
- **Done (part 5-C1, branch `feat/mobile-drawings-mapping`):** a processed current file on «الرسومات» opens «ربط الطبقات والبناء» (`GET / PUT …/cad-files/:id/mapping`). Layers, the most drawn first (empty ones on request, search by name, 40 at a time), each with what it becomes (feature types, label, background, ignore; zone only in a Secondary), the cabinet role Main / Sub (required), status new / existing and kind for a feature type, what its texts mean (the roles of the file's kind that fit the target) and a route's ways (1–288). Before the first save the server's suggestions fill it, with suggested text roles and ways and the block / text suggestions, as on the web; once saved, the saved rules are read and block / text rules and the placement are sent back unchanged (edited on the web). The source EPSG (saved, else detected, else the project's; WGS 84 / UTM only). Save sends the version read; then «بناء مراجعة» (`POST …/design-revisions`) or, when the drawing has a draft, «إعادة البناء» (`POST …/rebuild`, the draft is replaced); every 409 / 422 reason in the web's words, with «إعادة التحميل» when the mapping moved on. QC and a non-processed file read only.
- **Part 5-C1 tests:** `mapping.test.ts` (start from suggestion / saved rules, target change drops what no longer fits, EPSG / ways / role / zone / kind checks, saved version and unit kept, refusal texts), `mapping-api.test.ts`, `DrawingsScreen.test.tsx` (+2: map a cabinet layer, save and build; rebuild a draft and offer a reload); mobile 374 / 374, `tsc` and `eslint` clean.
- **Part 5-C1 not done:** block and text rules, handhole type aliases and the installation question stay on the web; the placement (control points, KML / KMZ, map preview, cabinets from the General) is part 5-C2. **Not checked:** on a phone against staging.
- **Done (part 5-C2, branch `feat/mobile-drawings-placement`):** «ربط الطبقات والبناء» gains «وضع الرسمة على الخريطة», saved with the mapping (the `placement` of the same PUT; save stays on while it changed). Source CRS (project / Egypt Red Belt, Red Belt suggested on a first visit when detected); control points with their error in metres solved on the phone exactly as the build (`@ftth/geo`), the outlier mark, use / leave out / remove, «fit scale» with two points, the summary (points used, scale, rotation, scale warning; degenerate and conversion errors). A point is added from a drawing item (`GET …/mapping/placement-drawing`, search by code or nearby text) or a typed X/Y, with a Lat/Lon typed (Arabic digits and comma read) or filled from the phone's GPS («موقعي الحالي»); a KML or KMZ picked from the phone (read by its tags, KMZ unzipped with `fflate`, pure JS) lists its Point placemarks matched to items (a unique code / nearby text suggested, change or clear), then adds the matched ones as `kml` points; a Secondary brings «كبائن الرئيسي» (`GET …/placement/general-cabinets`), replacing earlier cabinet points, with the 409 reasons in the web's words. A preview draws route lines, items and each point's drawn and true spot in project metres (no base map).
- **Part 5-C2 tests:** `kml.test.ts`, `placement.test.ts`, `mapping-api.test.ts` (+1), `MappingScreen.test.tsx` (6: item + GPS point saved, bad / Arabic Lat/Lon, KML matched and saved, not a KML, General cabinets with a refusal, General / unsaved mapping); mobile 390 / 390 (`ContractorsScreens` times out under the full run only, passes alone), `tsc` and `eslint` clean.
- **Part 5-C2 not done:** the hand adjustment (Move / Rotate / Scale) is kept as saved and edited on the web; the field GPS proposals (accept / reject) stay on the web; no base map in the preview. KMZ needs no new APK; the KML picker does (as 5-A). **Not checked:** on a phone against staging.
- **Done (part 5-D1, branch `feat/mobile-other-uploads`):** a contract on the phone (platform admin) shows its files under the BOQ: the client's invoice template (file, who uploaded, the labels it lacks in the client's Arabic words or «usable», upload / replace an .xlsx, `PUT …/invoice-template`), the Word template of each certificate document (warranty, sector letter, handover; missing labels; upload / replace a .docx, `PUT …/document-templates/:type`), and the PDF attachments (open / share, upload a PDF, delete after a confirmation; the imported source is kept, as on the web), the contract read again after each change. An issued certificate's documents gain «رفع Word معدّل» (`PUT …/documents/:type.docx?version=n`), showing who uploaded the edited Word. Files are picked from the phone; a wrong type or a file over 5 MB is refused before sending, and the server's refusals (NOT_XLSX, NOT_DOCX, UNSUPPORTED_FILE, IMPORT_SOURCE_PROTECTED) show the web's words.
- **Part 5-D1 tests:** `contract-files-api.test.ts`, `contract-files.test.ts`, `ContractFiles.test.tsx` (4: invoice template with wrong type / too big / missing labels, Word template refused then saved, attachments upload / share / delete with the source kept, not a PDF and an old app), `finance-api.test.ts` (+1), `CertificateScreen.test.tsx` (+1: edited Word); mobile 399 / 399 with two workers (the full parallel run times out screens at random on this machine), `tsc` and `eslint` clean.
- **Part 5-D1 not done:** the BOQ Excel import and the contractor registration / lines sheet (part 5-D2). **Needs the new APK** for the picker (as 5-A). **Not checked:** on a phone against staging.
- **Done (part 5-D2, branch `feat/mobile-excel-imports`):** the web's Excel import on the phone, for a draft contract's BOQ («استيراد من Excel» on the contract) and a subcontractor's sheet (on the project's contractors: «تسجيل مقاول من شيت» with the contractor — one already registered cannot be chosen — and the date, or lines added to a registration). An .xlsx (10 MB at most) is picked and read by the server without saving (`POST …/import/preview`, payload before the file); the sheet, header row and each column can be changed, then the file is read again; the summary with the exact total; repeated codes of a contract need «exclude» or «keep»; every row with its issues, filtered (all, errors, warnings, excluded), left out one by one or every row with errors; a contract's replace must be confirmed. The commit sends the same file with the decisions (`POST …/import`); IMPORT_INVALID lists what the server found, other refusals use the contract / contractor words. The wizard's rules are the web's pure model, copied without the work-order header. The two «on the website» notes are gone.
- **Part 5-D2 tests:** `import-api.test.ts`, `import-wizard.test.ts` (exact sum, contract blockers and payload, re-read needed, contractor payload), `ContractScreens.test.tsx` (+2: import with errors left out, a kept code, the replace confirmed and IMPORT_INVALID; a wrong file and a re-read after a column change), `ContractorsScreens.test.tsx` (+2: register a contractor from a sheet; add lines; a PM has no import buttons); mobile 407 / 407 (`--maxWorkers=2`), `tsc` and `eslint` clean.
- **Part 5-D2 not done:** importing a new work order stays on the web (outside ADR-074 part 5). **Needs the new APK** for the picker. **Not checked:** on a phone against staging.

### Safari trial fixes and the work order on the phone (owner «انا شايف نعمل كل المؤجلات لاني حابب اشتغل امر التكليف علي التطبيق او سفاري», 2026-12-08)
- **Done (PR #122, merged 2026-12-08):**
  - The file chooser no longer spins after backing out with no file: it answers on `cancel` or on focus with no file.
  - Lists read again on return: admin contracts, the finance certificate lists, and home (`refreshMe`).
  - The column screen «الجدول وتنسيق الأعمدة»: one line per field with a box. It is the iPhone's own `<select>` on the web and a sheet on Android. A red box shows the reason.
- **Done (ADR-075, branch `feat/mobile-work-order`):**
  - **Projects in «الإدارة»** (platform admin): every project with its contract. «مشروع جديد» has the web's fields (name, contract, EPSG and language, suggested from the existing projects) and then opens the new project's work order.
  - **«أمر التكليف» on a project card** (platform admin, project admin, PM).
    - With no work order and an approved contract, the user picks one of two ways:
      - by hand: the header, then lines from the contract, a quantity each. Above what is left is a warning; the server decides.
      - «استيراد من Excel»: the header above the BOQ wizard. Only the code and quantity must be mapped (ADR-044), and the header blocks the commit until its number is typed.
    - With no contract, or a draft contract, the screen gives the web's reason.
  - **The work-order page:**
    - the header, edited with the version read; a change made meanwhile gives «reload»;
    - the lines: the quantity, lines added from the contract (one call per line, as the web), and delete after a confirmation;
    - the PDF attachments, sharing the contract's card: upload, open and share, delete; the imported source is kept;
    - «تعديل المواقع»: names typed one by one and an .xlsx table (first column) merged into the list; «حفظ» replaces the list.
  - Online only. Same routes as the web. No API or schema change.
- **Tests:**
  - `work-orders.test.ts` (8): who may write, the header with Arabic digits, the changed fields only, the line picker with its warning, the gate, the server's words, the sites merge, the project form.
  - `WorkOrderScreens.test.tsx` (9): a project listed and created; a draft contract; made by hand; made from Excel; the header edited and a conflict; a quantity changed, a line added and a line deleted; QUANTITY_EXCEEDS_CONTRACT in words; sites both ways; PDFs.
  - The admin tests got the new props. Mobile: 502 / 502. `tsc` and eslint are clean.
- **Not done (stays on the web):** deleting a whole work order; renaming a project or changing its language.
- **Android** needs an EAS update only (no native change).
- **Not checked:** on a phone against staging.

### «موقع» / «مواقع» in the Word documents (ADR-076, owner «يغير اكلمه علي حسب العدد», 2026-12-08)
- **Done (branch `fix/word-site-label`):**
  - The sites place is found after «مواقع» (as before) or after the singular «موقع» as a word of its own: «موقع», «بموقع», «لموقع», «في موقع». «الموقع أدناه», «الموقعين» and «موقعه» are not taken.
  - The word becomes «موقع» for one site and «مواقع» for more; «ب» / «ل» before it stay. No site: the word stays.
  - The upload hint names both words (ar / en / fr).
- **Tests:** `word-document.spec.ts` (+8: the singular forms, the words that are not the label, one site, two and three sites, the word split over runs, no site, bytes kept when the word fits, the count), `jszip-word-documents.spec.ts` (+1: a real .docx with one and two sites), `certificate-documents.schemas.spec.ts` (+1: `documentSiteWord`). `certificate-documents.int-spec.ts`: its certificate has one site, so the sector letter now reads «لموقع».
- **Not checked:** a document made on staging from the owner's own template.

### «عارض الرسومات» on the phone (ADR-077, owner «ابدأ», 2026-12-10)
- **Done (branch `feat/mobile-drawing-viewer`):**
  - «افتح الرسمة» on every drawing the server has read opens «عارض الرسومات» inside «الرسومات». Same routes as the web viewer. «جهّز العرض» for admin and PM when the view is missing; QC is told to ask for it.
  - The drawing in its colours on black, readable texts, layers on / off with a search, zoom with two fingers or + / −, move with one finger, «عرض الرسمة كاملة».
  - The draft's errors as red and amber rings, with «الخطأ التالي» / «الخطأ اللي قبله» zooming on each place. Only when the draft was built from this file.
  - Each frame keeps only what is on screen and big enough to see, one path per colour. The iPhone draws on the browser canvas; Android uses react-native-svg (no new APK).
- **Tests:**
  - `drawing-viewer.test.ts` (10): fit, zoom and move; reading the view; colours, hidden layers, off-screen shapes, small texts, the point limit; rings, errors first; layers; error words.
  - `DrawingViewerScreen.test.tsx` (7): the drawing; a layer off and on; zoom and fit; the errors one by one; another file's errors not ringed; a PM prepares the view; QC asks; a refusal and retry.
  - `DrawingsScreen.test.tsx` (+2), `drawings-api.test.ts` (+1).
- **Not done:** fixing from the phone (stays on the web).
- **Not checked:** on a phone against staging; a very large drawing on an Android phone.

### Phone: no cut text, and inner tabs (owner's postponed items #6–#8 from the iPhone trial; owner «ابتدي في المؤجل كله», 2026-12-10)
- **Done (branch `fix/mobile-postponed-ui`):**
  - **#8 — the cause, fixed in one place.** Buttons set to share a row started at zero width (`flex: 1`), so a full row never wrapped and squeezed each label. They now start from the width of their words and wrap to a new line. A label is never cut: it wraps inside its button.
  - **#8 — no line limit anywhere.** Every line limit (`numberOfLines`) is gone: the home card name, the sync bar, the drawing viewer's file and layer names. A lint rule in `apps/mobile/eslint.config.mjs` refuses a new one.
  - **#8 — picker boxes.** A picker box («العقد» of a new project, the column screen…) writes the whole choice, wrapping when long. On the iPhone the browser's `<select>` lies over the box, see-through, so Safari's own picker still opens with one tap.
  - **#6 — «الإدارة» tabs.** A new tab bar (`shared/ui/TabBar.tsx`) shows every tab at once in an even grid: up to three on a line, four as two lines of two. A long name wraps inside its tab. The same bar now serves «الماليات», «المراجعة» and «فريق المشروع».
  - **#7 — the contract page.** Three inner tabs side by side under the contract's header: «المقايسة وبنود العقد» / «القوالب» / «المرفقات». Each opens its own part on the same page, without leaving it.
- **Tests:**
  - `TabBar.test.tsx` (3) and `Button.test.tsx` (2).
  - `ContractScreens.test.tsx` (+1): the three inner pages.
  - The lint rule was checked on a sample file with a line limit: it is refused.
- **Checked:** in a local preview at an iPhone width (390 px): the «الإدارة» tabs as 2 × 2 with whole names; «مشروع جديد» with a long contract name written over 4 lines; the contract page's three tabs, each opening its part.
- **Not checked:** on a real iPhone or Android phone against staging.

### Phone drawing: tap to select, no crosshair, smooth pan (owner, 2026-12-20; part 3 of 3)
- **Done:** «خريطة الموقع» on the phone has no crosshair any more. Tapping an element selects it (28 px finger tolerance; on overlap the nearest wins, a box beats the route under it on an exact tie) and opens the same card (code, type, E/N, «تحديث», «التخطيط», «ابعت نقطتي»); a tap on empty drawing clears it; a drag never selects. Hit-testing runs once per tap, never per frame. While a finger pans or pinches, the drawn picture is only moved by a native transform and the SVG is redrawn once when the finger lifts (the crosshair picked on every frame and the card resized the canvas under the moving finger — the freeze on a box). Feature bounds are cached instead of recomputed on every frame. As-Built mode keeps its own crosshair.
- **Not done:** not profiled on an Android emulator with the real Al-Fath secondary (no Android SDK on this machine); release of the app is left to part 2.
- **Test report:** `apps/mobile` jest 92 suites / 554 tests passed; tsc and eslint clean.

### Web drawing viewers look like the CAD screen (owner, 2026-12-20; web part only)
- **Done:**
  - The «العنصر» map of the web recording screen draws the drawing itself under the elements, as the CAD screen does: black background, every layer that is on in the drawing in its own colour (black drawn white), buildings, roads and texts. Over it only the picked element (cyan ring / thick line) and As-Built moves (amber over the grey dashed design). With no drawing view the elements are drawn alone on the same black.
  - Selection by tap / click, the searchable list, zoom / fit and As-Built drawing work as before.
  - API: `GET /projects/:p/sync/revisions/:revisionId/view` (`execution:read`, the caller's site scope, ADR-054) streams the drawing view (ADR-039) of a revision the caller's bundle carries; a supervisor has no `cad_files:read`. 404 for another site's revision and while the view is not rendered. The web proxy allows exactly this GET.
  - The bundle's features carry `sourceHandle` (optional). `fitDrawingToCrs` (`packages/shared`) lays the view (drawing units) on the features (project CRS): one similarity transform fitted by least squares to the point features and their drawn symbols, far pairs dropped; the phone can reuse it.
- **Not done:** the phone (other sessions). The OSM placement map is unchanged on purpose. The As-Built QC comparison (one element) keeps its own drawing. Visual check on staging below.
- **Test report:** shared 718, api unit 1157, web 1808 passed; new specs `drawing-fit.spec.ts`, `drawing-background.spec.ts`, `element-map.spec.tsx`, proxy and use-case cases; sync int-spec extended (runs in CI). Lint and typecheck clean for shared, api, web.

### Phone drawing like the CAD screen, and full screen (owner, 2026-12-20; part 2 of 3)
- **Done:** «خريطة الموقع» draws the drawing itself under the network elements, as the web CAD screen: black by default (day stays one tap away), every layer that is on in the drawing in its real colour, buildings, roads and texts. The elements stay on top, thinner, and are tapped as before (part 3).
  - **API:** `GET /projects/:p/sync/drawings/:drawingId/background` (the view's state and size, the file, the revision's unit factor and frozen placement). The file itself comes from part 1's `GET …/sync/revisions/:revisionId/view`, shared with the web element map, so there is no second copy of that route. Permission `execution:read` and the bundle's reach (ADR-054): a drawing outside the supervisor's sites answers 404 like an unknown id. The web proxy allows the route (GET only) for the iPhone web app. Contract `SyncDrawingBackgroundSchema` in `@ftth/shared`.
  - **Offline:** the phone downloads the view with the drawing's bundle (and with the background download of the other drawings), places it once in the project CRS (`solvePlacement`, as the build), keeps only drawn layers to the centimetre, and seals it per user, project and drawing next to the bundle (ADR-025). A newer published revision replaces it; a drawing taken away deletes it. A view above 24 MB gzip is not downloaded (the screen says so); a missing view says «غير جاهز على الخادم» and the elements still show; a failed download is tried again when the network returns.
  - **Speed:** the drawing is culled and grouped into one path per colour (the viewer's `frameOf`, at most 60 000 points and 400 texts a frame), for a window twice the screen. It is rebuilt only when the zoom really changes or the screen leaves that window (throttled), and moves with part 3's native transform while the finger is down, so a pan never redraws thousands of shapes.
  - **«ملء الشاشة»** in the toolbar opens the same viewer over everything (no sync bar), with «إغلاق»; layers, As-Built, «تحديث», «التخطيط» and «ابعت نقطتي» work inside it. A «الرسمة» switch in the layers panel hides the drawing. As-Built mode draws it under the edits too. ar / en / fr under `field.cadView`.
- **Tests:** `drawing-background.use-cases.spec.ts` (5), `sync-background.int-spec.ts` (2, PostGIS), `api-proxy.spec.ts` (+1), mobile `background.test.ts` (8), `background-cache.test.ts` (6), `cad-background.test.tsx` (5), `drawing-picker.test.ts` (prune also deletes the drawing).
- **Not checked:** the real Al-Fath secondary on staging (no staging login from here); whether its view is rendered on staging («جهّز العرض» on the web if not).

### iPhone trial: every postponed item built (owner «صلح كل المؤجلات مع الوضع في الاعتبار ان لو في حاجه مشابهه في اي حاجه تانيه حتي لو ما وصلتلهاش لسه في التيست تعدلها», 2026-12-21)
- **Done, five PRs (each on Android and the iPhone web app /field/; the web where it had the same gap):**
  - **#136 «خريطة الموقع» (ADR-078):**
    - the drawing fills the screen; one top bar, a side rail and a foldable element card (the agreed mockup);
    - panels open inside the page: no full-screen window, so pages opened from it show on top (item 13);
    - «تحديث» → «سجّل شغل»;
    - touches measured in the window (note 4);
    - no overlapping codes (note 8);
    - search by code or type;
    - «صندوق» → «بوكس» (note 9).
  - **#137 contractor lists (item 14):**
    - one «المقاول» list instead of a row of buttons, on «تسجيل مقاول من ملف» and on the contractor certificate's scope;
    - already-registered contractors greyed;
    - an empty-list message with a link to add one;
    - the list reloads on return;
    - the same for the drawing's site, the upload target and the takeoff's work order;
    - web: the empty-list and error notices on the contractor import.
  - **#138 photos (item 17, ADR-079):** «صوّر بالكاميرا» and «من الصور» on every phone photo spot, with the same watermark and sealing.
  - **#139 «.35» (item 16, ADR-080):**
    - one cleaning rule for typed decimals («.35» → 0.35, «35.» → 35);
    - also applied to the web fields that missed it: certificate, allowance %, VAT %, installation length, placement X / Y.
  - **#140 fresh contractors on the phone (item 18, ADR-081):**
    - the open drawing's data is refreshed quietly while «خريطة الموقع» is in front, at most every 30 s per drawing;
    - the view is kept;
    - recorded quantities are counted right with the server's clock.
- **Tests:**
  - new: `site-map.test.ts`, `bundle-refresh.test.ts`, `web-photo.test.ts`, `usePhotoCapture.test.tsx`, `SelectField.web.test.tsx`, `TakeoffView.test.tsx`;
  - extended: `cad-background.test.tsx`, `FieldProvider.test.tsx`, decimal and form specs on shared / web / mobile.
  - The tap test fails on the old code.
  - Each branch's mobile, web and shared suites, lint and typecheck were green locally. CI was green on #137–#139.
- **Not checked:** on a real iPhone or Android phone against staging. Android needs the teammate's EAS update after merge.

### iPhone trial round 2: an error is shown at its field (owner, 2026-12-21)
- **Owner on the iPhone:** in «بنود الأعمال» the red «more than what is left of the contractor» message showed only at the bottom of the page, after all lines. He wants it at the field he is typing in, as soon as the number goes over, and the same everywhere in the program.
- **Done (Android and the iPhone web app /field/ share the code; the web where it had the same gap):**
  - recording, step «بنود الأعمال»: the contractor message sits under that contractor's own stepper, whose block turns red; the line's «above the work order quantity» warning is written on the line, not only in step 5; a group that holds a line with a blocking problem is marked red with «يوجد خطأ في أحد البنود هنا»; the short banner by «التالي» stays;
  - phone «تصحيح الكمية»: the quantity, L × W × D and note messages sit under their own boxes, which turn red; the materials message stays right under the materials;
  - web «الشغل المسجّل», a returned line's correction: a wrong quantity or dimension is said on its box as it is typed (an empty one once a send was tried), not under the buttons;
  - already at the field: the web «سجّل شغل» rows, the phone material fields and the other phone and web forms (their own field errors).
- **Tests:** `field-flow.test.tsx` (4 new or extended), `update-list.spec.tsx` (2 new, 1 changed); each failed on the old code.

### iPhone trial round 2: ask before typed entries are dropped (owner, 2026-12-21)
- **Owner on the iPhone:** in «سجّل شغل» the footer «رجوع» went back to «النشاط», and picking the same activity again showed everything he had typed, even wrong values. He wants a question «حذف التعديلات» / «إلغاء» before typed entries go; «حذف التعديلات» puts everything back to zero. The same everywhere in the program.
- **Done (one wording on web, Android and the iPhone web app):** the question «لم يُحفظ ما أدخلته» with «حذف التعديلات» and «إلغاء» («إلغاء» keeps everything as typed). Nothing typed: the action runs at once, no question.
  - phone recording: «رجوع» from «بنود الأعمال» asks, and «حذف التعديلات» clears every quantity, material, photo, date and note of the recording; «رجوع» from the first step and Android's back button ask too;
  - phone screens: their «رجوع», a step of their path and Android's back ask while a form on them has something typed (one shared guard under the app's routes);
  - phone forms with «إلغاء»: «تصحيح الكمية», «اقترح نقطة», contract header, BOQ line and group, users, contractors, contractor accounts, projects, work order header / line quantity / added lines / sites, the new work order, a contractor line's quantity and price, drawing upload, Excel import;
  - web «سجّل شغل»: another site, drawing or element, and now another activity with lines typed, ask inside that part of the page (no more browser box);
  - web forms with «إلغاء»: returned-line correction and decision reason, contract header / line / group, client approval, certificate and contractor-certificate scope pages, contractor line quantity and price, materials choice, work order header / line quantity / added lines / sites, contract Excel import, a rejected As-Built reason, a rejected GPS proposal reason.
  - Delete confirmations already asked; they are unchanged.
- **Tests:** phone `DiscardConfirm.test.tsx` (4), `update-wizard.test.ts` (1), `field-flow.test.tsx` (2 new, 1 changed), `WorkOrderScreens.test.tsx` (1); web `recording-screen.spec.tsx` (1 new, 1 changed), `update-list.spec.tsx` (1), `scope-picker.spec.tsx` (1). Each fails on the old code.
- **Not checked:** on a real phone against staging. Android needs the teammate's EAS update after merge.

### iPhone trial round 2: standard Arabic wording everywhere (owner, 2026-12-21)
- **Owner on the iPhone:** the button «شيل» is not app language; buttons, statuses and messages across the whole program should use the known wording. He chose the noun form for buttons: «حذف، حفظ، إرسال».
- **Done (all UI text sits in `packages/i18n` ar.json, so one change reaches the web, Android and the iPhone web app):**
  - about 900 Arabic strings rewritten in standard Arabic, meaning unchanged, every `{placeholder}` kept;
  - buttons in the noun form: «حذف، إضافة، حفظ، إرسال، اختيار، إغلاق، عرض، إخفاء، فتح، رفع، استبدال، اعتماد، رفض، إعادة المحاولة، متابعة»; confirmations «نعم، …» / «لا»;
  - statuses: «مقبول»، «مرفوض»، «بانتظار المراجعة»، «تم التصحيح»، «تم التخطي»، «تم الرفع بواسطة»;
  - one word per action: remove = «حذف», busy = «جارٍ», retry = «إعادة المحاولة»; «الأدمن» → «مدير النظام», «السيستم» → «النظام», «السيرفر» → «الخادم», «التليفون / الموبايل» → «الهاتف»;
  - messages that name a button now quote its new label (for example «تطبيق التصحيحات والبناء من جديد», «تجاهل ومتابعة»).
  - Kept as they are: «سجّل شغل» (owner's choice), «أمر الشغل», and the domain words (جينيرال، ثانوي، بوكس، باندل، جروب، شيت، مستخلص).
- **Tests:** `packages/i18n` «writes Arabic in standard wording, not colloquial» lists colloquial words that may not come back; it catches 497 strings in the old file. Tests that matched the old Arabic text were updated.
- **Not checked:** on a real phone against staging. Android needs the teammate's EAS update after merge.

### The owner's AutoLISP commands in the web CAD screen (owner, 2026-12-22)
- **Done (native TypeScript, same prompts and options as the LISP; ribbon + command line; PickFirst; one undo step each; results are corrections over the drawing, the original is never changed; no new correction kinds were needed):**
  - **Draw:** `DDFIBER` (Manual / Auto drop cables from the master: trunk to End A, bulges kept), `CIVILPATH` (merges the selected cables into one route on layer «Civil Path» — the LISP code's name, not the TRENCH-PATH of its header comment — with snap tolerance and units, reports raw and merged lengths).
  - **Modify:** `MYFILLET` (fillets every vertex of a polyline as bulges, an earlier fillet is undone first, too-short segments skipped), `EXPLODEM` (the .vlx is not readable, so AutoCAD EXPLODE applied fully: nested blocks, MText, dimensions and leaders down to primitives), `OA` (object align along a curve: rotation, offset, multiple; behaviour re-implemented, Lee Mac's text not copied).
  - **Annotation:** `LABELMACHINE` Mode 1 (copy a label to the head of every polyline of a layer, live +/- offset, </> rotation, step, update length text) and Mode 2 (label by picking).
  - **Text:** `ADD` replaces Auto Number on the Text panel (pattern numbering, layer pick or name, height; TCOUNT kept under Modify Text); `MTE` and `RPL` under Modify Text.
  - **Utilities → Measure:** `TL` (total length of the selection).
- **Limits:** MTE cannot change the text style (styles are not in the drawing view) and changes height / rotation of TEXT and MTEXT only; EXPLODEM pieces keep the parent's layer; ADD middle justification is approximate; LABELMACHINE Mode 2 uses a plain leader (no MLEADER scale 2.5).
- **Tests:** `model/lisp-tools.spec.ts` (30, LISP geometry cases), `components/lisp-commands.spec.tsx` (11, one per command flow); autocomplete and command-line specs updated for the new `LABELMACHINE` name.
- **Not checked:** on staging by eye (no sign-in from here); not compared side by side with AutoCAD on a real drawing.

### User test of «تجربه أ», item 1: the feeder reaches a large cabinet symbol (owner «الحل الأول», 2026-12-23) — ADR-082
- **Found in Claude's user test:** every cabinet of the trial General showed «no_route» for its feeder in the cross-connection sheet. A route end counted at a symbol within 1 m of its point (the drawn centre). The trial drawing's cabinets draw about 17 × 22 m; each feeder stops on the outline, 0.0–0.4 m from it but 9–11 m from the centre.
- **Done:**
  - Import: each block keeps the rectangle it draws, attributes left out (`cad_inserts.drawn_area`, migration `0044`). Closed-shape symbols take the joint extents of their group at build.
  - Build: the rectangle is placed like the point and written to `design_features.drawn_area`; corrections (move, rotate, mirror, scale, copy) move it with the symbol.
  - The end rule measures to the drawn area, or to the point when there is none: cross-connection feeder, takeoff-sheet nodes (`apps/api/src/db/route-ends.ts`) and the `ROUTE_SPLIT` drawing check. The nearest area wins, then the nearest point.
  - Files read before `0044` keep the point rule until they are processed again and rebuilt.
- **Tests:**
  - Worker: reader (drawn box, label left out, flat symbol none), build (placed area, none on texts and routes), corrections (area follows each transform), `ROUTE_SPLIT` (outline 0.3 m off: no split; no area or 1.2 m off: split), pg import and pg build (stored polygon, revision SRID).
  - API: `route-ends.int-spec.ts` on PostGIS (end on the outline, 1.5 m off, no area, inside two areas, column check).
- **Not covered:** the joints of the trial drawing are 1.3 m symbols with their routes 3.5–4.8 m away; they stay bare nodes.
- **Not checked yet:** staging. The General «أ-1 رئيسي» must be processed again and rebuilt after merge. No phone or web screen changes: web, Android and iPhone read the same server sheets.

### User test of «تجربه أ», item 2: a box split تركيب + لحام counts once for the client (owner «لما الاتنين يخلصوا», «المشرف يختار الجزء», 2026-12-23) — ADR-083
- **Found in Claude's user test:** the client takeoff of the trial work order showed 5 boxes for 3. The box line was split between two contractors (تركيب and لحام), and every line of every part was added.
- **Done:**
  - Client count per element is the least of its parts. It is used by the takeoff and its sheets, by «المسجّل» in the bundle, and by the open quantity of the client certificate (`apps/api/src/db/split-lines.ts`, `drizzle-certificate.repository.ts`).
  - A contractor's own takeoff and contractor certificates are unchanged.
  - The overrun flag when recording and the above-work-order warning when approving compare each part on its own.
  - The own crew on a split line names its part. The server checks it (`OWN_CREW_PART_REQUIRED`, `OWN_CREW_PART_NOT_FOUND`), stores it (migration `0045`) and returns it in the changes feed and the updates list.
  - Web: «الشركة نفسها (part)» per part in the line picker; the part in the updates list. Phone (Android, iPhone): one stepper per part; the part on the review.
- **Tests:**
  - Shared: `ownCrewPerformers`, `performerKeyOf`, the schema.
  - API unit: `ownCrewParts`, `itemsAboveWorkOrder` per part.
  - API int: `split-line-client-count.int-spec.ts` on PostGIS. It covers the refusals, the per-element count with a contractor filter, the own-crew part stored and read back, no false overrun and approval warning, one count per element on the certificate, and the per-part overrun.
  - Web: line picker per part. Phone: field flow with the part.
- **Checked on staging (2026-12-24):** after a trial «تركيب الخوصة» was recorded on boxes 1-4/1 and 1-4/2, line 2-12-4-2 of «تجربه أ» (3 parts: تركيب البوكس, تركيب الخوصة, لحام البوكس) shows 2 executed / 2 accepted / 2 current instead of 5. Box 1-4/3 waits for its «تركيب الخوصة» and «لحام البوكس». Android waits for the teammate's EAS update.

### User test of «تجربه أ», item 3: a box is not saved as installed without its box material (owner «امنع الحفظ», «تركيب البوكس بس», «من اسمه», 2026-12-24) — ADR-084
- **Found in Claude's user test:** a box installation was saved with no box material, and no message showed on the web, Android or iPhone.
- **Done:**
  - Shared: one check for phone, web and server. On a box element, a BOX line given whole or its part «تركيب البوكس» (read by name) needs a material of kind `box`; «طالعة بوكس» alone is not enough. Asked only when the contract list offers a box under the line.
  - Server: `record` and `correct` refuse with `BOX_MATERIAL_REQUIRED`; a correction cannot remove the box.
  - Web: the message under the line's materials in the line picker and in the returned-line correction; «حفظ» stays blocked.
  - Phone (Android and iPhone `/field/`): the message under the line's materials in the work step and in the correction; «التالي» / «حفظ» blocked. A refusal from the server shows in «في الانتظار».
  - Other parts («تركيب الخوصة», «لحام البوكس») and other elements save freely. No migration.
- **Tests:**
  - Shared: `box-install.spec.ts` (part by name, whole line, riser only refused, box details first, drafts).
  - API unit: push (whole line, riser only, contractor and own-crew part, install + splice in one update, a cabinet asks nothing), correction keeps the box, domain `keptWithoutBox`.
  - Web: recording rules, materials editor, update-list correction.
  - Phone: work step and correction model tests; field flow (the whole-line contractor shows the message until the box is added).
- **Checked on staging (2026-12-24):** web and iPhone `/field/` block a «تركيب البوكس» line without a box material, the message at the line; the «لحام البوكس» part saves freely. Android waits for the teammate's EAS update.

### User test of «تجربه أ», item 4: the supervisor records the box's ODF ports by hand (owner «المشرف يسجلهم بايده», «يتحفظ والبوكس يطلع في شيت الناقص», 2026-12-24) — ADR-085
- **Found in Claude's user test:** the cross-connection Excel computed the ODF2 ports of each box (a new cassette per box, in box-number order). A crowded ODF or boxes spliced out of order give ports that are not the real ones.
- **Done:**
  - Shared: one reader for phone, web and server (whole numbers, port 1–12, from ≤ to, no row sharing a port), shown only under a BOX line given whole or its part «لحام البوكس».
  - Server (migration 0046): ports stored with the line and with a correction; refused when another box of the same cabinet holds the port (`ODF_PORTS_TAKEN`, naming the box) or on a line that takes none.
  - Excel: writes only what was recorded; a box with no ports is in the missing sheet; unclear records, two boxes on one port and a cassette beyond the ODF2 capacity are listed.
  - Web: the small «البورتات في الكابينة (اختياري)» block under the line, «+ كاسيت آخر»; shown in the review list; edited in the returned-line correction. A refusal names the box.
  - Phone (Android and iPhone `/field/`): the same block in the work step and in the correction; shown in the review. «في الانتظار» says a port is taken (no box name).
- **Tests:**
  - Shared: `odf-ports.spec.ts` (schema, overlaps, drafts, Arabic digits).
  - API unit: push (stored, part allowed / refused, another element, taken with details), correction (taken, stored, cleared, not allowed), cross-connection domain (recorded over two cassettes, missing, unclear, clash, over capacity).
  - API int: `cross-connection.int-spec.ts` on PostGIS (taken refused with the box, recorded ports in the Excel, correction refused then accepted).
  - Web: recording rules, review list and correction. Phone: wizard and correction models, field flow.
- **Checked on staging (2026-12-24), after PR #162 and #163 (phone labels centred over their boxes):**
  - The ports block shows only under «لحام البوكس» (web and iPhone /field/ at 390×664), never under «تركيب البوكس». A half row, «from» after «to» and port 13 show their message at once, and «التالي» stays locked.
  - Trial data, recorded as Administrator with a new «لحام البوكس» line (صباحي ٤) per box. The earlier splice lines belong to another supervisor, and only he can correct them.
    - 1-4/1 = ODF2/C1 1-4: saved and approved.
    - 1-4/2 with ports 4–6: refused with «البورت 4 في ODF2 كاسيت 1 مسجّل على Box 1 في نفس الكابينة». Then 5–8: saved and approved.
  - The review list shows «البورتات في الكابينة: ODF2/C1 1-4» and «… 5-8».
  - Excel of cabinet 1-4: Box 1 = ODF2/C1, port 1, «1-4»; Box 2 = ODF2/C1, port 5, «5-8»; Box 3 empty and listed as missing «بورتات البوكس في ODF2». Box 1 and Box 2 are no longer missing their ports.
  - Fixed after the trial: the web refusal read «… غيّر البورتات ثم احفظ صحّح وأعد الحفظ». It now ends «: غيّر البورتات.», then the one «صحّح وأعد الحفظ» (ar/en/fr, test in the recording screen).
- **Not checked yet:** Android waits for the teammate's EAS update.

### User test of «تجربه أ», item 4 follow-up: a box is named «Box 1 (1-4/1)» (owner «Box 1 (1-4/1)», «نفّذ», 2026-12-24) — ADR-086
- **Done:**
  - Server: the ODF ports refusal and the cross-connection missing list name a box «Box 1 (1-4/1)» (reading, then code). The main sheet's box number column is unchanged.
  - Web: the refusal and the missing list (page and Excel) read the new name from the server; the page search finds a box by its code.
  - Phone (Android and iPhone `/field/`): the outbox keeps the refusal's details (sealed, local schema version 4), so «في الانتظار» names the box and the port. Older refusals keep the general text.
- **Tests:** API unit `box-label.spec.ts`; API int `cross-connection.int-spec.ts` (names with the code); sync engine (details kept); phone store (sealed, read back), schema migration v4, refusal text, field flow (pending screen names the box).
- **Checked on staging (2026-12-24), after PR #165:** missing list of cabinet 1-4 reads «Box 1 (1-4/1)» … «Box 7 (1-4/7)», the same in the Excel «النواقص» sheet; the main sheet's box number stays 1, 2, 3. A taken port on 1-4/3 (ODF2 C1 port 2) was refused on the web with «… مسجّل على Box 1 (1-4/1) في نفس الكابينة: غيّر البورتات.»; nothing saved. iPhone `/field/` opened after the local v4 migration and synced.
- **Not checked yet:** the phone refusal text on a real refusal (covered by the field-flow test). Android waits for the teammate's EAS update.

### User test of «تجربه أ», item 5: ODF1 / ODF2 wait for the feeder cable (owner «نفّذ», 2026-12-24) — ADR-087
- **Done:** with no feeder cores known (no feeder route, its cable not recorded or unclear), ODF1 and ODF2 are listed as «يتحدد بعد تسجيل كابل التغذية», not «غير واضح (قيم مختلفة مُسجَّلة)». «غير واضح» stays for values unclear on their own.
  - Web: the cross-connection page (reason filter and list) and the Excel «النواقص» sheet.
  - Phone (Android and iPhone `/field/`): no cross-connection screen (user test item 8); nothing to change.
- **Tests:** API unit `cross-connection.spec.ts` (no route, feeder not recorded, three ODFs still unclear); web page tests; i18n key parity.
- **Checked on staging (2026-12-24), after PR #166:** a trial ODF recorded and approved on cabinet 1-1 (feeder route, feeder cable not recorded): 2-12-3-12 with ODF 144 ×1, note «(بيانات تجربة)». The page, filtered by the new reason, and the Excel «النواقص» sheet list ODF1 and ODF2 «يتحدد بعد تسجيل كابل التغذية».

### User test of «تجربه أ», item 6: a box installed without its box material (owner «نفّذ», 2026-12-25) — ADR-088
- **Done:** a box whose installation is approved with no box material gets «التركيب معتمد بدون مهمة البوكس (النوع والسعة)» on «البوكس (النوع والسعة)», not «لم يُسجَّل». «لم يُسجَّل» stays for a box whose installation is not recorded (only «لحام البوكس» or «تركيب الخوصة», or nothing).
  - Web: the cross-connection page (reason filter and list) and the Excel «النواقص» sheet.
  - Phone (Android and iPhone `/field/`): no cross-connection screen (user test item 8); nothing to change.
- **Tests:** API unit `cross-connection.spec.ts` (bare install, splice only, newer pending line, rejected, nothing); API int `cross-connection.int-spec.ts` (a record from before ADR-084: page and Excel); web page tests; i18n key parity.
- **Checked on staging (2026-12-25), after PR #167:** Box 3 (1-4/3), installed and approved with no box material, shows «التركيب معتمد بدون مهمة البوكس (النوع والسعة)» in the API, on the page (reason filter and list) and in the Excel «النواقص» sheet; Box 4 … Box 13 of cabinet 1-4 stay «لم يُسجَّل».

### User test of «تجربه أ», item 7: the cabinet sheet values on the web (owner «اشتغل فيه», 2026-12-25) — ADR-089
- **Done:** each cabinet card on the cross-connection page has «عرض الشيت», which opens the cabinet's sheet values on their own page: the cabinet values in four groups, and one box table in three views («البورتات», «البوكس», «الكابل والباندل») with the box column fixed. «—» marks an empty value; «تنزيل Excel» gives the same cabinet.
  - Web: the new page and the link; the API endpoint `…/cross-connection/:siteId/sheet` with the same access as the Excel.
  - Phone (Android and iPhone `/field/`): no cross-connection screen (user test item 8); nothing to change.
- **Tests:** API unit `cross-connection.spec.ts` (`sheetValues`); API int `cross-connection.int-spec.ts` (values match the sheet, access and scope); web `cross-connection-sheet-page.spec.tsx` (groups, three views, «—», download, not found, no cabinet, no access, Arabic RTL), the card link, the BFF allow-list; e2e `cross-connection.spec.ts` (open from the list at phone width, three views, the page never scrolls sideways); i18n key parity.
- **Checked locally (mock API, test data):** at 1280 and 390 wide. The first phone check found the page 797 wide (the hidden «فارغ» label of empty cells escaped the table's scroll box); fixed, and the e2e test now guards it.
- **Checked on staging (2026-12-25), after PR #168:** all 8 cabinets of «تجربه أ» have «عرض الشيت». Cabinet 1-4 matches the recording (feeder 12 cores / 670 m, bundle «1×4way 7/3.5» 650 m, LGX 2 × 1:8, ODF2 144; Box 1 ODF2 ports 1-4 and Box 2 5-8; box cables 85 and 68 m, tube colours أزرق and أحمر). No sideways scroll at 474 and 390 px; the box column stays in place.

### User test of «تجربه أ», item 8: the cross-connection on the phone (owner, 2026-12-25) — ADR-090
- **Done:** a project section «الكروس كونكشن» on the phone for admin, PM, QC and the site supervisor (his sites). It lists the cabinets by site with «N ناقص» or «كامل»; a cabinet opens «الناقص» (box, field, reason, comment, date) and «قيم الشيت» (the web's groups; boxes as cards in three views). The Excel stays on the web.
  - Android and iPhone `/field/`: the same screens (one code).
  - Web: nothing to change (ADR-089 page).
  - A site supervisor now opens a project on its page (map and cross-connection) instead of straight on the map (owner «خليه بصفحة المشروع بالمربعين»).
- **Tests:** phone API client (paths, key encoded, shared schemas); model (who reads, groups by site, values as on the web, errors); screens (list, open, empty, retry; missing first, values and three views, «—» read as «فارغ», complete cabinet, no boxes, not found and retry); project sections and «كمّل من مكان ما وقفت»; i18n key parity.
- **Checked locally (phone web build at 390 and 375 px, e2e mock API, test data):** the section tile, the cabinet list, both tabs and the three views; nothing scrolls sideways. The first look showed box and cabinet names on the left edge of Arabic cards; fixed to start on the right.
- **Checked on staging (2026-12-25), after PR #169, iPhone `/field/` at 375 px as admin:** the tile on the project page; the 8 cabinets of «تجربه أ» with the same missing counts as the web (1-4: 48); cabinet 1-4 lists Box 3 (1-4/3) «التركيب معتمد بدون مهمة البوكس (النوع والسعة)»; nothing scrolls sideways.
- **Fixed after the staging check (PR #170):** the cabinet screen title read «شيت الكابينة 4-1» for cabinet 1-4: digits after Arabic text take the sentence's direction. The code is now isolated left-to-right (`codeText`); test first.
- **Checked on staging (2026-12-25), after PR #170:** the title reads «شيت الكابينة 1-4» (1 left of 4). Android waits for the teammate's EAS update.

### User test of «تجربه أ», items 10, 20, 34, 35, 36: element names (owner, 2026-12-25) — ADR-091
- **Done:** one element name on all three platforms: the type before the code («بوكس 1-4/3»), a route by the codes at its ends and its length («مسار من 1-4 إلى 1-4/3 · 85 م», owner «بطرفيه وطوله»); codes kept left-to-right inside sentences; lists in reading order (1-4/2 before 1-4/10).
  - Web: record page list, «تسجّل على», summary and waiting list, port refusal; review list; client and contractor scope pickers (were showing «route R-9»).
  - Android and iPhone `/field/`: review cards (item 10), certificate scope pickers and checks (item 20), map selection, search (also by a route's end codes) and the recording header.
  - Server: the codes at a route's ends in the offline package, the review list and the certificate options.
- **Tests:** shared code order and route ends; i18n names in three languages («…», no length, older server); API integration (end codes, last point, no element, element without a code, routes only; wiring in sync and certificate options; CI only); web list order and search, review element, scope picker names and order, record page sentences; phone review card, finance names and order, map search by end codes and number order.
- **Checked on staging (2026-12-25), after PR #171:** web record page, General drawing: 31 elements in order, 12 routes named by their ends («مسار من 1-4 إلى … · 563 م»; ends at joints without a code read «…»); Secondary: boxes 1-1/9 before 1-1/10; «تسجّل على: بوكس 1-1/10» in reading order; review list and the web new certificate picker named the same, no «route»; phone `/field/` new certificate at 375 px the same, nothing scrolls sideways.
- **Found on staging:** the 235 routes of the Secondary drawing had no end codes: the file was read before migration 0044, so its boxes had no drawn area and no route end was within 1 m of a box point (ADR-082: read again and rebuilt). Owner «عيد القراءه»: the file was processed again, rebuilt and published as review #3 (440 elements, none added, removed or moved). Now 208 of 235 routes carry the box code at one end («مسار من 1-4/3 إلى … · 12 م»); their other end lies on another route or at a route junction, where the drawing has no element. 27 routes have no element at either end. Cross-connection counts unchanged (1-4: 48 missing). Android waits for the teammate's EAS update.

### User test of «تجربه أ», items 9, 11, 12: the phone review shows the whole work, asks before approving, says «تم», marks a corrected line (owner, 2026-12-25) — ADR-092
- **Done:**
  - Android and iPhone `/field/` review card (item 9): the materials of each line (name, quantity, drum, bundle, tube colour, address; a warning when none is recorded), the part each contractor did («صباحي ٤ — لحام البوكس»), and the photos of the update, loaded when asked («عرض الصور (N)»).
  - Phone and web (item 11): «اعتماد» and «اعتماد كل البنود» / «اعتماد المحدد» ask first («اعتماد البند 2-9-1 بكمية 68 م؟»), then say what went through («تم اعتماد البند · بوكس 1-4/2»). On the phone the word stays where the card was.
  - Phone and web (item 12): a corrected line says so on its face: «صحّح المشرف الكمية من 70 إلى 68 م», the return reason and the correction note. The web shows «الكمية المعتمدة» only once the line is approved.
- **Tests:** shared corrected-line sign (last correction, the return it answered); phone review (asks, cancel, done word on and off the card, rejection, materials and part, photos with one uploading, no photos, corrected line; photo read with the session); web list (asks one line and the selection, cancel, done words, re-approve needs the reason, corrected sign, quantity in force only when approved; updated older approve tests).
- **Checked on staging (2026-12-25), after PR #172, nothing sent:** phone `/field/review` at 375 px: materials on the card («كابينة توزيع 22U · 1 عدد»); «عرض الصور (1)» loads the photo inside the screen and becomes «إخفاء الصور»; «اعتماد» asks «اعتماد البند 2-10-3 بكمية 1 عدد؟» and «اعتماد كل البنود (2)» asks «اعتماد كل بنود هذا العنصر (2)؟», both cancelled. Web «الشغل المسجّل» with «مقبول»: the ABF line of box 1-4/2 says «صحّح Sabahy الكمية من 70 إلى 68 م.ط» with the return reason, and «الكمية المعتمدة: 68»; pending lines ask before one approval and before «اعتماد المحدد», both cancelled. Nothing scrolls sideways.
- **Not checked on staging:** the «تم» word after a real decision and the phone corrected sign (no corrected line waiting): unit tests only. Android waits for the teammate's EAS update.

### User test of «تجربه أ», items 13–19, 21, 22: certificates ask before issue, Cairo time, the contractor's scope on his rows, the takeoff's lines with work (owner, 2026-12-26) — ADR-093
- **Done:**
  - Phone and web (item 13): «إصدار» asks first, on client and contractor certificates («إصدار المستخلص بتاريخ … ؟ بعد الإصدار يأخذ رقمه ويُثبَّت…»), then says «تم إصدار المستخلص رقم N».
  - Phone (item 14): the version history time in Cairo («17:22», was the UTC «15:22»).
  - Server, phone, web, portal, Excel / PDF (item 15): a contractor certificate row names his scope («نطاق العمل: لحام البوكس»); two scopes of one item are two rows even at one price (migration 0047).
  - Phone (items 17, 18): «مستخلص مقاول 1», number kept left to right, no «1#»; a draft headed by its kind with the contractor under it, «مسودة» once; lists «الرقم 1». The web heading adds the contractor and drops the second «مسودة».
  - Phone (items 18, 19): the new contractor certificate says «المقاول» once and «جارٍ تحميل المقاولين…» while loading, never «لا يوجد مقاولون» before the list comes.
  - Phone and web (item 21): the takeoff shows the lines with work first («البنود التي فيها عمل: N من M»), every line on request.
  - iPhone (item 22): the browser list in the select box is no longer at opacity 0; only its text is transparent.
  - Item 16 not changed: lines 2 decimals, totals 3 is the owner's rule (Q6, 2026-11-28).
- **Tests:** shared Cairo time (UTC, midnight, summer time, the rule without Intl for every hour of 2025–2027) and lines with work; API rows by scope (test first) and the Excel description; API integration (two scopes of one item at one price, frozen and read back, Excel; CI only); web issue question, cancel and done on both pages, contractor heading, scope in the lines and detail, takeoff filter; phone issue question, cancel and done on both, titles and list numbers, Cairo history, scope on lines and detail, picker loading and single label, takeoff toggle, iPhone select.
- **Checked on staging (2026-12-26), after PR #173, nothing issued or saved:** phone `/field/` at 375 px: the draft of صباحي ٤ headed «مستخلص مقاول» with «صباحي ٤» under it and «مسودة» once; its splice row 2-12-4-2 says «نطاق العمل: لحام البوكس» and its detail «(لحام البوكس)»; history «2026-12-23 17:23» (was 15:23); «إصدار» asks with the full text and «إلغاء» leaves it a draft; the list reads «الرقم 1 · 1003.750 EGP» and the draft «مسودة» once; the takeoff «البنود التي فيها عمل: 9 من 143», «عرض كل البنود (143)» shows 143; the new contractor certificate list is now reached by screen tools, «المقاول» once. Web: heading «مستخلص مقاول · صباحي ٤», the scope under the description in the lines and the detail, the issue question and «إلغاء», takeoff 9 of 143. Nothing scrolls sideways.
- **Found by CI before merge:** the execution lines a version took also pointed at the row key, and the issue check and the Excel check added up by item and price; both now by scope (test first).
- **Not seen on staging:** «تم إصدار» after a real issue and the loading line (the list comes fast): unit tests only. Android waits for the teammate's EAS update.

### User test of «تجربه أ», items 23–31: the phone recording — quantity typed, errors after «التالي», a full review, no developer notes, Cairo times, a still screen under the search (owner, 2026-12-26) — ADR-094
- **Done (Android and iPhone `/field/`):**
  - Item 23: the site map no longer moves right when «بحث» opens: the drawing (drawn wider than the screen) is clipped in its own area, so the screen cannot scroll sideways.
  - Item 24: the search opens empty, not with the last code.
  - Item 25: no developer notes («… المرحلة 2») on the work and photos steps.
  - Item 26: nothing in red before «التالي»; «التالي» then says what is missing at the step. Errors from what was typed still show at once.
  - Item 27: the quantity is typed in the box between the buttons (Arabic digits too, up to 4 decimals); a wrong value says so under it.
  - Item 28: the review lists each line (code, description, who did it, quantity and unit, materials), the label and the note.
  - Item 29: «الصور المطلوبة: 1 على الأقل» instead of «مطلوب 1 (general)».
  - Item 30: «As‑Built» stays whole on its tile.
  - Item 31: the last sync, the waiting list and the As-Built edits show Cairo time in 24-hour digits, no «PM».
- **Tests:** model (typed quantity, Arabic digits, empty clears, wrong values; which problems wait for «التالي»); Cairo clock text; map (search empty on reopening, drawing area clipped, hyphen kept); recording flow (no red before «التالي», then the reason; typed quantity and its error; review lines and note; photos text; no developer note); older flow tests read the quantity box.
- **Checked on staging (2026-12-26), after PR #174, iPhone `/field/` at 375 px, nothing saved:**
  - The screen stays at its width with the search focused. The search opens empty after «1-4». The rail reads «As‑Built» whole.
  - The route «مسار من 1-4/2 …»: no red on step 1, «التالي» says «اختر النشاط». No «المرحلة 2» note on step 2.
  - ABF 2-9-1: «70» typed reads «المُدخل 70». «70.12345» gives a red box with «اكتب كمية أكبر من صفر (حتى 4 أرقام عشرية)» and closes «التالي»; deleting a digit fixes it.
  - Photos: «الصور المطلوبة: 1 على الأقل», and «التالي» says «الصور الإجبارية ناقصة».
  - With a trial photo added in the browser, the review shows «2-9-1 — …», «الشركة نفسها», «الكمية: 70 — الوحدة: م.ط» and the trial note.
  - Sync «آخر مزامنة: 02:07» at 00:07 UTC, «كل شيء متزامن».
- **Not seen on staging:** materials in the review (that line had none). Android waits for the teammate's EAS update.

### User test of «تجربه أ», items 32, 33, 37–41: cables by the capacity of the line, the tube colour from twelve, every material problem at once, the web recording page (owner, 2026-12-26) — ADR-095
- **Done:**
  - Item 32 (server, web, Android, iPhone): a line that names a capacity («من 2 الي 12», «أكبر من 12 لحد 288») offers only the cables inside it. The server refuses one outside it. Boxes, ODF and joints are not filtered (owner rule, 2026-11-27).
  - Item 33 (web, Android, iPhone): the tube colour is picked from the owner's twelve; each screen shows the name in its language and the Excel keeps the English code. A colour typed before stays.
  - Item 39 (web, Android, iPhone): every material problem of the line at once; the cable total no longer hides behind a drum difference.
  - Item 37 (web): a pick from the list zooms the map to the element.
  - Item 38 (web): «المسجّل X من Y م.ط» instead of «العقد Y». Zero-quantity lines stay offered (ADR-044 rule 3, `ITEM_OVERRUN`).
  - Item 40 (web): «تم الحفظ والإرسال» goes once the next recording has a line.
  - Item 41 (web): «فهمت التحذيرات، احفظ رغم ذلك».
- **Tests:**
  - Shared: capacity of a line (from, above, up to; sub group; no capacity), the cable filter, twelve colours, every problem at once (tests first).
  - API: a cable outside the capacity refused.
  - Web (tests first): the offer by capacity, colour select and an old colour, problems at once, colour names in the view and on the cross-connection page, list zoom, line wording, result cleared.
  - Phone: the offer by capacity, the colour picker, colour names.
  - i18n: the colloquial test catches «عايز», failing first on the old text.
- **Checked on staging (2026-12-26), after PR #175, nothing saved:**
  - Web General: «كابينة 1-7» picked from the list is centred on the map; 31 elements in view became 2.
  - Route «مسار من 1-2 …», installation, sub group «لحد 12 فرعة»: «2-9-1 … المسجّل 823 من 97,500 م.ط». Only ABF 4, 8 and 12 are offered.
  - ABF 4 at 99 with a drum 0–90 shows the drum difference beside it and the cable total on the list at once. The acknowledgement reads «فهمت التحذيرات، احفظ رغم ذلك».
  - Secondary box 1-1/1, 2-12-4-2: all 9 box materials are still offered. The colour select shows its placeholder and the 12 Arabic names.
  - iPhone `/field/` at 375 px: 12 colour chips with their swatches. «برتقالي» picked and highlighted; the draft discarded with «حذف التعديلات»; sync «كل شيء متزامن».
- **Not seen on staging:** Android waits for the teammate's EAS update.

### User test of «تجربه أ», items 42–45 and three small findings: a record's state from its lines, the project menu on a phone, the drawings page after publishing (owner, 2026-12-26) — ADR-096
- **Done:**
  - Item 42:
    - Web «العمل المسجّل»: each record shows its lines' states («مقبول (1) · مُرجَع للتصحيح (1)»), not «بانتظار المراجعة» over decided lines.
    - Web: the page no longer says «للقراءة فقط»; «إرسال التصحيح» ends with «تم إرسال التصحيح، والبند عاد إلى انتظار المراجعة».
    - Android and iPhone: the waiting list says the same states.
  - Item 43 (web at phone width): the project menu folds behind one button that names the page.
  - Item 44: checked against ADR-065 on staging. Cabinet 1-4 minimum 5 = 2 LGX + 3 boxes with a BOX works line; 0 recorded; 5 missing. No change.
  - Item 45 (Android and iPhone): after «نشر الموقع» the open review says «منشورة» and the page says the site was published.
  - Web: the draft certificate header reads «يأخذ رقمه عند الإصدار», not «مسودة» twice; the colour placeholder reads «اختر لون الأنبوب».
  - Android and iPhone: an empty material field is not red before «التالي»; a wrong value is red at once.
- **Tests (each failing first):**
  - Shared: line state counts.
  - Web: states from the lines, no «Read only», the correction notice, the folded menu, the certificate header.
  - Phone: the waiting-list states, the review after publishing, material fields after «التالي» (flow and model).
- **Staging:** merged (PR #176) and checked on staging (2026-12-26). Android waits for the teammate's EAS update.

### As-Built from the recorded work, finished cabinets only in a certificate, its DXF drawing (owner, 2026-12-26, «نفذ كل الاجزاء … وارفع وادمج») — ADR-097
- **Done (one PR for the six parts of the approved plan):**
  - **Ways.** The CAD worker reads where each single starts from the connector marks (mapping target «علامة كونكتور», Secondary only). The spares are counted from it. A single whose start is not explained is an error before publishing.
  - **Recording (web, Android, iPhone).** The executed part on the route (whole or first and last point), «خلص» for the General and the installations of a cabinet, «الحفر مشترك», رينج, cancel and restore, number, type, ways and duct size, a new element on a layer of the drawing with work on it at once. All with the review of the As-Built, offline too.
  - **As-Built drawing.** Web: the first tab of «الأزبلت», and the map of the recording page. Android and iPhone: the site map and the element's sheet. Strong and faint lines, texts, marks, what is left of every cabinet and element.
  - **Certificate.** Only finished cabinets and finished General elements are picked, with what is left named. Box and رينج numbers are proposed, edited by swap and frozen at the issue; the sheets and the cross-connection use them.
  - **DXF.** One file for each drawing of each version, written by the worker on a copy of the original from a frozen model. The As-Built file of any General or Secondary uses the same writer.
  - **Database:** migrations 0048 and 0049.
- **Security review (Opus) of the change:** 1 high, 3 medium, 6 low; all fixed or decided in the ADR. The high one: the gate read the last revision while the lines read the revision the work was recorded on.
- **Limits:**
  - A contract line with no main group finishes nothing, so its cabinet stays open.
  - Items with only an Arabic name (concrete, room, ODF) are not written in the DXF.
  - A drawing published before this change keeps the old contact rule until its connector marks are mapped.
  - The trial Secondary has five singles about 1 m away from their bundle; they show as errors before publishing until the drawing is corrected.
  - Web: ticks and data changes not yet sent are lost if the tab closes.
  - The scale at which the texts appear on the screen (1.5 m a pixel) is a first guess.
  - The circles round the name of a cabinet not executed yet stay strong in the As-Built file.
  - The files were checked with ezdxf and rendered pictures, not yet in AutoCAD.
- **Tests:** unit 5,192 (web 2,124, API 1,229, shared 879, phone 833, geometry 92, sync 22, i18n 10, tokens 3); API on real PostGIS, Redis and MinIO 782 of 783, 2 skipped (one photo-upload test resets its connection on Windows only); CAD worker 714 and 94 on the database (4 converter tests need Linux); browser tests 22.
- **Staging:** PR #177 merged (`/health` 4c1da05). The first look found that the drawing did not open; fixed below. Not checked yet: the DXF in AutoCAD. Android waits for the teammate's EAS update.
- **Fixes after the first look on staging (web, Android, iPhone):**
  - The drawing of a real design could not be read: a flattened curve repeats a point (7 routes of the trial work order), and the answer was checked with the rule for what a supervisor draws. Answers now have their own geometry rule (`DrawnGeometrySchema`); edits keep the strict one.
  - When the original drawing cannot be shown (not prepared, not fitting, switched off), the elements not executed were missing. The scene now draws every element and writes its name.
  - «بانتظار المراجعة» showed beside «المدني لم يكتمل» when nothing waited.
  - Texts: executed names first, then the bundle's own text, which slides along its route to find room; a connector is said inside the text of its single; symbols are smaller while the whole site is in view.
- **Staging:** PR #178 merged (`/health` 83a79f7). Looked at with the trial work order: both drawings open; the Secondary shows its original faint, recorded work strong with its texts, the panel of a cabinet and what is left per cabinet; the As-Built DXF of the Secondary was written by the worker in 7 seconds (1.5 MB); the certificate screen locks every cabinet and element, since none is finished.
- **Fixes after the second look (web, Android, iPhone):**
  - Web only: «سجّل شغل» never received the As-Built state, because the gateway of the web did not know its route. The page worked without it in silence: no As-Built look on its map, no part of a route, no «خلص», no cancel or رينج. The phones ask the server directly and had it. A test now sends every call of the page through the real gateway.
  - The original of a drawing nobody had opened in the CAD viewer was never prepared, so the trial General showed its elements alone everywhere. Publishing now asks for it, and the As-Built page asks for the older ones.
  - While the original downloads, the elements are shown alone at once with a line that says why (before: only the connector dots).
  - The connector dots and the T of a رينج shrink with the symbols while the whole site is in view.
  - «As Plan 7 Way 485 م» without the dot between type and length.
