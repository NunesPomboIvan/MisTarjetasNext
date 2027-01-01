import { timingSafeEqual } from "node:crypto";
import { dueTodayNotification } from "@/lib/due-today/items";
import { loadDueToday } from "@/lib/due-today/server";
import { parsePushTarget } from "@/lib/push/endpoint";
import { missingPushConfig, pushTable, sendPush } from "@/lib/push/server";
import { DEFAULT_USER_ID } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function authorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const given = Buffer.from(request.headers.get("authorization") ?? "");
  const wanted = Buffer.from(`Bearer ${secret}`);
  return given.length === wanted.length && timingSafeEqual(given, wanted);
}

/**
 * Lo llama Vercel una vez por día (vercel.json, 12:00 UTC = 9 de la mañana en
 * Argentina): si hoy vence algo sin pagar, avisa a cada celular registrado.
 */
export async function GET(request: Request) {
  if (!authorized(request)) return new Response("No autorizado", { status: 401 });

  const missing = missingPushConfig();
  if (missing.length > 0) {
    console.error("[cron due-today] faltan variables:", missing.join(", "));
    return Response.json({ error: "Falta configuración" }, { status: 500 });
  }

  try {
    const due = await loadDueToday();
    if (due.items.length === 0) return Response.json({ day: due.day, due: 0, sent: 0 });

    // Vercel puede llamar dos veces: se saltean los ya avisados hoy.
    const { data, error } = await pushTable()
      .select("endpoint, p256dh, auth")
      .eq("user_id", DEFAULT_USER_ID)
      .or(`last_sent_on.is.null,last_sent_on.neq.${due.day}`);
    if (error) throw new Error(error.message);

    const message = dueTodayNotification(due);
    const results = await Promise.all(
      (data ?? []).map(async (row) => {
        const target = parsePushTarget({ endpoint: row.endpoint, keys: row });
        const result = target ? await sendPush(target, message) : "gone";
        if (result === "sent") {
          await pushTable().update({ last_sent_on: due.day }).eq("endpoint", row.endpoint);
        } else if (result === "gone") {
          await pushTable().delete().eq("endpoint", row.endpoint);
        }
        return result;
      })
    );

    const failed = results.filter((r) => r === "failed").length;
    return Response.json(
      { day: due.day, due: due.items.length, sent: results.filter((r) => r === "sent").length, failed },
      { status: failed > 0 ? 500 : 200 }
    );
  } catch (err) {
    console.error("[cron due-today]", err);
    return Response.json({ error: "No se pudo avisar" }, { status: 500 });
  }
}
