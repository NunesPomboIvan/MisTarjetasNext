import { cookies } from "next/headers";
import { revalidateTag, unstable_cache, updateTag } from "next/cache";

/**
 * Caché de lecturas de Supabase, del lado del servidor.
 *
 * Cada pantalla hace entre 3 y 19 consultas a PostgREST (~55 ms cada ida y
 * vuelta, más las colas de 1-10 s de algunas). Como la app es de un solo
 * usuario y todas las escrituras pasan por el mismo cliente del servidor,
 * se puede guardar cada respuesta GET y reusarla hasta que haya una escritura.
 *
 * Se engancha en el `fetch` del cliente de Supabase (ver server.ts), así que
 * no hay que tocar ninguna consulta y ninguna escritura puede "olvidarse" de
 * invalidar:
 *
 * - Lectura (GET/HEAD a /rest/v1): se busca en el Data Cache de Next con la
 *   URL exacta (tabla, columnas, filtros, orden, rango) + los headers que
 *   cambian la respuesta (Accept, Prefer, Range) como clave. Sólo se guardan
 *   respuestas 2xx: los errores (tabla inexistente, red) pasan tal cual y no
 *   quedan guardados.
 * - Escritura (cualquier otro método, incluido rpc): antes de mandarla se
 *   invalida todo con `updateTag` (vence ya: el próximo pedido espera datos
 *   nuevos, nunca sirve los viejos) y se cambia la cookie de versión.
 *
 * Por qué además la cookie de versión: una lectura que arrancó ANTES de una
 * escritura y termina DESPUÉS guardaría datos viejos con fecha nueva (Next no
 * sabe cuándo empezó a leer). La versión es parte de la clave: después de una
 * escritura el navegador manda la versión nueva y esa entrada tardía queda
 * huérfana. Para otro dispositivo (sin la cookie nueva) alcanza `updateTag`, y
 * la ventana de tiempo de la clave acota cualquier carrera y los cambios
 * hechos por fuera de la app (SQL Editor) a {@link WINDOW_MS}.
 */

/** Tag de todas las lecturas cacheadas. */
export const DATA_TAG = "sb-data";

/** Cookie con la versión de los datos que vio este navegador. */
export const DATA_VERSION_COOKIE = "mt_dv";

/** Vida máxima de una entrada: la clave cambia cada 2 minutos. */
export const WINDOW_MS = 2 * 60 * 1000;

/** Headers que cambian la respuesta de PostgREST (el resto es fijo). */
const KEY_HEADERS = ["accept", "prefer", "range", "accept-profile", "content-profile"];

interface Snapshot {
  status: number;
  statusText: string;
  headers: [string, string][];
  body: string;
}

/** Una respuesta que no se guarda (error): viaja como excepción. */
class Uncacheable {
  constructor(readonly snapshot: Snapshot) {}
}

async function snapshotOf(res: Response): Promise<Snapshot> {
  return {
    status: res.status,
    statusText: res.statusText,
    headers: [...res.headers.entries()],
    body: await res.text(),
  };
}

function toResponse(s: Snapshot): Response {
  // 204/304 no admiten cuerpo.
  const body = s.status === 204 || s.status === 304 ? null : s.body;
  return new Response(body, { status: s.status, statusText: s.statusText, headers: s.headers });
}

const cachedGet = unstable_cache(
  async (
    method: string,
    url: string,
    headers: [string, string][],
    // Sólo forman parte de la clave.
    _version: string,
    _window: number
  ): Promise<Snapshot> => {
    void _version;
    void _window;
    const res = await fetch(url, { method, headers, cache: "no-store" });
    const snapshot = await snapshotOf(res);
    if (!res.ok) throw new Uncacheable(snapshot);
    return snapshot;
  },
  ["sb-read-v1"],
  { tags: [DATA_TAG] }
);

function isRestCall(url: string): boolean {
  return url.includes("/rest/v1/");
}

/**
 * Invalida todas las lecturas cacheadas. Las escrituras corren en Server
 * Actions (ahí andan `updateTag` y las cookies); en un Route Handler cae a
 * `revalidateTag` con vencimiento inmediato.
 */
async function invalidateReads() {
  try {
    updateTag(DATA_TAG);
  } catch {
    try {
      revalidateTag(DATA_TAG, { expire: 0 });
    } catch (err) {
      console.error("[read-cache] no se pudo invalidar el caché tras una escritura", err);
    }
  }
  try {
    (await cookies()).set(DATA_VERSION_COOKIE, `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`, {
      path: "/",
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      maxAge: 60 * 60 * 24 * 365,
    });
  } catch {
    // Fuera de una acción no se pueden escribir cookies: queda el tag.
  }
}

/** Versión de datos del navegador, o null si no hay pedido (no se cachea). */
async function currentVersion(): Promise<string | null> {
  try {
    return (await cookies()).get(DATA_VERSION_COOKIE)?.value ?? "0";
  } catch {
    return null;
  }
}

/** `fetch` para el cliente de Supabase del servidor. */
export const cachingFetch: typeof fetch = async (input, init) => {
  const request = new Request(input, init);
  const url = request.url;
  const method = request.method.toUpperCase();

  if (!isRestCall(url)) return fetch(input, init);

  if (method !== "GET" && method !== "HEAD") {
    await invalidateReads();
    return fetch(input, init);
  }

  // Una consulta cancelable no se cachea (mantiene su semántica).
  if (init?.signal) return fetch(input, init);

  const version = await currentVersion();
  if (version == null) return fetch(input, init);

  const headers = [...request.headers.entries()].sort(([a], [b]) => a.localeCompare(b));
  // Los headers de autenticación son fijos (anon key): igual van en la
  // clave porque el fetch de adentro los necesita; Next la hashea.
  const keyed = headers.filter(([k]) => KEY_HEADERS.includes(k) || k === "apikey" || k === "authorization");
  try {
    return toResponse(await cachedGet(method, url, keyed, version, Math.floor(Date.now() / WINDOW_MS)));
  } catch (err) {
    if (err instanceof Uncacheable) return toResponse(err.snapshot);
    throw err;
  }
};
