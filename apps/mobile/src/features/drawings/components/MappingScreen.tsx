import { useCallback, useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { spacing, typography } from '@ftth/ui-tokens';
import { ltr, type MessageKey } from '@ftth/i18n';
import {
  METRES_PER_UNIT,
  type CadMappingView,
  type DrawingKind,
  type MappingTarget,
  type PlacementDrawing,
} from '@ftth/shared';
import { currentGpsFix } from '../../../shared/device/location';
import { pickFile, readPickedBytes } from '../../../shared/device/pick-file';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { Button } from '../../../shared/ui/Button';
import { Card, Pill } from '../../../shared/ui/Card';
import { TextField } from '../../../shared/ui/TextField';
import { useTheme } from '../../../shared/ui/theme';
import { MessageCard } from '../../finance/components/ProblemCard';
import type { MappingApi } from '../api/mapping-api';
import {
  buildInput,
  formSignature,
  initialForm,
  isFeatureTarget,
  layerTargetsFor,
  mappingError,
  roleOptionsFor,
  sortedLayers,
  targetLabelKey,
  toggleRole,
  withTarget,
  type LayerForm,
  type MappingForm,
} from '../model/mapping';
import {
  initialPlacement,
  placementSignature,
  solve,
  toPlacement,
  type PlacementForm,
} from '../model/placement';
import { PlacementSection, type PlacementDevice } from './PlacementSection';
import { ltrText } from '../../../shared/ui/ltr-text';

const PHONE: PlacementDevice = {
  pick: pickFile,
  readBytes: readPickedBytes,
  locate: currentGpsFix,
};

const PAGE = 40;

/**
 * «ربط الطبقات والبناء» on the phone (ADR-074 part 5-C1): what each layer of a file becomes, its
 * cabinet role / status / kind, what its texts mean and a route's ways, the source EPSG; save
 * (with the version read), then build a revision from the saved mapping, or rebuild the drawing's
 * draft; and where the drawing sits on the earth (part 5-C2), saved with the mapping. Block and
 * text rules and the hand adjustment of the placement stay as saved (the web edits them).
 */
export function MappingScreen({
  projectId,
  cadFileId,
  fileName,
  kind,
  superseded,
  draftRevisionId,
  canWrite,
  api,
  device = PHONE,
  onBack,
  onBuilt,
}: {
  projectId: string;
  cadFileId: string;
  fileName: string;
  kind: DrawingKind;
  /** A newer version of the drawing exists: read only, no build. */
  superseded: boolean;
  /** The drawing's draft built from this file: «إعادة البناء» replaces it. */
  draftRevisionId: string | null;
  canWrite: boolean;
  api: MappingApi;
  device?: PlacementDevice;
  onBack: () => void;
  onBuilt: () => void;
}) {
  const { t } = useI18n();
  const theme = useTheme();
  const [view, setView] = useState<CadMappingView | null>(null);
  const [form, setForm] = useState<MappingForm | null>(null);
  const [placement, setPlacement] = useState<PlacementForm | null>(null);
  const [drawing, setDrawing] = useState<PlacementDrawing | null>(null);
  const [baseline, setBaseline] = useState('');
  const [loadFailed, setLoadFailed] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [showEmpty, setShowEmpty] = useState(false);
  const [shown, setShown] = useState(PAGE);
  const [busy, setBusy] = useState<'save' | 'build' | null>(null);
  const [message, setMessage] = useState<{
    key: MessageKey;
    params?: Record<string, string>;
  } | null>(null);
  const [offerReload, setOfferReload] = useState(false);
  const [saved, setSaved] = useState<number | null>(null);

  const load = useCallback(async () => {
    try {
      const next = await api.getMapping(projectId, cadFileId);
      const start = initialForm(next, kind);
      const where = initialPlacement(next);
      setView(next);
      setForm(start);
      setPlacement(where);
      setBaseline(next.mapping ? signature(start, where) : '');
      setLoadFailed(false);
      setMessage(null);
      setOfferReload(false);
    } catch {
      setLoadFailed(true);
    }
  }, [api, projectId, cadFileId, kind]);

  useEffect(() => {
    void load();
  }, [load]);

  const savedVersionRead = view?.mapping?.version ?? null;
  useEffect(() => {
    if (savedVersionRead === null) {
      setDrawing(null);
      return;
    }
    let live = true;
    api
      .placementDrawing(projectId, cadFileId)
      .then((next) => {
        if (live) setDrawing(next);
      })
      .catch(() => {
        if (live) setDrawing(null);
      });
    return () => {
      live = false;
    };
  }, [api, projectId, cadFileId, savedVersionRead]);

  const metresPerUnit = Number(
    view?.mapping?.metresPerUnit ?? METRES_PER_UNIT[view?.mapping?.drawingUnit ?? 'm'],
  );
  const solved = useMemo(
    () => (placement && view ? solve(placement, view.projectEpsg, metresPerUnit) : null),
    [placement, view, metresPerUnit],
  );

  const layers = useMemo(() => {
    if (!view) return [];
    const needle = search.trim().toLowerCase();
    return sortedLayers(view).filter(
      (row) =>
        (showEmpty || row.entityTotal > 0) &&
        (needle === '' || row.name.toLowerCase().includes(needle)),
    );
  }, [view, search, showEmpty]);

  if (!view || !form || !placement || !solved) {
    return (
      <ScrollView style={{ backgroundColor: theme.canvas }} contentContainerStyle={styles.content}>
        <Button
          variant="ghost"
          icon="chevronBack"
          label={t('mobileFinance.back')}
          onPress={onBack}
        />
        {loadFailed ? (
          <MessageCard messageKey="siteDrawings.loadFailed" onRetry={() => void load()} />
        ) : (
          <Text style={{ color: theme.muted, textAlign: 'center' }}>…</Text>
        )}
      </ScrollView>
    );
  }

  const editable = canWrite && !superseded && view.fileStatus === 'processed';
  const check = buildInput(view, form, kind, toPlacement(placement));
  const changed = signature(form, placement) !== baseline;
  const savedVersion = view.mapping?.version ?? null;

  const setLayer = (name: string, next: LayerForm) =>
    setForm((current) =>
      current ? { ...current, layers: { ...current.layers, [name]: next } } : current,
    );

  const save = async () => {
    if (!check.ok) return;
    setBusy('save');
    setMessage(null);
    try {
      const mapping = await api.saveMapping(projectId, cadFileId, check.input);
      setView({ ...view, mapping });
      setBaseline(signature(form, placement));
      setSaved(mapping.version);
      setOfferReload(false);
    } catch (error) {
      const failure = mappingError(error);
      setMessage({ key: failure.key });
      setOfferReload(failure.reload);
    } finally {
      setBusy(null);
    }
  };

  const build = async () => {
    if (savedVersion === null || changed) return;
    setBusy('build');
    setMessage(null);
    try {
      if (draftRevisionId) await api.rebuild(projectId, draftRevisionId, savedVersion);
      else await api.build(projectId, cadFileId, savedVersion);
      onBuilt();
    } catch (error) {
      const failure = mappingError(error);
      setMessage({ key: failure.key });
      setOfferReload(failure.reload);
    } finally {
      setBusy(null);
    }
  };

  const layerCard = (row: CadMappingView['layers'][number]) => {
    const layer = form.layers[row.name];
    if (!layer) return null;
    const expanded = open === row.name;
    const suggested = !(view.mapping?.rules ?? []).some(
      (r) => r.source === 'layer' && r.layer === row.name,
    );
    return (
      <Card key={row.name} testID={`layer-${row.name}`}>
        <View style={styles.row}>
          <Text style={[styles.name, styles.ltr, { color: theme.text }]}>{row.name}</Text>
          <Pill label={t(targetLabelKey(layer.target))} tone="brand" />
          {suggested ? <Pill label={t('mapping.layers.suggested')} tone="neutral" /> : null}
        </View>
        <Text style={{ color: theme.muted }}>
          {t('mapping.layers.entities')}: {ltr(row.entityTotal)}
          {layer.target === 'cabinet' && layer.role ? ` · ${t(`mapping.role.${layer.role}`)}` : ''}
          {layer.roles.length > 0
            ? ` · ${layer.roles.map((role) => t(`mapping.meaning.role.${role}`)).join(', ')}`
            : ''}
          {layer.target === 'route' && layer.ways.trim() !== ''
            ? ` · ${t('mapping.meaning.ways')}: ${ltr(layer.ways.trim())}`
            : ''}
        </Text>
        {layer.target === 'cabinet' && !layer.role ? (
          <Text style={{ color: theme.danger, fontWeight: '700' }}>{t('mapping.role.choose')}</Text>
        ) : null}
        {editable ? (
          <Button
            variant="ghost"
            icon="pencil"
            label={expanded ? t('mobileDrawings.done') : t('mobileDrawings.change')}
            onPress={() => setOpen(expanded ? null : row.name)}
            testID={`layer-edit-${row.name}`}
          />
        ) : null}
        {expanded ? (
          <View style={styles.editor}>
            <Text style={{ color: theme.text, fontWeight: '700' }}>
              {t('mapping.layers.target')}
            </Text>
            <View style={styles.row}>
              {layerTargetsFor(kind, layer.target).map((target: MappingTarget) => (
                <Button
                  key={target}
                  variant={layer.target === target ? 'primary' : 'outline'}
                  label={t(targetLabelKey(target))}
                  onPress={() => setLayer(row.name, withTarget(layer, target))}
                  testID={`layer-target-${row.name}-${target}`}
                />
              ))}
            </View>
            {layer.target === 'cabinet' ? (
              <>
                <Text style={{ color: theme.text, fontWeight: '700' }}>
                  {t('mapping.role.label')}
                </Text>
                <View style={styles.row}>
                  {(['main', 'sub'] as const).map((role) => (
                    <Button
                      key={role}
                      grow
                      variant={layer.role === role ? 'primary' : 'outline'}
                      label={t(`mapping.role.${role}`)}
                      onPress={() => setLayer(row.name, { ...layer, role })}
                      testID={`layer-role-${row.name}-${role}`}
                    />
                  ))}
                </View>
              </>
            ) : null}
            {isFeatureTarget(layer.target) ? (
              <>
                <Text style={{ color: theme.text, fontWeight: '700' }}>
                  {t('mapping.status.label')}
                </Text>
                <View style={styles.row}>
                  {(['new', 'existing'] as const).map((status) => (
                    <Button
                      key={status}
                      grow
                      variant={layer.status === status ? 'primary' : 'outline'}
                      label={t(`mapping.status.${status}`)}
                      onPress={() => setLayer(row.name, { ...layer, status })}
                    />
                  ))}
                </View>
                <TextField
                  label={t('mapping.kind.label')}
                  value={layer.kind}
                  onChangeText={(kindText) => setLayer(row.name, { ...layer, kind: kindText })}
                  ltr
                />
              </>
            ) : null}
            {roleOptionsFor(kind, layer.target, layer.roles).length > 0 ? (
              <>
                <Text style={{ color: theme.text, fontWeight: '700' }}>
                  {t('mapping.meaning.label')}
                </Text>
                <View style={styles.row}>
                  {roleOptionsFor(kind, layer.target, layer.roles).map((role) => (
                    <Button
                      key={role}
                      variant={layer.roles.includes(role) ? 'primary' : 'outline'}
                      label={t(`mapping.meaning.role.${role}`)}
                      onPress={() =>
                        setLayer(row.name, { ...layer, roles: toggleRole(layer.roles, role) })
                      }
                      testID={`layer-meaning-${row.name}-${role}`}
                    />
                  ))}
                </View>
              </>
            ) : null}
            {layer.target === 'route' ? (
              <TextField
                label={t('mapping.meaning.ways')}
                value={layer.ways}
                onChangeText={(ways) => setLayer(row.name, { ...layer, ways })}
                keyboardType="number-pad"
                ltr
                testID={`layer-ways-${row.name}`}
              />
            ) : null}
          </View>
        ) : null}
      </Card>
    );
  };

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
        <Text style={[styles.title, { color: theme.text }]}>{t('mapping.title')}</Text>
        <Text style={[styles.ltr, { color: theme.muted }]}>
          {fileName} · {t(`drawingKind.${kind}`)}
        </Text>
      </View>
      {view.fileStatus !== 'processed' ? (
        <Card>
          <Text style={{ color: theme.warning }}>{t('mapping.notProcessed')}</Text>
        </Card>
      ) : null}
      {superseded ? (
        <Card>
          <Text style={{ color: theme.warning }}>{t('mapping.supersededNotice')}</Text>
        </Card>
      ) : null}
      {!canWrite ? (
        <Card>
          <Text style={{ color: theme.muted }}>{t('mapping.readOnly')}</Text>
        </Card>
      ) : null}

      <Card>
        <Text style={[styles.section, { color: theme.text }]}>{t('mapping.crs.title')}</Text>
        {view.crsDetection?.suggestedEpsg ? (
          <Text style={{ color: theme.muted }}>
            {t('mapping.crs.suggestedEpsg')}: {ltr(view.crsDetection.suggestedEpsg)}
          </Text>
        ) : null}
        <Text style={{ color: theme.muted }}>
          {t('mapping.crs.projectEpsg')}: {ltr(view.projectEpsg)}
        </Text>
        {editable ? (
          <TextField
            label={t('mapping.crs.epsgLabel')}
            value={form.epsg}
            onChangeText={(epsg) => setForm({ ...form, epsg })}
            keyboardType="number-pad"
            ltr
            testID="mapping-epsg"
          />
        ) : (
          <Text style={{ color: theme.text }}>EPSG {ltr(form.epsg)}</Text>
        )}
        <Text style={{ color: theme.muted }}>{t('mapping.crs.epsgHint')}</Text>
      </Card>

      <Text style={[styles.section, { color: theme.text }]}>
        {t('mapping.layers.title')} ({ltr(view.layers.length)})
      </Text>
      {view.mapping === null ? (
        <Text style={{ color: theme.muted }}>{t('mapping.layers.suggestedHint')}</Text>
      ) : null}
      <TextField
        label={t('mobileDrawings.searchLayer')}
        value={search}
        onChangeText={setSearch}
        ltr
      />
      <View style={styles.row}>
        <Switch value={showEmpty} onValueChange={setShowEmpty} testID="mapping-show-empty" />
        <Text style={{ color: theme.text }}>{t('mobileDrawings.showEmptyLayers')}</Text>
      </View>
      {layers.length === 0 ? (
        <Text style={{ color: theme.muted }}>{t('mapping.layers.none')}</Text>
      ) : null}
      {layers.slice(0, shown).map(layerCard)}
      {layers.length > shown ? (
        <Button
          variant="outline"
          label={t('mobilePeople.showMore', { count: ltr(layers.length - shown) })}
          onPress={() => setShown(shown + PAGE)}
        />
      ) : null}
      {view.mapping !== null && view.mapping.rules.some((rule) => rule.source !== 'layer') ? (
        <Text style={{ color: theme.muted }}>{t('mobileDrawings.otherRulesKept')}</Text>
      ) : null}

      <PlacementSection
        form={placement}
        onChange={setPlacement}
        drawing={drawing}
        solved={solved}
        projectEpsg={view.projectEpsg}
        editable={editable}
        isSecondary={kind === 'secondary'}
        suggestedRedBelt={
          view.mapping === null && view.crsDetection?.suggestedSourceCrs === 'egypt_red_belt'
        }
        loadCabinets={() => api.generalCabinets(projectId, cadFileId)}
        device={device}
      />

      {editable ? (
        <Card>
          {!check.ok ? (
            <Text style={{ color: theme.danger }} testID="mapping-invalid">
              {t(check.key, check.params)}
            </Text>
          ) : null}
          {message ? (
            <Text style={{ color: theme.danger, fontWeight: '700' }} testID="mapping-message">
              {t(message.key, message.params)}
            </Text>
          ) : null}
          {offerReload ? (
            <Button
              variant="outline"
              icon="refresh"
              label={t('mapping.error.reload')}
              onPress={() => void load()}
            />
          ) : null}
          {saved !== null && !changed ? (
            <Text style={{ color: theme.success }}>
              {t('mapping.saved', { version: ltr(saved) })}
            </Text>
          ) : null}
          <Button
            icon="check"
            label={busy === 'save' ? t('mapping.saving') : t('mapping.save')}
            busy={busy === 'save'}
            disabled={!check.ok || (!changed && savedVersion !== null) || busy !== null}
            onPress={() => void save()}
            testID="mapping-save"
          />
          {savedVersion === null ? (
            <Text style={{ color: theme.muted }}>{t('mapping.noSavedMapping')}</Text>
          ) : changed ? (
            <Text style={{ color: theme.muted }}>{t('mapping.unsaved')}</Text>
          ) : null}
          <Button
            variant="secondary"
            icon="layers"
            label={
              busy === 'build'
                ? t('mapping.building')
                : draftRevisionId
                  ? t('mobileDrawings.rebuild')
                  : t('mapping.build')
            }
            busy={busy === 'build'}
            disabled={savedVersion === null || changed || busy !== null}
            onPress={() => void build()}
            testID="mapping-build"
          />
          {draftRevisionId ? (
            <Text style={{ color: theme.muted }}>{t('mobileDrawings.rebuildHint')}</Text>
          ) : null}
        </Card>
      ) : null}
    </ScrollView>
  );
}

const signature = (form: MappingForm, placement: PlacementForm) =>
  `${formSignature(form)}|${placementSignature(placement)}`;

const styles = StyleSheet.create({
  content: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxl },
  header: { gap: spacing.xs },
  title: { fontSize: typography.size.xl, fontWeight: '800' },
  section: { fontSize: typography.size.lg, fontWeight: '800' },
  name: { fontSize: typography.size.md, fontWeight: '800', flexShrink: 1 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, alignItems: 'center' },
  editor: { gap: spacing.sm },
  ltr: ltrText,
});
