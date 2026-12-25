import type { ReactElement, ReactNode } from 'react';
import { SelectField } from './SelectField.web';

jest.mock('./theme', () => ({
  useTheme: () => ({
    text: '#000',
    surface: '#fafafa',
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

  it('stays in reach of screen readers: no opacity 0, only its own text is see-through', () => {
    // User test 2026-12-23, item 22: the contractor picker was skipped as hidden.
    const tree = SelectField({ label: 'المقاول', value: 'b', options, onChange: jest.fn() });
    const [select] = findAll(tree, 'select');
    const props = select?.props as { style: Record<string, unknown>; 'aria-label': string };
    expect(props['aria-label']).toBe('المقاول');
    expect(props.style.opacity).toBeUndefined();
    expect(props.style.color).toBe('transparent');
    const [first] = findAll(select, 'option');
    expect((first?.props as { style: Record<string, unknown> }).style).toMatchObject({
      color: '#000',
      backgroundColor: '#fafafa',
    });
  });
});
