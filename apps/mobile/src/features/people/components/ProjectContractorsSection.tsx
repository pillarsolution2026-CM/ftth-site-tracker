import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { spacing, typography } from '@ftth/ui-tokens';
import {
  roundForDisplay,
  type ContractorLine,
  type ContractorRegistration,
  type ProjectContractorsResponse,
} from '@ftth/shared';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { Button } from '../../../shared/ui/Button';
import { Card, Pill } from '../../../shared/ui/Card';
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
import { ContractorAccountsPanel } from './ContractorAccountsPanel';

type LineAction = { lineId: string; kind: 'quantity' | 'price' | 'remove' } | null;

const money = (value: string) => roundForDisplay(value, 2);

/**
 * The contractors registered on the project's work order (ADR-036, ADR-074 part 3-B). A platform
 * admin edits a line's quantity, adds a dated price, removes a line or a registration, and manages
 * the contractor's login accounts; a PM only reads. Registering a contractor and uploading his
 * lines need the Excel sheet: on the web until the phone can pick a file (part 5).
 */
export function ProjectContractorsSection({
  projectId,
  isAdmin,
  api,
}: {
  projectId: string;
  isAdmin: boolean;
  api: ContractorsApi;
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
        <Text style={{ color: theme.text }}>
          {t('contractors.line.quantity')}: <Text style={styles.ltr}>{line.quantity}</Text>{' '}
          {line.unit} · {t('contractors.line.currentPrice')}:{' '}
          <Text style={styles.ltr}>{money(current?.unitPrice ?? '0')}</Text>
          {current ? ` (${t('contractors.line.since')} ${current.effectiveFrom})` : ''}
        </Text>
        {line.prices.length > 1 ? (
          <Text style={{ color: theme.muted }}>
            {t('contractors.line.history')}:{' '}
            {line.prices
              .map((entry) => `${entry.effectiveFrom}: ${money(entry.unitPrice)}`)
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
                onPress={() => setAction(null)}
              />
            </View>
          </View>
        ) : null}
        {mine === 'price' ? (
          <View style={styles.form}>
            <TextField
              label={t('contractors.line.effectiveFrom', { code: line.code })}
              value={price.effectiveFrom}
              onChangeText={(effectiveFrom) => setPrice({ ...price, effectiveFrom })}
              error={
                priceErrors.effectiveFrom ? translateMsg(t, priceErrors.effectiveFrom) : undefined
              }
              ltr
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
                onPress={() => setAction(null)}
              />
            </View>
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

  return (
    <View style={styles.section} testID="project-contractors">
      <View style={styles.cardHead}>
        <Text style={[styles.title, { color: theme.text }]}>{t('contractors.section.title')}</Text>
        {isAdmin ? null : <Pill label={t('contractors.section.readOnly')} tone="neutral" />}
      </View>
      {isAdmin ? (
        <Text style={{ color: theme.muted }}>{t('mobilePeople.registerOnWeb')}</Text>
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
  ltr: { writingDirection: 'ltr' },
  line: { borderTopWidth: 1, paddingTop: spacing.sm, gap: spacing.xs },
  form: { gap: spacing.sm },
});
