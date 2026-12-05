#!/usr/bin/env bun
/**
 * Zero-logic local static file server mirroring a Cloudflare R2 / CDN bucket.
 * Serves:
 *   /data/prices/*          -> data/prices/*
 *   /data/scanner/*         -> data/scanner/*
 *   /data/search-index.json -> data/search-index.json
 *   /data/*                 -> pokemon-tcg-data/*
 *   /assets/*               -> data/assets/*
 */
import { resolve } from "node:path";

const REPO_ROOT = resolve(import.meta.dir, "../..");
const CATALOG_ROOT = resolve(REPO_ROOT, "pokemon-tcg-data");
const GENERATED_ROOT = resolve(REPO_ROOT, "data");
const ASSETS_ROOT = resolve(REPO_ROOT, "data/assets");
const DEV_APK_PATH = resolve(
  REPO_ROOT,
  "apps/mobile/android/app/build/outputs/apk/debug/app-debug.apk"
);
const PORT = Number(process.env.PORT ?? 3000);

function safeResolve(root: string, rel: string): string | null {
  if (!rel || rel.includes("..") || rel.includes("\\")) return null;
  const abs = resolve(root, rel);
  return abs.startsWith(root) ? abs : null;
}

const server = Bun.serve({
  port: PORT,
  hostname: "0.0.0.0",
  async fetch(req) {
    const url = new URL(req.url);
    const { pathname } = url;

    if (pathname === "/") {
      return Response.json({ ok: true, mode: "static-cdn" });
    }

    if (pathname === "/clodlog-dev.apk") {
      const apk = Bun.file(DEV_APK_PATH);
      if (!(await apk.exists())) return new Response("APK not built", { status: 404 });
      return new Response(apk, {
        headers: {
          "content-type": "application/vnd.android.package-archive",
          "content-disposition": 'attachment; filename="clodlog-dev.apk"',
          "cache-control": "no-store",
        },
      });
    }

    let filePath: string | null = null;
    let cacheControl = "public, max-age=3600";

    if (
      pathname.startsWith("/data/prices/") ||
      pathname.startsWith("/data/scanner/") ||
      pathname === "/data/search-index.json"
    ) {
      filePath = safeResolve(GENERATED_ROOT, pathname.slice("/data/".length));
      cacheControl = pathname.startsWith("/data/prices/")
        ? "public, max-age=300"
        : "public, max-age=86400";
    } else if (pathname.startsWith("/data/")) {
      filePath = safeResolve(CATALOG_ROOT, pathname.slice("/data/".length));
      cacheControl = "public, max-age=86400";
    } else if (pathname.startsWith("/assets/")) {
      filePath = safeResolve(ASSETS_ROOT, pathname.slice("/assets/".length));
      cacheControl = pathname.endsWith("/manifest.json")
        ? "public, max-age=60"
        : "public, max-age=31536000, immutable";
    }

    if (!filePath) return new Response("Not found", { status: 404 });

    const file = Bun.file(filePath);
    if (!(await file.exists())) return new Response("Not found", { status: 404 });

    return new Response(file, {
      headers: {
        "cache-control": cacheControl,
        "access-control-allow-origin": "*",
      },
    });
  },
});

console.log(`clodlog static CDN listening at http://${server.hostname}:${server.port}`);
