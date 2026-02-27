import { Elysia, t } from "elysia";
import type { PokemonDataStore } from "../data-store";
import {
  cardFilters,
  idParamsSchema,
  notFound,
  paginationSchema,
  viewSchema,
} from "./schemas";

const cardListQuerySchema = t.Object({ ...cardFilters, ...paginationSchema });

const cardSearchQuerySchema = t.Object({
  ...cardFilters,
  page: t.Optional(t.Numeric({ minimum: 1, default: 1 })),
  pageSize: t.Optional(t.Numeric({ minimum: 1, maximum: 50, default: 20 })),
  limit: t.Optional(t.Numeric({ minimum: 1, maximum: 50 })),
});

const cardDetailQuerySchema = t.Object({ view: t.Optional(viewSchema) });

export const createCardsRoutes = (dataStore: PokemonDataStore) =>
  new Elysia({ prefix: "/cards" })
    .get("/", ({ query }) => dataStore.listCards(query), {
      query: cardListQuerySchema,
    })
    .get("/search", ({ query }) => dataStore.searchCards(query), {
      query: cardSearchQuerySchema,
    })
    .get(
      "/:id",
      ({ params, query, set }) => {
        const view = query.view === "simple" ? "simple" : "detailed";
        const record = dataStore.getCard(params.id, view);
        return record ? { data: record } : notFound(set, "Card");
      },
      {
        params: idParamsSchema,
        query: cardDetailQuerySchema,
      }
    );
