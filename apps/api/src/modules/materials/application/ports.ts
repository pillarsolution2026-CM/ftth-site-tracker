import type { MaterialChoice } from '@ftth/shared';
import type { DomainEventInput } from '../../../common/event-log.port.js';
import type { BaseChange, ChoiceState, ListedMaterial } from '../domain/materials-lists.js';

/** A contract's sheet in force (its latest row is an upload, not a removal). */
export interface ContractSheetRecord {
  id: string;
  fileName: string;
  sha256: string;
  uploadedAt: Date;
  /** Empty when the uploader was removed. */
  uploadedByName: string;
  entries: ListedMaterial[];
}

/** Reads (no transaction): every list reads the latest append-only rows. */
export interface MaterialsQueries {
  contractExists(contractId: string): Promise<boolean>;
  /** The latest choice of every name that has one (by key). */
  choices(): Promise<Map<string, ChoiceState>>;
  baseChanges(): Promise<BaseChange[]>;
  /** The sheet in force of every contract that has one, oldest upload first. */
  contractSheets(): Promise<Array<{ contractId: string; entries: ListedMaterial[] }>>;
  contractSheet(contractId: string): Promise<ContractSheetRecord | null>;
  /** Works main groups of every contract BOQ (ADR-048 states, manual choices included). */
  allBoqMains(): Promise<Set<string>>;
  contractBoqMains(contractId: string): Promise<Set<string>>;
}

export interface NewChoice {
  key: string;
  name: string;
  version: number;
  choice: MaterialChoice | null;
  actorId: string;
  at: Date;
}

export interface NewBaseChange {
  key: string;
  name: string;
  unit: string;
  active: boolean;
  actorId: string;
  at: Date;
}

export interface NewSheet {
  id: string;
  contractId: string;
  storageKey: string;
  fileName: string;
  sizeBytes: number;
  sha256: string;
  rows: ListedMaterial[];
  actorId: string;
  at: Date;
}

export type MaterialsLockScope = 'choice' | 'base' | 'contract';

/** One database transaction. `lock` waits for any other transaction holding the same lock. */
export interface MaterialsTx {
  lock(scope: MaterialsLockScope, id: string): Promise<void>;
  contractExists(contractId: string): Promise<boolean>;
  /** Latest choice of a key; version 0 = never set. */
  choiceOf(key: string): Promise<ChoiceState>;
  baseChangesOf(key: string): Promise<BaseChange[]>;
  appendChoice(choice: NewChoice): Promise<void>;
  appendBaseChange(change: NewBaseChange): Promise<void>;
  /** The contract's sheet in force, if any. */
  currentSheet(contractId: string): Promise<{ fileName: string; sha256: string } | null>;
  insertSheet(sheet: NewSheet): Promise<void>;
  insertRemoval(input: {
    id: string;
    contractId: string;
    actorId: string;
    at: Date;
  }): Promise<void>;
  appendEvent(event: DomainEventInput): Promise<void>;
}

export interface MaterialsUnitOfWork {
  run<T>(work: (tx: MaterialsTx) => Promise<T>): Promise<T>;
}
