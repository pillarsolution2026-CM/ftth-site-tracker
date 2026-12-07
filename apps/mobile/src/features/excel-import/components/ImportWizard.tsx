import { useMemo, useReducer, useState, type ReactNode } from 'react';
import { StyleSheet, Switch, Text, View } from 'react-native';
import { spacing, typography } from '@ftth/ui-tokens';
import { ltr, type MessageKey } from '@ftth/i18n';
import {
  REQUIRED_IMPORT_FIELDS,
  XLSX_IMPORT_MAX_BYTES,
  roundForDisplay,
  type ImportField,
  type ImportPreviewRow,
  type WorkOrderImportPreviewOptions,
  type WorkOrderImportPreviewResponse,
} from '@ftth/shared';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { Button } from '../../../shared/ui/Button';
import { Card, Pill } from '../../../shared/ui/Card';
import { TextField } from '../../../shared/ui/TextField';
import { useTheme } from '../../../shared/ui/theme';
import type { PickedFile, pickFile } from '../../../shared/device/pick-file';
import { invalidDetailsOf, previewErrorKey } from '../model/import-errors';
import {
  CONTRACTOR_IMPORT_FIELDS,
  CONTRACTOR_REQUIRED_FIELDS,
  INITIAL_WIZARD_STATE,
  STANDARD_IMPORT_FIELDS,
  commitBlockers,
  deriveSelection,
  hasErrors,
  hasWarnings,
  isDraftApplied,
  mappingProblems,
  previewOptionsFromDraft,
  wizardReducer,
  type WizardState,
} from '../model/import-wizard';
import { fileIssueText, invalidReasonText, rowIssueText } from '../model/issue-messages';

const ROW_FILTERS = ['all', 'errors', 'warnings', 'excluded'] as const;
type RowFilter = (typeof ROW_FILTERS)[number];
const PAGE = 30;
const MB = (bytes: number) => `${String(Math.round(bytes / 1048576))} MB`;

export interface ImportWizardProps {
  kind: 'contract' | 'contractor';
  title: string;
  /** Shown above the file step (the contractor and date of a new registration). */
  before?: ReactNode;
  /** False while the step above is incomplete: no file can be picked yet. */
  ready?: boolean;
  /** Contract: the BOQ lines the import replaces (the admin must confirm). */
  existingLines?: number;
  pick: typeof pickFile;
  preview: (
    file: PickedFile,
    options: WorkOrderImportPreviewOptions,
  ) => Promise<WorkOrderImportPreviewResponse>;
  /** Sends the decisions; null when the state does not give a payload. */
  commit: (file: PickedFile, state: WizardState) => Promise<void> | null;
  /** The text of a failed commit other than IMPORT_INVALID (the contract / contractor words). */
  commitErrorText: (error: unknown) => string;
  onCancel: () => void;
}

/**
 * The web's Excel import on the phone (ADR-074 part 5-D2), for a contract BOQ or a subcontractor
 * sheet: pick an .xlsx (10 MB at most), the server reads it (nothing saved), check the sheet,
 * header row and columns (re-read after a change), the summary, repeated codes (contract), each
 * row with its issues (leave rows out, or every row with errors), then confirm. The server reads
 * the same file again on commit and refuses it if anything changed.
 */
export function ImportWizard(props: ImportWizardProps) {
  const { kind, title, before, ready = true, existingLines, pick } = props;
  const { t } = useI18n();
  const theme = useTheme();
  const [state, dispatch] = useReducer(wizardReducer, INITIAL_WIZARD_STATE);
  const [file, setFile] = useState<PickedFile | null>(null);
  const [reading, setReading] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [problem, setProblem] = useState<{
    key: MessageKey;
    params?: Record<string, string>;
  } | null>(null);
  const [commitError, setCommitError] = useState<unknown>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [openField, setOpenField] = useState<ImportField | null>(null);
  const [filter, setFilter] = useState<RowFilter>('all');
  const [shown, setShown] = useState(PAGE);

  const contractor = kind === 'contractor';
  const fields = contractor ? CONTRACTOR_IMPORT_FIELDS : STANDARD_IMPORT_FIELDS;
  const required = contractor ? CONTRACTOR_REQUIRED_FIELDS : REQUIRED_IMPORT_FIELDS;
  const selection = useMemo(() => deriveSelection(state), [state]);
  const blockers = useMemo(() => commitBlockers(state, { target: kind }), [state, kind]);
  const draftApplied = isDraftApplied(state);
  const { preview, draft } = state;

  const read = async (chosen: PickedFile, options: WorkOrderImportPreviewOptions) => {
    setReading(true);
    setProblem(null);
    setCommitError(null);
    try {
      dispatch({ type: 'previewLoaded', preview: await props.preview(chosen, options) });
      setShown(PAGE);
    } catch (error) {
      setProblem({ key: previewErrorKey(error) });
    } finally {
      setReading(false);
    }
  };

  const choose = async () => {
    setProblem(null);
    try {
      const answer = await pick(['xlsx']);
      if (answer === null) return;
      dispatch({ type: 'reset' });
      setFile(null);
      setConfirmed(false);
      if ('wrongType' in answer) {
        setProblem({ key: 'admin.contracts.invoiceTemplate.onlyXlsx' });
        return;
      }
      if (answer.file.size !== null && answer.file.size > XLSX_IMPORT_MAX_BYTES) {
        setProblem({ key: 'import.upload.tooBig', params: { max: MB(XLSX_IMPORT_MAX_BYTES) } });
        return;
      }
      setFile(answer.file);
      await read(answer.file, {});
    } catch (error) {
      setProblem({ key: previewErrorKey(error) });
    }
  };

  const submit = async () => {
    if (!file) return;
    const sending = props.commit(file, state);
    if (!sending) return;
    setCommitting(true);
    setCommitError(null);
    try {
      await sending;
    } catch (error) {
      setCommitError(error);
    } finally {
      setCommitting(false);
    }
  };

  const invalid = commitError === null ? undefined : invalidDetailsOf(commitError);
  const needsConfirm = kind === 'contract' && !confirmed;
  const rows = preview?.rows ?? [];
  const filtered = rows.filter((row) =>
    filter === 'all'
      ? true
      : filter === 'errors'
        ? hasErrors(row)
        : filter === 'warnings'
          ? hasWarnings(row)
          : selection.excluded.has(row.rowNumber),
  );
  const problems = draft ? mappingProblems(draft.mapping, required) : null;
  const columnText = (index: number | null) => {
    if (index === null) return t('import.mapping.notMapped');
    const column = preview?.columns.find((c) => c.index === index);
    return column ? `${column.letter} — ${column.header || t('import.mapping.noHeader')}` : '—';
  };

  const rowCard = (row: ImportPreviewRow) => {
    const out = selection.excluded.has(row.rowNumber);
    return (
      <View
        key={row.rowNumber}
        style={[styles.row, { borderColor: theme.border, opacity: out ? 0.6 : 1 }]}
        testID={`import-row-${String(row.rowNumber)}`}
      >
        <View style={styles.line}>
          <Switch
            value={!out}
            onValueChange={() => dispatch({ type: 'toggleRow', rowNumber: row.rowNumber })}
            accessibilityLabel={t('import.rows.includeRow', { row: row.rowNumber })}
            testID={`import-row-include-${String(row.rowNumber)}`}
          />
          <Text style={{ color: theme.text, fontWeight: '800' }}>
            {t('import.rows.rowNumber')} {ltr(row.rowNumber)} · {ltr(row.raw.code ?? '—')}
          </Text>
          {row.kind === 'heading' ? (
            <Pill label={t('import.rows.headingBadge')} tone="neutral" />
          ) : null}
          {row.kind === 'skipped' ? (
            <Pill label={t('import.rows.skippedBadge')} tone="neutral" />
          ) : null}
          {out ? <Pill label={t('import.rows.excludedBadge')} tone="warning" /> : null}
        </View>
        <Text style={{ color: theme.text }}>{row.raw.description ?? '—'}</Text>
        {row.kind !== 'heading' ? (
          // One fact per line (owner trial 2026-12-07): a Latin unit such as
          // «BULDING (1 to 8 unit/flat per building)» mixed with Arabic labels and numbers in one
          // sentence was shuffled by the iPhone. Each value is isolated left-to-right.
          <View style={styles.facts} testID={`import-row-facts-${String(row.rowNumber)}`}>
            <Text style={{ color: theme.muted }}>
              {t('items.unit')}: {ltr(row.raw.unit ?? '—')}
            </Text>
            {contractor ? (
              <Text style={{ color: theme.muted }}>
                {t('contractors.scope.label')}: {row.scope ?? t('contractors.scope.whole')}
              </Text>
            ) : null}
            <View style={styles.line}>
              <Text style={{ color: theme.muted }}>
                {t('items.quantity')}: {ltr(row.raw.quantity ?? '—')}
              </Text>
              <Text style={{ color: theme.muted }}>
                {t('items.unitPrice')}: {ltr(row.raw.unitPrice ?? '—')}
              </Text>
              {row.amount !== null ? (
                <Text style={{ color: theme.muted }}>
                  {t('items.amount')}: {ltr(row.amount)}
                </Text>
              ) : null}
            </View>
          </View>
        ) : null}
        {row.issues.map((issue, index) => (
          <Text
            key={`${issue.code}-${String(index)}`}
            style={{ color: issue.severity === 'error' ? theme.danger : theme.warning }}
          >
            {issue.severity === 'error' ? '⚠' : '▲'}{' '}
            {issue.severity === 'error' ? t('import.severity.error') : t('import.severity.warning')}
            : {rowIssueText(issue, t)}
          </Text>
        ))}
      </View>
    );
  };

  return (
    <View style={styles.wizard} testID="import-wizard">
      <View style={styles.line}>
        <Button
          variant="ghost"
          icon="chevronBack"
          label={t('admin.contracts.import.cancel')}
          onPress={props.onCancel}
        />
      </View>
      <Text style={[styles.title, { color: theme.text }]}>{title}</Text>
      {before}

      <Card>
        <Text style={[styles.section, { color: theme.text }]}>{t('import.upload.title')}</Text>
        <Text style={{ color: theme.muted }}>{t('import.upload.explain')}</Text>
        {problem ? (
          <Text style={{ color: theme.danger, fontWeight: '700' }} testID="import-problem">
            {t(problem.key, problem.params)}
          </Text>
        ) : null}
        <Button
          variant="secondary"
          icon="folder"
          label={
            reading
              ? t('import.upload.reading', { name: file?.name ?? '' })
              : t('import.upload.choose')
          }
          busy={reading}
          disabled={!ready || reading || committing}
          onPress={() => void choose()}
          testID="import-pick"
        />
        {file && !reading ? (
          <Text style={[styles.ltr, { color: theme.muted }]}>{file.name}</Text>
        ) : null}
      </Card>

      {preview && draft && problems ? (
        <>
          <Card testID="import-mapping">
            <Text style={[styles.section, { color: theme.text }]}>{t('import.mapping.title')}</Text>
            {preview.fileIssues.map((issue, index) => (
              <Text key={`${issue.code}-${String(index)}`} style={{ color: theme.danger }}>
                ⚠ {fileIssueText(issue, t)}
              </Text>
            ))}
            <Text style={{ color: theme.text, fontWeight: '700' }}>
              {t('import.mapping.sheet')}
            </Text>
            <View style={styles.line}>
              {preview.sheets.map((sheet) => (
                <Button
                  key={sheet.name}
                  variant={draft.sheetName === sheet.name ? 'primary' : 'outline'}
                  label={sheet.name}
                  onPress={() => dispatch({ type: 'setSheet', sheetName: sheet.name })}
                  testID={`import-sheet-${sheet.name}`}
                />
              ))}
            </View>
            <TextField
              label={t('import.mapping.headerRow')}
              value={draft.headerRow === null ? '' : String(draft.headerRow)}
              onChangeText={(text) => {
                const parsed = Number.parseInt(text, 10);
                dispatch({
                  type: 'setHeaderRow',
                  headerRow: Number.isInteger(parsed) && parsed >= 1 ? parsed : null,
                });
              }}
              keyboardType="number-pad"
              ltr
              testID="import-header-row"
            />
            {fields.map((field) => {
              const value = draft.mapping[field];
              const isRequired = required.includes(field);
              const bad =
                isRequired && value === null
                  ? t('import.mapping.required')
                  : value !== null && problems.duplicated.includes(value)
                    ? t('import.mapping.usedTwice')
                    : null;
              return (
                <View key={field} style={styles.field} testID={`import-field-${field}`}>
                  <Text style={{ color: theme.text, fontWeight: '700' }}>
                    {t(`import.fields.${field}`)}
                    {isRequired ? ' *' : ''}:{' '}
                    <Text style={{ fontWeight: '400' }}>{columnText(value)}</Text>
                  </Text>
                  {bad ? <Text style={{ color: theme.danger }}>{bad}</Text> : null}
                  <Button
                    variant="ghost"
                    label={
                      openField === field ? t('mobileDrawings.done') : t('mobileDrawings.change')
                    }
                    onPress={() => setOpenField(openField === field ? null : field)}
                    testID={`import-field-change-${field}`}
                  />
                  {openField === field ? (
                    <View style={styles.line}>
                      {[null, ...preview.columns.map((column) => column.index)].map((index) => (
                        <Button
                          key={index === null ? 'none' : String(index)}
                          variant={value === index ? 'primary' : 'outline'}
                          label={columnText(index)}
                          onPress={() => {
                            dispatch({ type: 'setMapping', field, column: index });
                            setOpenField(null);
                          }}
                          testID={`import-column-${field}-${index === null ? 'none' : String(index)}`}
                        />
                      ))}
                    </View>
                  ) : null}
                </View>
              );
            })}
            <Text style={{ color: theme.muted }}>
              {t('import.mapping.requiredHint')}
              {contractor ? ` ${t('contractors.import.mappingNote')}` : ''}
            </Text>
            {!draftApplied ? (
              <Text style={{ color: theme.warning }}>{t('import.mapping.unapplied')}</Text>
            ) : null}
            <Button
              variant="outline"
              icon="refresh"
              label={t('import.mapping.reread')}
              busy={reading}
              disabled={reading || draftApplied || !file}
              onPress={() => {
                if (file) void read(file, previewOptionsFromDraft(state, contractor));
              }}
              testID="import-reread"
            />
          </Card>

          <Card testID="import-summary">
            <Text style={[styles.section, { color: theme.text }]}>{t('import.summary.title')}</Text>
            <Text style={{ color: theme.text }}>
              {t('import.summary.total')}: {ltr(selection.counts.total)} ·{' '}
              {t('import.summary.included')}: {ltr(selection.counts.included)} ·{' '}
              {t('import.summary.headings')}: {ltr(selection.counts.headingRows)}
              {selection.counts.skippedRows > 0
                ? ` · ${t('import.summary.skipped')}: ${ltr(selection.counts.skippedRows)}`
                : ''}
            </Text>
            <Text style={{ color: theme.text }}>
              {t('import.summary.errors')}: {ltr(selection.counts.errorRows)} ·{' '}
              {t('import.summary.warnings')}: {ltr(selection.counts.warningRows)}
            </Text>
            <Text style={{ color: theme.text, fontWeight: '800' }} testID="import-total">
              {t('import.summary.computedTotal')}: {ltr(roundForDisplay(selection.total, 2))}
            </Text>
          </Card>

          {kind === 'contract' && preview.summary.duplicateCodes.length > 0 ? (
            <Card testID="import-duplicates">
              <Text style={[styles.section, { color: theme.text }]}>
                {t('import.duplicates.title')}
              </Text>
              <Text style={{ color: theme.muted }}>{t('import.duplicates.explain')}</Text>
              {preview.summary.duplicateCodes.map((duplicate) => (
                <View key={duplicate.code} style={[styles.row, { borderColor: theme.border }]}>
                  <Text style={{ color: theme.text, fontWeight: '700' }}>
                    {ltr(duplicate.code)} —{' '}
                    {t('import.duplicates.rows', { rows: duplicate.rowNumbers.join(', ') })}
                  </Text>
                  {selection.unresolvedDuplicates.includes(duplicate.code) ? (
                    <Text style={{ color: theme.warning }}>
                      {t('import.duplicates.needsDecision')}
                    </Text>
                  ) : null}
                  <View style={styles.line}>
                    {(['exclude', 'keep'] as const).map((decision) => (
                      <Button
                        key={decision}
                        grow
                        variant={
                          state.decisions[duplicate.code] === decision ? 'primary' : 'outline'
                        }
                        label={t(`import.duplicates.decisions.${decision}`)}
                        onPress={() => dispatch({ type: 'decide', code: duplicate.code, decision })}
                        testID={`import-dup-${duplicate.code}-${decision}`}
                      />
                    ))}
                  </View>
                </View>
              ))}
            </Card>
          ) : null}

          <Card testID="import-rows">
            <Text style={[styles.section, { color: theme.text }]}>{t('import.rows.title')}</Text>
            <View style={styles.line}>
              {ROW_FILTERS.map((value) => (
                <Button
                  key={value}
                  variant={filter === value ? 'primary' : 'outline'}
                  label={t(`import.rows.filters.${value}`)}
                  onPress={() => {
                    setFilter(value);
                    setShown(PAGE);
                  }}
                  testID={`import-filter-${value}`}
                />
              ))}
            </View>
            <View style={styles.line}>
              <Switch
                value={state.excludeErrorRows}
                onValueChange={(value) => dispatch({ type: 'setExcludeErrorRows', value })}
                testID="import-exclude-errors"
              />
              <Text style={{ color: theme.text, flexShrink: 1 }}>
                {t('import.rows.excludeErrors')}
              </Text>
            </View>
            {filtered.length === 0 ? (
              <Text style={{ color: theme.muted }}>{t('import.rows.none')}</Text>
            ) : null}
            {filtered.slice(0, shown).map(rowCard)}
            {filtered.length > shown ? (
              <Button
                variant="outline"
                label={t('mobilePeople.showMore', { count: filtered.length - shown })}
                onPress={() => setShown(shown + PAGE)}
              />
            ) : null}
          </Card>

          <Card>
            {kind === 'contract' ? (
              <>
                <Text style={{ color: theme.warning, fontWeight: '700' }}>
                  {t('admin.contracts.import.replaceWarning')}
                </Text>
                <View style={styles.line}>
                  <Switch
                    value={confirmed}
                    onValueChange={setConfirmed}
                    testID="import-confirm-replace"
                  />
                  <Text style={{ color: theme.text, flexShrink: 1 }}>
                    {t('admin.contracts.import.confirmReplace', { count: existingLines ?? 0 })}
                  </Text>
                </View>
              </>
            ) : null}
            {invalid !== undefined ? (
              <View testID="import-invalid">
                <Text style={{ color: theme.danger, fontWeight: '800' }}>
                  {t('errors.IMPORT_INVALID')}
                </Text>
                {invalid ? (
                  <>
                    <Text style={{ color: theme.danger }}>
                      {invalidReasonText(invalid.reason, t)}
                    </Text>
                    {invalid.fileIssues.map((issue, index) => (
                      <Text key={`${issue.code}-${String(index)}`} style={{ color: theme.danger }}>
                        • {fileIssueText(issue, t)}
                      </Text>
                    ))}
                    {invalid.duplicateCodes.length > 0 ? (
                      <Text style={{ color: theme.danger }}>
                        {t('import.invalid.duplicateCodes')}{' '}
                        {invalid.duplicateCodes.map((code) => ltr(code)).join(', ')}
                      </Text>
                    ) : null}
                    {invalid.rows.slice(0, 20).map((row) => (
                      <Text key={row.rowNumber} style={{ color: theme.danger }}>
                        • {t('import.invalid.row', { row: row.rowNumber })}:{' '}
                        {row.issues.map((issue) => rowIssueText(issue, t)).join(' · ')}
                      </Text>
                    ))}
                    {invalid.rows.length > 20 ? (
                      <Text style={{ color: theme.danger }}>
                        {t('import.invalid.moreRows', { count: invalid.rows.length - 20 })}
                      </Text>
                    ) : null}
                  </>
                ) : null}
              </View>
            ) : commitError !== null ? (
              <Text style={{ color: theme.danger, fontWeight: '700' }} testID="import-commit-error">
                {props.commitErrorText(commitError)}
              </Text>
            ) : null}
            {blockers.length > 0 ? (
              <View testID="import-blockers">
                <Text style={{ color: theme.warning, fontWeight: '700' }}>
                  {t('import.blockers.title')}
                </Text>
                {blockers.map((blocker) => (
                  <Text key={blocker} style={{ color: theme.warning }}>
                    • {t(`import.blockers.${blocker}`)}
                  </Text>
                ))}
              </View>
            ) : null}
            {needsConfirm ? (
              <Text style={{ color: theme.muted }}>{t('admin.contracts.import.needConfirm')}</Text>
            ) : null}
            <Button
              icon="check"
              label={
                committing
                  ? contractor
                    ? t('contractors.import.committing')
                    : t('admin.contracts.import.committing')
                  : contractor
                    ? t('contractors.import.commit')
                    : t('admin.contracts.import.commit')
              }
              busy={committing}
              disabled={blockers.length > 0 || committing || reading || needsConfirm}
              onPress={() => void submit()}
              testID="import-commit"
            />
          </Card>
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wizard: { gap: spacing.md },
  title: { fontSize: typography.size.xl, fontWeight: '800' },
  section: { fontSize: typography.size.lg, fontWeight: '800' },
  line: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, alignItems: 'center' },
  field: { gap: 2, marginTop: spacing.xs },
  row: { borderTopWidth: 1, paddingTop: spacing.sm, gap: spacing.xs },
  facts: { gap: 2 },
  ltr: { writingDirection: 'ltr' },
});
