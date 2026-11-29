import { notFound } from 'next/navigation';
import { z } from 'zod';
import { CertificatePage } from '@/features/certificates/components/certificate-page';

export default async function WorkOrderCertificatePage({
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
    <CertificatePage
      projectId={projectId}
      workOrderId={workOrderId}
      certificateId={certificateId}
      basePath={`/${locale}/projects/${projectId}/work-orders/${workOrderId}/certificates`}
    />
  );
}
