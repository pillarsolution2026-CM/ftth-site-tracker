import { ELEMENT_KEYS, type ElementKey } from '@ftth/shared';
import { sql } from 'drizzle-orm';
import { contractMainGroupCounts } from '../../../db/contract-main-groups.js';
import type { Database, DbHandle } from '../../../db/db.module.js';
import { DrizzleEventLog } from '../../../db/drizzle-event-log.js';
import { rowsOf } from '../../../db/sql.js';
import type { DomainEventInput } from '../../../common/event-log.port.js';
import type {
  ElementGroupAdmin,
  ElementGroupAdminTx,
  ElementGroupRow,
  UsedMainGroup,
} from '../application/ports.js';

interface MapRow extends Record<string, unknown> {
  element: ElementKey;
  mains: string[];
  version: number;
}

const toRow = (row: MapRow): ElementGroupRow => ({
  element: row.element,
  mains: row.mains,
  version: row.version,
});

class DrizzleElementGroupAdminTx implements ElementGroupAdminTx {
  private readonly events: DrizzleEventLog;

  constructor(private readonly db: DbHandle) {
    this.events = new DrizzleEventLog(db);
  }

  async lockElement(element: ElementKey): Promise<ElementGroupRow | null> {
    const [row] = await rowsOf<MapRow>(
      this.db,
      sql`SELECT element, mains, version FROM element_group_map
          WHERE element = ${element} FOR UPDATE`,
    );
    return row ? toRow(row) : null;
  }

  async replace(input: {
    element: ElementKey;
    mains: readonly string[];
    version: number;
    actorId: string;
    at: Date;
  }): Promise<void> {
    // The array literal is built by the driver from a JSON array: no string splicing of names.
    await this.db.execute(sql`
      UPDATE element_group_map
      SET mains = ARRAY(SELECT jsonb_array_elements_text(${JSON.stringify(input.mains)}::jsonb)),
          version = ${input.version}, updated_by = ${input.actorId},
          updated_at = ${input.at.toISOString()}
      WHERE element = ${input.element}`);
  }

  async appendEvent(event: DomainEventInput): Promise<void> {
    await this.events.append(event);
  }
}

export class DrizzleElementGroupAdmin implements ElementGroupAdmin {
  constructor(private readonly db: Database) {}

  async list(): Promise<ElementGroupRow[]> {
    const rows = await rowsOf<MapRow>(
      this.db,
      sql`SELECT element, mains, version FROM element_group_map`,
    );
    return rows
      .map(toRow)
      .sort((a, b) => ELEMENT_KEYS.indexOf(a.element) - ELEMENT_KEYS.indexOf(b.element));
  }

  async usedMainGroups(): Promise<UsedMainGroup[]> {
    const counts = new Map<string, number>();
    for (const perContract of (await contractMainGroupCounts(this.db)).values()) {
      for (const [main, count] of perContract) counts.set(main, (counts.get(main) ?? 0) + count);
    }
    return [...counts].map(([main, lineCount]) => ({ main, lineCount }));
  }

  run<T>(work: (tx: ElementGroupAdminTx) => Promise<T>): Promise<T> {
    return this.db.transaction((tx) => work(new DrizzleElementGroupAdminTx(tx)));
  }
}
