import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { spacing } from '@ftth/ui-tokens';
import {
  CERTIFICATE_DOCUMENT_MAX_BYTES,
  CERTIFICATE_DOCUMENT_TYPES,
  TAKEOFF_SHEET_KINDS,
  type Certificate,
  type CertificateDocumentStatus,
  type CertificateDocumentType,
} from '@ftth/shared';
import type { MessageKey } from '@ftth/i18n';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { Button } from '../../../shared/ui/Button';
import { Card, SectionTitle } from '../../../shared/ui/Card';
import { useTheme } from '../../../shared/ui/theme';
import type { shareFile } from '../../../shared/device/share-file';
import { pickFile } from '../../../shared/device/pick-file';
import { fileActionErrorKey, megabytes, tooBig } from '../../people/model/contract-files';
import type { CertificateFile, FinanceApi } from '../api/finance-api';
import { certificateFileInfo, fileErrorKey } from '../model/files';
import { useFileShare } from './useFileShare';

const fileId = (file: CertificateFile): string =>
  file.kind === 'sheet'
    ? `sheet-${file.sheet}`
    : file.kind === 'word' || file.kind === 'pdf'
      ? `${file.kind}-${file.type}`
      : file.kind;

/**
 * The files of an issued client certificate (ADR-074 part 2-B): the Excel invoice, the takeoff
 * sheets, the materials sheet, and the Word / PDF documents — downloaded and shared from the
 * phone; and an edited Word picked from the phone replaces the system's for that version
 * (ADR-074 part 5-D1).
 */
export function CertificateFiles({
  projectId,
  certificate,
  api,
  share,
  pick = pickFile,
}: {
  projectId: string;
  certificate: Certificate;
  api: FinanceApi;
  share?: typeof shareFile | undefined;
  pick?: typeof pickFile | undefined;
}) {
  const { t } = useI18n();
  const theme = useTheme();
  const files = useFileShare(share);
  const [documents, setDocuments] = useState<CertificateDocumentStatus[]>([]);
  const [askPdf, setAskPdf] = useState<CertificateDocumentType | null>(null);
  const [making, setMaking] = useState(false);
  const [uploading, setUploading] = useState<CertificateDocumentType | null>(null);
  const [uploadError, setUploadError] = useState<{
    key: MessageKey;
    params?: Record<string, string>;
  } | null>(null);
  const number = certificate.number ?? 0;
  const { version } = certificate;

  const loadDocuments = useCallback(async () => {
    try {
      setDocuments((await api.documents(projectId, certificate.id, version)).documents);
    } catch {
      setDocuments([]);
    }
  }, [api, certificate.id, projectId, version]);

  useEffect(() => {
    void loadDocuments();
  }, [loadDocuments]);

  const download = (file: CertificateFile) =>
    void files.run(fileId(file), file.kind, certificateFileInfo(number, version, file), () =>
      api.certificateFile(projectId, certificate.id, version, file),
    );

  const makePdf = async (type: CertificateDocumentType) => {
    setMaking(true);
    files.setError(null);
    try {
      const status = await api.makePdf(projectId, certificate.id, type, version);
      setDocuments((current) => current.map((doc) => (doc.type === type ? status : doc)));
      setAskPdf(null);
    } catch (error) {
      files.setError(fileErrorKey(error, 'pdf'));
    } finally {
      setMaking(false);
    }
  };

  const uploadEdited = async (type: CertificateDocumentType) => {
    setUploadError(null);
    files.setError(null);
    try {
      const answer = await pick(['docx']);
      if (answer === null) return;
      if ('wrongType' in answer) {
        setUploadError({ key: 'certificates.documents.onlyDocx' });
        return;
      }
      if (tooBig(answer.file, CERTIFICATE_DOCUMENT_MAX_BYTES)) {
        setUploadError({
          key: 'certificates.documents.tooBig',
          params: { max: megabytes(CERTIFICATE_DOCUMENT_MAX_BYTES) },
        });
        return;
      }
      setUploading(type);
      const status = await api.uploadEdited(projectId, certificate.id, type, version, answer.file);
      setDocuments((current) => current.map((doc) => (doc.type === type ? status : doc)));
    } catch (error) {
      setUploadError({ key: fileActionErrorKey(error, 'docx') });
    } finally {
      setUploading(null);
    }
  };

  const button = (file: CertificateFile, label: string) => (
    <Button
      key={fileId(file)}
      variant="outline"
      icon="download"
      label={label}
      busy={files.busyId === fileId(file)}
      disabled={files.busyId !== null}
      onPress={() => download(file)}
      testID={`file-${fileId(file)}`}
    />
  );

  return (
    <Card testID="certificate-files">
      <SectionTitle>{t('mobileFinance.files')}</SectionTitle>
      <Text style={{ color: theme.muted }}>
        {t('mobileFinance.filesHint', { version: certificate.version })}
      </Text>
      {files.error ? (
        <Text style={{ color: theme.danger, fontWeight: '700' }} testID="files-error">
          {t(files.error)}
        </Text>
      ) : null}
      {uploadError ? (
        <Text style={{ color: theme.danger, fontWeight: '700' }} testID="files-upload-error">
          {t(uploadError.key, uploadError.params)}
        </Text>
      ) : null}
      <View style={styles.list}>
        {button({ kind: 'invoice' }, t('certificates.invoice.download'))}
        {TAKEOFF_SHEET_KINDS.map((sheet) =>
          button({ kind: 'sheet', sheet }, t(`certificates.sheets.${sheet}`)),
        )}
        {button({ kind: 'materials' }, t('certificates.materials.download'))}
      </View>
      <SectionTitle>{t('certificates.documents.title')}</SectionTitle>
      {CERTIFICATE_DOCUMENT_TYPES.map((type) => {
        const status = documents.find((doc) => doc.type === type);
        return (
          <View key={type} style={[styles.document, { borderColor: theme.border }]}>
            <Text style={{ color: theme.text, fontWeight: '800' }}>
              {t(`certificates.documents.types.${type}`)}
            </Text>
            {status && !status.templateReady ? (
              <Text style={{ color: theme.warning }}>
                {status.templateMissing.length > 0
                  ? t('certificates.documents.templateMissing')
                  : t('certificates.documents.templateNone')}{' '}
                {t('certificates.documents.askAdmin')}
              </Text>
            ) : null}
            <Text style={{ color: theme.muted }}>
              {status?.edited
                ? `${t('certificates.documents.edited')} ${status.edited.fileName} — ${status.edited.uploadedByName}`
                : t('certificates.documents.noEdited')}
            </Text>
            <Text style={{ color: theme.muted }}>
              {status?.pdf
                ? `${t('certificates.documents.pdfInfo')} ${status.pdf.createdByName}`
                : t('certificates.documents.noPdf')}
            </Text>
            <View style={styles.row}>
              {button({ kind: 'word', type }, t('certificates.documents.downloadWord'))}
              {status?.pdf
                ? button({ kind: 'pdf', type }, t('certificates.documents.downloadPdf'))
                : null}
              <Button
                variant="outline"
                icon="upload"
                label={
                  uploading === type
                    ? t('certificates.documents.uploading')
                    : t('certificates.documents.uploadEdited')
                }
                busy={uploading === type}
                disabled={uploading !== null || making}
                onPress={() => void uploadEdited(type)}
                testID={`file-upload-word-${type}`}
              />
              {status?.templateReady && askPdf !== type ? (
                <Button
                  variant="secondary"
                  label={t('certificates.documents.makePdf')}
                  disabled={making}
                  onPress={() => setAskPdf(type)}
                  testID={`file-make-pdf-${type}`}
                />
              ) : null}
            </View>
            {askPdf === type ? (
              <View style={styles.list}>
                <Text style={{ color: theme.text }}>
                  {status?.edited
                    ? t('certificates.documents.confirmEdited')
                    : t('certificates.documents.confirmSystem')}
                </Text>
                <View style={styles.row}>
                  <Button
                    grow
                    label={t('certificates.documents.confirmYes')}
                    busy={making}
                    onPress={() => void makePdf(type)}
                    testID={`file-make-pdf-yes-${type}`}
                  />
                  <Button
                    grow
                    variant="outline"
                    label={t('mobileFinance.cancel')}
                    onPress={() => setAskPdf(null)}
                  />
                </View>
              </View>
            ) : null}
          </View>
        );
      })}
    </Card>
  );
}

const styles = StyleSheet.create({
  list: { gap: spacing.sm },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  document: { borderTopWidth: 1, paddingTop: spacing.sm, gap: spacing.xs },
});
