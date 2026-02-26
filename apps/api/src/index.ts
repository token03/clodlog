import type { CardListQuery, DeckListQuery, SetListQuery } from "@clodlog/shared";
import { Elysia } from "elysia";
import { PokemonDataStore } from "./data-store";

interface CardQuery extends CardListQuery {
  set_id?: string;
  view?: "simple" | "detailed";
}

interface CardSearchQuery extends CardQuery {
  limit?: number;
}

interface DeckQuery extends DeckListQuery {
  set_id?: string;
}

const dataStore = await PokemonDataStore.load();

export const app = new Elysia()
  .get("/", () => ({
    ok: true,
    stats: dataStore.stats,
  }))
  .get("/sets", ({ query }) => dataStore.listSets(query as SetListQuery))
  .get("/sets/:id", ({ params, set }) => {
    const record = dataStore.getSet(params.id);
    if (!record) {
      set.status = 404;
      return { message: "Set not found" };
    }
    return { data: record };
  })
  .get("/cards", ({ query }) => dataStore.listCards(query as CardQuery))
  .get("/cards/search", ({ query }) => dataStore.searchCards(query as CardSearchQuery))
  .get("/cards/:id", ({ params, query, set }) => {
    const view = (query as CardQuery).view === "simple" ? "simple" : "detailed";
    const record = dataStore.getCard(params.id, view);
    if (!record) {
      set.status = 404;
      return { message: "Card not found" };
    }
    return { data: record };
  })
  .get("/decks", ({ query }) => dataStore.listDecks(query as DeckQuery))
  .get("/decks/:id", ({ params, set }) => {
    const record = dataStore.getDeck(params.id);
    if (!record) {
      set.status = 404;
      return { message: "Deck not found" };
    }
    return { data: record };
  })
  .listen(3000);

export type App = typeof app;

console.log(`🦊 Elysia is running at ${app.server?.hostname}:${app.server?.port}`);
