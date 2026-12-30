import type { PostgrestError } from "@supabase/supabase-js";

/** Tope de filas por respuesta de PostgREST. */
export const PAGE_SIZE = 1000;

/** Lo que se usa de una consulta de Supabase (mutable: cada método la modifica). */
interface PageableQuery<T> {
  order(column: "id"): unknown;
  range(from: number, to: number): PromiseLike<{ data: T[] | null; error: PostgrestError | null }>;
}

/**
 * Trae TODAS las filas de una consulta, de a páginas. Supabase devuelve como
 * mucho 1000 por pedido y no avisa: sin paginar, los consumos que pasaban ese
 * tope desaparecían de los totales. Usar en toda lectura de consumos completa.
 *
 * El orden por `id` va último (respeta el que ya traiga la consulta) y desempata:
 * sin él una fila podría repetirse o saltearse entre páginas.
 */
export async function fetchAllRows<T>(
  query: PageableQuery<T>
): Promise<{ data: T[]; error: null } | { data: null; error: PostgrestError }> {
  query.order("id");
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await query.range(from, from + PAGE_SIZE - 1);
    if (error) return { data: null, error };
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE_SIZE) return { data: rows, error: null };
  }
}
