import { treaty } from "@elysiajs/eden";
import type { App } from "@clodlog/api"; 

const API_URL = "http://10.0.0.26:3000"; // TODO: ADD .env

export const api = treaty<App>(API_URL);
