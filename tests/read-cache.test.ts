// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Invalidación del caché de lecturas de Supabase (lib/supabase/read-cache.ts):
 * se simula el Data Cache de Next (unstable_cache + updateTag) y la cookie de
 * versión, y se cuenta cuántas veces se llega a "Supabase".
 */

const store = new Map<string, unknown>();
const expiredTags = new Set<string>();
const jar = new Map<string, string>();
let cookiesWritable = true;

vi.mock("next/cache", () => ({
  unstable_cache:
    (fn: (...a: unknown[]) => Promise<unknown>, keyParts: string[], opts: { tags: string[] }) =>
    async (...args: unknown[]) => {
      const key = JSON.stringify([keyParts, args]);
      if (opts.tags.some((t) => expiredTags.has(t))) {
        store.clear();
        opts.tags.forEach((t) => expiredTags.delete(t));
      }
      if (store.has(key)) return structuredClone(store.get(key));
      const value = await fn(...args); // si tira, no se guarda (igual que Next)
      store.set(key, value);
      return structuredClone(value);
    },
  updateTag: (tag: string) => expiredTags.add(tag),
  revalidateTag: (tag: string) => expiredTags.add(tag),
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)! } : undefined),
    set: (name: string, value: string) => {
      if (!cookiesWritable) throw new Error("read-only");
      jar.set(name, value);
    },
  }),
}));

const network = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>();
vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) =>
  network(typeof input === "string" ? input : input instanceof URL ? input.href : input.url, init)
);

const { cachingFetch, DATA_VERSION_COOKIE } = await import("@/lib/supabase/read-cache");

const BASE = "https://x.supabase.co/rest/v1";
let rows = [{ id: 1, amount: 100 }];

beforeEach(() => {
  store.clear();
  expiredTags.clear();
  jar.clear();
  cookiesWritable = true;
  rows = [{ id: 1, amount: 100 }];
  network.mockReset();
  network.mockImplementation(async (_url, init) => {
    const method = (init?.method ?? "GET").toUpperCase();
    if (method === "PATCH") {
      rows = [{ id: 1, amount: 200 }];
      return new Response(null, { status: 204 });
    }
    return new Response(JSON.stringify(rows), {
      status: 200,
      headers: { "content-type": "application/json", "content-range": "0-0/*" },
    });
  });
});

const read = async (path = "/budget_values?select=*") =>
  (await cachingFetch(`${BASE}${path}`, { method: "GET", headers: { apikey: "k" } })).json();
const write = () =>
  cachingFetch(`${BASE}/budget_values?id=eq.1`, {
    method: "PATCH",
    headers: { apikey: "k" },
    body: JSON.stringify({ amount: 200 }),
  });

describe("caché de lecturas", () => {
  it("la segunda lectura igual no va a Supabase y devuelve lo mismo", async () => {
    expect(await read()).toEqual([{ id: 1, amount: 100 }]);
    expect(await read()).toEqual([{ id: 1, amount: 100 }]);
    expect(network).toHaveBeenCalledTimes(1);
  });

  it("consultas distintas (filtros, columnas) no comparten entrada", async () => {
    await read("/budget_values?select=*");
    await read("/budget_values?select=amount");
    await read("/budget_values?select=*&month=eq.2026-12");
    expect(network).toHaveBeenCalledTimes(3);
  });

  it("después de una escritura la lectura trae el dato nuevo", async () => {
    expect(await read()).toEqual([{ id: 1, amount: 100 }]);
    await write();
    expect(await read()).toEqual([{ id: 1, amount: 200 }]);
  });

  it("la escritura cambia la cookie de versión (protege de lecturas que terminan tarde)", async () => {
    await write();
    const v1 = jar.get(DATA_VERSION_COOKIE);
    await write();
    expect(v1).toBeTruthy();
    expect(jar.get(DATA_VERSION_COOKIE)).not.toBe(v1);
  });

  it("una lectura que empezó antes de la escritura y guardó tarde no se sirve después", async () => {
    // Lectura con la versión vieja, guardada con el dato viejo...
    await read();
    // ...la escritura pasa, pero simulamos que la entrada vieja sobrevivió al tag
    // (la lectura lenta la guardó después de invalidar).
    const stale = [...store.entries()];
    await write();
    expiredTags.clear();
    for (const [k, v] of stale) store.set(k, v);
    // El navegador ya tiene la versión nueva: la clave es otra → dato nuevo.
    expect(await read()).toEqual([{ id: 1, amount: 200 }]);
  });

  it("otro dispositivo (sin la cookie nueva) también ve el dato nuevo", async () => {
    await read();
    cookiesWritable = false; // la escritura no llega a dejar cookie
    await write();
    jar.clear();
    expect(await read()).toEqual([{ id: 1, amount: 200 }]);
  });

  it("los errores no se guardan", async () => {
    network.mockImplementationOnce(
      async () => new Response(JSON.stringify({ message: "relation does not exist" }), { status: 404 })
    );
    const first = await cachingFetch(`${BASE}/missing?select=*`, { method: "GET" });
    expect(first.status).toBe(404);
    expect(await first.json()).toEqual({ message: "relation does not exist" });
    const second = await cachingFetch(`${BASE}/missing?select=*`, { method: "GET" });
    expect(second.status).toBe(200);
    expect(network).toHaveBeenCalledTimes(2);
  });

  it("conserva status y headers (count via content-range)", async () => {
    await read();
    const res = await cachingFetch(`${BASE}/budget_values?select=*`, { method: "GET", headers: { apikey: "k" } });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-range")).toBe("0-0/*");
  });

  it("no toca pedidos que no son de PostgREST", async () => {
    await cachingFetch("https://x.supabase.co/auth/v1/user", { method: "GET" });
    await cachingFetch("https://x.supabase.co/auth/v1/user", { method: "GET" });
    expect(network).toHaveBeenCalledTimes(2);
  });
});
