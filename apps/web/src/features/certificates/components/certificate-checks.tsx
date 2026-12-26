'use client';

import type { Certificate } from '@ftth/shared';
import { Ltr } from '@/shared/ui/ltr';
import { Notice } from '@/shared/ui/notice';
import { useI18n } from '@/shared/i18n/locale-provider';
import { totalMoneyText } from '../model/certificate-model';
import { elementName } from '@ftth/i18n';
import { PROBLEM_MESSAGES } from '../model/numbers-model';
import { STAGE_LABEL } from '../model/readiness-model';
import { LeftList } from './left-list';

/** What the issue would hit: outside-zone work is an error, a missing planning is a warning. */
export function CertificateChecks({
  checks,
  siteName,
}: {
  checks: Certificate['checks'];
  siteName: (siteId: string) => string;
}) {
  const { t, locale } = useI18n();
  const pickedName = (pick: Certificate['checks']['unfinished'][number]): string => {
    const held = pick.holding.find((h) => h.featureId === pick.featureId);
    return held
      ? elementName(locale, { type: held.featureType, code: held.featureCode })
      : t('certificates.checks.unfinishedGeneral');
  };
  return (
    <>
      {checks.unfinished.length > 0 ? (
        <Notice kind="error">
          <p className="m-0 font-semibold">{t('certificates.checks.unfinished')}</p>
          <ul className="m-0 ps-5" aria-label={t('certificates.checks.unfinishedList')}>
            {checks.unfinished.map((pick) => (
              <li key={`${pick.stage}:${pick.siteId}:${pick.cabinetName ?? pick.featureId ?? ''}`}>
                {siteName(pick.siteId)} ·{' '}
                {pick.cabinetName === null
                  ? t('certificates.checks.unfinishedElement', {
                      name: pickedName(pick),
                      stage: t(STAGE_LABEL[pick.stage]),
                    })
                  : t('certificates.checks.unfinishedCabinet', {
                      name: pick.cabinetName,
                      stage: t(STAGE_LABEL[pick.stage]),
                    })}
                <LeftList readiness={pick} />
              </li>
            ))}
          </ul>
        </Notice>
      ) : null}
      {checks.numbers.length > 0 ? (
        <Notice kind="error">
          <p className="m-0 font-semibold">{t('certificates.checks.numbers')}</p>
          <ul className="m-0 ps-5" aria-label={t('certificates.checks.numbersList')}>
            {checks.numbers.map((item) => (
              <li key={item.featureId}>{t(PROBLEM_MESSAGES[item.problem])}</li>
            ))}
          </ul>
        </Notice>
      ) : null}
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
