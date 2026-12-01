import { randomUUID } from 'node:crypto';
import { EXPECTED_USER_HEADER, MeResponseSchema, OfflineBundleSchema } from '@ftth/shared';
import { hash } from '@node-rs/argon2';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { createExecutionFixture, type ExecutionFixture } from './support/execution-fixtures.js';
import { ensureMember, loginAs } from './support/helpers.js';
import { createTestContext, type TestContext } from './support/test-app.js';

/**
 * ADR-069 sessions: a queued operation is only accepted as the user who recorded it
 * (x-expected-user), and a token that says "admin" is re-checked against the user every time.
 */

let ctx: TestContext;
let fx: ExecutionFixture;

beforeAll(async () => {
  ctx = await createTestContext(inject('databaseUrl'));
  fx = await createExecutionFixture(ctx);
}, 180_000);

afterAll(async () => {
  await ctx?.close();
});

const http = () => request(ctx.app.getHttpServer());
const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

async function meId(token: string): Promise<string> {
  const res = await http().get('/auth/me').set(auth(token));
  return MeResponseSchema.parse(res.body).id;
}

describe('x-expected-user on the sync routes', () => {
  const syncUrl = (path: string) => `/projects/${fx.projectId}/sync/${path}`;
  const emptyPush = () => ({
    deviceId: randomUUID(),
    ops: [
      {
        kind: 'execution_update.record',
        clientOpId: randomUUID(),
        capturedAt: new Date().toISOString(),
        payload: {
          featureId: fx.boxA,
          designRevisionId: fx.revisionId,
          workType: 'civil',
          lines: [
            {
              workOrderItemId: fx.items.civilPieces,
              quantity: '0.01',
              role: 'work',
              performer: { kind: 'self' },
            },
          ],
          label: null,
          note: null,
          gps: null,
          photos: [
            {
              photoId: randomUUID(),
              requirementKey: 'general',
              sha256: 'a'.repeat(64),
              sizeBytes: 1000,
              contentType: 'image/jpeg',
              takenAt: new Date().toISOString(),
              gps: null,
            },
          ],
          acknowledgedWarnings: [],
          workDate: null,
        },
      },
    ],
  });

  it('refuses a push, a photo status and a chunk of another user, before anything is read', async () => {
    const other = await meId(fx.tokens.supervisorB);
    const photoId = randomUUID();
    const pushRes = await http()
      .post(syncUrl('push'))
      // The body is invalid on purpose: the 409 comes before the body is looked at.
      .set({ ...auth(fx.tokens.supervisorA), [EXPECTED_USER_HEADER]: other })
      .send({ nonsense: true });
    expect(pushRes.status).toBe(409);
    expect(pushRes.body.details).toMatchObject({ reason: 'SESSION_CHANGED' });

    const status = await http()
      .get(syncUrl(`photos/${photoId}`))
      .set({ ...auth(fx.tokens.supervisorA), [EXPECTED_USER_HEADER]: other });
    expect(status.status).toBe(409);
    expect(status.body.details).toMatchObject({ reason: 'SESSION_CHANGED' });

    const chunk = await http()
      .put(syncUrl(`photos/${photoId}/content`))
      .set({ ...auth(fx.tokens.supervisorA), [EXPECTED_USER_HEADER]: other })
      .set('Content-Type', 'application/octet-stream')
      .send(Buffer.from([1, 2, 3]));
    expect(chunk.status).toBe(409);
    expect(chunk.body.details).toMatchObject({ reason: 'SESSION_CHANGED' });
  });

  it('treats a malformed header as a mismatch, also for a user without access', async () => {
    const res = await http()
      .post(syncUrl('push'))
      .set({ ...auth(fx.tokens.supervisorB), [EXPECTED_USER_HEADER]: 'nope' })
      .send(emptyPush());
    expect(res.status).toBe(409);
  });

  it('accepts the same user in any case, and a request without the header', async () => {
    const mine = await meId(fx.tokens.supervisorA);
    const same = await http()
      .post(syncUrl('push'))
      .set({ ...auth(fx.tokens.supervisorA), [EXPECTED_USER_HEADER]: mine.toUpperCase() })
      .send(emptyPush());
    expect(same.status).toBe(200);
    const phone = await http()
      .post(syncUrl('push'))
      .set(auth(fx.tokens.supervisorA))
      .send(emptyPush());
    expect(phone.status).toBe(200);
  });
});

describe('an admin in the token is re-read', () => {
  async function adminToken(): Promise<{ token: string; userId: string }> {
    const email = `admin-${randomUUID().slice(0, 8)}@ftth.local`;
    const created = await ctx.pool.query<{ id: string }>(
      `INSERT INTO users (email, display_name, password_hash, locale, is_admin)
       VALUES ($1, $1, $2, 'ar', true) RETURNING id`,
      [email, await hash('Admin#98765')],
    );
    return { token: await loginAs(ctx, email, 'Admin#98765'), userId: created.rows[0]?.id ?? '' };
  }
  const list = (token: string) =>
    http().get(`/projects/${fx.projectId}/certificates`).set(auth(token));
  const create = (token: string) =>
    http().post(`/projects/${fx.projectId}/certificates`).set(auth(token)).send({});
  const issue = (token: string) =>
    http()
      .post(`/projects/${fx.projectId}/certificates/${randomUUID()}/issue`)
      .set(auth(token))
      .send({});

  it('lets a live admin in (certificates list, issue reaches validation)', async () => {
    const { token } = await adminToken();
    expect((await list(token)).status).toBe(200);
    expect((await create(token)).status).toBe(400);
  });

  it('refuses a deactivated admin with a live token on read and write', async () => {
    const { token, userId } = await adminToken();
    await ctx.pool.query('UPDATE users SET is_active = false WHERE id = $1', [userId]);
    expect((await list(token)).status).toBe(403);
    expect((await create(token)).status).toBe(403);
    expect((await issue(token)).status).toBe(403);
    expect(
      (await http().get(`/projects/${fx.projectId}/sync/bootstrap`).set(auth(token))).status,
    ).toBe(403);
  });

  it('refuses a demoted admin without a membership', async () => {
    const { token, userId } = await adminToken();
    await ctx.pool.query('UPDATE users SET is_admin = false WHERE id = $1', [userId]);
    expect((await list(token)).status).toBe(403);
    expect((await create(token)).status).toBe(403);
    expect((await issue(token)).status).toBe(403);
  });

  it('leaves a demoted admin just his membership (a supervisor has no certificates)', async () => {
    const { token, userId } = await adminToken();
    const email = (
      await ctx.pool.query<{ email: string }>('SELECT email FROM users WHERE id = $1', [userId])
    ).rows[0]?.email;
    await ensureMember(ctx.pool, {
      email: email ?? '',
      password: 'Admin#98765',
      role: 'supervisor',
      projectId: fx.projectId,
    });
    await ctx.pool.query('UPDATE users SET is_admin = false WHERE id = $1', [userId]);
    expect((await list(token)).status).toBe(403);
    // His membership still works: the bootstrap of a supervisor without sites is empty of materials.
    const res = await http().get(`/projects/${fx.projectId}/sync/bootstrap`).set(auth(token));
    expect(res.status).toBe(200);
    expect(OfflineBundleSchema.parse(res.body).materials).toEqual([]);
  });

  it('refuses a demoted admin on the contractor portal and the admin area', async () => {
    const { token, userId } = await adminToken();
    await ctx.pool.query('UPDATE users SET is_admin = false WHERE id = $1', [userId]);
    expect((await http().get('/admin/users').set(auth(token))).status).toBe(403);
    expect((await http().get('/contractor/me').set(auth(token))).status).toBe(403);
  });
});
