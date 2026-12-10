/**
 * lib/budget/line-categories.ts
 *
 * Un renglón del presupuesto puede agrupar varias categorías (migración
 * 0028: category_ids). Sin ella, o en renglones viejos, sale de category_id.
 * Cada categoría está en un solo renglón, para no contar un gasto dos veces.
 */
import type { BudgetLine } from "@/lib/supabase/database.types";
import type { CategorySpend } from "@/lib/budget/categories";

type LineWithCategories = Pick<BudgetLine, "category_id" | "category_ids">;

/**
 * Las categorías a guardar de un renglón editado: sólo los gastos en pesos
 * tienen. undefined = no se tocan (sin la migración 0023).
 */
export function inputCategoryIds(input: {
  kind: BudgetLine["kind"];
  currency: BudgetLine["currency"];
  category_ids?: string[];
}): string[] | undefined {
  if (input.category_ids === undefined) return undefined;
  return input.kind === "expense" && input.currency === "ARS" ? [...new Set(input.category_ids)] : [];
}

/** Las categorías del renglón, en orden y sin repetir. */
export function lineCategoryIds(line: LineWithCategories): string[] {
  const ids = line.category_ids?.length ? line.category_ids : line.category_id ? [line.category_id] : [];
  return [...new Set(ids)];
}

/**
 * Lo gastado y previsto del renglón: la suma de sus categorías, sin repetir
 * un consumo que entra por dos (ej. Transporte y su subcategoría Combustible).
 */
export function lineSpend(
  line: LineWithCategories,
  byCategory: Record<string, CategorySpend> | undefined
): CategorySpend {
  const items = new Map<string, CategorySpend["items"][number]>();
  const planned = new Map<string, CategorySpend["planned"][number]>();
  for (const id of lineCategoryIds(line)) {
    const s = byCategory?.[id];
    if (!s) continue;
    for (const i of s.items) if (!items.has(i.key)) items.set(i.key, i);
    for (const p of s.planned) if (!planned.has(p.key)) planned.set(p.key, p);
  }
  const list = [...items.values()];
  return {
    inCards: list.reduce((sum, i) => sum + i.amount, 0),
    items: list,
    planned: [...planned.values()],
  };
}

/**
 * Otro renglón (del mismo titular) que ya usa cada categoría: categoría → nombre
 * del renglón. Para deshabilitarla en el selector.
 */
export function categoriesTakenByOtherLines(
  lines: (LineWithCategories & Pick<BudgetLine, "id" | "name" | "archived">)[],
  exceptLineId: string | null
): Map<string, string> {
  const taken = new Map<string, string>();
  for (const l of lines) {
    if (l.id === exceptLineId || l.archived) continue;
    for (const id of lineCategoryIds(l)) if (!taken.has(id)) taken.set(id, l.name);
  }
  return taken;
}
