import { getSecureValue, setSecureValue } from '../storage/secure-kv';

/** How the app looks: like the phone, or always light, or always dark (settings). */
export const THEME_CHOICES = ['system', 'light', 'dark'] as const;
export type ThemeChoice = (typeof THEME_CHOICES)[number];

export const isThemeChoice = (value: unknown): value is ThemeChoice =>
  typeof value === 'string' && (THEME_CHOICES as readonly string[]).includes(value);

/** Dark or not, from the choice and what the phone uses now. */
export function isDarkFor(choice: ThemeChoice, phone: string | null | undefined): boolean {
  if (choice === 'system') return phone === 'dark';
  return choice === 'dark';
}

export interface ThemeChoiceStorage {
  read(): Promise<ThemeChoice | null>;
  write(choice: ThemeChoice): Promise<void>;
}

const THEME_KEY = 'ftth.theme';

export const secureThemeStorage: ThemeChoiceStorage = {
  async read() {
    const value = await getSecureValue(THEME_KEY);
    return isThemeChoice(value) ? value : null;
  },
  async write(choice) {
    await setSecureValue(THEME_KEY, choice);
  },
};
