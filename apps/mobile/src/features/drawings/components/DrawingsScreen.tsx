import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { minTouchTarget, spacing, typography } from '@ftth/ui-tokens';
import type { CadFileSummary, DrawingKind, SiteDrawing, SiteDrawingsResponse } from '@ftth/shared';
import type { MessageKey } from '@ftth/i18n';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { Button } from '../../../shared/ui/Button';
import { Card, Pill } from '../../../shared/ui/Card';
import { Icon } from '../../../shared/ui/Icon';
import { Notice, ScreenHeader, StepTracker } from '../../../shared/ui/ScreenHeader';
import { SelectField } from '../../../shared/ui/SelectField';
import { useTheme } from '../../../shared/ui/theme';
import type { pickFile } from '../../../shared/device/pick-file';
import { MessageCard } from '../../finance/components/ProblemCard';
import type { DrawingsApi } from '../api/drawings-api';
import type { MappingApi } from '../api/mapping-api';
import type { PublishApi } from '../api/publish-api';
import { isBuilding } from '../model/publish';
import {
  assignErrorKey,
  drawingLabel,
  drawingStateKey,
  filesById,
  isBusyStatus,
  statusTone,
  withdrawErrorKey,
} from '../model/drawings';
import { nextLine } from '../model/site-next';
import { SITE_STEPS, siteProgress } from '../model/site-steps';
import { CadFilePanel } from './CadFilePanel';
import { DrawingViewerScreen } from './DrawingViewerScreen';
import { MappingScreen } from './MappingScreen';
import { RevisionPanel } from './RevisionPanel';
import { SitePublishPanel } from './SitePublishPanel';
import { UploadPanel } from './UploadPanel';
import { ltrText } from '../../../shared/ui/ltr-text';

/**
 * «الرسومات» on the phone (ADR-074 part 5-A): each site of the work order with its drawings and
 * how far the server got reading each current file; upload a .dwg / .dxf from the phone; link the
 * drawings from before sites; withdraw an unpublished one (5-A). Each drawing's revision (state,
 * counts, errors, discard) and each site's checklist and «نشر الموقع» (5-B). A processed file
 * opens its layer mapping, then builds or rebuilds a revision (5-C1). «افتح الرسمة» shows a processed
 * file as drawn, with the draft's errors ringed (ADR-077). Reading only for QC.
 * Online only.
 */
export function DrawingsScreen({
  projectId,
  canWrite,
  api,
  publishApi,
  mappingApi,
  onBack,
  projectName = '',
  pick,
}: {
  projectId: string;
  canWrite: boolean;
  api: DrawingsApi;
  publishApi: PublishApi;
  mappingApi: MappingApi;
  onBack: () => void;
  /** For the path «المشروع ‹ الرسومات ‹ …» at the top. */
  projectName?: string;
  /** technical: replaced in tests. */
  pick?: typeof pickFile;
}) {
  const { t } = useI18n();
  const theme = useTheme();
  const [data, setData] = useState<SiteDrawingsResponse | null>(null);
  const [files, setFiles] = useState<Map<string, CadFileSummary>>(new Map());
  const [problem, setProblem] = useState<MessageKey | null>(null);
  const [uploadingTo, setUploadingTo] = useState<string | null>(null);
  const [actionsFor, setActionsFor] = useState<string | null>(null);
  const [success, setSuccess] = useState<MessageKey | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [linkSite, setLinkSite] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<MessageKey | null>(null);
  const [openRevision, setOpenRevision] = useState<string | null>(null);
  const [ready, setReady] = useState<Record<string, boolean>>({});
  const [reloadKey, setReloadKey] = useState(0);
  const [mappingFor, setMappingFor] = useState<{
    cadFileId: string;
    fileName: string;
    kind: DrawingKind;
    draftRevisionId: string | null;
    siteName: string | null;
    label: string;
  } | null>(null);
  const [viewerFor, setViewerFor] = useState<{
    cadFileId: string;
    fileName: string;
    revisionId: string | null;
  } | null>(null);

  const load = useCallback(async () => {
    try {
      const [drawings, list] = await Promise.all([
        api.siteDrawings(projectId),
        api.listFiles(projectId),
      ]);
      setData(drawings);
      setFiles(filesById(list.items));
      setProblem(null);
      setReloadKey((key) => key + 1);
    } catch {
      setProblem('siteDrawings.loadFailed');
    }
  }, [api, projectId]);

  useEffect(() => {
    void load();
  }, [load]);

  // Ask again while any current file is still being read.
  const anyBusy =
    [...files.values()].some((file) => isBusyStatus(file.status)) ||
    [...(data?.sites.flatMap((site) => site.drawings) ?? []), ...(data?.unassigned ?? [])].some(
      (drawing) => isBuilding(drawing.openRevision?.status),
    );
  useEffect(() => {
    if (!anyBusy) return undefined;
    const timer = setTimeout(() => void load(), 5000);
    return () => clearTimeout(timer);
  }, [anyBusy, files, load]);

  const withdraw = async (drawing: SiteDrawing) => {
    setBusy(drawing.id);
    setConfirming(null);
    try {
      await api.withdraw(projectId, drawing.id);
      setNotice(null);
      await load();
    } catch (error) {
      setNotice(withdrawErrorKey(error));
    } finally {
      setBusy(null);
    }
  };

  const assign = async (drawing: SiteDrawing) => {
    const siteId = linkSite[drawing.id];
    if (!siteId) return;
    setBusy(drawing.id);
    try {
      await api.assignSite(projectId, drawing.id, siteId);
      setNotice(null);
      await load();
    } catch (error) {
      setNotice(assignErrorKey(error));
    } finally {
      setBusy(null);
    }
  };

  const openMapping = (drawing: SiteDrawing) => {
    const current = drawing.currentFileId ? files.get(drawing.currentFileId) : undefined;
    if (!current || current.status !== 'processed') return;
    setMappingFor({
      cadFileId: current.id,
      fileName: current.originalName,
      kind: drawing.kind,
      draftRevisionId: drawing.openRevision?.status === 'draft' ? drawing.openRevision.id : null,
      siteName: drawing.siteName,
      label: drawingLabel(drawing, t),
    });
  };

  const stepLabels = SITE_STEPS.map((step) => t(`mobileUx.steps.${step}`));

  /** One drawing: name, file, state; its other actions behind «⋯» so one button leads. */
  const drawingRow = (drawing: SiteDrawing) => {
    const state = drawingStateKey(drawing);
    const neverPublished = drawing.latestPublished === null;
    const revisionId = drawing.openRevision?.id ?? drawing.latestPublished?.id ?? null;
    const current = drawing.currentFileId ? files.get(drawing.currentFileId) : undefined;
    const processed = current?.status === 'processed';
    const open = actionsFor === drawing.id;
    return (
      <View
        key={drawing.id}
        style={[styles.drawing, { borderColor: theme.border }]}
        testID={`drawing-${drawing.id}`}
      >
        <View style={styles.row}>
          <View style={styles.grow}>
            <Text style={[styles.drawingName, { color: theme.text }]}>
              {drawingLabel(drawing, t)}
            </Text>
            <Text style={[styles.ltr, { color: theme.muted }]}>
              {drawing.currentFileName ?? '—'}
            </Text>
          </View>
          {current && !processed ? (
            <Pill label={t(`cad.status.${current.status}`)} tone={statusTone(current.status)} />
          ) : (
            <Pill
              label={t(state.key, state.params)}
              tone={
                drawing.openRevision ? 'warning' : drawing.latestPublished ? 'success' : 'neutral'
              }
            />
          )}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={open ? t('mobileUx.lessActions') : t('mobileUx.moreActions')}
            accessibilityState={{ expanded: open }}
            onPress={() => setActionsFor(open ? null : drawing.id)}
            hitSlop={8}
            style={[styles.more, { backgroundColor: open ? theme.brandSoft : theme.surfaceAlt }]}
            testID={`drawing-more-${drawing.id}`}
          >
            <Icon
              name="more"
              size={22}
              color={theme.dark ? theme.text : theme.brand}
              strokeWidth={3}
            />
          </Pressable>
        </View>
        {open ? (
          <View style={styles.row}>
            {processed ? (
              <Button
                variant="ghost"
                icon="fit"
                label={t('mobileDrawings.viewDrawing')}
                onPress={() =>
                  current &&
                  setViewerFor({
                    cadFileId: current.id,
                    fileName: current.originalName,
                    revisionId: revisionId,
                  })
                }
                testID={`drawing-view-${drawing.id}`}
              />
            ) : null}
            {processed ? (
              <Button
                variant="ghost"
                icon="map"
                label={t('mobileUx.steps.map')}
                onPress={() => openMapping(drawing)}
                testID={`drawing-mapping-${drawing.id}`}
              />
            ) : null}
            {revisionId ? (
              <Button
                variant="ghost"
                icon="checkCircle"
                label={
                  openRevision === revisionId
                    ? t('mobileDrawings.hideRevision')
                    : t('mobileUx.steps.review')
                }
                onPress={() => setOpenRevision(openRevision === revisionId ? null : revisionId)}
                testID={`drawing-revision-${drawing.id}`}
              />
            ) : null}
            {canWrite && neverPublished && drawing.siteId && confirming !== drawing.id ? (
              <Button
                variant="outline"
                icon="close"
                label={t('mobileUx.withdraw')}
                busy={busy === drawing.id}
                onPress={() => setConfirming(drawing.id)}
                testID={`drawing-withdraw-${drawing.id}`}
              />
            ) : null}
          </View>
        ) : null}
        {confirming === drawing.id ? (
          <View style={styles.block}>
            <Text style={{ color: theme.danger, fontWeight: '700' }}>
              {t('siteDrawings.withdraw.title')}
            </Text>
            <Text style={{ color: theme.muted }}>{t('siteDrawings.withdraw.text')}</Text>
            <View style={styles.row}>
              <Button
                grow
                variant="danger"
                label={t('siteDrawings.withdraw.yes')}
                onPress={() => void withdraw(drawing)}
                testID={`drawing-withdraw-yes-${drawing.id}`}
              />
              <Button
                grow
                variant="outline"
                label={t('siteDrawings.withdraw.no')}
                onPress={() => setConfirming(null)}
              />
            </View>
          </View>
        ) : null}
        {current?.status === 'failed' && drawing.currentFileId ? (
          <CadFilePanel
            projectId={projectId}
            cadFileId={drawing.currentFileId}
            canWrite={canWrite}
            api={api}
            onChanged={() => void load()}
          />
        ) : null}
        {revisionId && openRevision === revisionId ? (
          <RevisionPanel
            projectId={projectId}
            revisionId={revisionId}
            canWrite={canWrite}
            api={publishApi}
            onChanged={() => void load()}
            reloadKey={reloadKey}
          />
        ) : null}
      </View>
    );
  };

  const sites = data?.sites ?? [];
  const unassigned = data?.unassigned ?? [];
  const toDrawings = () => {
    setMappingFor(null);
    setViewerFor(null);
  };
  const projectCrumb = { label: projectName || t('siteDrawings.title'), onPress: onBack };

  if (viewerFor) {
    return (
      <DrawingViewerScreen
        projectId={projectId}
        cadFileId={viewerFor.cadFileId}
        fileName={viewerFor.fileName}
        revisionId={viewerFor.revisionId}
        canWrite={canWrite}
        api={api}
        publishApi={publishApi}
        onBack={() => setViewerFor(null)}
      />
    );
  }

  if (mappingFor) {
    return (
      <MappingScreen
        projectId={projectId}
        cadFileId={mappingFor.cadFileId}
        fileName={mappingFor.fileName}
        kind={mappingFor.kind}
        superseded={false}
        draftRevisionId={mappingFor.draftRevisionId}
        canWrite={canWrite}
        api={mappingApi}
        crumbs={[
          projectCrumb,
          { label: t('siteDrawings.title'), onPress: toDrawings },
          ...(mappingFor.siteName ? [{ label: mappingFor.siteName, onPress: toDrawings }] : []),
          { label: mappingFor.label },
        ]}
        readResult={
          <CadFilePanel
            projectId={projectId}
            cadFileId={mappingFor.cadFileId}
            canWrite={canWrite}
            api={api}
            onChanged={() => void load()}
          />
        }
        onBack={() => setMappingFor(null)}
        onBuilt={() => {
          setMappingFor(null);
          setSuccess('mobileUx.buildStarted');
          void load();
        }}
      />
    );
  }

  /** The site's step tracker, its one next action, its drawings and the checklist. */
  const siteCard = (site: SiteDrawingsResponse['sites'][number]) => {
    const progress = siteProgress(site.drawings, files, ready[site.siteId] === true);
    const line = nextLine(progress, site.drawings, t);
    const done = progress.step === 'done';
    const draft = progress.drawing;
    const action =
      progress.waiting || done
        ? null
        : progress.step === 'upload'
          ? canWrite
            ? () => setUploadingTo(site.siteId)
            : null
          : progress.step === 'map' && draft
            ? canWrite
              ? () => openMapping(draft)
              : null
            : progress.step === 'review' && draft?.openRevision
              ? () => {
                  setActionsFor(draft.id);
                  setOpenRevision(draft.openRevision?.id ?? null);
                }
              : null;
    return (
      <Card
        key={site.siteId}
        testID={`drawings-site-${site.siteId}`}
        style={
          progress.step !== 'done' ? { borderColor: theme.brand, borderWidth: 1.5 } : undefined
        }
      >
        <View style={styles.row}>
          <Text style={[styles.name, styles.grow, { color: theme.text }]}>{site.name}</Text>
          <Pill
            label={
              done
                ? t('mobileUx.published')
                : t('mobileUx.stepPill', { n: progress.index, total: SITE_STEPS.length })
            }
            tone={done ? 'success' : 'warning'}
            testID={`site-step-${site.siteId}`}
          />
        </View>
        <StepTracker labels={stepLabels} current={progress.index} testID={`steps-${site.siteId}`} />
        {action && uploadingTo !== site.siteId ? null : (
          <Text
            style={[styles.nextLine, { color: progress.failed ? theme.danger : theme.text }]}
            testID={`site-next-${site.siteId}`}
          >
            {line}
          </Text>
        )}
        {action && uploadingTo !== site.siteId ? (
          <Button
            label={line}
            icon={progress.step === 'upload' ? 'upload' : undefined}
            onPress={action}
            testID={
              progress.step === 'upload'
                ? `drawings-upload-${site.siteId}`
                : `site-action-${site.siteId}`
            }
          />
        ) : null}
        {site.drawings.map(drawingRow)}
        {canWrite ? (
          uploadingTo === site.siteId ? (
            <UploadPanel
              projectId={projectId}
              siteId={site.siteId}
              drawings={site.drawings}
              api={api}
              pick={pick}
              onCancel={() => setUploadingTo(null)}
              onUploaded={() => {
                setUploadingTo(null);
                void load();
              }}
            />
          ) : progress.step !== 'upload' || progress.waiting ? (
            <Button
              variant="ghost"
              icon="plus"
              label={t('mobileUx.uploadNew')}
              onPress={() => setUploadingTo(site.siteId)}
              testID={`drawings-upload-${site.siteId}`}
            />
          ) : null
        ) : null}
        {site.drawings.length > 0 && !done ? (
          <SitePublishPanel
            projectId={projectId}
            siteId={site.siteId}
            canPublish={canWrite}
            api={publishApi}
            reloadKey={reloadKey}
            onReady={(value) =>
              setReady((current) =>
                current[site.siteId] === value ? current : { ...current, [site.siteId]: value },
              )
            }
            onPublished={() => {
              // The build notice is over (item 45); the site's own panel goes once it is done.
              setSuccess('mobileUx.publish.published');
              void load();
            }}
          />
        ) : null}
      </Card>
    );
  };

  return (
    <View style={[styles.root, { backgroundColor: theme.canvas }]}>
      <ScreenHeader
        title={t('siteDrawings.title')}
        onBack={onBack}
        crumbs={projectName ? [projectCrumb, { label: t('siteDrawings.title') }] : []}
        subtitle={anyBusy ? t('cad.autoRefresh') : undefined}
      />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {problem ? (
          <MessageCard messageKey={problem} onRetry={data ? undefined : () => void load()} />
        ) : null}
        {notice ? <Notice text={t(notice)} tone="danger" testID="drawings-notice" /> : null}
        {success ? <Notice text={t(success)} testID="drawings-success" /> : null}
        {data === null && problem === null ? (
          <Text style={{ color: theme.muted, textAlign: 'center' }}>…</Text>
        ) : null}
        {data !== null && sites.length === 0 ? (
          <Card>
            <Text style={{ color: theme.muted }}>{t('siteDrawings.upload.noSites')}</Text>
          </Card>
        ) : null}

        {sites.map(siteCard)}

        {unassigned.length > 0 ? (
          <Card testID="drawings-unassigned">
            <Text style={[styles.name, { color: theme.text }]}>
              {t('siteDrawings.unassigned.title')}
            </Text>
            <Text style={{ color: theme.muted }}>{t('siteDrawings.unassigned.hint')}</Text>
            {unassigned.map((drawing) => (
              <View key={drawing.id} style={styles.block}>
                {drawingRow(drawing)}
                {canWrite && sites.length > 0 ? (
                  <View style={styles.block}>
                    <SelectField
                      label={t('siteDrawings.unassigned.pick')}
                      value={linkSite[drawing.id] ?? ''}
                      options={[
                        { value: '', label: '—' },
                        ...sites.map((site) => ({ value: site.siteId, label: site.name })),
                      ]}
                      onChange={(siteId) =>
                        setLinkSite((current) => ({ ...current, [drawing.id]: siteId }))
                      }
                      testID={`link-site-${drawing.id}`}
                    />
                    <Button
                      icon="pin"
                      label={
                        busy === drawing.id
                          ? t('siteDrawings.unassigned.assigning')
                          : t('siteDrawings.unassigned.assign')
                      }
                      busy={busy === drawing.id}
                      disabled={!linkSite[drawing.id]}
                      onPress={() => void assign(drawing)}
                      testID={`link-yes-${drawing.id}`}
                    />
                  </View>
                ) : null}
                {canWrite && sites.length === 0 ? (
                  <Text style={{ color: theme.muted }}>{t('siteDrawings.unassigned.noSites')}</Text>
                ) : null}
              </View>
            ))}
          </Card>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxl },
  name: { fontSize: typography.size.lg, fontWeight: '800', flexShrink: 1 },
  drawingName: { fontSize: typography.size.md, fontWeight: '800' },
  nextLine: { fontSize: typography.size.md, fontWeight: '700' },
  grow: { flex: 1, minWidth: 0 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, alignItems: 'center' },
  drawing: { gap: spacing.sm, paddingTop: spacing.sm, borderTopWidth: 1 },
  block: { gap: spacing.xs, paddingTop: spacing.xs },
  more: {
    width: minTouchTarget,
    height: minTouchTarget,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ltr: ltrText,
});
