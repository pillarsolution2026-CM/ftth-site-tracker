import { notFound } from 'next/navigation';
import { z } from 'zod';
import { ScopePickerPage } from '@/features/certificates/components/scope-picker';

export default async function EditCertificatePage({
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
    <ScopePickerPage
      projectId={projectId}
      certificateId={certificateId}
      basePath={`/${locale}/projects/${projectId}/work-orders/${workOrderId}/certificates`}
    />
  );
}
