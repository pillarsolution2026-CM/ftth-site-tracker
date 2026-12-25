import { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { spacing, typography } from '@ftth/ui-tokens';
import { CERTIFICATE_PARTS, type Certificate, type CertificateOptionsResponse } from '@ftth/shared';
import { ltr } from '@ftth/i18n';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { Button } from '../../../shared/ui/Button';
import { Card, SectionTitle } from '../../../shared/ui/Card';
import { DateField } from '../../../shared/ui/DateField';
import { TextField } from '../../../shared/ui/TextField';
import { useTheme } from '../../../shared/ui/theme';
import { unitText } from '../../../shared/model/unit-text';
import type { FinanceApi } from '../api/finance-api';
import {
  EMPTY_SCOPE_DRAFT,
  buildScope,
  cabinetKey,
  byElementOrder,
  elementName,
  financeProblemOf,
  isIsoDate,
  optionsWithStored,
  partAvailable,
  scopeToDraft,
  type CutError,
  type FinanceProblem,
  type PartChoice,
  type ScopeDraft,
} from '../model/finance';
import { ProblemCard } from './ProblemCard';
import { useGuardedLeave } from '../../../shared/ui/DiscardConfirm';

type Mode = 'create' | 'edit' | 'revise';

/**
 * The scope of a client certificate on the phone (ADR-074 part 2): «مستخلص جديد», a draft's
 * «تعديل المحتوى», or an issued certificate's «تعديل» (a new version under the same number, with a
 * reason). Sites, then the Secondary cabinets and General elements with their part, and client
 * cuts added back. Planning comes with its drawing on its own (ADR-063).
 */
export function NewCertificateScreen({
  projectId,
  certificateId,
  api,
  onBack,
  onCreated,
}: {
  projectId: string;
  /** Set to edit a draft or revise an issued certificate; absent for a new one. */
  certificateId?: string | undefined;
  api: FinanceApi;
  onBack: () => void;
  /** The saved certificate (new draft, edited draft or new version). */
  onCreated: (certificateId: string) => void;
}) {
  const { t, locale } = useI18n();
  const theme = useTheme();
  // Leaving with a form half typed asks first (owner trial 2026-12-21).
  const leave = useGuardedLeave();
  const [stored, setStored] = useState<Certificate | null>(null);
  const [options, setOptions] = useState<CertificateOptionsResponse | null>(null);
  const [draft, setDraft] = useState<ScopeDraft>(EMPTY_SCOPE_DRAFT);
  const [problem, setProblem] = useState<FinanceProblem | null>(null);
  const [pickError, setPickError] = useState<'noSites' | 'nothingPicked' | null>(null);
  const [cutErrors, setCutErrors] = useState<Record<string, CutError>>({});
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState('');
  const [reasonMissing, setReasonMissing] = useState(false);
  const [issueDate, setIssueDate] = useState('');
  const [dateError, setDateError] = useState(false);
  const [confirmNoPlanning, setConfirmNoPlanning] = useState(false);
  const [askPlanning, setAskPlanning] = useState(false);

  const mode: Mode =
    certificateId === undefined ? 'create' : stored?.status === 'draft' ? 'edit' : 'revise';

  const load = useCallback(async () => {
    try {
      const offered = await api.options(projectId);
      if (certificateId) {
        const certificate = await api.getCertificate(projectId, certificateId);
        setStored(certificate);
        setOptions(optionsWithStored(offered, certificate));
        setDraft(scopeToDraft(certificate.scope));
        setAskPlanning(certificate.checks.planningMissing.length > 0);
      } else {
        setOptions(offered);
      }
      setProblem(null);
    } catch (error) {
      setProblem(financeProblemOf(error));
    }
  }, [api, certificateId, projectId]);

  useEffect(() => {
    void load();
  }, [load]);

  const toggleSite = (siteId: string) => {
    setPickError(null);
    setDraft((current) => ({
      ...current,
      siteIds: current.siteIds.includes(siteId)
        ? current.siteIds.filter((id) => id !== siteId)
        : [...current.siteIds, siteId],
    }));
  };

  const save = async () => {
    if (!options) return;
    const result = buildScope(options, draft, stored?.scope ?? null);
    if (!result.ok) {
      setPickError(result.error);
      setCutErrors(result.cuts);
      return;
    }
    setCutErrors({});
    if (mode === 'revise') {
      const missing = reason.trim() === '';
      const badDate = issueDate.trim() !== '' && !isIsoDate(issueDate);
      setReasonMissing(missing);
      setDateError(badDate);
      if (missing || badDate) return;
    }
    setBusy(true);
    try {
      let saved: Certificate;
      if (mode === 'create') {
        saved = await api.create(projectId, result.scope);
      } else if (mode === 'edit' && stored) {
        saved = await api.updateScope(projectId, stored.id, result.scope, stored.version);
      } else if (stored) {
        saved = await api.revise(projectId, stored.id, {
          scope: result.scope,
          issueDate: issueDate.trim() === '' ? undefined : issueDate.trim(),
          confirmNoPlanning,
          reason: reason.trim(),
          expectedVersion: stored.version,
        });
      } else {
        return;
      }
      onCreated(saved.id);
    } catch (error) {
      const found = financeProblemOf(error);
      setProblem(found);
      if (found.kind === 'conflict' && found.reason === 'PLANNING_MISSING') setAskPlanning(true);
    } finally {
      setBusy(false);
    }
  };

  const title =
    mode === 'create'
      ? t('certificates.picker.createTitle')
      : mode === 'edit'
        ? t('certificates.picker.editTitle')
        : t('certificates.picker.reviseTitle');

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
        <Text style={{ color: theme.muted }}>{t('certificates.picker.planningNote')}</Text>
      </View>

      {problem ? <ProblemCard problem={problem} /> : null}
      {options === null && problem === null ? (
        <Text style={{ color: theme.muted, textAlign: 'center' }}>…</Text>
      ) : null}

      {options ? (
        <>
          {options.vatPercent === null ? (
            <Card>
              <Text style={{ color: theme.warning, fontWeight: '700' }}>
                {t('certificates.checks.vatMissing')}
              </Text>
            </Card>
          ) : null}
          <Card>
            <SectionTitle>{t('certificates.picker.sites')}</SectionTitle>
            <View style={styles.row}>
              {options.sites.map((site) => (
                <Button
                  key={site.id}
                  variant={draft.siteIds.includes(site.id) ? 'primary' : 'outline'}
                  icon={draft.siteIds.includes(site.id) ? 'check' : undefined}
                  label={site.name}
                  onPress={() => toggleSite(site.id)}
                  testID={`picker-site-${site.id}`}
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
                <Card key={site.id} testID={`picker-site-card-${site.id}`}>
                  <Text style={[styles.site, { color: theme.text }]}>{site.name}</Text>
                  <SectionTitle>{t('certificates.picker.cabinets')}</SectionTitle>
                  {cabinets.length === 0 ? (
                    <Text style={{ color: theme.muted }}>
                      {t('certificates.picker.noCabinets')}
                    </Text>
                  ) : null}
                  {cabinets.map((cabinet) => {
                    const key = cabinetKey(cabinet.siteId, cabinet.cabinetName);
                    return (
                      <PartRow
                        key={key}
                        name={cabinet.cabinetName}
                        open={cabinet}
                        value={draft.cabinets[key] ?? ''}
                        onChange={(part) => {
                          setPickError(null);
                          setDraft((current) => ({
                            ...current,
                            cabinets: { ...current.cabinets, [key]: part },
                          }));
                        }}
                        testID={`picker-cabinet-${cabinet.cabinetName}`}
                      />
                    );
                  })}
                  <SectionTitle>{t('certificates.picker.elements')}</SectionTitle>
                  {elements.length === 0 ? (
                    <Text style={{ color: theme.muted }}>
                      {t('certificates.picker.noElements')}
                    </Text>
                  ) : null}
                  {elements.map((element) => (
                    <PartRow
                      key={element.featureId}
                      name={elementName(element, locale)}
                      open={element}
                      value={draft.elements[element.featureId] ?? ''}
                      onChange={(part) => {
                        setPickError(null);
                        setDraft((current) => ({
                          ...current,
                          elements: { ...current.elements, [element.featureId]: part },
                        }));
                      }}
                      testID={`picker-element-${element.featureId}`}
                    />
                  ))}
                </Card>
              );
            })}

          <Card>
            <SectionTitle>{t('certificates.picker.cuts')}</SectionTitle>
            {options.clientCuts.length === 0 ? (
              <Text style={{ color: theme.muted }}>{t('certificates.picker.noCuts')}</Text>
            ) : null}
            {options.clientCuts.map((cut) => {
              const problemKey = cutErrors[cut.workOrderItemId];
              return (
                <TextField
                  key={cut.workOrderItemId}
                  label={`${ltr(cut.code)} — ${cut.description}\n${t('certificates.picker.cutOpen')}: ${ltr(cut.open)} · ${t('items.unit')}: ${unitText(cut.unit)}`}
                  value={draft.cuts[cut.workOrderItemId] ?? ''}
                  onChangeText={(text) => {
                    setPickError(null);
                    setDraft((current) => ({
                      ...current,
                      cuts: { ...current.cuts, [cut.workOrderItemId]: text },
                    }));
                  }}
                  keyboardType="decimal-pad"
                  ltr
                  error={problemKey ? t(`certificates.picker.${problemKey}`) : undefined}
                  testID={`picker-cut-${cut.code}`}
                />
              );
            })}
          </Card>

          {mode === 'revise' ? (
            <Card testID="picker-revise">
              <TextField
                label={t('certificates.revise.reason')}
                value={reason}
                onChangeText={(text) => {
                  setReason(text);
                  setReasonMissing(false);
                }}
                error={reasonMissing ? t('mobileFinance.reasonRequired') : undefined}
                testID="picker-reason"
              />
              <DateField
                label={t('mobileFinance.reviseIssueDate')}
                value={issueDate}
                onChange={(text) => {
                  setIssueDate(text);
                  setDateError(false);
                }}
                error={dateError ? t('mobileFinance.dateInvalid') : undefined}
                testID="picker-issue-date"
              />
            </Card>
          ) : null}
          {mode === 'revise' && askPlanning ? (
            <Button
              variant={confirmNoPlanning ? 'secondary' : 'outline'}
              icon={confirmNoPlanning ? 'checkCircle' : undefined}
              label={t('certificates.checks.confirmNoPlanning')}
              onPress={() => setConfirmNoPlanning((value) => !value)}
              testID="picker-confirm-no-planning"
            />
          ) : null}

          {pickError ? (
            <Text style={{ color: theme.danger, fontWeight: '700' }} testID="picker-error">
              {t(`certificates.picker.${pickError}`)}
            </Text>
          ) : null}
          <Button
            icon="check"
            label={
              mode === 'revise' ? t('mobileFinance.saveRevision') : t('mobileFinance.saveDraft')
            }
            busy={busy}
            onPress={() => void save()}
            testID="picker-save"
          />
        </>
      ) : null}
    </ScrollView>
  );
}

function PartRow({
  name,
  open,
  value,
  onChange,
  testID,
}: {
  name: string;
  open: { civilOpen: boolean; installationOpen: boolean };
  value: PartChoice;
  onChange: (part: PartChoice) => void;
  testID: string;
}) {
  const { t } = useI18n();
  const theme = useTheme();
  const choices: PartChoice[] = ['', ...CERTIFICATE_PARTS];
  return (
    <View style={[styles.partRow, { borderColor: theme.border }]} testID={testID}>
      <Text style={{ color: theme.text, fontWeight: '700' }}>{name}</Text>
      <View style={styles.row}>
        {choices.map((part) => (
          <Button
            key={part || 'none'}
            variant={value === part ? 'secondary' : 'outline'}
            label={
              part === '' ? t('certificates.picker.partNone') : t(`certificates.parts.${part}`)
            }
            disabled={part !== '' && !partAvailable(open, part)}
            onPress={() => onChange(part)}
            testID={`${testID}-${part || 'none'}`}
          />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxl },
  header: { gap: spacing.xs },
  title: { fontSize: typography.size.xl, fontWeight: '800' },
  site: { fontSize: typography.size.lg, fontWeight: '800' },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  partRow: { borderTopWidth: 1, paddingTop: spacing.sm, gap: spacing.xs },
});
