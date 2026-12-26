import { AsBuiltScreen } from '@/features/built-drawing/components/asbuilt-screen';
import { parseDrawingParam, parseTab } from '@/features/built-drawing/model/url-state';

/** ADR-097: `?tab=edits` the review list; `?drawing=` the drawing shown on the first tab. */
export default async function AsBuiltPage({
  params,
  searchParams,
}: {
  params: Promise<{ projectId: string }>;
  searchParams: Promise<{ tab?: string | string[]; drawing?: string | string[] }>;
}) {
  const { projectId } = await params;
  const { tab, drawing } = await searchParams;
  const one = (value: string | string[] | undefined) =>
    typeof value === 'string' ? value : undefined;
  return (
    <AsBuiltScreen
      projectId={projectId}
      initialTab={parseTab(one(tab))}
      initialDrawingId={parseDrawingParam(one(drawing))}
    />
  );
}
