import { describe, expect, it } from "vitest";
import { computeBudget } from "@/lib/budget/calculate";
import { openingBalance } from "@/lib/budget/funds";
import {
  adjustmentFor,
  convertAmount,
  defaultDateFor,
  fundBalance,
  insufficientBalance,
  isDateKey,
  lastUsedFundId,
  lineDone,
  lineProgress,
  linkedMovement,
  matchesLink,
  movementKindLabel,
  signedAmount,
  withoutLinked,
  type MovementLike,
} from "@/lib/budget/movements";
import type { BudgetLine, FundMovement } from "@/lib/supabase/database.types";
import type { CategorySpendByMonth } from "@/lib/budget/categories";

let order = 0;
function line(
  id: string,
  kind: BudgetLine["kind"],
  amount: number,
  extra: Partial<BudgetLine> = {}
): BudgetLine {
  return {
    id,
    user_id: "u",
    name: id,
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

const mv = (
  fund_id: string,
  kind: MovementLike["kind"],
  amount: number,
  month = "2026-12",
  extra: Partial<MovementLike> = {}
): MovementLike => ({ fund_id, kind, amount, month, ...extra });

describe("saldo actual de un lugar", () => {
  const balances = [{ fund_id: "macro", month: "2026-12", amount: 100000 }];

  it("saldo de arranque + cobros − pagos − aportes ± ajustes del mes", () => {
    const movements = [
      mv("macro", "income", 50000),
      mv("macro", "payment", 30000),
      mv("macro", "investment", 20000),
      mv("macro", "adjustment", -1500),
      mv("macro", "adjustment", 500),
      // De otro lugar y de otro mes: no cuentan.
      mv("efectivo", "payment", 9999),
      mv("macro", "payment", 7777, "2027-01"),
    ];
    expect(fundBalance({ fundId: "macro", month: "2026-12", balances, movements })).toEqual({
      opening: 100000,
      source: "real",
      net: -1000,
      current: 99000,
    });
  });

  it("un mes sin saldo cargado arranca con cómo cerró el anterior", () => {
    const movements = [mv("macro", "payment", 30000), mv("macro", "income", 5000, "2027-01")];
    expect(fundBalance({ fundId: "macro", month: "2027-01", balances, movements })).toEqual({
      opening: 70000,
      source: "carry",
      net: 5000,
      current: 75000,
    });
  });

  it("sin saldos cargados arranca en 0 con los movimientos anteriores", () => {
    expect(fundBalance({ fundId: "mp", month: "2026-12", balances, movements: [] })).toEqual({
      opening: 0,
      source: "none",
      net: 0,
      current: 0,
    });
    const movements = [mv("mp", "income", 1000, "2026-11"), mv("mp", "payment", 200)];
    expect(fundBalance({ fundId: "mp", month: "2026-12", balances, movements }).current).toBe(800);
  });

  it("el signo de cada tipo", () => {
    expect(signedAmount({ kind: "income", amount: 10 })).toBe(10);
    expect(signedAmount({ kind: "payment", amount: 10 })).toBe(-10);
    expect(signedAmount({ kind: "investment", amount: 10 })).toBe(-10);
    expect(signedAmount({ kind: "adjustment", amount: -10 })).toBe(-10);
  });
});

describe("ajuste de saldo", () => {
  it("deja el saldo calculado igual al real", () => {
    const balances = [{ fund_id: "macro", month: "2026-12", amount: 100000 }];
    const movements = [mv("macro", "payment", 30000), mv("macro", "income", 1234.56)];
    const { current } = fundBalance({ fundId: "macro", month: "2026-12", balances, movements });
    const real = 65000;
    const adjustment = adjustmentFor(real, current);
    expect(adjustment).toBe(-6234.56);
    const after = fundBalance({
      fundId: "macro",
      month: "2026-12",
      balances,
      movements: [...movements, mv("macro", "adjustment", adjustment)],
    });
    expect(after.current).toBe(real);
    // Si ya coincide, no hace falta ajustar.
    expect(adjustmentFor(real, after.current)).toBe(0);
  });
});

describe("progreso de un renglón", () => {
  const ars = { macro: "ARS" as const, efectivo: "ARS" as const, dolares: "USD" as const };
  const expensas = line("expensas", "expense", 220000);
  const sueldo = line("sueldo", "income", 1000000);

  it("pago parcial y completo de un gasto", () => {
    const partial = [mv("macro", "payment", 100000, "2026-12", { line_id: "expensas" })];
    const done1 = lineDone({ line: expensas, month: "2026-12", movements: partial, fundCurrency: ars, rate: null });
    expect(lineProgress(220000, done1)).toMatchObject({ done: 100000, left: 120000, complete: false });

    const full = [...partial, mv("efectivo", "payment", 120000, "2026-12", { line_id: "expensas" })];
    const done2 = lineDone({ line: expensas, month: "2026-12", movements: full, fundCurrency: ars, rate: null });
    expect(lineProgress(220000, done2)).toMatchObject({ done: 220000, left: 0, over: 0, complete: true, ratio: 1 });
  });

  it("sólo cuentan los pagos del renglón en ese mes", () => {
    const movements = [
      mv("macro", "payment", 1000, "2026-11", { line_id: "expensas" }),
      mv("macro", "payment", 2000, "2026-12", { line_id: "otro" }),
      mv("macro", "income", 3000, "2026-12", { line_id: "expensas" }),
    ];
    expect(lineDone({ line: expensas, month: "2026-12", movements, fundCurrency: ars, rate: null })).toBe(0);
  });

  it("cobro parcial, completo y de más de un ingreso", () => {
    const cobros = (...amounts: number[]) =>
      amounts.map((a) => mv("macro", "income", a, "2026-12", { line_id: "sueldo" }));
    const done = (ms: MovementLike[]) =>
      lineDone({ line: sueldo, month: "2026-12", movements: ms, fundCurrency: ars, rate: null });

    // Sueldo en dos partes.
    expect(lineProgress(1000000, done(cobros(600000)))).toMatchObject({ left: 400000, complete: false });
    expect(lineProgress(1000000, done(cobros(600000, 400000)))).toMatchObject({ left: 0, over: 0, complete: true });
    expect(lineProgress(1000000, done(cobros(600000, 450000)))).toMatchObject({
      left: 0,
      over: 50000,
      complete: true,
    });
    // Los pagos no cuentan como cobros.
    expect(done([mv("macro", "payment", 1, "2026-12", { line_id: "sueldo" })])).toBe(0);
  });

  it("pago y cobro de renglones en USD desde un lugar en ARS (TC del mes)", () => {
    const usdLine = line("usd-personales", "allocation", 400, { currency: "USD" });
    const usdIncome = line("honorarios", "income", 1000, { currency: "USD" });
    const movements = [
      mv("macro", "payment", 300000, "2026-12", { line_id: "usd-personales" }),
      mv("dolares", "payment", 100, "2026-12", { line_id: "usd-personales" }),
      mv("macro", "income", 750000, "2026-12", { line_id: "honorarios" }),
    ];
    const paid = lineDone({ line: usdLine, month: "2026-12", movements, fundCurrency: ars, rate: 1500 });
    expect(paid).toBe(300);
    expect(lineProgress(400, paid)).toMatchObject({ done: 300, left: 100 });
    const cobrado = lineDone({ line: usdIncome, month: "2026-12", movements, fundCurrency: ars, rate: 1500 });
    expect(cobrado).toBe(500);
    // Un renglón en pesos pagado desde un lugar en dólares.
    const alquiler = line("alquiler", "expense", 600000);
    const fromUsd = [mv("dolares", "payment", 200, "2026-12", { line_id: "alquiler" })];
    expect(lineDone({ line: alquiler, month: "2026-12", movements: fromUsd, fundCurrency: ars, rate: 1500 })).toBe(
      300000
    );
    // Sin TC no se puede pasar: queda afuera.
    expect(lineDone({ line: usdLine, month: "2026-12", movements, fundCurrency: ars, rate: null })).toBe(100);
  });

  it("convertAmount", () => {
    expect(convertAmount(10, "USD", "ARS", 1500)).toBe(15000);
    expect(convertAmount(15000, "ARS", "USD", 1500)).toBe(10);
    expect(convertAmount(5, "ARS", "ARS", null)).toBe(5);
    expect(convertAmount(5, "ARS", "USD", null)).toBeNull();
  });
});

describe("el Disponible no cambia al registrar pagos o cobros", () => {
  const comida = line("comida", "expense", 600000, { category_id: "cat-comida" });
  const base = {
    lines: [line("sueldo2", "income", 2000000), line("expensas2", "expense", 220000), comida],
    monthValues: new Map<string, number>(),
    credits: [],
    rate: 1500,
    cardsLoans: 10000,
    categorySpend: {
      "cat-comida": {
        inCards: 10000,
        items: [{ key: "k", type: "card" as const, name: "x", detail: "", amount: 10000, date: "2026-12-01" }],
        planned: [],
      },
    },
  };

  it("renglón común: pagar las expensas no cambia nada del presupuesto", () => {
    const before = computeBudget(base);
    const after = computeBudget({ ...base, paidByLine: { expensas2: 220000, sueldo2: 2000000 } });
    expect(after.available).toBe(before.available);
    expect(after.remainder).toBe(before.remainder);
    expect(after.expenses.find((r) => r.line.id === "expensas2")!.amount).toBe(220000);
  });

  it("renglón con envelope: lo pagado suma a gastado, lo que resta del disponible queda igual", () => {
    const before = computeBudget(base);
    const after = computeBudget({ ...base, paidByLine: { comida: 50000 } });
    const row = after.expenses.find((r) => r.line.id === "comida")!;
    expect(row.envelope).toMatchObject({ budget: 600000, cardSpent: 10000, paid: 50000, spent: 60000, remaining: 540000 });
    // budget − gastado con tarjeta.
    expect(row.amount).toBe(590000);
    expect(after.available).toBe(before.available);
    expect(after.available).toBe(2000000 - 220000 - 590000 - 10000);
  });
});

describe("vencimientos y créditos vinculados", () => {
  const base = { fund_id: "macro", kind: "payment" as const, amount: 1, month: "2026-12" };
  const rows: (Partial<FundMovement> & { id: string })[] = [
    { ...base, id: "luz", bill_id: "luz", bill_month: "2026-12" },
    { ...base, id: "luz-nov", bill_id: "luz", bill_month: "2026-11" },
    { ...base, id: "visa", card_id: "visa", card_period_key: "2026-12" },
    { ...base, id: "cuota", loan_installment_id: "cuota-3" },
    { ...base, id: "credito", kind: "income", credit_id: "juan", credit_month: null },
    { ...base, id: "alquiler", kind: "income", credit_id: "alquiler", credit_month: "2026-12" },
  ];
  const ids = (rs: { id: string }[]) => rs.map((r) => r.id);

  it("desmarcar un servicio borra sólo el movimiento de ese mes", () => {
    expect(ids(withoutLinked(rows, { type: "bill", billId: "luz", month: "2026-12" }))).not.toContain("luz");
    expect(ids(withoutLinked(rows, { type: "bill", billId: "luz", month: "2026-12" }))).toContain("luz-nov");
  });

  it("desmarcar una tarjeta o una cuota borra su movimiento", () => {
    expect(ids(withoutLinked(rows, { type: "card", cardId: "visa", periodKey: "2026-12" }))).not.toContain("visa");
    expect(ids(withoutLinked(rows, { type: "loan", installmentId: "cuota-3" }))).toEqual(
      ids(rows).filter((id) => id !== "cuota")
    );
  });

  it("desmarcar un crédito (único o de un mes) borra su movimiento", () => {
    expect(ids(withoutLinked(rows, { type: "credit", creditId: "juan", month: null }))).not.toContain("credito");
    const left = withoutLinked(rows, { type: "credit", creditId: "alquiler", month: "2026-12" });
    expect(ids(left)).not.toContain("alquiler");
    expect(left).toHaveLength(rows.length - 1);
    // Otro mes del mismo crédito mensual no coincide.
    expect(matchesLink(rows[5], { type: "credit", creditId: "alquiler", month: "2027-01" })).toBe(false);
  });

  it("arma el movimiento con la fecha de pago y el monto pasado a la moneda del lugar", () => {
    const r = linkedMovement({
      fundId: "macro",
      fundCurrency: "ARS",
      date: "2026-12-10",
      kind: "payment",
      amount: 50,
      currency: "USD",
      rate: 1500,
      link: { type: "bill", billId: "netflix", month: "2026-12" },
    });
    expect(r).toEqual({
      ok: true,
      row: {
        fund_id: "macro",
        date: "2026-12-10",
        month: "2026-12",
        kind: "payment",
        amount: 75000,
        bill_id: "netflix",
        bill_month: "2026-12",
      },
    });
    expect(
      linkedMovement({
        fundId: "macro",
        fundCurrency: "ARS",
        date: "2026-12-10",
        kind: "payment",
        amount: 50,
        currency: "USD",
        rate: null,
        link: { type: "loan", installmentId: "x" },
      }).ok
    ).toBe(false);
  });
});

describe("un lugar fuera del mes", () => {
  it("sus movimientos y su saldo no afectan el disponible", () => {
    const funds = [
      { id: "macro", currency: "ARS" as const },
      { id: "plazo", currency: "ARS" as const, in_budget: false },
    ];
    const balances = [
      { fund_id: "macro", month: "2026-12", amount: 1000 },
      { fund_id: "plazo", month: "2026-12", amount: 50000 },
    ];
    const opening = openingBalance({
      month: "2026-12",
      funds,
      balances,
      rateOf: () => 1,
      remainderOf: (_, o) => o,
    });
    expect(opening.amount).toBe(1000);
    const movements = [mv("plazo", "income", 2500)];
    // El plazo fijo tiene su saldo con movimientos…
    expect(fundBalance({ fundId: "plazo", month: "2026-12", balances, movements }).current).toBe(52500);
    // …pero el disponible del mes sigue igual.
    const s = computeBudget({
      lines: [line("s3", "income", 100)],
      monthValues: new Map(),
      credits: [],
      cardsLoans: 0,
      rate: 1,
      opening: opening.amount,
    });
    expect(s.available).toBe(1100);
  });
});

describe("helpers", () => {
  it("isDateKey", () => {
    expect(isDateKey("2026-12-14")).toBe(true);
    expect(isDateKey("2026-02-30")).toBe(false);
    expect(isDateKey("14/12/2026")).toBe(false);
  });

  it("fecha por defecto según el mes que se ve", () => {
    expect(defaultDateFor("2026-12", "2026-12-14")).toBe("2026-12-14");
    expect(defaultDateFor("2026-11", "2026-12-14")).toBe("2026-11-30");
    expect(defaultDateFor("2027-01", "2026-12-14")).toBe("2027-01-01");
  });

  it("último lugar usado", () => {
    const ms = [
      { fund_id: "a", created_at: "2026-12-01T10:00:00Z", kind: "payment" as const },
      { fund_id: "b", created_at: "2026-12-03T10:00:00Z", kind: "income" as const },
      { fund_id: "c", created_at: "2026-12-02T10:00:00Z", kind: "payment" as const },
    ];
    expect(lastUsedFundId(ms)).toBe("b");
    expect(lastUsedFundId(ms, ["payment"])).toBe("c");
    expect(lastUsedFundId([])).toBeNull();
  });
});

describe("gastos desde un lugar (el + → Gasto)", () => {
  const comida = line("comida-g", "expense", 600000, { category_id: "cat-comida" });
  const sueldo = line("sueldo-g", "income", 2000000);
  const card = 109815.72;
  const balances = [
    { fund_id: "mp", month: "2026-12", amount: 300000 },
    { fund_id: "cash", month: "2026-12", amount: 50000 },
  ];
  const fundCurrency = { mp: "ARS", cash: "ARS" } as const;
  const base = {
    lines: [sueldo, comida],
    monthValues: new Map<string, number>(),
    credits: [],
    rate: 1500,
    cardsLoans: card,
    categorySpend: {
      "cat-comida": {
        inCards: card,
        items: [{ key: "k", type: "card" as const, name: "Super", detail: "", amount: card, date: "2026-12-01" }],
        planned: [],
      },
    },
  };
  /** Presupuesto con los movimientos del mes pasados a cada renglón. */
  function budgetWith(movements: MovementLike[], params: Omit<typeof base, "categorySpend"> & { categorySpend: CategorySpendByMonth[string] } = base) {
    const paidByLine = Object.fromEntries(
      params.lines.map((l) => [
        l.id,
        lineDone({ line: l, month: "2026-12", movements, fundCurrency, rate: params.rate }),
      ])
    );
    return computeBudget({ ...params, paidByLine });
  }
  const balanceOf = (fundId: string, movements: MovementLike[]) =>
    fundBalance({ fundId, month: "2026-12", balances, movements }).current;
  const gasto = (fund: string, amount: number, lineId = "comida-g") =>
    mv(fund, "payment", amount, "2026-12", { line_id: lineId, date: "2026-12-14" });

  it("Comida con Mercado Pago: baja el lugar, el renglón muestra lo que queda y el Disponible no cambia", () => {
    const before = budgetWith([]);
    const movements = [gasto("mp", 20000)];
    const after = budgetWith(movements);
    expect(balanceOf("mp", movements)).toBe(280000);
    const row = after.expenses.find((r) => r.line.id === "comida-g")!;
    expect(row.shown).toBe(470184.28);
    expect(row.envelope).toMatchObject({ cardSpent: card, paid: 20000, spent: card + 20000 });
    expect(after.available).toBe(before.available);
  });

  it("el mismo gasto con Efectivo baja sólo el saldo de Efectivo", () => {
    const movements = [gasto("cash", 20000)];
    expect(balanceOf("cash", movements)).toBe(30000);
    expect(balanceOf("mp", movements)).toBe(300000);
    expect(budgetWith(movements).expenses.find((r) => r.line.id === "comida-g")!.shown).toBe(470184.28);
  });

  it("borrar el gasto deja todo como antes", () => {
    const before = budgetWith([]);
    const g = { ...gasto("mp", 20000), id: "g1" };
    const deleted = [g].filter((m) => m.id !== "g1");
    const after = budgetWith(deleted);
    expect(after.available).toBe(before.available);
    expect(after.expenses.map((r) => r.shown)).toEqual(before.expenses.map((r) => r.shown));
    expect(balanceOf("mp", deleted)).toBe(300000);
    // Sin el gasto, el renglón muestra presupuestado − tarjeta.
    expect(before.expenses.find((r) => r.line.id === "comida-g")!.shown).toBe(490184.28);
  });

  it("si te pasás, el renglón muestra $0 y el exceso resta del Disponible", () => {
    const salidas = line("salidas-g", "expense", 60000);
    const params = { ...base, lines: [sueldo, salidas], cardsLoans: 0, categorySpend: {} };
    const before = budgetWith([], params);
    const after = budgetWith([gasto("mp", 75000, "salidas-g")], params);
    const row = after.expenses.find((r) => r.line.id === "salidas-g")!;
    expect(row.shown).toBe(0);
    expect(row.amount).toBe(75000);
    expect(before.available - after.available).toBe(15000);
  });

  it("con categorías: tarjeta + lugares más allá de lo presupuestado también resta el exceso", () => {
    const before = budgetWith([]);
    // 600.000 − 109.815,72 = 490.184,28 reservado; gastar 500.000 desde un lugar se pasa 9.815,72.
    const after = budgetWith([gasto("mp", 500000)]);
    expect(after.expenses.find((r) => r.line.id === "comida-g")!.shown).toBe(0);
    expect(Math.round((before.available - after.available) * 100) / 100).toBe(9815.72);
  });

  it("monto mayor al saldo: no se guarda", () => {
    expect(
      insufficientBalance({ fundId: "mp", date: "2026-12-14", amount: 300000.01, balances, movements: [] })
    ).toEqual({ available: 300000 });
    expect(
      insufficientBalance({ fundId: "mp", date: "2026-12-14", amount: 300000, balances, movements: [] })
    ).toBeNull();
  });

  it("al editar, el propio monto no cuenta como ya descontado", () => {
    const movements = [{ ...gasto("mp", 250000), id: "g1" }];
    // Sin excluirlo, sólo quedan 50.000.
    expect(
      insufficientBalance({ fundId: "mp", date: "2026-12-14", amount: 260000, balances, movements })
    ).toEqual({ available: 50000 });
    expect(
      insufficientBalance({ fundId: "mp", date: "2026-12-14", amount: 260000, balances, movements, excludeId: "g1" })
    ).toBeNull();
  });

  it("un consumo con tarjeta no cambia el saldo de ningún lugar", () => {
    // El consumo sólo está en categorySpend / cardsLoans: ningún movimiento.
    const s = budgetWith([]);
    expect(s.cardsLoans).toBe(card);
    expect(balanceOf("mp", [])).toBe(300000);
    expect(balanceOf("cash", [])).toBe(50000);
  });

  it("Ahorro e inversiones sigue mostrando lo planificado", () => {
    const usd = line("usd-g", "allocation", 1000, { currency: "USD", is_investment: true });
    const params = { ...base, lines: [sueldo, usd] };
    const before = budgetWith([], params);
    const after = budgetWith([gasto("mp", 150000, "usd-g")], params);
    expect(after.allocations[0].shown).toBe(1000);
    expect(after.available).toBe(before.available);
  });

  it("nombres en el historial de un lugar", () => {
    expect(movementKindLabel("payment", "expense")).toBe("Gasto");
    expect(movementKindLabel("payment", "allocation")).toBe("Aporte");
    expect(movementKindLabel("payment", null)).toBe("Pago");
    expect(movementKindLabel("income", "income")).toBe("Ingreso");
  });
});
