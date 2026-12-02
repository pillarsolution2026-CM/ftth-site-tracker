import type { Database } from '@nozbe/watermelondb';
import LokiJSAdapter from '@nozbe/watermelondb/adapters/lokijs';
import { createLocalDatabase } from './database';
import { localMigrations, localSchema } from './schema';

let instance: Database | null = null;

/**
 * The web twin of the SQLite database (ADR-072): the same schema and migrations on LokiJS, saved
 * to IndexedDB incrementally. No web worker: one tab writes at a time and Safari is the target.
 */
export function nativeDatabase(): Database {
  instance ??= createLocalDatabase(
    new LokiJSAdapter({
      schema: localSchema,
      migrations: localMigrations,
      dbName: 'ftth_field',
      useWebWorker: false,
      useIncrementalIndexedDB: true,
      // Another tab of the app took the database: this one must reload to see its writes.
      onSetUpError: () => undefined,
    }),
  );
  return instance;
}
