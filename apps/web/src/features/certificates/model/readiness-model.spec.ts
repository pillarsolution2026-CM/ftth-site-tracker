import { describe, expect, it } from 'vitest';
import type { CertificateStageReadiness } from '@ftth/shared';
import { CERT_FEATURE } from '@/test-utils/certificates';
import {
  leftList,
  lockedStages,
  partPickable,
  staleStages,
  type StageOpen,
} from './readiness-model';

const holding = (
  step: CertificateStageReadiness['holding'][number]['step'],
  left: string | null = null,
) => ({
  featureId: CERT_FEATURE,
  featureType: 'route',
  featureCode: null,
  step,
  left,
});
const notReady: CertificateStageReadiness = {
  ready: false,
  holding: [holding('LAYING', '12.5')],
  holdingCount: 1,
};
const ready: CertificateStageReadiness = { ready: true, holding: [], holdingCount: 0 };
const open = (over: Partial<StageOpen> = {}): StageOpen => ({
  civilOpen: true,
  installationOpen: true,
  ...over,
});

describe('readiness model', () => {
  it('leaves a stage without readiness as it was (nothing to invoice there)', () => {
    expect(partPickable(open(), 'both')).toBe(true);
    expect(lockedStages(open())).toEqual([]);
  });

  it('locks a stage that is open but not finished, and « both » with it', () => {
    const o = open({ civil: ready, installation: notReady });
    expect(partPickable(o, 'civil')).toBe(true);
    expect(partPickable(o, 'installation')).toBe(false);
    expect(partPickable(o, 'both')).toBe(false);
    expect(lockedStages(o)).toEqual(['installation']);
  });

  it('keeps a stage closed when nothing of it is open', () => {
    expect(partPickable(open({ civilOpen: false }), 'civil')).toBe(false);
  });

  it('finds the stages of a stored pick that are no longer finished', () => {
    const o = open({ civil: notReady, installation: ready });
    expect(staleStages(o, 'both')).toEqual(['civil']);
    expect(staleStages(o, 'installation')).toEqual([]);
    expect(staleStages(o, '')).toEqual([]);
  });

  it('lists what is left in words, metres where they count, and the rest as a count', () => {
    const list = leftList({
      holding: [
        holding('LAYING', '12.5'),
        holding(null),
        holding('CONNECTOR', '3'),
        holding('BOX'),
      ],
      holdingCount: 9,
    });
    expect(list.more).toBe(5);
    expect(list.lines.map((l) => l.stepKey)).toEqual([
      'builtDrawing.check.step.LAYING',
      'certificates.picker.leftWaiting',
      'builtDrawing.check.step.CONNECTOR',
      'builtDrawing.check.step.BOX',
    ]);
    expect(list.lines[0]?.left).toEqual({ key: 'builtDrawing.check.leftMetres', value: '12.5' });
    expect(list.lines[2]?.left).toEqual({ key: 'builtDrawing.check.leftCount', value: '3' });
    expect(list.lines[1]?.left).toBeNull();
  });
});
