import { Elysia, t } from "elysia";
import { PokemonDataStore } from "./data-store";

const legalitySchema = t.Union([
  t.Literal("unlimited"),
  t.Literal("expanded"),
  t.Literal("standard"),
]);

const viewSchema = t.Union([t.Literal("simple"), t.Literal("detailed")]);

const paginationSchema = {
  page: t.Optional(t.Numeric({ minimum: 1, default: 1 })),
  pageSize: t.Optional(t.Numeric({ minimum: 1, maximum: 100, default: 30 })),
};

const cardFilters = {
  q: t.Optional(t.String()),
  setId: t.Optional(t.String()),
  set_id: t.Optional(t.String()),
  supertype: t.Optional(t.String()),
  subtype: t.Optional(t.String()),
  type: t.Optional(t.String()),
  rarity: t.Optional(t.String()),
  regulationMark: t.Optional(t.String()),
  legality: t.Optional(legalitySchema),
  view: t.Optional(viewSchema),
};

const idParamsSchema = t.Object({ id: t.String() });

const dataStore = await PokemonDataStore.load();

export const app = new Elysia()
  .get("/", () => ({
    ok: true,
    stats: dataStore.stats,
  }))
  .get("/sets", ({ query }) => dataStore.listSets(query), {
    query: t.Object({
      q: t.Optional(t.String()),
      series: t.Optional(t.String()),
      legality: t.Optional(legalitySchema),
      ...paginationSchema,
    }),
  })
  .get(
    "/sets/:id",
    ({ params, set }) => {
      const record = dataStore.getSet(params.id);
      if (!record) {
        set.status = 404;
        return { message: "Set not found" };
      }
      return { data: record };
    },
    { params: idParamsSchema }
  )
  .get("/cards", ({ query }) => dataStore.listCards(query), {
    query: t.Object({ ...cardFilters, ...paginationSchema }),
  })
  .get("/cards/search", ({ query }) => dataStore.searchCards(query), {
    query: t.Object({
      ...cardFilters,
      page: t.Optional(t.Numeric({ minimum: 1, default: 1 })),
      pageSize: t.Optional(t.Numeric({ minimum: 1, maximum: 50, default: 20 })),
      limit: t.Optional(t.Numeric({ minimum: 1, maximum: 50 })),
    }),
  })
  .get(
    "/cards/:id",
    ({ params, query, set }) => {
      const record = dataStore.getCard(params.id, query.view === "simple" ? "simple" : "detailed");
      if (!record) {
        set.status = 404;
        return { message: "Card not found" };
      }
      return { data: record };
    },
    {
      params: idParamsSchema,
      query: t.Object({ view: t.Optional(viewSchema) }),
    }
  )
  .get("/decks", ({ query }) => dataStore.listDecks(query), {
    query: t.Object({
      q: t.Optional(t.String()),
      setId: t.Optional(t.String()),
      set_id: t.Optional(t.String()),
      type: t.Optional(t.String()),
      ...paginationSchema,
    }),
  })
  .get(
    "/decks/:id",
    ({ params, set }) => {
      const record = dataStore.getDeck(params.id);
      if (!record) {
        set.status = 404;
        return { message: "Deck not found" };
      }
      return { data: record };
    },
    { params: idParamsSchema }
  )
  .listen(3000);

export type App = typeof app;

console.log(`Elysia is running at ${app.server?.hostname}:${app.server?.port}`);