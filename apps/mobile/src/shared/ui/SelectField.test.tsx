import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { I18nProvider } from '../i18n/I18nProvider';
import { InMemoryLocaleStorage } from '../storage/locale-storage';
import { SelectField } from './SelectField';
import { selectedLabel } from './select-field-types';

const OPTIONS = [
  { value: '', label: '— غير محدد —' },
  { value: '0', label: 'A — مسلسل' },
  { value: '1', label: 'B — نوع الاعمال' },
];

function Probe({ onChange }: { onChange: (value: string) => void }) {
  const [value, setValue] = useState('0');
  return (
    <SelectField
      label="الكود *"
      value={value}
      options={OPTIONS}
      onChange={(next) => {
        setValue(next);
        onChange(next);
      }}
      error={value === '' ? 'عمود مطلوب' : null}
      testID="code"
    />
  );
}

describe('SelectField (phone version)', () => {
  it('shows the chosen option in one box and picks another from the sheet', async () => {
    const onChange = jest.fn();
    await render(
      <I18nProvider storage={new InMemoryLocaleStorage()}>
        <Probe onChange={onChange} />
      </I18nProvider>,
    );
    expect(screen.getByTestId('code-box')).toHaveTextContent('A — مسلسل');
    await fireEvent.press(screen.getByTestId('code-box'));
    await fireEvent.press(screen.getByTestId('code-option-1'));
    expect(onChange).toHaveBeenCalledWith('1');
    expect(screen.getByTestId('code-box')).toHaveTextContent('B — نوع الاعمال');
  });

  it('shows the problem under the line when nothing is chosen', async () => {
    await render(
      <I18nProvider storage={new InMemoryLocaleStorage()}>
        <Probe onChange={jest.fn()} />
      </I18nProvider>,
    );
    expect(screen.queryByText('عمود مطلوب')).toBeNull();
    await fireEvent.press(screen.getByTestId('code-box'));
    await fireEvent.press(screen.getByTestId('code-option-none'));
    expect(screen.getByText('عمود مطلوب')).toBeTruthy();
  });

  it('does not answer a pick of the option already chosen', async () => {
    const onChange = jest.fn();
    await render(
      <I18nProvider storage={new InMemoryLocaleStorage()}>
        <Probe onChange={onChange} />
      </I18nProvider>,
    );
    await fireEvent.press(screen.getByTestId('code-box'));
    await fireEvent.press(screen.getByTestId('code-option-0'));
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('SelectField disabled options', () => {
  const WITH_TAKEN = [
    { value: '', label: '— اختر —' },
    { value: 'a', label: 'صباحي ١ (مسجَّل بالفعل)', disabled: true },
    { value: 'b', label: 'صباحي ٢' },
  ];

  it('phone: a disabled option is shown but cannot be picked', async () => {
    const onChange = jest.fn();
    await render(
      <I18nProvider storage={new InMemoryLocaleStorage()}>
        <SelectField label="المقاول" value="" options={WITH_TAKEN} onChange={onChange} testID="c" />
      </I18nProvider>,
    );
    await fireEvent.press(screen.getByTestId('c-box'));
    const taken = screen.getByTestId('c-option-a');
    expect(taken.props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(taken);
    expect(onChange).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('c-option-b'));
    expect(onChange).toHaveBeenCalledWith('b');
  });
});

describe('selectedLabel', () => {
  it('names the chosen option, or the value itself when it is not listed', () => {
    expect(selectedLabel(OPTIONS, '1')).toBe('B — نوع الاعمال');
    expect(selectedLabel(OPTIONS, '9')).toBe('9');
  });
});
