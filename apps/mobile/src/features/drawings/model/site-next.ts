import type { MessageKey } from '@ftth/i18n';
import { drawingLabel, missingKinds } from './drawings';
import type { SiteProgress } from './site-steps';
import type { SiteDrawing } from '@ftth/shared';

type Translate = (key: MessageKey, params?: Record<string, string | number>) => string;

/** The one sentence that says what to do next on a site («اربط طبقات «ثانوي ١»»). */
export function nextLine(
  progress: SiteProgress,
  drawings: readonly SiteDrawing[],
  t: Translate,
): string {
  const name = progress.drawing ? drawingLabel(progress.drawing, t) : '';
  switch (progress.step) {
    case 'upload': {
      if (progress.failed) return t('mobileUx.next.uploadAgain', { drawing: name });
      if (progress.waiting) return t('mobileUx.next.reading', { drawing: name });
      const missing = missingKinds(drawings);
      if (drawings.length === 0 || missing.length === 2) return t('mobileUx.next.uploadFirst');
      return t('mobileUx.next.uploadMissing', {
        kinds: missing.map((kind) => t(`drawingKind.${kind}`)).join('، '),
      });
    }
    case 'map':
      return t('mobileUx.next.map', { drawing: name });
    case 'build':
      return t('mobileUx.next.building', { drawing: name });
    case 'review':
      return t('mobileUx.next.review', { drawing: name });
    case 'publish':
      return t('mobileUx.next.publish');
    case 'done':
      return t('mobileUx.next.done');
  }
}
