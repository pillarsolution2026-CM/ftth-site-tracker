import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { spacing } from '@ftth/ui-tokens';
import { ltr, type MessageKey } from '@ftth/i18n';
import type { WorkOrderSite } from '@ftth/shared';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { Button } from '../../../shared/ui/Button';
import { DiscardConfirm, useDiscardGuard, useLeaveGuard } from '../../../shared/ui/DiscardConfirm';
import { Card, SectionTitle } from '../../../shared/ui/Card';
import { TextField } from '../../../shared/ui/TextField';
import { useTheme } from '../../../shared/ui/theme';
import type { pickFile } from '../../../shared/device/pick-file';
import { ApiError } from '../../auth/api/api-client';
import type { WorkOrdersApi } from '../api/work-orders-api';
import {
  addRow,
  mergeTableNames,
  removeRow,
  renameRow,
  rowsChanged,
  rowsFromSites,
  sitesPayload,
  tooManyRows,
  validateRows,
  type SiteRow,
  type SiteRowErrors,
} from '../model/sites';

const PAGE = 30;

const isConflict = (error: unknown): boolean => {
  if (!(error instanceof ApiError)) return false;
  const reason = (error.details as { reason?: unknown } | undefined)?.reason;
  return reason === 'VERSION_MISMATCH' || reason === 'SITE_NOT_FOUND';
};

const errorKey = (error: unknown): MessageKey =>
  error instanceof ApiError ? (`errors.${error.code}` as MessageKey) : 'errors.INTERNAL';

/**
 * «المواقع» of the work order (ADR-049, ADR-075). «تعديل المواقع» offers both ways, the user picks
 * (owner «الطريقتين ويختار بينهم»): type the names one by one, or upload an .xlsx whose first
 * column holds them (the server reads it, nothing saved). «حفظ» replaces the whole list.
 */
export function SitesSection({
  projectId,
  workOrderId,
  version,
  api,
  pick,
  onSaved,
}: {
  projectId: string;
  workOrderId: string;
  /** The work order's version: the save sends it (a change meanwhile is refused). */
  version: number;
  api: Pick<WorkOrdersApi, 'getSites' | 'replaceSites' | 'previewSitesTable'>;
  pick: typeof pickFile;
  /** The work order's version changed: read it again. */
  onSaved: () => Promise<void>;
}) {
  const { t } = useI18n();
  const theme = useTheme();
  const [saved, setSaved] = useState<WorkOrderSite[]>([]);
  const [loadProblem, setLoadProblem] = useState<MessageKey | null>(null);
  const [editing, setEditing] = useState(false);
  const [rows, setRows] = useState<SiteRow[]>([]);
  const [errors, setErrors] = useState<SiteRowErrors>({});
  const [reading, setReading] = useState(false);
  const [tableNote, setTableNote] = useState<{ added: number; skipped: number } | null>(null);
  const [problem, setProblem] = useState<MessageKey | null>(null);
  const [conflict, setConflict] = useState(false);
  const [saving, setSaving] = useState(false);
  const [shown, setShown] = useState(PAGE);
  // Something typed is asked about before it is dropped (owner trial 2026-12-21).
  const discard = useDiscardGuard();
  const entered = editing && rowsChanged(rows, saved);
  useLeaveGuard(entered);

  const load = useCallback(async () => {
    try {
      setSaved((await api.getSites(projectId, workOrderId)).items);
      setLoadProblem(null);
    } catch (error) {
      setLoadProblem(errorKey(error));
    }
  }, [api, projectId, workOrderId]);

  useEffect(() => {
    void load();
  }, [load, version]);

  const start = () => {
    setRows(rowsFromSites(saved));
    setErrors({});
    setTableNote(null);
    setProblem(null);
    setConflict(false);
    setEditing(true);
  };

  const readTable = async () => {
    setProblem(null);
    setTableNote(null);
    try {
      const answer = await pick(['xlsx']);
      if (answer === null) return;
      if ('wrongType' in answer) {
        setProblem('admin.contracts.invoiceTemplate.onlyXlsx');
        return;
      }
      setReading(true);
      const result = await api.previewSitesTable(projectId, workOrderId, answer.file);
      const merged = mergeTableNames(rows, result.names);
      setRows(merged.rows);
      setTableNote({
        added: result.names.length - merged.skipped,
        skipped: merged.skipped + result.repeated.length,
      });
    } catch (error) {
      setProblem(errorKey(error));
    } finally {
      setReading(false);
    }
  };

  const save = async () => {
    const found = validateRows(rows);
    setErrors(found);
    if (Object.keys(found).length > 0 || tooManyRows(rows)) return;
    setSaving(true);
    setProblem(null);
    setConflict(false);
    try {
      const answer = await api.replaceSites(projectId, workOrderId, sitesPayload(rows, version));
      setSaved(answer.items);
      setEditing(false);
      await onSaved();
    } catch (error) {
      if (isConflict(error)) setConflict(true);
      else setProblem(errorKey(error));
    } finally {
      setSaving(false);
    }
  };

  const reload = async () => {
    setConflict(false);
    setEditing(false);
    await onSaved();
    await load();
  };

  return (
    <Card testID="wo-sites">
      <SectionTitle>
        {t('sites.title')} ({ltr(saved.length)})
      </SectionTitle>
      {loadProblem ? (
        <Text style={{ color: theme.danger, fontWeight: '700' }}>{t(loadProblem)}</Text>
      ) : null}
      {!editing ? (
        <>
          {saved.length === 0 && loadProblem === null ? (
            <Text style={{ color: theme.muted }}>{t('sites.empty')}</Text>
          ) : null}
          {saved.slice(0, shown).map((site, index) => (
            <Text key={site.id} style={{ color: theme.text }} testID={`wo-site-${site.id}`}>
              {ltr(index + 1)}. {site.name}
            </Text>
          ))}
          {saved.length > shown ? (
            <Button
              variant="outline"
              label={t('mobilePeople.showMore', { count: saved.length - shown })}
              onPress={() => setShown(shown + PAGE)}
            />
          ) : null}
          <Button
            variant="secondary"
            icon="pencil"
            label={t('sites.edit')}
            onPress={start}
            testID="wo-sites-edit"
          />
        </>
      ) : (
        <View style={styles.editor} testID="wo-sites-editor">
          <Text style={{ color: theme.muted }}>{t('mobileWorkOrders.sitesHint')}</Text>
          {rows.map((row, index) => {
            const rowError = errors[row.key];
            return (
              <View key={row.key} style={styles.row}>
                <View style={styles.name}>
                  <TextField
                    label={t('sites.nameOf', { n: index + 1 })}
                    value={row.name}
                    onChangeText={(text) => setRows((current) => renameRow(current, row.key, text))}
                    error={rowError ? t(rowError) : undefined}
                    testID={`wo-site-name-${String(index + 1)}`}
                  />
                </View>
                <Button
                  variant="ghost"
                  icon="close"
                  label={t('common.delete')}
                  onPress={() => setRows((current) => removeRow(current, row.key))}
                  testID={`wo-site-remove-${String(index + 1)}`}
                />
              </View>
            );
          })}
          <Button
            variant="outline"
            icon="plus"
            label={t('sites.add')}
            onPress={() => setRows((current) => addRow(current))}
            testID="wo-site-add"
          />
          <Button
            variant="outline"
            icon="upload"
            label={reading ? t('sites.readingTable') : t('sites.uploadTable')}
            busy={reading}
            disabled={reading || saving}
            onPress={() => void readTable()}
            testID="wo-sites-table"
          />
          <Text style={{ color: theme.muted }}>{t('sites.uploadHint')}</Text>
          {tableNote ? (
            <Text style={{ color: theme.success }} testID="wo-sites-table-note">
              {t('sites.tableAdded', { added: tableNote.added, skipped: tableNote.skipped })}
            </Text>
          ) : null}
          {tooManyRows(rows) ? (
            <Text style={{ color: theme.danger }}>{t('sites.tooMany')}</Text>
          ) : null}
          {problem ? (
            <Text style={{ color: theme.danger, fontWeight: '700' }} testID="wo-sites-problem">
              {t(problem)}
            </Text>
          ) : null}
          {conflict ? (
            <View style={styles.editor}>
              <Text style={{ color: theme.danger }}>{t('workOrders.conflictOnUpdate')}</Text>
              <Button
                variant="outline"
                icon="refresh"
                label={t('workOrders.reload')}
                onPress={() => void reload()}
              />
            </View>
          ) : null}
          <View style={styles.buttons}>
            <Button
              grow
              icon="check"
              label={saving ? t('common.saving') : t('common.save')}
              busy={saving}
              disabled={saving || reading || !rowsChanged(rows, saved)}
              onPress={() => void save()}
              testID="wo-sites-save"
            />
            <Button
              grow
              variant="outline"
              label={t('mobileFinance.cancel')}
              onPress={() => discard.guard(entered, () => setEditing(false))}
              testID="wo-sites-cancel"
            />
          </View>
          <DiscardConfirm guard={discard} />
        </View>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  editor: { gap: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing.xs },
  name: { flex: 1 },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
});
