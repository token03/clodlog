#!/usr/bin/env bun
/**
 * Mirrors everything the app reads into the R2 bucket behind the CDN, at the same paths
 * static_cdn.ts serves, uploading only files whose contents changed.
 *
 * Needs CLOUDFLARE_API_TOKEN with Workers R2 Storage Edit; its S3 credentials are derived
 * from the token. Set CLOUDFLARE_ACCOUNT_ID when the token reaches more than one account.
 */
import { createHash } from "node:crypto";
import { readdir, stat } from "node:fs/promises";
import { join, relative, resolve } from "node:path";

const BUCKET = process.env.R2_BUCKET ?? "clodlog";
const CONCURRENCY = 32;
const REPO_ROOT = resolve(import.meta.dir, "../..");

const SOURCES = [
  { local: "data/assets", key: "assets" },
  { local: "data/prices/en", key: "data/prices/en" },
  { local: "data/scanner", key: "data/scanner" },
  { local: "data/search-index.json", key: "data/search-index.json" },
  { local: "pokemon-tcg-data/cards/en", key: "data/cards/en" },
  { local: "pokemon-tcg-data/sets/en.json", key: "data/sets/en.json" },
];

const CONTENT_TYPES: Record<string, string> = {
  webp: "image/webp",
  json: "application/json",
  tflite: "application/octet-stream",
  bin: "application/octet-stream",
};

interface LocalFile {
  path: string;
  key: string;
}

function cacheControl(key: string): string {
  if (key.startsWith("assets/")) {
    return key.endsWith("/manifest.json") ? "public, max-age=600" : "public, max-age=31536000, immutable";
  }
  if (key.startsWith("data/prices/")) return "public, max-age=3600";
  return "public, max-age=86400";
}

function contentType(key: string): string {
  const type = CONTENT_TYPES[key.slice(key.lastIndexOf(".") + 1)];
  if (!type) throw new Error(`No content type for ${key}`);
  return type;
}

async function localFiles(): Promise<LocalFile[]> {
  const files: LocalFile[] = [];
  for (const source of SOURCES) {
    const root = join(REPO_ROOT, source.local);
    if (!(await stat(root)).isDirectory()) {
      files.push({ path: root, key: source.key });
      continue;
    }
    for (const entry of await readdir(root, { recursive: true, withFileTypes: true })) {
      if (!entry.isFile()) continue;
      const path = join(entry.parentPath, entry.name);
      files.push({ path, key: `${source.key}/${relative(root, path)}` });
    }
  }
  return files;
}

async function cloudflareApi<T>(token: string, path: string): Promise<T> {
  const res = await fetch(`https://api.cloudflare.com/client/v4${path}`, {
    headers: { authorization: `Bearer ${token}` },
  });
  const body = (await res.json()) as { success: boolean; errors: unknown; result: T };
  if (!body.success) throw new Error(`${path}: ${JSON.stringify(body.errors)}`);
  return body.result;
}

/** Account-owned and user-owned tokens verify at different endpoints */
async function tokenId(token: string, accountId: string): Promise<string> {
  for (const path of [`/accounts/${accountId}/tokens/verify`, "/user/tokens/verify"]) {
    const res = await fetch(`https://api.cloudflare.com/client/v4${path}`, {
      headers: { authorization: `Bearer ${token}` },
    });
    const body = (await res.json()) as { success: boolean; result?: { id: string } };
    if (body.success && body.result) return body.result.id;
  }
  throw new Error("CLOUDFLARE_API_TOKEN failed verification as both an account and a user token");
}

async function r2Client(): Promise<Bun.S3Client> {
  const token = process.env.CLOUDFLARE_API_TOKEN;
  if (!token) throw new Error("Set CLOUDFLARE_API_TOKEN to a token with Workers R2 Storage Edit");
  const accounts = await cloudflareApi<{ id: string }[]>(token, "/accounts");
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID ?? (accounts.length === 1 ? accounts[0]!.id : null);
  if (!accountId) throw new Error("The token reaches several accounts; set CLOUDFLARE_ACCOUNT_ID");
  return new Bun.S3Client({
    accessKeyId: await tokenId(token, accountId),
    secretAccessKey: createHash("sha256").update(token).digest("hex"),
    bucket: BUCKET,
    endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
  });
}

async function remoteEtags(client: Bun.S3Client): Promise<Map<string, string>> {
  const etags = new Map<string, string>();
  let continuationToken: string | undefined;
  do {
    const page = await client.list({ continuationToken });
    for (const object of page.contents ?? []) {
      etags.set(object.key, (object.eTag ?? "").replaceAll('"', ""));
    }
    continuationToken = page.isTruncated ? page.nextContinuationToken : undefined;
  } while (continuationToken);
  return etags;
}

async function md5(path: string): Promise<string> {
  return new Bun.CryptoHasher("md5").update(await Bun.file(path).arrayBuffer()).digest("hex");
}

/** Bun's S3 writes can't carry Cache-Control, so each file goes up through a presigned PUT */
async function upload(client: Bun.S3Client, file: LocalFile): Promise<void> {
  const type = contentType(file.key);
  const url = client.presign(file.key, { method: "PUT", type, expiresIn: 3600 });
  const res = await fetch(url, {
    method: "PUT",
    body: Bun.file(file.path),
    headers: { "content-type": type, "cache-control": cacheControl(file.key) },
  });
  if (!res.ok) throw new Error(`PUT ${file.key}: ${res.status} ${await res.text()}`);
}

async function main(): Promise<void> {
  const client = await r2Client();
  const [files, etags] = await Promise.all([localFiles(), remoteEtags(client)]);
  console.log(`${files.length.toLocaleString()} local files, ${etags.size.toLocaleString()} in ${BUCKET}`);

  let next = 0;
  let checked = 0;
  let uploaded = 0;
  const worker = async () => {
    while (next < files.length) {
      const file = files[next++]!;
      if (etags.get(file.key) !== (await md5(file.path))) {
        await upload(client, file);
        uploaded += 1;
      }
      checked += 1;
      if (checked % 2000 === 0) {
        console.log(`  ${checked.toLocaleString()}/${files.length.toLocaleString()} checked, ${uploaded.toLocaleString()} uploaded`);
      }
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  console.log(`Done: ${uploaded.toLocaleString()} uploaded, ${(checked - uploaded).toLocaleString()} unchanged`);
}

await main();
