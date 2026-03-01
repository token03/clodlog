import { Elysia, t } from "elysia";
import type { PokemonDataStore } from "../data-store";

export const createSetsRoutes = (dataStore: PokemonDataStore) => {
  return new Elysia({ prefix: "/sets" })
    
    .get("/", () => {
      return dataStore.listSets();
    })
    
    .get("/series", () => {
      return Object.fromEntries(dataStore.setsBySeries.entries());
    })
    
    .get("/:id", ({ params, set }) => {
      const record = dataStore.getSet(params.id);
      
      if (!record) {
        set.status = 404;
        return { message: "Set not found" };
      }
      
      return { data: record };
    }, {
      params: t.Object({
        id: t.String()
      })
    });
};