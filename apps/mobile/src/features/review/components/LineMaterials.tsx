import { StyleSheet, Text, View } from 'react-native';
import { spacing } from '@ftth/ui-tokens';
import { drumLength, type InstalledMaterial } from '@ftth/shared';
import { ltr } from '@ftth/i18n';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { Icon } from '../../../shared/ui/Icon';
import { useTheme } from '../../../shared/ui/theme';
import { unitText } from '../../../shared/model/unit-text';
import { tubeColourText } from '../../../shared/model/tube-colour';

/** Drum, bundle number, tube colour and address of a material, in the web's words. */
function detailLines(
  material: InstalledMaterial,
  t: ReturnType<typeof useI18n>['t'],
): { key: string; text: string }[] {
  const { drumStart, drumEnd, bundleNo, tubeColour, address } = material.details;
  const lines: { key: string; text: string }[] = [];
  if (drumStart !== null && drumEnd !== null) {
    lines.push({
      key: 'drum',
      text: t('installedMaterials.view.drum', {
        start: drumStart,
        end: drumEnd,
        length: drumLength(drumStart, drumEnd),
      }),
    });
  }
  if (bundleNo !== null) {
    lines.push({
      key: 'bundleNo',
      text: t('installedMaterials.view.bundleNo', { value: bundleNo }),
    });
  }
  if (tubeColour !== null) {
    lines.push({
      key: 'tubeColour',
      text: t('installedMaterials.view.tubeColour', { value: tubeColourText(t, tubeColour) }),
    });
  }
  if (address !== null) {
    lines.push({ key: 'address', text: t('installedMaterials.view.address', { value: address }) });
  }
  return lines;
}

/**
 * ADR-092 (user test item 9): the materials of a works line on the review card, as the web shows
 * them (ADR-066): name, quantity, and the drum / bundle / colour / address when recorded; a
 * warning when materials are offered under the line and none is recorded.
 */
export function LineMaterials({
  materials,
  missing,
  testID,
}: {
  materials: readonly InstalledMaterial[];
  missing: boolean;
  testID: string;
}) {
  const { t } = useI18n();
  const theme = useTheme();
  if (materials.length === 0 && !missing) return null;
  return (
    <View style={styles.box}>
      {missing ? (
        <View style={styles.warning} testID={`${testID}-materials-missing`}>
          <Icon name="alert" size={16} color={theme.warning} />
          <Text style={[styles.grow, { color: theme.warning, fontWeight: '700' }]}>
            {t('installedMaterials.missing')}
          </Text>
        </View>
      ) : null}
      {materials.length > 0 ? (
        <>
          <Text style={{ color: theme.muted, fontWeight: '700' }}>
            {t('installedMaterials.title')}
          </Text>
          {materials.map((material) => (
            <View
              key={material.id}
              style={[styles.material, { borderColor: theme.border }]}
              testID={`${testID}-material-${material.id}`}
            >
              <Text style={{ color: theme.text, fontWeight: '700' }}>{material.name}</Text>
              <Text style={{ color: theme.text }}>
                {ltr(material.quantity)} {unitText(material.unit)}
              </Text>
              {detailLines(material, t).map((line) => (
                <Text key={line.key} style={{ color: theme.muted }}>
                  {line.text}
                </Text>
              ))}
            </View>
          ))}
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: spacing.xs },
  warning: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  grow: { flexShrink: 1 },
  material: { borderStartWidth: 3, paddingStart: spacing.sm, gap: 2 },
});
