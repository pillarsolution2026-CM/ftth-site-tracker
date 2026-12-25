import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { spacing, typography } from '@ftth/ui-tokens';
import {
  compareExact,
  roundForDisplay,
  takeoffRowHasWork,
  type TakeoffResponse,
  type WorkOrderSummary,
} from '@ftth/shared';
import { ltr } from '@ftth/i18n';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { Button } from '../../../shared/ui/Button';
import { Card, Pill } from '../../../shared/ui/Card';
import { SelectField } from '../../../shared/ui/SelectField';
import { useTheme } from '../../../shared/ui/theme';
import type { FinanceApi } from '../api/finance-api';
import { financeProblemOf, type FinanceProblem } from '../model/finance';
import { ProblemCard } from './ProblemCard';
import { ltrText } from '../../../shared/ui/ltr-text';
import { unitText } from '../../../shared/model/unit-text';

/** The takeoff (الحصر) of one work order of the project, one card per item (ADR-074 part 2). */
export function TakeoffView({ projectId, api }: { projectId: string; api: FinanceApi }) {
  const { t } = useI18n();
  const theme = useTheme();
  const [orders, setOrders] = useState<WorkOrderSummary[] | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [takeoff, setTakeoff] = useState<TakeoffResponse | null>(null);
  const [problem, setProblem] = useState<FinanceProblem | null>(null);
  // A work order of 143 lines is mostly zero (user test item 21): the lines with work come first.
  const [withWorkOnly, setWithWorkOnly] = useState(true);

  const loadOrders = useCallback(async () => {
    try {
      const list = (await api.listWorkOrders(projectId)).items;
      setOrders(list);
      setProblem(null);
      // One work order (the usual case): open it at once.
      if (list.length === 1 && list[0]) setPicked(list[0].id);
    } catch (error) {
      setProblem(financeProblemOf(error));
    }
  }, [api, projectId]);

  useEffect(() => {
    void loadOrders();
  }, [loadOrders]);

  const loadTakeoff = useCallback(
    async (workOrderId: string) => {
      setTakeoff(null);
      try {
        setTakeoff(await api.takeoff(projectId, workOrderId));
        setProblem(null);
      } catch (error) {
        setProblem(financeProblemOf(error));
      }
    },
    [api, projectId],
  );

  useEffect(() => {
    if (picked) void loadTakeoff(picked);
  }, [loadTakeoff, picked]);

  const rows = takeoff?.rows ?? [];
  const shown = withWorkOnly ? rows.filter(takeoffRowHasWork) : rows;

  return (
    <View style={styles.wrap}>
      <Text style={{ color: theme.muted }}>{t('takeoff.hint')}</Text>
      {problem ? (
        <ProblemCard
          problem={problem}
          onRetry={() => void (picked ? loadTakeoff(picked) : loadOrders())}
        />
      ) : null}
      {orders && orders.length === 0 ? (
        <Card testID="takeoff-no-orders">
          <Text style={{ color: theme.muted }}>{t('mobileFinance.noWorkOrders')}</Text>
        </Card>
      ) : null}
      {orders && orders.length > 1 ? (
        <View style={styles.wrap}>
          <SelectField
            label={t('mobileFinance.pickWorkOrder')}
            value={picked ?? ''}
            options={[
              { value: '', label: '—' },
              ...orders.map((order) => ({
                value: order.id,
                label: order.title ? `${order.number} — ${order.title}` : order.number,
              })),
            ]}
            onChange={(id) => {
              if (id !== '') setPicked(id);
            }}
            testID="takeoff-order"
          />
        </View>
      ) : null}
      {takeoff && takeoff.rows.length === 0 ? (
        <Card>
          <Text style={{ color: theme.muted }}>{t('takeoff.empty')}</Text>
        </Card>
      ) : null}
      {takeoff && takeoff.rows.length > 0 ? (
        <View style={styles.filter} testID="takeoff-filter">
          {withWorkOnly ? (
            <Text style={{ color: theme.text, fontWeight: '700' }} testID="takeoff-count">
              {t('takeoff.shownWithWork', {
                shown: String(shown.length),
                total: String(takeoff.rows.length),
              })}
            </Text>
          ) : null}
          <Button
            variant="outline"
            icon={withWorkOnly ? undefined : 'check'}
            label={
              withWorkOnly
                ? t('takeoff.showAll', { total: String(takeoff.rows.length) })
                : t('takeoff.withWork')
            }
            onPress={() => setWithWorkOnly((value) => !value)}
            testID="takeoff-toggle"
          />
        </View>
      ) : null}
      {takeoff && takeoff.rows.length > 0 && shown.length === 0 ? (
        <Card testID="takeoff-no-work">
          <Text style={{ color: theme.muted }}>{t('takeoff.noWork')}</Text>
        </Card>
      ) : null}
      {shown.map((row) => {
        const above = compareExact(row.aboveWorkOrder, '0') > 0;
        const cut = compareExact(row.clientCutOpen, '0') > 0;
        return (
          <Card key={row.workOrderItemId} testID={`takeoff-row-${String(row.lineNo)}`}>
            <Text style={[styles.item, { color: theme.text }]}>
              {ltr(row.lineNo)}. {ltr(row.code)} — {row.description}
            </Text>
            {/* The unit once, on its own line; the figures below are numbers only (owner trial
                2026-12-07: a Latin unit after a number was shuffled on the iPhone). */}
            <Text style={{ color: theme.muted }} testID={`takeoff-unit-${String(row.lineNo)}`}>
              {t('items.unit')}: {unitText(row.unit)}
            </Text>
            <Figure label={t('takeoff.col.workOrderQuantity')} value={row.workOrderQuantity} />
            <Figure label={t('takeoff.col.executed')} value={row.executed} />
            <Figure label={t('takeoff.col.accepted')} value={row.accepted} />
            <Figure label={t('takeoff.col.previous')} value={row.invoiced} />
            <Figure label={t('takeoff.col.current')} value={row.current} strong />
            <Figure label={t('takeoff.col.cumulative')} value={row.cumulative} />
            <Figure label={t('takeoff.col.remaining')} value={row.remaining} />
            <Figure
              label={t('takeoff.col.percentDone')}
              value={row.percentDone === null ? '—' : `${roundForDisplay(row.percentDone, 2)}%`}
            />
            {cut ? (
              <Pill
                tone="warning"
                label={`${t('takeoff.col.clientCut')}: ${ltr(row.clientCutOpen)}`}
              />
            ) : null}
            {above ? (
              <Pill
                tone="danger"
                icon="alert"
                label={`${t('takeoff.aboveWarning')} ${ltr(row.aboveWorkOrder)}`}
                testID={`takeoff-above-${String(row.lineNo)}`}
              />
            ) : null}
          </Card>
        );
      })}
    </View>
  );
}

function Figure({
  label,
  value,
  strong = false,
}: {
  label: string;
  value: string;
  strong?: boolean;
}) {
  const theme = useTheme();
  return (
    <View style={styles.figure}>
      <Text style={{ color: theme.muted, flexShrink: 1 }}>{label}</Text>
      <Text style={[styles.ltr, { color: theme.text, fontWeight: strong ? '800' : '600' }]}>
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.md },
  filter: { gap: spacing.xs },
  item: { fontSize: typography.size.md, fontWeight: '800' },
  figure: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.sm },
  ltr: ltrText,
});
