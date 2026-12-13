/**
 * lib/budget/funds.ts
 *
 * Dinero disponible del presupuesto: dónde está la plata al empezar el mes
 * (bancos, billeteras, efectivo) y cómo pasa de un mes al siguiente.
 *
 * - Un mes con saldos cargados arranca con esos saldos (reales).
 * - Un mes sin saldos arranca con lo que sobró del anterior: lo que queda
 *   después de gastos y destinos (nunca negativo).
 * - Antes del primer mes con saldos cargados no hay dinero disponible (0).
 * - Los lugares marcados como fuera del mes (in_budget = false: un plazo
 *   fijo, un ahorro) no cuentan para nada de esto: sólo se muestra su saldo.
 */
import { shiftMonthKey } from "@/lib/vencimientos";
import type { BudgetFund, BudgetFundBalance, Currency } from "@/lib/supabase/database.types";

export type FundKind = "bank" | "wallet" | "cash";

export const FUND_KINDS: { value: FundKind; label: string }[] = [
  { value: "bank", label: "Banco" },
  { value: "wallet", label: "Billetera virtual" },
  { value: "cash", label: "Efectivo" },
];

export interface OpeningBalance {
  /** Total en pesos con el que arranca el mes. */
  amount: number;
  /**
   * real: saldos cargados en el mes. carry: lo que sobró del mes anterior.
   * none: todavía no se cargó dinero disponible en ningún mes anterior.
   */
  source: "real" | "carry" | "none";
  /**
   * Lo que sobró del mes anterior, aunque el mes tenga saldos reales (para
   * mostrar la diferencia). null si no hay mes anterior con dinero.
   */
  carried: number | null;
}

/** El lugar cuenta para el disponible del mes (sin la migración 0030, todos). */
export const countsForMonth = (f: Pick<BudgetFund, "in_budget">) => f.in_budget !== false;

const toArs = (amount: number, currency: Currency, rate: number | null) =>
  currency === "USD" ? amount * (rate ?? 0) : amount;

/** Total real cargado en el mes (en pesos), o null si no hay ningún saldo. */
export function realBalance(
  month: string,
  funds: Pick<BudgetFund, "id" | "currency" | "in_budget">[],
  balances: Pick<BudgetFundBalance, "fund_id" | "month" | "amount">[],
  rate: number | null
): number | null {
  const byId = new Map(funds.filter(countsForMonth).map((f) => [f.id, f]));
  const rows = balances.filter((b) => b.month === month && byId.has(b.fund_id));
  if (rows.length === 0) return null;
  return rows.reduce((s, b) => s + toArs(Number(b.amount), byId.get(b.fund_id)!.currency, rate), 0);
}

/**
 * Con cuánto arranca `month`. `remainderOf(m, opening)` es lo que sobra en el
 * mes m (después de gastos y destinos) si arranca con `opening`.
 */
export function openingBalance({
  month,
  funds,
  balances,
  rateOf,
  remainderOf,
}: {
  month: string;
  funds: Pick<BudgetFund, "id" | "currency" | "in_budget">[];
  balances: Pick<BudgetFundBalance, "fund_id" | "month" | "amount">[];
  rateOf: (month: string) => number | null;
  remainderOf: (month: string, opening: number) => number;
}): OpeningBalance {
  const fundIds = new Set(funds.filter(countsForMonth).map((f) => f.id));
  const months = [...new Set(balances.filter((b) => fundIds.has(b.fund_id)).map((b) => b.month))]
    .filter((m) => m <= month)
    .sort();
  if (months.length === 0) return { amount: 0, source: "none", carried: null };

  // Desde el primer mes con saldos hasta el anterior a `month`: cada mes
  // arranca con sus saldos reales o con lo que sobró del anterior.
  let opening = 0;
  let carried: number | null = null;
  for (let m = months[0]; m < month; m = shiftMonthKey(m, 1)) {
    const real = realBalance(m, funds, balances, rateOf(m));
    opening = real ?? carried ?? 0;
    carried = Math.max(remainderOf(m, opening), 0);
  }

  const real = realBalance(month, funds, balances, rateOf(month));
  if (real != null) return { amount: real, source: "real", carried };
  return { amount: carried ?? 0, source: "carry", carried };
}
