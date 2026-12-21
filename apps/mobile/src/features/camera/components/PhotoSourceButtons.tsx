import { StyleSheet, View } from 'react-native';
import { spacing } from '@ftth/ui-tokens';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { Button } from '../../../shared/ui/Button';
import type { PhotoSource } from '../hooks/usePhotoCapture';

/**
 * The two ways to add a photo, side by side: the live camera or an existing photo from the phone.
 * The buttons wrap instead of cutting a label. `testIdPrefix` + `-camera` / `-library`.
 */
export function PhotoSourceButtons({
  onPick,
  busy = false,
  disabled = false,
  testIdPrefix,
  cameraLabel,
}: {
  onPick: (source: PhotoSource) => void;
  busy?: boolean;
  disabled?: boolean;
  testIdPrefix: string;
  /** Overrides the camera label (for example «إعادة الالتقاط» when a photo exists). */
  cameraLabel?: string;
}) {
  const { t } = useI18n();
  return (
    <View style={styles.row}>
      <Button
        variant="secondary"
        icon="camera"
        grow
        label={cameraLabel ?? t('field.photo.camera')}
        onPress={() => onPick('camera')}
        busy={busy}
        disabled={disabled}
        testID={`${testIdPrefix}-camera`}
      />
      <Button
        variant="secondary"
        icon="folder"
        grow
        label={t('field.photo.library')}
        onPress={() => onPick('library')}
        busy={busy}
        disabled={disabled}
        testID={`${testIdPrefix}-library`}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
});
