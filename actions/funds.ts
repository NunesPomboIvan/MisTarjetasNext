"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { isMonthKey } from "@/lib/budget/calculate";
import { resolveTitulares } from "@/lib/titulares/server";
import type { FundKind } from "@/lib/budget/funds";
import type { Currency } from "@/lib/supabase/database.types";

/**
 * Dinero disponible del presupuesto (migración 0029): los lugares donde hay
 * plata (bancos, billeteras, efectivo) del titular activo y su saldo real en
 * cada mes.
 */
export type FundResult = { success: true; id?: string } | { success: false; error: string };

export interface FundInput {
  name: string;
  kind: FundKind;
  currency: Currency;
  /** false: la plata no es para el mes (plazo fijo, ahorro). Necesita la 0030. */
  inBudget?: boolean;
}

const MISSING_0030 =
  "Para marcar plata que no es del mes falta aplicar la migración 0030_dinero_fuera_del_mes.sql en Supabase.";

async function getUserClient() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return { supabase, userId: user?.id ?? null };
}

function done(error: { message: string } | null, id?: string): FundResult {
  if (error) return { success: false, error: error.message };
  revalidatePath("/presupuesto", "layout");
  return { success: true, id };
}

function validate(input: FundInput): string | null {
  if (!input.name.trim()) return "Poné un nombre";
  if (input.name.trim().length > 40) return "Nombre: máximo 40 caracteres";
  if (!["bank", "wallet", "cash"].includes(input.kind)) return "Tipo inválido";
  if (!["ARS", "USD"].includes(input.currency)) return "Moneda inválida";
  return null;
}

export async function createFund(input: FundInput): Promise<FundResult> {
  const invalid = validate(input);
  if (invalid) return { success: false, error: invalid };
  const { supabase, userId } = await getUserClient();
  if (!userId) return { success: false, error: "No autenticado" };
  const { activeId } = await resolveTitulares();

  // Al final de la lista.
  const { data: last } = await supabase
    .from("budget_funds")
    .select("sort_order")
    .eq("user_id", userId)
    .order("sort_order", { ascending: false })
    .limit(1)
    .maybeSingle();

  const { data, error } = await supabase
    .from("budget_funds")
    .insert({
      user_id: userId,
      titular_id: activeId,
      name: input.name.trim(),
      kind: input.kind,
      currency: input.currency,
      sort_order: (last?.sort_order ?? -1) + 1,
      // Sólo si no cuenta: así el alta anda aunque falte la migración 0030.
      ...(input.inBudget === false ? { in_budget: false } : {}),
    })
    .select("id")
    .single();
  if (error && input.inBudget === false && /in_budget/.test(error.message)) {
    return { success: false, error: MISSING_0030 };
  }
  return done(error, data?.id);
}

/** Si la plata del lugar cuenta para el disponible del mes. */
export async function setFundInBudget(id: string, inBudget: boolean): Promise<FundResult> {
  const { supabase, userId } = await getUserClient();
  if (!userId) return { success: false, error: "No autenticado" };
  const { error } = await supabase
    .from("budget_funds")
    .update({ in_budget: inBudget })
    .eq("id", id)
    .eq("user_id", userId);
  if (error && /in_budget/.test(error.message)) return { success: false, error: MISSING_0030 };
  return done(error);
}

export async function updateFund(id: string, input: FundInput): Promise<FundResult> {
  const invalid = validate(input);
  if (invalid) return { success: false, error: invalid };
  const { supabase, userId } = await getUserClient();
  if (!userId) return { success: false, error: "No autenticado" };
  const { error } = await supabase
    .from("budget_funds")
    .update({ name: input.name.trim(), kind: input.kind, currency: input.currency })
    .eq("id", id)
    .eq("user_id", userId);
  return done(error);
}

/**
 * Elimina el lugar y todos sus saldos: su plata deja de sumar en cualquier
 * mes. (Antes se archivaba y los saldos seguían contando aunque el banco ya
 * no se viera.)
 */
export async function deleteFund(id: string): Promise<FundResult> {
  const { supabase, userId } = await getUserClient();
  if (!userId) return { success: false, error: "No autenticado" };
  // La FK ya borra en cascada; explícito igual: nada queda apuntando al lugar.
  const { error: balancesError } = await supabase
    .from("budget_fund_balances")
    .delete()
    .eq("fund_id", id)
    .eq("user_id", userId);
  if (balancesError) return done(balancesError);
  const { error } = await supabase.from("budget_funds").delete().eq("id", id).eq("user_id", userId);
  return done(error);
}

/**
 * Saldos reales de un mes: los que traen monto se guardan, los null se
 * borran (ese lugar vuelve a no tener saldo cargado en el mes).
 */
export async function setFundBalances(
  month: string,
  entries: { fundId: string; amount: number | null }[]
): Promise<FundResult> {
  if (!isMonthKey(month)) return { success: false, error: "Mes inválido" };
  if (entries.some((e) => e.amount != null && (!Number.isFinite(e.amount) || e.amount < 0))) {
    return { success: false, error: "Monto inválido" };
  }
  const { supabase, userId } = await getUserClient();
  if (!userId) return { success: false, error: "No autenticado" };

  const now = new Date().toISOString();
  const upserts = entries
    .filter((e) => e.amount != null)
    .map((e) => ({ fund_id: e.fundId, user_id: userId, month, amount: e.amount!, updated_at: now }));
  const removals = entries.filter((e) => e.amount == null).map((e) => e.fundId);

  if (upserts.length > 0) {
    const { error } = await supabase
      .from("budget_fund_balances")
      .upsert(upserts, { onConflict: "fund_id,month" });
    if (error) return done(error);
  }
  if (removals.length > 0) {
    const { error } = await supabase
      .from("budget_fund_balances")
      .delete()
      .eq("user_id", userId)
      .eq("month", month)
      .in("fund_id", removals);
    if (error) return done(error);
  }
  return done(null);
}
