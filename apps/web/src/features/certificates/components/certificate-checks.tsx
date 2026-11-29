'use client';

import type { Certificate } from '@ftth/shared';
import { Ltr } from '@/shared/ui/ltr';
import { Notice } from '@/shared/ui/notice';
import { useI18n } from '@/shared/i18n/locale-provider';
import { totalMoneyText } from '../model/certificate-model';

/** What the issue would hit: outside-zone work is an error, a missing planning is a warning. */
export function CertificateChecks({
  checks,
  siteName,
}: {
  checks: Certificate['checks'];
  siteName: (siteId: string) => string;
}) {
  const { t } = useI18n();
  return (
    <>
      {checks.outsideZone.length > 0 ? (
        <Notice kind="error">
          <p className="m-0 font-semibold">{t('certificates.checks.outsideZone')}</p>
          <ul className="m-0 ps-5" aria-label={t('certificates.checks.outsideZoneList')}>
            {checks.outsideZone.map((item) => (
              <li key={item.featureId}>
                {item.featureType} <Ltr>{item.featureCode ?? '—'}</Ltr> · {siteName(item.siteId)} ·{' '}
                {t('certificates.checks.accepted')}: <Ltr>{totalMoneyText(item.accepted)}</Ltr>
              </li>
            ))}
          </ul>
        </Notice>
      ) : null}
      {checks.planningMissing.length > 0 ? (
        <Notice kind="warning">
          <p className="m-0">{t('certificates.checks.planningMissing')}</p>
          <ul className="m-0 ps-5">
            {checks.planningMissing.map((item) => (
              <li key={item.drawingId}>
                {siteName(item.siteId)} · {t(`certificates.checks.drawingKinds.${item.kind}`)}
              </li>
            ))}
          </ul>
        </Notice>
      ) : null}
    </>
  );
}
