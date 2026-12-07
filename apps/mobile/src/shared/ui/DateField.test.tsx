import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { I18nProvider } from '../i18n/I18nProvider';
import { InMemoryLocaleStorage } from '../storage/locale-storage';
import { DateField } from './DateField';
import { DateField as WebDateField } from './DateField.web';
import { pickDate, shownDate } from './date-field-testing';

function Harness({
  initial,
  max,
  clearable,
  onChange,
}: {
  initial: string;
  max?: string;
  clearable?: boolean;
  onChange?: (value: string) => void;
}) {
  const [value, setValue] = useState(initial);
  return (
    <DateField
      label="تاريخ"
      value={value}
      onChange={(next) => {
        setValue(next);
        onChange?.(next);
      }}
      max={max}
      clearable={clearable}
      testID="d"
    />
  );
}

async function show(ui: React.ReactElement) {
  await render(<I18nProvider storage={new InMemoryLocaleStorage()}>{ui}</I18nProvider>);
}

const press = async (id: string) => {
  await fireEvent.press(screen.getByTestId(id));
};

interface HostNode {
  type: unknown;
  props: Record<string, unknown>;
  children: readonly (HostNode | string)[];
}

function findHost(node: HostNode, type: string): HostNode | null {
  if (node.type === type) return node;
  for (const child of node.children) {
    if (typeof child === 'string') continue;
    const found = findHost(child, type);
    if (found) return found;
  }
  return null;
}

describe('DateField (picked, never typed)', () => {
  it('picks day, month and year, always a real day', async () => {
    const onChange = jest.fn();
    await show(<Harness initial="" clearable onChange={onChange} />);
    await pickDate('d', '2026-12-06');
    expect(shownDate('d')).toBe('2026-12-06');
    expect(onChange).toHaveBeenLastCalledWith('2026-12-06');
    // 31 January, then February: the last day of February, never 31 February.
    await pickDate('d', '2026-01-31');
    await press('d-month');
    await press('d-month-2');
    expect(shownDate('d')).toBe('2026-02-28');
    // Only the days of that month are offered.
    await press('d-day');
    expect(screen.queryByTestId('d-day-29')).toBeNull();
    await press('d-day-10');
    expect(shownDate('d')).toBe('2026-02-10');
  });

  it('never passes the latest day allowed', async () => {
    await show(<Harness initial="2026-10-30" max="2026-10-30" />);
    await press('d-year');
    expect(screen.queryByTestId('d-year-2027')).toBeNull();
    await press('d-year-2026');
    await press('d-month');
    await press('d-month-12');
    expect(shownDate('d')).toBe('2026-10-30');
  });

  it('clears an optional date', async () => {
    await show(<Harness initial="2026-12-06" clearable />);
    await press('d-clear');
    expect(shownDate('d')).toBe('لم يُحدد');
    expect(screen.queryByTestId('d-clear')).toBeNull();
  });
});

describe('DateField on the iPhone web app', () => {
  it('is the browser date input (Safari wheel), sending YYYY-MM-DD', async () => {
    const onChange = jest.fn();
    await show(
      <WebDateField label="تاريخ" value="" onChange={onChange} max="2026-12-31" testID="w" />,
    );
    const input = findHost(screen.root as unknown as HostNode, 'input');
    expect(input?.props).toMatchObject({ type: 'date', max: '2026-12-31', value: '' });
    (input?.props.onChange as (event: { target: { value: string } }) => void)({
      target: { value: '2026-12-06' },
    });
    expect(onChange).toHaveBeenCalledWith('2026-12-06');
  });
});
