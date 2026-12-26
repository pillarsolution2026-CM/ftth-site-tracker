import { StyleSheet, Text, View } from 'react-native';
import { CERTIFICATE_PARTS, type CertificateStageReadiness } from '@ftth/shared';
import { spacing } from '@ftth/ui-tokens';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { Button } from '../../../shared/ui/Button';
import { useTheme } from '../../../shared/ui/theme';
import { LeftLines } from './LeftLines';
import type { PartChoice } from '../model/finance';
import { lockedStages, partPickable, staleStages, type StageOpen } from '../model/readiness';

/**
 * One cabinet or General element of the picker: its part («من غير», civil, installations, both).
 * A stage with something to invoice that is not finished is locked and says so in words; what is
 * left is listed under it (ADR-097). A stored pick that is no longer finished stays shown, marked,
 * and can be taken out.
 */
export function PartRow({
  name,
  open,
  value,
  onChange,
  testID,
}: {
  name: string;
  open: StageOpen;
  value: PartChoice;
  onChange: (part: PartChoice) => void;
  testID: string;
}) {
  const { t } = useI18n();
  const theme = useTheme();
  const choices: PartChoice[] = ['', ...CERTIFICATE_PARTS];
  const stale = staleStages(open, value);
  return (
    <View style={[styles.partRow, { borderColor: theme.border }]} testID={testID}>
      <Text style={{ color: theme.text, fontWeight: '700' }}>{name}</Text>
      <View style={styles.row}>
        {choices.map((part) => {
          const locked = part === 'civil' || part === 'installation' ? lockedStages(open) : [];
          const stageLocked = locked.includes(part as 'civil' | 'installation');
          return (
            <Button
              key={part || 'none'}
              variant={value === part ? 'secondary' : 'outline'}
              icon={value === part && part !== '' ? 'check' : undefined}
              label={
                part === ''
                  ? t('certificates.picker.partNone')
                  : stageLocked
                    ? t('certificates.picker.stageNotFinished', {
                        stage: t(`certificates.parts.${part}`),
                      })
                    : t(`certificates.parts.${part}`)
              }
              disabled={part !== '' && !partPickable(open, part)}
              onPress={() => onChange(part)}
              testID={`${testID}-${part || 'none'}`}
            />
          );
        })}
      </View>
      {lockedStages(open).map((stage) => (
        <LeftBlock
          key={stage}
          stage={stage}
          readiness={open[stage]}
          testID={`${testID}-left-${stage}`}
        />
      ))}
      {stale.length > 0 ? (
        <View style={styles.block} testID={`${testID}-stale`}>
          <Text style={{ color: theme.danger, fontWeight: '700' }}>
            {t('certificates.picker.noLongerFinished')}
          </Text>
          <Button
            variant="danger"
            label={t('certificates.picker.takeOut')}
            onPress={() => onChange('')}
            testID={`${testID}-takeout`}
          />
        </View>
      ) : null}
    </View>
  );
}

function LeftBlock({
  stage,
  readiness,
  testID,
}: {
  stage: 'civil' | 'installation';
  readiness: CertificateStageReadiness | undefined;
  testID: string;
}) {
  const { t } = useI18n();
  const theme = useTheme();
  if (!readiness) return null;
  return (
    <View style={styles.block} testID={testID}>
      <Text style={{ color: theme.warning, fontWeight: '700' }}>
        {t('certificates.picker.stageNotFinished', { stage: t(`certificates.parts.${stage}`) })}
      </Text>
      <LeftLines readiness={readiness} />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  partRow: { borderTopWidth: 1, paddingTop: spacing.sm, gap: spacing.xs },
  block: { gap: spacing.xs },
});
