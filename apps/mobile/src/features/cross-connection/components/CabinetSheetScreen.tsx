import { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { spacing, typography } from '@ftth/ui-tokens';
import type { CrossConnectionMissing, CrossConnectionSheetResponse } from '@ftth/shared';
import type { MessageKey } from '@ftth/i18n';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { Card, Pill, SectionTitle } from '../../../shared/ui/Card';
import { ScreenHeader } from '../../../shared/ui/ScreenHeader';
import { TabBar } from '../../../shared/ui/TabBar';
import { ltrText } from '../../../shared/ui/ltr-text';
import { tubeColourText } from '../../../shared/model/tube-colour';
import { useTheme } from '../../../shared/ui/theme';
import { MessageCard } from '../../finance/components/ProblemCard';
import { CodeTitle } from './CodeTitle';
import type { CrossConnectionApi } from '../api/cross-connection-api';
import {
  BOX_GROUPS,
  CABINET_GROUPS,
  SHEET_VIEWS,
  codeText,
  crossConnectionErrorKey,
  fieldLabel,
  findCabinet,
  reasonLabel,
  viewLabel,
  type SheetCell,
  type SheetGroup,
  type SheetView,
} from '../model/cross-connection';

interface Loaded {
  sheet: CrossConnectionSheetResponse;
  missing: CrossConnectionMissing[];
}

/** One value: «—» when empty (read as «فارغ»), codes and numbers left-to-right. */
function Value({ value, ltr }: { value: SheetCell; ltr: boolean }) {
  const { t } = useI18n();
  const theme = useTheme();
  if (value === null) {
    return (
      <Text
        accessibilityLabel={t('crossConnection.sheet.empty')}
        style={[styles.value, { color: theme.muted }]}
      >
        —
      </Text>
    );
  }
  return <Text style={[styles.value, ltr ? ltrText : null, { color: theme.text }]}>{value}</Text>;
}

/** A label and its value on one line; a long value wraps under its own column, never over the label. */
function Row({ label, value, ltr }: { label: string; value: SheetCell; ltr: boolean }) {
  const theme = useTheme();
  return (
    <View style={[styles.row, { borderColor: theme.border }]}>
      <Text style={[styles.label, { color: theme.muted }]}>{label}</Text>
      <Value value={value} ltr={ltr} />
    </View>
  );
}

function Groups<T>({ groups, row }: { groups: readonly SheetGroup<T>[]; row: T }) {
  const { t } = useI18n();
  const theme = useTheme();
  return (
    <>
      {groups.map((group) => (
        <View key={group.key} style={styles.groupBlock} testID={`cc-group-${group.key}`}>
          {groups.length > 1 ? (
            <Text style={[styles.groupTitle, { color: theme.text }]}>{t(group.label)}</Text>
          ) : null}
          {group.columns.map((column) => {
            const value = column.value(row);
            return (
              <Row
                key={column.key}
                label={t(column.label)}
                value={column.colour && value !== null ? tubeColourText(t, value) : value}
                ltr={column.ltr}
              />
            );
          })}
        </View>
      ))}
    </>
  );
}

function MissingCard({ item }: { item: CrossConnectionMissing }) {
  const { t } = useI18n();
  const theme = useTheme();
  return (
    <Card testID="cc-missing">
      {item.boxName ? (
        <CodeTitle style={[styles.cardTitle, { color: theme.text }]}>{item.boxName}</CodeTitle>
      ) : (
        <Text style={[styles.cardTitle, { color: theme.text }]}>
          {t('crossConnection.cabinetItself')}
        </Text>
      )}
      <Row label={t('crossConnection.fieldColumn')} value={t(fieldLabel(item.field))} ltr={false} />
      <View style={[styles.row, { borderColor: theme.border }]}>
        <Text style={[styles.label, { color: theme.muted }]}>
          {t('crossConnection.reasonColumn')}
        </Text>
        <Text style={[styles.value, { color: theme.warning, fontWeight: '700' }]}>
          ▲ {t(reasonLabel(item.reason))}
        </Text>
      </View>
      {item.comment ? (
        <Row label={t('crossConnection.comment')} value={item.comment} ltr={false} />
      ) : null}
      {item.workDate ? (
        <Row label={t('crossConnection.workDate')} value={item.workDate} ltr />
      ) : null}
    </Card>
  );
}

/**
 * One cabinet on the phone (user test item 8): what is missing, with its reason, and the sheet
 * values in the web's groups (ADR-089). The boxes are cards, one per box, in three views, so
 * nothing scrolls sideways on a phone. Read only; the Excel file stays on the web.
 */
export function CabinetSheetScreen({
  projectId,
  siteId,
  cabinetKey,
  api,
  onBack,
}: {
  projectId: string;
  siteId: string;
  cabinetKey: string;
  api: CrossConnectionApi;
  onBack: () => void;
}) {
  const { t } = useI18n();
  const theme = useTheme();
  const [data, setData] = useState<Loaded | null>(null);
  const [problem, setProblem] = useState<MessageKey | null>(null);
  const [tab, setTab] = useState<'missing' | 'values' | null>(null);
  const [view, setView] = useState<SheetView>('ports');

  const load = useCallback(async () => {
    setProblem(null);
    try {
      const [list, sheet] = await Promise.all([
        api.list(projectId),
        api.sheet(projectId, siteId, cabinetKey),
      ]);
      const cabinet = findCabinet(list, siteId, sheet.cabinetKey);
      setData({ sheet, missing: cabinet?.missing ?? [] });
    } catch (error) {
      setProblem(crossConnectionErrorKey(error));
    }
  }, [api, projectId, siteId, cabinetKey]);

  useEffect(() => {
    void load();
  }, [load]);

  const sheet = data?.sheet ?? null;
  const missingCount = data?.missing.length ?? 0;
  // Opens on what is missing when something is, else on the values.
  const shown = tab ?? (missingCount > 0 ? 'missing' : 'values');
  return (
    <View style={[styles.root, { backgroundColor: theme.canvas }]}>
      <ScreenHeader
        title={
          sheet
            ? `${t('crossConnection.sheet.title')} ${codeText(sheet.cabinetName)}`
            : t('crossConnection.sheet.title')
        }
        subtitle={sheet?.siteName}
        onBack={onBack}
      />
      <ScrollView contentContainerStyle={styles.content}>
        {problem ? <MessageCard messageKey={problem} onRetry={() => void load()} /> : null}
        {!problem && data === null ? (
          <Text accessibilityRole="progressbar" style={{ color: theme.muted }}>
            {t('common.loading')}
          </Text>
        ) : null}
        {sheet && data ? (
          <>
            <View style={styles.summary}>
              <Text style={{ color: theme.muted }}>
                {t('crossConnection.boxes', { count: sheet.cabinet.boxCount })}
              </Text>
              <Pill
                tone={missingCount === 0 ? 'success' : 'warning'}
                icon={missingCount === 0 ? 'checkCircle' : 'alert'}
                label={
                  missingCount === 0
                    ? t('crossConnection.complete')
                    : t('crossConnection.missingCount', { count: missingCount })
                }
                testID="cc-missing-count"
              />
            </View>
            <TabBar
              value={shown}
              onChange={setTab}
              tabs={[
                {
                  key: 'missing',
                  label: t('crossConnection.phone.tabMissing'),
                  testID: 'cc-tab-missing',
                },
                {
                  key: 'values',
                  label: t('crossConnection.phone.tabValues'),
                  testID: 'cc-tab-values',
                },
              ]}
            />
            {shown === 'missing' ? (
              data.missing.length === 0 ? (
                <Card>
                  <Text style={{ color: theme.muted }}>{t('crossConnection.phone.noMissing')}</Text>
                </Card>
              ) : (
                data.missing.map((item, index) => (
                  <MissingCard
                    key={`${item.boxName ?? ''}|${item.field}|${String(index)}`}
                    item={item}
                  />
                ))
              )
            ) : (
              <>
                <Text style={{ color: theme.muted }}>{t('crossConnection.sheet.lead')}</Text>
                <SectionTitle>{t('crossConnection.sheet.cabinetSection')}</SectionTitle>
                {CABINET_GROUPS.map((group) => (
                  <Card key={group.key} testID={`cc-cabinet-group-${group.key}`}>
                    <Text style={[styles.cardTitle, { color: theme.text }]}>{t(group.label)}</Text>
                    <Groups groups={[group]} row={sheet.cabinet} />
                  </Card>
                ))}
                <SectionTitle>{t('crossConnection.sheet.boxesSection')}</SectionTitle>
                {sheet.boxes.length === 0 ? (
                  <Card>
                    <Text style={{ color: theme.muted }}>{t('crossConnection.sheet.noBoxes')}</Text>
                  </Card>
                ) : (
                  <>
                    <TabBar
                      value={view}
                      onChange={setView}
                      testID="cc-views"
                      tabs={SHEET_VIEWS.map((option) => ({
                        key: option,
                        label: t(viewLabel(option)),
                        testID: `cc-view-${option}`,
                      }))}
                    />
                    {sheet.boxes.map((box) => (
                      <Card key={box.featureId} testID={`cc-box-${box.featureId}`}>
                        <CodeTitle style={[styles.cardTitle, { color: theme.text }]}>
                          {box.name}
                        </CodeTitle>
                        <Groups groups={BOX_GROUPS[view]} row={box} />
                      </Card>
                    ))}
                  </>
                )}
              </>
            )}
          </>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxl },
  summary: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexWrap: 'wrap' },
  cardTitle: { fontSize: typography.size.md, fontWeight: '800' },
  groupBlock: { gap: 2 },
  groupTitle: { fontWeight: '700', marginTop: spacing.xs },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: spacing.sm,
    paddingVertical: spacing.xs,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  label: { flexShrink: 0, maxWidth: '50%' },
  value: { flexShrink: 1, fontWeight: '600', textAlign: 'auto' },
});
