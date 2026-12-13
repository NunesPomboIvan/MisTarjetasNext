import { describe, expect, it } from "vitest";
import { computeBudget } from "@/lib/budget/calculate";
import { openingBalance, realBalance } from "@/lib/budget/funds";

const funds = [
  { id: "macro", currency: "ARS" as const },
  { id: "efectivo", currency: "ARS" as const },
  { id: "dolares", currency: "USD" as const },
];

// Cada mes sobra lo que entra menos lo que sale, más con lo que arranca.
const flow: Record<string, number> = { "2026-11": 100, "2026-12": -50, "2027-01": 30 };
const remainderOf = (m: string, opening: number) => opening + (flow[m] ?? 0);

describe("realBalance", () => {
  it("suma los saldos del mes en pesos (los dólares con el TC)", () => {
    const balances = [
      { fund_id: "macro", month: "2026-12", amount: 1000 },
      { fund_id: "dolares", month: "2026-12", amount: 10 },
      { fund_id: "macro", month: "2027-01", amount: 999 },
    ];
    expect(realBalance("2026-12", funds, balances, 1500)).toBe(16000);
  });

  it("null si el mes no tiene saldos", () => {
    expect(realBalance("2026-12", funds, [], 1500)).toBeNull();
  });

  it("los lugares fuera del mes (plazo fijo, ahorro) no se suman", () => {
    const withSavings = [...funds, { id: "plazo", currency: "ARS" as const, in_budget: false }];
    const balances = [
      { fund_id: "macro", month: "2026-12", amount: 1000 },
      { fund_id: "plazo", month: "2026-12", amount: 5000 },
    ];
    expect(realBalance("2026-12", withSavings, balances, 1)).toBe(1000);
    // Un mes con saldo sólo en el plazo fijo no cuenta como saldo cargado.
    expect(realBalance("2026-11", withSavings, [{ fund_id: "plazo", month: "2026-11", amount: 1 }], 1)).toBeNull();
  });

  it("ignora saldos de cuentas que no están (otro titular o borradas)", () => {
    expect(realBalance("2026-12", funds, [{ fund_id: "otra", month: "2026-12", amount: 5 }], 1)).toBeNull();
  });
});

describe("openingBalance", () => {
  const rateOf = () => 1000;

  it("sin saldos cargados nunca: 0", () => {
    expect(openingBalance({ month: "2026-12", funds, balances: [], rateOf, remainderOf })).toEqual({
      amount: 0,
      source: "none",
      carried: null,
    });
  });

  it("el mes con saldos usa los reales", () => {
    const balances = [{ fund_id: "macro", month: "2026-11", amount: 500 }];
    expect(openingBalance({ month: "2026-11", funds, balances, rateOf, remainderOf })).toEqual({
      amount: 500,
      source: "real",
      carried: null,
    });
  });

  it("el mes siguiente arranca con lo que sobró, y así en cadena", () => {
    const balances = [{ fund_id: "macro", month: "2026-11", amount: 500 }];
    // Noviembre: 500 + 100 = 600 → diciembre arranca con 600.
    expect(openingBalance({ month: "2026-12", funds, balances, rateOf, remainderOf })).toMatchObject({
      amount: 600,
      source: "carry",
    });
    // Diciembre: 600 − 50 = 550 → enero arranca con 550.
    expect(openingBalance({ month: "2027-01", funds, balances, rateOf, remainderOf }).amount).toBe(550);
  });

  it("lo que sobra nunca pasa en negativo", () => {
    const balances = [{ fund_id: "macro", month: "2026-12", amount: 20 }];
    // Diciembre: 20 − 50 < 0 → enero arranca en 0.
    expect(openingBalance({ month: "2027-01", funds, balances, rateOf, remainderOf }).amount).toBe(0);
  });

  it("si el mes tiene saldos reales, reemplazan al calculado (que queda para comparar)", () => {
    const balances = [
      { fund_id: "macro", month: "2026-11", amount: 500 },
      { fund_id: "efectivo", month: "2026-12", amount: 580 },
    ];
    expect(openingBalance({ month: "2026-12", funds, balances, rateOf, remainderOf })).toEqual({
      amount: 580,
      source: "real",
      carried: 600,
    });
    // Y enero sigue desde el real de diciembre: 580 − 50 = 530.
    expect(openingBalance({ month: "2027-01", funds, balances, rateOf, remainderOf }).amount).toBe(530);
  });

  it("meses anteriores al primer saldo: 0", () => {
    const balances = [{ fund_id: "macro", month: "2026-12", amount: 500 }];
    expect(openingBalance({ month: "2026-11", funds, balances, rateOf, remainderOf }).source).toBe("none");
  });
});

describe("computeBudget con dinero al inicio", () => {
  it("el dinero disponible se suma al disponible y a lo que sobra", () => {
    const s = computeBudget({
      lines: [],
      monthValues: new Map(),
      credits: [],
      cardsLoans: 300,
      rate: 1000,
      opening: 1000,
    });
    expect(s.opening).toBe(1000);
    expect(s.available).toBe(700);
    expect(s.remainder).toBe(700);
    expect(s.investmentTotal).toBe(700);
  });
});
