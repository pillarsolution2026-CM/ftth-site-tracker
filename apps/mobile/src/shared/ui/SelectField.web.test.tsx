import type { ReactElement, ReactNode } from 'react';
import { SelectField } from './SelectField.web';

jest.mock('./theme', () => ({
  useTheme: () => ({
    text: '#000',
    border: '#ccc',
    surfaceAlt: '#fff',
    danger: '#f00',
    muted: '#666',
  }),
}));

/** The elements of a given host type in a tree of plain React elements. */
function findAll(node: ReactNode, type: string, found: ReactElement[] = []): ReactElement[] {
  if (Array.isArray(node)) {
    for (const child of node) findAll(child as ReactNode, type, found);
  } else if (node !== null && typeof node === 'object' && 'props' in node) {
    const element = node as ReactElement<{ children?: ReactNode }>;
    if (element.type === type) found.push(element);
    findAll(element.props.children, type, found);
  }
  return found;
}

describe('SelectField on the iPhone web app', () => {
  const options = [
    { value: '', label: '— اختر —' },
    { value: 'a', label: 'صباحي ١ (مسجَّل بالفعل)', disabled: true },
    { value: 'b', label: 'صباحي ٢' },
  ];

  it('writes a disabled option as a disabled <option>, and sends the picked value', () => {
    const onChange = jest.fn();
    // The twin has no hook but useTheme (mocked): it can be called as a plain function.
    const tree = SelectField({ label: 'المقاول', value: '', options, onChange });
    const [select] = findAll(tree, 'select');
    const rendered = findAll(select, 'option');
    expect(rendered.map((option) => (option.props as { disabled?: boolean }).disabled)).toEqual([
      undefined,
      true,
      undefined,
    ]);
    (select?.props as { onChange: (event: { target: { value: string } }) => void }).onChange({
      target: { value: 'b' },
    });
    expect(onChange).toHaveBeenCalledWith('b');
  });
});
