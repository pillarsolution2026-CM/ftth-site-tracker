import { StyleSheet, Text, View } from 'react-native';
import type { CertificateStageReadiness } from '@ftth/shared';
import { ltr } from '@ftth/i18n';
import { spacing } from '@ftth/ui-tokens';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { useTheme } from '../../../shared/ui/theme';
import { elementName } from '../model/finance';
import { leftList } from '../model/readiness';

/**
 * What is left before a stage is finished (ADR-097): the step in the words of the As-Built
 * drawing, the element's name and what is left of it; the rest only as a count.
 */
export function LeftLines({
  readiness,
  testID,
}: {
  readiness: Pick<CertificateStageReadiness, 'holding' | 'holdingCount'>;
  testID?: string | undefined;
}) {
  const { t, locale } = useI18n();
  const theme = useTheme();
  const { lines, more } = leftList(readiness);
  // Not ready with nothing to list: no published drawing of the site has it any more.
  if (lines.length === 0 && more === 0) {
    return (
      <Text style={{ color: theme.text }} testID={testID}>
        {t('certificates.picker.notInDrawing')}
      </Text>
    );
  }
  return (
    <View style={styles.block} testID={testID}>
      {lines.map((line) => (
        <Text key={line.key} style={{ color: theme.text }}>
          • {t(line.stepKey)} — {elementName(line, locale)}
          {line.left ? ` — ${t(line.left.key, { value: ltr(line.left.value) })}` : ''}
        </Text>
      ))}
      {more > 0 ? (
        <Text style={{ color: theme.muted }}>
          {t('certificates.picker.leftMore', { count: ltr(String(more)) })}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({ block: { gap: spacing.xs } });
