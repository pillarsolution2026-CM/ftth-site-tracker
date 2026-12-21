import { useColorScheme, type ViewStyle } from 'react-native';
import { colors, statusTokens } from '@ftth/ui-tokens';
import { isDarkFor } from './theme-choice';
import { useThemeChoice } from './ThemeProvider';

/**
 * The supervisor app's palette, day and night (the settings choice, or the phone). Built for the field: strong
 * contrast in sunlight, calm surfaces, one brand blue for what to do next. Status colours are
 * the shared tokens and always come with an icon or a word, never colour alone.
 */
export interface Theme {
  dark: boolean;
  /** Bars and panels that sit on the screen edge (sync bar, wizard footer). */
  background: string;
  /** Behind the cards of a screen. */
  canvas: string;
  /** Cards and sheets. */
  surface: string;
  /** Inputs, tonal buttons, quiet rows. */
  surfaceAlt: string;
  text: string;
  /** Secondary text: hints, captions, units. */
  muted: string;
  border: string;
  brand: string;
  brandContrast: string;
  /** Tinted background of the brand (selected chips, tonal buttons). */
  brandSoft: string;
  focus: string;
  /** The «مستخلصي» brand band (app bar of the web): deep navy, light text on it. */
  navy: string;
  onNavy: string;
  /** The amber of the brand mark: the logo tile, the avatar, a thin accent line. */
  accent: string;
  onAccent: string;
  success: string;
  successSoft: string;
  warning: string;
  warningSoft: string;
  danger: string;
  dangerSoft: string;
  /** Soft drop shadow of cards and sheets. */
  shadow: ViewStyle;
}

const light: Omit<Theme, 'dark'> = {
  background: colors.surface,
  canvas: '#F2F4F7',
  surface: colors.surface,
  surfaceAlt: '#F5F7FA',
  text: colors.text,
  muted: '#5A6575',
  border: '#DCE2EA',
  brand: colors.brand,
  brandContrast: colors.brandContrast,
  brandSoft: '#E6F0FA',
  focus: colors.focus,
  navy: '#0E1A2B',
  onNavy: '#E8EDF3',
  accent: colors.focus,
  onAccent: '#0E1A2B',
  success: statusTokens.approved.color,
  successSoft: '#E5F5EC',
  warning: '#A86400',
  warningSoft: '#FFF3DB',
  danger: statusTokens.rejected.color,
  dangerSoft: '#FDECEC',
  shadow: { boxShadow: '0 1px 2px rgba(16, 24, 40, 0.06), 0 4px 14px rgba(16, 24, 40, 0.07)' },
};

const dark: Omit<Theme, 'dark'> = {
  background: colors.surfaceDark,
  canvas: '#0A0E13',
  surface: '#151B23',
  surfaceAlt: '#1D2530',
  text: colors.textDark,
  muted: '#9AA6B6',
  border: '#2B3542',
  // A lighter blue keeps the 4.5:1 contrast on the dark surfaces.
  brand: '#4A9EEB',
  brandContrast: '#06121F',
  brandSoft: '#14304C',
  focus: colors.focus,
  navy: '#0F1928',
  onNavy: '#E8EDF3',
  accent: colors.focus,
  onAccent: '#0E1A2B',
  success: '#3CC47C',
  successSoft: '#123222',
  warning: '#F2B544',
  warningSoft: '#3A2A0C',
  danger: '#FF6B6B',
  dangerSoft: '#3A1616',
  shadow: { boxShadow: '0 1px 2px rgba(0, 0, 0, 0.5)' },
};

export function useTheme(): Theme {
  const phone = useColorScheme();
  const isDark = isDarkFor(useThemeChoice().choice, phone);
  return { dark: isDark, ...(isDark ? dark : light) };
}
