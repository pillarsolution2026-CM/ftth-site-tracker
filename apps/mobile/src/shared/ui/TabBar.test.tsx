import { useState } from 'react';
import { StyleSheet } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { TabBar, tabsPerLine } from './TabBar';

function Probe({ onChange }: { onChange: (key: string) => void }) {
  const [value, setValue] = useState<'a' | 'b' | 'c'>('a');
  return (
    <TabBar
      value={value}
      onChange={(key) => {
        setValue(key);
        onChange(key);
      }}
      tabs={[
        { key: 'a', label: 'المستخدمون', testID: 'tab-a' },
        { key: 'b', label: 'المقاولين الباطن', testID: 'tab-b' },
        { key: 'c', label: 'كل المشاريع', testID: 'tab-c' },
      ]}
    />
  );
}

describe('TabBar (owner trial 2026-12-08)', () => {
  it('shows every tab with its whole name, the chosen one selected', async () => {
    const onChange = jest.fn();
    await render(<Probe onChange={onChange} />);
    expect(screen.getAllByRole('tab')).toHaveLength(3);
    expect(screen.getByText('المقاولين الباطن')).toBeTruthy();
    expect(screen.getByTestId('tab-a')).toBeSelected();
    await fireEvent.press(screen.getByTestId('tab-b'));
    expect(onChange).toHaveBeenCalledWith('b');
    expect(screen.getByTestId('tab-b')).toBeSelected();
    expect(screen.getByTestId('tab-a')).not.toBeSelected();
  });

  it('shares the line evenly and never cuts a name', async () => {
    await render(<Probe onChange={jest.fn()} />);
    const tab = StyleSheet.flatten(screen.getByTestId('tab-b').props.style);
    expect(tab).toMatchObject({ flexGrow: 1, flexShrink: 1, flexBasis: '29%' });
    expect(screen.getByText('المقاولين الباطن').props.numberOfLines).toBeUndefined();
  });

  it('puts three on a line, and four as two lines of two', () => {
    expect([1, 2, 3, 4, 5, 6].map(tabsPerLine)).toEqual([1, 2, 3, 2, 3, 3]);
  });
});
