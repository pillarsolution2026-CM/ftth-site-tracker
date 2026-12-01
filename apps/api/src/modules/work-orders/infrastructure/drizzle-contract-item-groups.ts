import type { ItemGroup, ManualItemGroup } from '@ftth/shared';
import { asc, desc, inArray } from 'drizzle-orm';
import { itemGroupStates } from '../../../common/item-groups.js';
import type { DbHandle } from '../../../db/db.module.js';
import { contractItemGroupChoices, contractItems } from '../../../db/schema.js';
import type { ContractItemGroups } from '../domain/work-order.repository.js';

/** Reads contract lines and the admin's choices straight from their tables, read-only (like the catalog). */
export class DrizzleContractItemGroups implements ContractItemGroups {
  /**
   * `known`: only for a reader of one request or transaction, which then reads each BOQ once
   * (contract -> item -> group). Never on a shared instance.
   */
  constructor(
    private readonly db: DbHandle,
    private readonly known: Map<string, Map<string, ItemGroup>> | null = null,
  ) {}

  static perRequest(db: DbHandle): DrizzleContractItemGroups {
    return new DrizzleContractItemGroups(db, new Map());
  }

  /** Works main group of every grouped item of the contract. */
  async mainsOfContract(contractId: string): Promise<Map<string, string>> {
    const groups = (await this.load([contractId])).get(contractId);
    return new Map([...(groups ?? [])].map(([itemId, group]) => [itemId, group.main]));
  }

  async groupsOf(contractItemIds: readonly string[]): Promise<Map<string, ItemGroup>> {
    const wanted = new Set(contractItemIds);
    const result = new Map<string, ItemGroup>();
    if (wanted.size === 0) return result;

    const owners = await this.db
      .selectDistinct({ contractId: contractItems.contractId })
      .from(contractItems)
      .where(inArray(contractItems.id, [...wanted]));
    const groups = await this.load(owners.map((row) => row.contractId));
    for (const ofContract of groups.values()) {
      for (const [id, group] of ofContract) {
        if (wanted.has(id)) result.set(id, group);
      }
    }
    return result;
  }

  private async load(wanted: readonly string[]): Promise<Map<string, Map<string, ItemGroup>>> {
    const result = new Map<string, Map<string, ItemGroup>>();
    for (const id of wanted) {
      const groups = this.known?.get(id);
      if (groups) result.set(id, groups);
    }
    const contractIds = wanted.filter((id) => !result.has(id));
    if (contractIds.length === 0) return result;

    // Whole BOQs, in two queries for all contracts: the rule reads the headings above each line.
    const lines = await this.db
      .select({
        id: contractItems.id,
        contractId: contractItems.contractId,
        kind: contractItems.kind,
        code: contractItems.code,
        description: contractItems.description,
        unit: contractItems.unit,
      })
      .from(contractItems)
      .where(inArray(contractItems.contractId, contractIds))
      .orderBy(asc(contractItems.contractId), asc(contractItems.lineNo));
    const choices = await this.db
      .select()
      .from(contractItemGroupChoices)
      .where(inArray(contractItemGroupChoices.contractId, contractIds))
      .orderBy(desc(contractItemGroupChoices.chosenAt), desc(contractItemGroupChoices.id));

    const manual = new Map<string, ManualItemGroup>();
    for (const row of choices) {
      if (manual.has(row.contractItemId)) continue; // newest first
      manual.set(row.contractItemId, {
        group: row.mainGroup === null ? null : { main: row.mainGroup, sub: row.subGroup },
      });
    }

    for (const contractId of contractIds) {
      const states = itemGroupStates(
        lines.filter((line) => line.contractId === contractId),
        manual,
      );
      const groups = new Map<string, ItemGroup>();
      for (const [id, state] of states) {
        if (state.group) groups.set(id, state.group);
      }
      result.set(contractId, groups);
      this.known?.set(contractId, groups);
    }
    return result;
  }
}
