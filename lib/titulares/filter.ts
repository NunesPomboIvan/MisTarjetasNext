/**
 * lib/titulares/filter.ts
 *
 * Filas de tablas con `titular_id` (renglones del presupuesto…) del titular
 * activo. Sin titular = el primero (lo viejo, de antes de la columna). Si la
 * columna no existe todavía (migración sin aplicar), se ven todas.
 */
import type { Titular } from "@/lib/supabase/database.types";

export function forActiveTitular<T extends { titular_id?: string | null }>(
  rows: T[],
  titulares: Pick<Titular, "id">[],
  activeId: string | null
): T[] {
  if (!activeId || titulares.length === 0) return rows;
  if (!rows.some((r) => r.titular_id !== undefined)) return rows;
  const first = titulares[0].id;
  return rows.filter((r) => (r.titular_id ?? first) === activeId);
}
