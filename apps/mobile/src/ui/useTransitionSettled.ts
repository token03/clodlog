import { startTransition, useEffect, useState } from 'react';
import { useNavigation, type NativeStackNavigationProp } from 'expo-router';

type StackNavigation = NativeStackNavigationProp<Record<string, object | undefined>>;

export function useTransitionSettled(): boolean {
  const navigation = useNavigation<StackNavigation>();
  const [settled, setSettled] = useState(false);

  useEffect(
    () =>
      navigation.addListener('transitionEnd', () => startTransition(() => setSettled(true))),
    [navigation]
  );

  return settled;
}
