import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { spacing } from '@ftth/ui-tokens';
import type { SiteDrawing } from '@ftth/shared';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { Button } from '../../../shared/ui/Button';
import { DiscardConfirm, useDiscardGuard, useLeaveGuard } from '../../../shared/ui/DiscardConfirm';
import { SelectField } from '../../../shared/ui/SelectField';
import { useTheme } from '../../../shared/ui/theme';
import {
  PickerUnavailableError,
  pickFile,
  type PickedFile,
} from '../../../shared/device/pick-file';
import type { DrawingsApi } from '../api/drawings-api';
import {
  CAD_EXTENSIONS,
  drawingLabel,
  sizeText,
  targetKey,
  uploadErrorMsg,
  uploadTargets,
  type UploadTarget,
} from '../model/drawings';

type PickFn = typeof pickFile;

/**
 * «رفع رسمة» into one site (ADR-049 part B, ADR-074 part 5-A): what the file is (the site's
 * General, a new Secondary, or a new version of one of its drawings), then a .dwg / .dxf picked
 * from the phone. The server reads it afterwards, which may take a few minutes.
 */
export function UploadPanel({
  projectId,
  siteId,
  drawings,
  api,
  onUploaded,
  onCancel,
  pick = pickFile,
}: {
  projectId: string;
  siteId: string;
  drawings: readonly SiteDrawing[];
  api: DrawingsApi;
  onUploaded: () => void;
  onCancel: () => void;
  /** technical: replaced in tests. */
  pick?: PickFn;
}) {
  const { t } = useI18n();
  const theme = useTheme();
  const targets = uploadTargets(drawings);
  const [target, setTarget] = useState<UploadTarget | null>(null);
  const [file, setFile] = useState<PickedFile | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Something typed is asked about before it is dropped (owner trial 2026-12-21).
  const discard = useDiscardGuard();
  const entered = file !== null && !busy;
  useLeaveGuard(entered);

  const label = (option: UploadTarget): string => {
    if (option.target === 'new_drawing') {
      return option.kind === 'general'
        ? t('siteDrawings.upload.newGeneral')
        : t('siteDrawings.upload.newDrawing');
    }
    const drawing = drawings.find((item) => item.id === option.drawingId);
    return t('siteDrawings.upload.newVersion', {
      drawing: drawing ? drawingLabel(drawing, t) : '—',
    });
  };

  const choose = async () => {
    setMessage(null);
    try {
      const answer = await pick(CAD_EXTENSIONS);
      if (answer === null) return;
      if ('wrongType' in answer) {
        setMessage(t('mobileDrawings.wrongType', { name: answer.wrongType }));
        return;
      }
      setFile(answer.file);
    } catch (error) {
      setMessage(
        error instanceof PickerUnavailableError
          ? t('mobileDrawings.updateApp')
          : t('errors.INTERNAL'),
      );
    }
  };

  const send = async () => {
    if (!target || !file) return;
    setBusy(true);
    setMessage(null);
    try {
      await api.upload(
        projectId,
        target.target === 'new_version'
          ? { siteId, kind: target.kind, target: 'new_version', drawingId: target.drawingId }
          : { siteId, kind: target.kind, target: 'new_drawing' },
        file,
      );
      onUploaded();
    } catch (error) {
      const refused = uploadErrorMsg(error);
      setMessage(t(refused.key, refused.params));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={[styles.panel, { borderColor: theme.brand }]} testID={`upload-${siteId}`}>
      <SelectField
        label={t('siteDrawings.upload.targetLegend')}
        value={target ? targetKey(target) : ''}
        options={[
          { value: '', label: '—' },
          ...targets.map((option) => ({ value: targetKey(option), label: label(option) })),
        ]}
        onChange={(key) => setTarget(targets.find((option) => targetKey(option) === key) ?? null)}
        testID="upload-target"
      />
      {drawings.some((drawing) => drawing.kind === 'general') ? (
        <Text style={{ color: theme.muted }}>{t('siteDrawings.upload.generalExistsHint')}</Text>
      ) : null}
      <Button
        variant="secondary"
        icon="folder"
        label={
          file
            ? `${file.name}${file.size ? ` · ${sizeText(file.size)}` : ''}`
            : t('siteDrawings.upload.label')
        }
        onPress={() => void choose()}
        testID="upload-pick"
      />
      <Text style={{ color: theme.muted }}>{t('siteDrawings.upload.hint')}</Text>
      {message ? (
        <Text style={{ color: theme.danger, fontWeight: '700' }} testID="upload-message">
          {message}
        </Text>
      ) : null}
      <View style={styles.row}>
        <Button
          grow
          icon="upload"
          label={busy ? t('siteDrawings.upload.uploading') : t('siteDrawings.upload.title')}
          busy={busy}
          disabled={!target || !file}
          onPress={() => void send()}
          testID="upload-send"
        />
        <Button
          grow
          variant="outline"
          label={t('mobileFinance.cancel')}
          onPress={() => discard.guard(entered, onCancel)}
          testID="upload-cancel"
        />
      </View>
      <DiscardConfirm guard={discard} />
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { gap: spacing.sm, borderTopWidth: 1, paddingTop: spacing.sm },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
});
