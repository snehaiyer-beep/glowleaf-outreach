import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// Tiny JSON object store. Each invitation / email is its own object, so two replies that arrive at
// the same moment for different invitations never overwrite each other.
// - Vercel: private Supabase Storage bucket.   - Local / tests: a folder on disk.

export interface Store {
  get<T>(key: string): Promise<T | null>;
  put(key: string, value: unknown): Promise<void>;
  /** create only if absent; false when somebody else already did (used as an atomic lock) */
  putIfAbsent(key: string, value: unknown): Promise<boolean>;
  list(prefix: string): Promise<string[]>;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function fileStore(dir: string): Store {
  const p = (k: string) => path.join(dir, ...k.split("/"));
  return {
    async get<T>(key: string) {
      try {
        return JSON.parse(fs.readFileSync(p(key), "utf8")) as T;
      } catch {
        return null;
      }
    },
    async put(key, value) {
      fs.mkdirSync(path.dirname(p(key)), { recursive: true });
      const tmp = p(key) + "." + Math.random().toString(36).slice(2) + ".tmp";
      fs.writeFileSync(tmp, JSON.stringify(value));
      fs.renameSync(tmp, p(key));
    },
    async putIfAbsent(key, value) {
      fs.mkdirSync(path.dirname(p(key)), { recursive: true });
      try {
        fs.writeFileSync(p(key), JSON.stringify(value), { flag: "wx" });
        return true;
      } catch {
        return false;
      }
    },
    async list(prefix) {
      const clean = prefix.replace(/^\/|\/$/g, "");
      const folder = path.join(dir, ...clean.split("/").filter(Boolean));
      try {
        return fs
          .readdirSync(folder)
          .filter((f) => !f.endsWith(".tmp"))
          .map((f) => `${clean}/${f}`);
      } catch {
        return [];
      }
    },
  };
}

function supabaseStore(url: string, key: string, bucket: string): Store {
  const base = `${url.replace(/\/$/, "")}/storage/v1`;
  const headers = (extra: Record<string, string> = {}) => ({ Authorization: `Bearer ${key}`, apikey: key, ...extra });
  const enc = (k: string) => k.split("/").map(encodeURIComponent).join("/");
  let ready: Promise<void> | null = null;
  const ensureBucket = () =>
    (ready ??= (async () => {
      const res = await fetch(`${base}/bucket`, {
        method: "POST",
        headers: headers({ "content-type": "application/json" }),
        body: JSON.stringify({ id: bucket, name: bucket, public: false }),
      });
      if (!res.ok) {
        const t = await res.text();
        if (!/already exists|Duplicate/i.test(t)) throw new Error(`Supabase bucket: ${res.status} ${t.slice(0, 120)}`);
      }
    })().catch((e) => {
      ready = null;
      throw e;
    }));

  async function upload(k: string, value: unknown, upsert: boolean): Promise<boolean> {
    await ensureBucket();
    for (let attempt = 0; attempt < 3; attempt++) {
      const res = await fetch(`${base}/object/${bucket}/${enc(k)}`, {
        method: "POST",
        headers: headers({ "content-type": "application/json", "x-upsert": upsert ? "true" : "false" }),
        body: JSON.stringify(value),
      });
      if (res.ok) return true;
      const t = await res.text();
      if (!upsert && (res.status === 409 || /Duplicate|already exists/i.test(t))) return false;
      if (res.status >= 500 || res.status === 429) {
        await sleep(200 * (attempt + 1));
        continue;
      }
      throw new Error(`Supabase write ${res.status}: ${t.slice(0, 160)}`);
    }
    throw new Error("Supabase write failed after retries");
  }

  return {
    async get<T>(k: string) {
      await ensureBucket();
      const res = await fetch(`${base}/object/authenticated/${bucket}/${enc(k)}`, { headers: headers(), cache: "no-store" });
      if (res.status === 404 || res.status === 400) return null;
      if (!res.ok) throw new Error(`Supabase read ${res.status}`);
      return (await res.json()) as T;
    },
    put: async (k, v) => void (await upload(k, v, true)),
    putIfAbsent: (k, v) => upload(k, v, false),
    async list(prefix) {
      await ensureBucket();
      const folder = prefix.replace(/^\/|\/$/g, "");
      const out: string[] = [];
      for (let offset = 0; ; offset += 1000) {
        const res = await fetch(`${base}/object/list/${bucket}`, {
          method: "POST",
          headers: headers({ "content-type": "application/json" }),
          body: JSON.stringify({ prefix: folder, limit: 1000, offset, sortBy: { column: "name", order: "asc" } }),
        });
        if (!res.ok) throw new Error(`Supabase list ${res.status}`);
        const rows = (await res.json()) as { name: string; id: string | null }[];
        for (const r of rows) if (r.id) out.push(`${folder}/${r.name}`);
        if (rows.length < 1000) break;
      }
      return out;
    },
  };
}

const g = globalThis as unknown as { __glowStore?: Store; __glowTestStore?: Store | null };

export function getStore(): Store {
  if (g.__glowTestStore) return g.__glowTestStore;
  if (g.__glowStore) return g.__glowStore;
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  g.__glowStore =
    url && key
      ? supabaseStore(url, key, process.env.SUPABASE_BUCKET || "glowleaf")
      : fileStore(process.env.VERCEL ? path.join(os.tmpdir(), "glowleaf") : path.resolve(process.cwd(), "data"));
  return g.__glowStore;
}

/** tests: use a throwaway folder */
export function useTempStore(): Store {
  g.__glowTestStore = fileStore(fs.mkdtempSync(path.join(os.tmpdir(), "glow-test-")));
  return g.__glowTestStore;
}

export const storeKind = () => (process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY ? "supabase" : "local-file");
