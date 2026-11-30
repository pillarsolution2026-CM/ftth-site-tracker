import type { CertificateMaterialLine, CertificateScope } from '@ftth/shared';
import { pickedWork, type PickedElement } from './certificate.js';

/**
 * The materials of a client certificate (ADR-065 part 7-C). Pure. The picks mean what they mean on
 * the works; whole lines: no work-order cap and no price.
 */

/** A material line taken by a certificate: the approved version its quantity comes from. */
export interface TakenMaterial extends CertificateMaterialLine {
  materialId: string;
  versionNo: number;
}

/**
 * A material line of the sites: approved and in no other certificate in force, or pending /
 * returned. Lines come in the stable order (work date, received at, update id, seq).
 */
export interface CandidateMaterial extends PickedElement, TakenMaterial {
  status: 'approved' | 'pending' | 'returned';
}

/** What the scope takes (approved) and how many lines of it are not accepted yet (a warning). */
export function pickMaterials(
  scope: CertificateScope,
  candidates: readonly CandidateMaterial[],
): { taken: TakenMaterial[]; notAccepted: number } {
  const picked = candidates.filter((line) => pickedWork(scope, line));
  const taken = picked
    .filter((line) => line.status === 'approved')
    .map(({ materialId, versionNo, nameKey, name, unit, kind, quantity }) => ({
      materialId,
      versionNo,
      nameKey,
      name,
      unit,
      kind,
      quantity,
    }));
  return { taken, notAccepted: picked.length - taken.length };
}

/** «الكابينة» of the sheet's header: what the scope bills, then its cabinets. */
export function scopeText(scope: CertificateScope): string {
  const secondary = scope.cabinets.length > 0;
  const main = scope.mainElements.length > 0;
  if (!secondary) return main ? 'أعمال رئيسي' : '—';
  const names = scope.cabinets.map((cabinet) => cabinet.cabinetName.trim());
  const work = main ? 'أعمال ثانوي ورئيسي' : 'أعمال ثانوي';
  return `${work} : ${names.join('، ')}`;
}
