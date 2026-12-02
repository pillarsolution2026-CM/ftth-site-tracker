import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { AppModule } from '../../src/app.module.js';
import { configureApp } from '../../src/app.setup.js';
import { APP_ENV, loadEnv } from '../../src/config/config.module.js';
import { schema } from '../../src/db/schema.js';
import { seed } from '../../src/db/seed.js';

export interface TestContext {
  app: INestApplication;
  pool: pg.Pool;
  /** Directory behind the `fs` storage adapter of this app instance. */
  storageRoot: string;
  close(): Promise<void>;
}

export interface ProviderOverride {
  token: string;
  value: unknown;
}

/**
 * The env schema wants a POSIX-style absolute root (`/...`). On Windows the temp directory is
 * `C:\...`: use it without the drive letter and with forward slashes (resolved on the current
 * drive, so TEMP must be on the drive the tests run from). A no-op on Linux (CI).
 */
function storageRootEnv(directory: string): string {
  return process.platform === 'win32'
    ? directory.replace(/^[A-Za-z]:/, '').replaceAll('\\', '/')
    : directory;
}

/** Boots the real application against the given PostGIS database and applies the dev seed. */
export async function createTestContext(
  databaseUrl: string,
  overrides: NodeJS.ProcessEnv = {},
  providerOverrides: ProviderOverride[] = [],
): Promise<TestContext> {
  const storageRoot = await mkdtemp(join(tmpdir(), 'ftth-int-storage-'));
  const env = loadEnv({
    NODE_ENV: 'test',
    DATABASE_URL: databaseUrl,
    REDIS_URL: 'redis://localhost:6379',
    STORAGE_DRIVER: 'fs',
    STORAGE_FS_ROOT: storageRootEnv(storageRoot),
    JWT_ACCESS_SECRET: 'integration-test-secret-integration-test-secret',
    CORS_ORIGINS: 'http://localhost:3000',
    // Generous by default so suites that log in repeatedly never trip the limiter.
    AUTH_LOGIN_RATE_LIMIT: '10000',
    AUTH_REFRESH_RATE_LIMIT: '10000',
    SYNC_RATE_LIMIT: '100000',
    SYNC_UPLOAD_RATE_LIMIT: '100000',
    FILE_RATE_LIMIT: '100000',
    // ADR-045: the existing suites keep testing the enabled behaviour; drawing-flow-off.int-spec.ts
    // overrides these to check the switched-off one.
    DRAWING_INSTALLATION_QUESTION: 'on',
    DRAWING_BOX_TYPES: 'on',
    DRAWING_READING_TOTALS: 'on',
    ...overrides,
  });

  const pool = new pg.Pool({ connectionString: databaseUrl });
  await seed(drizzle(pool, { schema }));

  let builder = Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(APP_ENV)
    .useValue(env);
  for (const { token, value } of providerOverrides) {
    builder = builder.overrideProvider(token).useValue(value);
  }
  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication();
  configureApp(app, env);
  await app.init();

  return {
    app,
    pool,
    storageRoot,
    close: async () => {
      await app.close();
      await pool.end();
      await rm(storageRoot, { recursive: true, force: true });
    },
  };
}
