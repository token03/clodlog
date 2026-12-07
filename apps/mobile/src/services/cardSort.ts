import type { CardSummary } from '../types/catalog';
import { parseCardSort, type CardSort } from '../stores/preferencesStore';
import { getPrimaryPriceCents } from './prices';
import { getRarityRank } from './rarity';

function parseCardNumber(num: string): [number, string] {
  const match = /^(\d+)(.*)$/.exec(num.trim());
  if (!match) return [Number.MAX_SAFE_INTEGER, num];
  return [Number(match[1]), match[2] ?? ''];
}

function compareNumbers(a: CardSummary, b: CardSummary): number {
  const [na, sa] = parseCardNumber(a.number);
  const [nb, sb] = parseCardNumber(b.number);
  return na !== nb ? na - nb : sa.localeCompare(sb);
}

/** Orders cards by a sort, falling back to set number */
export function compareCards(
  a: CardSummary,
  b: CardSummary,
  sort: CardSort,
  pricesByCard?: Record<string, Record<string, number>>
): number {
  const { key, direction } = parseCardSort(sort);
  const sign = direction === 'asc' ? 1 : -1;
  if (key === 'price') {
    const pa = getPrimaryPriceCents(pricesByCard?.[a.id]);
    const pb = getPrimaryPriceCents(pricesByCard?.[b.id]);
    if (pa == null || pb == null) {
      if (pa != null) return -1;
      if (pb != null) return 1;
    } else if (pa !== pb) {
      return (pa - pb) * sign;
    }
  }
  if (key === 'rarity') {
    const diff = getRarityRank(a.rarity) - getRarityRank(b.rarity);
    if (diff !== 0) return diff * sign;
  }
  if (key === 'name') {
    const diff = a.name.localeCompare(b.name);
    if (diff !== 0) return diff * sign;
  }
  const numberDiff = compareNumbers(a, b);
  return key === 'number' ? numberDiff * sign : numberDiff;
}
