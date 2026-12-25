import { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { spacing, typography } from '@ftth/ui-tokens';
import type { MessageKey } from '@ftth/i18n';
import type { ContractorCertificate, ContractorCertificateOptionsResponse } from '@ftth/shared';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { Button } from '../../../shared/ui/Button';
import { Card, SectionTitle } from '../../../shared/ui/Card';
import { DateField } from '../../../shared/ui/DateField';
import { SelectField } from '../../../shared/ui/SelectField';
import { TextField } from '../../../shared/ui/TextField';
import { useTheme } from '../../../shared/ui/theme';
import type { FinanceApi } from '../api/finance-api';
import {
  EMPTY_CONTRACTOR_DRAFT,
  buildContractorScope,
  contractorOptionsWithStored,
  contractorScopeToDraft,
  openParts,
  toggled,
  type ContractorScopeDraft,
} from '../model/contractor';
import { contractorErrorKey } from '../model/files';
import { byElementOrder, cabinetKey, elementName, isIsoDate } from '../model/finance';
import { MessageCard } from './ProblemCard';
import { useGuardedLeave } from '../../../shared/ui/DiscardConfirm';

type Mode = 'create' | 'edit' | 'revise';

/**
 * The scope of a contractor certificate on the phone (ADR-074 part 2-B): the contractor (fixed
 * after creation), the sites, then whole cabinets and General elements with his open work. Planning
 * comes with its drawing on its own. A revision needs a reason; its issue date is optional.
 */
export function ContractorScopeScreen({
  projectId,
  certificateId,
  api,
  onBack,
  onSaved,
  onRegisterContractor,
  refreshKey = 0,
}: {
  projectId: string;
  certificateId?: string | undefined;
  api: FinanceApi;
  onBack: () => void;
  onSaved: (certificateId: string) => void;
  /** Opens where a contractor is registered on the project (its «فريق المشروع» contractors tab). */
  onRegisterContractor?: (() => void) | undefined;
  /** Changes when the screen comes back into view: the contractor list loads again. */
  refreshKey?: number;
}) {
  const { t, locale } = useI18n();
  const theme = useTheme();
  // Leaving with a form half typed asks first (owner trial 2026-12-21).
  const leave = useGuardedLeave();
  const [stored, setStored] = useState<ContractorCertificate | null>(null);
  const [contractorId, setContractorId] = useState<string | null>(null);
  // null while the list loads: «لا يوجد مقاولون» is said only once it is known (user test item 19).
  const [contractors, setContractors] = useState<{ id: string; name: string }[] | null>(null);
  const [options, setOptions] = useState<ContractorCertificateOptionsResponse | null>(null);
  const [draft, setDraft] = useState<ContractorScopeDraft>(EMPTY_CONTRACTOR_DRAFT);
  const [error, setError] = useState<MessageKey | null>(null);
  const [pickError, setPickError] = useState<'noSites' | 'nothingPicked' | 'noContractor' | null>(
    null,
  );
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState('');
  const [reasonMissing, setReasonMissing] = useState(false);
  const [issueDate, setIssueDate] = useState('');
  const [dateError, setDateError] = useState(false);

  const mode: Mode =
    certificateId === undefined ? 'create' : stored?.status === 'draft' ? 'edit' : 'revise';

  const loadStart = useCallback(async () => {
    try {
      if (certificateId) {
        const certificate = await api.getContractorCertificate(projectId, certificateId);
        setStored(certificate);
        setContractorId(certificate.contractorId);
        const offered = await api.contractorOptions(projectId, certificate.contractorId);
        setContractors(offered.contractors);
        setOptions(contractorOptionsWithStored(offered, certificate.scope));
        setDraft(contractorScopeToDraft(certificate.scope));
      } else {
        setContractors((await api.contractorOptions(projectId, null)).contractors);
      }
      setError(null);
    } catch (failure) {
      setError(contractorErrorKey(failure));
    }
  }, [api, certificateId, projectId, refreshKey]);

  useEffect(() => {
    void loadStart();
  }, [loadStart]);

  const pickContractor = async (id: string) => {
    setContractorId(id);
    setPickError(null);
    setOptions(null);
    setDraft(EMPTY_CONTRACTOR_DRAFT);
    try {
      setOptions(await api.contractorOptions(projectId, id));
      setError(null);
    } catch (failure) {
      setError(contractorErrorKey(failure));
    }
  };

  const save = async () => {
    if (!contractorId) {
      setPickError('noContractor');
      return;
    }
    if (!options) return;
    const result = buildContractorScope(options, draft, stored?.scope ?? null);
    if (!result.ok) {
      setPickError(result.error);
      return;
    }
    if (mode === 'revise') {
      const missing = reason.trim() === '';
      const badDate = issueDate.trim() !== '' && !isIsoDate(issueDate);
      setReasonMissing(missing);
      setDateError(badDate);
      if (missing || badDate) return;
    }
    setBusy(true);
    try {
      let saved: ContractorCertificate;
      if (mode === 'create') {
        saved = await api.createContractorCertificate(projectId, contractorId, result.scope);
      } else if (mode === 'edit' && stored) {
        saved = await api.updateContractorScope(projectId, stored.id, result.scope, stored.version);
      } else if (stored) {
        saved = await api.reviseContractorCertificate(projectId, stored.id, {
          scope: result.scope,
          issueDate: issueDate.trim() === '' ? undefined : issueDate.trim(),
          reason: reason.trim(),
          expectedVersion: stored.version,
        });
      } else {
        return;
      }
      onSaved(saved.id);
    } catch (failure) {
      setError(contractorErrorKey(failure));
    } finally {
      setBusy(false);
    }
  };

  const title =
    mode === 'create'
      ? t('contractorCertificates.picker.createTitle')
      : mode === 'edit'
        ? t('contractorCertificates.picker.editTitle')
        : t('contractorCertificates.picker.reviseTitle');
  const labels = {
    civil: t('contractorCertificates.picker.openCivil'),
    installation: t('contractorCertificates.picker.openInstallation'),
    planning: t('contractorCertificates.picker.openPlanning'),
  };
  const openText = (open: {
    civilOpen: boolean;
    installationOpen: boolean;
    planningOpen: boolean;
  }) => {
    const parts = openParts(open, labels);
    return parts
      ? t('contractorCertificates.picker.openWork', { parts })
      : t('contractorCertificates.picker.noOpenWork');
  };

  return (
    <ScrollView style={{ backgroundColor: theme.canvas }} contentContainerStyle={styles.content}>
      <View style={styles.header}>
        <Button
          variant="ghost"
          icon="chevronBack"
          label={t('mobileFinance.back')}
          onPress={() => leave(onBack)}
        />
        <Text style={[styles.title, { color: theme.text }]}>{title}</Text>
        <Text style={{ color: theme.muted }}>
          {t('contractorCertificates.picker.planningNote')}
        </Text>
      </View>

      {error ? <MessageCard messageKey={error} /> : null}

      <Card>
        {/* A new one: the list itself is labelled «المقاول», once (user test item 18). */}
        {mode === 'create' ? null : (
          <SectionTitle>{t('contractorCertificates.picker.contractor')}</SectionTitle>
        )}
        {mode === 'create' ? (
          <>
            {contractors === null && error === null ? (
              <Text style={{ color: theme.muted }} testID="contractor-loading">
                {t('contractorCertificates.picker.loadingContractors')}
              </Text>
            ) : null}
            {contractors?.length === 0 && error === null ? (
              <Text style={{ color: theme.muted }} testID="contractor-none">
                {t('contractorCertificates.picker.noContractors')}
              </Text>
            ) : null}
            {contractors && contractors.length > 0 ? (
              <SelectField
                label={t('contractorCertificates.picker.contractor')}
                value={contractorId ?? ''}
                options={[
                  { value: '', label: t('contractorCertificates.picker.contractorPick') },
                  ...contractors.map((contractor) => ({
                    value: contractor.id,
                    label: contractor.name,
                  })),
                ]}
                onChange={(id) => {
                  if (id !== '') void pickContractor(id);
                }}
                testID="contractor-pick"
              />
            ) : null}
            {onRegisterContractor ? (
              <Button
                variant="ghost"
                icon="plus"
                label={t('contractors.import.title')}
                onPress={onRegisterContractor}
                testID="contractor-register"
              />
            ) : null}
            {contractorId === null && contractors && contractors.length > 0 ? (
              <Text style={{ color: theme.muted }}>
                {t('contractorCertificates.picker.contractorFirst')}
              </Text>
            ) : null}
          </>
        ) : (
          <>
            <Text style={{ color: theme.text, fontWeight: '800' }}>
              {stored?.header.contractorName ?? '…'}
            </Text>
            <Text style={{ color: theme.muted }}>
              {t('contractorCertificates.picker.contractorFixed')}
            </Text>
          </>
        )}
      </Card>

      {contractorId !== null && options === null && error === null ? (
        <Text style={{ color: theme.muted, textAlign: 'center' }}>
          {t('contractorCertificates.picker.loadingOptions')}
        </Text>
      ) : null}

      {options ? (
        <>
          <Card>
            <SectionTitle>{t('contractorCertificates.picker.sites')}</SectionTitle>
            <View style={styles.row}>
              {options.sites.map((site) => (
                <Button
                  key={site.id}
                  variant={draft.siteIds.includes(site.id) ? 'primary' : 'outline'}
                  icon={draft.siteIds.includes(site.id) ? 'check' : undefined}
                  label={site.name}
                  onPress={() => {
                    setPickError(null);
                    setDraft((current) => ({
                      ...current,
                      siteIds: toggled(current.siteIds, site.id),
                    }));
                  }}
                  testID={`contractor-site-${site.id}`}
                />
              ))}
            </View>
          </Card>
          {options.sites
            .filter((site) => draft.siteIds.includes(site.id))
            .map((site) => {
              const cabinets = options.cabinets.filter((c) => c.siteId === site.id);
              const elements = options.mainElements
                .filter((e) => e.siteId === site.id)
                .sort(byElementOrder);
              return (
                <Card key={site.id}>
                  <Text style={[styles.site, { color: theme.text }]}>{site.name}</Text>
                  <SectionTitle>{t('contractorCertificates.picker.cabinets')}</SectionTitle>
                  {cabinets.length === 0 ? (
                    <Text style={{ color: theme.muted }}>
                      {t('contractorCertificates.picker.noCabinets')}
                    </Text>
                  ) : null}
                  {cabinets.map((cabinet) => {
                    const key = cabinetKey(cabinet.siteId, cabinet.cabinetName);
                    const picked = draft.cabinets.includes(key);
                    return (
                      <Pick
                        key={key}
                        name={cabinet.cabinetName}
                        note={openText(cabinet)}
                        picked={picked}
                        onPress={() => {
                          setPickError(null);
                          setDraft((current) => ({
                            ...current,
                            cabinets: toggled(current.cabinets, key),
                          }));
                        }}
                        testID={`contractor-cabinet-${cabinet.cabinetName}`}
                      />
                    );
                  })}
                  <SectionTitle>{t('contractorCertificates.picker.elements')}</SectionTitle>
                  {elements.length === 0 ? (
                    <Text style={{ color: theme.muted }}>
                      {t('contractorCertificates.picker.noElements')}
                    </Text>
                  ) : null}
                  {elements.map((element) => (
                    <Pick
                      key={element.featureId}
                      name={elementName(element, locale)}
                      note={openText(element)}
                      picked={draft.elements.includes(element.featureId)}
                      onPress={() => {
                        setPickError(null);
                        setDraft((current) => ({
                          ...current,
                          elements: toggled(current.elements, element.featureId),
                        }));
                      }}
                      testID={`contractor-element-${element.featureId}`}
                    />
                  ))}
                </Card>
              );
            })}
        </>
      ) : null}

      {mode === 'revise' ? (
        <Card testID="contractor-revise-fields">
          <TextField
            label={t('contractorCertificates.revise.reason')}
            value={reason}
            onChangeText={(text) => {
              setReason(text);
              setReasonMissing(false);
            }}
            error={reasonMissing ? t('mobileFinance.reasonRequired') : undefined}
            testID="contractor-reason"
          />
          <DateField
            label={t('contractorCertificates.revise.issueDate')}
            value={issueDate}
            onChange={(text) => {
              setIssueDate(text);
              setDateError(false);
            }}
            error={dateError ? t('mobileFinance.dateInvalid') : undefined}
            testID="contractor-revise-date"
          />
        </Card>
      ) : null}

      {pickError ? (
        <Text style={{ color: theme.danger, fontWeight: '700' }} testID="contractor-pick-error">
          {t(`contractorCertificates.picker.${pickError}`)}
        </Text>
      ) : null}
      <Button
        icon="check"
        label={mode === 'revise' ? t('mobileFinance.saveRevision') : t('mobileFinance.saveDraft')}
        busy={busy}
        onPress={() => void save()}
        testID="contractor-save"
      />
    </ScrollView>
  );
}

function Pick({
  name,
  note,
  picked,
  onPress,
  testID,
}: {
  name: string;
  note: string;
  picked: boolean;
  onPress: () => void;
  testID: string;
}) {
  const theme = useTheme();
  return (
    <View style={[styles.pick, { borderColor: theme.border }]}>
      <Button
        variant={picked ? 'secondary' : 'outline'}
        icon={picked ? 'check' : undefined}
        label={name}
        onPress={onPress}
        testID={testID}
      />
      <Text style={{ color: theme.muted }}>{note}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxl },
  header: { gap: spacing.xs },
  title: { fontSize: typography.size.xl, fontWeight: '800' },
  site: { fontSize: typography.size.lg, fontWeight: '800' },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  pick: { borderTopWidth: 1, paddingTop: spacing.sm, gap: spacing.xs },
});
