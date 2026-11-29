import { notFound } from 'next/navigation';
import { z } from 'zod';
import { ScopePickerPage } from '@/features/certificates/components/scope-picker';

export default async function NewCertificatePage({
  params,
}: {
  params: Promise<{ locale: string; projectId: string; workOrderId: string }>;
}) {
  const { locale, projectId, workOrderId } = await params;
  if (!z.uuid().safeParse(workOrderId).success) notFound();
  return (
    <ScopePickerPage
      projectId={projectId}
      certificateId={null}
      basePath={`/${locale}/projects/${projectId}/work-orders/${workOrderId}/certificates`}
    />
  );
}
