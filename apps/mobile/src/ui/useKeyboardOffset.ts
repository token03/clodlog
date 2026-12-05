import { useEffect } from 'react';
import { Keyboard, Platform } from 'react-native';
import { Easing, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';

export function useKeyboardOffset(onHide?: () => void): SharedValue<number> {
  const keyboardHeight = useSharedValue(0);

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

    const showSub = Keyboard.addListener(showEvent, (e) => {
      const duration = Platform.OS === 'ios' ? Math.max(e.duration || 220, 140) : 160;
      keyboardHeight.value = withTiming(e.endCoordinates.height, {
        duration,
        easing: Easing.out(Easing.cubic),
      });
    });

    const hideSub = Keyboard.addListener(hideEvent, (e) => {
      const duration = Platform.OS === 'ios' ? Math.max(e.duration || 200, 140) : 140;
      keyboardHeight.value = withTiming(0, {
        duration,
        easing: Easing.out(Easing.cubic),
      });
      onHide?.();
    });

    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, [keyboardHeight, onHide]);

  return keyboardHeight;
}
