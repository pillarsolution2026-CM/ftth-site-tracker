import { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { spacing, typography } from '@ftth/ui-tokens';
import { CERTIFICATE_PARTS, type CertificateOptionsResponse } from '@ftth/shared';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { Button } from '../../../shared/ui/Button';
import { Card, SectionTitle } from '../../../shared/ui/Card';
import { useTheme } from '../../../shared/ui/theme';
import type { FinanceApi } from '../api/finance-api';
import {
  EMPTY_SCOPE_DRAFT,
  buildScope,
  cabinetKey,
  elementName,
  financeProblemOf,
  partAvailable,
  type FinanceProblem,
  type PartChoice,
  type ScopeDraft,
} from '../model/finance';
import { ProblemCard } from './ProblemCard';

/**
 * «مستخلص جديد» on the phone (ADR-074 part 2): pick the sites, then the Secondary cabinets and
 * General elements with their part; the draft is saved and opened. Planning comes with its drawing
 * on its own (ADR-063); adding client cuts back stays on the web.
 */
export function NewCertificateScreen({
  projectId,
  api,
  onBack,
  onCreated,
}: {
  projectId: string;
  api: FinanceApi;
  onBack: () => void;
  onCreated: (certificateId: string) => void;
}) {
  const { t } = useI18n();
  const theme = useTheme();
  const [options, setOptions] = useState<CertificateOptionsResponse | null>(null);
  const [draft, setDraft] = useState<ScopeDraft>(EMPTY_SCOPE_DRAFT);
  const [problem, setProblem] = useState<FinanceProblem | null>(null);
  const [pickError, setPickError] = useState<'noSites' | 'nothingPicked' | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setOptions(await api.options(projectId));
      setProblem(null);
    } catch (error) {
      setProblem(financeProblemOf(error));
    }
  }, [api, projectId]);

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
    const result = buildScope(options, draft);
    if (!result.ok) {
      setPickError(result.error);
      return;
    }
    setBusy(true);
    try {
      const created = await api.create(projectId, result.scope);
      onCreated(created.id);
    } catch (error) {
      setProblem(financeProblemOf(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView style={{ backgroundColor: theme.canvas }} contentContainerStyle={styles.content}>
      <View style={styles.header}>
        <Button
          variant="ghost"
          icon="chevronBack"
          label={t('certificates.backToList')}
          onPress={onBack}
        />
        <Text style={[styles.title, { color: theme.text }]}>
          {t('certificates.picker.createTitle')}
        </Text>
        <Text style={{ color: theme.muted }}>{t('certificates.picker.planningNote')}</Text>
        <Text style={{ color: theme.muted }}>{t('mobileFinance.cutsOnWeb')}</Text>
      </View>

      {problem ? <ProblemCard problem={problem} onRetry={() => void load()} /> : null}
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
              const elements = options.mainElements.filter((e) => e.siteId === site.id);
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
                      name={elementName(element, t)}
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

          {pickError ? (
            <Text style={{ color: theme.danger, fontWeight: '700' }} testID="picker-error">
              {t(`certificates.picker.${pickError}`)}
            </Text>
          ) : null}
          <Button
            icon="check"
            label={t('mobileFinance.saveDraft')}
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
