import type { ReactNode } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { ltr } from '@ftth/i18n';
import { FEATURE_TYPES, type FeatureType, type OfflineFeature } from '@ftth/shared';
import { minTouchTarget, spacing, typography } from '@ftth/ui-tokens';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { Icon, type IconName } from '../../../shared/ui/Icon';
import { useTheme } from '../../../shared/ui/theme';
import type { FeatureSearch } from '../model/site-map';

/**
 * The floating parts of «خريطة الموقع» (owner 2026-12-21, mockup «تصور صفحة خريطة الموقع»): the
 * drawing fills the screen and these sit over it.
 */

/** A square tool with its icon above a short label (the side rail, the card's side actions). */
export function ToolTile({
  icon,
  label,
  onPress,
  active = false,
  disabled = false,
  testID,
  width = 60,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  active?: boolean;
  disabled?: boolean;
  testID: string;
  width?: number;
}) {
  const theme = useTheme();
  const fg = disabled ? theme.muted : active ? theme.brandContrast : theme.text;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: active, disabled }}
      disabled={disabled}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => [
        styles.tile,
        {
          width,
          backgroundColor: active ? theme.brand : theme.surfaceAlt,
          opacity: pressed ? 0.85 : 1,
        },
      ]}
    >
      <Icon name={icon} size={20} color={fg} />
      <Text style={[styles.tileLabel, { color: fg }]}>{label}</Text>
    </Pressable>
  );
}

/**
 * A panel over the drawing with a dimmed backdrop that closes it: from the bottom (layers, sync,
 * site and drawing) or under the top bar (search, so the keyboard does not cover it). Not a
 * native Modal: a page opened from it shows on top, never under it.
 */
export function SiteMapSheet({
  title,
  onClose,
  placement = 'bottom',
  topOffset = 0,
  bottomInset = 0,
  children,
  testID,
}: {
  title: string;
  onClose: () => void;
  placement?: 'bottom' | 'top';
  /** Where a top panel starts (under the top bar). */
  topOffset?: number;
  /** The phone's bottom safe area, kept clear by a bottom panel. */
  bottomInset?: number;
  children: ReactNode;
  testID: string;
}) {
  const { t } = useI18n();
  const theme = useTheme();
  const panel: StyleProp<ViewStyle> =
    placement === 'bottom'
      ? [styles.sheetBottom, { paddingBottom: bottomInset + spacing.lg, borderColor: theme.border }]
      : [styles.sheetTop, { top: topOffset, borderColor: theme.border }];
  return (
    <View style={StyleSheet.absoluteFill} testID={testID}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('field.cad.closePanel')}
        onPress={onClose}
        style={[StyleSheet.absoluteFill, styles.backdrop]}
        testID={`${testID}-backdrop`}
      />
      <View style={[panel, { backgroundColor: theme.surface }, theme.shadow]}>
        <View style={styles.sheetHead}>
          <Text style={[styles.sheetTitle, { color: theme.text }]}>{title}</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('field.cad.closePanel')}
            onPress={onClose}
            style={[styles.iconButton, { backgroundColor: theme.surfaceAlt }]}
            testID={`${testID}-close`}
          >
            <Icon name="close" size={20} color={theme.text} />
          </Pressable>
        </View>
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.sheetBody}
          style={styles.sheetScroll}
        >
          {children}
        </ScrollView>
      </View>
    </View>
  );
}

/** One layer switch: a box with a tick (never colour alone) and its name. */
function LayerToggle({
  label,
  on,
  swatch,
  tick,
  onPress,
  wide,
  testID,
}: {
  label: string;
  on: boolean;
  swatch: string;
  tick: string;
  onPress: () => void;
  wide: boolean;
  testID: string;
}) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityState={{ checked: on }}
      onPress={onPress}
      style={[
        styles.layer,
        wide ? styles.layerWide : styles.layerHalf,
        { backgroundColor: on ? theme.surfaceAlt : 'transparent', borderColor: theme.border },
      ]}
      testID={testID}
    >
      <View
        style={[
          styles.swatch,
          { borderColor: swatch, backgroundColor: on ? swatch : 'transparent' },
        ]}
      >
        {on ? <Icon name="check" size={14} color={tick} strokeWidth={3} /> : null}
      </View>
      <Text style={[styles.layerLabel, { color: on ? theme.text : theme.muted }]}>{label}</Text>
    </Pressable>
  );
}

/**
 * The layers in two columns: the drawing itself and «Ring» (long names) take a whole row, so no
 * layer is left alone at the end of a row.
 */
export function LayersGrid({
  hasDrawing,
  drawingOn,
  onToggleDrawing,
  visible,
  onToggle,
  colours,
  tick,
  textColour,
}: {
  hasDrawing: boolean;
  drawingOn: boolean;
  onToggleDrawing: () => void;
  visible: ReadonlySet<FeatureType>;
  onToggle: (type: FeatureType) => void;
  colours: Record<FeatureType, string>;
  tick: string;
  textColour: string;
}) {
  const { t } = useI18n();
  return (
    <View style={styles.grid} testID="layers-panel">
      {hasDrawing ? (
        <LayerToggle
          label={t('field.cadView.drawing')}
          on={drawingOn}
          swatch={textColour}
          tick={tick}
          onPress={onToggleDrawing}
          wide
          testID="layer-drawing"
        />
      ) : null}
      {FEATURE_TYPES.map((type) => (
        <LayerToggle
          key={type}
          label={t(`featureType.${type}`)}
          on={visible.has(type)}
          swatch={colours[type]}
          tick={tick}
          onPress={() => onToggle(type)}
          wide={type === 'ring'}
          testID={`layer-${type}`}
        />
      ))}
    </View>
  );
}

/** Search by code or type (as the web's recording screen); a result is shown on the drawing. */
export function FeatureSearchPanel({
  query,
  onQuery,
  result,
  onPick,
}: {
  query: string;
  onQuery: (text: string) => void;
  result: FeatureSearch;
  onPick: (feature: OfflineFeature) => void;
}) {
  const { t } = useI18n();
  const theme = useTheme();
  return (
    <View style={styles.search}>
      <TextInput
        value={query}
        onChangeText={onQuery}
        placeholder={t('recording.element.search')}
        placeholderTextColor={theme.muted}
        autoFocus
        autoCorrect={false}
        autoCapitalize="none"
        // 16 px or more: Safari does not zoom the page when the field is tapped.
        style={[
          styles.searchInput,
          { color: theme.text, borderColor: theme.border, backgroundColor: theme.surfaceAlt },
        ]}
        testID="feature-search-input"
      />
      {query.trim() !== '' && result.total === 0 ? (
        <Text style={{ color: theme.muted }} testID="feature-search-none">
          {t('recording.element.noMatch')}
        </Text>
      ) : null}
      {result.found.map((feature) => (
        <Pressable
          key={feature.id}
          accessibilityRole="button"
          onPress={() => onPick(feature)}
          style={({ pressed }) => [
            styles.result,
            { borderColor: theme.border, opacity: pressed ? 0.85 : 1 },
          ]}
          testID={`feature-search-${feature.id}`}
        >
          <Text style={[styles.resultType, { color: theme.text }]}>
            {t(`featureType.${feature.type}`)}
          </Text>
          {feature.code ? (
            <Text style={[styles.resultCode, { color: theme.text }]}>{ltr(feature.code)}</Text>
          ) : null}
        </Pressable>
      ))}
      {result.total > result.found.length ? (
        <Text style={{ color: theme.muted }} testID="feature-search-more">
          {t('recording.element.refine', { count: ltr(result.found.length) })}
        </Text>
      ) : null}
    </View>
  );
}

/** Size reporting for a floating part, so the drawing can keep clear of it. */
export type OnBox = (box: { x: number; y: number; width: number; height: number }) => void;

export const reportBox =
  (onBox: OnBox) =>
  (event: LayoutChangeEvent): void => {
    const { x, y, width, height } = event.nativeEvent.layout;
    onBox({ x, y, width, height });
  };

const styles = StyleSheet.create({
  tile: {
    minHeight: 56,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    paddingHorizontal: 2,
    paddingVertical: spacing.xs,
  },
  tileLabel: { fontSize: 11.5, fontWeight: '700', textAlign: 'center' },
  backdrop: { backgroundColor: 'rgba(0,0,0,0.45)' },
  sheetBottom: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    maxHeight: '78%',
    borderTopWidth: 1,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    paddingTop: spacing.md,
    paddingHorizontal: spacing.lg,
  },
  sheetTop: {
    position: 'absolute',
    left: spacing.md,
    right: spacing.md,
    maxHeight: '60%',
    borderWidth: 1,
    borderRadius: 18,
    paddingTop: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.md,
  },
  sheetHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  sheetTitle: { flex: 1, fontSize: typography.size.lg, fontWeight: '800' },
  sheetScroll: { flexGrow: 0 },
  sheetBody: { gap: spacing.md, paddingTop: spacing.md },
  iconButton: {
    width: minTouchTarget,
    height: minTouchTarget,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  layer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: minTouchTarget + 2,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: 12,
    borderWidth: 1,
  },
  // Two per row with the gap between them; never a fixed width (labels wrap, never cut).
  layerHalf: { flexBasis: '47%', flexGrow: 1 },
  layerWide: { flexBasis: '100%' },
  layerLabel: { flexShrink: 1, fontWeight: '600', fontSize: typography.size.md },
  swatch: {
    width: 20,
    height: 20,
    borderRadius: 6,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  search: { gap: spacing.sm },
  searchInput: {
    minHeight: 48,
    borderWidth: 1.5,
    borderRadius: 12,
    paddingHorizontal: spacing.md,
    fontSize: 17,
  },
  result: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: minTouchTarget,
    paddingHorizontal: spacing.md,
    borderWidth: 1,
    borderRadius: 12,
  },
  resultType: { fontWeight: '700', fontSize: typography.size.md },
  resultCode: { flex: 1, writingDirection: 'ltr', fontSize: typography.size.md },
});
