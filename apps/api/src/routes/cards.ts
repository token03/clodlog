import { Elysia } from "elysia";
import type { PokemonDataStore } from "../data-store";
import {
  cardDetailQuerySchema,
  cardListQuerySchema,
  cardSearchQuerySchema,
  idParamsSchema,
  notFound,
} from "./schemas";

type NotFoundContext = Parameters<typeof notFound>[0];
type CardListQuery = Parameters<PokemonDataStore["listCards"]>[0];
type CardSearchQuery = Parameters<PokemonDataStore["searchCards"]>[0];

export const createCardsRoutes = (dataStore: PokemonDataStore) => {
  const listCards = ({ query }: { query: CardListQuery }) => dataStore.listCards(query);

  const searchCards = ({ query }: { query: CardSearchQuery }) => dataStore.searchCards(query);

  const getCardDetail = ({
    params,
    query,
    set,
  }: {
    params: { id: string };
    query: Pick<CardSearchQuery, "view">;
    set: NotFoundContext;
  }) => {
    const view = query.view === "simple" ? "simple" : "detailed";
    const record = dataStore.getCard(params.id, view);
    return record ? { data: record } : notFound(set, "Card");
  };

  return new Elysia({ prefix: "/cards" })
    .get("/", listCards, { query: cardListQuerySchema })
    .get("/search", searchCards, { query: cardSearchQuerySchema })
    .get("/:id", getCardDetail, {
      params: idParamsSchema,
      query: cardDetailQuerySchema,
    });
};
