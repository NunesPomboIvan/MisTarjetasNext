"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import type { Currency } from "@/lib/supabase/database.types";

export type InvestmentResult = { success: true } | { success: false; error: string };

export interface InvestmentInput {
  name: string;
  currency: Currency;
  amount: number;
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
  return { success: true };
}

function validate(input: InvestmentInput): string | null {
  if (!input.name.trim()) return "Poné un nombre";
  if (input.name.trim().length > 40) return "Nombre: máximo 40 caracteres";
  if (!["ARS", "USD"].includes(input.currency)) return "Moneda inválida";
  if (!Number.isFinite(input.amount) || input.amount < 0) return "Importe inválido";
  return null;
}

export async function createInvestment(input: InvestmentInput): Promise<InvestmentResult> {
  const invalid = validate(input);
  if (invalid) return { success: false, error: invalid };
  const { supabase, userId } = await getUserClient();
  if (!userId) return { success: false, error: "No autenticado" };

  // Va al final de la lista.
  const { data: last } = await supabase
    .from("investments")
    .select("sort_order")
    .eq("user_id", userId)
    .order("sort_order", { ascending: false })
    .limit(1)
    .maybeSingle();

  const { error } = await supabase.from("investments").insert({
    user_id: userId,
    name: input.name.trim(),
    currency: input.currency,
    amount: input.amount,
    sort_order: (last?.sort_order ?? -1) + 1,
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
