import { StyleSheet, View } from 'react-native';
import { render, screen } from '@testing-library/react-native';
import { Button } from './Button';

describe('Button (owner trial 2026-12-08: no cut text)', () => {
  it('grows from the width of its words, so a full row wraps instead of squeezing', async () => {
    await render(
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        <Button grow label="المقاولين الباطن" onPress={jest.fn()} testID="b1" />
        <Button grow label="كل المشاريع" onPress={jest.fn()} testID="b2" />
      </View>,
    );
    const style = StyleSheet.flatten(screen.getByTestId('b1').props.style);
    expect(style).toMatchObject({ flexGrow: 1, flexShrink: 1, flexBasis: 'auto' });
    expect(style.flex).toBeUndefined();
  });

  it('never cuts its label: a long one wraps inside the button', async () => {
    await render(
      <Button label="المقايسة وبنود العقد والقوالب والمرفقات" onPress={jest.fn()} testID="b" />,
    );
    const label = screen.getByText('المقايسة وبنود العقد والقوالب والمرفقات');
    expect(label.props.numberOfLines).toBeUndefined();
    expect(StyleSheet.flatten(label.props.style)).toMatchObject({ flexShrink: 1 });
  });
});
