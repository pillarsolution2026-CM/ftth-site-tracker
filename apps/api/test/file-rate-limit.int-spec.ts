import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { loginAs, SEED_LOGINS } from './support/helpers.js';
import { createTestContext, type TestContext } from './support/test-app.js';

let ctx: TestContext;
let admin: string;

beforeAll(async () => {
  ctx = await createTestContext(inject('databaseUrl'), { FILE_RATE_LIMIT: '3' });
  admin = await loginAs(ctx, ...SEED_LOGINS.admin);
});
afterAll(async () => {
  await ctx.close();
});

describe('file routes rate limit (ADR-069)', () => {
  it('answers 429 RATE_LIMITED with Retry-After once the user passes FILE_RATE_LIMIT in a minute', async () => {
    const preview = () =>
      request(ctx.app.getHttpServer())
        .post(`/admin/contracts/${randomUUID()}/import/preview`)
        .set('Authorization', `Bearer ${admin}`)
        .attach('file', Buffer.from('not a workbook'), 'x.xlsx');
    const statuses: number[] = [];
    for (let i = 0; i < 3; i++) statuses.push((await preview()).status);
    expect(statuses.every((status) => status !== 429)).toBe(true);
    const limited = await preview();
    expect(limited.status).toBe(429);
    expect(limited.body).toMatchObject({ code: 'RATE_LIMITED' });
    expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0);
  });

  it('does not limit routes that handle no file', async () => {
    for (let i = 0; i < 6; i++) {
      const res = await request(ctx.app.getHttpServer())
        .get('/admin/contracts')
        .set('Authorization', `Bearer ${admin}`);
      expect(res.status).toBe(200);
    }
  });
});
