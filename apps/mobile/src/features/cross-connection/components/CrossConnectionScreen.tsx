import { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { spacing, typography } from '@ftth/ui-tokens';
import type { CrossConnectionListResponse } from '@ftth/shared';
import type { MessageKey } from '@ftth/i18n';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { Card, Pill, SectionTitle } from '../../../shared/ui/Card';
import { Icon } from '../../../shared/ui/Icon';
import { ScreenHeader } from '../../../shared/ui/ScreenHeader';
import { useTheme } from '../../../shared/ui/theme';
import { MessageCard } from '../../finance/components/ProblemCard';
import { CodeTitle } from './CodeTitle';
import type { CrossConnectionApi } from '../api/cross-connection-api';
import {
  codeText,
  crossConnectionErrorKey,
  groupBySite,
  type CabinetRow,
} from '../model/cross-connection';

/**
 * «الكروس كونكشن» on the phone (user test item 8): the project's cabinets by site, each with its
 * box count and what is missing. A cabinet opens its missing list and sheet values. Online only.
 */
export function CrossConnectionScreen({
  projectId,
  api,
  onBack,
  onOpenCabinet,
  refreshKey = 0,
}: {
  projectId: string;
  api: CrossConnectionApi;
  onBack: () => void;
  onOpenCabinet: (cabinet: CabinetRow) => void;
  /** Changes when the screen comes back into view: read again. */
  refreshKey?: number;
}) {
  const { t } = useI18n();
  const theme = useTheme();
  const [data, setData] = useState<CrossConnectionListResponse | null>(null);
  const [problem, setProblem] = useState<MessageKey | null>(null);

  const load = useCallback(async () => {
    setProblem(null);
    try {
      setData(await api.list(projectId));
    } catch (error) {
      setProblem(crossConnectionErrorKey(error));
    }
  }, [api, projectId]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  const groups = data ? groupBySite(data.cabinets) : [];
  return (
    <View style={[styles.root, { backgroundColor: theme.canvas }]}>
      <ScreenHeader title={t('crossConnection.title')} onBack={onBack} />
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={{ color: theme.muted }}>{t('crossConnection.phone.lead')}</Text>
        {problem ? <MessageCard messageKey={problem} onRetry={() => void load()} /> : null}
        {!problem && data === null ? (
          <Text accessibilityRole="progressbar" style={{ color: theme.muted }}>
            {t('common.loading')}
          </Text>
        ) : null}
        {data && data.cabinets.length === 0 ? (
          <Card testID="cc-empty">
            <Text style={{ color: theme.muted }}>{t('crossConnection.empty')}</Text>
          </Card>
        ) : null}
        {groups.map((group) => (
          <View key={group.siteId} style={styles.group}>
            <SectionTitle>{group.siteName}</SectionTitle>
            {group.cabinets.map((cabinet) => {
              const missing = cabinet.missing.length;
              return (
                <Card
                  key={cabinet.cabinetKey}
                  onPress={() => onOpenCabinet(cabinet)}
                  accessibilityLabel={`${codeText(cabinet.cabinetName)} – ${
                    missing === 0
                      ? t('crossConnection.complete')
                      : t('crossConnection.missingCount', { count: missing })
                  }`}
                  testID={`cc-cabinet-${cabinet.siteId}-${cabinet.cabinetKey}`}
                >
                  <View style={styles.cabinetRow}>
                    <View style={styles.cabinetText}>
                      <CodeTitle style={[styles.cabinetName, { color: theme.text }]}>
                        {cabinet.cabinetName}
                      </CodeTitle>
                      <Text style={{ color: theme.muted }}>
                        {t('crossConnection.boxes', { count: cabinet.boxCount })}
                      </Text>
                    </View>
                    <Pill
                      tone={missing === 0 ? 'success' : 'warning'}
                      icon={missing === 0 ? 'checkCircle' : 'alert'}
                      label={
                        missing === 0
                          ? t('crossConnection.complete')
                          : t('crossConnection.missingCount', { count: missing })
                      }
                    />
                    <Icon name="chevronForward" size={20} color={theme.muted} />
                  </View>
                </Card>
              );
            })}
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxl },
  group: { gap: spacing.sm },
  cabinetRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexWrap: 'wrap' },
  cabinetText: { flex: 1, minWidth: 120, gap: spacing.xs },
  cabinetName: { fontSize: typography.size.lg, fontWeight: '800' },
});
