import { RecordingPage } from '@/features/recording/components/recording-screen';

export default async function RecordPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  return <RecordingPage projectId={projectId} />;
}
