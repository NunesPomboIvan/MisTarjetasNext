import { describe, expect, it } from "vitest";
import { contribution, detachGoal, goalProgress, monthsUntil } from "@/lib/investments/goals";
import { fundBalance } from "@/lib/budget/movements";

const goal = (extra: Partial<{ currency: "ARS" | "USD"; target_amount: number; target_date: string | null }> = {}) => ({
  id: "vacaciones",
  target_amount: 2000000,
  currency: "ARS" as const,
  target_date: null,
  ...extra,
});

const inv = (id: string, amount: number, currency: "ARS" | "USD" = "ARS", goal_id: string | null = "vacaciones") => ({
  id,
  amount,
  currency,
  goal_id,
});

const TODAY = "2026-12-14";

describe("goalProgress", () => {
  it("con una inversión", () => {
    const p = goalProgress(goal(), [inv("pf", 1200000)], null, TODAY);
    expect(p).toMatchObject({ progress: 1200000, pct: 60, left: 800000, complete: false, partial: false });
  });

  it("con varias inversiones (sólo las del objetivo)", () => {
    const p = goalProgress(
      goal(),
      [inv("pf", 1200000), inv("fci", 300000), inv("otra", 999999, "ARS", "auto"), inv("suelta", 5, "ARS", null)],
      null,
      TODAY
    );
    expect(p.progress).toBe(1500000);
    expect(p.contributions).toEqual([
      { id: "pf", amount: 1200000, share: 80 },
      { id: "fci", amount: 300000, share: 20 },
    ]);
  });

  it("monedas mezcladas con TC: pasa todo a la moneda del objetivo", () => {
    const p = goalProgress(goal(), [inv("pf", 1000000), inv("usd", 500, "USD")], 1500, TODAY);
    expect(p).toMatchObject({ progress: 1750000, partial: false });
    const usdGoal = goalProgress(goal({ currency: "USD", target_amount: 2000 }), [inv("pf", 1500000), inv("usd", 500, "USD")], 1500, TODAY);
    expect(usdGoal).toMatchObject({ progress: 1500, pct: 75 });
  });

  it("monedas mezcladas sin TC: suma lo que puede y avisa", () => {
    const p = goalProgress(goal(), [inv("pf", 1000000), inv("usd", 500, "USD")], null, TODAY);
    expect(p).toMatchObject({ progress: 1000000, partial: true });
    expect(p.contributions[1]).toEqual({ id: "usd", amount: null, share: null });
  });

  it("meta superada: tope visual 100 y cuánto se pasó", () => {
    const p = goalProgress(goal(), [inv("pf", 2300000)], null, TODAY);
    expect(p).toMatchObject({ complete: true, pct: 100, over: 300000, left: 0, monthly: null, expired: false });
    expect(p.rawPct).toBeCloseTo(115);
  });

  it("con fecha: meses que quedan y cuánto separar por mes", () => {
    const p = goalProgress(goal({ target_date: "2027-06-30" }), [inv("pf", 800000)], null, TODAY);
    expect(p).toMatchObject({ monthsLeft: 6, monthly: 200000, expired: false });
    // El mismo mes cuenta como uno.
    expect(goalProgress(goal({ target_date: "2026-12-31" }), [], null, TODAY).monthsLeft).toBe(1);
  });

  it("fecha vencida sin llegar", () => {
    const p = goalProgress(goal({ target_date: "2026-11-30" }), [inv("pf", 1500000)], null, TODAY);
    expect(p).toMatchObject({ expired: true, left: 500000, monthsLeft: null, monthly: null });
    // Vencida pero cumplida: no está vencida.
    expect(goalProgress(goal({ target_date: "2026-11-30" }), [inv("pf", 2000000)], null, TODAY).expired).toBe(false);
  });

  it("monthsUntil", () => {
    expect(monthsUntil("2026-12-14", "2027-12-01")).toBe(12);
    expect(monthsUntil("2026-12-14", "2026-12-20")).toBe(1);
  });
});

describe("borrar un objetivo", () => {
  it("deja sus inversiones sin objetivo", () => {
    const rows = [inv("pf", 1), inv("otra", 2, "ARS", "auto"), inv("suelta", 3, "ARS", null)];
    expect(detachGoal(rows, "vacaciones").map((r) => r.goal_id)).toEqual([null, "auto", null]);
  });
});

describe("aporte a una inversión", () => {
  it("suma a la inversión y descuenta del lugar", () => {
    const r = contribution({ investment: { amount: 1000000, currency: "ARS" }, amount: 250000, fundCurrency: "ARS", rate: null });
    expect(r).toEqual({ ok: true, investmentAmount: 1250000, movementAmount: 250000 });
    if (!r.ok) throw new Error();
    const balances = [{ fund_id: "macro", month: "2026-12", amount: 400000 }];
    const after = fundBalance({
      fundId: "macro",
      month: "2026-12",
      balances,
      movements: [{ fund_id: "macro", month: "2026-12", kind: "investment", amount: r.movementAmount }],
    });
    expect(after.current).toBe(150000);
  });

  it("dólares comprados con pesos: el lugar descuenta en pesos con el TC", () => {
    const r = contribution({ investment: { amount: 1000, currency: "USD" }, amount: 100, fundCurrency: "ARS", rate: 1500 });
    expect(r).toEqual({ ok: true, investmentAmount: 1100, movementAmount: 150000 });
    expect(contribution({ investment: { amount: 1000, currency: "USD" }, amount: 100, fundCurrency: "ARS", rate: null }).ok).toBe(false);
    expect(contribution({ investment: { amount: 1, currency: "ARS" }, amount: 0, fundCurrency: "ARS", rate: null }).ok).toBe(false);
  });
});
