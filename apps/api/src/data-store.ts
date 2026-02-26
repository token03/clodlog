import { readdir } from "node:fs/promises";
import path from "node:path";
import type {
  CardListQuery,
  Card,
  CardSet,
  Deck,
  DeckListQuery,
  ListResponse,
  SetListQuery,
} from "@clodlog/shared";

type CardView = "simple" | "detailed";

interface CardQuery extends CardListQuery {
  set_id?: string;
  view?: CardView;
}

interface CardSearchQuery extends CardQuery {
  limit?: number;
}

interface DeckQuery extends DeckListQuery {
  set_id?: string;
}

interface CardRecord extends Card {
  setId: string;
  searchName: string;
}

interface DeckRecord extends Deck {
  setId: string;
  searchName: string;
}

type CardSummary = Pick<
  Card,
  | "id"
  | "name"
  | "number"
  | "supertype"
  | "subtypes"
  | "types"
  | "rarity"
  | "regulationMark"
  | "images"
> & {
  setId: string;
};

interface ParsedCardSearchQuery {
  normalizedQuery: string;
  setIds: string[];
  collectorTokens: string[];
  variantTokens: string[];
  nameTokens: string[];
}

interface CardSearchMeta {
  normalizedName: string;
  normalizedNumber: string;
  nameTokens: string[];
  collectorAliases: string[];
}

const CARD_VARIANT_TOKENS = new Set([
  "v",
  "vstar",
  "vmax",
  "ex",
  "gx",
  "radiant",
]);

const CARD_SEARCH_STOP_WORDS = new Set(["pokemon", "card", "set", "tcg"]);

const COLLECTOR_TOKEN_REGEX =
  /^(?:[a-z]{1,4}\d{1,4}[a-z]*|\d{1,4}[a-z]*|\d{1,4}\/\d{1,4}|[a-z]|one|two|three|four)$/;

const MIN_CARD_SEARCH_SCORE = 20;

function parsePositiveInt(value: unknown, fallback: number): number {
  const parsed =
    typeof value === "number"
      ? value
      : typeof value === "string"
        ? Number.parseInt(value, 10)
        : Number.NaN;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function normalize(value: string | undefined): string {
  return (value ?? "").toLowerCase();
}

function normalizeSearchText(value: string | undefined): string {
  return (value ?? "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\bv[\s-]?star\b/g, "vstar")
    .replace(/\bv[\s-]?max\b/g, "vmax")
    .replace(/[^a-z0-9/\s]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokenizeSearchText(value: string): string[] {
  if (!value) {
    return [];
  }
  return value.split(" ").filter((token) => token.length > 0);
}

function withPagination<T>(
  items: T[],
  page: number,
  pageSize: number,
): ListResponse<T> {
  const total = items.length;
  const start = (page - 1) * pageSize;
  const data = items.slice(start, start + pageSize);

  return {
    data,
    page,
    pageSize,
    total,
    hasNextPage: start + pageSize < total,
  };
}

function setIdFromFile(fileName: string): string {
  return fileName.replace(/\.json$/i, "");
}

async function readJson<T>(filePath: string): Promise<T> {
  return (await Bun.file(filePath).json()) as T;
}

function pushMapValue<T>(map: Map<string, T[]>, key: string, value: T): void {
  const current = map.get(key);
  if (current) {
    current.push(value);
    return;
  }
  map.set(key, [value]);
}

function pushUniqueMapValue<T>(map: Map<string, T[]>, key: string, value: T): void {
  const current = map.get(key);
  if (current) {
    if (!current.includes(value)) {
      current.push(value);
    }
    return;
  }
  map.set(key, [value]);
}

function buildCollectorAliases(
  normalizedNumber: string,
  normalizedId: string,
  set: CardSet | undefined,
): string[] {
  const aliases = new Set<string>();

  if (normalizedNumber) {
    aliases.add(normalizedNumber);
  }

  const idTokens = tokenizeSearchText(normalizedId);
  const idSuffix = idTokens[idTokens.length - 1];
  if (idSuffix) {
    aliases.add(idSuffix);
  }

  if (/^\d+[a-z]*$/.test(normalizedNumber) && set) {
    aliases.add(`${normalizedNumber}/${set.printedTotal}`);
    aliases.add(`${normalizedNumber}/${set.total}`);
  }

  return [...aliases];
}

function isSingleEditAway(left: string, right: string): boolean {
  if (left === right) {
    return true;
  }

  const lengthDifference = Math.abs(left.length - right.length);
  if (lengthDifference > 1) {
    return false;
  }

  if (left.length === right.length) {
    let mismatchCount = 0;
    for (let index = 0; index < left.length; index += 1) {
      if (left[index] !== right[index]) {
        mismatchCount += 1;
        if (mismatchCount > 1) {
          return false;
        }
      }
    }
    return true;
  }

  const shorter = left.length < right.length ? left : right;
  const longer = left.length < right.length ? right : left;
  let shorterIndex = 0;
  let longerIndex = 0;
  let skipped = false;

  while (shorterIndex < shorter.length && longerIndex < longer.length) {
    if (shorter[shorterIndex] === longer[longerIndex]) {
      shorterIndex += 1;
      longerIndex += 1;
      continue;
    }

    if (skipped) {
      return false;
    }

    skipped = true;
    longerIndex += 1;
  }

  return true;
}

function commonPrefixLength(left: string, right: string): number {
  const limit = Math.min(left.length, right.length);
  let length = 0;
  while (length < limit && left[length] === right[length]) {
    length += 1;
  }
  return length;
}

export class PokemonDataStore {
  private constructor(
    private readonly sets: CardSet[],
    private readonly cards: CardRecord[],
    private readonly cardSearchMeta: CardSearchMeta[],
    private readonly decks: DeckRecord[],
    private readonly setById: Map<string, CardSet>,
    private readonly setAliasToSetIds: Map<string, string[]>,
    private readonly maxSetAliasTokenLength: number,
    private readonly cardById: Map<string, CardRecord>,
    private readonly deckById: Map<string, DeckRecord>,
    private readonly cardsBySetId: Map<string, CardRecord[]>,
    private readonly cardIndexesBySetId: Map<string, number[]>,
    private readonly cardIndexesByCollector: Map<string, number[]>,
    private readonly decksBySetId: Map<string, DeckRecord[]>,
    private readonly cardSummaryById: Map<string, CardSummary>,
  ) {}

  static async load(
    dataRoot = path.resolve(import.meta.dir, "../pokemon-tcg-data"),
  ): Promise<PokemonDataStore> {
    const setsPath = path.join(dataRoot, "sets", "en.json");
    const cardsPath = path.join(dataRoot, "cards", "en");
    const decksPath = path.join(dataRoot, "decks", "en");

    const [sets, cardFiles, deckFiles] = await Promise.all([
      readJson<CardSet[]>(setsPath),
      readdir(cardsPath),
      readdir(decksPath),
    ]);

    const cardJsonFiles = cardFiles.filter((file) => file.endsWith(".json"));
    const deckJsonFiles = deckFiles.filter((file) => file.endsWith(".json"));

    const [cardChunks, deckChunks] = await Promise.all([
      Promise.all(
        cardJsonFiles.map(async (fileName) => {
          const setId = setIdFromFile(fileName);
          const cards = await readJson<Card[]>(path.join(cardsPath, fileName));
          return cards.map((card) => ({
            ...card,
            setId,
            searchName: card.name.toLowerCase(),
          }));
        }),
      ),
      Promise.all(
        deckJsonFiles.map(async (fileName) => {
          const setId = setIdFromFile(fileName);
          const decks = await readJson<Deck[]>(path.join(decksPath, fileName));
          return decks.map((deck) => ({
            ...deck,
            setId,
            searchName: deck.name.toLowerCase(),
          }));
        }),
      ),
    ]);

    const cards = cardChunks.flat();
    const decks = deckChunks.flat();

    const setById = new Map<string, CardSet>();
    const setAliasToSetIds = new Map<string, string[]>();
    let maxSetAliasTokenLength = 1;
    for (const set of sets) {
      setById.set(set.id, set);

      const normalizedSetId = normalizeSearchText(set.id);
      if (normalizedSetId) {
        pushUniqueMapValue(setAliasToSetIds, normalizedSetId, set.id);
      }

      const normalizedSetName = normalizeSearchText(set.name);
      const setNameTokens = tokenizeSearchText(normalizedSetName);
      if (setNameTokens.length >= 2) {
        const fullAlias = setNameTokens.join(" ");
        pushUniqueMapValue(setAliasToSetIds, fullAlias, set.id);
        pushUniqueMapValue(setAliasToSetIds, setNameTokens.join(""), set.id);
        maxSetAliasTokenLength = Math.max(maxSetAliasTokenLength, setNameTokens.length);

        if (setNameTokens.length > 2) {
          const leadingPair = setNameTokens.slice(0, 2);
          const trailingPair = setNameTokens.slice(-2);
          pushUniqueMapValue(setAliasToSetIds, leadingPair.join(" "), set.id);
          pushUniqueMapValue(setAliasToSetIds, leadingPair.join(""), set.id);
          pushUniqueMapValue(setAliasToSetIds, trailingPair.join(" "), set.id);
          pushUniqueMapValue(setAliasToSetIds, trailingPair.join(""), set.id);
        }
      }
    }

    const cardById = new Map<string, CardRecord>();
    const cardsBySetId = new Map<string, CardRecord[]>();
    const cardIndexesBySetId = new Map<string, number[]>();
    const cardIndexesByCollector = new Map<string, number[]>();
    const cardSearchMeta: CardSearchMeta[] = [];
    const cardSummaryById = new Map<string, CardSummary>();
    for (const [index, card] of cards.entries()) {
      cardById.set(card.id, card);
      pushMapValue(cardsBySetId, card.setId, card);
      pushMapValue(cardIndexesBySetId, card.setId, index);

      const normalizedName = normalizeSearchText(card.name);
      const normalizedNumber = normalizeSearchText(card.number);
      const normalizedId = normalizeSearchText(card.id);
      const collectorAliases = buildCollectorAliases(
        normalizedNumber,
        normalizedId,
        setById.get(card.setId),
      );
      for (const alias of collectorAliases) {
        pushMapValue(cardIndexesByCollector, alias, index);
      }

      cardSearchMeta[index] = {
        normalizedName,
        normalizedNumber,
        nameTokens: tokenizeSearchText(normalizedName),
        collectorAliases,
      };

      cardSummaryById.set(card.id, {
        id: card.id,
        name: card.name,
        setId: card.setId,
        number: card.number,
        supertype: card.supertype,
        subtypes: card.subtypes,
        types: card.types,
        rarity: card.rarity,
        regulationMark: card.regulationMark,
        images: card.images,
      });
    }

    const deckById = new Map<string, DeckRecord>();
    const decksBySetId = new Map<string, DeckRecord[]>();
    for (const deck of decks) {
      deckById.set(deck.id, deck);
      pushMapValue(decksBySetId, deck.setId, deck);
    }

    return new PokemonDataStore(
      sets,
      cards,
      cardSearchMeta,
      decks,
      setById,
      setAliasToSetIds,
      maxSetAliasTokenLength,
      cardById,
      deckById,
      cardsBySetId,
      cardIndexesBySetId,
      cardIndexesByCollector,
      decksBySetId,
      cardSummaryById,
    );
  }

  get stats() {
    return {
      sets: this.sets.length,
      cards: this.cards.length,
      decks: this.decks.length,
    };
  }

  listSets(query: SetListQuery): ListResponse<CardSet> {
    const q = normalize(query.q);
    const series = normalize(query.series);
    const legality = query.legality;

    let filtered = this.sets;

    if (q) {
      filtered = filtered.filter(
        (set) =>
          set.name.toLowerCase().includes(q) ||
          set.id.toLowerCase().includes(q) ||
          set.series.toLowerCase().includes(q),
      );
    }

    if (series) {
      filtered = filtered.filter((set) => set.series.toLowerCase() === series);
    }

    if (legality) {
      filtered = filtered.filter((set) => set.legalities[legality] === "Legal");
    }

    const page = parsePositiveInt(query.page as unknown, 1);
    const pageSize = Math.min(parsePositiveInt(query.pageSize as unknown, 30), 100);
    return withPagination(filtered, page, pageSize);
  }

  getSet(id: string): CardSet | undefined {
    return this.setById.get(id);
  }

  private parseCardSearchQuery(query: string | undefined): ParsedCardSearchQuery {
    const normalizedQuery = normalizeSearchText(query);
    if (!normalizedQuery) {
      return {
        normalizedQuery,
        setIds: [],
        collectorTokens: [],
        variantTokens: [],
        nameTokens: [],
      };
    }

    const tokens = tokenizeSearchText(normalizedQuery);
    const usedTokenIndexes = new Set<number>();
    const setIds = new Set<string>();

    const maxAliasLength = Math.min(this.maxSetAliasTokenLength, tokens.length);
    for (let aliasLength = maxAliasLength; aliasLength >= 2; aliasLength -= 1) {
      for (let start = 0; start <= tokens.length - aliasLength; start += 1) {
        let hasOverlap = false;
        for (let index = start; index < start + aliasLength; index += 1) {
          if (usedTokenIndexes.has(index)) {
            hasOverlap = true;
            break;
          }
        }
        if (hasOverlap) {
          continue;
        }

        const phrase = tokens.slice(start, start + aliasLength).join(" ");
        const matchedSetIds = this.setAliasToSetIds.get(phrase);
        if (!matchedSetIds) {
          continue;
        }

        for (const setId of matchedSetIds) {
          setIds.add(setId);
        }
        for (let index = start; index < start + aliasLength; index += 1) {
          usedTokenIndexes.add(index);
        }
      }
    }

    const collectorTokens = new Set<string>();
    const variantTokens = new Set<string>();
    const nameTokens = new Set<string>();

    for (const [index, token] of tokens.entries()) {
      if (usedTokenIndexes.has(index)) {
        continue;
      }

      const directSetIds = this.setAliasToSetIds.get(token);
      if (directSetIds) {
        for (const setId of directSetIds) {
          setIds.add(setId);
        }
        continue;
      }

      if (CARD_VARIANT_TOKENS.has(token)) {
        variantTokens.add(token);
        continue;
      }

      if (this.cardIndexesByCollector.has(token) || COLLECTOR_TOKEN_REGEX.test(token)) {
        collectorTokens.add(token);
        continue;
      }

      if (!CARD_SEARCH_STOP_WORDS.has(token) && token.length >= 2) {
        nameTokens.add(token);
      }
    }

    return {
      normalizedQuery,
      setIds: [...setIds],
      collectorTokens: [...collectorTokens],
      variantTokens: [...variantTokens],
      nameTokens: [...nameTokens],
    };
  }

  searchCards(query: CardSearchQuery): ListResponse<CardSummary | CardRecord> {
    const page = parsePositiveInt(query.page as unknown, 1);
    const pageSize = Math.min(
      parsePositiveInt(
        query.limit as unknown,
        parsePositiveInt(query.pageSize as unknown, 20),
      ),
      50,
    );

    const view: CardView = query.view === "simple" ? "simple" : "detailed";
    const setId = query.setId ?? query.set_id;
    const supertype = normalize(query.supertype);
    const subtype = normalize(query.subtype);
    const type = normalize(query.type);
    const rarity = normalize(query.rarity);
    const regulationMark = normalize(query.regulationMark);
    const legality = query.legality;

    const parsed = this.parseCardSearchQuery(query.q);
    if (parsed.normalizedQuery.length < 2) {
      return withPagination([], page, pageSize);
    }

    const candidateIndexes = new Set<number>();
    const addCandidates = (indexes: number[] | undefined): void => {
      if (!indexes) {
        return;
      }
      for (const index of indexes) {
        candidateIndexes.add(index);
      }
    };

    for (const parsedSetId of parsed.setIds) {
      addCandidates(this.cardIndexesBySetId.get(parsedSetId));
    }

    for (const collectorToken of parsed.collectorTokens) {
      addCandidates(this.cardIndexesByCollector.get(collectorToken));
    }

    if (parsed.nameTokens.length > 0 || parsed.variantTokens.length > 0) {
      const nameSignals = [...parsed.nameTokens, ...parsed.variantTokens];
      for (const [index, meta] of this.cardSearchMeta.entries()) {
        if (nameSignals.some((token) => meta.normalizedName.includes(token))) {
          candidateIndexes.add(index);
        }
      }
    }

    if (candidateIndexes.size === 0 && parsed.nameTokens.length > 0) {
      for (const [index, meta] of this.cardSearchMeta.entries()) {
        const hasFuzzyNameMatch = parsed.nameTokens.some(
          (token) =>
            token.length >= 4 &&
            meta.nameTokens.some(
              (nameToken) =>
                isSingleEditAway(token, nameToken) &&
                commonPrefixLength(token, nameToken) >= 2,
            ),
        );
        if (hasFuzzyNameMatch) {
          candidateIndexes.add(index);
        }
      }
    }

    if (candidateIndexes.size === 0) {
      return withPagination([], page, pageSize);
    }

    const parsedSetIds = new Set(parsed.setIds);
    const minScore =
      parsed.collectorTokens.length === 0 &&
      parsed.nameTokens.length === 0 &&
      parsed.setIds.length === 0 &&
      parsed.variantTokens.length > 0
        ? 12
        : MIN_CARD_SEARCH_SCORE;
    const scoredCards: Array<{ card: CardRecord; score: number }> = [];

    for (const index of candidateIndexes) {
      const card = this.cards[index];
      const meta = this.cardSearchMeta[index];
      if (!card || !meta) {
        continue;
      }

      if (setId && card.setId !== setId) {
        continue;
      }

      if (supertype && card.supertype.toLowerCase() !== supertype) {
        continue;
      }

      if (
        subtype &&
        !(card.subtypes ?? []).some((item) => item.toLowerCase() === subtype)
      ) {
        continue;
      }

      if (type && !(card.types ?? []).some((item) => item.toLowerCase() === type)) {
        continue;
      }

      if (rarity && (card.rarity ?? "").toLowerCase() !== rarity) {
        continue;
      }

      if (regulationMark && (card.regulationMark ?? "").toLowerCase() !== regulationMark) {
        continue;
      }

      if (legality && card.legalities[legality] !== "Legal") {
        continue;
      }

      let score = 0;

      if (setId && card.setId === setId) {
        score += 30;
      }

      if (parsedSetIds.has(card.setId)) {
        score += 20;
      }

      let collectorMatches = 0;
      for (const collectorToken of parsed.collectorTokens) {
        if (meta.normalizedNumber === collectorToken) {
          score += 140;
          collectorMatches += 1;
          continue;
        }

        if (meta.collectorAliases.includes(collectorToken)) {
          score += 110;
          collectorMatches += 1;
        }
      }
      if (parsed.collectorTokens.length > 0 && collectorMatches === 0) {
        score -= 18;
      }

      let nameMatches = 0;
      for (const nameToken of parsed.nameTokens) {
        if (meta.nameTokens.includes(nameToken)) {
          score += 26;
          nameMatches += 1;
          continue;
        }

        if (meta.normalizedName.includes(nameToken)) {
          score += 16;
          nameMatches += 1;
          continue;
        }

        const fuzzyToken =
          nameToken.length >= 4
            ? meta.nameTokens.find((token) => isSingleEditAway(nameToken, token))
            : undefined;
        if (fuzzyToken) {
          const prefixLength = commonPrefixLength(nameToken, fuzzyToken);
          if (prefixLength >= 3) {
            score += 24;
          } else if (prefixLength === 2) {
            score += 18;
          } else {
            score += 12;
          }
          nameMatches += 1;
        }
      }
      if (parsed.nameTokens.length > 0) {
        score -= (parsed.nameTokens.length - nameMatches) * 6;

        const firstNameToken = meta.nameTokens[0];
        if (
          firstNameToken &&
          parsed.nameTokens.some(
            (token) =>
              firstNameToken.startsWith(token) ||
              (token.length >= 4 &&
                isSingleEditAway(token, firstNameToken) &&
                commonPrefixLength(token, firstNameToken) >= 3),
          )
        ) {
          score += 4;
        }
      }

      let variantMatches = 0;
      for (const variantToken of parsed.variantTokens) {
        if (meta.nameTokens.includes(variantToken) || meta.normalizedName.includes(variantToken)) {
          score += 12;
          variantMatches += 1;
        }
      }
      if (parsed.variantTokens.length > 0 && variantMatches === 0) {
        score -= 4;
      }

      if (
        parsed.normalizedQuery.length >= 4 &&
        meta.normalizedName.includes(parsed.normalizedQuery)
      ) {
        score += 35;
      }

      if (score >= minScore) {
        scoredCards.push({ card, score });
      }
    }

    scoredCards.sort((left, right) => {
      if (right.score !== left.score) {
        return right.score - left.score;
      }
      return left.card.name.localeCompare(right.card.name);
    });

    const rankedCards = scoredCards.map((item) => item.card);

    if (view === "simple") {
      return withPagination(
        rankedCards.map((card) => this.cardSummaryById.get(card.id) as CardSummary),
        page,
        pageSize,
      );
    }

    return withPagination(rankedCards, page, pageSize);
  }

  listCards(query: CardQuery): ListResponse<CardSummary | CardRecord> {
    const q = normalize(query.q);
    const setId = query.setId ?? query.set_id;
    const supertype = normalize(query.supertype);
    const subtype = normalize(query.subtype);
    const type = normalize(query.type);
    const rarity = normalize(query.rarity);
    const regulationMark = normalize(query.regulationMark);
    const legality = query.legality;
    const view: CardView = query.view === "simple" ? "simple" : "detailed";

    let filtered = setId ? (this.cardsBySetId.get(setId) ?? []) : this.cards;

    if (q) {
      filtered = filtered.filter((card) => card.searchName.includes(q));
    }

    if (supertype) {
      filtered = filtered.filter(
        (card) => card.supertype.toLowerCase() === supertype,
      );
    }

    if (subtype) {
      filtered = filtered.filter((card) =>
        (card.subtypes ?? []).some((item) => item.toLowerCase() === subtype),
      );
    }

    if (type) {
      filtered = filtered.filter((card) =>
        (card.types ?? []).some((item) => item.toLowerCase() === type),
      );
    }

    if (rarity) {
      filtered = filtered.filter(
        (card) => (card.rarity ?? "").toLowerCase() === rarity,
      );
    }

    if (regulationMark) {
      filtered = filtered.filter(
        (card) => (card.regulationMark ?? "").toLowerCase() === regulationMark,
      );
    }

    if (legality) {
      filtered = filtered.filter((card) => card.legalities[legality] === "Legal");
    }

    const page = parsePositiveInt(query.page as unknown, 1);
    const pageSize = Math.min(parsePositiveInt(query.pageSize as unknown, 30), 100);

    if (view === "simple") {
      return withPagination(
        filtered.map((card) => this.cardSummaryById.get(card.id) as CardSummary),
        page,
        pageSize,
      );
    }

    return withPagination(filtered, page, pageSize);
  }

  getCard(id: string, view: CardView = "detailed"): CardSummary | CardRecord | undefined {
    if (view === "simple") {
      return this.cardSummaryById.get(id);
    }
    return this.cardById.get(id);
  }

  listDecks(query: DeckQuery): ListResponse<DeckRecord> {
    const q = normalize(query.q);
    const setId = query.setId ?? query.set_id;
    const type = normalize(query.type);

    let filtered = setId ? (this.decksBySetId.get(setId) ?? []) : this.decks;

    if (q) {
      filtered = filtered.filter((deck) => deck.searchName.includes(q));
    }

    if (type) {
      filtered = filtered.filter((deck) =>
        deck.types.some((item) => item.toLowerCase() === type),
      );
    }

    const page = parsePositiveInt(query.page as unknown, 1);
    const pageSize = Math.min(parsePositiveInt(query.pageSize as unknown, 30), 100);
    return withPagination(filtered, page, pageSize);
  }

  getDeck(id: string): DeckRecord | undefined {
    return this.deckById.get(id);
  }
}
