"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { resolveTitulares } from "@/lib/titulares/server";
import { forActiveTitular } from "@/lib/titulares/filter";
import { formatCurrency, formatDate, nowInArgentina } from "@/lib/utils";
import {
  adjustmentFor,
  fundBalance,
  insufficientBalance,
  isDateKey,
  lastUsedFundId,
  monthOfDate,
} from "@/lib/budget/movements";
import { ownFund } from "@/lib/budget/movements-server";
import type { BudgetFund, FundMovementKind } from "@/lib/supabase/database.types";

/**
 * Movimientos fechados del dinero disponible (migración 0034): pagos,
 * cobros, ajustes y aportes en cada lugar. No cambian el Disponible del
 * presupuesto (que es planificado): sólo el saldo de cada lugar y el
 * progreso de los renglones.
 */
export type MovementResult = { success: true; id?: string } | { success: false; error: string };

export interface MovementInput {
  fundId: string;
  /** "YYYY-MM-DD" */
  date: string;
  kind: FundMovementKind;
  /** En la moneda del lugar. > 0 (los ajustes pueden ser negativos). */
  amount: number;
  lineId?: string | null;
  investmentId?: string | null;
  note?: string | null;
}

const MISSING_0034 =
  "Falta aplicar la migración 0034_movimientos_dinero.sql en Supabase.";

async function getUserClient() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return { supabase, userId: user?.id ?? null };
}

function done(error: { message: string } | null, id?: string): MovementResult {
  if (error) {
    if (/budget_fund_movements/.test(error.message)) return { success: false, error: MISSING_0034 };
    return { success: false, error: error.message };
  }
  revalidatePath("/presupuesto", "layout");
  revalidatePath("/inversiones");
  return { success: true, id };
}

const KINDS: FundMovementKind[] = ["payment", "income", "adjustment", "investment"];

function validate(input: Pick<MovementInput, "date" | "kind" | "amount" | "note">): string | null {
  if (!KINDS.includes(input.kind)) return "Tipo inválido";
  if (!isDateKey(input.date)) return "Fecha inválida";
  if (!Number.isFinite(input.amount)) return "Monto inválido";
  if (input.kind === "adjustment" ? input.amount === 0 : !(input.amount > 0)) {
    return "El monto tiene que ser mayor a 0";
  }
  if (input.note && input.note.length > 120) return "Nota: máximo 120 caracteres";
  return null;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Gasto o aporte de un renglón cargado desde un lugar: no puede superar el
 * saldo del lugar en el mes del gasto. Al editar, el propio movimiento no
 * cuenta. Los pagos de Vencimientos no pasan por acá.
 */
async function checkBalance(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
  { fundId, date, amount, excludeId }: { fundId: string; date: string; amount: number; excludeId?: string }
): Promise<string | null> {
  const [{ data: fund }, { data: balances }, { data: movements, error }] = await Promise.all([
    supabase.from("budget_funds").select("name, currency").eq("id", fundId).eq("user_id", userId).maybeSingle(),
    supabase.from("budget_fund_balances").select("fund_id, month, amount").eq("fund_id", fundId).eq("user_id", userId),
    supabase
      .from("budget_fund_movements")
      .select("id, fund_id, month, kind, amount")
      .eq("fund_id", fundId)
      .eq("user_id", userId),
  ]);
  if (error) return /budget_fund_movements/.test(error.message) ? MISSING_0034 : error.message;
  if (!fund) return "Lugar inválido";
  const short = insufficientBalance({
    fundId,
    date,
    amount: round2(amount),
    balances: (balances ?? []).map((b) => ({ ...b, amount: Number(b.amount) })),
    movements: (movements ?? []).map((m) => ({ ...m, amount: Number(m.amount) })),
    excludeId,
  });
  return short ? `En ${fund.name} tenés ${formatCurrency(short.available, fund.currency)}` : null;
}

export async function createMovement(input: MovementInput): Promise<MovementResult> {
  const invalid = validate(input);
  if (invalid) return { success: false, error: invalid };
  const { supabase, userId } = await getUserClient();
  if (!userId) return { success: false, error: "No autenticado" };
  if (!(await ownFund(supabase, userId, input.fundId))) return { success: false, error: "Lugar inválido" };

  if (input.lineId) {
    const { data: line } = await supabase
      .from("budget_lines")
      .select("id")
      .eq("id", input.lineId)
      .eq("user_id", userId)
      .maybeSingle();
    if (!line) return { success: false, error: "Renglón inválido" };
    if (input.kind === "payment") {
      const short = await checkBalance(supabase, userId, input);
      if (short) return { success: false, error: short };
    }
  }

  const { data, error } = await supabase
    .from("budget_fund_movements")
    .insert({
      user_id: userId,
      fund_id: input.fundId,
      date: input.date,
      month: monthOfDate(input.date),
      kind: input.kind,
      amount: round2(input.amount),
      line_id: input.lineId ?? null,
      investment_id: input.investmentId ?? null,
      note: input.note?.trim() || null,
    })
    .select("id")
    .single();
  return done(error, data?.id);
}

/** Cambia lugar, fecha, monto o nota (el tipo y los vínculos quedan). */
export async function updateMovement(
  id: string,
  input: Pick<MovementInput, "fundId" | "date" | "amount" | "note">
): Promise<MovementResult> {
  const { supabase, userId } = await getUserClient();
  if (!userId) return { success: false, error: "No autenticado" };
  const { data: current } = await supabase
    .from("budget_fund_movements")
    .select("kind, line_id, bill_id, card_id, loan_installment_id, credit_id")
    .eq("id", id)
    .eq("user_id", userId)
    .maybeSingle();
  if (!current) return { success: false, error: "Movimiento no encontrado" };
  const invalid = validate({ ...input, kind: current.kind });
  if (invalid) return { success: false, error: invalid };
  if (!(await ownFund(supabase, userId, input.fundId))) return { success: false, error: "Lugar inválido" };
  const linked = Boolean(current.bill_id || current.card_id || current.loan_installment_id || current.credit_id);
  if (current.kind === "payment" && current.line_id && !linked) {
    const short = await checkBalance(supabase, userId, { ...input, excludeId: id });
    if (short) return { success: false, error: short };
  }

  const { error } = await supabase
    .from("budget_fund_movements")
    .update({
      fund_id: input.fundId,
      date: input.date,
      month: monthOfDate(input.date),
      amount: round2(input.amount),
      note: input.note?.trim() || null,
    })
    .eq("id", id)
    .eq("user_id", userId);
  return done(error);
}

export async function deleteMovement(id: string): Promise<MovementResult> {
  const { supabase, userId } = await getUserClient();
  if (!userId) return { success: false, error: "No autenticado" };
  const { error } = await supabase
    .from("budget_fund_movements")
    .delete()
    .eq("id", id)
    .eq("user_id", userId);
  return done(error);
}

/**
 * Ajuste de saldo: el usuario carga lo que tiene hoy en el lugar y se guarda
 * un ajuste (real − saldo calculado) con fecha de hoy.
 */
export async function adjustFundBalance(fundId: string, real: number): Promise<MovementResult> {
  if (!Number.isFinite(real)) return { success: false, error: "Monto inválido" };
  const { supabase, userId } = await getUserClient();
  if (!userId) return { success: false, error: "No autenticado" };
  if (!(await ownFund(supabase, userId, fundId))) return { success: false, error: "Lugar inválido" };

  const today = formatDate(nowInArgentina(), "yyyy-MM-dd");
  const [{ data: balances }, { data: movements, error: movError }] = await Promise.all([
    supabase.from("budget_fund_balances").select("fund_id, month, amount").eq("fund_id", fundId).eq("user_id", userId),
    supabase
      .from("budget_fund_movements")
      .select("fund_id, month, kind, amount")
      .eq("fund_id", fundId)
      .eq("user_id", userId),
  ]);
  if (movError) return done(movError);

  const { current } = fundBalance({
    fundId,
    month: monthOfDate(today),
    balances: (balances ?? []).map((b) => ({ ...b, amount: Number(b.amount) })),
    movements: (movements ?? []).map((m) => ({ ...m, amount: Number(m.amount) })),
  });
  const adjustment = adjustmentFor(real, current);
  if (adjustment === 0) return done(null);

  const { data, error } = await supabase
    .from("budget_fund_movements")
    .insert({
      user_id: userId,
      fund_id: fundId,
      date: today,
      month: monthOfDate(today),
      kind: "adjustment",
      amount: adjustment,
    })
    .select("id")
    .single();
  return done(error, data?.id);
}

export interface MovementFundOption {
  id: string;
  name: string;
  kind: BudgetFund["kind"];
  currency: BudgetFund["currency"];
  /** false = fuera del mes (ej. un plazo fijo). */
  in_budget?: boolean;
}

/**
 * Lugares del titular activo para "¿Desde dónde pagaste?" y el último usado.
 * Sin las migraciones 0029 / 0034: lista vacía (no se pregunta).
 */
export async function listMovementFunds(
  kind: "payment" | "income" = "payment"
): Promise<{ funds: MovementFundOption[]; lastFundId: string | null }> {
  const { supabase, userId } = await getUserClient();
  if (!userId) return { funds: [], lastFundId: null };
  const { titulares, activeId } = await resolveTitulares();
  const [{ data: funds, error }, { data: recent, error: movError }] = await Promise.all([
    supabase
      .from("budget_funds")
      .select("*")
      .eq("user_id", userId)
      .eq("archived", false)
      .order("sort_order"),
    supabase
      .from("budget_fund_movements")
      .select("fund_id, created_at, kind")
      .eq("user_id", userId)
      .eq("kind", kind)
      .order("created_at", { ascending: false })
      .limit(20),
  ]);
  if (error || movError) return { funds: [], lastFundId: null };
  const own = forActiveTitular((funds ?? []) as BudgetFund[], titulares, activeId);
  const ids = new Set(own.map((f) => f.id));
  return {
    funds: own.map((f) => ({ id: f.id, name: f.name, kind: f.kind, currency: f.currency, in_budget: f.in_budget })),
    lastFundId: lastUsedFundId((recent ?? []).filter((m) => ids.has(m.fund_id))),
  };
}
