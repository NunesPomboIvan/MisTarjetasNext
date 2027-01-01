import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { computeMosaicMonths, NO_CATEGORY_ID, splitTiles, squarify } from "@/lib/category-mosaic";
import type { Card, Category, Expense } from "@/lib/supabase/database.types";

const card = {
  id: "c1", name: "Visa", bank: "Galicia", close_date: "2026-01-23", due_date: "2026-01-10",
} as unknown as Card;
const cat = (id: string, parent_id: string | null = null) =>
  ({ id, name: id, emoji: "•", parent_id }) as unknown as Category;
const expense = (id: string, category_id: string | null, amount: number, installments = 1) =>
  ({
    id, category_id, card_id: "c1", description: id, expense_date: "2026-03-10", currency: "ARS",
    total_amount: amount * installments, installment_amount: amount, installments, recurring: false,
  }) as unknown as Expense;

describe("computeMosaicMonths", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-04-05T15:00:00Z"));
  });
  afterEach(() => vi.useRealTimers());

  const run = (expenses: Expense[]) =>
    computeMosaicMonths({
      cards: [card],
      expenses,
      categories: [cat("auto"), cat("nafta", "auto"), cat("super")],
      months: ["2026-04", "2026-05"],
    });

  it("suma la subcategoría en su principal una sola vez", () => {
    const m = run([expense("a", "auto", 100), expense("b", "nafta", 300), expense("c", "super", 50)])["2026-04"];
    expect(m.total).toBe(450);
    expect(m.roots.map((r) => [r.id, r.amount])).toEqual([["auto", 400], ["super", 50]]);
    expect(m.subs).toEqual({ nafta: 300 });
    expect(m.roots[0].items.map((i) => [i.expenseId, i.categoryId])).toEqual([["b", "nafta"], ["a", null]]);
  });

  it("junta los consumos sin categoría (o con una que ya no existe)", () => {
    const m = run([expense("a", null, 10), expense("b", "borrada", 20)])["2026-04"];
    expect(m.roots).toHaveLength(1);
    expect(m.roots[0]).toMatchObject({ id: NO_CATEGORY_ID, amount: 30 });
  });

  it("resta las devoluciones", () => {
    const m = run([expense("a", "super", 100), expense("dev", "super", -30)])["2026-04"];
    expect(m.total).toBe(70);
    expect(m.roots[0].items).toHaveLength(2);
  });

  it("reparte las cuotas en el mes en que vence cada una", () => {
    const r = run([expense("tv", "super", 100, 3)]);
    expect(r["2026-04"].total).toBe(100);
    expect(r["2026-05"].total).toBe(100);
  });
});

describe("splitTiles", () => {
  it("deja afuera los bloques sin lugar para el texto", () => {
    const { tiles, rest } = splitTiles([500, 300, 190, 10].map((amount) => ({ amount })));
    expect(tiles).toHaveLength(3);
    expect(rest).toEqual([{ amount: 10 }]);
  });
  it("una categoría en negativo va a la lista, aunque sea la única", () => {
    expect(splitTiles([{ amount: 100 }, { amount: -20 }])).toEqual({ tiles: [{ amount: 100 }], rest: [{ amount: -20 }] });
    expect(splitTiles([{ amount: -20 }])).toEqual({ tiles: [], rest: [{ amount: -20 }] });
  });
  it("sin gastos no hay bloques", () => {
    expect(splitTiles([])).toEqual({ tiles: [], rest: [] });
  });
});

describe("squarify", () => {
  it("cubre todo el tablero con áreas proporcionales y sin salirse", () => {
    const values = [412, 237, 199, 164, 121, 86, 65];
    const rects = squarify(values, 358, 440);
    const total = values.reduce((s, v) => s + v, 0);
    rects.forEach((r, i) => {
      expect(r.w * r.h).toBeCloseTo((values[i] / total) * 358 * 440, 3);
      expect(r.x + r.w).toBeLessThanOrEqual(358.001);
      expect(r.y + r.h).toBeLessThanOrEqual(440.001);
    });
  });
  it("sin valores no dibuja nada", () => expect(squarify([], 358, 440)).toEqual([]));
});
