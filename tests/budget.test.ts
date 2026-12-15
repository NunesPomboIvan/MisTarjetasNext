import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { computeBudget, isMonthKey } from "@/lib/budget/calculate";
import { computeCategorySpend } from "@/lib/budget/categories";
import { matchBillExpenses } from "@/lib/bills";
import {
  applyBudgetLinesPatch,
  applyBudgetPatch,
  creditInputToBudgetCredits,
  isTempId,
  newTempId,
  type BudgetData,
} from "@/lib/budget/optimistic";
import type { Bill, BudgetLine, Card, Expense } from "@/lib/supabase/database.types";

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

describe("cambios optimistas", () => {
  const base: BudgetData = {
    lines: [
      line("Sueldo", "income", 1000),
      line("Expensas", "expense", 200),
    ],
    values: [{ line_id: "Expensas", month: "2027-01", amount: 250 }],
    rateByMonth: { "2027-01": 1500 },
    credits: [],
  };

  it("month: upsert del monto del mes", () => {
    const a = applyBudgetPatch(base, {
      type: "amount",
      lineId: "Expensas",
      month: "2027-01",
      amount: 300,
      scope: "month",
    });
    expect(a.values).toEqual([{ line_id: "Expensas", month: "2027-01", amount: 300 }]);
    const b = applyBudgetPatch(a, {
      type: "amount",
      lineId: "Sueldo",
      month: "2027-02",
      amount: 1200,
      scope: "month",
    });
    expect(b.values).toHaveLength(2);
    // No muta lo del servidor.
    expect(base.values[0].amount).toBe(250);
  });

  it("fixed: cambia el fijo y borra el monto del mes", () => {
    const a = applyBudgetPatch(base, {
      type: "amount",
      lineId: "Expensas",
      month: "2027-01",
      amount: 280,
      scope: "fixed",
    });
    expect(a.lines.find((l) => l.id === "Expensas")!.default_amount).toBe(280);
    expect(a.values).toEqual([]);
  });

  it("borrar el monto del mes vuelve al fijo", () => {
    const a = applyBudgetPatch(base, {
      type: "amount",
      lineId: "Expensas",
      month: "2027-01",
      amount: null,
      scope: "month",
    });
    expect(a.values).toEqual([]);
    expect(a.lines.find((l) => l.id === "Expensas")!.default_amount).toBe(200);
  });

  it("los totales se recalculan con el patch aplicado", () => {
    const calc = (d: BudgetData) =>
      computeBudget({
        lines: d.lines,
        monthValues: new Map(
          d.values.filter((v) => v.month === "2027-01").map((v) => [v.line_id, v.amount])
        ),
        credits: [],
        cardsLoans: 0,
        rate: d.rateByMonth["2027-01"] ?? null,
      }).available;
    expect(calc(base)).toBe(750);
    const a = applyBudgetPatch(base, {
      type: "amount",
      lineId: "Expensas",
      month: "2027-01",
      amount: 100,
      scope: "month",
    });
    expect(calc(a)).toBe(900);
  });

  it("TC del mes: se pone y se saca", () => {
    const a = applyBudgetPatch(base, { type: "rate", month: "2027-02", rate: 1600 });
    expect(a.rateByMonth).toEqual({ "2027-01": 1500, "2027-02": 1600 });
    const b = applyBudgetPatch(a, { type: "rate", month: "2027-01", rate: null });
    expect(b.rateByMonth).toEqual({ "2027-02": 1600 });
  });

  it("alta nueva: renglón temporal con su monto del mes", () => {
    const tempId = newTempId();
    const a = applyBudgetPatch(base, {
      type: "entry",
      tempId,
      name: "Aguinaldo",
      kind: "income",
      currency: "ARS",
      amount: 500,
      month: "2027-06",
      scope: "month",
    });
    const added = a.lines.find((l) => l.id === tempId)!;
    expect(isTempId(added.id)).toBe(true);
    expect(added.default_amount).toBe(0);
    expect(added.sort_order).toBeGreaterThan(Math.max(...base.lines.map((l) => l.sort_order)));
    expect(a.values).toContainEqual({ line_id: tempId, month: "2027-06", amount: 500 });
  });

  it("alta fija: monto fijo sin valor del mes", () => {
    const a = applyBudgetPatch(base, {
      type: "entry",
      tempId: "tmp-x",
      name: "Seguro",
      kind: "expense",
      currency: "ARS",
      amount: 80,
      month: "2027-01",
      scope: "fixed",
    });
    expect(a.lines.find((l) => l.id === "tmp-x")!.default_amount).toBe(80);
    expect(a.values).toEqual(base.values);
  });

  it("alta con un nombre existente se carga en ese renglón (y reemplaza al temporal cuando vuelve)", () => {
    const patch = {
      type: "entry",
      tempId: "tmp-y",
      name: "  sueldo ",
      kind: "income",
      currency: "ARS",
      amount: 1300,
      month: "2027-01",
      scope: "month",
    } as const;
    const a = applyBudgetPatch(base, patch);
    expect(a.lines).toHaveLength(2);
    expect(a.values).toContainEqual({ line_id: "Sueldo", month: "2027-01", amount: 1300 });

    // El refresh trajo el renglón real "Aguinaldo": el patch no lo duplica.
    const server: BudgetData = {
      ...base,
      lines: [...base.lines, line("Aguinaldo", "income", 0)],
      values: [...base.values, { line_id: "Aguinaldo", month: "2027-06", amount: 500 }],
    };
    const b = applyBudgetPatch(server, { ...patch, name: "Aguinaldo", month: "2027-06", amount: 500 });
    expect(b.lines.filter((l) => l.name === "Aguinaldo")).toHaveLength(1);
    expect(b.values.filter((v) => v.line_id === "Aguinaldo")).toHaveLength(1);
  });

  it("crédito nuevo en cuotas: un cobro por mes y no se duplica al volver", () => {
    const items = creditInputToBudgetCredits(
      { debtor: " Ana ", description: "Pasajes", amount: 100, currency: "ARS", month: "2027-01", installments: 3 },
      "2030-01"
    );
    expect(items.map((c) => [c.month, c.detail])).toEqual([
      ["2027-01", "Pasajes · 1/3"],
      ["2027-02", "Pasajes · 2/3"],
      ["2027-03", "Pasajes · 3/3"],
    ]);
    const a = applyBudgetPatch(base, { type: "credits", items });
    expect(a.credits).toHaveLength(3);
    const again = applyBudgetPatch(a, { type: "credits", items });
    expect(again.credits).toHaveLength(3);
  });

  it("deuda sin fecha no suma a ningún mes; mensual llega hasta el tope", () => {
    expect(
      creditInputToBudgetCredits(
        { debtor: "Ana", description: "", amount: 1, currency: "ARS", month: "2027-01", kind: "debt", undated: true },
        "2030-01"
      )
    ).toEqual([]);
    const monthly = creditInputToBudgetCredits(
      { debtor: "Ana", description: "", amount: 1, currency: "ARS", month: "2027-01", recurring: true },
      "2027-04"
    );
    expect(monthly.map((c) => c.month)).toEqual(["2027-01", "2027-02", "2027-03", "2027-04"]);
    expect(monthly[0].detail).toBe("Mensual");
  });
});

describe("editor de renglones optimista", () => {
  const lines = [line("A", "expense", 1), line("B", "expense", 2), line("C", "income", 3)];
  const input = { name: "D", kind: "allocation" as const, currency: "USD" as const, default_amount: 5, is_investment: true };

  it("crea, edita, borra y reordena", () => {
    const created = applyBudgetLinesPatch(lines, { type: "create", tempId: "tmp-d", input });
    expect(created.at(-1)).toMatchObject({ id: "tmp-d", name: "D", is_investment: true });
    // Ya volvió del servidor: no duplica.
    const server = [...lines, line("D", "allocation", 5)];
    expect(applyBudgetLinesPatch(server, { type: "create", tempId: "tmp-d", input })).toHaveLength(4);

    const updated = applyBudgetLinesPatch(lines, {
      type: "update",
      id: "A",
      input: { ...input, name: "A2", kind: "expense" },
    });
    expect(updated[0]).toMatchObject({ name: "A2", default_amount: 5, is_investment: false });

    expect(applyBudgetLinesPatch(lines, { type: "delete", id: "B" }).map((l) => l.id)).toEqual(["A", "C"]);
    expect(
      applyBudgetLinesPatch(lines, { type: "reorder", ids: ["B", "A", "C"] }).map((l) => l.id)
    ).toEqual(["B", "A", "C"]);
  });
});

const spendOf = (amount: number) => ({
  inCards: amount,
  items: [{ key: `k${amount}`, type: "card" as const, name: "x", detail: "", amount, date: "2026-03-01" }],
  planned: [],
});

describe("renglón conectado a una categoría", () => {
  const comida = line("Comida", "expense", 600000, { category_id: "cat-comida" });
  const servicios = line("Servicios", "expense", 0, { category_id: "cat-serv" });
  const base = {
    lines: [line("Sueldo", "income", 2000000), comida, servicios],
    monthValues: new Map<string, number>(),
    credits: [],
    rate: 1500,
  };

  it("lo gastado con tarjeta resta del renglón sin contarse dos veces", () => {
    const s = computeBudget({
      ...base,
      // Los $10.000 de comida ya están dentro de Tarjetas y préstamos.
      cardsLoans: 10000,
      categorySpend: { "cat-comida": spendOf(10000) },
    });
    const row = s.expenses.find((r) => r.line.id === "Comida")!;
    expect(row.envelope).toEqual({ budget: 600000, spent: 10000, cardSpent: 10000, paid: 0, remaining: 590000, planned: 0 });
    expect(row.amount).toBe(590000);
    // Sueldo − (590.000 que quedan + 10.000 en tarjetas) = 2.000.000 − 600.000.
    expect(s.available).toBe(1400000);
  });

  it("si te pasás, el renglón no resta nada más (ya está en tarjetas)", () => {
    const s = computeBudget({
      ...base,
      cardsLoans: 700000,
      categorySpend: { "cat-comida": spendOf(700000) },
    });
    const row = s.expenses.find((r) => r.line.id === "Comida")!;
    expect(row.envelope!.remaining).toBe(-100000);
    expect(row.amount).toBe(0);
    expect(s.available).toBe(1300000);
  });

  it("los vencimientos previstos no suman al gastado", () => {
    const s = computeBudget({
      ...base,
      cardsLoans: 0,
      categorySpend: {
        "cat-serv": {
          inCards: 0,
          items: [],
          planned: [{ key: "bill:x", type: "bill", name: "Gas", detail: "", amount: 85000, date: "2026-03-10" }],
        },
      },
    });
    const row = s.expenses.find((r) => r.line.id === "Servicios")!;
    expect(row.amount).toBe(0);
    expect(row.envelope).toEqual({ budget: 0, spent: 0, cardSpent: 0, paid: 0, remaining: 0, planned: 85000 });
    expect(s.available).toBe(2000000 - 600000);
  });

  it("un renglón con varias categorías suma todas, sin repetir un consumo", () => {
    const hogar = line("Hogar", "expense", 300000, { category_ids: ["cat-serv", "cat-exp"] });
    const shared = spendOf(50000).items[0];
    const s = computeBudget({
      ...base,
      lines: [line("Sueldo", "income", 2000000), hogar],
      cardsLoans: 0,
      categorySpend: {
        "cat-serv": { inCards: 50000, items: [shared], planned: [] },
        // El mismo consumo (ej. subcategoría que también suma a la madre).
        "cat-exp": { inCards: 70000, items: [shared, spendOf(20000).items[0]], planned: [] },
      },
    });
    const row = s.expenses.find((r) => r.line.id === "Hogar")!;
    expect(row.envelope).toEqual({ budget: 300000, spent: 70000, cardSpent: 70000, paid: 0, remaining: 230000, planned: 0 });
  });
});

describe("computeCategorySpend", () => {
  // La ventana de períodos de las tarjetas va desde hoy.
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 2, 15, 12));
  });
  afterEach(() => vi.useRealTimers());

  // Cierra el 23, vence el 5 del mes siguiente.
  const card = {
    id: "visa",
    name: "Visa",
    bank: "B",
    last_four: "1",
    type: "visa",
    color: null,
    close_date: "2026-01-23",
    due_date: "2026-01-05",
    date_overrides: null,
  } as unknown as Card;
  const expense = (p: Partial<Expense>) =>
    ({
      id: "e",
      card_id: "visa",
      category_id: "cat-comida",
      installments: 1,
      installment_amount: 10000,
      installment_amounts: null,
      recurring: false,
      expense_date: "2026-03-10",
      currency: "ARS",
      exchange_rate: null,
      excluded_installments: [],
      next_period: null,
      ...p,
    }) as unknown as Expense;
  const bill = (p: Partial<Bill>) =>
    ({
      id: "b",
      user_id: "u",
      name: "Luz",
      amount: 30000,
      currency: "ARS",
      due_day: 10,
      month: "2026-01",
      recurring: true,
      end_month: null,
      card_id: null,
      category_id: "cat-serv",
      created_at: "",
      ...p,
    }) as Bill;

  it("los consumos de tarjeta cuentan en el mes en que vence el resumen", () => {
    const out = computeCategorySpend({
      categoryIds: ["cat-comida"],
      cards: [card],
      expenses: [expense({}), expense({ id: "otra", category_id: "cat-otra" })],
      bills: [],
      payments: [],
      months: [],
    });
    // Compra 10/03 → cierra 23/03 → vence 05/04.
    expect(out["2026-04"]["cat-comida"].inCards).toBe(10000);
    expect(out["2026-04"]["cat-comida"].planned).toEqual([]);
    expect(out["2026-03"]?.["cat-comida"]).toBeUndefined();
  });

  it("vencimientos previstos: en efectivo en su mes, con tarjeta cuando vence el resumen", () => {
    const out = computeCategorySpend({
      categoryIds: ["cat-serv"],
      cards: [card],
      expenses: [],
      bills: [bill({}), bill({ id: "gas", name: "Gas", amount: 20000, card_id: "visa" })],
      payments: [{ bill_id: "b", month: "2026-02", paid_date: "2026-02-09", amount: 32000 }],
      months: ["2026-03", "2026-04"],
    });
    const sum = (xs: { amount: number }[]) => xs.reduce((s, x) => s + x.amount, 0);
    // Nada suma al gastado: son previstos.
    expect(out["2026-03"]["cat-serv"].inCards).toBe(0);
    // Luz en efectivo: toma lo último pagado (32.000).
    expect(sum(out["2026-03"]["cat-serv"].planned)).toBe(32000);
    // Gas con tarjeta: vence 10/03 → resumen que vence 05/04 (más la luz de abril).
    expect(sum(out["2026-04"]["cat-serv"].planned)).toBe(32000 + 20000);
  });

  it("vencimiento con su consumo cargado: suma el consumo, sale de previsto", () => {
    const bills = [
      bill({ id: "tel", name: "Telecom Personal", amount: 40000, card_id: "visa" }),
      bill({ id: "gas", name: "Metrogas", amount: 20000, card_id: "visa" }),
    ];
    const expenses = [
      expense({ id: "c1", description: "Telecom Personal", category_id: "cat-serv", installment_amount: 41000, expense_date: "2026-03-08" }),
    ];
    const links = matchBillExpenses({ bills, payments: [], expenses, cards: [card], months: ["2026-03"] });
    expect(links.get("tel:2026-03")?.expenseId).toBe("c1");
    expect(links.has("gas:2026-03")).toBe(false);
    const out = computeCategorySpend({
      categoryIds: ["cat-serv"],
      cards: [card],
      expenses,
      bills,
      payments: [],
      months: ["2026-03"],
      links,
    });
    const april = out["2026-04"]["cat-serv"];
    // Sólo el consumo suma; Metrogas queda previsto y no suma.
    expect(april.inCards).toBe(41000);
    expect(april.planned.map((p) => p.name)).toEqual(["Metrogas"]);
  });

  it("con tarjeta y marcado como pagado sin consumo: no va a previsto", () => {
    const gas = bill({ id: "gas", name: "Metrogas", amount: 20000, card_id: "visa" });
    const out = computeCategorySpend({
      categoryIds: ["cat-serv"],
      cards: [card],
      expenses: [],
      bills: [gas],
      payments: [{ bill_id: "gas", month: "2026-03", paid_date: "2026-03-09", amount: 20000 }],
      months: ["2026-03", "2026-04"],
    });
    // Marzo pagado a mano: fuera. Abril sigue previsto (resumen que vence en mayo).
    expect(out["2026-04"]?.["cat-serv"]).toBeUndefined();
    expect(out["2026-05"]["cat-serv"].planned.map((p) => p.key)).toEqual(["bill:gas:2026-04"]);
  });

  it("sin tarjeta, pagado con una tarjeta (expense_id): no va a previsto", () => {
    const luz = bill({ id: "luz", name: "Luz" });
    const payments = [{ bill_id: "luz", month: "2026-03", paid_date: null, amount: 30000, expense_id: "c1" }];
    const expenses = [expense({ id: "c1", description: "Luz", category_id: "cat-serv", installment_amount: 30000, expense_date: "2026-03-12" })];
    const links = matchBillExpenses({ bills: [luz], payments, expenses, cards: [card], months: ["2026-03"] });
    const out = computeCategorySpend({
      categoryIds: ["cat-serv"],
      cards: [card],
      expenses,
      bills: [luz],
      payments,
      months: ["2026-03"],
      links,
    });
    expect(out["2026-03"]?.["cat-serv"]).toBeUndefined();
    // El consumo suma una vez, en el resumen que vence en abril.
    expect(out["2026-04"]["cat-serv"].inCards).toBe(30000);
    expect(out["2026-04"]["cat-serv"].planned).toEqual([]);
  });

  it("Metrogas pagado con otra tarjeta del mismo banco: una sola vez, en gastado", () => {
    const other = { ...card, id: "visa2" } as Card;
    const gas = bill({ id: "gas", name: "Metrogas", amount: 19772.71, due_day: 15, card_id: "visa" });
    const expenses = [
      expense({ id: "c1", card_id: "visa2", description: "Metrogas", category_id: "cat-serv", installment_amount: 19772.71, expense_date: "2026-03-15" }),
    ];
    const payments = [{ bill_id: "gas", month: "2026-03", paid_date: "2026-03-15", amount: 19772.71 }];
    const links = matchBillExpenses({ bills: [gas], payments, expenses, cards: [card, other], months: ["2026-03"] });
    expect(links.get("gas:2026-03")?.expenseId).toBe("c1");
    const out = computeCategorySpend({
      categoryIds: ["cat-serv"],
      cards: [card, other],
      expenses,
      bills: [gas],
      payments,
      months: ["2026-03"],
      links,
    });
    const april = out["2026-04"]["cat-serv"];
    expect(april.items.map((i) => i.name)).toEqual(["Metrogas"]);
    expect(april.planned).toEqual([]);
  });
});
