export interface SelectOption {
  /** What `onChange` answers; '' is allowed (e.g. «— غير محدد —»). */
  value: string;
  label: string;
  /** Shown greyed and cannot be picked. */
  disabled?: boolean;
}

/**
 * One line: the field's name, then a box with the chosen option; a tap opens the list. The phone
 * (Android) shows the list in a sheet; the iPhone web app uses the browser's own `<select>`, so
 * Safari opens its native picker (owner 2026-12-07, «الجدول وتنسيق الأعمدة»).
 */
export interface SelectFieldProps {
  label: string;
  value: string;
  options: readonly SelectOption[];
  onChange: (value: string) => void;
  /** Shown in red under the line; the box turns red too. */
  error?: string | null;
  testID?: string;
}

/** The label of the chosen option, or the value itself when it is not in the list. */
export function selectedLabel(options: readonly SelectOption[], value: string): string {
  return options.find((option) => option.value === value)?.label ?? value;
}
