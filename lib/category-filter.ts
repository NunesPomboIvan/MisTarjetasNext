import type { createClient } from "@/lib/supabase/server";

/**
 * Ids para filtrar consumos por una categoría: ella y sus subcategorías
 * (filtrar por "Transporte" trae también Combustible, Seguro…). Sin la
 * migración 0024 la consulta falla y queda sólo la categoría.
 */
export async function categoryFilterIds(
  supabase: Awaited<ReturnType<typeof createClient>>,
  categoryId: string
): Promise<string[]> {
  const { data } = await supabase.from("categories").select("id").eq("parent_id", categoryId);
  return [categoryId, ...((data ?? []) as { id: string }[]).map((c) => c.id)];
}
