import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { summarizeRecurring } from "@/lib/expenses/recurring";

const card = { close_date: "2026-04-23", due_date: "2026-05-10" };
const expense = {
  expense_date: "2026-01-05",
  installments: 1,
  installment_amount: 200,
  recurring: true,
  currency: "ARS",
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-04-10T15:00:00Z"));
});
afterEach(() => vi.useRealTimers());

describe("summarizeRecurring", () => {
  it("lista desde el primer mes hasta el actual", () => {
    const s = summarizeRecurring(card, { ...expense, installment_amounts: { "0": 100, "1": 150 } });
    expect(s.currentIndex).toBe(3);
    expect(s.months.map((m) => [m.key, m.amount])).toEqual([
      ["2026-01", 100],
      ["2026-02", 150],
      ["2026-03", 200],
      ["2026-04", 200],
    ]);
    expect(s).toMatchObject({ currentAmount: 200, currentArs: 200, nextChange: null });
  });

  it("muestra el vigente y el cambio programado para más adelante", () => {
    const own = { "0": 100, "1": 100, "2": 100, "3": 100, "4": 100 };
    const s = summarizeRecurring(card, { ...expense, installment_amounts: own });
    expect(s.currentAmount).toBe(100);
    expect(s.nextChange).toMatchObject({ key: "2026-06", amount: 200 });
  });

  it("un mes eliminado no suma al total", () => {
    const s = summarizeRecurring(card, { ...expense, excluded_installments: [3] });
    expect(s.months[3].excluded).toBe(true);
    expect(s.currentArs).toBe(0);
  });

  it("si todavía no empezó no suma, y pasa los dólares a pesos cuando sí", () => {
    const later = summarizeRecurring(card, { ...expense, expense_date: "2026-06-05" });
    expect(later).toMatchObject({ currentIndex: -2, currentAmount: 200, currentArs: 0 });
    const usd = summarizeRecurring(card, { ...expense, currency: "USD", exchange_rate: 1000 });
    expect(usd.currentArs).toBe(200000);
  });
});
