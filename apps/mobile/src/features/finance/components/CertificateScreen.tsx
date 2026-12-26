import { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { spacing, typography } from '@ftth/ui-tokens';
import { cairoDateTimeOf, compareExact, type Certificate } from '@ftth/shared';
import { ltr } from '@ftth/i18n';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { Button } from '../../../shared/ui/Button';
import { Card, Pill, SectionTitle } from '../../../shared/ui/Card';
import { DateField } from '../../../shared/ui/DateField';
import { TextField } from '../../../shared/ui/TextField';
import { useTheme } from '../../../shared/ui/theme';
import type { FinanceApi } from '../api/finance-api';
import {
  buildApproval,
  certificateTitle,
  clientQuantityOf,
  financeProblemOf,
  elementName,
  isIsoDate,
  issueBlocked,
  lineMoneyText,
  statusTone,
  todayInCairo,
  totalMoneyText,
  type ApprovalForm,
  type ApprovalLineError,
  type FinanceProblem,
} from '../model/finance';
import type { pickFile } from '../../../shared/device/pick-file';
import type { shareFile } from '../../../shared/device/share-file';
import { CertificateDrawings } from './CertificateDrawings';
import { CertificateFiles } from './CertificateFiles';
import { CertificateNumbers } from './CertificateNumbers';
import { UnfinishedList } from './UnfinishedList';
import { ProblemCard } from './ProblemCard';
import { ltrText } from '../../../shared/ui/ltr-text';
import { unitText } from '../../../shared/model/unit-text';
import { useGuardedLeave } from '../../../shared/ui/DiscardConfirm';

/**
 * One client certificate on the phone (ADR-074 part 2): its totals, lines, checks and history; a
 * draft is edited, issued or deleted; an issued one is revised (a new version, same number), gets
 * the client's approval, and its Excel / Word / PDF files are shared (part 2-B).
 */
export function CertificateScreen({
  projectId,
  certificateId,
  api,
  onBack,
  onDeleted,
  onEditScope,
  share,
  pick,
}: {
  projectId: string;
  certificateId: string;
  api: FinanceApi;
  onBack: () => void;
  onDeleted: () => void;
  /** A draft's «تعديل المحتوى», or an issued certificate's «تعديل» (a new version). */
  onEditScope: () => void;
  /** technical: the share sheet (tests pass a fake). */
  share?: typeof shareFile | undefined;
  /** The file picker (tests give a fake). */
  pick?: typeof pickFile | undefined;
}) {
  const { t } = useI18n();
  const theme = useTheme();
  // Leaving with a form half typed asks first (owner trial 2026-12-21).
  const leave = useGuardedLeave();
  const [certificate, setCertificate] = useState<Certificate | null>(null);
  const [problem, setProblem] = useState<FinanceProblem | null>(null);
  const [busy, setBusy] = useState(false);
  // Said once the certificate is issued (user test item 13).
  const [issuedNumber, setIssuedNumber] = useState<number | null>(null);
  // Site names for the numbering (the certificate itself holds ids); best effort.
  const [siteNames, setSiteNames] = useState<ReadonlyMap<string, string>>(new Map());
  // Numbers typed and not saved yet: the issue waits for them.
  const [numbersDirty, setNumbersDirty] = useState(false);

  const load = useCallback(async () => {
    try {
      setCertificate(await api.getCertificate(projectId, certificateId));
      setProblem(null);
    } catch (error) {
      setProblem(financeProblemOf(error));
    }
  }, [api, certificateId, projectId]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    let alive = true;
    api
      .options(projectId)
      .then((offered) => {
        if (alive) setSiteNames(new Map(offered.sites.map((site) => [site.id, site.name])));
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [api, projectId]);

  /** Runs a write; on VERSION_CHANGED (someone else changed it) the page is read again. */
  const write = useCallback(
    async (action: () => Promise<Certificate | null>) => {
      setBusy(true);
      try {
        const next = await action();
        if (next) setCertificate(next);
        setProblem(null);
        return true;
      } catch (error) {
        const found = financeProblemOf(error);
        // Someone else changed it: show it as it is now, and keep saying why the write failed.
        if (found.kind === 'conflict' && found.reason === 'VERSION_CHANGED') await load();
        setProblem(found);
        return false;
      } finally {
        setBusy(false);
      }
    },
    [load],
  );

  const title = certificateTitle(t('certificates.one'), certificate?.number ?? null);

  return (
    <ScrollView style={{ backgroundColor: theme.canvas }} contentContainerStyle={styles.content}>
      <View style={styles.header}>
        <Button
          variant="ghost"
          icon="chevronBack"
          label={t('certificates.backToList')}
          onPress={() => leave(onBack)}
        />
        <Text style={[styles.title, { color: theme.text }]} testID="certificate-title">
          {title}
        </Text>
        {certificate ? (
          <View style={styles.row}>
            <Pill
              label={t(`certificates.status.${certificate.status}`)}
              tone={statusTone(certificate.status)}
              testID="certificate-status"
            />
            <Pill label={`${t('certificates.version')} ${String(certificate.version)}`} />
            {certificate.issueDate ? (
              <Pill label={`${t('certificates.issueDate')} ${certificate.issueDate}`} />
            ) : null}
            {certificate.clientApprovedOn ? (
              <Pill
                tone="success"
                label={`${t('certificates.approval.approvedOn')} ${certificate.clientApprovedOn}`}
              />
            ) : null}
          </View>
        ) : null}
      </View>

      {issuedNumber === null ? null : (
        <View
          accessibilityRole="alert"
          style={[styles.done, { backgroundColor: theme.successSoft }]}
          testID="certificate-issued"
        >
          <Text style={{ color: theme.text, fontWeight: '700' }}>
            {t('certificates.issuedDone', { number: String(issuedNumber) })}
          </Text>
        </View>
      )}
      {problem ? <ProblemCard problem={problem} onRetry={() => void load()} /> : null}
      {certificate === null && problem === null ? (
        <Text style={{ color: theme.muted, textAlign: 'center' }}>…</Text>
      ) : null}

      {certificate ? (
        <>
          <Checks certificate={certificate} />
          <Totals certificate={certificate} />
          {certificate.status === 'draft' ? (
            <CertificateNumbers
              key="draft"
              projectId={projectId}
              certificateId={certificate.id}
              version={certificate.version}
              api={api}
              mode="draft"
              siteNames={siteNames}
              onDirty={setNumbersDirty}
              onSaved={() => void load()}
            />
          ) : null}
          {certificate.status === 'draft' ? (
            <DraftActions
              certificate={certificate}
              busy={busy}
              numbersDirty={numbersDirty}
              onAsk={() => setIssuedNumber(null)}
              onIssue={(issueDate, confirmNoPlanning) =>
                write(async () => {
                  const done = await api.issue(projectId, certificate.id, {
                    issueDate,
                    confirmNoPlanning,
                    expectedVersion: certificate.version,
                  });
                  setIssuedNumber(done.number);
                  return done;
                })
              }
              onDelete={() =>
                void write(async () => {
                  await api.deleteDraft(projectId, certificate.id, certificate.version);
                  return null;
                }).then((done) => {
                  if (done) onDeleted();
                })
              }
            />
          ) : null}
          {certificate.status === 'draft' ? (
            <Button
              variant="secondary"
              icon="pencil"
              label={t('certificates.editScope')}
              onPress={onEditScope}
              testID="certificate-edit-scope"
            />
          ) : null}
          {certificate.status === 'issued' ? (
            <Button
              variant="secondary"
              icon="pencil"
              label={t('certificates.revise.open')}
              onPress={onEditScope}
              testID="certificate-revise"
            />
          ) : null}
          {certificate.status === 'issued' ? (
            <ApprovalSection
              certificate={certificate}
              busy={busy}
              onSubmit={(request) =>
                write(() => api.recordClientApproval(projectId, certificate.id, request))
              }
            />
          ) : null}
          {certificate.status !== 'draft' ? (
            <CertificateNumbers
              key="frozen"
              projectId={projectId}
              certificateId={certificate.id}
              version={certificate.version}
              api={api}
              mode="frozen"
              siteNames={siteNames}
            />
          ) : null}
          <CertificateDrawings
            projectId={projectId}
            certificate={certificate}
            api={api}
            share={share}
          />
          {certificate.status !== 'draft' ? (
            <CertificateFiles
              projectId={projectId}
              certificate={certificate}
              api={api}
              share={share}
              pick={pick}
            />
          ) : null}
          <Lines certificate={certificate} />
          <History certificate={certificate} />
        </>
      ) : null}
    </ScrollView>
  );
}

function Checks({ certificate }: { certificate: Certificate }) {
  const { t, locale } = useI18n();
  const theme = useTheme();
  const { outsideZone, planningMissing, unfinished, numbers } = certificate.checks;
  if (
    certificate.status !== 'draft' ||
    (outsideZone.length === 0 &&
      planningMissing.length === 0 &&
      unfinished.length === 0 &&
      numbers.length === 0 &&
      certificate.totals.vatPercent !== null)
  ) {
    return null;
  }
  const numberKinds = [...new Set(numbers.map((entry) => entry.problem))];
  return (
    <Card testID="certificate-checks">
      {outsideZone.length > 0 ? (
        <View style={styles.block}>
          <Text style={{ color: theme.danger, fontWeight: '700' }}>
            {t('certificates.checks.outsideZone')}
          </Text>
          {outsideZone.map((element) => (
            <Text key={element.featureId} style={{ color: theme.text }}>
              • {elementName(element, locale)} — {t('certificates.checks.accepted')}:{' '}
              <Text style={styles.ltr}>{element.accepted}</Text>
            </Text>
          ))}
        </View>
      ) : null}
      {unfinished.length > 0 ? (
        <View style={styles.block} testID="certificate-checks-unfinished">
          <Text style={{ color: theme.danger, fontWeight: '700' }}>
            {t('certificates.checks.unfinished')}
          </Text>
          <UnfinishedList picks={unfinished} />
        </View>
      ) : null}
      {numbers.length > 0 ? (
        <View style={styles.block} testID="certificate-checks-numbers">
          <Text style={{ color: theme.danger, fontWeight: '700' }}>
            {t('certificates.checks.numbers')}
          </Text>
          {numberKinds.map((kind) => (
            <Text key={kind} style={{ color: theme.text }}>
              • {t(`certificates.checks.numberProblem.${kind}`)}
            </Text>
          ))}
        </View>
      ) : null}
      {planningMissing.map((drawing) => (
        <Text key={drawing.drawingId} style={{ color: theme.warning, fontWeight: '600' }}>
          {t(`certificates.checks.drawingKinds.${drawing.kind}`)}:{' '}
          {t('certificates.checks.planningMissing')}
        </Text>
      ))}
      {certificate.totals.vatPercent === null ? (
        <Text style={{ color: theme.danger, fontWeight: '700' }}>
          {t('certificates.checks.vatMissing')}
        </Text>
      ) : null}
    </Card>
  );
}

function Totals({ certificate }: { certificate: Certificate }) {
  const { t } = useI18n();
  const { totals, currency } = certificate;
  return (
    <Card testID="certificate-totals">
      <SectionTitle>{t('certificates.totals.title')}</SectionTitle>
      {totals.sections.map((section) => (
        <Money
          key={section.workType}
          label={t(`items.workTypes.${section.workType}`)}
          value={section.total}
          currency={currency}
        />
      ))}
      <Money label={t('certificates.totals.works')} value={totals.worksTotal} currency={currency} />
      {totals.allowance !== null ? (
        <Money
          label={`${t('certificates.totals.allowance')} (${totals.allowancePercent ?? ''}%)`}
          value={totals.allowance}
          currency={currency}
        />
      ) : null}
      <Money
        label={t('certificates.totals.beforeVat')}
        value={totals.totalBeforeVat}
        currency={currency}
      />
      {totals.vat !== null ? (
        <Money
          label={`${t('certificates.totals.vat')} (${totals.vatPercent ?? ''}%)`}
          value={totals.vat}
          currency={currency}
        />
      ) : null}
      <Money
        label={t('certificates.totals.grandTotal')}
        value={totals.grandTotal}
        currency={currency}
        strong
        testID="certificate-grand-total"
      />
    </Card>
  );
}

function Money({
  label,
  value,
  currency,
  strong = false,
  testID,
}: {
  label: string;
  value: string;
  currency: string;
  strong?: boolean;
  testID?: string;
}) {
  const theme = useTheme();
  return (
    <View style={styles.figure} testID={testID}>
      <Text
        style={{ color: strong ? theme.text : theme.muted, fontWeight: strong ? '800' : '500' }}
      >
        {label}
      </Text>
      <Text style={{ color: theme.text, fontWeight: strong ? '800' : '600' }}>
        <Text style={styles.ltr}>{totalMoneyText(value)}</Text> {currency}
      </Text>
    </View>
  );
}

function DraftActions({
  certificate,
  busy,
  numbersDirty,
  onAsk,
  onIssue,
  onDelete,
}: {
  certificate: Certificate;
  busy: boolean;
  /** Numbers typed and not saved: the issue would not carry them. */
  numbersDirty: boolean;
  onAsk: () => void;
  onIssue: (issueDate: string, confirmNoPlanning: boolean) => Promise<boolean>;
  onDelete: () => void;
}) {
  const { t } = useI18n();
  const theme = useTheme();
  const [issueDate, setIssueDate] = useState(() => todayInCairo());
  const [dateError, setDateError] = useState(false);
  const [confirmNoPlanning, setConfirmNoPlanning] = useState(false);
  const [askDelete, setAskDelete] = useState(false);
  // «إصدار» freezes the certificate: it asks first (user test item 13).
  const [askIssue, setAskIssue] = useState(false);
  const planningMissing = certificate.checks.planningMissing.length > 0;
  const blocked =
    issueBlocked(certificate) || numbersDirty || (planningMissing && !confirmNoPlanning);
  return (
    <Card testID="certificate-draft-actions">
      <SectionTitle>{t('certificates.actions')}</SectionTitle>
      <DateField
        label={t('certificates.issueDate')}
        value={issueDate}
        onChange={(text) => {
          setIssueDate(text);
          setDateError(false);
        }}
        error={dateError ? t('mobileFinance.dateInvalid') : undefined}
        testID="certificate-issue-date"
      />
      {planningMissing ? (
        <Button
          variant={confirmNoPlanning ? 'secondary' : 'outline'}
          icon={confirmNoPlanning ? 'checkCircle' : undefined}
          label={t('certificates.checks.confirmNoPlanning')}
          onPress={() => setConfirmNoPlanning((value) => !value)}
          testID="certificate-confirm-no-planning"
        />
      ) : null}
      {numbersDirty ? (
        <Text
          style={{ color: theme.warning, fontWeight: '700' }}
          testID="certificate-save-numbers-first"
        >
          {t('certificates.numbers.saveFirst')}
        </Text>
      ) : null}
      {askIssue ? (
        <View style={styles.block} testID="certificate-issue-ask">
          <Text style={{ color: theme.text, fontWeight: '700' }}>
            {t('certificates.issueConfirm', { date: ltr(issueDate.trim()) })}
          </Text>
          <View style={styles.row}>
            <Button
              grow
              icon="send"
              label={t('certificates.issueYes')}
              busy={busy}
              disabled={blocked}
              onPress={() =>
                void onIssue(issueDate.trim(), confirmNoPlanning).then(() => setAskIssue(false))
              }
              testID="certificate-issue-yes"
            />
            <Button
              grow
              variant="outline"
              label={t('mobileFinance.cancel')}
              disabled={busy}
              onPress={() => setAskIssue(false)}
              testID="certificate-issue-cancel"
            />
          </View>
        </View>
      ) : (
        <Button
          icon="send"
          label={t('certificates.issue')}
          disabled={blocked}
          onPress={() => {
            if (!isIsoDate(issueDate)) {
              setDateError(true);
              return;
            }
            onAsk();
            setAskIssue(true);
          }}
          testID="certificate-issue"
        />
      )}
      {askDelete ? (
        <View style={styles.block}>
          <Text style={{ color: theme.danger, fontWeight: '700' }}>
            {t('certificates.deleteConfirm')}
          </Text>
          <View style={styles.row}>
            <Button
              grow
              variant="danger"
              label={t('certificates.deleteYes')}
              disabled={busy}
              onPress={onDelete}
              testID="certificate-delete-yes"
            />
            <Button
              grow
              variant="outline"
              label={t('mobileFinance.cancel')}
              onPress={() => setAskDelete(false)}
            />
          </View>
        </View>
      ) : (
        <Button
          variant="danger"
          label={t('certificates.delete')}
          disabled={busy}
          onPress={() => setAskDelete(true)}
          testID="certificate-delete"
        />
      )}
    </Card>
  );
}

function ApprovalSection({
  certificate,
  busy,
  onSubmit,
}: {
  certificate: Certificate;
  busy: boolean;
  onSubmit: (request: Parameters<FinanceApi['recordClientApproval']>[2]) => Promise<boolean>;
}) {
  const { t } = useI18n();
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<ApprovalForm>(() => ({
    approvedOn: todayInCairo(),
    note: '',
    quantities: {},
  }));
  const [lineErrors, setLineErrors] = useState<Record<string, ApprovalLineError>>({});
  const [dateError, setDateError] = useState(false);
  if (!open) {
    return (
      <Button
        icon="checkCircle"
        label={t('certificates.approval.open')}
        onPress={() => setOpen(true)}
        testID="certificate-approval-open"
      />
    );
  }
  return (
    <Card testID="certificate-approval">
      <SectionTitle>{t('certificates.approval.title')}</SectionTitle>
      <Text style={{ color: theme.muted }}>{t('certificates.approval.hint')}</Text>
      <DateField
        label={t('certificates.approval.date')}
        value={form.approvedOn}
        onChange={(approvedOn) => setForm((current) => ({ ...current, approvedOn }))}
        error={dateError ? t('mobileFinance.dateInvalid') : undefined}
        testID="certificate-approval-date"
      />
      {certificate.lines.map((line) => {
        const problem = lineErrors[line.workOrderItemId];
        return (
          <TextField
            key={line.workOrderItemId}
            label={`${ltr(line.code)} — ${line.description}\n${t('items.quantity')}: ${ltr(line.quantity)} · ${t('items.unit')}: ${unitText(line.unit)}`}
            value={clientQuantityOf(form, line)}
            onChangeText={(text) =>
              setForm((current) => ({
                ...current,
                quantities: { ...current.quantities, [line.workOrderItemId]: text },
              }))
            }
            keyboardType="decimal-pad"
            ltr
            error={problem ? t(`certificates.approval.${problem}`) : undefined}
            testID={`certificate-approval-line-${line.code}`}
          />
        );
      })}
      <TextField
        label={t('certificates.approval.note')}
        value={form.note}
        onChangeText={(note) => setForm((current) => ({ ...current, note }))}
        testID="certificate-approval-note"
      />
      <View style={styles.row}>
        <Button
          grow
          label={t('certificates.approval.submit')}
          busy={busy}
          onPress={() => {
            const result = buildApproval(certificate, form);
            if (!result.ok) {
              setLineErrors(result.lineErrors);
              setDateError(result.dateError);
              return;
            }
            setLineErrors({});
            setDateError(false);
            void onSubmit(result.request).then((done) => {
              if (done) setOpen(false);
            });
          }}
          testID="certificate-approval-submit"
        />
        <Button
          grow
          variant="outline"
          label={t('mobileFinance.cancel')}
          onPress={() => setOpen(false)}
        />
      </View>
    </Card>
  );
}

function Lines({ certificate }: { certificate: Certificate }) {
  const { t } = useI18n();
  const theme = useTheme();
  return (
    <View style={styles.block}>
      <SectionTitle>{t('certificates.lines')}</SectionTitle>
      {certificate.lines.length === 0 ? (
        <Card>
          <Text style={{ color: theme.muted }}>{t('certificates.noLines')}</Text>
        </Card>
      ) : null}
      {certificate.lines.map((line) => (
        <Card key={line.workOrderItemId} testID={`certificate-line-${line.code}`}>
          <Text style={{ color: theme.text, fontWeight: '800' }}>
            {ltr(line.code)} — {line.description}
          </Text>
          <Text style={{ color: theme.muted }}>{t(`items.workTypes.${line.workType}`)}</Text>
          {/* The unit on its own line (owner trial 2026-12-07): never right after a number. */}
          <Text style={{ color: theme.muted }}>
            {t('items.unit')}: {unitText(line.unit)}
          </Text>
          <Text style={{ color: theme.text }}>
            <Text style={styles.ltr}>{line.quantity}</Text> ×{' '}
            <Text style={styles.ltr}>{lineMoneyText(line.unitPrice)}</Text> ={' '}
            <Text style={[styles.ltr, styles.strong]}>{lineMoneyText(line.lineTotal)}</Text>{' '}
            {certificate.currency}
          </Text>
          {compareExact(line.addedBackCut, '0') > 0 ? (
            <Text style={{ color: theme.muted }}>
              {t('certificates.col.addedBackCut')}:{' '}
              <Text style={styles.ltr}>{line.addedBackCut}</Text>
            </Text>
          ) : null}
          {line.clientQuantity !== null ? (
            <Text style={{ color: theme.text }}>
              {t('certificates.col.clientQuantity')}:{' '}
              <Text style={styles.ltr}>{line.clientQuantity}</Text>
              {line.clientCut !== null ? (
                <>
                  {' · '}
                  {t('certificates.col.clientCut')}:{' '}
                  <Text style={styles.ltr}>{line.clientCut}</Text>
                </>
              ) : null}
            </Text>
          ) : null}
        </Card>
      ))}
    </View>
  );
}

function History({ certificate }: { certificate: Certificate }) {
  const { t } = useI18n();
  const theme = useTheme();
  if (certificate.history.length === 0) return null;
  return (
    <Card>
      <SectionTitle>{t('certificates.history.title')}</SectionTitle>
      {certificate.history.map((entry) => (
        <Text key={`${String(entry.version)}-${entry.at}`} style={{ color: theme.text }}>
          {t('certificates.version')} {String(entry.version)} · {entry.byName} ·{' '}
          <Text style={styles.ltr}>{cairoDateTimeOf(entry.at)}</Text>
          {entry.reason ? ` · ${t('certificates.history.reason')}: ${entry.reason}` : ''}
        </Text>
      ))}
    </Card>
  );
}

const styles = StyleSheet.create({
  content: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxl },
  header: { gap: spacing.xs },
  title: { fontSize: typography.size.xl, fontWeight: '800' },
  done: { borderRadius: 12, padding: spacing.md },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  block: { gap: spacing.sm },
  figure: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.sm },
  strong: { fontWeight: '800' },
  ltr: ltrText,
});
