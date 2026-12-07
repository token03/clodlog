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
  compactRarity: string;
  rarityWords: string[];
  artistWords: string[];
  compactArtist: string;
  /** Ids shared by every card with the same name, set, rarity or artist, so a query scores each once */
  nameId: number;
  setKeyId: number;
  rarityId: number;
  artistId: number;
}

/** How many distinct names, sets, rarities and artists an index holds, sizing per-query caches */
interface InternCounts {
  names: number;
  sets: number;
  rarities: number;
  artists: number;
}

const internCounts = new WeakMap<readonly IndexedCard[], InternCounts>();

function interner(): { id: (key: string) => number; size: () => number } {
  const ids = new Map<string, number>();
  return {
    id: (key) => {
      let found = ids.get(key);
      if (found === undefined) {
        found = ids.size;
        ids.set(key, found);
      }
      return found;
    },
    size: () => ids.size,
  };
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
  numCandidate: string;
  numericLike: boolean;
}

function textToken(raw: string, norm: string, rarityPhrases?: readonly string[]): ParsedToken {
  return {
    raw,
    norm,
    rarityPhrases,
    numCandidate: stripLeadingZeros(norm),
    numericLike: /\d/.test(norm),
  };
}

function parseQuery(rawQuery: string): { fullNorm: string; tokens: ParsedToken[] } {
  const parts = rawQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const tokens: ParsedToken[] = [];

  for (const part of parts) {
    const cleaned = part.replace(/^#/, '');
    const slashMatch = /^([a-z]*\d+[a-z]*)\/(\d+)$/.exec(cleaned);
    if (slashMatch) {
      const numPart = stripLeadingZeros(slashMatch[1]!);
      tokens.push({
        raw: cleaned,
        norm: numPart,
        numPart,
        totalPart: stripLeadingZeros(slashMatch[2]!),
        numCandidate: numPart,
        numericLike: true,
      });
      continue;
    }

    const norm = normalizeText(cleaned);
    if (!norm) continue;
    for (const sub of norm.split(' ')) {
      const nick = NICKNAME_EXPANSIONS[sub];
      if (nick) {
        for (const expanded of nick) {
          tokens.push(textToken(expanded, expanded));
        }
      } else {
        tokens.push(textToken(cleaned, sub, RARITY_PHRASE_ALIASES[sub]));
      }
    }
  }

  const fullNorm = tokens.map((t) => t.norm).join(' ');
  return { fullNorm, tokens };
}

export function buildIndexedCards(rows: SearchIndexRow[]): IndexedCard[] {
  let setOrder = 0;
  let previousSetId = '';
  const names = interner();
  const sets = interner();
  const rarities = interner();
  const artists = interner();
  const indexed = rows.map((row): IndexedCard => {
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

    const compactSet = `${normSetName}${normSetId}${normPtcgo}`.replace(/ /g, '');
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
      compactSet,
      normRarity,
      compactRarity: normRarity.replace(/ /g, ''),
      rarityWords: normRarity ? normRarity.split(' ') : [],
      artistWords: normArtist ? normArtist.split(' ') : [],
      compactArtist: normArtist.replace(/ /g, ''),
      nameId: names.id(normName),
      setKeyId: sets.id(`${normSetName}|${normSetId}|${normPtcgo}`),
      rarityId: rarities.id(normRarity),
      artistId: artists.id(normArtist),
    };
  });
  internCounts.set(indexed, {
    names: names.size(),
    sets: sets.size(),
    rarities: rarities.size(),
    artists: artists.size(),
  });
  return indexed;
}

/** Word-list scores for one token, filled lazily per distinct name, set, rarity and artist */
interface TokenScoreCache {
  name: Float32Array;
  set: Float32Array;
  rarity: Float32Array;
  artist: Float32Array;
}

const UNSCORED = -1;

function tokenScoreCache(counts: InternCounts): TokenScoreCache {
  return {
    name: new Float32Array(counts.names).fill(UNSCORED),
    set: new Float32Array(counts.sets).fill(UNSCORED),
    rarity: new Float32Array(counts.rarities).fill(UNSCORED),
    artist: new Float32Array(counts.artists).fill(UNSCORED),
  };
}

function cachedScore(
  cache: Float32Array,
  id: number,
  token: string,
  words: readonly string[],
  compact: string,
  allowTypo: boolean
): number {
  let score = cache[id]!;
  if (score === UNSCORED) {
    score = scoreWordList(token, words, compact, allowTypo);
    cache[id] = score;
  }
  return score;
}

function scoreIndexedCard(
  entry: IndexedCard,
  tokens: readonly ParsedToken[],
  caches: readonly TokenScoreCache[],
  fullNorm: string
): number {
  let total = 0;

  for (let i = 0; i < tokens.length; i += 1) {
    const t = tokens[i]!;
    const cache = caches[i]!;
    let tokenBest = 0;

    if (t.numPart) {
      if (entry.normNum === t.numPart) {
        tokenBest = entry.normTotal === t.totalPart ? 140 : 100;
      } else {
        return 0;
      }
    } else {
      const numCandidate = t.numCandidate;

      if (t.numericLike) {
        if (entry.normNum === numCandidate || entry.rawNumLower === t.norm) {
          tokenBest = Math.max(tokenBest, 112);
        } else if (entry.normNum.startsWith(numCandidate) && numCandidate.length >= 2) {
          tokenBest = Math.max(tokenBest, 74);
        }
      }

      const nameMatch = cachedScore(
        cache.name,
        entry.nameId,
        t.norm,
        entry.nameWords,
        entry.compactName,
        true
      );
      if (nameMatch > 0) {
        tokenBest = Math.max(tokenBest, nameMatch * 120);
      }

      if (t.norm === entry.normSetId || (entry.normPtcgo && t.norm === entry.normPtcgo)) {
        tokenBest = Math.max(tokenBest, 102);
      } else {
        const setMatch = cachedScore(
          cache.set,
          entry.setKeyId,
          t.norm,
          entry.setWords,
          entry.compactSet,
          t.norm.length >= 4
        );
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
        const rarMatch = cachedScore(
          cache.rarity,
          entry.rarityId,
          t.norm,
          entry.rarityWords,
          entry.compactRarity,
          false
        );
        if (rarMatch > 0) {
          tokenBest = Math.max(tokenBest, rarMatch * 74);
        }
      }

      if (entry.artistWords.length > 0 && tokenBest < 68 && t.norm.length >= 3) {
        const artistMatch = cachedScore(
          cache.artist,
          entry.artistId,
          t.norm,
          entry.artistWords,
          entry.compactArtist,
          t.norm.length >= 5
        );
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
  const candidates = queryHits(indexed, query)?.map((hit) => hit.entry) ?? indexed;
  let count = 0;
  for (const entry of candidates) {
    if (matchesFilters(entry.facets, filters)) count += 1;
  }
  return count;
}

interface QueryHit {
  entry: IndexedCard;
  score: number;
}

const lastHits = new WeakMap<readonly IndexedCard[], { query: string; hits: QueryHit[] }>();

/**
 * Every card the query matches with its score, or null for an empty query. The last query is
 * kept, so counting and searching under changing filters never rescores the whole index.
 */
function queryHits(indexed: readonly IndexedCard[], query: string): QueryHit[] | null {
  const key = query.trim().toLowerCase();
  const cached = lastHits.get(indexed);
  if (cached?.query === key) return cached.hits;
  const { fullNorm, tokens } = parseQuery(query);
  if (tokens.length === 0) return null;
  const counts = internCounts.get(indexed);
  if (!counts) throw new Error('Search index was not built with buildIndexedCards');
  const caches = tokens.map(() => tokenScoreCache(counts));
  const hits: QueryHit[] = [];
  for (const entry of indexed) {
    const score = scoreIndexedCard(entry, tokens, caches, fullNorm);
    if (score > 0) hits.push({ entry, score });
  }
  lastHits.set(indexed, { query: key, hits });
  return hits;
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
  const hits = queryHits(indexed, query);
  const filtering = activeFilterCount(filters) > 0;
  if (!hits) {
    if (!filtering) return [];
    return indexed
      .filter((entry) => matchesFilters(entry.facets, filters))
      .sort((a, b) => b.setOrder - a.setOrder)
      .map(toCardSummary);
  }

  const scored: QueryHit[] = [];
  for (const { entry, score } of hits) {
    if (filtering && !matchesFilters(entry.facets, filters)) continue;
    const priceCents = getPriceCents?.(entry.row[0]) ?? null;
    const priceBoost = priceCents && priceCents > 0 ? Math.log10(priceCents / 100 + 1) * 18 : 0;
    scored.push({ entry, score: score + priceBoost });
  }

  scored.sort((a, b) => b.score - a.score);

  return scored.slice(0, limit).map(({ entry }) => toCardSummary(entry));
}

interface CardText {
  normName: string;
  nameWords: string[];
  compactName: string;
  normNum: string;
  rawNumLower: string;
  normRarity: string;
  rarityWords: string[];
}

const cardTextCache = new WeakMap<CardSummary, CardText>();

function cardText(card: CardSummary): CardText {
  let text = cardTextCache.get(card);
  if (!text) {
    const normName = normalizeText(card.name);
    const normRarity = normalizeText(card.rarity ?? '');
    text = {
      normName,
      nameWords: normName ? normName.split(' ') : [],
      compactName: normName.replace(/ /g, ''),
      normNum: stripLeadingZeros(card.number),
      rawNumLower: card.number.toLowerCase(),
      normRarity,
      rarityWords: normRarity ? normRarity.split(' ') : [],
    };
    cardTextCache.set(card, text);
  }
  return text;
}

export function fuzzyFilterCards(cards: readonly CardSummary[], query: string): CardSummary[] {
  const { fullNorm, tokens } = parseQuery(query);
  if (tokens.length === 0) return [...cards];

  const scored: { card: CardSummary; score: number }[] = [];
  for (let i = 0; i < cards.length; i += 1) {
    const card = cards[i]!;
    const { normName, nameWords, compactName, normNum, rawNumLower, normRarity, rarityWords } =
      cardText(card);

    let total = 0;
    let matched = true;

    for (const t of tokens) {
      let best = 0;
      if (t.numPart) {
        if (normNum === t.numPart) best = 120;
      } else {
        if (t.numericLike) {
          const numCand = t.numCandidate;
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
