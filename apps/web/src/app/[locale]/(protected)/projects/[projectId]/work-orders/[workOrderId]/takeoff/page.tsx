import { notFound } from 'next/navigation';
import { z } from 'zod';
import { TakeoffPage } from '@/features/takeoff/components/takeoff-page';

export default async function WorkOrderTakeoffPage({
  params,
}: {
  params: Promise<{ locale: string; projectId: string; workOrderId: string }>;
}) {
  const { locale, projectId, workOrderId } = await params;
  if (!z.uuid().safeParse(workOrderId).success) notFound();
  return (
    <TakeoffPage
      projectId={projectId}
      workOrderId={workOrderId}
      backPath={`/${locale}/projects/${projectId}/work-orders/${workOrderId}`}
    />
  );
}
