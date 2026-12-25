import { StyleSheet, Text, View, type TextStyle } from 'react-native';
import { ltrText } from '../../../shared/ui/ltr-text';

/**
 * A code alone on its line (a box or cabinet name): it starts where the Arabic titles start (the
 * row follows the layout direction) and keeps its own left-to-right order inside.
 */
export function CodeTitle({
  children,
  style,
}: {
  children: string;
  style?: TextStyle | TextStyle[];
}) {
  return (
    <View style={styles.row}>
      <Text style={[styles.text, style, ltrText]}>{children}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row' },
  text: { flexShrink: 1 },
});
