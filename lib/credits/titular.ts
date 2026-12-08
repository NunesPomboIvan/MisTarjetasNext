/**
 * lib/credits/titular.ts
 *
 * Créditos / deudas del titular activo (migración 0026):
 * - Los propios: titular_id = activo (sin titular = el primero).
 * - Los de otro titular que lo tienen de contraparte, vistos al revés: si
 *   Ivan cargó "le debo a María", María lo ve como crédito "Ivan te debe".
 *   Es el mismo registro: lo que cambie cualquiera se ve en los dos.
 *
 * Sin la migración (no hay titular_id) se ven todos, como antes.
 */
import type { Credit, Titular } from "@/lib/supabase/database.types";

/** Crédito tal como lo ve el titular activo. */
export type TitularCredit = Credit & {
  /** Enlazado con otro titular (la persona es un titular). */
  linked?: boolean;
  /** Lo cargó el otro titular: tipo y persona están dados vuelta. */
  mirror?: boolean;
};

export function creditsForTitular(
  credits: Credit[],
  titulares: Pick<Titular, "id" | "name">[],
  activeId: string | null
): TitularCredit[] {
  const hasColumn = credits.some((c) => c.titular_id !== undefined);
  if (!hasColumn || !activeId || titulares.length === 0) return credits;

  const first = titulares[0].id;
  const nameOf = new Map(titulares.map((t) => [t.id, t.name.trim()]));
  const out: TitularCredit[] = [];
  for (const c of credits) {
    const owner = c.titular_id ?? first;
    const counterpart = c.counterpart_titular_id ?? null;
    if (owner === activeId) {
      out.push({ ...c, linked: counterpart != null });
    } else if (counterpart === activeId) {
      out.push({
        ...c,
        debtor: nameOf.get(owner) ?? c.debtor,
        kind: (c.kind ?? "credit") === "debt" ? "credit" : "debt",
        linked: true,
        mirror: true,
      });
    }
  }
  return out;
}
