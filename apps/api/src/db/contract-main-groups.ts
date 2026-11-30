import type { ManualItemGroup } from '@ftth/shared';
import { sql } from 'drizzle-orm';
import { itemGroupStates } from '../common/item-groups.js';
import type { DbHandle } from './db.module.js';
import { rowsOf } from './sql.js';

/**
 * Works main group (ADR-048) of each priced line, per contract: the admin's latest choice of a
 * line, else the system rule; a line without a group is absent. Whole BOQs are read because the
 * rule reads the headings above each line. `contractId` limits the read to one contract (it may
 * then be absent from the map).
 */
export async function contractItemMains(
  db: DbHandle,
  contractId?: string,
): Promise<Map<string, Map<string, string>>> {
  const lines = await rowsOf<{
    id: string;
    contract_id: string;
    kind: 'item' | 'heading';
    code: string;
    description: string | null;
    unit: string | null;
  }>(
    db,
    contractId === undefined
      ? sql`SELECT id, contract_id, kind, code, description, unit FROM contract_items
            ORDER BY contract_id, line_no`
      : sql`SELECT id, contract_id, kind, code, description, unit FROM contract_items
            WHERE contract_id = ${contractId} ORDER BY contract_id, line_no`,
  );
  const choices = await rowsOf<{
    contract_item_id: string;
    main_group: string | null;
    sub_group: string | null;
  }>(
    db,
    // Newest first: the first row seen for an item is in force.
    contractId === undefined
      ? sql`SELECT contract_item_id, main_group, sub_group FROM contract_item_group_choices
            ORDER BY chosen_at DESC, id DESC`
      : sql`SELECT contract_item_id, main_group, sub_group FROM contract_item_group_choices
            WHERE contract_id = ${contractId} ORDER BY chosen_at DESC, id DESC`,
  );
  const manual = new Map<string, ManualItemGroup>();
  for (const row of choices) {
    if (manual.has(row.contract_item_id)) continue;
    manual.set(row.contract_item_id, {
      group: row.main_group === null ? null : { main: row.main_group, sub: row.sub_group },
    });
  }
  const byContract = new Map<string, typeof lines>();
  for (const line of lines) {
    const list = byContract.get(line.contract_id) ?? [];
    list.push(line);
    byContract.set(line.contract_id, list);
  }
  const result = new Map<string, Map<string, string>>();
  for (const [id, contractLines] of byContract) {
    const mains = new Map<string, string>();
    const states = itemGroupStates(
      contractLines.map((line) => ({
        id: line.id,
        kind: line.kind,
        code: line.code,
        description: line.description,
        unit: line.unit,
      })),
      manual,
    );
    for (const [itemId, state] of states) {
      if (state.group) mains.set(itemId, state.group.main);
    }
    result.set(id, mains);
  }
  return result;
}

/** Priced lines per works main group for each contract's BOQ (see `contractItemMains`). */
export async function contractMainGroupCounts(
  db: DbHandle,
  contractId?: string,
): Promise<Map<string, Map<string, number>>> {
  const result = new Map<string, Map<string, number>>();
  for (const [id, mains] of await contractItemMains(db, contractId)) {
    const counts = new Map<string, number>();
    for (const main of mains.values()) counts.set(main, (counts.get(main) ?? 0) + 1);
    result.set(id, counts);
  }
  return result;
}
