import { Elysia, t } from "elysia";
import type { PokemonDataStore } from "../data-store";

export const createDecksRoutes = (dataStore: PokemonDataStore) => {
  return new Elysia({ prefix: "/decks" })
    
    .get("/", ({ query }) => {
      return dataStore.listDecks(query);
    }, {
      query: t.Object({
        q: t.Optional(t.String()),
        setId: t.Optional(t.String()),
        type: t.Optional(t.String()),
      })
    })

    .get("/:id", ({ params, set }) => {
      const record = dataStore.getDeck(params.id);
      
      if (!record) {
        set.status = 404;
        return { message: "Deck not found" };
      }
      
      return { data: record };
    }, {
      params: t.Object({
        id: t.String()
      })
    });
};