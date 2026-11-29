import { notFound } from 'next/navigation';
import { z } from 'zod';
import { CertificateListPage } from '@/features/certificates/components/certificate-list';

export default async function WorkOrderCertificatesPage({
  params,
}: {
  params: Promise<{ locale: string; projectId: string; workOrderId: string }>;
}) {
  const { locale, projectId, workOrderId } = await params;
  if (!z.uuid().safeParse(workOrderId).success) notFound();
  const workOrderPath = `/${locale}/projects/${projectId}/work-orders/${workOrderId}`;
  return (
    <CertificateListPage
      projectId={projectId}
      basePath={`${workOrderPath}/certificates`}
      backPath={workOrderPath}
    />
  );
}
