"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { isMonthKey } from "@/lib/budget/calculate";
import { shiftMonthKey } from "@/lib/vencimientos";
import { formatDate, nowInArgentina } from "@/lib/utils";
import type { Currency } from "@/lib/supabase/database.types";

export type CreditResult = { success: true } | { success: false; error: string };

export interface CreditInput {
  debtor: string;
  description: string;
  /** Monto de cada cuota. */
  amount: number;
  currency: Currency;
  /** Mes de cobro (de la primera cuota). */
  month: string;
  /** Sólo al crear: cantidad de cuotas mensuales. */
  installments?: number;
  /** Sólo al crear: se repite todos los meses (sin fin) desde `month`. */
  recurring?: boolean;
  /** Sólo al editar un mensual: último mes (null = sin fin). */
  endMonth?: string | null;
  /** Sólo al crear: crédito (te deben) o deuda (debés). */
  kind?: "credit" | "debt";
  /** Sin fecha de pago (sólo única vez). Al editar, sólo si viene. */
  undated?: boolean;
}

async function getUserClient() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return { supabase, userId: user?.id ?? null };
}

function done(error: { message: string } | null): CreditResult {
  if (error) return { success: false, error: error.message };
  // Los créditos alimentan el presupuesto.
  revalidatePath("/creditos", "layout");
  revalidatePath("/deudas", "layout");
  revalidatePath("/presupuesto", "layout");
  return { success: true };
}

function validate(input: CreditInput): string | null {
  if (!input.debtor.trim()) return "Indicá la persona";
  if (input.debtor.trim().length > 40) return "Nombre: máximo 40 caracteres";
  if (!(input.amount > 0)) return "Ingresá un monto mayor a 0";
  if (!["ARS", "USD"].includes(input.currency)) return "Moneda inválida";
  if (!isMonthKey(input.month)) return "Mes inválido";
  const n = input.installments ?? 1;
  if (!Number.isInteger(n) || n < 1 || n > 60) return "Cuotas: entre 1 y 60";
  if (input.endMonth != null) {
    if (!isMonthKey(input.endMonth)) return "Último mes inválido";
    if (input.endMonth < input.month) return "El último mes no puede ser anterior al primero";
  }
  return null;
}

/** Crea el crédito; con N cuotas genera una fila por mes consecutivo. */
export async function createCredit(input: CreditInput): Promise<CreditResult> {
  const invalid = validate(input);
  if (invalid) return { success: false, error: invalid };
  const { supabase, userId } = await getUserClient();
  if (!userId) return { success: false, error: "No autenticado" };

  if (input.recurring) {
    const { error } = await supabase.from("credits").insert({
      user_id: userId,
      debtor: input.debtor.trim(),
      description: input.description.trim() || null,
      amount: input.amount,
      currency: input.currency,
      month: input.month,
      recurring: true,
      // Sólo las deudas mandan `kind`: así los créditos andan aunque falte la 0020.
      ...(input.kind === "debt" ? { kind: "debt" as const } : {}),
    });
    return done(error);
  }

  const n = input.undated ? 1 : (input.installments ?? 1);
  const groupId = n > 1 ? crypto.randomUUID() : null;
  const rows = Array.from({ length: n }, (_, i) => ({
    user_id: userId,
    debtor: input.debtor.trim(),
    description: input.description.trim() || null,
    amount: input.amount,
    currency: input.currency,
    month: shiftMonthKey(input.month, i),
    group_id: groupId,
    installment: n > 1 ? i + 1 : null,
    installments: n > 1 ? n : null,
    // Sólo las deudas mandan `kind`: así los créditos andan aunque falte la 0020.
    ...(input.kind === "debt" ? { kind: "debt" as const } : {}),
    // Sólo se manda si es sin fecha: así no depende de la migración 0021.
    ...(input.undated ? { undated: true } : {}),
  }));

  const { error } = await supabase.from("credits").insert(rows);
  return done(error);
}

export async function updateCredit(id: string, input: CreditInput): Promise<CreditResult> {
  const invalid = validate({ ...input, installments: 1 });
  if (invalid) return { success: false, error: invalid };
  const { supabase, userId } = await getUserClient();
  if (!userId) return { success: false, error: "No autenticado" };

  const { error } = await supabase
    .from("credits")
    .update({
      debtor: input.debtor.trim(),
      description: input.description.trim() || null,
      amount: input.amount,
      currency: input.currency,
      month: input.month,
      // Sólo cambia en los mensuales (en los demás no viene).
      ...(input.endMonth !== undefined ? { end_month: input.endMonth } : {}),
      ...(input.undated !== undefined ? { undated: input.undated } : {}),
    })
    .eq("id", id)
    .eq("user_id", userId);
  return done(error);
}

export async function setCreditCollected(id: string, collected: boolean): Promise<CreditResult> {
  const { supabase, userId } = await getUserClient();
  if (!userId) return { success: false, error: "No autenticado" };

  const { error } = await supabase
    .from("credits")
    .update({
      collected,
      collected_date: collected ? formatDate(nowInArgentina(), "yyyy-MM-dd") : null,
    })
    .eq("id", id)
    .eq("user_id", userId);
  return done(error);
}

/** Borra un crédito, o todas sus cuotas si `wholeGroup`. */
export async function deleteCredit(id: string, wholeGroup = false): Promise<CreditResult> {
  const { supabase, userId } = await getUserClient();
  if (!userId) return { success: false, error: "No autenticado" };

  if (wholeGroup) {
    const { data } = await supabase
      .from("credits")
      .select("group_id")
      .eq("id", id)
      .eq("user_id", userId)
      .maybeSingle();
    if (data?.group_id) {
      const { error } = await supabase
        .from("credits")
        .delete()
        .eq("group_id", data.group_id)
        .eq("user_id", userId);
      return done(error);
    }
  }

  const { error } = await supabase.from("credits").delete().eq("id", id).eq("user_id", userId);
  return done(error);
}

/** Marca un mes de un crédito mensual como cobrado (o lo desmarca). */
export async function setCreditMonthCollected(
  creditId: string,
  month: string,
  collected: boolean
): Promise<CreditResult> {
  if (!isMonthKey(month)) return { success: false, error: "Mes inválido" };
  const { supabase, userId } = await getUserClient();
  if (!userId) return { success: false, error: "No autenticado" };

  if (!collected) {
    const { error } = await supabase
      .from("credit_payments")
      .delete()
      .eq("credit_id", creditId)
      .eq("month", month)
      .eq("user_id", userId);
    return done(error);
  }

  const { error } = await supabase.from("credit_payments").upsert(
    {
      user_id: userId,
      credit_id: creditId,
      month,
      collected_date: formatDate(nowInArgentina(), "yyyy-MM-dd"),
    },
    { onConflict: "credit_id,month" }
  );
  return done(error);
}

/**
 * Último mes de un crédito mensual (deja de repetirse después).
 * null = vuelve a ser sin fin.
 */
export async function setCreditEndMonth(id: string, endMonth: string | null): Promise<CreditResult> {
  if (endMonth != null && !isMonthKey(endMonth)) return { success: false, error: "Mes inválido" };
  const { supabase, userId } = await getUserClient();
  if (!userId) return { success: false, error: "No autenticado" };

  const { error } = await supabase
    .from("credits")
    .update({ end_month: endMonth })
    .eq("id", id)
    .eq("user_id", userId);
  return done(error);
}
