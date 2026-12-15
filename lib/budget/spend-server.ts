/**
 * lib/budget/spend-server.ts
 *
 * Datos para cargar un gasto (o aporte) desde un lugar del dinero
 * disponible en el "+": los renglones de gastos y de Ahorro e inversiones,
 * los lugares activos con lo necesario para calcular su saldo en cualquier
 * mes, los TC de cada mes y el último lugar usado. Sin las migraciones
 * 0029 / 0034, `funds` y `movements` vienen vacíos.
 */
import { createClient } from "@/lib/supabase/server";
import { resolveTitulares } from "@/lib/titulares/server";
import { forActiveTitular } from "@/lib/titulares/filter";
import { lastUsedFundId } from "@/lib/budget/movements";
import type { BudgetFund, BudgetLine, FundMovement } from "@/lib/supabase/database.types";

const PAGE_SIZE = 1000;

export type SpendLine = Pick<BudgetLine, "id" | "name" | "kind" | "currency">;
export type SpendFund = Pick<BudgetFund, "id" | "name" | "kind" | "currency">;
export type SpendMovement = Pick<FundMovement, "id" | "fund_id" | "month" | "kind" | "amount">;

export interface SpendData {
  lines: SpendLine[];
  funds: SpendFund[];
  balances: { fund_id: string; month: string; amount: number }[];
  movements: SpendMovement[];
  rateByMonth: Record<string, number>;
  globalRate: number | null;
  lastFundId: string | null;
}

export async function loadSpendData(globalRate: number | null): Promise<SpendData> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const empty: SpendData = {
    lines: [],
    funds: [],
    balances: [],
    movements: [],
    rateByMonth: {},
    globalRate,
    lastFundId: null,
  };
  if (!user) return empty;
  const userId = user.id;
  const { titulares, activeId } = await resolveTitulares();

  async function allMovements(): Promise<(SpendMovement & { created_at: string })[]> {
    const rows: (SpendMovement & { created_at: string })[] = [];
    for (let from = 0; ; from += PAGE_SIZE) {
      const { data, error } = await supabase
        .from("budget_fund_movements")
        .select("id, fund_id, month, kind, amount, created_at")
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .range(from, from + PAGE_SIZE - 1);
      if (error) return [];
      rows.push(...(data ?? []).map((m) => ({ ...m, amount: Number(m.amount) })));
      if (!data || data.length < PAGE_SIZE) return rows;
    }
  }

  const [{ data: lines }, { data: funds, error: fundsError }, { data: balances }, movements, { data: months }] =
    await Promise.all([
      supabase
        .from("budget_lines")
        .select("*")
        .eq("user_id", userId)
        .eq("archived", false)
        .in("kind", ["expense", "allocation"])
        .order("sort_order"),
      supabase
        .from("budget_funds")
        .select("*")
        .eq("user_id", userId)
        .eq("archived", false)
        .order("sort_order"),
      supabase.from("budget_fund_balances").select("fund_id, month, amount").eq("user_id", userId),
      allMovements(),
      supabase.from("budget_months").select("month, exchange_rate").eq("user_id", userId),
    ]);

  const ownLines = forActiveTitular((lines ?? []) as BudgetLine[], titulares, activeId);
  const ownFunds = fundsError ? [] : forActiveTitular((funds ?? []) as BudgetFund[], titulares, activeId);
  const fundIds = new Set(ownFunds.map((f) => f.id));
  const own = movements.filter((m) => fundIds.has(m.fund_id));

  const rateByMonth: Record<string, number> = {};
  for (const r of months ?? []) {
    if (r.exchange_rate != null) rateByMonth[r.month] = Number(r.exchange_rate);
  }

  return {
    lines: ownLines.map((l) => ({ id: l.id, name: l.name, kind: l.kind, currency: l.currency })),
    funds: ownFunds.map((f) => ({ id: f.id, name: f.name, kind: f.kind, currency: f.currency })),
    balances: (balances ?? [])
      .filter((b) => fundIds.has(b.fund_id))
      .map((b) => ({ ...b, amount: Number(b.amount) })),
    movements: own.map(({ id, fund_id, month, kind, amount }) => ({ id, fund_id, month, kind, amount })),
    rateByMonth,
    globalRate,
    lastFundId: lastUsedFundId(own, ["payment"]),
  };
}
