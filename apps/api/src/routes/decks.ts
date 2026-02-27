import { Elysia, t } from "elysia";
import type { PokemonDataStore } from "../data-store";
import { idParamsSchema, notFound, paginationSchema } from "./schemas";

const deckListQuerySchema = t.Object({
  q: t.Optional(t.String()),
  setId: t.Optional(t.String()),
  set_id: t.Optional(t.String()),
  type: t.Optional(t.String()),
  ...paginationSchema,
});

export const createDecksRoutes = (dataStore: PokemonDataStore) =>
  new Elysia({ prefix: "/decks" })
    .get("/", ({ query }) => dataStore.listDecks(query), {
      query: deckListQuerySchema,
    })
    .get(
      "/:id",
      ({ params, set }) => {
        const record = dataStore.getDeck(params.id);
        return record ? { data: record } : notFound(set, "Deck");
      },
      { params: idParamsSchema }
    );
