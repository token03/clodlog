import { useEffect, useState } from 'react';
import { PixelRatio } from 'react-native';
import { drawAsImage, type SkImage } from '@shopify/react-native-skia';
import { useSharedValue, type SharedValue } from 'react-native-reanimated';
import { loadSkiaImage } from '../../ui/useSkiaImage';
import type { BinderPocket, PageMetrics } from './binderLayout';
import { PageArt } from './PageArt';

export type PageImages = Record<number, SkImage>;

/**
 * Renders the given pages into images the binder canvas can draw and curl.
 * Pages render straight away with empty sleeves, then again as card art arrives.
 */
export function usePageImages(
  pages: BinderPocket[][],
  indices: readonly number[],
  metrics: PageMetrics | null
): { images: SharedValue<PageImages>; ready: boolean } {
  const images = useSharedValue<PageImages>({});
  const [ready, setReady] = useState(false);
  const indicesKey = indices.join(',');

  useEffect(() => {
    if (!metrics) return;
    const visible = indicesKey.split(',').map(Number);
    const scale = PixelRatio.get();
    const size = { width: metrics.pageWidth * scale, height: metrics.pageHeight * scale };
    const cardImages = new Map<string, SkImage>();
    let cancelled = false;
    let latest = 0;
    let frame: number | null = null;

    const compose = async () => {
      frame = null;
      const generation = ++latest;
      const next: PageImages = {};
      for (const index of visible) {
        const art = await drawAsImage(
          <PageArt pockets={pages[index]!} cardImages={cardImages} metrics={metrics} scale={scale} />,
          size
        );
        const image = art?.makeNonTextureImage();
        if (image) next[index] = image;
      }
      if (cancelled || generation !== latest) return;
      images.value = next;
      setReady(true);
    };

    const scheduleCompose = () => {
      frame ??= requestAnimationFrame(() => void compose());
    };

    scheduleCompose();
    for (const index of visible) {
      for (const card of pages[index]!) {
        if (!card) continue;
        void loadSkiaImage(card.imageUri).then((image) => {
          if (cancelled || !image) return;
          cardImages.set(card.imageUri, image);
          scheduleCompose();
        });
      }
    }

    return () => {
      cancelled = true;
      if (frame !== null) cancelAnimationFrame(frame);
    };
  }, [images, indicesKey, metrics, pages]);

  return { images, ready };
}
