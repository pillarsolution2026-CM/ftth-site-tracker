import type { CertificateStageReadiness } from '@ftth/shared';
import {
  leftList,
  lockedStages,
  partPickable,
  pickedElementOf,
  staleStages,
  type StageOpen,
} from './readiness';

const F = '55555555-5555-4555-8555-555555555555';
const ready: CertificateStageReadiness = { ready: true, holding: [], holdingCount: 0 };
const holding = (step: string | null, left: string | null) => ({
  featureId: F,
  featureType: 'route',
  featureCode: 'R-7',
  step: step as never,
  left,
});
const notReady: CertificateStageReadiness = {
  ready: false,
  holding: [holding('BUNDLE_DIG', '12.5'), holding('END_CAPS', '2'), holding(null, null)],
  holdingCount: 5,
};

describe('readiness (ADR-097)', () => {
  it('locks a stage with something to invoice that is not finished, and «both» with it', () => {
    const open: StageOpen = {
      civilOpen: true,
      installationOpen: true,
      civil: ready,
      installation: notReady,
    };
    expect(partPickable(open, 'civil')).toBe(true);
    expect(partPickable(open, 'installation')).toBe(false);
    expect(partPickable(open, 'both')).toBe(false);
    expect(lockedStages(open)).toEqual(['installation']);
  });

  it('keeps a stage with no readiness as the old rule: open means pickable', () => {
    const open: StageOpen = { civilOpen: true, installationOpen: false };
    expect(partPickable(open, 'civil')).toBe(true);
    expect(partPickable(open, 'installation')).toBe(false);
    expect(lockedStages(open)).toEqual([]);
  });

  it('says which stages of a stored pick are no longer finished', () => {
    const open: StageOpen = {
      civilOpen: true,
      installationOpen: true,
      civil: ready,
      installation: notReady,
    };
    expect(staleStages(open, 'both')).toEqual(['installation']);
    expect(staleStages(open, 'civil')).toEqual([]);
    expect(staleStages(open, '')).toEqual([]);
  });

  it('lists what is left in the words of the As-Built drawing and counts the rest', () => {
    const list = leftList(notReady);
    expect(list.lines.map((line) => line.stepKey)).toEqual([
      'builtDrawing.check.step.BUNDLE_DIG',
      'builtDrawing.check.step.END_CAPS',
      'certificates.picker.leftWaiting',
    ]);
    expect(list.lines[0]?.left).toEqual({ key: 'builtDrawing.check.leftMetres', value: '12.5' });
    expect(list.lines[1]?.left).toEqual({ key: 'builtDrawing.check.leftCount', value: '2' });
    expect(list.lines[2]?.left).toBeNull();
    expect(list.more).toBe(2);
  });

  it('finds the element a refusal of a General pick names', () => {
    const pick = {
      stage: 'civil' as const,
      siteId: F,
      cabinetName: null,
      featureId: F,
      holding: [holding('LAYING', '3')],
      holdingCount: 1,
    };
    expect(pickedElementOf(pick)).toEqual({ featureType: 'route', featureCode: 'R-7' });
    expect(pickedElementOf({ ...pick, holding: [] })).toBeNull();
  });
});
