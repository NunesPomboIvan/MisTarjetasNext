"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { isDateKey } from "@/lib/budget/movements";
import { isInvestmentIcon, normalizeColor } from "@/lib/investments/style";
import type { Currency } from "@/lib/supabase/database.types";

/**
 * Objetivos de ahorro en Inversiones (migración 0035): una meta con una o
 * varias inversiones asignadas.
 */
export type GoalResult = { success: true; id?: string } | { success: false; error: string };

export interface GoalInput {
  name: string;
  /** Nombre de un ícono de la lista o un emoji. */
  icon: string;
  /** Hex (#RRGGBB). */
  color?: string | null;
  targetAmount: number;
  currency: Currency;
  /** "YYYY-MM-DD" o null (sin fecha). */
  targetDate: string | null;
}

const MISSING_0035 = "Falta aplicar la migración 0035_objetivos_inversiones.sql en Supabase.";

async function getUserClient() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return { supabase, userId: user?.id ?? null };
}

function done(error: { message: string } | null, id?: string): GoalResult {
  if (error) {
    if (/savings_goals|goal_id/.test(error.message)) return { success: false, error: MISSING_0035 };
    return { success: false, error: error.message };
  }
  revalidatePath("/inversiones");
  return { success: true, id };
}

function validate(input: GoalInput): string | null {
  if (!input.name.trim()) return "Poné un nombre";
  if (input.name.trim().length > 40) return "Nombre: máximo 40 caracteres";
  if (!Number.isFinite(input.targetAmount) || !(input.targetAmount > 0)) return "La meta tiene que ser mayor a 0";
  if (!["ARS", "USD"].includes(input.currency)) return "Moneda inválida";
  if (input.targetDate != null && !isDateKey(input.targetDate)) return "Fecha inválida";
  if (!isInvestmentIcon(input.icon)) return "Ícono inválido";
  if (input.color != null && !normalizeColor(input.color)) return "Color inválido";
  return null;
}

const row = (input: GoalInput) => ({
  name: input.name.trim(),
  icon: input.icon.trim(),
  color: normalizeColor(input.color) ?? null,
  target_amount: Math.round(input.targetAmount * 100) / 100,
  currency: input.currency,
  target_date: input.targetDate,
});

export async function createGoal(input: GoalInput, investmentIds: string[] = []): Promise<GoalResult> {
  const invalid = validate(input);
  if (invalid) return { success: false, error: invalid };
  const { supabase, userId } = await getUserClient();
  if (!userId) return { success: false, error: "No autenticado" };

  const { data: existing } = await supabase.from("savings_goals").select("sort_order").eq("user_id", userId);
  const lastOrder = Math.max(-1, ...(existing ?? []).map((r) => r.sort_order));
  const { data, error } = await supabase
    .from("savings_goals")
    .insert({ user_id: userId, ...row(input), sort_order: lastOrder + 1 })
    .select("id")
    .single();
  if (error || !data) return done(error);

  if (investmentIds.length > 0) {
    const { error: assignError } = await supabase
      .from("investments")
      .update({ goal_id: data.id })
      .in("id", investmentIds)
      .eq("user_id", userId);
    if (assignError) return done(assignError);
  }
  return done(null, data.id);
}

export async function updateGoal(id: string, input: GoalInput): Promise<GoalResult> {
  const invalid = validate(input);
  if (invalid) return { success: false, error: invalid };
  const { supabase, userId } = await getUserClient();
  if (!userId) return { success: false, error: "No autenticado" };
  const { error } = await supabase
    .from("savings_goals")
    .update({ ...row(input), updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("user_id", userId);
  return done(error);
}

/** Borra el objetivo: sus inversiones quedan sin objetivo (no se borran). */
export async function deleteGoal(id: string): Promise<GoalResult> {
  const { supabase, userId } = await getUserClient();
  if (!userId) return { success: false, error: "No autenticado" };
  // La FK ya lo hace (on delete set null); explícito igual.
  const { error: detachError } = await supabase
    .from("investments")
    .update({ goal_id: null })
    .eq("goal_id", id)
    .eq("user_id", userId);
  if (detachError) return done(detachError);
  const { error } = await supabase.from("savings_goals").delete().eq("id", id).eq("user_id", userId);
  return done(error);
}

/** Asigna una inversión a un objetivo (o la deja sin objetivo con null). */
export async function setInvestmentGoal(investmentId: string, goalId: string | null): Promise<GoalResult> {
  const { supabase, userId } = await getUserClient();
  if (!userId) return { success: false, error: "No autenticado" };
  if (goalId) {
    const { data: goal } = await supabase
      .from("savings_goals")
      .select("id")
      .eq("id", goalId)
      .eq("user_id", userId)
      .maybeSingle();
    if (!goal) return { success: false, error: "Objetivo inválido" };
  }
  const { error } = await supabase
    .from("investments")
    .update({ goal_id: goalId })
    .eq("id", investmentId)
    .eq("user_id", userId);
  return done(error);
}

/** Guarda el orden: `ids` en el orden nuevo. */
export async function reorderGoals(ids: string[]): Promise<GoalResult> {
  const { supabase, userId } = await getUserClient();
  if (!userId) return { success: false, error: "No autenticado" };
  const results = await Promise.all(
    ids.map((id, i) =>
      supabase.from("savings_goals").update({ sort_order: i }).eq("id", id).eq("user_id", userId)
    )
  );
  return done(results.find((r) => r.error)?.error ?? null);
}
