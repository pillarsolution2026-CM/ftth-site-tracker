'use client';

import type { CabinetMaterialWarningsResponse } from '@ftth/shared';
import { ErrorNotice } from '@/shared/ui/error-notice';
import { Notice } from '@/shared/ui/notice';
import { useI18n } from '@/shared/i18n/locale-provider';
import type { ClientErrorCode } from '@/shared/api/bff-client';
import { useCabinetWarningList } from '../hooks/use-cabinet-warnings';

type Cabinet = CabinetMaterialWarningsResponse['cabinets'][number];

/** «كابينة X (الموقع): ناقص N باتش كورد»; nothing when no cabinet is short. */
export function CabinetWarningsView({
  cabinets,
  errorCode,
}: {
  cabinets: readonly Cabinet[];
  errorCode: ClientErrorCode | null;
}) {
  const { t } = useI18n();
  if (errorCode) return <ErrorNotice code={errorCode} />;
  if (cabinets.length === 0) return null;
  return (
    <Notice kind="warning" live={false}>
      <div className="flex flex-col gap-1" data-cabinet-warnings>
        <p className="m-0 font-semibold">{t('installedMaterials.cabinets.title')}</p>
        <ul className="m-0 list-none p-0">
          {cabinets.map((cabinet) => (
            <li key={`${cabinet.siteId}:${cabinet.cabinetName}`}>
              {t('installedMaterials.cabinets.item', {
                cabinet: cabinet.cabinetName,
                site: cabinet.siteName,
                missing: cabinet.missing,
              })}
            </li>
          ))}
        </ul>
      </div>
    </Notice>
  );
}

export function CabinetWarnings({ projectId, enabled }: { projectId: string; enabled: boolean }) {
  const { cabinets, errorCode } = useCabinetWarningList(projectId, enabled);
  return <CabinetWarningsView cabinets={cabinets} errorCode={errorCode} />;
}
