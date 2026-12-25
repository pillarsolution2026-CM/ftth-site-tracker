import { notFound } from 'next/navigation';
import { z } from 'zod';
import { CrossConnectionSheetPage } from '@/features/cross-connection/components/cross-connection-sheet-page';

/** ADR-089: the values of one cabinet's sheet (`?cabinet=` its key). */
export default async function CrossConnectionSheetRoute({
  params,
  searchParams,
}: {
  params: Promise<{ projectId: string; siteId: string }>;
  searchParams: Promise<{ cabinet?: string | string[] }>;
}) {
  const { projectId, siteId } = await params;
  const { cabinet } = await searchParams;
  if (!z.uuid().safeParse(siteId).success) notFound();
  const cabinetKey = typeof cabinet === 'string' && cabinet.trim() !== '' ? cabinet : null;
  return <CrossConnectionSheetPage projectId={projectId} siteId={siteId} cabinetKey={cabinetKey} />;
}
