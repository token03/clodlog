import type { ReactNode } from 'react';
import { styled, ThemeableStack } from 'tamagui';

const StyledTabButton = styled(ThemeableStack, {
  f: 1,
  h: '100%',
  ai: 'center',
  jc: 'center',
  br: '$10',
  pressStyle: {
    bg: '$backgroundPress',
    scale: 0.95,
    opacity: 0.8,
  },
});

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
  return (
    <StyledTabButton
      accessibilityRole="button"
      accessibilityState={isFocused ? { selected: true } : {}}
      accessibilityLabel={accessibilityLabel}
      testID={testID}
      onPress={onPress}
      onLongPress={onLongPress}
    >
      {children}
    </StyledTabButton>
  );
}
