import { useEffect, useState } from 'react';
import { Skia, type SkData, type SkImage } from '@shopify/react-native-skia';

const MAX_CACHE_ENTRIES = 28;
const MAX_RETRIES = 3;
const MAX_PREFETCHED = 6;

const imageCache = new Map<string, SkImage>();
const inFlight = new Map<string, Promise<SkImage | null>>();
const prefetched = new Map<string, Promise<SkData>>();
const decodeQueue: Array<() => void> = [];
let decodeScheduled = false;

function scheduleDecode(data: SkData): Promise<SkImage | null> {
  return new Promise((resolve) => {
    decodeQueue.push(() => {
      try {
        resolve(Skia.Image.MakeImageFromEncoded(data));
      } catch {
        resolve(null);
      }
    });
    if (!decodeScheduled) {
      decodeScheduled = true;
      const drainOne = () => {
        const next = decodeQueue.shift();
        if (next) next();
        if (decodeQueue.length > 0) {
          requestAnimationFrame(drainOne);
        } else {
          decodeScheduled = false;
        }
      };
      requestAnimationFrame(drainOne);
    }
  });
}

function getCached(uri: string): SkImage | null {
  const hit = imageCache.get(uri);
  if (!hit) return null;
  imageCache.delete(uri);
  imageCache.set(uri, hit);
  return hit;
}

function setCached(uri: string, img: SkImage): void {
  imageCache.delete(uri);
  imageCache.set(uri, img);
  while (imageCache.size > MAX_CACHE_ENTRIES) {
    const oldestKey = imageCache.keys().next().value;
    if (!oldestKey) break;
    imageCache.delete(oldestKey);
  }
}

function takeData(uri: string): Promise<SkData> {
  const pending = prefetched.get(uri);
  if (!pending) return Skia.Data.fromURI(uri);
  prefetched.delete(uri);
  return pending;
}

async function decodeUriOnce(uri: string): Promise<SkImage | null> {
  return scheduleDecode(await takeData(uri));
}

/** Downloads an image's bytes ahead of need; decoding, which blocks the JS thread, waits for loadSkiaImage */
export function prefetchSkiaImage(uri: string): void {
  if (imageCache.has(uri) || inFlight.has(uri) || prefetched.has(uri)) return;
  const pending = Skia.Data.fromURI(uri);
  pending.catch(() => {
    if (prefetched.get(uri) === pending) prefetched.delete(uri);
  });
  prefetched.set(uri, pending);
  while (prefetched.size > MAX_PREFETCHED) {
    const oldestKey = prefetched.keys().next().value;
    if (!oldestKey) break;
    prefetched.delete(oldestKey);
  }
}

export async function loadSkiaImage(uri: string): Promise<SkImage | null> {
  const cached = getCached(uri);
  if (cached) return cached;

  const existing = inFlight.get(uri);
  if (existing) return existing;

  const task = (async () => {
    for (let attempt = 0; attempt < MAX_RETRIES; attempt += 1) {
      try {
        const img = await decodeUriOnce(uri);
        if (img) {
          setCached(uri, img);
          return img;
        }
      } catch {
        // Retry transient native network or decode failures
      }
      if (attempt < MAX_RETRIES - 1) {
        await new Promise((resolve) => setTimeout(resolve, 140 * (attempt + 1)));
      }
    }
    return null;
  })().finally(() => {
    inFlight.delete(uri);
  });

  inFlight.set(uri, task);
  return task;
}

export function useSkiaImage(uri: string | null | undefined): SkImage | null {
  const [image, setImage] = useState<SkImage | null>(() => (uri ? getCached(uri) : null));

  useEffect(() => {
    if (!uri) {
      setImage(null);
      return;
    }

    const cached = getCached(uri);
    if (cached) {
      setImage(cached);
      return;
    }

    let cancelled = false;
    setImage(null);

    void loadSkiaImage(uri).then((loaded) => {
      if (!cancelled && loaded) {
        setImage(loaded);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [uri]);

  return image;
}
