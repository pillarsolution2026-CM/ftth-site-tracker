import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { spacing } from '@ftth/ui-tokens';
import { ltr, type MessageKey } from '@ftth/i18n';
import {
  CERTIFICATE_DOCUMENT_LABELS,
  CERTIFICATE_DOCUMENT_MAX_BYTES,
  CERTIFICATE_DOCUMENT_TYPES,
  INVOICE_TEMPLATE_LABELS,
  INVOICE_TEMPLATE_MAX_BYTES,
  type CertificateDocumentTemplate,
  type CertificateDocumentType,
  type ContractAttachment,
  type InvoiceTemplate,
} from '@ftth/shared';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { Button } from '../../../shared/ui/Button';
import { Card, SectionTitle } from '../../../shared/ui/Card';
import { useTheme } from '../../../shared/ui/theme';
import { pickFile, type PickedFile } from '../../../shared/device/pick-file';
import { shareFile } from '../../../shared/device/share-file';
import type { ContractFilesApi } from '../api/contract-files-api';
import type { DownloadedFile } from '../../auth/api/api-client';
import {
  fileActionErrorKey,
  megabytes,
  tooBig,
  wrongTypeKey,
  type UploadKind,
} from '../model/contract-files';

type Problem = { key: MessageKey; params?: Record<string, string> } | null;

const PDF = 'application/pdf';

/**
 * Picks one file of `kind` and hands it on, or answers the message for a wrong type, a file over
 * the limit, an old app or a failed upload. Null: done (or the user cancelled).
 */
async function pickAndSend(
  pick: typeof pickFile,
  kind: UploadKind,
  maxBytes: number | null,
  send: (file: PickedFile) => Promise<void>,
): Promise<Problem> {
  try {
    const answer = await pick([kind]);
    if (answer === null) return null;
    if ('wrongType' in answer) return { key: wrongTypeKey(kind) };
    if (maxBytes !== null && tooBig(answer.file, maxBytes)) {
      return kind === 'xlsx'
        ? { key: 'admin.contracts.invoiceTemplate.tooBig', params: { max: megabytes(maxBytes) } }
        : { key: 'certificates.documents.tooBig', params: { max: megabytes(maxBytes) } };
    }
    await send(answer.file);
    return null;
  } catch (error) {
    return { key: fileActionErrorKey(error, kind) };
  }
}

function Labels({ labels, color }: { labels: readonly string[]; color: string }) {
  return (
    <View style={styles.list}>
      {labels.map((label) => (
        <Text key={label} style={{ color, fontWeight: '700' }}>
          • {label}
        </Text>
      ))}
    </View>
  );
}

function Uploaded({ name, size, by }: { name: string; size: number; by: string }) {
  const { t } = useI18n();
  const theme = useTheme();
  return (
    <Text style={{ color: theme.muted }}>
      {t('admin.contracts.invoiceTemplate.file')}: {ltr(name)} ({megabytes(size)}) ·{' '}
      {t('admin.contracts.invoiceTemplate.uploadedBy')}: {by}
    </Text>
  );
}

function InvoiceTemplateCard({
  contractId,
  api,
  pick,
}: {
  contractId: string;
  api: ContractFilesApi;
  pick: typeof pickFile;
}) {
  const { t } = useI18n();
  const theme = useTheme();
  const [template, setTemplate] = useState<InvoiceTemplate | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem>(null);

  useEffect(() => {
    api
      .invoiceTemplate(contractId)
      .then((answer) => setTemplate(answer.template))
      .catch((error: unknown) => {
        setTemplate(null);
        setProblem({ key: fileActionErrorKey(error, 'xlsx') });
      });
  }, [api, contractId]);

  const upload = async () => {
    setBusy(true);
    setProblem(null);
    setProblem(
      await pickAndSend(pick, 'xlsx', INVOICE_TEMPLATE_MAX_BYTES, async (file) => {
        setTemplate(await api.uploadInvoiceTemplate(contractId, file));
      }),
    );
    setBusy(false);
  };

  return (
    <Card testID="invoice-template">
      <SectionTitle>{t('admin.contracts.invoiceTemplate.title')}</SectionTitle>
      <Text style={{ color: theme.muted }}>{t('admin.contracts.invoiceTemplate.note')}</Text>
      {template === undefined ? <Text style={{ color: theme.muted }}>…</Text> : null}
      {template === null ? (
        <Text style={{ color: theme.text }}>{t('admin.contracts.invoiceTemplate.none')}</Text>
      ) : null}
      {template ? (
        <>
          <Uploaded
            name={template.fileName}
            size={template.sizeBytes}
            by={template.uploadedByName}
          />
          {template.missing.length > 0 ? (
            <View testID="invoice-template-missing">
              <Text style={{ color: theme.danger, fontWeight: '700' }}>
                {t('admin.contracts.invoiceTemplate.missingTitle')}
              </Text>
              <Labels
                labels={template.missing.map((label) => INVOICE_TEMPLATE_LABELS[label])}
                color={theme.danger}
              />
              <Text style={{ color: theme.muted }}>
                {t('admin.contracts.invoiceTemplate.missingHint')}
              </Text>
            </View>
          ) : (
            <Text style={{ color: theme.success }} testID="invoice-template-usable">
              {t('admin.contracts.invoiceTemplate.usable')}
            </Text>
          )}
        </>
      ) : null}
      {problem ? (
        <Text style={{ color: theme.danger, fontWeight: '700' }} testID="invoice-template-error">
          {t(problem.key, problem.params)}
        </Text>
      ) : null}
      <Button
        variant="outline"
        icon="upload"
        label={
          busy
            ? t('admin.contracts.invoiceTemplate.uploading')
            : template
              ? t('admin.contracts.invoiceTemplate.replace')
              : t('admin.contracts.invoiceTemplate.upload')
        }
        busy={busy}
        disabled={busy}
        onPress={() => void upload()}
        testID="invoice-template-upload"
      />
      {template ? (
        <Text style={{ color: theme.muted }}>
          {t('admin.contracts.invoiceTemplate.replaceHint')}
        </Text>
      ) : null}
    </Card>
  );
}

function DocumentTemplatesCard({
  contractId,
  api,
  pick,
}: {
  contractId: string;
  api: ContractFilesApi;
  pick: typeof pickFile;
}) {
  const { t } = useI18n();
  const theme = useTheme();
  const [templates, setTemplates] = useState<Record<
    CertificateDocumentType,
    CertificateDocumentTemplate | null
  > | null>(null);
  const [busy, setBusy] = useState<CertificateDocumentType | null>(null);
  const [problem, setProblem] = useState<Problem>(null);

  useEffect(() => {
    api
      .documentTemplates(contractId)
      .then((answer) => setTemplates(answer.templates))
      .catch((error: unknown) => setProblem({ key: fileActionErrorKey(error, 'docx') }));
  }, [api, contractId]);

  const upload = async (type: CertificateDocumentType) => {
    setBusy(type);
    setProblem(null);
    setProblem(
      await pickAndSend(pick, 'docx', CERTIFICATE_DOCUMENT_MAX_BYTES, async (file) => {
        const saved = await api.uploadDocumentTemplate(contractId, type, file);
        setTemplates((current) => (current ? { ...current, [type]: saved } : current));
      }),
    );
    setBusy(null);
  };

  return (
    <Card testID="document-templates">
      <SectionTitle>{t('admin.contracts.documentTemplates.title')}</SectionTitle>
      <Text style={{ color: theme.muted }}>{t('admin.contracts.documentTemplates.note')}</Text>
      <Text style={{ color: theme.muted }}>{t('admin.contracts.documentTemplates.hint')}</Text>
      {problem ? (
        <Text style={{ color: theme.danger, fontWeight: '700' }} testID="document-templates-error">
          {t(problem.key, problem.params)}
        </Text>
      ) : null}
      {templates
        ? CERTIFICATE_DOCUMENT_TYPES.map((type) => {
            const template = templates[type];
            return (
              <View
                key={type}
                style={[styles.row, { borderColor: theme.border }]}
                testID={`document-template-${type}`}
              >
                <Text style={{ color: theme.text, fontWeight: '800' }}>
                  {t(`certificates.documents.types.${type}`)}
                </Text>
                {template ? (
                  <>
                    <Uploaded
                      name={template.fileName}
                      size={template.sizeBytes}
                      by={template.uploadedByName}
                    />
                    {template.missing.length > 0 ? (
                      <>
                        <Text style={{ color: theme.danger, fontWeight: '700' }}>
                          {t('admin.contracts.documentTemplates.missingTitle')}
                        </Text>
                        <Labels
                          labels={template.missing.map(
                            (label) => CERTIFICATE_DOCUMENT_LABELS[label],
                          )}
                          color={theme.danger}
                        />
                        <Text style={{ color: theme.muted }}>
                          {t('admin.contracts.documentTemplates.missingHint')}
                        </Text>
                      </>
                    ) : (
                      <Text style={{ color: theme.success }}>
                        {t('admin.contracts.documentTemplates.usable')}
                      </Text>
                    )}
                  </>
                ) : (
                  <Text style={{ color: theme.muted }}>
                    {t('admin.contracts.documentTemplates.none')}
                  </Text>
                )}
                <Button
                  variant="outline"
                  icon="upload"
                  label={
                    busy === type
                      ? t('admin.contracts.documentTemplates.uploading')
                      : template
                        ? t('admin.contracts.documentTemplates.replace')
                        : t('admin.contracts.documentTemplates.upload')
                  }
                  busy={busy === type}
                  disabled={busy !== null}
                  onPress={() => void upload(type)}
                  testID={`document-template-upload-${type}`}
                />
              </View>
            );
          })
        : null}
    </Card>
  );
}

/** The calls of one owner's PDF attachments (a contract, a work order). */
export interface AttachmentFiles {
  upload: (file: PickedFile) => Promise<unknown>;
  remove: (attachmentId: string) => Promise<unknown>;
  download: (attachmentId: string) => Promise<DownloadedFile>;
}

/**
 * PDF attachments: open / share, upload, delete after a confirmation; the imported source is kept.
 * Shared by the contract (ADR-074 part 5-D1) and the work order (ADR-075).
 */
export function AttachmentsCard({
  attachments,
  files,
  pick,
  share,
  onChanged,
  testID = 'contract-attachments',
}: {
  attachments: readonly Pick<ContractAttachment, 'id' | 'kind' | 'fileName' | 'sizeBytes'>[];
  files: AttachmentFiles;
  pick: typeof pickFile;
  share: typeof shareFile;
  onChanged: () => Promise<void>;
  testID?: string;
}) {
  const { t } = useI18n();
  const theme = useTheme();
  const [busy, setBusy] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [problem, setProblem] = useState<Problem>(null);

  const run = useCallback(async (id: string, action: () => Promise<void>) => {
    setBusy(id);
    setProblem(null);
    try {
      await action();
    } catch (error) {
      setProblem({ key: fileActionErrorKey(error, 'pdf') });
    } finally {
      setBusy(null);
    }
  }, []);

  const upload = async () => {
    setBusy('upload');
    setProblem(null);
    const failed = await pickAndSend(pick, 'pdf', null, async (file) => {
      await files.upload(file);
      await onChanged();
    });
    setProblem(failed);
    setBusy(null);
  };

  return (
    <Card testID={testID}>
      <SectionTitle>{t('attachments.title')}</SectionTitle>
      {problem ? (
        <Text style={{ color: theme.danger, fontWeight: '700' }} testID="attachments-error">
          {t(problem.key, problem.params)}
        </Text>
      ) : null}
      {attachments.length === 0 ? (
        <Text style={{ color: theme.muted }}>{t('attachments.empty')}</Text>
      ) : null}
      {attachments.map((attachment) => (
        <View
          key={attachment.id}
          style={[styles.row, { borderColor: theme.border }]}
          testID={`attachment-${attachment.id}`}
        >
          <Text style={{ color: theme.text, fontWeight: '700' }}>{ltr(attachment.fileName)}</Text>
          <Text style={{ color: theme.muted }}>
            {t(`attachments.kinds.${attachment.kind}`)} · {megabytes(attachment.sizeBytes)}
          </Text>
          <View style={styles.buttons}>
            <Button
              variant="outline"
              icon="download"
              label={t('mobilePeople.shareAttachment')}
              busy={busy === attachment.id}
              disabled={busy !== null}
              onPress={() =>
                void run(attachment.id, async () => {
                  const file = await files.download(attachment.id);
                  await share(attachment.fileName, file.bytes, PDF);
                })
              }
              testID={`attachment-open-${attachment.id}`}
            />
            {attachment.kind === 'document' && confirm !== attachment.id ? (
              <Button
                variant="danger"
                label={t('common.delete')}
                disabled={busy !== null}
                onPress={() => setConfirm(attachment.id)}
                testID={`attachment-delete-${attachment.id}`}
              />
            ) : null}
          </View>
          {attachment.kind === 'import_source' ? (
            <Text style={{ color: theme.muted }}>{t('attachments.notDeletable')}</Text>
          ) : null}
          {confirm === attachment.id ? (
            <View style={styles.list}>
              <Text style={{ color: theme.text }}>{t('attachments.confirmDelete')}</Text>
              <View style={styles.buttons}>
                <Button
                  grow
                  variant="danger"
                  label={t('common.delete')}
                  busy={busy === attachment.id}
                  onPress={() =>
                    void run(attachment.id, async () => {
                      await files.remove(attachment.id);
                      setConfirm(null);
                      await onChanged();
                    })
                  }
                  testID={`attachment-delete-yes-${attachment.id}`}
                />
                <Button
                  grow
                  variant="outline"
                  label={t('mobileFinance.cancel')}
                  onPress={() => setConfirm(null)}
                />
              </View>
            </View>
          ) : null}
        </View>
      ))}
      <Button
        variant="outline"
        icon="upload"
        label={busy === 'upload' ? t('common.uploading') : t('attachments.upload')}
        busy={busy === 'upload'}
        disabled={busy !== null}
        onPress={() => void upload()}
        testID="attachment-upload"
      />
    </Card>
  );
}

/**
 * A contract's files on the phone (ADR-074 part 5-D1), platform admin only as on the web: the
 * client's invoice template, the Word templates of the certificate documents, and the PDF
 * attachments (open / share, upload, delete; the imported source is kept). Files are picked from
 * the phone; the server checks them again. On the contract page they are two inner pages
 * («القوالب» and «المرفقات», owner trial 2026-12-08): `part` shows one of them.
 */
export function ContractFiles({
  contractId,
  attachments,
  api,
  pick = pickFile,
  share = shareFile,
  onChanged,
  part,
}: {
  contractId: string;
  attachments: readonly ContractAttachment[];
  api: ContractFilesApi;
  pick?: typeof pickFile | undefined;
  share?: typeof shareFile | undefined;
  onChanged: () => Promise<void>;
  /** One part only; both when not given. */
  part?: 'templates' | 'attachments';
}) {
  return (
    <>
      {part !== 'attachments' ? (
        <>
          <InvoiceTemplateCard contractId={contractId} api={api} pick={pick} />
          <DocumentTemplatesCard contractId={contractId} api={api} pick={pick} />
        </>
      ) : null}
      {part !== 'templates' ? (
        <AttachmentsCard
          attachments={attachments}
          files={{
            upload: (file) => api.uploadAttachment(contractId, file),
            remove: (attachmentId) => api.deleteAttachment(contractId, attachmentId),
            download: (attachmentId) => api.attachmentFile(contractId, attachmentId),
          }}
          pick={pick}
          share={share}
          onChanged={onChanged}
        />
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  list: { gap: spacing.xs },
  row: { borderTopWidth: 1, paddingTop: spacing.sm, gap: spacing.xs },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
});
