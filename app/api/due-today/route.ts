import { loadDueToday } from "@/lib/due-today/server";

/** Lo que vence hoy: lo pide el aviso al entrar a la app (DueTodayAlert). */
export async function GET() {
  try {
    return Response.json(await loadDueToday(), { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("[due-today]", err);
    return Response.json({ error: "No se pudo leer" }, { status: 500 });
  }
}
