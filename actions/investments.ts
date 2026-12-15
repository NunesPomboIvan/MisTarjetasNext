"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import type { Currency } from "@/lib/supabase/database.types";
import { isInvestmentIcon, nextInvestmentColor, normalizeColor } from "@/lib/investments/style";
import { contribution } from "@/lib/investments/goals";
import { isDateKey, monthOfDate } from "@/lib/budget/movements";
import { ownFund } from "@/lib/budget/movements-server";
import { getGlobalExchangeRate } from "@/lib/exchange/server";

export type InvestmentResult = { success: true } | { success: false; error: string };

export interface InvestmentInput {
  name: string;
  currency: Currency;
  amount: number;
  /** Nombre de un ícono de la lista o un emoji. */
  icon: string;
  /** Hex (#RRGGBB). Sin color, al crear toma el primero libre de la paleta. */
  color?: string | null;
  /** Objetivo de ahorro (null = ninguno). undefined = no se toca (sin la migración 0035). */
  goalId?: string | null;
}

async function getUserClient() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return { supabase, userId: user?.id ?? null };
}

function done(error: { message: string } | null): InvestmentResult {
  if (error) return { success: false, error: error.message };
  revalidatePath("/inversiones");
  revalidatePath("/presupuesto", "layout");
  return { success: true };
}

/** El objetivo, sólo si se eligió (así anda sin la migración 0035). */
const goalField = (input: InvestmentInput) => (input.goalId !== undefined ? { goal_id: input.goalId } : {});

function validate(input: InvestmentInput): string | null {
  if (!input.name.trim()) return "Poné un nombre";
  if (input.name.trim().length > 40) return "Nombre: máximo 40 caracteres";
  if (!["ARS", "USD"].includes(input.currency)) return "Moneda inválida";
  if (!Number.isFinite(input.amount) || input.amount < 0) return "Importe inválido";
  if (!isInvestmentIcon(input.icon)) return "Ícono inválido";
  if (input.color != null && !normalizeColor(input.color)) return "Color inválido";
  return null;
}

export async function createInvestment(input: InvestmentInput): Promise<InvestmentResult> {
  const invalid = validate(input);
  if (invalid) return { success: false, error: invalid };
  const { supabase, userId } = await getUserClient();
  if (!userId) return { success: false, error: "No autenticado" };

  // Va al final de la lista; sin color elegido, el primero libre.
  const { data: existing } = await supabase
    .from("investments")
    .select("sort_order, color")
    .eq("user_id", userId);
  const lastOrder = Math.max(-1, ...(existing ?? []).map((r) => r.sort_order));
  const color = normalizeColor(input.color) ?? nextInvestmentColor((existing ?? []).map((r) => r.color));

  const { error } = await supabase.from("investments").insert({
    user_id: userId,
    name: input.name.trim(),
    currency: input.currency,
    amount: input.amount,
    icon: input.icon.trim(),
    color,
    sort_order: lastOrder + 1,
    ...goalField(input),
  });
  return done(error);
}

export async function updateInvestment(id: string, input: InvestmentInput): Promise<InvestmentResult> {
  const invalid = validate(input);
  if (invalid) return { success: false, error: invalid };
  const { supabase, userId } = await getUserClient();
  if (!userId) return { success: false, error: "No autenticado" };

  const { error } = await supabase
    .from("investments")
    .update({
      name: input.name.trim(),
      currency: input.currency,
      amount: input.amount,
      icon: input.icon.trim(),
      ...(normalizeColor(input.color) ? { color: normalizeColor(input.color) } : {}),
      ...goalField(input),
      updated_at: new Date().toISOString(),
    })
    .eq("id", id)
    .eq("user_id", userId);
  return done(error);
}

export async function deleteInvestment(id: string): Promise<InvestmentResult> {
  const { supabase, userId } = await getUserClient();
  if (!userId) return { success: false, error: "No autenticado" };
  const { error } = await supabase.from("investments").delete().eq("id", id).eq("user_id", userId);
  return done(error);
}

/** Guarda el orden: `ids` en el orden nuevo. */
export async function reorderInvestments(ids: string[]): Promise<InvestmentResult> {
  const { supabase, userId } = await getUserClient();
  if (!userId) return { success: false, error: "No autenticado" };
  const results = await Promise.all(
    ids.map((id, i) =>
      supabase.from("investments").update({ sort_order: i }).eq("id", id).eq("user_id", userId)
    )
  );
  return done(results.find((r) => r.error)?.error ?? null);
}

/**
 * Aportar a una inversión: suma el monto (en su moneda) y, si se eligió un
 * lugar del dinero disponible, deja el aporte fechado ahí (movimiento
 * "investment", en la moneda del lugar con el TC general). Así el aporte
 * queda registrado y el objetivo avanza.
 */
export async function contributeToInvestment(
  id: string,
  input: { amount: number; date: string; fundId: string | null }
): Promise<InvestmentResult> {
  if (!isDateKey(input.date)) return { success: false, error: "Fecha inválida" };
  const { supabase, userId } = await getUserClient();
  if (!userId) return { success: false, error: "No autenticado" };

  const { data: investment } = await supabase
    .from("investments")
    .select("amount, currency")
    .eq("id", id)
    .eq("user_id", userId)
    .maybeSingle();
  if (!investment) return { success: false, error: "Inversión no encontrada" };

  const fund = input.fundId ? await ownFund(supabase, userId, input.fundId) : null;
  if (input.fundId && !fund) return { success: false, error: "Lugar inválido" };
  const rate = fund && fund.currency !== investment.currency ? ((await getGlobalExchangeRate())?.rate ?? null) : null;
  const r = contribution({
    investment: { amount: Number(investment.amount), currency: investment.currency },
    amount: input.amount,
    fundCurrency: fund?.currency ?? investment.currency,
    rate,
  });
  if (!r.ok) return { success: false, error: r.error };

  // Primero el movimiento: si falla, la inversión no cambia.
  if (fund) {
    const { error } = await supabase.from("budget_fund_movements").insert({
      user_id: userId,
      fund_id: fund.id,
      date: input.date,
      month: monthOfDate(input.date),
      kind: "investment",
      amount: r.movementAmount,
      investment_id: id,
    });
    if (error) {
      return {
        success: false,
        error: /budget_fund_movements/.test(error.message)
          ? "Falta aplicar la migración 0034_movimientos_dinero.sql en Supabase."
          : error.message,
      };
    }
  }

  const { error } = await supabase
    .from("investments")
    .update({ amount: r.investmentAmount, updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("user_id", userId);
  return done(error);
}
