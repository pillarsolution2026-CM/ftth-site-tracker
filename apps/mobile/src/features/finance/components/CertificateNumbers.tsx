import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import type { CertificateNumberEdit, CertificateNumberRow } from '@ftth/shared';
import { ltr } from '@ftth/i18n';
import { minTouchTarget, spacing, typography } from '@ftth/ui-tokens';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { Button } from '../../../shared/ui/Button';
import { Card, SectionTitle } from '../../../shared/ui/Card';
import { Icon } from '../../../shared/ui/Icon';
import { useTheme } from '../../../shared/ui/theme';
import { ltrText } from '../../../shared/ui/ltr-text';
import type { FinanceApi } from '../api/finance-api';
import { NUMBER_MAX, groupNumberRows, parseNumber, type NumberGroup } from '../model/numbers';
import { ProblemCard } from './ProblemCard';
import { useCertificateNumbers } from './useCertificateNumbers';

/**
 * «ترقيم الأزبلت» (ADR-097): the As-Built numbers of the boxes and رينج, by site and cabinet. The
 * design number stays beside the new one. A draft's numbers are editable and saved on their own;
 * a revision's go in the revision request (`onEdits`); an issued version's are frozen and only
 * read.
 */
export function CertificateNumbers({
  projectId,
  certificateId,
  version,
  api,
  mode,
  siteNames,
  onEdits,
  onDirty,
  onSaved,
}: {
  projectId: string;
  certificateId: string;
  /** The certificate's version, read by the screen: a save goes with it. */
  version: number;
  api: FinanceApi;
  mode: 'draft' | 'revise' | 'frozen';
  /** Site names by id; a site without one shows no name. */
  siteNames: ReadonlyMap<string, string>;
  onEdits?: ((edits: CertificateNumberEdit[]) => void) | undefined;
  /** Numbers typed and not saved (a draft): the screen holds the issue back. */
  onDirty?: ((dirty: boolean) => void) | undefined;
  /** A save raised the certificate's version: the screen reads it again. */
  onSaved?: (() => void) | undefined;
}) {
  const { t } = useI18n();
  const theme = useTheme();
  const state = useCertificateNumbers({
    api,
    projectId,
    certificateId,
    baseline: mode === 'revise' ? 'frozen' : 'proposed',
    onEdits,
  });
  const editable = mode !== 'frozen';
  const { dirty } = state;
  useEffect(() => {
    onDirty?.(dirty);
    return () => onDirty?.(false);
    // Only a change of dirtiness is told; the callback is the screen's setter.
  }, [dirty]);
  const hasInvalid = state.problems.size > 0;
  return (
    <Card testID="certificate-numbers">
      <SectionTitle>{t('certificates.numbers.title')}</SectionTitle>
      <Text style={{ color: theme.muted }}>
        {mode === 'frozen'
          ? t('certificates.numbers.frozen')
          : mode === 'revise'
            ? t('certificates.numbers.revise')
            : t('certificates.numbers.hint')}
      </Text>
      {state.loading ? (
        <Text style={{ color: theme.muted }} testID="numbers-loading">
          {t('certificates.numbers.loading')}
        </Text>
      ) : null}
      {state.problem ? (
        <ProblemCard problem={state.problem} onRetry={() => void state.reload()} />
      ) : null}
      {!state.loading && state.problem === null && state.rows.length === 0 ? (
        <Text style={{ color: theme.muted }} testID="numbers-empty">
          {t('certificates.numbers.empty')}
        </Text>
      ) : null}
      {state.swapped ? (
        <Text
          accessibilityRole="alert"
          style={{ color: theme.text, fontWeight: '700' }}
          testID="numbers-swapped"
        >
          {t('certificates.numbers.swapped', { code: ltr(state.swapped) })}
        </Text>
      ) : null}
      {groupNumberRows(state.rows).map((group) => (
        <Group
          key={group.key}
          group={group}
          siteName={siteNames.get(group.siteId) ?? null}
          editable={editable}
          problems={state.problems}
          onType={state.type}
        />
      ))}
      {state.saved ? (
        <Text style={{ color: theme.success, fontWeight: '700' }} testID="numbers-saved">
          {t('certificates.numbers.saved')}
        </Text>
      ) : null}
      {editable && state.rows.length > 0 ? (
        <View style={styles.row}>
          <Button
            variant="outline"
            icon="refresh"
            label={t('certificates.numbers.reset')}
            onPress={state.reset}
            testID="numbers-reset"
          />
          {mode === 'draft' ? (
            <Button
              icon="check"
              label={t('certificates.numbers.save')}
              busy={state.saving}
              disabled={!state.dirty || hasInvalid}
              onPress={() =>
                void state.save(version).then((failed) => {
                  const changed =
                    failed?.kind === 'conflict' && failed.reason === 'VERSION_CHANGED';
                  if (failed === null || changed) onSaved?.();
                })
              }
              testID="numbers-save"
            />
          ) : null}
        </View>
      ) : null}
    </Card>
  );
}

function Group({
  group,
  siteName,
  editable,
  problems,
  onType,
}: {
  group: NumberGroup;
  siteName: string | null;
  editable: boolean;
  problems: ReadonlyMap<string, 'DUPLICATE' | 'OUT_OF_SEQUENCE'>;
  onType: (featureId: string, number: number) => void;
}) {
  const { t } = useI18n();
  const theme = useTheme();
  return (
    <View style={[styles.group, { borderColor: theme.border }]} testID={`numbers-${group.key}`}>
      <Text style={{ color: theme.text, fontWeight: '800' }}>
        {siteName ? `${siteName} · ` : ''}
        {t('certificates.numbers.cabinet')} {ltr(group.cabinetName)}
      </Text>
      {group.rows.map((row) => (
        <NumberRow
          key={row.featureId}
          row={row}
          editable={editable}
          problem={problems.get(row.featureId)}
          onType={onType}
        />
      ))}
    </View>
  );
}

function NumberRow({
  row,
  editable,
  problem,
  onType,
}: {
  row: CertificateNumberRow;
  editable: boolean;
  problem: 'DUPLICATE' | 'OUT_OF_SEQUENCE' | undefined;
  onType: (featureId: string, number: number) => void;
}) {
  const { t } = useI18n();
  const theme = useTheme();
  const [text, setText] = useState(String(row.number));
  // The number changed from outside (a swap, the proposed order): the box shows it.
  useEffect(() => {
    setText(String(row.number));
  }, [row.number]);
  const wrongText = text !== String(row.number) && parseNumber(text) === null;
  const settle = () => {
    const number = parseNumber(text);
    if (number === null) return;
    if (number !== row.number) onType(row.featureId, number);
  };
  const kind = t(`certificates.numbers.kind.${row.kind}`);
  const shownError = wrongText
    ? t('certificates.numbers.invalidNumber')
    : problem
      ? t(`certificates.checks.numberProblem.${problem}`)
      : null;
  const step = (delta: number) => {
    const next = row.number + delta;
    if (next >= 1 && next <= NUMBER_MAX) onType(row.featureId, next);
  };
  return (
    <View style={[styles.item, { borderColor: theme.border }]} testID={`number-row-${row.code}`}>
      <Text style={{ color: theme.text, fontWeight: '700' }}>
        {kind} ·{' '}
        {row.planCode === null ? (
          t('certificates.numbers.noPlan')
        ) : (
          <>
            {t('certificates.numbers.plan')}: <Text style={styles.ltr}>{row.planCode}</Text>
          </>
        )}
      </Text>
      <View style={styles.row}>
        {editable ? (
          <View style={styles.stepper}>
            <StepButton
              symbol="−"
              label={t('mobileFinance.numberDown')}
              disabled={row.number <= 1}
              onPress={() => step(-1)}
              testID={`number-down-${row.code}`}
            />
            <TextInput
              value={text}
              onChangeText={setText}
              onBlur={settle}
              onSubmitEditing={settle}
              keyboardType="number-pad"
              inputMode="numeric"
              maxLength={4}
              accessibilityLabel={`${kind} ${row.planCode ?? t('certificates.numbers.noPlan')}: ${t('certificates.numbers.number')}`}
              style={[
                styles.input,
                {
                  color: theme.text,
                  borderColor: shownError ? theme.danger : theme.border,
                  backgroundColor: theme.surfaceAlt,
                },
              ]}
              testID={`number-input-${row.code}`}
            />
            <StepButton
              symbol="+"
              label={t('mobileFinance.numberUp')}
              disabled={row.number >= NUMBER_MAX}
              onPress={() => step(1)}
              testID={`number-up-${row.code}`}
            />
          </View>
        ) : (
          <Text style={{ color: theme.text }}>
            {t('certificates.numbers.number')}: <Text style={styles.ltr}>{row.number}</Text>
          </Text>
        )}
        <Text style={{ color: theme.text }}>
          {t('certificates.numbers.code')}:{' '}
          <Text style={[styles.ltr, styles.strong]} testID={`number-code-${row.featureId}`}>
            {row.code}
          </Text>
        </Text>
      </View>
      {shownError ? (
        <View style={styles.errorRow}>
          <Icon name="alert" size={16} color={theme.danger} />
          <Text
            accessibilityRole="alert"
            style={{ color: theme.danger, fontWeight: '600', flex: 1 }}
            testID={`number-error-${row.code}`}
          >
            {shownError}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

function StepButton({
  symbol,
  label,
  disabled,
  onPress,
  testID,
}: {
  symbol: string;
  label: string;
  disabled: boolean;
  onPress: () => void;
  testID: string;
}) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[
        styles.step,
        { borderColor: theme.border, backgroundColor: disabled ? theme.surfaceAlt : theme.surface },
      ]}
      testID={testID}
    >
      <Text style={{ color: disabled ? theme.muted : theme.text, fontSize: 22, fontWeight: '800' }}>
        {symbol}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  group: { borderTopWidth: 1, paddingTop: spacing.sm, gap: spacing.sm },
  item: { gap: spacing.xs, paddingBottom: spacing.xs },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  step: {
    width: minTouchTarget,
    height: minTouchTarget,
    borderWidth: 1.5,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  input: {
    width: 72,
    minHeight: minTouchTarget,
    borderWidth: 1.5,
    borderRadius: 12,
    textAlign: 'center',
    fontSize: typography.size.lg,
    writingDirection: 'ltr',
  },
  errorRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  strong: { fontWeight: '800' },
  ltr: ltrText,
});
