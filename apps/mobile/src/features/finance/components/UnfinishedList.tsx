import { StyleSheet, Text, View } from 'react-native';
import type { CertificateUnfinishedPick } from '@ftth/shared';
import { ltr } from '@ftth/i18n';
import { spacing } from '@ftth/ui-tokens';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { useTheme } from '../../../shared/ui/theme';
import { elementName } from '../model/finance';
import { pickedElementOf } from '../model/readiness';
import { LeftLines } from './LeftLines';

/**
 * The picks that are not finished (ADR-097), each with what is left: a cabinet by its name, a
 * General element by its name, in the stage it was picked for. Shown in the checks of a draft and
 * under the refusal of a create, a change of scope, an issue or a revision.
 */
export function UnfinishedList({
  picks,
  testID = 'unfinished-list',
}: {
  picks: readonly CertificateUnfinishedPick[];
  testID?: string;
}) {
  const { t, locale } = useI18n();
  const theme = useTheme();
  return (
    <View style={styles.block} testID={testID}>
      <Text style={{ color: theme.text, fontWeight: '700' }}>
        {t('certificates.checks.unfinishedList')}
      </Text>
      {picks.map((pick) => {
        const stage = t(`certificates.parts.${pick.stage}`);
        const element = pickedElementOf(pick);
        const title =
          pick.cabinetName !== null
            ? t('certificates.checks.unfinishedCabinet', { name: ltr(pick.cabinetName), stage })
            : t('certificates.checks.unfinishedElement', {
                name: element
                  ? elementName(element, locale)
                  : t('certificates.checks.unfinishedGeneral'),
                stage,
              });
        return (
          <View
            key={`${pick.stage}:${pick.siteId}:${pick.cabinetName ?? pick.featureId ?? ''}`}
            style={styles.pick}
          >
            <Text style={{ color: theme.danger, fontWeight: '700' }}>{title}</Text>
            <LeftLines readiness={pick} />
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  block: { gap: spacing.sm },
  pick: { gap: spacing.xs },
});
