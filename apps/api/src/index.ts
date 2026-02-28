import { Elysia } from "elysia";
import { PokemonDataStore } from "./data-store";
import { createCardsRoutes } from "./routes/cards";
import { createDecksRoutes } from "./routes/decks";
import { createSetsRoutes } from "./routes/sets";

const dataStore = await PokemonDataStore.load();

const getApiStatus = () => ({
  ok: true,
  stats: dataStore.stats,
});

export const app = new Elysia()
  .get("/", getApiStatus)
  .use(createSetsRoutes(dataStore))
  .use(createCardsRoutes(dataStore))
  .use(createDecksRoutes(dataStore))
  .listen(3000);

export type App = typeof app;

console.log(`clodlog/api is running at ${app.server?.hostname}:${app.server?.port}`);
