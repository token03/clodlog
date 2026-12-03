import Constants from 'expo-constants';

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

export async function fetchStaticJson<T>(
  path: string,
  options?: { optional?: boolean }
): Promise<T | null> {
  const url = `${DATA_URL}${path.startsWith('/') ? path : `/${path}`}`;
  const res = await fetch(url);
  if (res.status === 404 && options?.optional) {
    return null;
  }
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching ${path}`);
  }
  return (await res.json()) as T;
}
