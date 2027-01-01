import { createClient } from "@supabase/supabase-js";
import { sendNotification } from "web-push";
import type { PushTarget } from "./endpoint";

export interface PushMessage {
  title: string;
  body: string;
  url: string;
  tag: string;
}

/** Variables que faltan para mandar notificaciones (ver .env.example). */
export function missingPushConfig(): string[] {
  return [
    "VAPID_PUBLIC_KEY",
    "VAPID_PRIVATE_KEY",
    "NEXT_PUBLIC_APP_URL",
    "SUPABASE_SERVICE_ROLE_KEY",
  ].filter((name) => !process.env[name]);
}

/**
 * La tabla de dispositivos tiene RLS y sólo la usa el servidor, con la service
 * role: la anon key es pública y no tiene por qué leerla.
 */
export function pushTable() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } }
  ).from("push_subscriptions");
}

/** "gone" = el celular desinstaló la app o sacó el permiso. */
export async function sendPush(
  target: PushTarget,
  message: PushMessage
): Promise<"sent" | "gone" | "failed"> {
  try {
    await sendNotification(target, JSON.stringify(message), {
      // Identifica a quien manda ante Apple / Google.
      vapidDetails: {
        subject: process.env.NEXT_PUBLIC_APP_URL!,
        publicKey: process.env.VAPID_PUBLIC_KEY!,
        privateKey: process.env.VAPID_PRIVATE_KEY!,
      },
      // Si el celular está apagado, la esperan hasta la noche: mañana no sirve.
      TTL: 12 * 60 * 60,
      urgency: "high",
      timeout: 10_000,
    });
    return "sent";
  } catch (err) {
    const status = (err as { statusCode?: number }).statusCode;
    if (status === 404 || status === 410) return "gone";
    console.error("[push] no se pudo mandar", status ?? (err as Error).message);
    return "failed";
  }
}
