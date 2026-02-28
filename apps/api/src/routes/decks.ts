import { Elysia } from "elysia";
import type { PokemonDataStore } from "../data-store";
import { deckListQuerySchema, idParamsSchema, notFound } from "./schemas";

type NotFoundContext = Parameters<typeof notFound>[0];
type DeckListQuery = Parameters<PokemonDataStore["listDecks"]>[0];

export const createDecksRoutes = (dataStore: PokemonDataStore) => {
  const listDecks = ({ query }: { query: DeckListQuery }) => dataStore.listDecks(query);

  const getDeck = ({ params, set }: { params: { id: string }; set: NotFoundContext }) => {
    const record = dataStore.getDeck(params.id);
    return record ? { data: record } : notFound(set, "Deck");
  };

  return new Elysia({ prefix: "/decks" })
    .get("/", listDecks, { query: deckListQuerySchema })
    .get("/:id", getDeck, { params: idParamsSchema });
};
