/**
 * lib/category-mosaic.ts
 * Datos y dibujo del mosaico de Categorías: lo gastado por categoría en cada
 * mes y el reparto de los bloques, con el área proporcional al gasto.
 */
import { computeCategorySpend } from "@/lib/budget/categories";
import { rootCategories, rootIdMap } from "@/lib/categories";
import type { Card, Category, Expense } from "@/lib/supabase/database.types";

/** "Categoría" de los consumos que no tienen ninguna. */
export const NO_CATEGORY_ID = "none";

export interface MosaicItem {
  key: string;
  expenseId: string;
  name: string;
  detail: string;
  /** Subcategoría del consumo (null: está en la principal). */
  categoryId: string | null;
  amount: number;
  date: string;
}

export interface MosaicMonth {
  total: number;
  /** Principales con gasto, de mayor a menor. */
  roots: { id: string; amount: number; items: MosaicItem[] }[];
  /** id de subcategoría → gastado. */
  subs: Record<string, number>;
}

/**
 * Lo gastado por categoría en cada mes. Mismo criterio que los renglones del
 * presupuesto: consumos de tarjeta, cada cuota en el mes en que vence su
 * resumen. Acá las devoluciones restan, así el total es el de los resúmenes de
 * las tarjetas. Cada consumo va una sola vez, en su categoría principal.
 */
export function computeMosaicMonths({
  cards,
  expenses,
  categories,
  months,
}: {
  cards: Card[];
  expenses: Expense[];
  categories: Category[];
  months: string[];
}): Record<string, MosaicMonth> {
  const rootOf = rootIdMap(categories);
  const rootIds = [...rootCategories(categories).map((c) => c.id), NO_CATEGORY_ID];
  const parentOf = new Map([...rootOf].filter(([id, root]) => id !== root));
  // Sin categoría (o con una que ya no se ve): todo junto, para que el total cierre.
  const withCategory = expenses.map((e) =>
    e.category_id && rootOf.has(e.category_id) ? e : { ...e, category_id: NO_CATEGORY_ID }
  );
  const categoryOfExpense = new Map(withCategory.map((e) => [e.id, e.category_id!]));
  const spend = computeCategorySpend({
    categoryIds: rootIds,
    cards,
    expenses: withCategory,
    bills: [],
    payments: [],
    months: [],
    parentOf,
    includeRefunds: true,
  });

  const out: Record<string, MosaicMonth> = {};
  for (const month of months) {
    const subs: Record<string, number> = {};
    const roots = Object.entries(spend[month] ?? {})
      .map(([id, s]) => ({
        id,
        amount: s.inCards,
        items: s.items
          .map((it): MosaicItem => {
            const cat = categoryOfExpense.get(it.expenseId!)!;
            const sub = cat === id ? null : cat;
            if (sub) subs[sub] = (subs[sub] ?? 0) + it.amount;
            return {
              key: it.key,
              expenseId: it.expenseId!,
              name: it.name,
              detail: it.detail,
              categoryId: sub,
              amount: it.amount,
              date: it.date,
            };
          })
          .sort((a, b) => b.amount - a.amount || b.date.localeCompare(a.date)),
      }))
      .sort((a, b) => b.amount - a.amount);
    out[month] = { total: roots.reduce((s, r) => s + r.amount, 0), roots, subs };
  }
  return out;
}

/** Con menos que esto el bloque no tiene lugar para el nombre y el monto. */
const MIN_SHARE = 0.045;
const MAX_TILES = 9;

/** Las que entran como bloque; el resto va en la lista de abajo. */
export function splitTiles<T extends { amount: number }>(sorted: T[]): { tiles: T[]; rest: T[] } {
  // Una categoría con más devoluciones que gastos no tiene área: va a la lista.
  const positive = sorted.filter((r) => r.amount > 0);
  const total = positive.reduce((s, r) => s + r.amount, 0);
  const fits = positive.filter((r, i) => i < MAX_TILES && r.amount / total >= MIN_SHARE).length;
  // Gasto muy repartido: igual se muestran las más grandes.
  const count = Math.min(positive.length, Math.max(fits, 4));
  // El mínimo se mide contra lo que se dibuja: un bloque diminuto va a la lista.
  let n = count;
  let shown = sorted.slice(0, n).reduce((s, r) => s + r.amount, 0);
  while (n > 1 && sorted[n - 1].amount / shown < MIN_SHARE) shown -= sorted[--n].amount;
  return { tiles: sorted.slice(0, n), rest: sorted.slice(n) };
}

export interface TileRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Treemap "squarified": bloques lo más cuadrados posible, con el área
 * proporcional a cada valor. `values` de mayor a menor y todos positivos.
 */
export function squarify(values: number[], width: number, height: number): TileRect[] {
  const total = values.reduce((s, v) => s + v, 0);
  if (!(total > 0)) return [];
  const areas = values.map((v) => (v / total) * width * height);
  const out: TileRect[] = [];
  let [x, y, w, h] = [0, 0, width, height];

  /** La proporción del bloque más alargado de la fila (1 = cuadrado). */
  const worst = (row: number[], side: number) => {
    const thick = row.reduce((s, a) => s + a, 0) / side;
    return Math.max(...row.map((a) => Math.max((thick * thick) / a, a / (thick * thick))));
  };

  let i = 0;
  while (i < areas.length) {
    const side = Math.min(w, h);
    const row = [areas[i++]];
    while (i < areas.length && worst([...row, areas[i]], side) <= worst(row, side)) {
      row.push(areas[i++]);
    }
    const thick = row.reduce((s, a) => s + a, 0) / side;
    let offset = 0;
    for (const a of row) {
      const len = a / thick;
      out.push(
        w >= h
          ? { x, y: y + offset, w: thick, h: len }
          : { x: x + offset, y, w: len, h: thick }
      );
      offset += len;
    }
    if (w >= h) {
      x += thick;
      w -= thick;
    } else {
      y += thick;
      h -= thick;
    }
  }
  return out;
}
