import type { CertificateMaterialLine, CertificateScope } from '@ftth/shared';

/** A material taken by a certificate with its works line: the version its quantity comes from. */
export interface TakenMaterial extends CertificateMaterialLine {
  materialId: string;
  versionNo: number;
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
