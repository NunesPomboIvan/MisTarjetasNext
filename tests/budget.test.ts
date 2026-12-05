import { describe, expect, it } from "vitest";
import { computeBudget, isMonthKey } from "@/lib/budget/calculate";
import type { BudgetLine } from "@/lib/supabase/database.types";

let order = 0;
function line(
  name: string,
  kind: BudgetLine["kind"],
  amount: number,
  extra: Partial<BudgetLine> = {}
): BudgetLine {
  return {
    id: name,
    user_id: "u",
    name,
    kind,
    currency: "ARS",
    default_amount: amount,
    is_investment: false,
    sort_order: order++,
    archived: false,
    created_at: "",
    ...extra,
  };
}

// Enero 2027 de la planilla original.
const lines = [
  line("Ingresos", "income", 6857163.18),
  line("Comida mensual", "expense", 0),
  line("Expensas", "expense", 220000),
  line("Combustible", "expense", 30000),
  line("Salidas", "expense", 0),
  line("Servicios", "expense", 159278.86),
  line("Comida laboral", "expense", 54400),
  line("USD - Inmueble", "allocation", 350, { currency: "USD" }),
  line("USD Personales", "allocation", 400, { currency: "USD", is_investment: true }),
];

describe("computeBudget", () => {
  it("reproduce la planilla de enero", () => {
    const s = computeBudget({
      lines,
      monthValues: new Map(),
      credits: [],
      cardsLoans: 4450151,
      rate: 1625,
    });
    expect(s.available).toBeCloseTo(1943333.32, 2);
    expect(s.remainder).toBeCloseTo(724583.32, 2);
    expect(s.remainderPct).toBeCloseTo(37.29, 2);
    expect(s.allocations[0].pct).toBeCloseTo(29.27, 2);
    expect(s.allocations[1].pct).toBeCloseTo(33.45, 2);
    expect(s.investmentTotal).toBeCloseTo(1374583.32, 2);
    expect(s.investmentUsd).toBeCloseTo(845.9, 2);
  });

  it("el monto del mes pisa al fijo y los créditos suman", () => {
    const s = computeBudget({
      lines,
      monthValues: new Map([["Comida mensual", 600000]]),
      credits: [
        { amount: 100000, currency: "ARS" },
        { amount: 100, currency: "USD" },
      ],
      cardsLoans: 4450151,
      rate: 1625,
    });
    expect(s.expenses[0].custom).toBe(true);
    expect(s.credits).toBe(262500);
    expect(s.available).toBeCloseTo(1943333.32 - 600000 + 262500, 2);
  });

  it("sin TC no hay total en dólares", () => {
    const s = computeBudget({
      lines,
      monthValues: new Map(),
      credits: [],
      cardsLoans: 0,
      rate: null,
    });
    expect(s.investmentUsd).toBeNull();
  });
});

describe("isMonthKey", () => {
  it("valida YYYY-MM", () => {
    expect(isMonthKey("2027-01")).toBe(true);
    expect(isMonthKey("2027-13")).toBe(false);
    expect(isMonthKey("2027-1")).toBe(false);
  });
});
