import { useCallback } from 'react';
import { useRouter } from 'expo-router';

export function useOpenCard(): (cardId: string, thumbUri: string) => void {
  const router = useRouter();
  return useCallback(
    (cardId: string, thumbUri: string) => {
      router.push({ pathname: '/card/[id]', params: { id: cardId, thumb: thumbUri } });
    },
    [router]
  );
}
