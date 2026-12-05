import { useCallback } from 'react';
import { useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import type { CardSet } from '@clodlog/shared';
import { setCardsQuery } from '../../services/cards';
import { usePressScale } from '../../ui/usePressScale';

export function useSetPress(set: CardSet, pressedScale: number) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const press = usePressScale(pressedScale);
  const { onPressIn: scaleIn } = press;

  const onPressIn = useCallback(() => {
    scaleIn();
    void queryClient.prefetchQuery(setCardsQuery(set.id));
  }, [queryClient, scaleIn, set.id]);

  const onPress = useCallback(() => {
    router.push({ pathname: '/card/search', params: { setId: set.id, setName: set.name } });
  }, [router, set.id, set.name]);

  return { onPressIn, onPressOut: press.onPressOut, onPress, style: press.style };
}
