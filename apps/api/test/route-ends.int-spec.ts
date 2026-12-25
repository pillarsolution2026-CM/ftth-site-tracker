import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { nearestEndElement, ROUTE_FROM_CODE, ROUTE_TO_CODE } from '../src/db/route-ends.js';
import { schema } from '../src/db/schema.js';
import { seed } from '../src/db/seed.js';
import { rowsOf } from '../src/db/sql.js';
import { createProjectIn } from './support/contract-fixtures.js';
import { E0, N0, publishRevision } from './support/execution-fixtures.js';

/**
 * ADR-082: a route end counts at a symbol within 1 m of what the symbol draws. Real PostGIS.
 *
 * The trial General «أ-1 رئيسي» (user test 2026-12-23) draws its cabinets about 17 × 22 m; each
 * feeder stops on the outline, 9–11 m from the cabinet's point. Here: cabinet «A» with its drawn
 * rectangle, cabinet «B» the same size without one (a file read before migration 0044), and a
 * small box drawn inside A's rectangle.
 */
let pool: pg.Pool;
let revisionId: string;
const ids = {
  cabA: randomUUID(),
  cabB: randomUUID(),
  box: randomUUID(),
  onOutline: randomUUID(),
  tooFar: randomUUID(),
  noArea: randomUUID(),
  inBoth: randomUUID(),
  joint: randomUUID(),
  fromJoint: randomUUID(),
  intoB: randomUUID(),
};

const rect = (x: number, y: number, halfW: number, halfH: number) =>
  `POLYGON((${String(x - halfW)} ${String(y - halfH)}, ${String(x + halfW)} ${String(y - halfH)}, ` +
  `${String(x + halfW)} ${String(y + halfH)}, ${String(x - halfW)} ${String(y + halfH)}, ` +
  `${String(x - halfW)} ${String(y - halfH)}))`;
const pt = (x: number, y: number) => `POINT(${String(x)} ${String(y)})`;
/** A route starting at (x, y) and leaving away from the symbols. */
const from = (x: number, y: number) =>
  `LINESTRING(${String(x)} ${String(y)}, ${String(x)} ${String(y + 300)})`;

beforeAll(async () => {
  pool = new pg.Pool({ connectionString: inject('databaseUrl') });
  await seed(drizzle(pool, { schema }));
  const projectId = await createProjectIn(pool, null);
  const [ax, ay] = [E0 + 1000, N0 + 1000];
  const [bx, by] = [E0 + 2000, N0 + 1000];
  revisionId = await publishRevision(
    pool,
    projectId,
    [
      {
        id: ids.cabA,
        type: 'cabinet',
        wkt: pt(ax, ay),
        code: 'A',
        isNew: true,
        areaWkt: rect(ax, ay, 8.5, 11),
      },
      { id: ids.cabB, type: 'cabinet', wkt: pt(bx, by), code: 'B', isNew: true },
      {
        id: ids.box,
        type: 'box',
        wkt: pt(ax + 2, ay + 10),
        code: 'A/1',
        isNew: true,
        areaWkt: rect(ax + 2, ay + 10, 0.5, 0.5),
      },
      // 0.4 m above A's outline, 11.4 m from its point.
      { id: ids.onOutline, type: 'route', wkt: from(ax - 4, ay + 11.4), isNew: true },
      // 1.5 m above A's outline.
      { id: ids.tooFar, type: 'route', wkt: from(ax - 4, ay + 12.5), isNew: true },
      // B without a drawn area: 11.4 m from its point.
      { id: ids.noArea, type: 'route', wkt: from(bx - 4, by + 11.4), isNew: true },
      // Inside A's rectangle and the box's: the nearer point (the box) wins.
      { id: ids.inBoth, type: 'route', wkt: from(ax + 2, ay + 10.2), isNew: true },
      // ADR-091: a joint without a code, a route leaving it, and one ending on B's point.
      { id: ids.joint, type: 'joint', wkt: pt(ax + 500, ay), isNew: true },
      { id: ids.fromJoint, type: 'route', wkt: from(ax + 500, ay), isNew: true },
      {
        id: ids.intoB,
        type: 'route',
        wkt: `LINESTRING(${String(bx)} ${String(by - 300)}, ${String(bx)} ${String(by)})`,
        isNew: true,
      },
    ],
    1,
  );
});
afterAll(async () => {
  await pool.end();
});

async function startElement(routeId: string): Promise<string | null> {
  const db = drizzle(pool, { schema });
  const [row] = await rowsOf<{ id: string | null }>(
    db,
    sql`SELECT ${nearestEndElement(sql`ST_StartPoint(rt.geom)`)} AS id
        FROM design_features rt
        WHERE rt.revision_id = ${revisionId} AND rt.feature_id = ${routeId}`,
  );
  return row?.id ?? null;
}

describe('route ends and a symbol’s drawn area (ADR-082)', () => {
  it('an end within 1 m of the drawn outline ends at the symbol, far from its point', async () => {
    expect(await startElement(ids.onOutline)).toBe(ids.cabA);
  });

  it('an end more than 1 m off the outline ends at nothing', async () => {
    expect(await startElement(ids.tooFar)).toBeNull();
  });

  it('a symbol without a drawn area keeps the 1 m from its point', async () => {
    expect(await startElement(ids.noArea)).toBeNull();
  });

  it('inside two drawn areas the nearer point wins', async () => {
    expect(await startElement(ids.inBoth)).toBe(ids.box);
  });

  it('only point items of the project CRS keep a drawn polygon', async () => {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SET LOCAL session_replication_role = replica'); // past the publish guard
      await expect(
        client.query(
          `UPDATE design_features SET drawn_area = ST_GeomFromText($3, 32636)
           WHERE revision_id = $1 AND feature_id = $2`,
          [revisionId, ids.onOutline, rect(E0, N0, 1, 1)],
        ),
      ).rejects.toThrow(/design_features_drawn_area_check/);
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }
    const other = await pool.connect();
    try {
      await other.query('BEGIN');
      await other.query('SET LOCAL session_replication_role = replica');
      await expect(
        other.query(
          `UPDATE design_features SET drawn_area = ST_GeomFromText($3, 4326)
           WHERE revision_id = $1 AND feature_id = $2`,
          [revisionId, ids.cabB, rect(31, 30, 0.001, 0.001)],
        ),
      ).rejects.toThrow(/design_features_drawn_area_check/);
    } finally {
      await other.query('ROLLBACK');
      other.release();
    }
  });
});

async function endCodes(featureId: string): Promise<{ from: string | null; to: string | null }> {
  const db = drizzle(pool, { schema });
  const [row] = await rowsOf<{ route_from: string | null; route_to: string | null }>(
    db,
    sql`SELECT ${ROUTE_FROM_CODE} AS route_from, ${ROUTE_TO_CODE} AS route_to
        FROM design_features df
        WHERE df.revision_id = ${revisionId} AND df.feature_id = ${featureId}`,
  );
  return { from: row?.route_from ?? null, to: row?.route_to ?? null };
}

describe('a route named by the codes at its ends (ADR-091)', () => {
  it('reads the code of the same end element as the takeoff', async () => {
    expect(await endCodes(ids.onOutline)).toEqual({ from: 'A', to: null });
    expect(await endCodes(ids.inBoth)).toEqual({ from: 'A/1', to: null });
  });

  it('reads the last point too', async () => {
    expect(await endCodes(ids.intoB)).toEqual({ from: null, to: 'B' });
  });

  it('has no code at an end with no element, or with an element without a code', async () => {
    expect(await endCodes(ids.tooFar)).toEqual({ from: null, to: null });
    expect(await endCodes(ids.fromJoint)).toEqual({ from: null, to: null });
  });

  it('names only routes', async () => {
    expect(await endCodes(ids.box)).toEqual({ from: null, to: null });
  });
});
