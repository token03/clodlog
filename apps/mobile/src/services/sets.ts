import type { CardSet } from '@clodlog/shared';
import { fetchStaticJson } from './api';

let cachedSetsPromise: Promise<CardSet[]> | null = null;

async function loadAllSets(): Promise<CardSet[]> {
  if (!cachedSetsPromise) {
    cachedSetsPromise = fetchStaticJson<CardSet[]>('/data/sets/en.json')
      .then((sets) => sets ?? [])
      .catch((err) => {
        cachedSetsPromise = null;
        throw err;
      });
  }
  return cachedSetsPromise;
}

export async function getSetsBySeries(): Promise<Record<string, CardSet[]>> {
  const sets = await loadAllSets();
  const grouped: Record<string, CardSet[]> = {};
  for (const s of sets) {
    if (!grouped[s.series]) grouped[s.series] = [];
    grouped[s.series]!.push(s);
  }
  return grouped;
}
