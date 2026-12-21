import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { spacing, typography } from '@ftth/ui-tokens';
import { ltr } from '@ftth/i18n';
import {
  normalizeDecimalInput,
  roundForDisplay,
  type ContractItemAvailability,
  type WorkOrderDetail as WorkOrderDetailData,
  type WorkOrderItem,
} from '@ftth/shared';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { Button } from '../../../shared/ui/Button';
import {
  DiscardConfirm,
  useDiscardGuard,
  useEditedSince,
  useLeaveGuard,
} from '../../../shared/ui/DiscardConfirm';
import { Card, Pill, SectionTitle } from '../../../shared/ui/Card';
import { TextField } from '../../../shared/ui/TextField';
import { useTheme } from '../../../shared/ui/theme';
import { unitText } from '../../../shared/model/unit-text';
import type { pickFile } from '../../../shared/device/pick-file';
import type { shareFile } from '../../../shared/device/share-file';
import { AttachmentsCard } from '../../people/components/ContractFiles';
import type { WorkOrdersApi } from '../api/work-orders-api';
import {
  checkLine,
  checkSelection,
  headerChanges,
  headerToForm,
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
import { SitesSection } from './SitesSection';
import { WorkOrderHeaderFields } from './WorkOrderHeaderFields';

type Api = Pick<
  WorkOrdersApi,
  | 'updateWorkOrder'
  | 'addItem'
  | 'updateItem'
  | 'deleteItem'
  | 'uploadAttachment'
  | 'deleteAttachment'
  | 'attachmentFile'
  | 'getSites'
  | 'replaceSites'
  | 'previewSitesTable'
>;

function Fact({ label, value }: { label: string; value: string }) {
  const theme = useTheme();
  return (
    <Text style={{ color: theme.text }}>
      <Text style={{ color: theme.muted }}>{label}: </Text>
      {value}
    </Text>
  );
}

/**
 * The project's work order on the phone (ADR-075), as the web's page: the header (edit), the
 * sites, the lines (quantity, add from the contract, delete) and the PDF attachments. Every write
 * goes to the server, which keeps the rules; the page is read again after each one.
 */
export function WorkOrderDetail({
  projectId,
  workOrder,
  availability,
  api,
  pick,
  share,
  reload,
}: {
  projectId: string;
  workOrder: WorkOrderDetailData;
  /** The contract items with what is left; empty when it could not be read. */
  availability: readonly ContractItemAvailability[];
  api: Api;
  pick: typeof pickFile;
  share: typeof shareFile;
  reload: () => Promise<void>;
}) {
  const { t } = useI18n();
  const theme = useTheme();
  const [editingHeader, setEditingHeader] = useState(false);
  const [form, setForm] = useState<HeaderFormValues>(() => headerToForm(workOrder));
  const [formErrors, setFormErrors] = useState<HeaderFormErrors>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<WorkOrderProblem | null>(null);
  const [editLine, setEditLine] = useState<{ id: string; quantity: string } | null>(null);
  const [confirmLine, setConfirmLine] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [selection, setSelection] = useState<LineSelection[]>([]);
  // Something typed is asked about before it is dropped (owner trial 2026-12-21).
  const discardLine = useDiscardGuard();
  const discardHeader = useDiscardGuard();
  const discardAdd = useDiscardGuard();
  const lineEntered = useEditedSince(editLine?.quantity ?? null, editLine?.id ?? null);
  const headerEntered = useEditedSince(form, editingHeader);
  const addEntered = adding && selection.length > 0;
  useLeaveGuard(lineEntered || headerEntered || addEntered);

  const byContractItem = new Map(availability.map((item) => [item.contractItemId, item]));
  const inOrder = workOrder.items.flatMap((item) =>
    item.contractItemId === null ? [] : [item.contractItemId],
  );

  const run = async (key: string, action: () => Promise<void>) => {
    setBusy(key);
    setProblem(null);
    try {
      await action();
    } catch (error) {
      setProblem(workOrderProblemOf(error));
    } finally {
      setBusy(null);
    }
  };

  const saveHeader = () => {
    const found = validateHeader(form);
    setFormErrors(found);
    if (Object.keys(found).length > 0) return;
    const changes = headerChanges(workOrder, form);
    if (!changes) {
      setEditingHeader(false);
      return;
    }
    void run('header', async () => {
      await api.updateWorkOrder(projectId, workOrder.id, changes);
      setEditingHeader(false);
      await reload();
    });
  };

  const addLines = () => {
    const lines = linePayload(checkSelection(availability, selection));
    if (lines === null || lines.length === 0) return;
    void run('add', async () => {
      const saved: string[] = [];
      try {
        // One call per line (the API adds one line at a time), as the web.
        for (const line of lines) {
          await api.addItem(projectId, workOrder.id, line);
          saved.push(line.contractItemId);
        }
        setAdding(false);
        setSelection([]);
      } finally {
        // Lines saved before a failure are dropped from the ticks, so a retry does not repeat them.
        setSelection((current) => current.filter((line) => !saved.includes(line.contractItemId)));
        await reload();
      }
    });
  };

  const lineCard = (item: WorkOrderItem) => {
    const contract = item.contractItemId ? byContractItem.get(item.contractItemId) : undefined;
    const editing = editLine?.id === item.id ? editLine : null;
    const issues = editing ? checkLine(contract, editing.quantity, item.quantity) : [];
    return (
      <View
        key={item.id}
        style={[styles.row, { borderColor: theme.border }]}
        testID={`wo-item-${item.code}`}
      >
        <View style={styles.line}>
          <Text style={{ color: theme.text, fontWeight: '800' }}>
            {ltr(item.lineNo)} · {ltr(item.code)}
          </Text>
          {item.contractItemId === null ? <Pill label={t('items.legacy')} tone="neutral" /> : null}
        </View>
        <Text style={{ color: theme.text }}>{item.description}</Text>
        <Text style={{ color: theme.muted }}>
          {t('items.unit')}: {unitText(item.unit)}
        </Text>
        <Text style={{ color: theme.muted }}>
          {t('items.quantity')}: {ltr(item.quantity)} · {t('items.unitPrice')}:{' '}
          {ltr(roundForDisplay(item.unitPrice, 2))}
        </Text>
        <Text style={{ color: theme.text, fontWeight: '700' }}>
          {t('items.amount')}: {ltr(roundForDisplay(item.amount, 2))}
        </Text>
        {contract ? (
          <Text style={{ color: theme.muted }}>
            {t('items.contractQuantity')}: {ltr(contract.contractQuantity)} ·{' '}
            {t('items.availableAfter')}: {ltr(contract.availableQuantity)}
          </Text>
        ) : null}
        {editing ? (
          <View style={styles.list}>
            <TextField
              label={t('items.quantity')}
              value={editing.quantity}
              onChangeText={(text) => setEditLine({ id: item.id, quantity: text })}
              keyboardType="decimal-pad"
              ltr
              error={issues.includes('invalidQuantity') ? t('validation.decimal') : undefined}
              testID={`wo-item-qty-${item.code}`}
            />
            <Text style={{ color: theme.muted }}>{t('items.quantityOnly')}</Text>
            {issues.includes('exceeds') && contract ? (
              <Text style={{ color: theme.warning }}>
                ▲ {t('items.picker.exceeds', { available: ltr(contract.availableQuantity) })}
              </Text>
            ) : null}
            <View style={styles.line}>
              <Button
                grow
                icon="check"
                label={t('common.save')}
                busy={busy === `qty-${item.id}`}
                disabled={busy !== null || issues.includes('invalidQuantity')}
                onPress={() => {
                  const quantity = normalizeDecimalInput(editing.quantity);
                  void run(`qty-${item.id}`, async () => {
                    await api.updateItem(projectId, workOrder.id, item.id, quantity);
                    setEditLine(null);
                    await reload();
                  });
                }}
                testID={`wo-item-save-${item.code}`}
              />
              <Button
                grow
                variant="outline"
                label={t('mobileFinance.cancel')}
                onPress={() => discardLine.guard(lineEntered, () => setEditLine(null))}
                testID={`wo-item-cancel-${item.code}`}
              />
            </View>
            <DiscardConfirm guard={discardLine} />
          </View>
        ) : confirmLine === item.id ? (
          <View style={styles.list}>
            <Text style={{ color: theme.text }}>{t('items.confirmDelete')}</Text>
            <View style={styles.line}>
              <Button
                grow
                variant="danger"
                label={t('common.delete')}
                busy={busy === `delete-${item.id}`}
                disabled={busy !== null}
                onPress={() =>
                  void run(`delete-${item.id}`, async () => {
                    await api.deleteItem(projectId, workOrder.id, item.id);
                    setConfirmLine(null);
                    await reload();
                  })
                }
                testID={`wo-item-delete-yes-${item.code}`}
              />
              <Button
                grow
                variant="outline"
                label={t('mobileFinance.cancel')}
                onPress={() => setConfirmLine(null)}
              />
            </View>
          </View>
        ) : (
          <View style={styles.line}>
            {item.contractItemId === null ? (
              <Text style={{ color: theme.muted }}>{t('items.legacyNoEdit')}</Text>
            ) : (
              <Button
                variant="outline"
                icon="pencil"
                label={t('items.edit')}
                disabled={busy !== null}
                onPress={() => setEditLine({ id: item.id, quantity: item.quantity })}
                testID={`wo-item-edit-${item.code}`}
              />
            )}
            <Button
              variant="danger"
              label={t('common.delete')}
              disabled={busy !== null}
              onPress={() => setConfirmLine(item.id)}
              testID={`wo-item-delete-${item.code}`}
            />
          </View>
        )}
      </View>
    );
  };

  return (
    <View style={styles.page} testID="wo-detail">
      <Card testID="wo-header">
        <Text style={[styles.title, { color: theme.text }]}>
          {t('workOrders.detailTitle')} {ltr(workOrder.number)}
        </Text>
        {editingHeader ? (
          <>
            <WorkOrderHeaderFields
              values={form}
              errors={formErrors}
              onChange={(values) => setForm(values)}
            />
            <View style={styles.line}>
              <Button
                grow
                icon="check"
                label={t('common.save')}
                busy={busy === 'header'}
                disabled={busy !== null}
                onPress={saveHeader}
                testID="wo-header-save"
              />
              <Button
                grow
                variant="outline"
                label={t('mobileFinance.cancel')}
                onPress={() =>
                  discardHeader.guard(headerEntered, () => {
                    setEditingHeader(false);
                    setFormErrors({});
                  })
                }
                testID="wo-header-cancel"
              />
            </View>
            <DiscardConfirm guard={discardHeader} />
          </>
        ) : (
          <>
            <Fact label={t('workOrders.title')} value={workOrder.title ?? '—'} />
            <Fact label={t('workOrders.issuedOn')} value={ltr(workOrder.issuedOn ?? '—')} />
            <Fact label={t('workOrders.central')} value={workOrder.central ?? '—'} />
            <Fact label={t('workOrders.governorate')} value={workOrder.governorate ?? '—'} />
            <Fact
              label={t('workOrders.allowancePercent')}
              value={
                workOrder.allowancePercent === null ? '—' : ltr(`${workOrder.allowancePercent}%`)
              }
            />
            <Fact label={t('workOrders.itemCount')} value={ltr(workOrder.itemCount)} />
            <Fact
              label={t('workOrders.total')}
              value={`${ltr(roundForDisplay(workOrder.total, 2))} ${workOrder.currency}`}
            />
            <Fact label={t('workOrders.notes')} value={workOrder.notes ?? '—'} />
            <Button
              variant="outline"
              icon="pencil"
              label={t('workOrders.editHeader')}
              onPress={() => {
                setForm(headerToForm(workOrder));
                setFormErrors({});
                setEditingHeader(true);
              }}
              testID="wo-header-edit"
            />
          </>
        )}
      </Card>

      {problem ? (
        <Card testID="wo-problem">
          <Text style={{ color: theme.danger, fontWeight: '700' }}>
            {t(problem.key, problem.params)}
          </Text>
          {problem.key === 'workOrders.conflictOnUpdate' ? (
            <Button
              variant="outline"
              icon="refresh"
              label={t('workOrders.reload')}
              onPress={() => {
                setProblem(null);
                setEditingHeader(false);
                void reload();
              }}
            />
          ) : null}
        </Card>
      ) : null}

      <SitesSection
        projectId={projectId}
        workOrderId={workOrder.id}
        version={workOrder.version}
        api={api}
        pick={pick}
        onSaved={reload}
      />

      <Card testID="wo-items">
        <SectionTitle>
          {t('items.title')} ({ltr(workOrder.items.length)})
        </SectionTitle>
        {workOrder.duplicateCodes.length > 0 ? (
          <Text style={{ color: theme.warning }}>
            ▲ {t('items.duplicatesPresent')}{' '}
            {workOrder.duplicateCodes.map((entry) => ltr(entry.code)).join('، ')}
          </Text>
        ) : null}
        {adding ? (
          <View style={styles.list} testID="wo-add-lines">
            <ContractLinePicker
              items={availability}
              selection={selection}
              inOrder={inOrder}
              onToggle={(id) => setSelection((current) => toggleLine(current, id))}
              onQuantity={(id, quantity) =>
                setSelection((current) => setLineQuantity(current, id, quantity))
              }
            />
            <View style={styles.line}>
              <Button
                grow
                icon="check"
                label={t('items.picker.addSelected')}
                busy={busy === 'add'}
                disabled={
                  busy !== null ||
                  selection.length === 0 ||
                  linePayload(checkSelection(availability, selection)) === null
                }
                onPress={addLines}
                testID="wo-add-lines-save"
              />
              <Button
                grow
                variant="outline"
                label={t('mobileFinance.cancel')}
                onPress={() =>
                  discardAdd.guard(addEntered, () => {
                    setAdding(false);
                    setSelection([]);
                  })
                }
                testID="wo-add-lines-cancel"
              />
            </View>
            <DiscardConfirm guard={discardAdd} />
          </View>
        ) : (
          <Button
            variant="secondary"
            icon="plus"
            label={t('items.add')}
            disabled={availability.length === 0}
            onPress={() => setAdding(true)}
            testID="wo-add-line"
          />
        )}
        {workOrder.items.length === 0 ? (
          <Text style={{ color: theme.muted }}>{t('items.empty')}</Text>
        ) : null}
        {workOrder.items.map(lineCard)}
      </Card>

      <AttachmentsCard
        attachments={workOrder.attachments}
        files={{
          upload: (file) => api.uploadAttachment(projectId, workOrder.id, file),
          remove: (attachmentId) => api.deleteAttachment(projectId, workOrder.id, attachmentId),
          download: (attachmentId) => api.attachmentFile(projectId, workOrder.id, attachmentId),
        }}
        pick={pick}
        share={share}
        onChanged={reload}
        testID="wo-attachments"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  page: { gap: spacing.md },
  title: { fontSize: typography.size.lg, fontWeight: '800' },
  row: { borderTopWidth: 1, paddingTop: spacing.sm, gap: spacing.xs },
  line: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, alignItems: 'center' },
  list: { gap: spacing.sm },
});
