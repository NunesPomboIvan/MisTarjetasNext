"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { DEFAULT_BUDGET_LINES, isMonthKey } from "@/lib/budget/calculate";
import { sameLineName, validateBudgetEntry, validateBudgetLine } from "@/lib/budget/validate";
import type { BudgetLine, BudgetLineKind, Currency } from "@/lib/supabase/database.types";
import { resolveTitulares } from "@/lib/titulares/server";
import { forActiveTitular } from "@/lib/titulares/filter";

export type BudgetResult = { success: true } | { success: false; error: string };

async function getUserClient() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return { supabase, userId: user?.id ?? null };
}

function done(error: { message: string } | null): BudgetResult {
  if (error) return { success: false, error: error.message };
  revalidatePath("/presupuesto", "layout");
  return { success: true };
}

type Supabase = Awaited<ReturnType<typeof createClient>>;

/**
 * Renglones del titular activo y el campo para crear uno nuevo a su nombre
 * (sin la migración 0027 no hay columna: todos y sin campo).
 */
async function titularLines(supabase: Supabase, userId: string) {
  const [{ data }, { titulares, activeId }] = await Promise.all([
    supabase.from("budget_lines").select("*").eq("user_id", userId),
    resolveTitulares(),
  ]);
  const rows = (data ?? []) as BudgetLine[];
  const { error: noColumn } = await supabase.from("budget_lines").select("titular_id").limit(1);
  return {
    lines: forActiveTitular(rows, titulares, activeId),
    owner: !noColumn && activeId ? { titular_id: activeId } : {},
  };
}

/** Crea los renglones de la planilla original (sólo si no hay ninguno). */
export async function seedBudgetLines(): Promise<BudgetResult> {
  const { supabase, userId } = await getUserClient();
  if (!userId) return { success: false, error: "No autenticado" };

  const { lines, owner } = await titularLines(supabase, userId);
  if (lines.length > 0) return { success: true };

  const { error } = await supabase.from("budget_lines").insert(
    DEFAULT_BUDGET_LINES.map((l, i) => ({ ...l, ...owner, user_id: userId, sort_order: i }))
  );
  return done(error);
}

export interface BudgetLineInput {
  name: string;
  kind: BudgetLineKind;
  currency: Currency;
  default_amount: number;
  is_investment: boolean;
  /**
   * Categoría conectada (sólo gastos en pesos): lo gastado le resta.
   * undefined = no se toca (sin la migración 0023 la columna no existe).
   */
  category_id?: string | null;
}

/** La categoría sólo aplica a gastos en pesos. */
function lineCategory(input: BudgetLineInput) {
  if (input.category_id === undefined) return {};
  return {
    category_id: input.kind === "expense" && input.currency === "ARS" ? input.category_id : null,
  };
}

// Compartida con el cliente (cambios optimistas).
const validateLine = validateBudgetLine;

export async function createBudgetLine(input: BudgetLineInput): Promise<BudgetResult> {
  const invalid = validateLine(input);
  if (invalid) return { success: false, error: invalid };
  const { supabase, userId } = await getUserClient();
  if (!userId) return { success: false, error: "No autenticado" };

  // Al final de la lista (del titular activo).
  const { lines, owner } = await titularLines(supabase, userId);
  const last = Math.max(-1, ...lines.map((l) => l.sort_order));

  const { error } = await supabase.from("budget_lines").insert({
    user_id: userId,
    ...owner,
    name: input.name.trim(),
    kind: input.kind,
    currency: input.currency,
    default_amount: input.default_amount,
    is_investment: input.kind === "allocation" && input.is_investment,
    ...lineCategory(input),
    sort_order: last + 1,
  });
  return done(error);
}

export async function updateBudgetLine(id: string, input: BudgetLineInput): Promise<BudgetResult> {
  const invalid = validateLine(input);
  if (invalid) return { success: false, error: invalid };
  const { supabase, userId } = await getUserClient();
  if (!userId) return { success: false, error: "No autenticado" };

  const { error } = await supabase
    .from("budget_lines")
    .update({
      name: input.name.trim(),
      kind: input.kind,
      currency: input.currency,
      default_amount: input.default_amount,
      is_investment: input.kind === "allocation" && input.is_investment,
      ...lineCategory(input),
    })
    .eq("id", id)
    .eq("user_id", userId);
  return done(error);
}

/** Borra el renglón y todos sus montos mensuales. */
export async function deleteBudgetLine(id: string): Promise<BudgetResult> {
  const { supabase, userId } = await getUserClient();
  if (!userId) return { success: false, error: "No autenticado" };
  const { error } = await supabase.from("budget_lines").delete().eq("id", id).eq("user_id", userId);
  return done(error);
}

/** Guarda el nuevo orden (ids en el orden deseado). */
export async function reorderBudgetLines(ids: string[]): Promise<BudgetResult> {
  const { supabase, userId } = await getUserClient();
  if (!userId) return { success: false, error: "No autenticado" };
  const results = await Promise.all(
    ids.map((id, i) =>
      supabase.from("budget_lines").update({ sort_order: i }).eq("id", id).eq("user_id", userId)
    )
  );
  return done(results.find((r) => r.error)?.error ?? null);
}

/**
 * Monto de un renglón en un mes.
 * - scope "month": sólo ese mes (pisa al fijo).
 * - scope "fixed": pasa a ser el monto fijo y el mes vuelve a usar el fijo.
 * - amount null + scope "month": borra el monto del mes (vuelve al fijo).
 */
export async function setBudgetAmount(
  lineId: string,
  month: string,
  amount: number | null,
  scope: "month" | "fixed"
): Promise<BudgetResult> {
  if (!isMonthKey(month)) return { success: false, error: "Mes inválido" };
  if (amount != null && !Number.isFinite(amount)) return { success: false, error: "Monto inválido" };
  const { supabase, userId } = await getUserClient();
  if (!userId) return { success: false, error: "No autenticado" };

  if (scope === "fixed") {
    const { error } = await supabase
      .from("budget_lines")
      .update({ default_amount: amount ?? 0 })
      .eq("id", lineId)
      .eq("user_id", userId);
    if (error) return done(error);
  }

  if (scope === "fixed" || amount == null) {
    const { error } = await supabase
      .from("budget_values")
      .delete()
      .eq("line_id", lineId)
      .eq("month", month)
      .eq("user_id", userId);
    return done(error);
  }

  const { error } = await supabase
    .from("budget_values")
    .upsert(
      { user_id: userId, line_id: lineId, month, amount, updated_at: new Date().toISOString() },
      { onConflict: "line_id,month" }
    );
  return done(error);
}

export interface BudgetEntryInput {
  name: string;
  kind: "income" | "expense";
  currency: Currency;
  amount: number;
  month: string;
  /** "fixed" = todos los meses; "month" = sólo este mes (ocasional). */
  scope: "month" | "fixed";
}

/**
 * Alta rápida desde el presupuesto: una fuente de ingreso o un gasto.
 * Si ya existe un renglón del mismo tipo con ese nombre (ej. "Aguinaldo" que
 * se usó en junio), se reusa en vez de duplicarlo.
 */
export async function addBudgetEntry(input: BudgetEntryInput): Promise<BudgetResult> {
  const invalid = validateBudgetEntry(input);
  if (invalid) return { success: false, error: invalid };
  const name = input.name.trim();

  const { supabase, userId } = await getUserClient();
  if (!userId) return { success: false, error: "No autenticado" };

  // Sólo entre los renglones del titular activo.
  const { lines, owner } = await titularLines(supabase, userId);
  const match = lines.find(
    (l) => l.kind === input.kind && !l.archived && sameLineName(l.name, name)
  );

  let lineId = match?.id;
  if (!lineId) {
    const last = Math.max(-1, ...lines.map((l) => l.sort_order));
    const { data: created, error } = await supabase
      .from("budget_lines")
      .insert({
        user_id: userId,
        ...owner,
        name,
        kind: input.kind,
        currency: input.currency,
        default_amount: input.scope === "fixed" ? input.amount : 0,
        sort_order: last + 1,
      })
      .select("id")
      .single();
    if (error) return done(error);
    if (input.scope === "fixed") return done(null);
    lineId = created.id;
  }

  return setBudgetAmount(lineId, input.month, input.amount, input.scope);
}

/** TC propio del mes. null = usar el TC general. */
export async function setBudgetMonthRate(month: string, rate: number | null): Promise<BudgetResult> {
  if (!isMonthKey(month)) return { success: false, error: "Mes inválido" };
  if (rate != null && !(rate > 0)) return { success: false, error: "Ingresá un TC mayor a 0" };
  const { supabase, userId } = await getUserClient();
  if (!userId) return { success: false, error: "No autenticado" };

  const { error } = await supabase
    .from("budget_months")
    .upsert(
      { user_id: userId, month, exchange_rate: rate, updated_at: new Date().toISOString() },
      { onConflict: "user_id,month" }
    );
  return done(error);
}
