'use client';

import { ErrorNotice } from '@/shared/ui/error-notice';
import { Ltr } from '@/shared/ui/ltr';
import { Notice } from '@/shared/ui/notice';
import { Table, Td, Th } from '@/shared/ui/table';
import { useI18n } from '@/shared/i18n/locale-provider';
import { useCertificateMaterials } from '../hooks/use-certificate-materials';

/** ADR-065 part 7-C: «المهمات المستخدمة» of the certificate (live for a draft, frozen once issued). */
export function CertificateMaterials({
  projectId,
  certificateId,
  version,
  draft,
}: {
  projectId: string;
  certificateId: string;
  version: number;
  draft: boolean;
}) {
  const { t } = useI18n();
  const { loading, data, loadErrorCode } = useCertificateMaterials(
    projectId,
    certificateId,
    version,
    draft,
    true,
  );
  const title = t('certificates.materials.title');
  return (
    <section aria-label={title} className="flex flex-col gap-2" data-certificate-materials>
      <h2 className="text-lg font-semibold">{title}</h2>
      <p className="m-0 text-sm">
        {draft ? t('certificates.materials.live') : t('certificates.materials.frozen', { version })}
      </p>
      {loading ? <p role="status">{t('certificates.materials.loading')}</p> : null}
      {loadErrorCode ? <ErrorNotice code={loadErrorCode} /> : null}
      {data && data.notAccepted > 0 ? (
        <Notice kind="warning">
          <p className="m-0">
            {t('certificates.materials.notAccepted', { count: data.notAccepted })}
          </p>
        </Notice>
      ) : null}
      {data && data.rows.length === 0 ? (
        <p className="m-0">{t('certificates.materials.empty')}</p>
      ) : null}
      {data && data.rows.length > 0 ? (
        <Table aria-label={title}>
          <thead>
            <tr>
              <Th>{t('certificates.materials.name')}</Th>
              <Th>{t('certificates.materials.unit')}</Th>
              <Th>{t('certificates.materials.quantity')}</Th>
            </tr>
          </thead>
          <tbody>
            {data.rows.map((row) => (
              <tr key={`${row.name}|${row.unit}`}>
                <Td>{row.name}</Td>
                <Td>{row.unit}</Td>
                <Td>
                  <Ltr>{row.quantity}</Ltr>
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      ) : null}
    </section>
  );
}
