import { notFound } from 'next/navigation';
import { z } from 'zod';
import { ContractorScopePickerPage } from '@/features/contractor-certificates/components/contractor-scope-picker';

export default async function EditContractorCertificatePage({
  params,
}: {
  params: Promise<{
    locale: string;
    projectId: string;
    workOrderId: string;
    certificateId: string;
  }>;
}) {
  const { locale, projectId, workOrderId, certificateId } = await params;
  if (!z.uuid().safeParse(workOrderId).success || !z.uuid().safeParse(certificateId).success) {
    notFound();
  }
  return (
    <ContractorScopePickerPage
      projectId={projectId}
      certificateId={certificateId}
      basePath={`/${locale}/projects/${projectId}/work-orders/${workOrderId}/contractor-certificates`}
    />
  );
}
