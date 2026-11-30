import { notFound } from 'next/navigation';
import { z } from 'zod';
import { ContractorCertificateListPage } from '@/features/contractor-certificates/components/contractor-certificate-list';

export default async function WorkOrderContractorCertificatesPage({
  params,
}: {
  params: Promise<{ locale: string; projectId: string; workOrderId: string }>;
}) {
  const { locale, projectId, workOrderId } = await params;
  if (!z.uuid().safeParse(workOrderId).success) notFound();
  const workOrderPath = `/${locale}/projects/${projectId}/work-orders/${workOrderId}`;
  return (
    <ContractorCertificateListPage
      projectId={projectId}
      basePath={`${workOrderPath}/contractor-certificates`}
      backPath={workOrderPath}
    />
  );
}
