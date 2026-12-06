import { useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { cardDetailQuery, resolveCardTextures } from '../../services/cards';
import { prefetchSkiaImage } from '../../ui/useSkiaImage';

/** Fetches a card's detail and downloads its shader textures so the detail screen opens warm */
export function useWarmCard(cardId: string): () => void {
  const queryClient = useQueryClient();
  return useCallback(() => {
    void queryClient.fetchQuery(cardDetailQuery(cardId)).then(({ data }) => {
      const textures = resolveCardTextures(data.variants[0]!);
      for (const textureUri of [textures.front, textures.foil, textures.etch]) {
        if (textureUri) prefetchSkiaImage(textureUri);
      }
    });
  }, [cardId, queryClient]);
}
