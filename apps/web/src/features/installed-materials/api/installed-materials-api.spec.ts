import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiClientError } from '@/shared/api/bff-client';
import {
  getCabinetWarnings,
  getUpdateMaterials,
  reviewUpdateMaterials,
  saveUpdateMaterials,
} from './installed-materials-api';
import { LINE_A, materialLine, materialsResponse, PROJECT, UPDATE } from '../testing/fixtures';

const fetchMock = vi.fn<(path: string, init?: RequestInit) => Promise<Response>>();

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('installed materials API', () => {
  it('reads the materials of an update and parses them with the shared schema', async () => {
    fetchMock.mockResolvedValue(
      Response.json(materialsResponse({ lines: [materialLine()], canEdit: true })),
    );
    const data = await getUpdateMaterials(PROJECT, UPDATE);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      `/api/projects/${PROJECT}/execution-updates/${UPDATE}/materials`,
    );
    expect(data.lines[0]?.name).toBe('Blown cable 48');
    expect(data.canEdit).toBe(true);
  });

  it('refuses a response that does not match the contract', async () => {
    fetchMock.mockResolvedValue(Response.json({ lines: 'x' }));
    await expect(getUpdateMaterials(PROJECT, UPDATE)).rejects.toMatchObject({ code: 'INTERNAL' });
  });

  it('saves with PUT on the update path', async () => {
    fetchMock.mockResolvedValue(Response.json(materialsResponse()));
    const body = { expectedVersion: 3, lines: [] };
    await saveUpdateMaterials(PROJECT, UPDATE, body);
    const [path, init] = fetchMock.mock.calls[0] ?? [];
    expect(path).toBe(`/api/projects/${PROJECT}/execution-updates/${UPDATE}/materials`);
    expect(init?.method).toBe('PUT');
    expect(JSON.parse(String(init?.body))).toEqual(body);
  });

  it('decides with POST on the review path', async () => {
    fetchMock.mockResolvedValue(Response.json(materialsResponse()));
    const body = {
      expectedVersion: 3,
      decisions: [{ id: LINE_A, decision: 'approve' as const, reason: null }],
    };
    await reviewUpdateMaterials(PROJECT, UPDATE, body);
    const [path, init] = fetchMock.mock.calls[0] ?? [];
    expect(path).toBe(`/api/projects/${PROJECT}/execution-review/updates/${UPDATE}/materials`);
    expect(init?.method).toBe('POST');
    expect(JSON.parse(String(init?.body))).toEqual(body);
  });

  it('keeps the conflict reason and details of a refused save', async () => {
    fetchMock.mockResolvedValue(
      Response.json(
        { code: 'CONFLICT', message: 'x', details: { reason: 'DRUM_MISMATCH', index: 1 } },
        { status: 409 },
      ),
    );
    const error = await saveUpdateMaterials(PROJECT, UPDATE, {
      expectedVersion: 1,
      lines: [],
    }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ApiClientError);
    expect((error as ApiClientError).details).toEqual({ reason: 'DRUM_MISMATCH', index: 1 });
  });

  it('reads the cabinets short of patch cords', async () => {
    const cabinets = [
      {
        siteId: '0f8fad5b-d9cb-469f-a165-70867728950b',
        siteName: 'Site one',
        cabinetName: 'Cabinet 1',
        minimum: '10',
        recorded: '7',
        missing: '3',
      },
    ];
    fetchMock.mockResolvedValue(Response.json({ cabinets }));
    expect((await getCabinetWarnings(PROJECT)).cabinets).toEqual(cabinets);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(`/api/projects/${PROJECT}/cabinet-materials`);
  });
});
