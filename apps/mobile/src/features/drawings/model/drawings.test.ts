import { ApiError } from '../../auth/api/api-client';
import {
  assignErrorKey,
  drawingStateKey,
  isBusyStatus,
  mayReadDrawings,
  mayWriteDrawings,
  missingKinds,
  sizeText,
  targetKey,
  uploadErrorMsg,
  uploadTargets,
  withdrawErrorKey,
} from './drawings';
import { D1, D2, P1, drawing } from './drawings-fixtures';

const member = (role: 'admin' | 'pm' | 'qc' | 'supervisor') => ({
  isAdmin: false,
  memberships: [{ projectId: P1, role }] as never,
});

describe('drawings model (ADR-074 part 5-A)', () => {
  it('reading for admin, PM and QC; writing for admin and PM', () => {
    expect(mayReadDrawings(member('qc'), P1)).toBe(true);
    expect(mayReadDrawings(member('supervisor'), P1)).toBe(false);
    expect(mayWriteDrawings(member('qc'), P1)).toBe(false);
    expect(mayWriteDrawings(member('pm'), P1)).toBe(true);
    expect(mayWriteDrawings({ isAdmin: true, memberships: [] }, P1)).toBe(true);
    expect(mayReadDrawings(member('pm'), 'other')).toBe(false);
  });

  it('busy statuses and sizes', () => {
    expect(isBusyStatus('queued')).toBe(true);
    expect(isBusyStatus('processed')).toBe(false);
    expect(sizeText(500)).toBe('1 KB');
    expect(sizeText(2.5 * 1024 * 1024)).toBe('2.5 MB');
  });

  it('offers a General only when the site has none, and a version of each drawing', () => {
    expect(uploadTargets([]).map(targetKey)).toEqual(['new-general', 'new-secondary']);
    const general = drawing();
    const secondary = drawing({ id: D2, kind: 'secondary' });
    expect(uploadTargets([general, secondary]).map(targetKey)).toEqual(['new-secondary', D1, D2]);
    expect(missingKinds([general])).toEqual(['secondary']);
    expect(missingKinds([])).toEqual(['general', 'secondary']);
  });

  it('words the drawing state', () => {
    expect(drawingStateKey(drawing()).key).toBe('siteDrawings.state.not_built');
    expect(
      drawingStateKey(
        drawing({ latestPublished: { id: D2, revNo: 3, publishedAt: '2026-12-01T00:00:00.000Z' } }),
      ),
    ).toEqual({ key: 'siteDrawings.state.published', params: { n: 3 } });
    expect(drawingStateKey(drawing({ openRevision: { id: D2, status: 'draft' } })).key).toBe(
      'siteDrawings.state.draft',
    );
  });

  it('maps refused uploads, links and withdrawals', () => {
    const conflict = (details: unknown) => new ApiError('CONFLICT', 409, 'x', details);
    expect(
      uploadErrorMsg(conflict({ reason: 'GENERAL_EXISTS', currentFileName: 'g.dwg' })),
    ).toEqual({ key: 'siteDrawings.upload.refused.GENERAL_EXISTS', params: { file: 'g.dwg' } });
    expect(uploadErrorMsg(conflict({ reason: 'DRAWING_UNASSIGNED' })).key).toBe(
      'siteDrawings.upload.refused.DRAWING_UNASSIGNED',
    );
    expect(uploadErrorMsg(new ApiError('FORBIDDEN', 403)).key).toBe('errors.FORBIDDEN');
    expect(uploadErrorMsg(new Error('x')).key).toBe('errors.INTERNAL');
    expect(assignErrorKey(conflict({ reason: 'ALREADY_ASSIGNED' }))).toBe(
      'siteDrawings.unassigned.refused.ALREADY_ASSIGNED',
    );
    expect(withdrawErrorKey(conflict({ reason: 'DRAWING_PUBLISHED' }))).toBe(
      'siteDrawings.withdraw.refused',
    );
  });
});
