import type { CardSummary } from '../types/catalog';
import { parseCardSort, type CardSort } from '../stores/preferencesStore';
import { getPrimaryPriceCents } from './prices';
import { getRarityRank } from './rarity';

interface SortKeys {
  card: CardSummary;
  price: number | null;
  rarity: number;
  setRank: number;
  number: number;
  numberSuffix: string;
}

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function sortKeys(
  card: CardSummary,
  pricesByCard: Record<string, Record<string, number>> | undefined,
  setRank: ((setId: string) => number) | undefined
): SortKeys {
  const match = /^(\d+)(.*)$/.exec(card.number.trim());
  return {
    card,
    price: getPrimaryPriceCents(pricesByCard?.[card.id]),
    rarity: getRarityRank(card.rarity),
    setRank: setRank?.(card.setId) ?? 0,
    number: match ? Number(match[1]) : Number.MAX_SAFE_INTEGER,
    numberSuffix: match ? match[2]! : card.number,
  };
}

/**
 * Cards in a sort's order, falling back to catalog order: by `setRank` (newest set lowest), then
 * set number. Each card's keys are read once up front rather than on every comparison.
 */
export function sortCards(
  cards: readonly CardSummary[],
  sort: CardSort,
  pricesByCard?: Record<string, Record<string, number>>,
  setRank?: (setId: string) => number
): CardSummary[] {
  const { key, direction } = parseCardSort(sort);
  const sign = direction === 'asc' ? 1 : -1;
  const byNumber = (a: SortKeys, b: SortKeys) => {
    if (a.setRank !== b.setRank) return a.setRank - b.setRank;
    if (a.number !== b.number) return a.number - b.number;
    return compareText(a.numberSuffix, b.numberSuffix);
  };

  const compare = (a: SortKeys, b: SortKeys): number => {
    if (key === 'price') {
      if (a.price == null || b.price == null) {
        if (a.price != null) return -1;
        if (b.price != null) return 1;
      } else if (a.price !== b.price) {
        return (a.price - b.price) * sign;
      }
    }
    if (key === 'rarity' && a.rarity !== b.rarity) return (a.rarity - b.rarity) * sign;
    return key === 'number' ? byNumber(a, b) * sign : byNumber(a, b);
  };

  return cards
    .map((card) => sortKeys(card, pricesByCard, setRank))
    .sort(compare)
    .map((keys) => keys.card);
}
