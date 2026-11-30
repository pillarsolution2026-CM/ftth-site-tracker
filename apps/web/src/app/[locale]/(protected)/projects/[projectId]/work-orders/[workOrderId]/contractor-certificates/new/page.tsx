import { notFound } from 'next/navigation';
import { z } from 'zod';
import { ContractorScopePickerPage } from '@/features/contractor-certificates/components/contractor-scope-picker';

export default async function NewContractorCertificatePage({
  params,
}: {
  params: Promise<{ locale: string; projectId: string; workOrderId: string }>;
}) {
  const { locale, projectId, workOrderId } = await params;
  if (!z.uuid().safeParse(workOrderId).success) notFound();
  return (
    <ContractorScopePickerPage
      projectId={projectId}
      certificateId={null}
      basePath={`/${locale}/projects/${projectId}/work-orders/${workOrderId}/contractor-certificates`}
    />
  );
}
