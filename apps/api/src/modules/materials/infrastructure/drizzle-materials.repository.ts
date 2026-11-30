import { MaterialChoiceSchema } from '@ftth/shared';
import { sql } from 'drizzle-orm';
import type { DomainEventInput } from '../../../common/event-log.port.js';
import { contractMainGroupCounts } from '../../../db/contract-main-groups.js';
import type { Database, DbHandle } from '../../../db/db.module.js';
import { DrizzleEventLog } from '../../../db/drizzle-event-log.js';
import { rowsOf } from '../../../db/sql.js';
import type {
  ContractSheetRecord,
  MaterialsLockScope,
  MaterialsQueries,
  MaterialsTx,
  MaterialsUnitOfWork,
  NewBaseChange,
  NewChoice,
  NewSheet,
} from '../application/ports.js';
import type { BaseChange, ChoiceState, ListedMaterial } from '../domain/materials-lists.js';

// Arbitrary constant namespace for pg_advisory_xact_lock(int, int) (ADR-065); not the sync lock's.
const MATERIALS_LOCK_NAMESPACE = 727_065;

interface ChoiceRow extends Record<string, unknown> {
  name_key: string;
  version: number;
  kind: string | null;
  specs: unknown;
  main_group: string | null;
}

const toChoiceState = (row: ChoiceRow): ChoiceState => ({
  version: row.version,
  choice:
    row.kind === null
      ? null
      : MaterialChoiceSchema.parse({ kind: row.kind, specs: row.specs, main: row.main_group }),
});

interface BaseChangeRow extends Record<string, unknown> {
  seq: string | number;
  name_key: string;
  name: string;
  unit: string;
  active: boolean;
}

const toBaseChange = (row: BaseChangeRow): BaseChange => ({
  seq: Number(row.seq),
  key: row.name_key,
  name: row.name,
  unit: row.unit,
  active: row.active,
});

interface EntryRow extends Record<string, unknown> {
  name_key: string;
  name: string;
  unit: string;
}

const toEntry = (row: EntryRow): ListedMaterial => ({
  key: row.name_key,
  name: row.name,
  unit: row.unit,
});

export class DrizzleMaterialsQueries implements MaterialsQueries {
  constructor(private readonly db: DbHandle) {}

  async contractExists(contractId: string): Promise<boolean> {
    const rows = await rowsOf(this.db, sql`SELECT 1 FROM contracts WHERE id = ${contractId}`);
    return rows.length > 0;
  }

  async choices(): Promise<Map<string, ChoiceState>> {
    const rows = await rowsOf<ChoiceRow>(
      this.db,
      sql`SELECT DISTINCT ON (name_key) name_key, version, kind, specs, main_group
          FROM material_choices ORDER BY name_key, version DESC`,
    );
    return new Map(rows.map((row) => [row.name_key, toChoiceState(row)]));
  }

  async baseChanges(): Promise<BaseChange[]> {
    const rows = await rowsOf<BaseChangeRow>(
      this.db,
      sql`SELECT seq, name_key, name, unit, active FROM material_base_changes ORDER BY seq`,
    );
    return rows.map(toBaseChange);
  }

  async contractSheets(): Promise<Array<{ contractId: string; entries: ListedMaterial[] }>> {
    const rows = await rowsOf<EntryRow & { contract_id: string }>(
      this.db,
      sql`WITH latest AS (
            SELECT DISTINCT ON (contract_id) id, contract_id, removed, seq
            FROM contract_material_sheets ORDER BY contract_id, seq DESC
          )
          SELECT l.contract_id, r.name_key, r.name, r.unit
          FROM latest l JOIN contract_material_rows r ON r.sheet_id = l.id
          WHERE NOT l.removed ORDER BY l.seq, r.position`,
    );
    const byContract = new Map<string, ListedMaterial[]>();
    for (const row of rows) {
      const list = byContract.get(row.contract_id) ?? [];
      list.push(toEntry(row));
      byContract.set(row.contract_id, list);
    }
    return [...byContract].map(([contractId, entries]) => ({ contractId, entries }));
  }

  async contractSheet(contractId: string): Promise<ContractSheetRecord | null> {
    const [sheet] = await rowsOf<{
      id: string;
      removed: boolean;
      file_name: string | null;
      sha256: string | null;
      uploaded_at: Date | string;
      uploaded_by_name: string | null;
    }>(
      this.db,
      sql`SELECT s.id, s.removed, s.file_name, s.sha256, s.uploaded_at,
                 u.display_name AS uploaded_by_name
          FROM contract_material_sheets s LEFT JOIN users u ON u.id = s.uploaded_by
          WHERE s.contract_id = ${contractId} ORDER BY s.seq DESC LIMIT 1`,
    );
    if (!sheet || sheet.removed) return null;
    const rows = await rowsOf<EntryRow>(
      this.db,
      sql`SELECT name_key, name, unit FROM contract_material_rows
          WHERE sheet_id = ${sheet.id} ORDER BY position`,
    );
    return {
      id: sheet.id,
      fileName: sheet.file_name ?? '',
      sha256: sheet.sha256 ?? '',
      uploadedAt: new Date(sheet.uploaded_at),
      uploadedByName: sheet.uploaded_by_name ?? '',
      entries: rows.map(toEntry),
    };
  }

  async allBoqMains(): Promise<Set<string>> {
    const mains = new Set<string>();
    for (const perContract of (await contractMainGroupCounts(this.db)).values()) {
      for (const main of perContract.keys()) mains.add(main);
    }
    return mains;
  }

  async contractBoqMains(contractId: string): Promise<Set<string>> {
    const perContract = await contractMainGroupCounts(this.db, contractId);
    return new Set(perContract.get(contractId)?.keys() ?? []);
  }
}

class DrizzleMaterialsTx implements MaterialsTx {
  private readonly events: DrizzleEventLog;

  constructor(private readonly db: DbHandle) {
    this.events = new DrizzleEventLog(db);
  }

  async lock(scope: MaterialsLockScope, id: string): Promise<void> {
    await this.db.execute(
      sql`SELECT pg_advisory_xact_lock(${MATERIALS_LOCK_NAMESPACE}, hashtext(${`${scope}:${id}`}))`,
    );
  }

  async contractExists(contractId: string): Promise<boolean> {
    const rows = await rowsOf(this.db, sql`SELECT 1 FROM contracts WHERE id = ${contractId}`);
    return rows.length > 0;
  }

  async choiceOf(key: string): Promise<ChoiceState> {
    const [row] = await rowsOf<ChoiceRow>(
      this.db,
      sql`SELECT name_key, version, kind, specs, main_group FROM material_choices
          WHERE name_key = ${key} ORDER BY version DESC LIMIT 1`,
    );
    return row ? toChoiceState(row) : { version: 0, choice: null };
  }

  async baseChangesOf(key: string): Promise<BaseChange[]> {
    const rows = await rowsOf<BaseChangeRow>(
      this.db,
      sql`SELECT seq, name_key, name, unit, active FROM material_base_changes
          WHERE name_key = ${key} ORDER BY seq`,
    );
    return rows.map(toBaseChange);
  }

  async appendChoice(choice: NewChoice): Promise<void> {
    const body = choice.choice;
    await this.db.execute(
      sql`INSERT INTO material_choices
            (name_key, name, version, kind, specs, main_group, chosen_by, chosen_at)
          VALUES (${choice.key}, ${choice.name}, ${choice.version}, ${body?.kind ?? null},
                  ${body === null ? null : JSON.stringify(body.specs)}::jsonb,
                  ${body?.main ?? null}, ${choice.actorId}, ${choice.at.toISOString()})`,
    );
  }

  async appendBaseChange(change: NewBaseChange): Promise<void> {
    await this.db.execute(
      sql`INSERT INTO material_base_changes (name_key, name, unit, active, changed_by, changed_at)
          VALUES (${change.key}, ${change.name}, ${change.unit}, ${change.active},
                  ${change.actorId}, ${change.at.toISOString()})`,
    );
  }

  async currentSheet(contractId: string): Promise<{ fileName: string; sha256: string } | null> {
    const [row] = await rowsOf<{
      removed: boolean;
      file_name: string | null;
      sha256: string | null;
    }>(
      this.db,
      sql`SELECT removed, file_name, sha256 FROM contract_material_sheets
          WHERE contract_id = ${contractId} ORDER BY seq DESC LIMIT 1`,
    );
    if (!row || row.removed) return null;
    return { fileName: row.file_name ?? '', sha256: row.sha256 ?? '' };
  }

  async insertSheet(sheet: NewSheet): Promise<void> {
    await this.db.execute(
      sql`INSERT INTO contract_material_sheets
            (id, contract_id, removed, storage_key, file_name, size_bytes, sha256, row_count,
             uploaded_by, uploaded_at)
          VALUES (${sheet.id}, ${sheet.contractId}, false, ${sheet.storageKey}, ${sheet.fileName},
                  ${sheet.sizeBytes}, ${sheet.sha256}, ${sheet.rows.length}, ${sheet.actorId},
                  ${sheet.at.toISOString()})`,
    );
    // One statement: the rows are numbered in list order from a JSON array (bound as one value).
    await this.db.execute(
      sql`INSERT INTO contract_material_rows (sheet_id, position, name_key, name, unit)
          SELECT ${sheet.id}::uuid, t.ord::int, t.elem->>'key', t.elem->>'name', t.elem->>'unit'
          FROM jsonb_array_elements(${JSON.stringify(sheet.rows)}::jsonb)
               WITH ORDINALITY AS t(elem, ord)`,
    );
  }

  async insertRemoval(input: {
    id: string;
    contractId: string;
    actorId: string;
    at: Date;
  }): Promise<void> {
    await this.db.execute(
      sql`INSERT INTO contract_material_sheets (id, contract_id, removed, uploaded_by, uploaded_at)
          VALUES (${input.id}, ${input.contractId}, true, ${input.actorId},
                  ${input.at.toISOString()})`,
    );
  }

  async appendEvent(event: DomainEventInput): Promise<void> {
    await this.events.append(event);
  }
}

export class DrizzleMaterialsUnitOfWork implements MaterialsUnitOfWork {
  constructor(private readonly db: Database) {}

  run<T>(work: (tx: MaterialsTx) => Promise<T>): Promise<T> {
    return this.db.transaction((tx) => work(new DrizzleMaterialsTx(tx)));
  }
}
