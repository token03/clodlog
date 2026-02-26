import { readdir } from "node:fs/promises";
import path from "node:path";
import type { CardSet, ListResponse, Card, Deck, SetListQuery } from "@clodlog/shared";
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

const normalize = (value?: string) => (value ?? "").toLowerCase();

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
    const setsPath = path.join(dataRoot, "sets", "en.json");
    this.sets = await Bun.file(setsPath).json();

    for (const set of this.sets) {
      this.setById.set(set.id, set);
    }

    const cardsPath = path.join(dataRoot, "cards", "en");
    const decksPath = path.join(dataRoot, "decks", "en");

    const [cardFiles, deckFiles] = await Promise.all([
      readdir(cardsPath),
      readdir(decksPath),
    ]);

    const cardDocs: CardSearchDocument[] = [];

    await Promise.all(
      cardFiles
        .filter((f) => f.endsWith(".json"))
        .map(async (fileName) => {
          const setId = fileName.replace(/\.json$/i, "");
          const cards: Card[] = await Bun.file(path.join(cardsPath, fileName)).json();
          const setCards: CardRecord[] = [];

          for (const card of cards) {
            const record: CardRecord = {
              ...card,
              setId,
              searchName: card.name.toLowerCase(),
            };

            this.cards.push(record);
            setCards.push(record);
            this.cardById.set(record.id, record);

            this.cardSummaryById.set(record.id, {
              id: record.id,
              name: record.name,
              number: record.number,
              setId: record.setId,
              supertype: record.supertype,
              subtypes: record.subtypes,
              types: record.types,
              rarity: record.rarity,
              regulationMark: record.regulationMark,
              images: record.images,
            });

            cardDocs.push({
              id: record.id,
              name: record.name,
              number: record.number,
              setId: record.setId,
              setName: this.setById.get(record.setId)?.name ?? "",
            });
          }
          this.cardsBySetId.set(setId, setCards);
        })
    );

    this.cardSearchIndex.addAll(cardDocs);

    await Promise.all(
      deckFiles
        .filter((f) => f.endsWith(".json"))
        .map(async (fileName) => {
          const setId = fileName.replace(/\.json$/i, "");
          const decks: Deck[] = await Bun.file(path.join(decksPath, fileName)).json();
          const setDecks: DeckRecord[] = [];

          for (const deck of decks) {
            const record: DeckRecord = {
              ...deck,
              setId,
              searchName: deck.name.toLowerCase(),
            };
            this.decks.push(record);
            setDecks.push(record);
            this.deckById.set(record.id, record);
          }
          this.decksBySetId.set(setId, setDecks);
        })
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

    const filtered = this.sets.filter((set) => {
      if (q && !(set.name.toLowerCase().includes(q) || set.id.toLowerCase().includes(q) || set.series.toLowerCase().includes(q))) return false;
      if (series && set.series.toLowerCase() !== series) return false;
      if (legality && set.legalities[legality] !== "Legal") return false;
      return true;
    });

    return paginate(filtered, query.page ?? 1, Math.min(query.pageSize ?? 30, 100));
  }

  getSet(id: string): CardSet | undefined {
    return this.setById.get(id);
  }

  searchCards(query: CardSearchQuery): ListResponse<CardSummary | CardRecord> {
    const searchTerm = query.q?.trim();
    const page = query.page ?? 1;
    const pageSize = Math.min(query.limit ?? query.pageSize ?? 20, 50);

    if (!searchTerm || searchTerm.length < 2) {
      return paginate([], page, pageSize);
    }

    const setId = query.setId ?? query.set_id;
    const supertype = normalize(query.supertype);
    const subtype = normalize(query.subtype);
    const type = normalize(query.type);
    const rarity = normalize(query.rarity);
    const regulationMark = normalize(query.regulationMark);
    const legality = query.legality;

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
      if (seenCardIds.has(cardId)) continue;
      seenCardIds.add(cardId);

      const card = this.cardById.get(cardId);
      if (!card) continue;
      if (setId && card.setId !== setId) continue;
      if (supertype && card.supertype.toLowerCase() !== supertype) continue;
      if (subtype && !card.subtypes?.some((s) => s.toLowerCase() === subtype)) continue;
      if (type && !card.types?.some((t) => t.toLowerCase() === type)) continue;
      if (rarity && (card.rarity ?? "").toLowerCase() !== rarity) continue;
      if (regulationMark && (card.regulationMark ?? "").toLowerCase() !== regulationMark) continue;
      if (legality && card.legalities[legality] !== "Legal") continue;

      rankedCards.push(card);
    }

    if (query.view === "simple") {
      return paginate(
        rankedCards.map((c) => this.cardSummaryById.get(c.id)!),
        page,
        pageSize
      );
    }

    return paginate(rankedCards, page, pageSize);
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

    const baseList = setId ? (this.cardsBySetId.get(setId) ?? []) : this.cards;

    const filtered = baseList.filter((card) => {
      if (q && !card.searchName.includes(q)) return false;
      if (supertype && card.supertype.toLowerCase() !== supertype) return false;
      if (subtype && !card.subtypes?.some((s) => s.toLowerCase() === subtype)) return false;
      if (type && !card.types?.some((t) => t.toLowerCase() === type)) return false;
      if (rarity && (card.rarity ?? "").toLowerCase() !== rarity) return false;
      if (regulationMark && (card.regulationMark ?? "").toLowerCase() !== regulationMark) return false;
      if (legality && card.legalities[legality] !== "Legal") return false;
      return true;
    });

    const page = query.page ?? 1;
    const pageSize = Math.min(query.pageSize ?? 30, 100);

    if (query.view === "simple") {
      return paginate(
        filtered.map((c) => this.cardSummaryById.get(c.id)!),
        page,
        pageSize
      );
    }

    return paginate(filtered, page, pageSize);
  }

  getCard(id: string, view: CardView = "detailed"): CardSummary | CardRecord | undefined {
    return view === "simple" ? this.cardSummaryById.get(id) : this.cardById.get(id);
  }

  listDecks(query: DeckQuery): ListResponse<DeckRecord> {
    const q = normalize(query.q);
    const setId = query.setId ?? query.set_id;
    const type = normalize(query.type);

    const baseList = setId ? (this.decksBySetId.get(setId) ?? []) : this.decks;

    const filtered = baseList.filter((deck) => {
      if (q && !deck.searchName.includes(q)) return false;
      if (type && !deck.types.some((t) => t.toLowerCase() === type)) return false;
      return true;
    });

    return paginate(filtered, query.page ?? 1, Math.min(query.pageSize ?? 30, 100));
  }

  getDeck(id: string): DeckRecord | undefined {
    return this.deckById.get(id);
  }
}