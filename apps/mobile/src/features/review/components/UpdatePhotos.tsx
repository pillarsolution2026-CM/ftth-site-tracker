import { useState } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { spacing } from '@ftth/ui-tokens';
import type { UpdateListPhoto } from '@ftth/shared';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { Button } from '../../../shared/ui/Button';
import { useTheme } from '../../../shared/ui/theme';

type Shown = 'loading' | 'failed' | { uri: string };

/**
 * ADR-092 (user test item 9): the photos of an update on the review card. They are loaded only
 * when the reviewer asks («عرض الصور»), to spare mobile data; a photo the phone is still sending
 * says so, and one that cannot be read says so too.
 */
export function UpdatePhotos({
  photos,
  load,
  testID,
}: {
  photos: readonly UpdateListPhoto[];
  load: (photoId: string) => Promise<string>;
  testID: string;
}) {
  const { t } = useI18n();
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  const [shown, setShown] = useState<Record<string, Shown>>({});

  if (photos.length === 0) {
    return <Text style={{ color: theme.muted }}>{t('updatesList.photo.none')}</Text>;
  }

  const show = () => {
    setOpen(true);
    for (const photo of photos) {
      const id = photo.photoId;
      if (!photo.stored || (shown[id] !== undefined && shown[id] !== 'failed')) continue;
      setShown((current) => ({ ...current, [id]: 'loading' }));
      load(id).then(
        (uri) => setShown((current) => ({ ...current, [id]: { uri } })),
        () => setShown((current) => ({ ...current, [id]: 'failed' })),
      );
    }
  };

  return (
    <View style={styles.box}>
      <Button
        variant="outline"
        icon="camera"
        label={
          open
            ? t('mobileReview.hidePhotos')
            : t('mobileReview.showPhotos', { count: photos.length })
        }
        onPress={open ? () => setOpen(false) : show}
        testID={testID}
      />
      {open
        ? photos.map((photo, index) => {
            const n = index + 1;
            const state = shown[photo.photoId];
            if (!photo.stored) {
              return (
                <Text key={photo.photoId} style={{ color: theme.muted }}>
                  {t('updatesList.photo.uploading', { n })}
                </Text>
              );
            }
            if (state === 'failed') {
              return (
                <Text key={photo.photoId} style={{ color: theme.danger }}>
                  {t('mobileReview.photoFailed', { n })}
                </Text>
              );
            }
            if (state === undefined || state === 'loading') {
              return (
                <Text key={photo.photoId} style={{ color: theme.muted }}>
                  …
                </Text>
              );
            }
            return (
              <Image
                key={photo.photoId}
                source={{ uri: state.uri }}
                resizeMode="contain"
                accessibilityLabel={t('mobileReview.photo', { n })}
                style={[styles.photo, { backgroundColor: theme.surfaceAlt }]}
                testID={`review-photo-${photo.photoId}`}
              />
            );
          })
        : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: spacing.sm },
  photo: { width: '100%', aspectRatio: 3 / 4, borderRadius: 12 },
});
