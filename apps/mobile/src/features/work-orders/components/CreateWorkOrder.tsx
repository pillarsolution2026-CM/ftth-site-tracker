import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { spacing, typography } from '@ftth/ui-tokens';
import { ltr } from '@ftth/i18n';
import type { ContractItemAvailability } from '@ftth/shared';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { Button } from '../../../shared/ui/Button';
import { useChanged, useLeaveGuard } from '../../../shared/ui/DiscardConfirm';
import { Card } from '../../../shared/ui/Card';
import { useTheme } from '../../../shared/ui/theme';
import type { pickFile } from '../../../shared/device/pick-file';
import { ImportWizard } from '../../excel-import/components/ImportWizard';
import { buildWorkOrderCommitPayload } from '../../excel-import/model/import-wizard';
import type { WorkOrdersApi } from '../api/work-orders-api';
import {
  EMPTY_HEADER_FORM,
  checkSelection,
  headerPayload,
  linePayload,
  setLineQuantity,
  toggleLine,
  validateHeader,
  workOrderProblemOf,
  type HeaderFormErrors,
  type HeaderFormValues,
  type LineSelection,
  type WorkOrderProblem,
} from '../model/work-orders';
import { ContractLinePicker } from './ContractLinePicker';
import { WorkOrderHeaderFields } from './WorkOrderHeaderFields';

type Way = 'choose' | 'byHand' | 'excel';

/**
 * The project's work order when it has none yet (ADR-028, ADR-075). The user picks the way:
 * by hand (the header, then lines from the approved contract with a quantity each), or from Excel
 * (the header, then the BOQ import wizard; only the code and quantity are taken, ADR-044).
 */
export function CreateWorkOrder({
  projectId,
  items,
  contractNumber,
  api,
  pick,
  onCreated,
}: {
  projectId: string;
  items: readonly ContractItemAvailability[];
  contractNumber: string;
  api: Pick<WorkOrdersApi, 'createWorkOrder' | 'previewImport' | 'commitImport'>;
  pick: typeof pickFile;
  onCreated: () => void;
}) {
  const { t } = useI18n();
  const theme = useTheme();
  const [way, setWay] = useState<Way>('choose');
  const [header, setHeader] = useState<HeaderFormValues>(EMPTY_HEADER_FORM);
  const [errors, setErrors] = useState<HeaderFormErrors>({});
  const [selection, setSelection] = useState<LineSelection[]>([]);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<WorkOrderProblem | null>(null);
  // Leaving the screen with a header or lines typed asks first (owner trial 2026-12-21).
  useLeaveGuard(useChanged({ header, selection }) && !saving);

  const changeHeader = (values: HeaderFormValues) => {
    setHeader(values);
    if (Object.keys(errors).length > 0) setErrors(validateHeader(values));
  };

  const createByHand = async () => {
    const found = validateHeader(header);
    setErrors(found);
    const lines = linePayload(checkSelection(items, selection));
    if (Object.keys(found).length > 0 || lines === null) return;
    setSaving(true);
    setProblem(null);
    try {
      await api.createWorkOrder(projectId, { ...headerPayload(header), lines });
      onCreated();
    } catch (error) {
      setProblem(workOrderProblemOf(error));
    } finally {
      setSaving(false);
    }
  };

  if (way === 'choose') {
    return (
      <Card testID="wo-choose">
        <Text style={[styles.title, { color: theme.text }]}>{t('workOrders.new')}</Text>
        <Text style={{ color: theme.muted }}>
          {t('contract.title')} <Text style={{ fontWeight: '700' }}>{ltr(contractNumber)}</Text>
        </Text>
        <Text style={{ color: theme.text }}>{t('mobileWorkOrders.chooseWay')}</Text>
        <Button
          icon="list"
          label={t('mobileWorkOrders.byHand')}
          onPress={() => setWay('byHand')}
          testID="wo-way-byHand"
        />
        <Text style={{ color: theme.muted }}>{t('mobileWorkOrders.byHandHint')}</Text>
        <Button
          variant="secondary"
          icon="folder"
          label={t('workOrders.importExcel')}
          onPress={() => setWay('excel')}
          testID="wo-way-excel"
        />
        <Text style={{ color: theme.muted }}>{t('mobileWorkOrders.excelHint')}</Text>
      </Card>
    );
  }

  const headerCard = (
    <Card testID="wo-new-header">
      <Text style={[styles.title, { color: theme.text }]}>{t('mobileWorkOrders.headerTitle')}</Text>
      <WorkOrderHeaderFields values={header} errors={errors} onChange={changeHeader} />
    </Card>
  );

  if (way === 'excel') {
    return (
      <ImportWizard
        kind="workOrder"
        title={t('import.title')}
        before={headerCard}
        headerValid={Object.keys(validateHeader(header)).length === 0}
        pick={pick}
        preview={(file, options) => api.previewImport(projectId, file, options)}
        commit={(file, state) => {
          const found = validateHeader(header);
          setErrors(found);
          if (Object.keys(found).length > 0) return null;
          const payload = buildWorkOrderCommitPayload(state, headerPayload(header));
          if (!payload) return null;
          return api.commitImport(projectId, file, payload).then(() => onCreated());
        }}
        commitErrorText={(error) => {
          const found = workOrderProblemOf(error);
          return t(found.key, found.params);
        }}
        onCancel={() => setWay('choose')}
      />
    );
  }

  const checks = checkSelection(items, selection);
  return (
    <View style={styles.form} testID="wo-by-hand">
      <Button
        variant="ghost"
        icon="chevronBack"
        label={t('mobileWorkOrders.changeWay')}
        onPress={() => setWay('choose')}
      />
      {headerCard}
      <Card>
        <Text style={[styles.title, { color: theme.text }]}>{t('workOrders.createLines')}</Text>
        <Text style={{ color: theme.muted }}>{t('workOrders.linesHint')}</Text>
        <ContractLinePicker
          items={items}
          selection={selection}
          onToggle={(id) => setSelection((current) => toggleLine(current, id))}
          onQuantity={(id, quantity) =>
            setSelection((current) => setLineQuantity(current, id, quantity))
          }
        />
      </Card>
      {problem ? (
        <Text style={{ color: theme.danger, fontWeight: '700' }} testID="wo-create-problem">
          {t(problem.key, problem.params)}
        </Text>
      ) : null}
      {checks.some((check) => check.issues.includes('invalidQuantity')) ? (
        <Text style={{ color: theme.warning }}>{t('items.picker.invalidQuantity')}</Text>
      ) : null}
      <Button
        icon="check"
        label={saving ? t('common.saving') : t('workOrders.create')}
        busy={saving}
        disabled={saving}
        onPress={() => void createByHand()}
        testID="wo-create"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  form: { gap: spacing.md },
  title: { fontSize: typography.size.lg, fontWeight: '800' },
});
