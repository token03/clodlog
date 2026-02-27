import { readdir } from "node:fs/promises";
import path from "node:path";
import type {
  Card,
  CardSet,
  Deck,
  Legalities,
  ListResponse,
  SetListQuery,
} from "@clodlog/shared";
import MiniSearch from "minisearch";
import type {
  CardQuery,
  CardRecord,
  CardSearchDocument,
  CardSearchQuery,
  CardSummary,
  CardView,
  DeckQuery,
  DeckRecord,
} from "./types";

const JSON_FILE_EXTENSION = /\.json$/i;
const LEGAL_STATUS = "Legal";
const DEFAULT_PAGE = 1;
const DEFAULT_LIST_PAGE_SIZE = 30;
const DEFAULT_SEARCH_PAGE_SIZE = 20;
const MAX_LIST_PAGE_SIZE = 100;
const MAX_SEARCH_PAGE_SIZE = 50;
const MIN_SEARCH_TERM_LENGTH = 2;

const normalize = (value?: string) => (value ?? "").trim().toLowerCase();

const clampPageSize = (value: number | undefined, fallback: number, max: number) =>
  Math.min(value ?? fallback, max);

const resolveSetId = <T extends { setId?: string; set_id?: string }>(query: T) =>
  query.setId ?? query.set_id;

const matchesExact = (value: string | undefined, expected: string) =>
  !expected || (value ?? "").toLowerCase() === expected;

const matchesSome = (values: string[] | undefined, expected: string) =>
  !expected || values?.some((value) => value.toLowerCase() === expected) === true;

const isLegal = (legalities: Legalities, format?: keyof Legalities) =>
  !format || legalities[format] === LEGAL_STATUS;

const matchesSetSearch = (set: CardSet, query: string) =>
  !query ||
  set.name.toLowerCase().includes(query) ||
  set.id.toLowerCase().includes(query) ||
  set.series.toLowerCase().includes(query);

function paginate<T>(items: T[], page: number, pageSize: number): ListResponse<T> {
  const total = items.length;
  const start = (page - 1) * pageSize;

  return {
    data: items.slice(start, start + pageSize),
    page,
    pageSize,
    total,
    hasNextPage: start + pageSize < total,
  };
}

interface CardFilters {
  setId?: string;
  supertype: string;
  subtype: string;
  type: string;
  rarity: string;
  regulationMark: string;
  legality?: keyof Legalities;
}

const getCardFilters = (
  query: Pick<
    CardQuery,
    "setId" | "set_id" | "supertype" | "subtype" | "type" | "rarity" | "regulationMark" | "legality"
  >
): CardFilters => ({
  setId: resolveSetId(query),
  supertype: normalize(query.supertype),
  subtype: normalize(query.subtype),
  type: normalize(query.type),
  rarity: normalize(query.rarity),
  regulationMark: normalize(query.regulationMark),
  legality: query.legality,
});

const matchesCardFilters = (card: CardRecord, filters: CardFilters) => {
  if (filters.setId && card.setId !== filters.setId) {
    return false;
  }

  if (!matchesExact(card.supertype, filters.supertype)) {
    return false;
  }

  if (!matchesSome(card.subtypes, filters.subtype)) {
    return false;
  }

  if (!matchesSome(card.types, filters.type)) {
    return false;
  }

  if (!matchesExact(card.rarity, filters.rarity)) {
    return false;
  }

  if (!matchesExact(card.regulationMark, filters.regulationMark)) {
    return false;
  }

  return isLegal(card.legalities, filters.legality);
};

interface DeckFilters {
  setId?: string;
  type: string;
}

const getDeckFilters = (query: Pick<DeckQuery, "setId" | "set_id" | "type">): DeckFilters => ({
  setId: resolveSetId(query),
  type: normalize(query.type),
});

const matchesDeckFilters = (deck: DeckRecord, filters: DeckFilters) => {
  if (filters.setId && deck.setId !== filters.setId) {
    return false;
  }

  return matchesSome(deck.types, filters.type);
};

export class PokemonDataStore {
  sets: CardSet[] = [];
  cards: CardRecord[] = [];
  decks: DeckRecord[] = [];

  setById = new Map<string, CardSet>();
  cardById = new Map<string, CardRecord>();
  deckById = new Map<string, DeckRecord>();
  cardsBySetId = new Map<string, CardRecord[]>();
  decksBySetId = new Map<string, DeckRecord[]>();
  cardSummaryById = new Map<string, CardSummary>();

  cardSearchIndex = new MiniSearch<CardSearchDocument>({
    fields: ["name", "number", "id", "setId", "setName"],
    storeFields: ["id"],
  });

  static async load(dataRoot = path.resolve(import.meta.dir, "../pokemon-tcg-data")) {
    const store = new PokemonDataStore();
    await store.init(dataRoot);
    return store;
  }

  private async init(dataRoot: string) {
    await this.loadSets(path.join(dataRoot, "sets", "en.json"));

    const cardsPath = path.join(dataRoot, "cards", "en");
    const decksPath = path.join(dataRoot, "decks", "en");

    await Promise.all([this.loadCards(cardsPath), this.loadDecks(decksPath)]);
  }

  private async readJson<T>(filePath: string): Promise<T> {
    return Bun.file(filePath).json() as Promise<T>;
  }

  private async listJsonFiles(directory: string): Promise<string[]> {
    const files = await readdir(directory);
    return files.filter((fileName) => fileName.endsWith(".json"));
  }

  private fileNameToSetId(fileName: string): string {
    return fileName.replace(JSON_FILE_EXTENSION, "");
  }

  private async loadSets(setsPath: string) {
    this.sets = await this.readJson<CardSet[]>(setsPath);

    for (const set of this.sets) {
      this.setById.set(set.id, set);
    }
  }

  private async loadCards(cardsPath: string) {
    const cardFiles = await this.listJsonFiles(cardsPath);
    const documentsByFile = await Promise.all(
      cardFiles.map((fileName) => this.loadCardsFromFile(cardsPath, fileName))
    );

    this.cardSearchIndex.addAll(documentsByFile.flat());
  }

  private async loadCardsFromFile(
    cardsPath: string,
    fileName: string
  ): Promise<CardSearchDocument[]> {
    const setId = this.fileNameToSetId(fileName);
    const cards = await this.readJson<Card[]>(path.join(cardsPath, fileName));

    const setCards: CardRecord[] = [];
    const documents: CardSearchDocument[] = [];

    for (const card of cards) {
      const record = this.createCardRecord(card, setId);

      this.cards.push(record);
      setCards.push(record);
      this.cardById.set(record.id, record);
      this.cardSummaryById.set(record.id, this.toCardSummary(record));
      documents.push(this.toCardSearchDocument(record));
    }

    this.cardsBySetId.set(setId, setCards);

    return documents;
  }

  private createCardRecord(card: Card, setId: string): CardRecord {
    return {
      ...card,
      setId,
      searchName: card.name.toLowerCase(),
    };
  }

  private toCardSummary(card: CardRecord): CardSummary {
    return {
      id: card.id,
      name: card.name,
      number: card.number,
      setId: card.setId,
      supertype: card.supertype,
      subtypes: card.subtypes,
      types: card.types,
      rarity: card.rarity,
      regulationMark: card.regulationMark,
      images: card.images,
    };
  }

  private toCardSearchDocument(card: CardRecord): CardSearchDocument {
    return {
      id: card.id,
      name: card.name,
      number: card.number,
      setId: card.setId,
      setName: this.setById.get(card.setId)?.name ?? "",
    };
  }

  private async loadDecks(decksPath: string) {
    const deckFiles = await this.listJsonFiles(decksPath);

    await Promise.all(deckFiles.map((fileName) => this.loadDecksFromFile(decksPath, fileName)));
  }

  private async loadDecksFromFile(decksPath: string, fileName: string) {
    const setId = this.fileNameToSetId(fileName);
    const decks = await this.readJson<Deck[]>(path.join(decksPath, fileName));

    const setDecks: DeckRecord[] = [];

    for (const deck of decks) {
      const record = this.createDeckRecord(deck, setId);

      this.decks.push(record);
      setDecks.push(record);
      this.deckById.set(record.id, record);
    }

    this.decksBySetId.set(setId, setDecks);
  }

  private createDeckRecord(deck: Deck, setId: string): DeckRecord {
    return {
      ...deck,
      setId,
      searchName: deck.name.toLowerCase(),
    };
  }

  private getCardSummary(card: CardRecord): CardSummary {
    return this.cardSummaryById.get(card.id) ?? this.toCardSummary(card);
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

    const filtered = this.sets.filter((set) => {
      if (!matchesSetSearch(set, q)) {
        return false;
      }

      if (series && set.series.toLowerCase() !== series) {
        return false;
      }

      return isLegal(set.legalities, query.legality);
    });

    return paginate(
      filtered,
      query.page ?? DEFAULT_PAGE,
      clampPageSize(query.pageSize, DEFAULT_LIST_PAGE_SIZE, MAX_LIST_PAGE_SIZE)
    );
  }

  getSet(id: string): CardSet | undefined {
    return this.setById.get(id);
  }

  searchCards(query: CardSearchQuery): ListResponse<CardSummary | CardRecord> {
    const searchTerm = query.q?.trim() ?? "";
    const page = query.page ?? DEFAULT_PAGE;
    const pageSize = clampPageSize(
      query.limit ?? query.pageSize,
      DEFAULT_SEARCH_PAGE_SIZE,
      MAX_SEARCH_PAGE_SIZE
    );

    if (searchTerm.length < MIN_SEARCH_TERM_LENGTH) {
      return paginate([], page, pageSize);
    }

    const filters = getCardFilters(query);

    const results = this.cardSearchIndex.search(searchTerm, {
      prefix: true,
      fuzzy: 0.2,
      combineWith: "AND",
      boost: { name: 4, number: 3, id: 2, setId: 2, setName: 1 },
    });

    const seenCardIds = new Set<string>();
    const rankedCards: CardRecord[] = [];

    for (const result of results) {
      const cardId = String(result.id);

      if (seenCardIds.has(cardId)) {
        continue;
      }

      seenCardIds.add(cardId);

      const card = this.cardById.get(cardId);
      if (!card || !matchesCardFilters(card, filters)) {
        continue;
      }

      rankedCards.push(card);
    }

    if (query.view === "simple") {
      return paginate(
        rankedCards.map((card) => this.getCardSummary(card)),
        page,
        pageSize
      );
    }

    return paginate(rankedCards, page, pageSize);
  }

  listCards(query: CardQuery): ListResponse<CardSummary | CardRecord> {
    const q = normalize(query.q);
    const filters = getCardFilters(query);

    const baseList = filters.setId ? (this.cardsBySetId.get(filters.setId) ?? []) : this.cards;

    const filtered = baseList.filter((card) => {
      if (q && !card.searchName.includes(q)) {
        return false;
      }

      return matchesCardFilters(card, filters);
    });

    const page = query.page ?? DEFAULT_PAGE;
    const pageSize = clampPageSize(query.pageSize, DEFAULT_LIST_PAGE_SIZE, MAX_LIST_PAGE_SIZE);

    if (query.view === "simple") {
      return paginate(
        filtered.map((card) => this.getCardSummary(card)),
        page,
        pageSize
      );
    }

    return paginate(filtered, page, pageSize);
  }

  getCard(id: string, view: CardView = "detailed"): CardSummary | CardRecord | undefined {
    if (view === "simple") {
      const card = this.cardById.get(id);
      return card ? this.getCardSummary(card) : undefined;
    }

    return this.cardById.get(id);
  }

  listDecks(query: DeckQuery): ListResponse<DeckRecord> {
    const q = normalize(query.q);
    const filters = getDeckFilters(query);

    const baseList = filters.setId ? (this.decksBySetId.get(filters.setId) ?? []) : this.decks;

    const filtered = baseList.filter((deck) => {
      if (q && !deck.searchName.includes(q)) {
        return false;
      }

      return matchesDeckFilters(deck, filters);
    });

    return paginate(
      filtered,
      query.page ?? DEFAULT_PAGE,
      clampPageSize(query.pageSize, DEFAULT_LIST_PAGE_SIZE, MAX_LIST_PAGE_SIZE)
    );
  }

  getDeck(id: string): DeckRecord | undefined {
    return this.deckById.get(id);
  }
}
