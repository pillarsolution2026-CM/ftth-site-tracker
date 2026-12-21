'use client';

import { useState, type ReactNode } from 'react';
import type { CadFileSummary, SiteDrawingsResponse } from '@ftth/shared';
import { ErrorNotice } from '@/shared/ui/error-notice';
import { Button } from '@/shared/ui/button';
import { PageIntro } from '@/shared/ui/page-intro';
import { useI18n } from '@/shared/i18n/locale-provider';
import { errorCodeOf, type ClientErrorCode } from '@/shared/api/bff-client';
import { useProject } from '@/features/projects/hooks/project-access-context';
import { SitePublishPanel } from '@/features/design-revisions/components/site-publish-panel';
import { useWorkOrders } from '@/features/work-orders/api/queries';
import { useCadFiles, useSiteDrawings } from '../api/queries';
import { useCadUpload } from '../hooks/use-cad-upload';
import { useSiteDrawingActions, type SiteDrawingActions } from '../hooks/use-site-drawing-actions';
import { SiteDrawingsView } from './site-drawings-view';
import { CadUploadView, type CadUploadViewProps } from './upload-view';
import { LoadingState } from '@/shared/ui/list-state';

export { CadUploadView, type CadUploadViewProps };

interface CadFileListViewProps {
  basePath: string;
  revisionsPath: string;
  files: CadFileSummary[] | null;
  data: SiteDrawingsResponse | null;
  errorCode: ClientErrorCode | null;
  /** May upload (cad_files:write). */
  canWrite: boolean;
  /** May link, withdraw and publish (design:write). */
  canManage: boolean;
  upload: CadUploadViewProps;
  actions: SiteDrawingActions;
  renderPublish: (siteId: string) => ReactNode;
}

export function CadFileListView({
  basePath,
  revisionsPath,
  files,
  data,
  errorCode,
  canWrite,
  canManage,
  upload,
  actions,
  renderPublish,
}: CadFileListViewProps) {
  const { t } = useI18n();
  const [openChoice, setOpenChoice] = useState<boolean | null>(null);
  const hasDrawings =
    data !== null &&
    (data.unassigned.length > 0 || data.sites.some((site) => site.drawings.length > 0));
  // Open by itself while there is nothing to look at yet; afterwards the header button decides.
  const uploadOpen = canWrite && (openChoice ?? (data !== null && !hasDrawings));
  const openUpload = (siteId?: string) => {
    setOpenChoice(true);
    if (siteId) upload.onSiteChange(siteId);
    requestAnimationFrame(() => {
      const target = document.getElementById('cad-upload');
      target?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
      document.getElementById('upload-site')?.focus({ preventScroll: true });
    });
  };
  return (
    <div className="flex flex-col gap-5">
      <PageIntro
        icon="📐"
        title={t('cad.listTitle')}
        lead={t('cadPage.lead')}
        action={
          canWrite ? (
            <Button
              aria-expanded={uploadOpen}
              aria-controls="cad-upload"
              variant={uploadOpen ? 'outline' : 'primary'}
              onClick={() => (uploadOpen ? setOpenChoice(false) : openUpload())}
            >
              {uploadOpen ? (
                t('cadPage.hideUpload')
              ) : (
                <>
                  <span aria-hidden="true">＋&nbsp;</span>
                  {t('cadPage.uploadAction')}
                </>
              )}
            </Button>
          ) : null
        }
      />
      {uploadOpen ? <CadUploadView {...upload} /> : null}
      {errorCode ? <ErrorNotice code={errorCode} /> : null}
      {!errorCode && data === null ? <LoadingState /> : null}
      {data ? (
        <SiteDrawingsView
          data={data}
          files={files ?? []}
          cadFilesPath={basePath}
          revisionsPath={revisionsPath}
          canManage={canManage}
          actions={actions}
          renderPublish={renderPublish}
          onUploadFor={canWrite ? openUpload : null}
        />
      ) : null}
    </div>
  );
}

export function CadFileList({ projectId }: { projectId: string }) {
  const { locale } = useI18n();
  const { can } = useProject();
  const canRead = can('cad_files:read');
  const files = useCadFiles(projectId, canRead);
  const drawings = useSiteDrawings(projectId, canRead);
  const workOrders = useWorkOrders(projectId, can('work_orders:read'));
  const upload = useCadUpload(projectId, drawings.data);
  const actions = useSiteDrawingActions(projectId);
  const projectPath = `/${locale}/projects/${projectId}`;
  const orders = workOrders.data?.items ?? [];
  // One work order: link straight to its «المواقع» section; otherwise to the list.
  const workOrderHref =
    orders.length === 1 && orders[0]
      ? `${projectPath}/work-orders/${orders[0].id}#sites-title`
      : `${projectPath}/work-orders`;
  const error = !canRead ? 'FORBIDDEN' : drawings.error ? errorCodeOf(drawings.error) : null;
  return (
    <CadFileListView
      basePath={`${projectPath}/cad-files`}
      revisionsPath={`${projectPath}/design-revisions`}
      files={canRead ? (files.data?.items ?? null) : []}
      data={canRead ? (drawings.data ?? null) : { sites: [], unassigned: [] }}
      errorCode={error}
      canWrite={can('cad_files:write')}
      canManage={can('design:write')}
      upload={{ ...upload, workOrderHref }}
      actions={actions}
      renderPublish={(siteId) => (
        <SitePublishPanel
          projectId={projectId}
          siteId={siteId}
          revisionsPath={`${projectPath}/design-revisions`}
        />
      )}
    />
  );
}
