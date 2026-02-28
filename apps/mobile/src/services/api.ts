import { treaty } from "@elysiajs/eden";
import type { App } from "@clodlog/api"; 

const API_URL = "localhost:3000";

export const api = treaty<App>(API_URL);
