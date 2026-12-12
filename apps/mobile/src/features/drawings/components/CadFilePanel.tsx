import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { spacing } from '@ftth/ui-tokens';
import type { CadFileDetail } from '@ftth/shared';
import type { MessageKey } from '@ftth/i18n';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { Button } from '../../../shared/ui/Button';
import { Pill } from '../../../shared/ui/Card';
import { useTheme } from '../../../shared/ui/theme';
import type { DrawingsApi } from '../api/drawings-api';
import { isBusyStatus, sizeText, statusTone } from '../model/drawings';
import { ltrText } from '../../../shared/ui/ltr-text';

/**
 * What the server read from one file (ADR-013, ADR-074 part 5-A): its status, counts, warnings,
 * the failure reason, and a reprocess for whoever may write. Asked again while it is being read.
 * The converter's technical log is never shown in the app (owner, 2026-12-12).
 */
export function CadFilePanel({
  projectId,
  cadFileId,
  canWrite,
  api,
  onChanged,
}: {
  projectId: string;
  cadFileId: string;
  canWrite: boolean;
  api: DrawingsApi;
  onChanged: () => void;
}) {
  const { t } = useI18n();
  const theme = useTheme();
  const [file, setFile] = useState<CadFileDetail | null>(null);
  const [problem, setProblem] = useState<MessageKey | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setFile(await api.getFile(projectId, cadFileId));
      setProblem(null);
    } catch {
      setProblem('siteDrawings.loadFailed');
    }
  }, [api, projectId, cadFileId]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!file || !isBusyStatus(file.status)) return undefined;
    const timer = setTimeout(() => void load(), 4000);
    return () => clearTimeout(timer);
  }, [file, load]);

  const reprocess = async () => {
    setBusy(true);
    try {
      await api.reprocess(projectId, cadFileId);
      await load();
      onChanged();
    } catch {
      setProblem('errors.CONFLICT');
    } finally {
      setBusy(false);
    }
  };

  if (!file) {
    return (
      <Text style={{ color: problem ? theme.danger : theme.muted }}>
        {problem ? t(problem) : '…'}
      </Text>
    );
  }

  return (
    <View style={styles.panel} testID={`cad-file-${cadFileId}`}>
      <View style={styles.row}>
        <Pill label={t(`cad.status.${file.status}`)} tone={statusTone(file.status)} />
        <Pill label={file.format.toUpperCase()} tone="neutral" />
        <Pill label={sizeText(file.sizeBytes)} tone="neutral" />
      </View>
      <Text style={[styles.ltr, { color: theme.text }]}>{file.originalName}</Text>
      {isBusyStatus(file.status) ? (
        <Text style={{ color: theme.muted }}>{t('mobileDrawings.reading')}</Text>
      ) : null}
      {file.status === 'failed' ? (
        <Text style={{ color: theme.danger, fontWeight: '700' }}>
          {t(`cad.failure.${file.errorCode ?? 'INTERNAL'}`)}
        </Text>
      ) : null}
      {file.counts ? (
        <Text style={{ color: theme.text }}>
          {t('cad.counts.layers')}: {String(file.counts.layers)} · {t('cad.counts.inserts')}:{' '}
          {String(file.counts.inserts)} · {t('cad.counts.texts')}: {String(file.counts.texts)} ·{' '}
          {t('cad.counts.curves')}: {String(file.counts.curves)}
        </Text>
      ) : null}
      {file.status === 'processed' ? (
        file.warnings.length === 0 ? (
          <Text style={{ color: theme.muted }}>{t('cad.noWarnings')}</Text>
        ) : (
          <View style={styles.panel}>
            <Text style={{ color: theme.text, fontWeight: '700' }}>{t('cad.warnings')}</Text>
            {file.warnings.map((warning, index) => (
              <Text key={`${warning.code}-${String(index)}`} style={{ color: theme.warning }}>
                • {t(`cad.warning.${warning.code}`, warning.params ?? {})}
                {warning.count > 1 ? ` (×${String(warning.count)})` : ''}
              </Text>
            ))}
          </View>
        )
      ) : null}
      {problem ? <Text style={{ color: theme.danger }}>{t(problem)}</Text> : null}
      <View style={styles.row}>
        {canWrite && !isBusyStatus(file.status) ? (
          <Button
            variant="outline"
            icon="refresh"
            label={t('mobileUx.reread')}
            busy={busy}
            onPress={() => void reprocess()}
            testID={`cad-reprocess-${cadFileId}`}
          />
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { gap: spacing.xs },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, alignItems: 'center' },
  ltr: ltrText,
});
