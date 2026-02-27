import { Elysia, t } from "elysia";
import type { PokemonDataStore } from "../data-store";
import { idParamsSchema, legalitySchema, notFound, paginationSchema } from "./schemas";

const setListQuerySchema = t.Object({
  q: t.Optional(t.String()),
  series: t.Optional(t.String()),
  legality: t.Optional(legalitySchema),
  ...paginationSchema,
});

export const createSetsRoutes = (dataStore: PokemonDataStore) =>
  new Elysia({ prefix: "/sets" })
    .get("/", ({ query }) => dataStore.listSets(query), {
      query: setListQuerySchema,
    })
    .get(
      "/:id",
      ({ params, set }) => {
        const record = dataStore.getSet(params.id);
        return record ? { data: record } : notFound(set, "Set");
      },
      { params: idParamsSchema }
    );
