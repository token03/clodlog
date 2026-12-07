import Constants from 'expo-constants';
import { createMMKV } from 'react-native-mmkv';

function resolveDataUrl(): string {
  const configured = (
    process.env.EXPO_PUBLIC_DATA_URL ?? process.env.EXPO_PUBLIC_API_URL
  )?.trim();
  if (configured) return configured.replace(/\/+$/, '');

  const hostUri = Constants.expoConfig?.hostUri;
  const host = hostUri?.split(':')[0];
  if (host && !host.endsWith('.exp.direct') && !host.includes('ngrok')) {
    return `http://${host}:3000`;
  }

  return 'http://localhost:3000';
}

export const DATA_URL = resolveDataUrl();

const responseCache = createMMKV({ id: 'clodlog-static-json' });

export interface CachedJson<T> {
  data: T;
  fetchedAt: number;
}

/** Fetches static JSON; `cache` keeps the last good response on disk for {@link readCachedJson} */
export async function fetchStaticJson<T>(
  path: string,
  options?: { optional?: boolean; cache?: boolean }
): Promise<T | null> {
  const url = `${DATA_URL}${path.startsWith('/') ? path : `/${path}`}`;
  const res = await fetch(url);
  if (res.status === 404 && options?.optional) {
    return null;
  }
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching ${path}`);
  }
  const body = await res.text();
  if (options?.cache) {
    responseCache.set(path, body);
    responseCache.set(`${path}#fetchedAt`, Date.now());
  }
  return JSON.parse(body) as T;
}

/** The last response cached by {@link fetchStaticJson}, from a previous launch or this one */
export function readCachedJson<T>(path: string): CachedJson<T> | undefined {
  const body = responseCache.getString(path);
  const fetchedAt = responseCache.getNumber(`${path}#fetchedAt`);
  if (body === undefined || fetchedAt === undefined) return undefined;
  return { data: JSON.parse(body) as T, fetchedAt };
}
