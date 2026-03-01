import { Elysia, t } from "elysia"
import type { PokemonDataStore } from "../data-store"

export const createCardsRoutes = (dataStore: PokemonDataStore) => {
  return new Elysia({ prefix: "/cards" })
    .get("/", ({ query }) => {
      return dataStore.listCards(query) 
    }, {
      query: t.Object({
        setId: t.Optional(t.String()),
        supertype: t.Optional(t.String()),
        page: t.Optional(t.Numeric()),
        pageSize: t.Optional(t.Numeric())
      })
    })

    .get("/search", ({ query }) => {
      return dataStore.searchCards(query)
    }, {
      query: t.Object({
        q: t.String(),
        page: t.Optional(t.Numeric()),
        pageSize: t.Optional(t.Numeric())
      })
    })

    .get("/:id", ({ params, set }) => {
      const card = dataStore.getCard(params.id, "detailed")
      if (!card) {
        set.status = 404
        return { message: "Card not found" }
      }
      return { data: card }
    }, {
      params: t.Object({
        id: t.String()
      })
    })
}