import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { spacing, typography } from '@ftth/ui-tokens';
import {
  roundForDisplay,
  type Contractor,
  type ContractorLine,
  type ContractorRegistration,
  type ProjectContractorsResponse,
} from '@ftth/shared';
import { ltr } from '@ftth/i18n';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { Button } from '../../../shared/ui/Button';
import {
  DiscardConfirm,
  useDiscardGuard,
  useEditedSince,
  useLeaveGuard,
} from '../../../shared/ui/DiscardConfirm';
import { Card, Pill } from '../../../shared/ui/Card';
import { DateField } from '../../../shared/ui/DateField';
import { SelectField } from '../../../shared/ui/SelectField';
import { TextField } from '../../../shared/ui/TextField';
import { useTheme } from '../../../shared/ui/theme';
import { todayInCairo } from '../../finance/model/finance';
import type { ContractorsApi } from '../api/contractors-api';
import {
  contractorErrorMsg,
  latestPrice,
  registrationTotal,
  translateMsg,
  validateLineQuantity,
  validatePriceForm,
  type Msg,
  type PriceFormErrors,
} from '../model/contractors';
import { pickFile } from '../../../shared/device/pick-file';
import type { ImportApi } from '../../excel-import/api/import-api';
import { ImportWizard } from '../../excel-import/components/ImportWizard';
import { buildContractorCommitPayload } from '../../excel-import/model/import-wizard';
import { ContractorAccountsPanel } from './ContractorAccountsPanel';
import { ltrText } from '../../../shared/ui/ltr-text';
import { unitText } from '../../../shared/model/unit-text';

type ImportTarget = { kind: 'new' } | { kind: 'append'; registrationId: string; name: string };

type LineAction = { lineId: string; kind: 'quantity' | 'price' | 'remove' } | null;

const money = (value: string) => roundForDisplay(value, 2);

/**
 * The contractors registered on the project's work order (ADR-036, ADR-074 part 3-B). A platform
 * admin edits a line's quantity, adds a dated price, removes a line or a registration, and manages
 * the contractor's login accounts; a PM only reads. The admin registers a contractor, or adds
 * lines to one, from an Excel sheet picked from the phone (part 5-D2, the web's import).
 */
export function ProjectContractorsSection({
  projectId,
  isAdmin,
  api,
  importApi,
  pick = pickFile,
  onAddContractor,
  refreshKey = 0,
}: {
  projectId: string;
  isAdmin: boolean;
  api: ContractorsApi;
  importApi: ImportApi;
  pick?: typeof pickFile | undefined;
  /** Opens where contractors are added («الإدارة» › المقاولين الباطن); the link hides without it. */
  onAddContractor?: (() => void) | undefined;
  /** Changes when the screen comes back into view: the contractor list of an open import reloads. */
  refreshKey?: number;
}) {
  const { t } = useI18n();
  const theme = useTheme();
  const [data, setData] = useState<ProjectContractorsResponse | null>(null);
  const [problem, setProblem] = useState<Msg | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [accountsOf, setAccountsOf] = useState<string | null>(null);
  const [action, setAction] = useState<LineAction>(null);
  const [confirmRegistration, setConfirmRegistration] = useState<string | null>(null);
  const [quantity, setQuantity] = useState('');
  const [quantityError, setQuantityError] = useState<Msg | null>(null);
  const [price, setPrice] = useState({ effectiveFrom: '', unitPrice: '' });
  const [priceErrors, setPriceErrors] = useState<PriceFormErrors>({});
  const [busy, setBusy] = useState(false);
  const [importing, setImporting] = useState<ImportTarget | null>(null);
  const [contractors, setContractors] = useState<Contractor[]>([]);
  const [target, setTarget] = useState({ contractorId: '', registeredOn: '' });
  // A new quantity or price typed is asked about before it is dropped (owner trial 2026-12-21).
  const discard = useDiscardGuard();
  const typing = action !== null && action.kind !== 'remove';
  const entered = useEditedSince(
    { quantity, price },
    typing ? `${action.lineId}:${action.kind}` : null,
  );
  useLeaveGuard(entered);

  const load = useCallback(async () => {
    try {
      setData(await api.projectContractors(projectId, isAdmin));
      setProblem(null);
    } catch (error) {
      setProblem(contractorErrorMsg(error));
    }
  }, [api, projectId, isAdmin]);

  useEffect(() => {
    void load();
  }, [load]);

  const availabilityOf = (line: ContractorLine) =>
    data?.availability.find((entry) => entry.workOrderItemId === line.workOrderItemId);

  /** Runs a write that answers the whole list; closes the open action on success. */
  const write = async (run: () => Promise<ProjectContractorsResponse>) => {
    setBusy(true);
    try {
      setData(await run());
      setProblem(null);
      setAction(null);
      setConfirmRegistration(null);
    } catch (error) {
      setProblem(contractorErrorMsg(error));
    } finally {
      setBusy(false);
    }
  };

  const startAction = (line: ContractorLine, kind: 'quantity' | 'price' | 'remove') => {
    setAction({ lineId: line.id, kind });
    setQuantity(line.quantity);
    setQuantityError(null);
    setPrice({ effectiveFrom: todayInCairo(), unitPrice: latestPrice(line)?.unitPrice ?? '' });
    setPriceErrors({});
  };

  const saveQuantity = (registration: ContractorRegistration, line: ContractorLine) => {
    const result = validateLineQuantity(quantity, line, availabilityOf(line));
    setQuantityError(result.ok ? null : result.error);
    if (result.ok) {
      void write(() =>
        api.updateLineQuantity(projectId, registration.id, line.id, result.quantity),
      );
    }
  };

  const savePrice = (registration: ContractorRegistration, line: ContractorLine) => {
    const result = validatePriceForm(price, line, availabilityOf(line));
    setPriceErrors(result.ok ? {} : result.errors);
    if (result.ok) {
      void write(() => api.addPrice(projectId, registration.id, line.id, result.payload));
    }
  };

  const lineCard = (registration: ContractorRegistration, line: ContractorLine) => {
    const current = latestPrice(line);
    const mine = action?.lineId === line.id ? action.kind : null;
    return (
      <View
        key={line.id}
        style={[styles.line, { borderColor: theme.border }]}
        testID={`line-${line.id}`}
      >
        <Text style={{ color: theme.text, fontWeight: '700' }}>
          <Text style={styles.ltr}>{line.code}</Text> · {line.description}
        </Text>
        <Text style={{ color: theme.muted }}>
          {t('contractors.line.scope')}: {line.scope ?? t('contractors.scope.whole')}
        </Text>
        {/* The unit on its own line, one fact per text (owner trial 2026-12-07). */}
        <Text style={{ color: theme.muted }}>
          {t('items.unit')}: {unitText(line.unit)}
        </Text>
        <View style={styles.row}>
          <Text style={{ color: theme.text }}>
            {t('contractors.line.quantity')}: {ltr(line.quantity)}
          </Text>
          <Text style={{ color: theme.text }}>
            {t('contractors.line.currentPrice')}: {ltr(money(current?.unitPrice ?? '0'))}
            {current ? ` (${t('contractors.line.since')} ${ltr(current.effectiveFrom)})` : ''}
          </Text>
        </View>
        {line.prices.length > 1 ? (
          <Text style={{ color: theme.muted }}>
            {t('contractors.line.history')}:{' '}
            {line.prices
              .map((entry) => `${ltr(entry.effectiveFrom)}: ${ltr(money(entry.unitPrice))}`)
              .join(' · ')}
          </Text>
        ) : null}
        {isAdmin && mine === null ? (
          <View style={styles.row}>
            <Button
              variant="outline"
              label={t('contractors.line.editQuantity')}
              onPress={() => startAction(line, 'quantity')}
              testID={`line-quantity-${line.id}`}
            />
            <Button
              variant="outline"
              label={t('contractors.line.addPrice')}
              onPress={() => startAction(line, 'price')}
              testID={`line-price-${line.id}`}
            />
            {registration.lines.length > 1 ? (
              <Button
                variant="outline"
                icon="close"
                label={t('contractors.line.remove')}
                onPress={() => startAction(line, 'remove')}
                testID={`line-remove-${line.id}`}
              />
            ) : null}
          </View>
        ) : null}
        {mine === 'quantity' ? (
          <View style={styles.form}>
            <TextField
              label={t('contractors.line.newQuantity', { code: line.code })}
              value={quantity}
              onChangeText={setQuantity}
              error={quantityError ? translateMsg(t, quantityError) : undefined}
              keyboardType="decimal-pad"
              ltr
              testID={`line-quantity-input-${line.id}`}
            />
            <View style={styles.row}>
              <Button
                grow
                icon="check"
                label={t('supervisorSites.save')}
                busy={busy}
                onPress={() => saveQuantity(registration, line)}
                testID={`line-quantity-save-${line.id}`}
              />
              <Button
                grow
                variant="outline"
                label={t('mobileFinance.cancel')}
                onPress={() => discard.guard(entered, () => setAction(null))}
                testID={`line-quantity-cancel-${line.id}`}
              />
            </View>
            <DiscardConfirm guard={discard} />
          </View>
        ) : null}
        {mine === 'price' ? (
          <View style={styles.form}>
            <DateField
              label={t('contractors.line.effectiveFrom', { code: line.code })}
              value={price.effectiveFrom}
              onChange={(effectiveFrom) => setPrice({ ...price, effectiveFrom })}
              error={
                priceErrors.effectiveFrom ? translateMsg(t, priceErrors.effectiveFrom) : undefined
              }
              testID={`line-price-date-${line.id}`}
            />
            <TextField
              label={t('contractors.line.newPrice', { code: line.code })}
              value={price.unitPrice}
              onChangeText={(unitPrice) => setPrice({ ...price, unitPrice })}
              error={priceErrors.unitPrice ? translateMsg(t, priceErrors.unitPrice) : undefined}
              keyboardType="decimal-pad"
              ltr
              testID={`line-price-input-${line.id}`}
            />
            <View style={styles.row}>
              <Button
                grow
                icon="check"
                label={t('supervisorSites.save')}
                busy={busy}
                onPress={() => savePrice(registration, line)}
                testID={`line-price-save-${line.id}`}
              />
              <Button
                grow
                variant="outline"
                label={t('mobileFinance.cancel')}
                onPress={() => discard.guard(entered, () => setAction(null))}
                testID={`line-price-cancel-${line.id}`}
              />
            </View>
            <DiscardConfirm guard={discard} />
          </View>
        ) : null}
        {mine === 'remove' ? (
          <View style={styles.form}>
            <Text style={{ color: theme.danger, fontWeight: '700' }}>
              {t('contractors.line.confirmRemove', { code: line.code })}
            </Text>
            <View style={styles.row}>
              <Button
                grow
                variant="danger"
                label={t('contractors.line.remove')}
                busy={busy}
                onPress={() =>
                  void write(() => api.removeLine(projectId, registration.id, line.id))
                }
                testID={`line-remove-yes-${line.id}`}
              />
              <Button
                grow
                variant="outline"
                label={t('mobileFinance.cancel')}
                onPress={() => setAction(null)}
              />
            </View>
          </View>
        ) : null}
      </View>
    );
  };

  const loadContractors = useCallback(async () => {
    try {
      setContractors((await api.listContractors()).items);
      setProblem(null);
    } catch (error) {
      setProblem(contractorErrorMsg(error));
    }
  }, [api]);

  const importingNew = importing?.kind === 'new';
  const lastRefresh = useRef(refreshKey);
  useEffect(() => {
    // Back from «إضافة مقاول جديد»: the list may have a new contractor.
    if (lastRefresh.current === refreshKey) return;
    lastRefresh.current = refreshKey;
    if (importingNew) void loadContractors();
  }, [refreshKey, importingNew, loadContractors]);

  const startImport = async (next: ImportTarget) => {
    setImporting(next);
    if (next.kind === 'new') {
      setTarget({ contractorId: '', registeredOn: todayInCairo() });
      setProblem(null);
      await loadContractors();
    }
  };

  if (importing && data) {
    const registered = new Set(data.registrations.map((entry) => entry.contractor.id));
    const chosen =
      importing.kind === 'append'
        ? ({ kind: 'append', registrationId: importing.registrationId } as const)
        : target.contractorId !== '' && /^\d{4}-\d{2}-\d{2}$/.test(target.registeredOn)
          ? ({ kind: 'new', ...target } as const)
          : null;
    const before =
      importing.kind === 'append' ? null : (
        <Card testID="import-target">
          <Text style={[styles.name, { color: theme.text }]}>
            {t('contractors.import.targetTitle')}
          </Text>
          <Text style={{ color: theme.muted }}>{t('contractors.import.explain')}</Text>
          {problem ? (
            <Text style={{ color: theme.danger, fontWeight: '700' }} testID="import-problem">
              {translateMsg(t, problem)}
            </Text>
          ) : null}
          {contractors.length === 0 && problem === null ? (
            <Text style={{ color: theme.muted }} testID="import-no-contractors">
              {t('contractors.register.noContractors')}
            </Text>
          ) : (
            <SelectField
              label={t('contractors.register.contractor')}
              value={target.contractorId}
              options={[
                { value: '', label: t('contractors.register.chooseContractor') },
                ...contractors.map((contractor) => {
                  const taken = registered.has(contractor.id);
                  return {
                    value: contractor.id,
                    label: taken
                      ? `${contractor.name} (${t('contractors.register.alreadyRegistered')})`
                      : contractor.name,
                    disabled: taken,
                  };
                }),
              ]}
              onChange={(contractorId) => setTarget({ ...target, contractorId })}
              testID="import-contractor"
            />
          )}
          {onAddContractor ? (
            <Button
              variant="ghost"
              icon="plus"
              label={t('contractors.register.createContractor')}
              onPress={onAddContractor}
              testID="import-add-contractor"
            />
          ) : null}
          <DateField
            label={t('contractors.register.date')}
            value={target.registeredOn}
            onChange={(registeredOn) => setTarget({ ...target, registeredOn })}
            testID="import-registered-on"
          />
          {chosen ? null : (
            <Text style={{ color: theme.muted }}>{t('contractors.validation.chooseTarget')}</Text>
          )}
        </Card>
      );
    return (
      <View style={styles.section} testID="project-contractors">
        <ImportWizard
          // A new target starts a new upload: the preview depends on it.
          key={JSON.stringify(chosen)}
          kind="contractor"
          title={
            importing.kind === 'append'
              ? t('contractors.import.titleAppend', { name: importing.name })
              : t('contractors.import.title')
          }
          before={before}
          ready={chosen !== null}
          pick={pick}
          preview={(file, options) =>
            chosen
              ? importApi.previewContractor(projectId, file, { ...options, target: chosen })
              : Promise.reject(new Error('no target'))
          }
          commit={(file, state) => {
            const payload = chosen ? buildContractorCommitPayload(state, chosen) : null;
            if (!payload) return null;
            return importApi.commitContractor(projectId, file, payload).then((next) => {
              setData(next);
              setImporting(null);
            });
          }}
          commitErrorText={(error) => translateMsg(t, contractorErrorMsg(error))}
          onCancel={() => setImporting(null)}
        />
      </View>
    );
  }

  return (
    <View style={styles.section} testID="project-contractors">
      <View style={styles.cardHead}>
        <Text style={[styles.title, { color: theme.text }]}>{t('contractors.section.title')}</Text>
        {isAdmin ? null : <Pill label={t('contractors.section.readOnly')} tone="neutral" />}
      </View>
      {isAdmin && data && data.workOrderId !== null ? (
        <Button
          variant="secondary"
          icon="upload"
          label={t('contractors.import.title')}
          disabled={busy}
          onPress={() => void startImport({ kind: 'new' })}
          testID="contractor-import-new"
        />
      ) : null}
      {problem ? (
        <Card testID="project-contractors-problem">
          <Text style={{ color: theme.danger, fontWeight: '700' }}>{translateMsg(t, problem)}</Text>
          <Button
            variant="outline"
            icon="refresh"
            label={t('mobileFinance.retry')}
            onPress={() => void load()}
          />
        </Card>
      ) : null}
      {data === null && problem === null ? (
        <Text style={{ color: theme.muted, textAlign: 'center' }}>…</Text>
      ) : null}
      {data && data.workOrderId === null ? (
        <Card>
          <Text style={{ color: theme.muted }}>{t('contractors.section.noWorkOrder')}</Text>
        </Card>
      ) : null}
      {data && data.workOrderId !== null && data.registrations.length === 0 ? (
        <Card>
          <Text style={{ color: theme.muted }}>{t('contractors.section.none')}</Text>
        </Card>
      ) : null}

      {data?.registrations.map((registration) => {
        const isOpen = open === registration.id;
        const name = registration.contractor.name;
        return (
          <Card key={registration.id} testID={`registration-${registration.id}`}>
            <Text style={[styles.name, { color: theme.text }]}>{name}</Text>
            <Text style={{ color: theme.muted }}>
              {t('contractors.section.registeredOn')}: {registration.registeredOn} ·{' '}
              {registration.contractor.contactName} ·{' '}
              <Text style={styles.ltr}>{registration.contractor.contactPhone}</Text>
            </Text>
            <Text style={{ color: theme.text, fontWeight: '700' }}>
              {t('contractors.section.total')}:{' '}
              <Text style={styles.ltr}>{money(registrationTotal(registration.lines))}</Text>{' '}
              {data.currency}
            </Text>
            <View style={styles.row}>
              <Button
                variant={isOpen ? 'primary' : 'secondary'}
                icon="list"
                label={t('contractors.section.lines', { name })}
                onPress={() => {
                  setOpen(isOpen ? null : registration.id);
                  setAction(null);
                }}
                testID={`registration-lines-${registration.id}`}
              />
              {isAdmin ? (
                <Button
                  variant="outline"
                  icon="upload"
                  label={t('contractors.import.titleAppend', { name })}
                  disabled={busy}
                  onPress={() =>
                    void startImport({ kind: 'append', registrationId: registration.id, name })
                  }
                  testID={`registration-import-${registration.id}`}
                />
              ) : null}
              {isAdmin ? (
                <Button
                  variant={accountsOf === registration.id ? 'primary' : 'secondary'}
                  icon="user"
                  label={t('contractorAccounts.title')}
                  onPress={() =>
                    setAccountsOf(accountsOf === registration.id ? null : registration.id)
                  }
                  testID={`registration-accounts-${registration.id}`}
                />
              ) : null}
            </View>
            {isOpen ? (
              registration.lines.length === 0 ? (
                <Text style={{ color: theme.muted }}>{t('contractors.section.noLines')}</Text>
              ) : (
                registration.lines.map((line) => lineCard(registration, line))
              )
            ) : null}
            {accountsOf === registration.id ? (
              <ContractorAccountsPanel
                projectId={projectId}
                registrationId={registration.id}
                contractorName={name}
                api={api}
              />
            ) : null}
            {isAdmin ? (
              confirmRegistration === registration.id ? (
                <View style={styles.form}>
                  <Text style={{ color: theme.danger, fontWeight: '700' }}>
                    {t('contractors.section.confirmRemoveRegistration', { name })}
                  </Text>
                  <View style={styles.row}>
                    <Button
                      grow
                      variant="danger"
                      label={t('contractors.section.removeRegistration')}
                      busy={busy}
                      onPress={() =>
                        void write(() => api.removeRegistration(projectId, registration.id))
                      }
                      testID={`registration-remove-yes-${registration.id}`}
                    />
                    <Button
                      grow
                      variant="outline"
                      label={t('mobileFinance.cancel')}
                      onPress={() => setConfirmRegistration(null)}
                    />
                  </View>
                </View>
              ) : (
                <Button
                  variant="ghost"
                  icon="close"
                  label={t('contractors.section.removeRegistration')}
                  onPress={() => setConfirmRegistration(registration.id)}
                  testID={`registration-remove-${registration.id}`}
                />
              )
            ) : null}
          </Card>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: spacing.md },
  title: { fontSize: typography.size.lg, fontWeight: '800' },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  cardHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  name: { fontSize: typography.size.lg, fontWeight: '800', flexShrink: 1 },
  ltr: ltrText,
  line: { borderTopWidth: 1, paddingTop: spacing.sm, gap: spacing.xs },
  form: { gap: spacing.sm },
});
