import { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { spacing, typography } from '@ftth/ui-tokens';
import type {
  ContractItemAvailability,
  WorkOrderDetail as WorkOrderDetailData,
} from '@ftth/shared';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { Button } from '../../../shared/ui/Button';
import { Card } from '../../../shared/ui/Card';
import { useTheme } from '../../../shared/ui/theme';
import { pickFile } from '../../../shared/device/pick-file';
import { shareFile } from '../../../shared/device/share-file';
import { MessageCard } from '../../finance/components/ProblemCard';
import type { WorkOrdersApi } from '../api/work-orders-api';
import { readGate, workOrderProblemOf, type WorkOrderProblem } from '../model/work-orders';
import { CreateWorkOrder } from './CreateWorkOrder';
import { WorkOrderDetail } from './WorkOrderDetail';
import { useGuardedLeave } from '../../../shared/ui/DiscardConfirm';

type Loaded =
  | { kind: 'detail'; workOrder: WorkOrderDetailData; availability: ContractItemAvailability[] }
  | { kind: 'blocked'; reason: 'NO_CONTRACT' | 'CONTRACT_NOT_APPROVED' }
  | { kind: 'create'; items: ContractItemAvailability[]; contractNumber: string };

/**
 * «أمر التكليف» of a project on the phone (ADR-075), online only: the work order when it exists,
 * else the way to make it (by hand or from Excel), else why it cannot be made yet.
 */
export function WorkOrderScreen({
  projectId,
  api,
  pick = pickFile,
  share = shareFile,
  onBack,
  refreshKey = 0,
}: {
  projectId: string;
  api: WorkOrdersApi;
  pick?: typeof pickFile | undefined;
  share?: typeof shareFile | undefined;
  onBack: () => void;
  /** Changes when the screen comes back into view (useReturnCount): read again. */
  refreshKey?: number;
}) {
  const { t } = useI18n();
  const theme = useTheme();
  // Leaving with a form half typed asks first (owner trial 2026-12-21).
  const leave = useGuardedLeave();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [problem, setProblem] = useState<WorkOrderProblem | null>(null);

  const load = useCallback(async () => {
    try {
      const gate = await readGate({
        listWorkOrders: () => api.listWorkOrders(projectId),
        contractItems: () => api.contractItems(projectId),
      });
      if (gate.status === 'exists') {
        const [workOrder, availability] = await Promise.all([
          api.getWorkOrder(projectId, gate.workOrder.id),
          // The contract columns are a help only: the page works without them.
          api.contractItems(projectId).then(
            (answer) => answer.items,
            () => [],
          ),
        ]);
        setLoaded({ kind: 'detail', workOrder, availability });
      } else if (gate.status === 'blocked') {
        setLoaded({ kind: 'blocked', reason: gate.reason });
      } else {
        setLoaded({ kind: 'create', items: gate.items, contractNumber: gate.contractNumber });
      }
      setProblem(null);
    } catch (error) {
      setProblem(workOrderProblemOf(error));
    }
  }, [api, projectId]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  return (
    <ScrollView
      style={{ backgroundColor: theme.canvas }}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      testID="work-order-screen"
    >
      <View style={styles.header}>
        <Button
          variant="ghost"
          icon="chevronBack"
          label={t('mobileFinance.back')}
          onPress={() => leave(onBack)}
        />
        <Text style={[styles.title, { color: theme.text }]}>{t('workOrders.singleTitle')}</Text>
        <Text style={{ color: theme.muted }}>{t('mobileWorkOrders.hint')}</Text>
      </View>
      {problem ? (
        <MessageCard
          messageKey={problem.key}
          onRetry={loaded === null ? () => void load() : undefined}
        />
      ) : null}
      {loaded === null && problem === null ? (
        <Text style={{ color: theme.muted, textAlign: 'center' }}>…</Text>
      ) : null}
      {loaded?.kind === 'blocked' ? (
        <Card testID="wo-blocked">
          <Text style={{ color: theme.warning, fontWeight: '700' }}>
            {t(`workOrders.reasons.${loaded.reason}`)}
          </Text>
        </Card>
      ) : null}
      {loaded?.kind === 'create' ? (
        <CreateWorkOrder
          projectId={projectId}
          items={loaded.items}
          contractNumber={loaded.contractNumber}
          api={api}
          pick={pick}
          onCreated={() => void load()}
        />
      ) : null}
      {loaded?.kind === 'detail' ? (
        <WorkOrderDetail
          key={loaded.workOrder.id}
          projectId={projectId}
          workOrder={loaded.workOrder}
          availability={loaded.availability}
          api={api}
          pick={pick}
          share={share}
          reload={load}
        />
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxl },
  header: { gap: spacing.xs },
  title: { fontSize: typography.size.xl, fontWeight: '800' },
});
