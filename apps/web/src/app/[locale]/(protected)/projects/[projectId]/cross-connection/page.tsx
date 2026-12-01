import { CrossConnectionPage } from '@/features/cross-connection/components/cross-connection-page';

export default async function CrossConnectionRoute({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  const { projectId } = await params;
  return <CrossConnectionPage projectId={projectId} />;
}
