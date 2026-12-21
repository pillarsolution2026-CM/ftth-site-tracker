import { useCallback, useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { spacing, typography } from '@ftth/ui-tokens';
import { LOCALES, type MessageKey } from '@ftth/i18n';
import type { ContractSummary, Project } from '@ftth/shared';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { Button } from '../../../shared/ui/Button';
import {
  DiscardConfirm,
  useDiscardGuard,
  useEditedSince,
  useLeaveGuard,
} from '../../../shared/ui/DiscardConfirm';
import { Card } from '../../../shared/ui/Card';
import { SelectField } from '../../../shared/ui/SelectField';
import { TextField } from '../../../shared/ui/TextField';
import { useTheme } from '../../../shared/ui/theme';
import { ltrText } from '../../../shared/ui/ltr-text';
import { MessageCard } from '../../finance/components/ProblemCard';
import type { WorkOrdersApi } from '../api/work-orders-api';
import {
  initialProjectForm,
  validateProjectForm,
  type ProjectField,
  type ProjectFormErrors,
  type ProjectFormValues,
} from '../model/projects';
import { workOrderProblemOf } from '../model/work-orders';

/**
 * «كل المشاريع» in «الإدارة» (ADR-075), platform admin only: every project with its contract, and
 * the web's new-project form (name, contract, EPSG, language). A new project opens its work order.
 */
export function ProjectsSection({
  api,
  onOpenWorkOrder,
  refreshKey = 0,
}: {
  api: Pick<WorkOrdersApi, 'listProjects' | 'listContracts' | 'createProject'>;
  onOpenWorkOrder: (projectId: string) => void;
  /** Changes when the screen comes back into view (useReturnCount): the list loads again. */
  refreshKey?: number;
}) {
  const { t } = useI18n();
  const theme = useTheme();
  const [projects, setProjects] = useState<Project[]>([]);
  const [contracts, setContracts] = useState<ContractSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [problem, setProblem] = useState<MessageKey | null>(null);
  const [creating, setCreating] = useState(false);
  const [edited, setEdited] = useState<ProjectFormValues | null>(null);
  const [errors, setErrors] = useState<ProjectFormErrors>({});
  const [saving, setSaving] = useState(false);
  const [saveProblem, setSaveProblem] = useState<MessageKey | null>(null);
  // Something typed is asked about before it is dropped (owner trial 2026-12-21).
  const discard = useDiscardGuard();
  const entered = useEditedSince(edited, creating);
  useLeaveGuard(entered);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [projectList, contractList] = await Promise.all([
        api.listProjects(),
        api.listContracts(),
      ]);
      setProjects(projectList.items);
      setContracts(contractList.items);
      setProblem(null);
    } catch (error) {
      setProblem(workOrderProblemOf(error).key);
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  const values = useMemo(() => edited ?? initialProjectForm(projects), [edited, projects]);
  const set = (field: ProjectField) => (value: string) => {
    setEdited({ ...values, [field]: value });
    setErrors((current) => ({ ...current, [field]: undefined }));
  };
  const contractNumber = (project: Project) =>
    contracts.find((contract) => contract.id === project.contractId)?.number ?? null;

  const create = async () => {
    const result = validateProjectForm(values);
    setErrors(result.ok ? {} : result.errors);
    if (!result.ok) return;
    setSaving(true);
    setSaveProblem(null);
    try {
      const created = await api.createProject(result.payload);
      setCreating(false);
      setEdited(null);
      onOpenWorkOrder(created.id);
    } catch (error) {
      setSaveProblem(workOrderProblemOf(error).key);
    } finally {
      setSaving(false);
    }
  };

  const err = (field: ProjectField) => (errors[field] ? t(errors[field]) : undefined);

  return (
    <View style={styles.section} testID="projects-section">
      <Text style={[styles.title, { color: theme.text }]}>{t('admin.allProjects')}</Text>
      {creating ? (
        <Card testID="project-form">
          <Text style={[styles.title, { color: theme.text }]}>{t('admin.project.new')}</Text>
          <TextField
            label={t('admin.project.name')}
            value={values.name}
            onChangeText={set('name')}
            error={err('name')}
            testID="project-name"
          />
          <SelectField
            label={t('admin.project.contract')}
            value={values.contractId}
            options={[
              { value: '', label: t('admin.project.chooseContract') },
              ...contracts.map((contract) => ({
                value: contract.id,
                label: t('admin.project.contractOption', {
                  number: contract.number,
                  name: contract.name,
                  client: contract.client,
                  currency: contract.currency,
                }),
              })),
            ]}
            onChange={set('contractId')}
            error={err('contractId')}
            testID="project-contract"
          />
          {contracts.length === 0 ? (
            <Text style={{ color: theme.muted }}>{t('admin.project.noContracts')}</Text>
          ) : null}
          <TextField
            label={t('admin.project.crs')}
            value={values.crsEpsg}
            onChangeText={set('crsEpsg')}
            error={err('crsEpsg')}
            keyboardType="number-pad"
            ltr
            testID="project-crs"
          />
          <Text style={{ color: theme.muted }}>{t('admin.project.crsHint')}</Text>
          <SelectField
            label={t('admin.project.locale')}
            value={values.locale}
            options={LOCALES.map((locale) => ({
              value: locale,
              label: t(`admin.locales.${locale}`),
            }))}
            onChange={set('locale')}
            error={err('locale')}
            testID="project-locale"
          />
          {saveProblem ? (
            <Text style={{ color: theme.danger, fontWeight: '700' }} testID="project-problem">
              {t(saveProblem)}
            </Text>
          ) : null}
          <View style={styles.row}>
            <Button
              grow
              icon="check"
              label={t('admin.project.create')}
              busy={saving}
              disabled={saving || loading}
              onPress={() => void create()}
              testID="project-save"
            />
            <Button
              grow
              variant="outline"
              label={t('mobileFinance.cancel')}
              onPress={() => discard.guard(entered, () => setCreating(false))}
              testID="project-cancel"
            />
          </View>
          <DiscardConfirm guard={discard} />
        </Card>
      ) : (
        <Button
          icon="plus"
          label={t('admin.project.new')}
          onPress={() => setCreating(true)}
          testID="project-new"
        />
      )}
      {problem ? (
        <MessageCard
          messageKey={problem}
          onRetry={projects.length === 0 ? () => void load() : undefined}
        />
      ) : null}
      {loading && projects.length === 0 ? (
        <Text style={{ color: theme.muted, textAlign: 'center' }}>…</Text>
      ) : null}
      {!loading && projects.length === 0 && problem === null ? (
        <Card>
          <Text style={{ color: theme.muted }}>{t('admin.noProjects')}</Text>
        </Card>
      ) : null}
      {projects.map((project) => {
        const number = contractNumber(project);
        return (
          <Card key={project.id} testID={`admin-project-${project.id}`}>
            <Text style={[styles.name, { color: theme.text }]}>{project.name}</Text>
            <Text style={{ color: theme.muted }}>
              {t('admin.project.contract')}:{' '}
              {number ? <Text style={styles.ltr}>{number}</Text> : t('admin.project.noContract')}
            </Text>
            <Text style={{ color: theme.muted }}>
              {t('admin.project.client')}: {project.client} ·{' '}
              <Text style={styles.ltr}>{project.currency}</Text> · EPSG{' '}
              <Text style={styles.ltr}>{String(project.crsEpsg)}</Text>
            </Text>
            <Button
              variant="secondary"
              icon="list"
              label={t('workOrders.singleTitle')}
              onPress={() => onOpenWorkOrder(project.id)}
              testID={`admin-project-work-order-${project.id}`}
            />
          </Card>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: spacing.md },
  title: { fontSize: typography.size.lg, fontWeight: '800' },
  name: { fontSize: typography.size.lg, fontWeight: '800' },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  ltr: ltrText,
});
