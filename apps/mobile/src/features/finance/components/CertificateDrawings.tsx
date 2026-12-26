import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, StyleSheet, Text, View } from 'react-native';
import { canRetryDrawing, type AsBuiltExport, type Certificate } from '@ftth/shared';
import { ltr, type MessageKey } from '@ftth/i18n';
import { spacing } from '@ftth/ui-tokens';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { Button } from '../../../shared/ui/Button';
import { Card, SectionTitle } from '../../../shared/ui/Card';
import { useTheme } from '../../../shared/ui/theme';
import type { shareFile } from '../../../shared/device/share-file';
import type { FinanceApi } from '../api/finance-api';
import {
  DRAWINGS_POLL_MS,
  DRAWING_STATUS_KEY,
  DRAWING_STATUS_MARK,
  anyDrawingRunning,
  drawingFileInfo,
  drawingsErrorKey,
  isNotFailed,
  kilobytes,
} from '../model/drawings';
import { useFileShare } from './useFileShare';

/**
 * «رسومات المستخلص» (ADR-097): the DXF of each drawing the issue froze, by drawing, with its
 * status in words, its size, a download that is shared like the other files and «إعادة المحاولة»
 * on a failed one. A draft has none yet. The list is read again while a file is queued or being
 * written, and only while this card is on the screen.
 */
export function CertificateDrawings({
  projectId,
  certificate,
  api,
  share,
  canWrite = true,
  pollMs = DRAWINGS_POLL_MS,
}: {
  projectId: string;
  certificate: Certificate;
  api: FinanceApi;
  share?: typeof shareFile | undefined;
  /** certificates:write; the screen is opened only by roles that hold it. */
  canWrite?: boolean;
  pollMs?: number;
}) {
  const { t } = useI18n();
  const theme = useTheme();
  const files = useFileShare(share);
  const draft = certificate.status === 'draft';
  const { version } = certificate;
  const [items, setItems] = useState<AsBuiltExport[] | null>(null);
  const [errorKey, setErrorKey] = useState<MessageKey | null>(null);
  const [retrying, setRetrying] = useState<string | null>(null);
  const alive = useRef(true);

  const load = useCallback(async () => {
    try {
      const answer = await api.drawings(projectId, certificate.id, version);
      if (!alive.current) return;
      setItems(answer.items);
      setErrorKey(null);
    } catch (error) {
      if (alive.current) setErrorKey(drawingsErrorKey(error));
    }
  }, [api, certificate.id, projectId, version]);

  useEffect(() => {
    alive.current = true;
    if (!draft) void load();
    return () => {
      alive.current = false;
    };
  }, [draft, load]);

  const running = items !== null && anyDrawingRunning(items);
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => {
      if (AppState.currentState !== 'background') void load();
    }, pollMs);
    return () => clearInterval(timer);
  }, [running, load, pollMs]);

  const retry = async (exportId: string) => {
    setRetrying(exportId);
    setErrorKey(null);
    try {
      await api.retryDrawing(projectId, certificate.id, exportId);
      await load();
    } catch (error) {
      if (isNotFailed(error)) await load();
      else if (alive.current) setErrorKey(drawingsErrorKey(error));
    } finally {
      if (alive.current) setRetrying(null);
    }
  };

  const number = certificate.number ?? 0;
  return (
    <Card testID="certificate-drawings">
      <SectionTitle>{t('certificates.drawings.title')}</SectionTitle>
      {draft ? (
        <Text style={{ color: theme.muted }} testID="drawings-draft">
          {t('certificates.drawings.draft')}
        </Text>
      ) : null}
      {!draft && items === null && errorKey === null ? (
        <Text style={{ color: theme.muted }}>{t('certificates.drawings.loading')}</Text>
      ) : null}
      {errorKey ? (
        <Text style={{ color: theme.danger, fontWeight: '700' }} testID="drawings-error">
          {t(errorKey)}
        </Text>
      ) : null}
      {files.error ? (
        <Text style={{ color: theme.danger, fontWeight: '700' }} testID="drawings-file-error">
          {t(files.error)}
        </Text>
      ) : null}
      {!draft && items !== null && items.length === 0 ? (
        <Text style={{ color: theme.muted }} testID="drawings-none">
          {t('certificates.drawings.none')}
        </Text>
      ) : null}
      {running ? (
        <Text
          style={{ color: theme.muted }}
          accessibilityLiveRegion="polite"
          testID="drawings-auto"
        >
          {t('certificates.drawings.autoRefresh')}
        </Text>
      ) : null}
      {(items ?? []).map((item) => (
        <View
          key={item.id}
          style={[styles.item, { borderColor: theme.border }]}
          testID={`drawing-${item.id}`}
        >
          <Text style={{ color: theme.text, fontWeight: '800' }}>
            {item.drawing.siteName ?? t('certificates.drawings.noSite')} ·{' '}
            {t(`certificates.checks.drawingKinds.${item.drawing.kind}`)}
            {item.drawing.kind === 'secondary' ? ` ${ltr(String(item.drawing.ordinal))}` : ''}
          </Text>
          <Text style={{ color: theme.muted }}>
            {t('certificates.drawings.revision', { revNo: ltr(String(item.drawing.revNo)) })}
          </Text>
          <Text
            style={{
              color: item.status === 'failed' ? theme.danger : theme.text,
              fontWeight: '700',
            }}
            testID={`drawing-status-${item.id}`}
          >
            {DRAWING_STATUS_MARK[item.status]} {t(DRAWING_STATUS_KEY[item.status])}
            {item.status === 'failed' && item.error ? ` (${ltr(item.error)})` : ''}
          </Text>
          {item.sizeBytes === null ? null : (
            <Text style={{ color: theme.muted }}>
              {t('certificates.drawings.size')}: {ltr(kilobytes(item.sizeBytes))}
            </Text>
          )}
          <View style={styles.row}>
            {item.status === 'done' ? (
              <Button
                variant="outline"
                icon="download"
                label={t('certificates.drawings.download')}
                busy={files.busyId === item.id}
                disabled={files.busyId !== null}
                onPress={() =>
                  void files.run(item.id, 'drawing', drawingFileInfo(number, version, item), () =>
                    api.drawingFile(projectId, certificate.id, item.id),
                  )
                }
                testID={`drawing-download-${item.id}`}
              />
            ) : null}
            {canWrite && canRetryDrawing(item, new Date()) ? (
              <Button
                variant="secondary"
                icon="refresh"
                label={
                  retrying === item.id
                    ? t('certificates.drawings.retrying')
                    : t('certificates.drawings.retry')
                }
                busy={retrying === item.id}
                disabled={retrying !== null}
                onPress={() => void retry(item.id)}
                testID={`drawing-retry-${item.id}`}
              />
            ) : null}
          </View>
        </View>
      ))}
    </Card>
  );
}

const styles = StyleSheet.create({
  item: { borderTopWidth: 1, paddingTop: spacing.sm, gap: spacing.xs },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
});
