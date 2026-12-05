import type { ReactNode } from 'react';
import { Pressable, StyleSheet } from 'react-native';
import Animated from 'react-native-reanimated';
import { radii } from '../../ui/theme';
import { usePressScale } from '../../ui/usePressScale';

type TabButtonProps = {
  children: ReactNode;
  isFocused: boolean;
  onPress: () => void;
  onLongPress: () => void;
  accessibilityLabel?: string;
  testID?: string;
};

export function TabButton({
  children,
  isFocused,
  onPress,
  onLongPress,
  accessibilityLabel,
  testID,
}: TabButtonProps) {
  const press = usePressScale(0.88);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={isFocused ? { selected: true } : {}}
      accessibilityLabel={accessibilityLabel}
      testID={testID}
      onPressIn={press.onPressIn}
      onPressOut={press.onPressOut}
      onPress={onPress}
      onLongPress={onLongPress}
      style={styles.button}
    >
      <Animated.View style={press.style}>{children}</Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    flex: 1,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.pill,
  },
});
