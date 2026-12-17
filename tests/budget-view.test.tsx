import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, renderHook, screen, within } from "@testing-library/react";
import { BudgetView, type BudgetMovement } from "@/components/budget/budget-view";
import { expenseStatus } from "@/lib/budget/calculate";
import { availableNow } from "@/lib/budget/movements";
import { useSavingsCardPrefs } from "@/lib/budget/savings-card-prefs";
import type { BudgetFund, BudgetLine } from "@/lib/supabase/database.types";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
  usePathname: () => "/presupuesto",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/actions/budget", () => ({ addBudgetEntry: vi.fn(), setBudgetAmount: vi.fn(), setBudgetMonthRate: vi.fn() }));
vi.mock("@/actions/credits", () => ({ createCredit: vi.fn() }));
vi.mock("@/actions/funds", () => ({
  createFund: vi.fn(), deleteFund: vi.fn(), setFundBalances: vi.fn(), setFundInBudget: vi.fn(),
}));
vi.mock("@/actions/movements", () => ({
  adjustFundBalance: vi.fn(), createMovement: vi.fn(), deleteMovement: vi.fn(), updateMovement: vi.fn(),
}));

const line = (id: string, name: string, default_amount = 0) =>
  ({
    id, name, default_amount, user_id: "u", kind: "expense", currency: "ARS", is_investment: false,
    sort_order: 0, archived: false, category_id: null, category_ids: [], titular_id: "t1",
  }) as unknown as BudgetLine;
const mp = {
  id: "mp", user_id: "u", name: "Mercado Pago", kind: "wallet", currency: "ARS", in_budget: true, archived: false,
} as unknown as BudgetFund;
const pay = (id: string, line_id: string | null, amount: number, extra: Partial<BudgetMovement> = {}): BudgetMovement => ({
  id, fund_id: "mp", date: "2026-12-16", month: "2026-12", kind: "payment", amount, line_id, note: null,
  created_at: "2026-12-16T10:00:00Z", label: null, linked: false, bill: false, kindLabel: "Gasto", ...extra,
});
const balances = [{ fund_id: "mp", month: "2026-12", amount: 84097.85 }];

function view(lines: BudgetLine[], movements: BudgetMovement[], cards = 0) {
  return render(
    <BudgetView
      titularId="t1" initialMonth="2026-12" lines={lines} values={[]} credits={[]}
      cardsLoansByMonth={{ "2026-12": cards }} today="2026-12-17" rateByMonth={{}} globalRate={null}
      funds={[mp]} fundBalances={balances} movements={movements}
    />
  );
}
const rowOf = (name: string) => screen.getByText(name).closest("button, div")!.textContent!.replace(/\u00a0/g, " ");

describe("Presupuesto: gastado y disponible", () => {
  beforeEach(() => localStorage.clear());

  it("gasto desde Mercado Pago en un renglón sin presupuesto", () => {
    view([line("ivone", "Ivone"), line("os", "Obra Social")], [pay("1", "ivone", 80000)]);
    expect(rowOf("Dinero disponible")).toContain("4.097,85");
    expect(rowOf("Dinero disponible")).not.toContain("84.097,85");
    expect(rowOf("Mercado Pago")).toMatch(/Al inicio: \$ ?84\.097,85\$ ?4\.097,85/);
    expect(rowOf("Ivone")).toMatch(/Sin presupuesto\$ ?80\.000,00gastaste/);
    expect(rowOf("Obra Social")).toContain("Sin gastos este mes—");
    expect(rowOf("Gastaste en diciembre")).toContain("80.000,00");
  });

  it("con presupuesto: lo que queda, sin gastar y pasado", () => {
    view(
      [line("a", "Psicóloga", 50000), line("b", "Obra Social", 90000), line("c", "Comida", 10000)],
      [pay("1", "a", 30000), pay("2", "c", 12000)]
    );
    expect(rowOf("Psicóloga")).toMatch(/Gastaste \$ ?30\.000,00 de \$ ?50\.000,00\$ ?20\.000,00te quedan/);
    expect(rowOf("Obra Social")).toMatch(/Todavía no gastaste\$ ?90\.000,00te quedan/);
    expect(rowOf("Comida")).toMatch(/2\.000,00te pasaste/);
  });

  it("lo gastado suma tarjetas y servicios sin contar dos veces el resumen", () => {
    view([line("a", "Ivone")], [
      pay("1", "a", 1000),
      pay("2", null, 500, { linked: true, bill: true }),
      pay("3", null, 20000, { linked: true }),
    ], 20000);
    expect(rowOf("Gastaste en diciembre")).toContain("21.500,00");
  });

  it("al ajustar avisa que está al día y habilita con una diferencia de centavos", async () => {
    render(
      <BudgetView
        titularId="t1" initialMonth="2026-12" lines={[]} values={[]} credits={[]} cardsLoansByMonth={{}}
        today="2026-12-17" rateByMonth={{}} globalRate={null} funds={[mp]} fundBalances={balances}
        movements={[pay("1", null, 80000)]} initialAdjustFundId="mp"
      />
    );
    const dialog = within(await screen.findByRole("dialog"));
    expect(dialog.getByText(/Tu saldo ya está al día/)).toBeInTheDocument();
    expect(dialog.getByRole("button", { name: "Guardar ajuste" })).toBeDisabled();
    fireEvent.change(dialog.getByRole("textbox"), { target: { value: "4.097,86" } });
    expect(dialog.queryByText(/Tu saldo ya está al día/)).toBeNull();
    expect(dialog.getByRole("button", { name: "Guardar ajuste" })).toBeEnabled();
  });
});

describe("expenseStatus", () => {
  it("sin presupuesto ni gastos no muestra un restante", () => {
    expect(expenseStatus({ planned: 0, spent: 0 })).toEqual({ state: "empty", amount: 0 });
    expect(expenseStatus({ planned: 100, spent: 100 })).toEqual({ state: "left", amount: 0 });
  });
});

describe("availableNow", () => {
  const base = { month: "2026-12", balances, rate: 1000 };
  it("pasa dólares a pesos y deja afuera los lugares que no son para el mes", () => {
    expect(
      availableNow({
        ...base,
        funds: [mp, { ...mp, id: "usd", currency: "USD" }, { ...mp, id: "pf", in_budget: false }],
        balances: [...balances, { fund_id: "usd", month: "2026-12", amount: 10 }, { fund_id: "pf", month: "2026-12", amount: 999 }],
        movements: [],
        opening: { amount: 94097.85, source: "real" },
      })
    ).toBe(94097.85);
  });
  it("si arranca con el sobrante, le aplica los movimientos del mes", () => {
    expect(
      availableNow({
        ...base, month: "2027-01", funds: [mp],
        movements: [{ fund_id: "mp", month: "2027-01", kind: "payment", amount: 1000 }],
        opening: { amount: 4097.85, source: "carry" },
      })
    ).toBe(3097.85);
  });
});

describe("tarjeta de Ahorro por titular", () => {
  beforeEach(() => localStorage.clear());
  it("parte de lo que había y lo que cambia uno no afecta al otro", () => {
    localStorage.setItem("mt:savingsCardPrefs", JSON.stringify({ showInvestments: false, showSavings: true }));
    const a = renderHook(() => useSavingsCardPrefs("a"));
    const b = renderHook(() => useSavingsCardPrefs("b"));
    expect(b.result.current.prefs.showInvestments).toBe(false);
    act(() => a.result.current.setPref("showInvestments", true));
    expect(a.result.current.prefs.showInvestments).toBe(true);
    expect(b.result.current.prefs.showInvestments).toBe(false);
  });
});
