import { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { spacing, typography } from '@ftth/ui-tokens';
import type { CadFileSummary, DrawingKind, SiteDrawing, SiteDrawingsResponse } from '@ftth/shared';
import type { MessageKey } from '@ftth/i18n';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { Button } from '../../../shared/ui/Button';
import { Card, Pill } from '../../../shared/ui/Card';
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
  missingKinds,
  statusTone,
  withdrawErrorKey,
} from '../model/drawings';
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
  pick,
}: {
  projectId: string;
  canWrite: boolean;
  api: DrawingsApi;
  publishApi: PublishApi;
  mappingApi: MappingApi;
  onBack: () => void;
  /** technical: replaced in tests. */
  pick?: typeof pickFile;
}) {
  const { t } = useI18n();
  const theme = useTheme();
  const [data, setData] = useState<SiteDrawingsResponse | null>(null);
  const [files, setFiles] = useState<Map<string, CadFileSummary>>(new Map());
  const [problem, setProblem] = useState<MessageKey | null>(null);
  const [uploadingTo, setUploadingTo] = useState<string | null>(null);
  const [openFile, setOpenFile] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [linkSite, setLinkSite] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<MessageKey | null>(null);
  const [openRevision, setOpenRevision] = useState<string | null>(null);
  const [checklist, setChecklist] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [mappingFor, setMappingFor] = useState<{
    cadFileId: string;
    fileName: string;
    kind: DrawingKind;
    draftRevisionId: string | null;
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

  const fileLine = (drawing: SiteDrawing) => {
    const file = drawing.currentFileId ? files.get(drawing.currentFileId) : undefined;
    return (
      <View style={styles.row}>
        <Text style={[styles.ltr, { color: theme.muted, flexShrink: 1 }]}>
          {drawing.currentFileName ?? '—'}
        </Text>
        {file ? (
          <Pill label={t(`cad.status.${file.status}`)} tone={statusTone(file.status)} />
        ) : null}
      </View>
    );
  };

  const drawingRow = (drawing: SiteDrawing) => {
    const state = drawingStateKey(drawing);
    const neverPublished = drawing.latestPublished === null;
    const revisionId = drawing.openRevision?.id ?? drawing.latestPublished?.id ?? null;
    const current = drawing.currentFileId ? files.get(drawing.currentFileId) : undefined;
    return (
      <View key={drawing.id} style={styles.drawing} testID={`drawing-${drawing.id}`}>
        <View style={styles.row}>
          <Text style={[styles.name, { color: theme.text }]}>{drawingLabel(drawing, t)}</Text>
          <Pill label={t(state.key, state.params)} tone="neutral" />
        </View>
        {fileLine(drawing)}
        <View style={styles.row}>
          {current && current.status === 'processed' ? (
            <Button
              variant="ghost"
              icon="fit"
              label={t('mobileDrawings.viewDrawing')}
              onPress={() =>
                setViewerFor({
                  cadFileId: current.id,
                  fileName: current.originalName,
                  revisionId: revisionId,
                })
              }
              testID={`drawing-view-${drawing.id}`}
            />
          ) : null}
          {drawing.currentFileId ? (
            <Button
              variant="ghost"
              icon="layers"
              label={
                openFile === drawing.currentFileId
                  ? t('mobileDrawings.hideDetails')
                  : t('mobileDrawings.details')
              }
              onPress={() =>
                setOpenFile(openFile === drawing.currentFileId ? null : drawing.currentFileId)
              }
              testID={`drawing-details-${drawing.id}`}
            />
          ) : null}
          {current && current.status === 'processed' ? (
            <Button
              variant="ghost"
              icon="map"
              label={t('mobileDrawings.mapping')}
              onPress={() =>
                setMappingFor({
                  cadFileId: current.id,
                  fileName: current.originalName,
                  kind: drawing.kind,
                  draftRevisionId:
                    drawing.openRevision?.status === 'draft' ? drawing.openRevision.id : null,
                })
              }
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
                  : t('siteDrawings.openRevision')
              }
              onPress={() => setOpenRevision(openRevision === revisionId ? null : revisionId)}
              testID={`drawing-revision-${drawing.id}`}
            />
          ) : null}
          {canWrite && neverPublished && drawing.siteId && confirming !== drawing.id ? (
            <Button
              variant="outline"
              icon="close"
              label={t('siteDrawings.withdraw.button')}
              busy={busy === drawing.id}
              onPress={() => setConfirming(drawing.id)}
              testID={`drawing-withdraw-${drawing.id}`}
            />
          ) : null}
        </View>
        {confirming === drawing.id ? (
          <View style={styles.drawing}>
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
        {revisionId && openRevision === revisionId ? (
          <RevisionPanel
            projectId={projectId}
            revisionId={revisionId}
            canWrite={canWrite}
            api={publishApi}
            onChanged={() => void load()}
          />
        ) : null}
        {drawing.currentFileId && openFile === drawing.currentFileId ? (
          <CadFilePanel
            projectId={projectId}
            cadFileId={drawing.currentFileId}
            canWrite={canWrite}
            api={api}
            onChanged={() => void load()}
          />
        ) : null}
      </View>
    );
  };

  const sites = data?.sites ?? [];
  const unassigned = data?.unassigned ?? [];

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
        onBack={() => setMappingFor(null)}
        onBuilt={() => {
          setMappingFor(null);
          void load();
        }}
      />
    );
  }

  return (
    <ScrollView
      style={{ backgroundColor: theme.canvas }}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
    >
      <View style={styles.header}>
        <Button
          variant="ghost"
          icon="chevronBack"
          label={t('mobileFinance.back')}
          onPress={onBack}
        />
        <Text style={[styles.title, { color: theme.text }]}>{t('siteDrawings.title')}</Text>
        {anyBusy ? <Text style={{ color: theme.muted }}>{t('cad.autoRefresh')}</Text> : null}
      </View>
      {problem ? (
        <MessageCard messageKey={problem} onRetry={data ? undefined : () => void load()} />
      ) : null}
      {notice ? (
        <Card>
          <Text style={{ color: theme.danger, fontWeight: '700' }} testID="drawings-notice">
            {t(notice)}
          </Text>
        </Card>
      ) : null}
      {data === null && problem === null ? (
        <Text style={{ color: theme.muted, textAlign: 'center' }}>…</Text>
      ) : null}
      {data !== null && sites.length === 0 ? (
        <Card>
          <Text style={{ color: theme.muted }}>{t('siteDrawings.upload.noSites')}</Text>
        </Card>
      ) : null}

      {sites.map((site) => {
        const missing = missingKinds(site.drawings);
        return (
          <Card key={site.siteId} testID={`drawings-site-${site.siteId}`}>
            <Text style={[styles.name, { color: theme.text }]}>{site.name}</Text>
            {site.drawings.length === 0 ? (
              <Text style={{ color: theme.muted }}>{t('siteDrawings.noDrawings')}</Text>
            ) : null}
            {missing.length > 0 ? (
              <Text style={{ color: theme.warning }}>
                {t('siteDrawings.missing', {
                  kinds: missing.map((kind) => t(`drawingKind.${kind}`)).join(', '),
                })}
              </Text>
            ) : null}
            {site.drawings.map(drawingRow)}
            {site.drawings.length > 0 ? (
              checklist === site.siteId ? (
                <>
                  <SitePublishPanel
                    projectId={projectId}
                    siteId={site.siteId}
                    canPublish={canWrite}
                    api={publishApi}
                    reloadKey={reloadKey}
                    onPublished={() => void load()}
                  />
                  <Button
                    variant="ghost"
                    label={t('siteDrawings.publish.hide')}
                    onPress={() => setChecklist(null)}
                  />
                </>
              ) : (
                <Button
                  variant="outline"
                  icon="checkCircle"
                  label={t('siteDrawings.publish.show')}
                  onPress={() => setChecklist(site.siteId)}
                  testID={`drawings-checklist-${site.siteId}`}
                />
              )
            ) : null}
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
              ) : (
                <Button
                  variant="secondary"
                  icon="upload"
                  label={t('siteDrawings.upload.title')}
                  onPress={() => setUploadingTo(site.siteId)}
                  testID={`drawings-upload-${site.siteId}`}
                />
              )
            ) : null}
          </Card>
        );
      })}

      {unassigned.length > 0 ? (
        <Card testID="drawings-unassigned">
          <Text style={[styles.name, { color: theme.text }]}>
            {t('siteDrawings.unassigned.title')}
          </Text>
          <Text style={{ color: theme.muted }}>{t('siteDrawings.unassigned.hint')}</Text>
          {unassigned.map((drawing) => (
            <View key={drawing.id} style={styles.drawing}>
              {drawingRow(drawing)}
              {canWrite && sites.length > 0 ? (
                <View style={styles.drawing}>
                  <Text style={{ color: theme.text }}>{t('siteDrawings.unassigned.pick')}</Text>
                  <View style={styles.row}>
                    {sites.map((site) => (
                      <Button
                        key={site.siteId}
                        variant={linkSite[drawing.id] === site.siteId ? 'primary' : 'outline'}
                        label={site.name}
                        onPress={() =>
                          setLinkSite((current) => ({ ...current, [drawing.id]: site.siteId }))
                        }
                        testID={`link-site-${drawing.id}-${site.siteId}`}
                      />
                    ))}
                  </View>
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
  );
}

const styles = StyleSheet.create({
  content: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxl },
  header: { gap: spacing.xs },
  title: { fontSize: typography.size.xl, fontWeight: '800' },
  name: { fontSize: typography.size.lg, fontWeight: '800', flexShrink: 1 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, alignItems: 'center' },
  drawing: { gap: spacing.xs, paddingTop: spacing.xs },
  ltr: ltrText,
});
