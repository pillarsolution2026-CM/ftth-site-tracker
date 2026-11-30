import { notFound } from 'next/navigation';
import { z } from 'zod';
import { ContractorCertificatePage } from '@/features/contractor-certificates/components/contractor-certificate-page';

export default async function WorkOrderContractorCertificatePage({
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
    <ContractorCertificatePage
      projectId={projectId}
      workOrderId={workOrderId}
      certificateId={certificateId}
      basePath={`/${locale}/projects/${projectId}/work-orders/${workOrderId}/contractor-certificates`}
    />
  );
}
