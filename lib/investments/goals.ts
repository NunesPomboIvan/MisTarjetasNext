/**
 * lib/investments/goals.ts
 *
 * Objetivos de ahorro (migración 0035): una meta (ej. "Vacaciones",
 * $2.000.000) con una o varias inversiones asignadas. El progreso es la
 * suma de esas inversiones, pasadas a la moneda del objetivo con el TC
 * general de Inversiones.
 */
import type { Currency, Investment, SavingsGoal } from "@/lib/supabase/database.types";
import { convertAmount } from "@/lib/budget/movements";

type GoalLike = Pick<SavingsGoal, "id" | "target_amount" | "currency" | "target_date">;
type InvestmentLike = Pick<Investment, "id" | "amount" | "currency"> & { goal_id?: string | null };

const round2 = (n: number) => Math.round(n * 100) / 100;

export interface GoalContribution {
  id: string;
  /** Lo que aporta, en la moneda del objetivo. null si falta el TC. */
  amount: number | null;
  /** Porcentaje del progreso (0–100). null si falta el TC. */
  share: number | null;
}

export interface GoalProgress {
  /** Lo juntado, en la moneda del objetivo (sólo lo que se pudo pasar). */
  progress: number;
  /** Hay inversiones en otra moneda y no hay TC: el total queda incompleto. */
  partial: boolean;
  /** Porcentaje real (puede pasar de 100). */
  rawPct: number;
  /** Para la barra: tope 100. */
  pct: number;
  complete: boolean;
  /** Lo que falta (0 si se llegó). */
  left: number;
  /** Lo que se pasó de la meta. */
  over: number;
  /** Con fecha y sin vencer: meses que quedan (mínimo 1). */
  monthsLeft: number | null;
  /** "Separá $X por mes para llegar". */
  monthly: number | null;
  /** La fecha ya pasó y no se llegó. */
  expired: boolean;
  contributions: GoalContribution[];
}

/** Meses de hoy a la fecha meta (mínimo 1 si todavía no pasó). */
export function monthsUntil(today: string, date: string): number {
  const [ty, tm] = today.split("-").map(Number);
  const [dy, dm] = date.split("-").map(Number);
  return Math.max(1, (dy - ty) * 12 + (dm - tm));
}

/** Las inversiones de un objetivo. */
export function goalInvestments<T extends InvestmentLike>(goalId: string, investments: T[]): T[] {
  return investments.filter((i) => i.goal_id === goalId);
}

/**
 * Progreso de un objetivo. `today` = "YYYY-MM-DD". `rate` = TC general
 * (ARS por 1 USD); sin TC, las inversiones en otra moneda no se suman.
 */
export function goalProgress(
  goal: GoalLike,
  investments: InvestmentLike[],
  rate: number | null,
  today: string
): GoalProgress {
  const own = goalInvestments(goal.id, investments);
  const target = Number(goal.target_amount);
  const converted = own.map((i) => ({
    id: i.id,
    amount: convertAmount(Number(i.amount), i.currency, goal.currency, rate),
  }));
  const progress = round2(converted.reduce((s, c) => s + (c.amount ?? 0), 0));
  const partial = converted.some((c) => c.amount == null);
  const rawPct = target > 0 ? (progress / target) * 100 : 0;
  const complete = progress >= target;
  const left = Math.max(0, round2(target - progress));
  const over = Math.max(0, round2(progress - target));

  const expired = goal.target_date != null && goal.target_date < today && !complete;
  const monthsLeft =
    goal.target_date != null && goal.target_date >= today && !complete
      ? monthsUntil(today, goal.target_date)
      : null;
  const monthly = monthsLeft != null ? round2(left / monthsLeft) : null;

  return {
    progress,
    partial,
    rawPct,
    pct: Math.min(100, Math.max(0, rawPct)),
    complete,
    left,
    over,
    monthsLeft,
    monthly,
    expired,
    contributions: converted.map((c) => ({
      id: c.id,
      amount: c.amount == null ? null : round2(c.amount),
      share: c.amount == null ? null : progress > 0 ? (c.amount / progress) * 100 : 0,
    })),
  };
}

/** Al borrar un objetivo, sus inversiones quedan sin objetivo. */
export function detachGoal<T extends { goal_id?: string | null }>(investments: T[], goalId: string): T[] {
  return investments.map((i) => (i.goal_id === goalId ? { ...i, goal_id: null } : i));
}

/**
 * Aporte a una inversión desde un lugar del dinero disponible: suma a la
 * inversión (en su moneda) y sale del lugar (en la moneda del lugar, con el
 * TC general si son distintas).
 */
export function contribution({
  investment,
  amount,
  fundCurrency,
  rate,
}: {
  investment: Pick<Investment, "amount" | "currency">;
  /** Lo aportado, en la moneda de la inversión. */
  amount: number;
  fundCurrency: Currency;
  rate: number | null;
}): { ok: true; investmentAmount: number; movementAmount: number } | { ok: false; error: string } {
  if (!Number.isFinite(amount) || !(amount > 0)) return { ok: false, error: "El monto tiene que ser mayor a 0" };
  const fromFund = convertAmount(amount, investment.currency, fundCurrency, rate);
  if (fromFund == null) return { ok: false, error: "Cargá el tipo de cambio para pasar el monto" };
  return {
    ok: true,
    investmentAmount: round2(Number(investment.amount) + amount),
    movementAmount: round2(fromFund),
  };
}
