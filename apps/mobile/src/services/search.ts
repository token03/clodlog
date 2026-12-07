import type { CardSet } from '@clodlog/shared';
import type { CardSummary } from '../types/catalog';
import { normalizeText } from './text';
import {
  activeFilterCount,
  matchesFilters,
  numberingOf,
  type CardFacets,
  type CardFilters,
} from './cardFilters';

/** One card in data/search-index.json, written by apps/pipeline/build_search_index.py */
export type SearchIndexRow = [
  id: string,
  name: string,
  number: string,
  printedTotal: string,
  setId: string,
  setName: string,
  ptcgoCode: string,
  rarity: string,
  artist: string,
  thumb: string,
  kind: CardFacets['kind'],
  subtypes: string[],
  types: string,
  hp: number,
  weaknesses: string,
  resistances: string,
  retreat: number,
  regulationMark: string,
  legal: number,
  has: number,
  series: string,
];

export const SEARCH_INDEX_COLUMNS = 21;

const SUPERTYPES: Record<CardFacets['kind'], string> = {
  P: 'Pokémon',
  T: 'Trainer',
  E: 'Energy',
};

export interface IndexedCard {
  row: SearchIndexRow;
  facets: CardFacets;
  /** Position of the card's set in release order, newest highest */
  setOrder: number;
  normName: string;
  compactName: string;
  nameWords: string[];
  normNum: string;
  rawNumLower: string;
  normTotal: string;
  normSetId: string;
  normPtcgo: string;
  setWords: string[];
  compactSet: string;
  normRarity: string;
  rarityWords: string[];
  artistWords: string[];
  compactArtist: string;
}

const NICKNAME_EXPANSIONS: Record<string, string[]> = {
  zard: ['charizard'],
  pika: ['pikachu'],
  mew2: ['mewtwo'],
  ray: ['rayquaza'],
  tina: ['giratina'],
  moonbreon: ['umbreon', 'vmax'],
  gengy: ['gengar'],
  lugs: ['lugia'],
  blasto: ['blastoise'],
  venu: ['venusaur'],
  drago: ['dragonite'],
  gyara: ['gyarados'],
  snor: ['snorlax'],
  mimi: ['mimikyu'],
  cz: ['crown', 'zenith'],
  pre: ['prismatic', 'evolutions'],
  evs: ['evolving', 'skies'],
};

const RARITY_PHRASE_ALIASES: Record<string, readonly string[]> = {
  sir: ['special illustration rare'],
  sar: ['special illustration rare'],
  ir: ['illustration rare'],
  ar: ['illustration rare'],
  hr: ['hyper rare', 'mega hyper rare'],
  gold: ['hyper rare', 'mega hyper rare', 'rare secret'],
  ur: ['ultra rare', 'rare ultra'],
  dr: ['double rare'],
  rr: ['radiant rare'],
  tg: ['trainer gallery'],
  gg: ['galarian gallery'],
  ace: ['ace spec'],
};

let prevRow = new Int16Array(64);
let currRow = new Int16Array(64);
let prev2Row = new Int16Array(64);

function ensureRowCapacity(size: number) {
  if (prevRow.length >= size) return;
  const next = Math.max(size, prevRow.length * 2);
  prevRow = new Int16Array(next);
  currRow = new Int16Array(next);
  prev2Row = new Int16Array(next);
}

function stripLeadingZeros(value: string): string {
  const lower = value.toLowerCase().trim();
  const match = /^([a-z]*)0*(\d+)([a-z]*)$/.exec(lower);
  if (!match) return lower;
  return `${match[1]}${match[2]}${match[3]}`;
}

function editDistanceWithin(a: string, b: string, maxDist: number): number {
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > maxDist) return maxDist + 1;
  if (a === b) return 0;
  if (la === 0) return lb;
  if (lb === 0) return la;

  ensureRowCapacity(lb + 1);
  for (let j = 0; j <= lb; j += 1) {
    prevRow[j] = j;
  }

  for (let i = 1; i <= la; i += 1) {
    currRow[0] = i;
    let rowMin = i;
    const ca = a.charCodeAt(i - 1);

    for (let j = 1; j <= lb; j += 1) {
      const cb = b.charCodeAt(j - 1);
      const cost = ca === cb ? 0 : 1;
      let val = prevRow[j]! + 1;
      const ins = currRow[j - 1]! + 1;
      const sub = prevRow[j - 1]! + cost;
      if (ins < val) val = ins;
      if (sub < val) val = sub;

      if (
        i > 1 &&
        j > 1 &&
        ca === b.charCodeAt(j - 2) &&
        a.charCodeAt(i - 2) === cb
      ) {
        const trans = prev2Row[j - 2]! + 1;
        if (trans < val) val = trans;
      }

      currRow[j] = val;
      if (val < rowMin) rowMin = val;
    }

    if (rowMin > maxDist) return maxDist + 1;

    const tmp = prev2Row;
    prev2Row = prevRow;
    prevRow = currRow;
    currRow = tmp;
  }

  return prevRow[lb]!;
}

function scoreWordList(
  token: string,
  words: readonly string[],
  compact: string,
  allowTypo: boolean
): number {
  let best = 0;
  const tLen = token.length;
  const maxDist = !allowTypo ? 0 : tLen >= 6 ? 2 : tLen >= 4 ? 1 : 0;

  for (let i = 0; i < words.length; i += 1) {
    const w = words[i]!;
    if (w === token) return 1.0;
    if (w.startsWith(token)) {
      if (0.86 > best) best = 0.86;
      continue;
    }
    if (maxDist > 0 && w.length >= 3) {
      const dist = editDistanceWithin(token, w, maxDist);
      if (dist <= maxDist) {
        const s = dist === 1 ? 0.66 : 0.46;
        if (s > best) best = s;
        continue;
      }
      if (w.length > tLen + 1) {
        const pDist = editDistanceWithin(token, w.slice(0, tLen), 1);
        if (pDist <= 1 && 0.56 > best) {
          best = 0.56;
        }
      }
    }
  }

  if (best < 0.7 && tLen >= 3 && compact.includes(token)) {
    best = compact.startsWith(token) ? 0.78 : 0.68;
  }

  return best;
}

interface ParsedToken {
  raw: string;
  norm: string;
  numPart?: string;
  totalPart?: string;
  rarityPhrases?: readonly string[];
}

function parseQuery(rawQuery: string): { fullNorm: string; tokens: ParsedToken[] } {
  const parts = rawQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const tokens: ParsedToken[] = [];

  for (const part of parts) {
    const cleaned = part.replace(/^#/, '');
    const slashMatch = /^([a-z]*\d+[a-z]*)\/(\d+)$/.exec(cleaned);
    if (slashMatch) {
      tokens.push({
        raw: cleaned,
        norm: stripLeadingZeros(slashMatch[1]!),
        numPart: stripLeadingZeros(slashMatch[1]!),
        totalPart: stripLeadingZeros(slashMatch[2]!),
      });
      continue;
    }

    const norm = normalizeText(cleaned);
    if (!norm) continue;
    for (const sub of norm.split(' ')) {
      const nick = NICKNAME_EXPANSIONS[sub];
      if (nick) {
        for (const expanded of nick) {
          tokens.push({ raw: expanded, norm: expanded });
        }
      } else {
        tokens.push({
          raw: cleaned,
          norm: sub,
          rarityPhrases: RARITY_PHRASE_ALIASES[sub],
        });
      }
    }
  }

  const fullNorm = tokens.map((t) => t.norm).join(' ');
  return { fullNorm, tokens };
}

export function buildIndexedCards(rows: SearchIndexRow[]): IndexedCard[] {
  let setOrder = 0;
  let previousSetId = '';
  return rows.map((row) => {
    const [
      ,
      name,
      number,
      printedTotal,
      setId,
      setName,
      ptcgoCode,
      rarity,
      artist,
      ,
      kind,
      subtypes,
      types,
      hp,
      weaknesses,
      resistances,
      retreat,
      regulationMark,
      legal,
      has,
      series,
    ] = row;
    if (setId !== previousSetId) {
      previousSetId = setId;
      setOrder += 1;
    }
    const normName = normalizeText(name);
    const normSetName = normalizeText(setName);
    const normSetId = normalizeText(setId);
    const normPtcgo = normalizeText(ptcgoCode);
    const normRarity = normalizeText(rarity);
    const normArtist = normalizeText(artist);

    const setWords = [
      ...(normSetName ? normSetName.split(' ') : []),
      ...(normSetId ? [normSetId] : []),
      ...(normPtcgo ? [normPtcgo] : []),
    ];

    return {
      row,
      facets: {
        kind,
        subtypes,
        types,
        hp,
        weaknesses,
        resistances,
        retreat,
        regulationMark,
        legal,
        has,
        rarity,
        series,
        setId,
        setName,
        setCode: ptcgoCode,
        numbering: numberingOf(number, Number(printedTotal)),
      },
      setOrder,
      normName,
      compactName: normName.replace(/ /g, ''),
      nameWords: normName ? normName.split(' ') : [],
      normNum: stripLeadingZeros(number),
      rawNumLower: number.toLowerCase(),
      normTotal: stripLeadingZeros(printedTotal),
      normSetId,
      normPtcgo,
      setWords,
      compactSet: `${normSetName}${normSetId}${normPtcgo}`.replace(/ /g, ''),
      normRarity,
      rarityWords: normRarity ? normRarity.split(' ') : [],
      artistWords: normArtist ? normArtist.split(' ') : [],
      compactArtist: normArtist.replace(/ /g, ''),
    };
  });
}

function scoreIndexedCard(
  entry: IndexedCard,
  tokens: readonly ParsedToken[],
  fullNorm: string
): number {
  let total = 0;

  for (let i = 0; i < tokens.length; i += 1) {
    const t = tokens[i]!;
    let tokenBest = 0;

    if (t.numPart) {
      if (entry.normNum === t.numPart) {
        tokenBest = entry.normTotal === t.totalPart ? 140 : 100;
      } else {
        return 0;
      }
    } else {
      const numCandidate = stripLeadingZeros(t.norm);
      const isNumericLike = /\d/.test(t.norm);

      if (isNumericLike) {
        if (entry.normNum === numCandidate || entry.rawNumLower === t.norm) {
          tokenBest = Math.max(tokenBest, 112);
        } else if (entry.normNum.startsWith(numCandidate) && numCandidate.length >= 2) {
          tokenBest = Math.max(tokenBest, 74);
        }
      }

      const nameMatch = scoreWordList(t.norm, entry.nameWords, entry.compactName, true);
      if (nameMatch > 0) {
        tokenBest = Math.max(tokenBest, nameMatch * 120);
      }

      if (t.norm === entry.normSetId || (entry.normPtcgo && t.norm === entry.normPtcgo)) {
        tokenBest = Math.max(tokenBest, 102);
      } else {
        const setMatch = scoreWordList(t.norm, entry.setWords, entry.compactSet, t.norm.length >= 4);
        if (setMatch > 0) {
          tokenBest = Math.max(tokenBest, setMatch * 86);
        }
      }

      if (t.rarityPhrases && entry.normRarity) {
        for (const phrase of t.rarityPhrases) {
          if (entry.normRarity.includes(phrase)) {
            tokenBest = Math.max(tokenBest, 88);
            break;
          }
        }
      }
      if (entry.rarityWords.length > 0 && tokenBest < 78) {
        const rarMatch = scoreWordList(t.norm, entry.rarityWords, entry.normRarity.replace(/ /g, ''), false);
        if (rarMatch > 0) {
          tokenBest = Math.max(tokenBest, rarMatch * 74);
        }
      }

      if (entry.artistWords.length > 0 && tokenBest < 68 && t.norm.length >= 3) {
        const artistMatch = scoreWordList(t.norm, entry.artistWords, entry.compactArtist, t.norm.length >= 5);
        if (artistMatch > 0) {
          tokenBest = Math.max(tokenBest, artistMatch * 66);
        }
      }
    }

    if (tokenBest <= 0) return 0;
    total += tokenBest;
  }

  if (fullNorm.length >= 2) {
    if (entry.normName === fullNorm) {
      total += 70;
    } else if (entry.normName.startsWith(fullNorm)) {
      total += 36;
    }
  }

  return total;
}

/** How many cards {@link searchIndexedCards} would find with no result limit */
export function countIndexedCards(
  indexed: readonly IndexedCard[],
  query: string,
  filters: CardFilters
): number {
  const { fullNorm, tokens } = parseQuery(query);
  let count = 0;
  for (let i = 0; i < indexed.length; i += 1) {
    const entry = indexed[i]!;
    if (!matchesFilters(entry.facets, filters)) continue;
    if (tokens.length === 0 || scoreIndexedCard(entry, tokens, fullNorm) > 0) count += 1;
  }
  return count;
}

function toCardSummary({ row, facets }: IndexedCard): CardSummary {
  const [id, name, number, , setId, , , rarity, , thumb] = row;
  return {
    id,
    name,
    supertype: SUPERTYPES[facets.kind],
    subtypes: [...facets.subtypes],
    hp: facets.hp > 0 ? String(facets.hp) : undefined,
    types: [],
    number,
    rarity: rarity || undefined,
    setId,
    thumb,
  };
}

/**
 * Cards matching every filter, ranked by how well they match the query. With filters but no
 * query, every matching card comes back, newest set first.
 */
export function searchIndexedCards(
  indexed: readonly IndexedCard[],
  query: string,
  filters: CardFilters,
  getPriceCents?: (cardId: string) => number | null,
  limit = 200
): CardSummary[] {
  const { fullNorm, tokens } = parseQuery(query);
  const filtering = activeFilterCount(filters) > 0;
  if (tokens.length === 0) {
    if (!filtering) return [];
    return indexed
      .filter((entry) => matchesFilters(entry.facets, filters))
      .sort((a, b) => b.setOrder - a.setOrder)
      .map(toCardSummary);
  }

  const scored: { entry: IndexedCard; score: number }[] = [];

  for (let i = 0; i < indexed.length; i += 1) {
    const entry = indexed[i]!;
    if (filtering && !matchesFilters(entry.facets, filters)) continue;
    const baseScore = scoreIndexedCard(entry, tokens, fullNorm);
    if (baseScore <= 0) continue;

    const priceCents = getPriceCents?.(entry.row[0]) ?? null;
    const priceBoost = priceCents && priceCents > 0 ? Math.log10(priceCents / 100 + 1) * 18 : 0;
    scored.push({ entry, score: baseScore + priceBoost });
  }

  scored.sort((a, b) => b.score - a.score);

  return scored.slice(0, limit).map(({ entry }) => toCardSummary(entry));
}

export function fuzzyFilterCards(cards: readonly CardSummary[], query: string): CardSummary[] {
  const { fullNorm, tokens } = parseQuery(query);
  if (tokens.length === 0) return [...cards];

  const scored: { card: CardSummary; score: number }[] = [];
  for (let i = 0; i < cards.length; i += 1) {
    const card = cards[i]!;
    const normName = normalizeText(card.name);
    const nameWords = normName ? normName.split(' ') : [];
    const compactName = normName.replace(/ /g, '');
    const normNum = stripLeadingZeros(card.number);
    const rawNumLower = card.number.toLowerCase();
    const normRarity = normalizeText(card.rarity ?? '');
    const rarityWords = normRarity ? normRarity.split(' ') : [];

    let total = 0;
    let matched = true;

    for (const t of tokens) {
      let best = 0;
      if (t.numPart) {
        if (normNum === t.numPart) best = 120;
      } else {
        if (/\d/.test(t.norm)) {
          const numCand = stripLeadingZeros(t.norm);
          if (normNum === numCand || rawNumLower === t.norm) best = Math.max(best, 110);
          else if (normNum.startsWith(numCand)) best = Math.max(best, 72);
        }
        best = Math.max(best, scoreWordList(t.norm, nameWords, compactName, true) * 120);
        if (t.rarityPhrases && normRarity) {
          for (const phrase of t.rarityPhrases) {
            if (normRarity.includes(phrase)) best = Math.max(best, 85);
          }
        }
        if (rarityWords.length > 0 && best < 74) {
          best = Math.max(best, scoreWordList(t.norm, rarityWords, normRarity.replace(/ /g, ''), false) * 72);
        }
      }
      if (best <= 0) {
        matched = false;
        break;
      }
      total += best;
    }

    if (!matched) continue;
    if (normName === fullNorm) total += 60;
    else if (normName.startsWith(fullNorm)) total += 30;
    scored.push({ card, score: total });
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.map((s) => s.card);
}

export function fuzzyFilterSets(sets: readonly CardSet[], query: string, limit = 12): CardSet[] {
  const { tokens } = parseQuery(query);
  if (tokens.length === 0) return sets.slice(0, limit);

  const scored: { set: CardSet; score: number }[] = [];
  for (let i = 0; i < sets.length; i += 1) {
    const s = sets[i]!;
    const normName = normalizeText(s.name);
    const normSeries = normalizeText(s.series);
    const normId = normalizeText(s.id);
    const normCode = normalizeText(s.ptcgoCode ?? '');
    const words = [
      ...(normName ? normName.split(' ') : []),
      ...(normSeries ? normSeries.split(' ') : []),
      ...(normId ? [normId] : []),
      ...(normCode ? [normCode] : []),
    ];
    const compact = `${normName}${normSeries}${normId}${normCode}`.replace(/ /g, '');

    let total = 0;
    let matched = true;
    for (const t of tokens) {
      let best = 0;
      if (t.norm === normId || (normCode && t.norm === normCode)) {
        best = 110;
      } else {
        best = scoreWordList(t.norm, words, compact, t.norm.length >= 4) * 100;
      }
      if (best <= 0) {
        matched = false;
        break;
      }
      total += best;
    }

    if (!matched) continue;
    scored.push({ set: s, score: total });
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((item) => item.set);
}
