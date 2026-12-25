import { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { spacing, typography } from '@ftth/ui-tokens';
import { ltr, type MessageKey } from '@ftth/i18n';
import {
  CONTRACTOR_CERTIFICATE_FILE_FORMATS,
  cairoDateTimeOf,
  type ContractorCertificate,
} from '@ftth/shared';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { Button } from '../../../shared/ui/Button';
import { Card, Pill, SectionTitle } from '../../../shared/ui/Card';
import { DateField } from '../../../shared/ui/DateField';
import { useTheme } from '../../../shared/ui/theme';
import type { shareFile } from '../../../shared/device/share-file';
import type { FinanceApi } from '../api/finance-api';
import { contractorErrorKey, contractorFileInfo, isContractorVersionChanged } from '../model/files';
import {
  certificateTitle,
  elementName,
  isIsoDate,
  lineMoneyText,
  todayInCairo,
  totalMoneyText,
} from '../model/finance';
import { MessageCard } from './ProblemCard';
import { useFileShare } from './useFileShare';
import { ltrText } from '../../../shared/ui/ltr-text';
import { unitText } from '../../../shared/model/unit-text';
import { useGuardedLeave } from '../../../shared/ui/DiscardConfirm';

/**
 * One contractor certificate on the phone (ADR-074 part 2-B): header, totals per section, lines,
 * the detail per place, checks and history. A draft is edited, issued or deleted; an issued one is
 * revised (new version, same number) and its Excel / PDF shared.
 */
export function ContractorCertificateScreen({
  projectId,
  certificateId,
  api,
  onBack,
  onDeleted,
  onEditScope,
  share,
}: {
  projectId: string;
  certificateId: string;
  api: FinanceApi;
  onBack: () => void;
  onDeleted: () => void;
  onEditScope: () => void;
  share?: typeof shareFile | undefined;
}) {
  const { t, locale } = useI18n();
  const theme = useTheme();
  // Leaving with a form half typed asks first (owner trial 2026-12-21).
  const leave = useGuardedLeave();
  const [certificate, setCertificate] = useState<ContractorCertificate | null>(null);
  const [error, setError] = useState<MessageKey | null>(null);
  const [busy, setBusy] = useState(false);
  const [issueDate, setIssueDate] = useState(() => todayInCairo());
  const [dateError, setDateError] = useState(false);
  const [askDelete, setAskDelete] = useState(false);
  // «إصدار» freezes the certificate: it asks first, then says it is done (user test item 13).
  const [askIssue, setAskIssue] = useState(false);
  const [issuedNumber, setIssuedNumber] = useState<number | null>(null);
  const files = useFileShare(share);

  const load = useCallback(async () => {
    try {
      setCertificate(await api.getContractorCertificate(projectId, certificateId));
      setError(null);
    } catch (failure) {
      setError(contractorErrorKey(failure));
    }
  }, [api, certificateId, projectId]);

  useEffect(() => {
    void load();
  }, [load]);

  const write = async (action: () => Promise<ContractorCertificate | null>): Promise<boolean> => {
    setBusy(true);
    try {
      const next = await action();
      if (next) setCertificate(next);
      setError(null);
      return true;
    } catch (failure) {
      if (isContractorVersionChanged(failure)) await load();
      setError(contractorErrorKey(failure));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const title = certificateTitle(t('contractorCertificates.one'), certificate?.number ?? null);

  return (
    <ScrollView style={{ backgroundColor: theme.canvas }} contentContainerStyle={styles.content}>
      <View style={styles.header}>
        <Button
          variant="ghost"
          icon="chevronBack"
          label={t('contractorCertificates.backToList')}
          onPress={() => leave(onBack)}
        />
        <Text style={[styles.title, { color: theme.text }]} testID="contractor-title">
          {title}
        </Text>
        {certificate ? (
          <Text style={[styles.subtitle, { color: theme.text }]} testID="contractor-name">
            {certificate.header.contractorName}
          </Text>
        ) : null}
        {certificate ? (
          <View style={styles.row}>
            <Pill
              label={t(`contractorCertificates.status.${certificate.status}`)}
              tone={certificate.status === 'issued' ? 'brand' : 'neutral'}
              testID="contractor-status"
            />
            <Pill label={`${t('contractorCertificates.version')} ${String(certificate.version)}`} />
            {certificate.issueDate ? (
              <Pill label={`${t('contractorCertificates.issueDate')} ${certificate.issueDate}`} />
            ) : null}
          </View>
        ) : null}
      </View>

      {issuedNumber === null ? null : (
        <View
          accessibilityRole="alert"
          style={[styles.done, { backgroundColor: theme.successSoft }]}
          testID="contractor-issued"
        >
          <Text style={{ color: theme.text, fontWeight: '700' }}>
            {t('contractorCertificates.issuedDone', { number: String(issuedNumber) })}
          </Text>
        </View>
      )}
      {error ? <MessageCard messageKey={error} onRetry={() => void load()} /> : null}
      {certificate === null && error === null ? (
        <Text style={{ color: theme.muted, textAlign: 'center' }}>…</Text>
      ) : null}

      {certificate ? (
        <>
          <Card>
            <SectionTitle>{t('contractorCertificates.header.title')}</SectionTitle>
            <Field
              label={t('contractorCertificates.header.contractor')}
              value={certificate.header.contractorName}
            />
            <Field
              label={t('contractorCertificates.header.contract')}
              value={[certificate.header.contractNumber, certificate.header.contractName]
                .filter(Boolean)
                .join(' — ')}
            />
            <Field
              label={t('contractorCertificates.header.workOrder')}
              value={certificate.header.workOrderNumber}
            />
            <Field
              label={t('contractorCertificates.header.sites')}
              value={certificate.header.siteNames.join('، ')}
            />
            {certificate.header.cabinetNames.length > 0 ? (
              <Field
                label={t('contractorCertificates.header.cabinets')}
                value={certificate.header.cabinetNames.join('، ')}
              />
            ) : null}
            {certificate.header.supervisorNames.length > 0 ? (
              <Field
                label={t('contractorCertificates.header.supervisors')}
                value={certificate.header.supervisorNames.join('، ')}
              />
            ) : null}
          </Card>

          {certificate.checks.outsideZone.length > 0 ? (
            <Card testID="contractor-checks">
              <Text style={{ color: theme.danger, fontWeight: '700' }}>
                {t('contractorCertificates.checks.outsideZone')}
              </Text>
              {certificate.checks.outsideZone.map((element) => (
                <Text key={element.featureId} style={{ color: theme.text }}>
                  • {elementName(element, locale)} — {t('contractorCertificates.checks.accepted')}:{' '}
                  <Text style={styles.ltr}>{element.accepted}</Text>
                </Text>
              ))}
            </Card>
          ) : null}

          <Card testID="contractor-totals">
            <SectionTitle>{t('contractorCertificates.sectionsTitle')}</SectionTitle>
            {certificate.sections.map((section) => (
              <View key={section.workType} style={styles.figure}>
                <Text style={{ color: theme.muted }}>
                  {t(`items.workTypes.${section.workType}`)}
                </Text>
                <Text style={{ color: theme.text, fontWeight: '600' }}>
                  <Text style={styles.ltr}>{totalMoneyText(section.total)}</Text>{' '}
                  {certificate.currency}
                </Text>
              </View>
            ))}
            <View style={styles.figure} testID="contractor-total">
              <Text style={{ color: theme.text, fontWeight: '800' }}>
                {t('contractorCertificates.total')}
              </Text>
              <Text style={{ color: theme.text, fontWeight: '800' }}>
                <Text style={styles.ltr}>{totalMoneyText(certificate.total)}</Text>{' '}
                {certificate.currency}
              </Text>
            </View>
            <Text style={{ color: theme.muted }}>{t('contractorCertificates.totalNote')}</Text>
          </Card>

          {certificate.status === 'draft' ? (
            <Card testID="contractor-draft-actions">
              <SectionTitle>{t('contractorCertificates.actions')}</SectionTitle>
              <Button
                variant="secondary"
                icon="pencil"
                label={t('contractorCertificates.editScope')}
                onPress={onEditScope}
                testID="contractor-edit-scope"
              />
              <DateField
                label={t('contractorCertificates.issueDate')}
                value={issueDate}
                onChange={(text) => {
                  setIssueDate(text);
                  setDateError(false);
                }}
                error={dateError ? t('mobileFinance.dateInvalid') : undefined}
                testID="contractor-issue-date"
              />
              {askIssue ? (
                <View style={styles.block} testID="contractor-issue-ask">
                  <Text style={{ color: theme.text, fontWeight: '700' }}>
                    {t('contractorCertificates.issueConfirm', { date: ltr(issueDate.trim()) })}
                  </Text>
                  <View style={styles.row}>
                    <Button
                      grow
                      icon="send"
                      label={t('contractorCertificates.issueYes')}
                      busy={busy}
                      disabled={certificate.checks.outsideZone.length > 0}
                      onPress={() =>
                        void write(async () => {
                          const done = await api.issueContractorCertificate(
                            projectId,
                            certificate.id,
                            { issueDate: issueDate.trim(), expectedVersion: certificate.version },
                          );
                          setIssuedNumber(done.number);
                          return done;
                        }).then(() => setAskIssue(false))
                      }
                      testID="contractor-issue-yes"
                    />
                    <Button
                      grow
                      variant="outline"
                      label={t('mobileFinance.cancel')}
                      disabled={busy}
                      onPress={() => setAskIssue(false)}
                      testID="contractor-issue-cancel"
                    />
                  </View>
                </View>
              ) : (
                <Button
                  icon="send"
                  label={t('contractorCertificates.issue')}
                  disabled={certificate.checks.outsideZone.length > 0}
                  onPress={() => {
                    if (!isIsoDate(issueDate)) {
                      setDateError(true);
                      return;
                    }
                    setIssuedNumber(null);
                    setAskIssue(true);
                  }}
                  testID="contractor-issue"
                />
              )}
              {askDelete ? (
                <View style={styles.block}>
                  <Text style={{ color: theme.danger, fontWeight: '700' }}>
                    {t('contractorCertificates.deleteConfirm')}
                  </Text>
                  <View style={styles.row}>
                    <Button
                      grow
                      variant="danger"
                      label={t('contractorCertificates.deleteYes')}
                      disabled={busy}
                      onPress={() =>
                        void write(async () => {
                          await api.deleteContractorDraft(
                            projectId,
                            certificate.id,
                            certificate.version,
                          );
                          return null;
                        }).then((done) => {
                          if (done) onDeleted();
                        })
                      }
                      testID="contractor-delete-yes"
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
                  label={t('contractorCertificates.delete')}
                  disabled={busy}
                  onPress={() => setAskDelete(true)}
                  testID="contractor-delete"
                />
              )}
            </Card>
          ) : (
            <>
              <Button
                variant="secondary"
                icon="pencil"
                label={t('contractorCertificates.revise.open')}
                onPress={onEditScope}
                testID="contractor-revise"
              />
              <Card testID="contractor-files">
                <SectionTitle>{t('contractorCertificates.files.title')}</SectionTitle>
                {files.error ? (
                  <Text style={{ color: theme.danger, fontWeight: '700' }} testID="files-error">
                    {t(files.error)}
                  </Text>
                ) : null}
                <View style={styles.row}>
                  {CONTRACTOR_CERTIFICATE_FILE_FORMATS.map((format) => (
                    <Button
                      key={format}
                      grow
                      variant="outline"
                      icon="download"
                      label={t(
                        format === 'pdf'
                          ? 'contractorCertificates.files.pdf'
                          : 'contractorCertificates.files.excel',
                      )}
                      busy={files.busyId === format}
                      disabled={files.busyId !== null}
                      onPress={() =>
                        void files.run(
                          format,
                          'contractor',
                          contractorFileInfo(certificate.number ?? 0, certificate.version, format),
                          () =>
                            api.contractorFile(
                              projectId,
                              certificate.id,
                              certificate.version,
                              format,
                            ),
                        )
                      }
                      testID={`contractor-file-${format}`}
                    />
                  ))}
                </View>
              </Card>
            </>
          )}

          <SectionTitle>{t('contractorCertificates.lines')}</SectionTitle>
          {certificate.lines.length === 0 ? (
            <Card>
              <Text style={{ color: theme.muted }}>{t('contractorCertificates.noLines')}</Text>
            </Card>
          ) : null}
          {certificate.lines.map((line) => (
            <Card
              key={`${line.workOrderItemId}-${line.scope ?? ''}-${line.unitPrice}`}
              testID={`contractor-line-${line.code}`}
            >
              <Text style={{ color: theme.text, fontWeight: '800' }}>
                {ltr(line.code)} — {line.description}
              </Text>
              {/* The part he holds of the item (ADR-093, user test item 15). */}
              {line.scope ? (
                <Text
                  style={{ color: theme.text, fontWeight: '700' }}
                  testID={`contractor-line-scope-${line.code}`}
                >
                  {t('contractorCertificates.scope', { scope: line.scope })}
                </Text>
              ) : null}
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
            </Card>
          ))}

          {certificate.detail.length > 0 ? (
            <Card>
              <SectionTitle>{t('contractorCertificates.detail.title')}</SectionTitle>
              {certificate.detail.map((line, index) => (
                <Text
                  key={`${line.workOrderItemId}-${String(index)}`}
                  style={{ color: theme.text }}
                >
                  {line.place === 'cabinet'
                    ? (line.cabinetName ?? '—')
                    : t(`contractorCertificates.detail.${line.place}`)}{' '}
                  · {line.siteName} · {ltr(line.code)}
                  {line.scope ? ` (${line.scope})` : ''}: {ltr(line.quantity)} · {t('items.unit')}:{' '}
                  {unitText(line.unit)} · {line.supervisorName}
                </Text>
              ))}
            </Card>
          ) : null}

          {certificate.history.length > 0 ? (
            <Card>
              <SectionTitle>{t('contractorCertificates.history.title')}</SectionTitle>
              {certificate.history.map((entry) => (
                <Text key={`${String(entry.version)}-${entry.at}`} style={{ color: theme.text }}>
                  {t('contractorCertificates.version')} {String(entry.version)} · {entry.byName} ·{' '}
                  <Text style={styles.ltr}>{cairoDateTimeOf(entry.at)}</Text>
                  {entry.reason
                    ? ` · ${t('contractorCertificates.history.reason')}: ${entry.reason}`
                    : ''}
                </Text>
              ))}
            </Card>
          ) : null}
        </>
      ) : null}
    </ScrollView>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  const theme = useTheme();
  return (
    <View style={styles.figure}>
      <Text style={{ color: theme.muted }}>{label}</Text>
      <Text style={{ color: theme.text, fontWeight: '600', flexShrink: 1, textAlign: 'auto' }}>
        {value || '—'}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxl },
  header: { gap: spacing.xs },
  title: { fontSize: typography.size.xl, fontWeight: '800' },
  subtitle: { fontSize: typography.size.md, fontWeight: '700' },
  done: { borderRadius: 12, padding: spacing.md },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  block: { gap: spacing.sm },
  figure: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.sm },
  strong: { fontWeight: '800' },
  ltr: ltrText,
});
