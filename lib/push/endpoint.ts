/** Suscripción del navegador, tal como la da `PushSubscription.toJSON()`. */
export interface PushTarget {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

/** Servicios de notificaciones de Chrome, Safari, Firefox y Edge. */
const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/,
  /(^|\.)push\.apple\.com$/,
  /(^|\.)push\.services\.mozilla\.com$/,
  /(^|\.)notify\.windows\.com$/,
];

/**
 * Valida una suscripción que llega del navegador. El servidor le va a mandar
 * pedidos a `endpoint`, así que sólo se aceptan los servicios conocidos.
 */
export function parsePushTarget(value: unknown): PushTarget | null {
  if (typeof value !== "object" || value === null) return null;
  const { endpoint, keys } = value as { endpoint?: unknown; keys?: Record<string, unknown> };
  const p256dh = keys?.p256dh;
  const auth = keys?.auth;
  if (typeof endpoint !== "string" || typeof p256dh !== "string" || typeof auth !== "string") return null;
  if (endpoint.length > 2000 || p256dh.length > 200 || auth.length > 100) return null;
  try {
    const url = new URL(endpoint);
    if (url.protocol !== "https:" || url.port !== "") return null;
    if (!PUSH_HOSTS.some((h) => h.test(url.hostname))) return null;
  } catch {
    return null;
  }
  return { endpoint, keys: { p256dh, auth } };
}
