export interface DateFieldProps {
  label: string;
  /** `YYYY-MM-DD`, or '' when no day is chosen yet. */
  value: string;
  onChange: (value: string) => void;
  error?: string | undefined;
  /** Earliest / latest day allowed (`YYYY-MM-DD`). */
  min?: string;
  max?: string;
  /** Shows «مسح التاريخ» when a day is set (an optional date). */
  clearable?: boolean;
  testID?: string;
}

/** Today on this phone, `YYYY-MM-DD` (where an empty picker starts). */
export function todayOnPhone(): string {
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
