"use server";

import { DEFAULT_USER_ID } from "@/lib/supabase/server";
import { parsePushTarget } from "@/lib/push/endpoint";
import { missingPushConfig, pushTable, sendPush } from "@/lib/push/server";

export type PushResult = { success: true } | { success: false; error: string };

const NOT_READY: PushResult = { success: false, error: "Falta configurar las notificaciones" };
const INVALID: PushResult = { success: false, error: "Este dispositivo no se pudo registrar" };

/** Registra este dispositivo para el aviso de vencimientos. */
export async function savePushSubscription(subscription: unknown): Promise<PushResult> {
  if (missingPushConfig().length > 0) return NOT_READY;
  const target = parsePushTarget(subscription);
  if (!target) return INVALID;

  const { error } = await pushTable().upsert(
    {
      user_id: DEFAULT_USER_ID,
      endpoint: target.endpoint,
      p256dh: target.keys.p256dh,
      auth: target.keys.auth,
    },
    { onConflict: "endpoint" }
  );
  if (error) {
    console.error("[push] guardar", error.message);
    return { success: false, error: "No se pudo guardar. ¿Está aplicada la migración 0037?" };
  }
  return { success: true };
}

export async function deletePushSubscription(endpoint: string): Promise<PushResult> {
  if (missingPushConfig().length > 0) return NOT_READY;
  const { error } = await pushTable().delete().eq("endpoint", endpoint);
  return error ? { success: false, error: "No se pudo desactivar" } : { success: true };
}

/** Manda una notificación de prueba a este dispositivo (ya registrado). */
export async function sendTestPush(endpoint: string): Promise<PushResult> {
  if (missingPushConfig().length > 0) return NOT_READY;
  const { data } = await pushTable()
    .select("endpoint, p256dh, auth")
    .eq("endpoint", endpoint)
    .maybeSingle();
  const target = data && parsePushTarget({ endpoint: data.endpoint, keys: data });
  if (!target) return INVALID;

  const result = await sendPush(target, {
    title: "Notificaciones activadas",
    body: "Así te va a llegar el aviso el día que venza algo.",
    url: "/vencimientos",
    tag: "prueba",
  });
  return result === "sent" ? { success: true } : { success: false, error: "No se pudo mandar la prueba" };
}
