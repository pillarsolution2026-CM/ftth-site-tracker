import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { SyncDrawingBackgroundSchema } from '@ftth/shared';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { createExecutionFixture, type ExecutionFixture } from './support/execution-fixtures.js';
import { createTestContext, type TestContext } from './support/test-app.js';

/**
 * «خريطة الموقع» on the phone draws the drawing itself under the features (owner 2026-12-20):
 * `GET …/sync/drawings/:drawingId/background`, then the file from `…/sync/revisions/:id/view`,
 * with the bundle's reach (ADR-054).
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
const url = (drawingId: string, tail = '', project = fx.projectId) =>
  `/projects/${project}/sync/drawings/${drawingId}/background${tail}`;
const viewUrl = (revisionId: string) =>
  `/projects/${fx.projectId}/sync/revisions/${revisionId}/view`;
const get = (token: string, path: string) =>
  http()
    .get(path)
    .set('Authorization', `Bearer ${token}`)
    .buffer(true)
    .parse((response, done) => {
      const chunks: Buffer[] = [];
      response.on('data', (chunk: Buffer) => chunks.push(chunk));
      response.on('end', () => done(null, Buffer.concat(chunks)));
    });
const body = (res: { body: unknown }) =>
  JSON.parse((res.body as Buffer).toString('utf8')) as unknown;

async function cadFileOf(revisionId: string): Promise<string> {
  const { rows } = await ctx.pool.query<{ cad_file_id: string }>(
    'SELECT cad_file_id FROM design_revisions WHERE id = $1',
    [revisionId],
  );
  return rows[0]?.cad_file_id ?? '';
}

describe('GET /projects/:projectId/sync/drawings/:drawingId/background', () => {
  it('describes the drawing of his site, says not ready, then streams the stored view', async () => {
    const before = await get(fx.tokens.supervisorA, url(fx.drawingA));
    expect(before.status, (before.body as Buffer).toString()).toBe(200);
    const meta = SyncDrawingBackgroundSchema.parse(body(before));
    const cadFileId = await cadFileOf(fx.revisionId);
    expect(meta).toMatchObject({
      drawingId: fx.drawingA,
      revisionId: fx.revisionId,
      cadFileId,
      status: 'none',
      sizeBytes: null,
      crsEpsg: 32636,
    });
    await get(fx.tokens.supervisorA, viewUrl(meta.revisionId)).expect(404);

    const view = { version: 1, cadFileId, entities: [] };
    const gz = gzipSync(Buffer.from(JSON.stringify(view)));
    const key = `projects/${fx.projectId}/cad/${cadFileId}/view.json.gz`;
    await mkdir(dirname(join(ctx.storageRoot, key)), { recursive: true });
    await writeFile(join(ctx.storageRoot, key), gz);
    await ctx.pool.query(
      `UPDATE cad_files SET view_status = 'ready', view_storage_key = $2, view_size_bytes = $3,
                            view_rendered_at = now() WHERE id = $1`,
      [cadFileId, key, gz.length],
    );

    const ready = SyncDrawingBackgroundSchema.parse(
      body(await get(fx.tokens.supervisorA, url(fx.drawingA)).expect(200)),
    );
    expect(ready).toMatchObject({ status: 'ready', sizeBytes: gz.length });
    const res = await get(fx.tokens.supervisorA, viewUrl(ready.revisionId)).expect(200);
    expect(res.headers['content-encoding']).toBe('gzip');
    expect(res.headers['cache-control']).toBe('private, no-store');
    expect((res.body as Buffer).equals(gunzipSync(gz))).toBe(true);
  });

  it('answers 404 for another site, as for an unknown drawing; 403 without execution:read', async () => {
    await get(fx.tokens.supervisorA, url(fx.drawingB)).expect(404);
    await get(fx.tokens.supervisorA, url('00000000-0000-4000-8000-000000000999')).expect(404);
    // A project-wide role reaches every drawing.
    await get(fx.tokens.pm, url(fx.drawingB)).expect(200);
    await get(fx.tokens.contractor, url(fx.drawingA)).expect(403);
    await get(fx.tokens.supervisorA, url(fx.drawingA, '', fx.otherProjectId)).expect(403);
    await http().get(url(fx.drawingA)).expect(401);
  });
});
