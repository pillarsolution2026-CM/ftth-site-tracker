import { useCallback, useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { spacing, typography } from '@ftth/ui-tokens';
import {
  roundForDisplay,
  type ContractDetail,
  type ContractItem,
  type ContractItemInput,
} from '@ftth/shared';
import { ltr, type MessageKey } from '@ftth/i18n';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { Button } from '../../../shared/ui/Button';
import { Card, Pill } from '../../../shared/ui/Card';
import { TextField } from '../../../shared/ui/TextField';
import { useTheme } from '../../../shared/ui/theme';
import { unitText } from '../../../shared/model/unit-text';
import { MessageCard } from '../../finance/components/ProblemCard';
import { pickFile } from '../../../shared/device/pick-file';
import type { ImportApi } from '../../excel-import/api/import-api';
import { ImportWizard } from '../../excel-import/components/ImportWizard';
import { buildContractCommitPayload } from '../../excel-import/model/import-wizard';
import type { shareFile } from '../../../shared/device/share-file';
import type { ContractFilesApi } from '../api/contract-files-api';
import { ContractFiles } from './ContractFiles';
import { TabBar } from '../../../shared/ui/TabBar';
import type { ContractsApi } from '../api/contracts-api';
import {
  boqDepths,
  contractErrorKey,
  contractToForm,
  emptyLineForm,
  findDuplicateLines,
  groupSuggestions,
  isStaleVersion,
  isUngrouped,
  lineMatches,
  lineToForm,
  ungroupedCodesOf,
  validateGroupForm,
  validateLineForm,
  validateUpdateContract,
  type ContractFormErrors,
  type ContractFormValues,
  type GroupFormErrors,
  type GroupFormValues,
  type LineFormErrors,
  type LineFormValues,
} from '../model/contracts';
import { BoqLineForm } from './BoqLineForm';
import { ContractHeaderForm } from './ContractHeaderForm';
import { GroupForm } from './GroupForm';
import { ltrText } from '../../../shared/ui/ltr-text';
import { useGuardedLeave } from '../../../shared/ui/DiscardConfirm';

const PAGE = 40;
const money = (value: string | null, places = 2) =>
  value === null ? '—' : roundForDisplay(value, places);

type LineEdit = { mode: 'add' } | { mode: 'edit'; itemId: string };

/**
 * One contract on the phone (ADR-027, ADR-048, ADR-074 part 4), platform admin only: its header
 * and VAT %, its BOQ line by line (draft only: add, edit, delete; a repeated code needs «keep
 * separate»), each priced line's group (draft or approved), and the final approval. Every write
 * sends the version read; another user's change answers STALE_VERSION with a reload. Its files
 * (invoice and Word templates, PDF attachments) are uploaded from the phone (part 5-D1), and a
 * draft's BOQ is imported from an Excel sheet (part 5-D2).
 */
export function ContractScreen({
  contractId,
  api,
  filesApi,
  importApi,
  pick,
  share,
  onBack,
}: {
  contractId: string;
  api: ContractsApi;
  filesApi: ContractFilesApi;
  importApi: ImportApi;
  /** The file picker and share sheet (tests give fakes). */
  pick?: typeof pickFile | undefined;
  share?: typeof shareFile | undefined;
  onBack: () => void;
}) {
  const { t } = useI18n();
  const theme = useTheme();
  // Leaving with a form half typed asks first (owner trial 2026-12-21).
  const leave = useGuardedLeave();
  const [contract, setContract] = useState<ContractDetail | null>(null);
  const [problem, setProblem] = useState<MessageKey | null>(null);
  const [stale, setStale] = useState(false);
  const [busy, setBusy] = useState(false);
  const [headerForm, setHeaderForm] = useState<ContractFormValues | null>(null);
  const [headerErrors, setHeaderErrors] = useState<ContractFormErrors>({});
  const [approving, setApproving] = useState(false);
  const [ungrouped, setUngrouped] = useState<string[]>([]);
  const [lineEdit, setLineEdit] = useState<LineEdit | null>(null);
  const [lineForm, setLineForm] = useState<LineFormValues>(emptyLineForm('item'));
  const [lineErrors, setLineErrors] = useState<LineFormErrors>({});
  const [duplicate, setDuplicate] = useState<number[] | null>(null);
  const [groupOf, setGroupOf] = useState<string | null>(null);
  const [groupForm, setGroupForm] = useState<GroupFormValues>({ main: '', sub: '' });
  const [groupErrors, setGroupErrors] = useState<GroupFormErrors>({});
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [onlyUngrouped, setOnlyUngrouped] = useState(false);
  const [shown, setShown] = useState(PAGE);
  const [importing, setImporting] = useState(false);
  const [page, setPage] = useState<'boq' | 'templates' | 'attachments'>('boq');

  const load = useCallback(async () => {
    try {
      setContract(await api.getContract(contractId));
      setProblem(null);
      setStale(false);
    } catch (error) {
      setProblem(contractErrorKey(error));
    }
  }, [api, contractId]);

  useEffect(() => {
    void load();
  }, [load]);

  const depths = useMemo(() => boqDepths(contract?.items ?? []), [contract]);
  const suggestions = useMemo(() => groupSuggestions(contract?.items ?? []), [contract]);

  /** Runs a write that answers the whole contract; closes every open form on success. */
  const write = async (run: (version: number) => Promise<ContractDetail>): Promise<unknown> => {
    if (!contract) return null;
    setBusy(true);
    try {
      setContract(await run(contract.version));
      setProblem(null);
      setStale(false);
      setHeaderForm(null);
      setLineEdit(null);
      setDuplicate(null);
      setGroupOf(null);
      setConfirmDelete(null);
      setApproving(false);
      setUngrouped([]);
      return null;
    } catch (error) {
      setProblem(contractErrorKey(error));
      setStale(isStaleVersion(error));
      setUngrouped(ungroupedCodesOf(error));
      return error;
    } finally {
      setBusy(false);
    }
  };

  if (!contract) {
    return (
      <ScrollView style={{ backgroundColor: theme.canvas }} contentContainerStyle={styles.content}>
        <Button
          variant="ghost"
          icon="chevronBack"
          label={t('admin.contracts.back')}
          onPress={() => leave(onBack)}
        />
        {problem ? (
          <MessageCard messageKey={problem} onRetry={() => void load()} />
        ) : (
          <Text style={{ color: theme.muted, textAlign: 'center' }}>…</Text>
        )}
      </ScrollView>
    );
  }

  const draft = contract.status === 'draft';

  if (importing && draft) {
    return (
      <ScrollView
        style={{ backgroundColor: theme.canvas }}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        <ImportWizard
          kind="contract"
          title={t('admin.contracts.import.title')}
          existingLines={contract.items.length}
          pick={pick ?? pickFile}
          preview={(file, options) => importApi.previewContract(contract.id, file, options)}
          commit={(file, state) => {
            const payload = buildContractCommitPayload(state, contract.version);
            if (!payload) return null;
            return importApi.commitContract(contract.id, file, payload).then((next) => {
              setContract(next);
              setImporting(false);
            });
          }}
          commitErrorText={(error) => t(contractErrorKey(error))}
          onCancel={() => setImporting(false)}
        />
      </ScrollView>
    );
  }

  const saveHeader = () => {
    if (!headerForm) return;
    const result = validateUpdateContract(headerForm);
    setHeaderErrors(result.ok ? {} : result.errors);
    if (result.ok)
      void write((version) => api.updateContract(contract.id, result.payload, version));
  };

  const openLine = (edit: LineEdit, values: LineFormValues) => {
    setLineEdit(edit);
    setLineForm(values);
    setLineErrors({});
    setDuplicate(null);
    setGroupOf(null);
    setConfirmDelete(null);
  };

  const sendLine = async (item: ContractItemInput, accept: boolean) => {
    if (!lineEdit) return;
    const error = await write((version) =>
      lineEdit.mode === 'add'
        ? api.addItem(contract.id, item, accept, version)
        : api.updateItem(contract.id, lineEdit.itemId, item, accept, version),
    );
    if (contractErrorKey(error) === 'admin.contracts.reasons.DUPLICATE_CODE' && !accept) {
      // The server found a repeat this list did not show: ask, as the web does.
      const others = findDuplicateLines(
        contract.items,
        item.code,
        lineEdit.mode === 'edit' ? lineEdit.itemId : undefined,
      );
      setDuplicate(others.map((other) => other.lineNo));
    }
  };

  const saveLine = (accept: boolean) => {
    const result = validateLineForm(lineForm);
    setLineErrors(result.ok ? {} : result.errors);
    if (!result.ok || !lineEdit) return;
    if (!accept) {
      const others = findDuplicateLines(
        contract.items,
        result.data.code,
        lineEdit.mode === 'edit' ? lineEdit.itemId : undefined,
      );
      if (others.length > 0) {
        setDuplicate(others.map((other) => other.lineNo));
        return;
      }
    }
    void sendLine(result.data, accept);
  };

  const openGroup = (item: ContractItem) => {
    setGroupOf(item.id);
    setGroupForm({ main: item.group?.group?.main ?? '', sub: item.group?.group?.sub ?? '' });
    setGroupErrors({});
    setLineEdit(null);
    setConfirmDelete(null);
  };

  const saveGroup = (item: ContractItem) => {
    const result = validateGroupForm(groupForm);
    setGroupErrors(result.ok ? {} : result.errors);
    if (result.ok) {
      void write((version) =>
        api.setItemGroup(contract.id, item.id, { main: result.main, sub: result.sub }, version),
      );
    }
  };

  const lines = contract.items.filter(
    (item) => lineMatches(item, search) && (!onlyUngrouped || isUngrouped(item)),
  );

  const lineCard = (item: ContractItem) => {
    const depth = depths.get(item.id) ?? 0;
    const repeated = contract.duplicateCodes.some((entry) => entry.code === item.code);
    const group = item.group;
    return (
      <View
        key={item.id}
        style={[
          styles.line,
          { borderColor: theme.border, marginStart: Math.min(depth, 4) * spacing.md },
        ]}
        testID={`boq-line-${item.id}`}
      >
        <View style={styles.cardHead}>
          <Text style={{ color: theme.text, fontWeight: '800', flexShrink: 1 }}>
            <Text style={styles.ltr}>{item.code}</Text>
            {item.kind === 'heading'
              ? ` · ${item.description ?? t('admin.contracts.boq.noTitle')}`
              : ''}
          </Text>
          {item.kind === 'heading' ? (
            <Pill label={t('admin.contracts.boq.headingBadge')} tone="neutral" />
          ) : null}
          {repeated ? <Pill label={t('items.duplicateBadge')} tone="warning" /> : null}
        </View>
        {item.kind === 'item' ? (
          <>
            <Text style={{ color: theme.text }}>{item.description}</Text>
            {/* One fact per text, the unit on its own line (owner trial 2026-12-07): a Latin unit
                such as «BULDING (1 to 8 unit/flat per building)» right after a number was read as
                «1 to 150» on the iPhone. */}
            <View style={styles.facts} testID={`boq-line-facts-${item.id}`}>
              <Text style={{ color: theme.muted }}>
                {t('items.unit')}: {unitText(item.unit)}
              </Text>
              <View style={styles.row}>
                <Text style={{ color: theme.muted }}>
                  {t('admin.contracts.boq.quantity')}: {ltr(item.quantity ?? '—')}
                </Text>
                <Text style={{ color: theme.muted }}>
                  {t('items.unitPrice')}: {ltr(money(item.unitPrice))}
                </Text>
                <Text style={{ color: theme.muted }}>
                  {t('items.amount')}: {ltr(money(item.amount))}
                </Text>
              </View>
            </View>
            <Text style={{ color: theme.muted }}>
              {t('items.workType')}:{' '}
              {item.workType ? t(`items.workTypes.${item.workType}`) : t('items.workTypeNone')}
            </Text>
            <View style={styles.row}>
              <Pill
                label={
                  group?.group
                    ? group.group.sub
                      ? `${group.group.main} / ${group.group.sub}`
                      : group.group.main
                    : t('admin.contracts.groups.sourceNone')
                }
                tone={group?.source === 'none' ? 'danger' : 'brand'}
              />
              {group && group.source !== 'none' ? (
                <Pill
                  label={
                    group.source === 'manual'
                      ? t('admin.contracts.groups.sourceManual')
                      : t('admin.contracts.groups.sourceRule')
                  }
                  tone="neutral"
                />
              ) : null}
            </View>
          </>
        ) : null}
        {groupOf === item.id ? (
          <GroupForm
            item={item}
            values={groupForm}
            errors={groupErrors}
            suggestions={suggestions}
            saving={busy}
            onChange={setGroupForm}
            onSubmit={() => saveGroup(item)}
            onReset={() =>
              void write((version) =>
                api.setItemGroup(contract.id, item.id, { main: null, sub: null }, version),
              )
            }
            onCancel={() => setGroupOf(null)}
          />
        ) : lineEdit?.mode === 'edit' && lineEdit.itemId === item.id ? (
          <BoqLineForm
            title={
              item.kind === 'heading'
                ? t('admin.contracts.boq.editHeading')
                : t('admin.contracts.boq.editItem')
            }
            values={lineForm}
            errors={lineErrors}
            duplicateLines={duplicate}
            saving={busy}
            onChange={setLineForm}
            onSubmit={() => saveLine(false)}
            onKeepSeparate={() => saveLine(true)}
            onCancel={() => (duplicate ? setDuplicate(null) : setLineEdit(null))}
          />
        ) : confirmDelete === item.id ? (
          <View style={styles.form}>
            <Text style={{ color: theme.danger, fontWeight: '700' }}>
              {t('admin.contracts.boq.confirmDelete')}
            </Text>
            <View style={styles.row}>
              <Button
                grow
                variant="danger"
                label={t('common.delete')}
                busy={busy}
                onPress={() =>
                  void write((version) => api.removeItem(contract.id, item.id, version))
                }
                testID={`boq-delete-yes-${item.id}`}
              />
              <Button
                grow
                variant="outline"
                label={t('mobileFinance.cancel')}
                onPress={() => setConfirmDelete(null)}
              />
            </View>
          </View>
        ) : (
          <View style={styles.row}>
            {item.kind === 'item' ? (
              <Button
                variant="outline"
                label={t('admin.contracts.groups.edit')}
                onPress={() => openGroup(item)}
                testID={`boq-group-${item.id}`}
              />
            ) : null}
            {draft ? (
              <>
                <Button
                  variant="outline"
                  icon="pencil"
                  label={t('common.edit')}
                  onPress={() => openLine({ mode: 'edit', itemId: item.id }, lineToForm(item))}
                  testID={`boq-edit-${item.id}`}
                />
                <Button
                  variant="outline"
                  icon="close"
                  label={t('common.delete')}
                  onPress={() => setConfirmDelete(item.id)}
                  testID={`boq-delete-${item.id}`}
                />
              </>
            ) : null}
          </View>
        )}
      </View>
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
          label={t('admin.contracts.back')}
          onPress={() => leave(onBack)}
        />
        <View style={styles.cardHead}>
          <Text style={[styles.title, { color: theme.text }]}>
            <Text style={styles.ltr}>{contract.number}</Text> · {contract.name}
          </Text>
          <Pill
            label={t(`admin.contracts.statuses.${contract.status}`)}
            tone={draft ? 'neutral' : 'success'}
          />
        </View>
      </View>

      {problem ? (
        <Card testID="contract-problem">
          <Text style={{ color: theme.danger, fontWeight: '700' }}>{t(problem)}</Text>
          {ungrouped.length > 0 ? (
            <Text style={{ color: theme.text }}>
              {t('admin.contracts.groups.approveCodes')}{' '}
              <Text style={styles.ltr}>{ungrouped.join(', ')}</Text>
            </Text>
          ) : null}
          {stale ? (
            <Button
              variant="outline"
              icon="refresh"
              label={t('admin.contracts.reload')}
              onPress={() => void load()}
              testID="contract-reload"
            />
          ) : null}
        </Card>
      ) : null}

      {headerForm ? (
        <ContractHeaderForm
          title={t('admin.contracts.edit')}
          values={headerForm}
          errors={headerErrors}
          withCurrency={false}
          saving={busy}
          submitLabel={t('common.save')}
          onChange={setHeaderForm}
          onSubmit={saveHeader}
          onCancel={() => setHeaderForm(null)}
        />
      ) : (
        <Card testID="contract-summary">
          <Text style={{ color: theme.text }}>
            {t('admin.contracts.client')}: {contract.client}
          </Text>
          <Text style={{ color: theme.text }}>
            {t('admin.contracts.total')}: <Text style={styles.ltr}>{money(contract.total, 3)}</Text>{' '}
            {contract.currency}
          </Text>
          <Text style={{ color: contract.vatPercent === null ? theme.warning : theme.text }}>
            {t('admin.contracts.vatPercent')}:{' '}
            {contract.vatPercent === null ? t('mobilePeople.vatMissing') : contract.vatPercent}
          </Text>
          <Text style={{ color: theme.muted }}>
            {[
              `${t('admin.contracts.itemCount')}: ${String(contract.itemCount)}`,
              `${t('admin.contracts.projectCount')}: ${String(contract.projectCount)}`,
              contract.startsOn ? `${t('admin.contracts.startsOn')}: ${contract.startsOn}` : null,
              contract.durationDays === null
                ? null
                : `${t('admin.contracts.durationDays')}: ${String(contract.durationDays)}`,
              `${t('admin.contracts.version')}: ${String(contract.version)}`,
            ]
              .filter(Boolean)
              .join(' · ')}
          </Text>
          {contract.notes ? <Text style={{ color: theme.muted }}>{contract.notes}</Text> : null}
          <Button
            variant="secondary"
            icon="pencil"
            label={t('admin.contracts.edit')}
            onPress={() => {
              setHeaderForm(contractToForm(contract));
              setHeaderErrors({});
            }}
            testID="contract-edit"
          />
        </Card>
      )}

      {draft ? (
        approving ? (
          <Card testID="contract-approve-confirm">
            <Text style={[styles.section, { color: theme.text }]}>
              {t('admin.contracts.approve.title')}
            </Text>
            <Text style={{ color: theme.text }}>{t('admin.contracts.approve.explain')}</Text>
            {contract.ungroupedItemCount > 0 ? (
              <Text style={{ color: theme.warning }}>{t('admin.contracts.groups.draftNeeds')}</Text>
            ) : null}
            <View style={styles.row}>
              <Button
                grow
                variant="danger"
                label={t('admin.contracts.approve.confirm')}
                busy={busy}
                onPress={() => void write((version) => api.approve(contract.id, version))}
                testID="contract-approve-yes"
              />
              <Button
                grow
                variant="outline"
                label={t('admin.contracts.approve.cancel')}
                onPress={() => setApproving(false)}
              />
            </View>
          </Card>
        ) : (
          <Button
            variant="primary"
            icon="checkCircle"
            label={t('admin.contracts.approve.button')}
            onPress={() => setApproving(true)}
            testID="contract-approve"
          />
        )
      ) : (
        <Card>
          <Text style={{ color: theme.muted }}>{t('admin.contracts.boq.locked')}</Text>
        </Card>
      )}

      {/* Three inner pages side by side: the templates and attachments are seen without scrolling. */}
      <TabBar
        value={page}
        onChange={setPage}
        testID="contract-tabs"
        tabs={[
          { key: 'boq', label: t('mobilePeople.contractTabs.boq'), testID: 'contract-tab-boq' },
          {
            key: 'templates',
            label: t('mobilePeople.contractTabs.templates'),
            testID: 'contract-tab-templates',
          },
          {
            key: 'attachments',
            label: t('mobilePeople.contractTabs.attachments'),
            testID: 'contract-tab-attachments',
          },
        ]}
      />

      {page === 'boq' ? (
        <>
          {draft ? (
            <Button
              variant="secondary"
              icon="upload"
              label={t('admin.contracts.import.button')}
              disabled={busy}
              onPress={() => setImporting(true)}
              testID="contract-import"
            />
          ) : null}
          {contract.ungroupedItemCount > 0 ? (
            <Card>
              <Text style={{ color: theme.warning, fontWeight: '700' }}>
                {t('admin.contracts.groups.summary', { count: contract.ungroupedItemCount })}
              </Text>
              <Button
                variant="outline"
                label={
                  onlyUngrouped
                    ? t('admin.contracts.groups.showAll')
                    : t('admin.contracts.groups.showUngrouped')
                }
                onPress={() => setOnlyUngrouped((value) => !value)}
                testID="boq-only-ungrouped"
              />
            </Card>
          ) : null}
          {draft && lineEdit?.mode !== 'add' ? (
            <View style={styles.row}>
              <Button
                grow
                icon="plus"
                label={t('admin.contracts.boq.addItem')}
                onPress={() => openLine({ mode: 'add' }, emptyLineForm('item'))}
                testID="boq-add-item"
              />
              <Button
                grow
                variant="secondary"
                icon="plus"
                label={t('admin.contracts.boq.addHeading')}
                onPress={() => openLine({ mode: 'add' }, emptyLineForm('heading'))}
                testID="boq-add-heading"
              />
            </View>
          ) : null}
          {lineEdit?.mode === 'add' ? (
            <Card>
              <BoqLineForm
                title={
                  lineForm.kind === 'heading'
                    ? t('admin.contracts.boq.addHeading')
                    : t('admin.contracts.boq.addItem')
                }
                values={lineForm}
                errors={lineErrors}
                duplicateLines={duplicate}
                saving={busy}
                onChange={setLineForm}
                onSubmit={() => saveLine(false)}
                onKeepSeparate={() => saveLine(true)}
                onCancel={() => (duplicate ? setDuplicate(null) : setLineEdit(null))}
              />
            </Card>
          ) : null}
          <TextField
            label={t('items.picker.search')}
            value={search}
            onChangeText={(value) => {
              setSearch(value);
              setShown(PAGE);
            }}
            testID="boq-search"
          />
          {contract.items.length === 0 ? (
            <Card>
              <Text style={{ color: theme.muted }}>{t('admin.contracts.boq.empty')}</Text>
            </Card>
          ) : (
            <Card>
              {lines.slice(0, shown).map(lineCard)}
              {lines.length > shown ? (
                <Button
                  variant="outline"
                  label={t('mobilePeople.showMore', { count: lines.length - shown })}
                  onPress={() => setShown((count) => count + PAGE)}
                  testID="boq-more"
                />
              ) : null}
              <Text style={{ color: theme.text, fontWeight: '800' }}>
                {t('admin.contracts.boq.totalLabel')}:{' '}
                <Text style={styles.ltr}>{money(contract.total, 3)}</Text> {contract.currency}
              </Text>
            </Card>
          )}
        </>
      ) : (
        <ContractFiles
          contractId={contract.id}
          attachments={contract.attachments}
          api={filesApi}
          pick={pick}
          share={share}
          onChanged={load}
          part={page}
        />
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxl },
  header: { gap: spacing.xs },
  title: { fontSize: typography.size.xl, fontWeight: '800', flexShrink: 1 },
  section: { fontSize: typography.size.lg, fontWeight: '800' },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  cardHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  ltr: ltrText,
  line: { borderTopWidth: 1, paddingTop: spacing.sm, gap: spacing.xs },
  facts: { gap: 2 },
  form: { gap: spacing.sm },
});
