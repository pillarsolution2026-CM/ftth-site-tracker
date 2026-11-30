'use client';

import type { ContractorCertificateFileFormat } from '@ftth/shared';
import { Button } from '@/shared/ui/button';
import { useI18n } from '@/shared/i18n/locale-provider';

/** Excel and PDF buttons of one issued version; `busy` disables them while one downloads. */
export function ContractorCertificateFileButtons({
  version,
  showVersion,
  busy,
  onDownload,
}: {
  version: number;
  /** Labels name the version (history rows) instead of the generic text. */
  showVersion: boolean;
  busy: { version: number; format: ContractorCertificateFileFormat } | null;
  onDownload: (format: ContractorCertificateFileFormat, version: number) => void;
}) {
  const { t } = useI18n();
  const label = (format: ContractorCertificateFileFormat) => {
    if (busy?.version === version && busy.format === format) {
      return t('contractorCertificates.files.downloading');
    }
    if (format === 'xlsx') {
      return showVersion
        ? t('contractorCertificates.files.excelVersion', { version })
        : t('contractorCertificates.files.excel');
    }
    return showVersion
      ? t('contractorCertificates.files.pdfVersion', { version })
      : t('contractorCertificates.files.pdf');
  };
  return (
    <div className="flex flex-wrap gap-2">
      {(['xlsx', 'pdf'] as const).map((format) => (
        <Button
          key={format}
          variant="outline"
          disabled={busy !== null}
          onClick={() => onDownload(format, version)}
        >
          {label(format)}
        </Button>
      ))}
    </div>
  );
}
