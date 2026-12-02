import { z } from 'zod';
import { DrawingFlowSwitchSchema } from '../cad/drawing-flow.js';

/** Default JWT secret shipped in infra/docker-compose.yml for local development only. */
export const DEV_DEFAULT_JWT_ACCESS_SECRET = 'dev-only-secret-change-me-dev-only-secret-change-me';

/** `KEY=` in an env file means "not set" for optional settings. */
function emptyToUndefined(value: unknown): unknown {
  return value === '' ? undefined : value;
}

/** API process environment. Parsed once at startup; the process fails fast on invalid config. */
export const ApiEnvSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(3001),
    DATABASE_URL: z.url(),
    REDIS_URL: z.url(),
    /** Object storage adapter (ADR-012). `fs` = directory shared with the CAD worker. */
    STORAGE_DRIVER: z.enum(['fs', 's3']).default('fs'),
    /** Absolute root directory for STORAGE_DRIVER=fs (a volume mounted in api and cad-worker). */
    STORAGE_FS_ROOT: z
      .string()
      .regex(/^\//, 'STORAGE_FS_ROOT must be an absolute path')
      .default('/var/lib/ftth/storage'),
    /** Max size of any single upload (CAD, PDF, xlsx), in MiB. */
    MAX_UPLOAD_MB: z.coerce.number().int().positive().max(1024).default(100),
    // S3 settings are required only when STORAGE_DRIVER=s3 (checked below).
    S3_ENDPOINT: z.url().optional(),
    S3_BUCKET: z.string().min(1).optional(),
    S3_ACCESS_KEY: z.string().min(1).optional(),
    S3_SECRET_KEY: z.string().min(1).optional(),
    S3_REGION: z.string().min(1).default('us-east-1'),
    JWT_ACCESS_SECRET: z.string().min(32),
    JWT_ACCESS_TTL_SECONDS: z.coerce.number().int().positive().default(900),
    REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(30),
    APP_VERSION: z.string().min(1).default('dev'),
    AUTH_LOGIN_RATE_LIMIT: z.coerce.number().int().positive().default(5),
    AUTH_REFRESH_RATE_LIMIT: z.coerce.number().int().positive().default(30),
    AUTH_RATE_LIMIT_WINDOW_SECONDS: z.coerce.number().int().positive().default(60),
    /**
     * Phase 3 sync hardening (ADR-024, security review M3/M4). Technical values, owner may tune.
     * Requests per user per minute to push, changes and bootstrap; a device sends ≤ 50 ops per push.
     */
    SYNC_RATE_LIMIT: z.coerce.number().int().positive().default(120),
    /** Photo chunk requests per user per minute (1 MiB chunks: ≈ 10 MB/s). */
    SYNC_UPLOAD_RATE_LIMIT: z.coerce.number().int().positive().default(600),
    /** Uploads parsed on the server, exports and PDF conversions, per user and minute (ADR-069). */
    FILE_RATE_LIMIT: z.coerce.number().int().positive().default(60),
    /** Bytes one user may hold in unfinished photo uploads, all projects (MiB). */
    SYNC_UPLOAD_BACKLOG_MB: z.coerce.number().int().positive().max(1024).default(64),
    /** Unfinished uploads with no new chunk for this long are discarded (the device restarts them). */
    SYNC_STALE_UPLOAD_HOURS: z.coerce.number().int().positive().default(24),
    /** How long a push waits for the project's sync lock before answering 429. */
    SYNC_LOCK_TIMEOUT_MS: z.coerce.number().int().positive().max(60_000).default(5000),
    /**
     * HMAC key for signed Martin tile URLs (ADR-021). When absent, the tile-url endpoint answers
     * 404 and /tiles/verify rejects everything. At least 32 characters.
     */
    TILE_URL_SECRET: z.preprocess(emptyToUndefined, z.string().min(32).optional()),
    /** Public base URL of Martin behind Caddy, e.g. https://tiles.staging.ftthtracker.projectflow.site */
    TILES_PUBLIC_URL: z.preprocess(emptyToUndefined, z.url().optional()),
    /**
     * Drawing-flow switches (ADR-045): `on` brings a dropped step back. Default `off` (owner
     * 2026-11-16): the General's installation question, box types by shape, the drawing totals.
     */
    DRAWING_INSTALLATION_QUESTION: DrawingFlowSwitchSchema,
    DRAWING_BOX_TYPES: DrawingFlowSwitchSchema,
    DRAWING_READING_TOTALS: DrawingFlowSwitchSchema,
    CORS_ORIGINS: z
      .string()
      .default('http://localhost:3000')
      .transform((value) => value.split(',').map((origin) => origin.trim())),
  })
  .superRefine((env, ctx) => {
    if (env.STORAGE_DRIVER === 's3') {
      for (const key of ['S3_ENDPOINT', 'S3_BUCKET', 'S3_ACCESS_KEY', 'S3_SECRET_KEY'] as const) {
        if (!env[key]) {
          ctx.addIssue({ code: 'custom', path: [key], message: `${key} is required for s3` });
        }
      }
    }
    if (env.NODE_ENV !== 'production') return;
    if (
      env.JWT_ACCESS_SECRET.includes('change-me') ||
      env.JWT_ACCESS_SECRET === DEV_DEFAULT_JWT_ACCESS_SECRET
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['JWT_ACCESS_SECRET'],
        message: 'JWT_ACCESS_SECRET must be a real secret in production (dev placeholder rejected)',
      });
    }
    if (env.TILE_URL_SECRET?.includes('change-me')) {
      ctx.addIssue({
        code: 'custom',
        path: ['TILE_URL_SECRET'],
        message: 'TILE_URL_SECRET must be a real secret in production (dev placeholder rejected)',
      });
    }
  });
export type ApiEnv = z.infer<typeof ApiEnvSchema>;
