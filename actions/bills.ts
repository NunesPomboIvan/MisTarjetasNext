"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { isMonthKey } from "@/lib/budget/calculate";
import { formatDate, nowInArgentina } from "@/lib/utils";
import type { Currency } from "@/lib/supabase/database.types";

export type BillResult = { success: true } | { success: false; error: string };

export interface BillInput {
  name: string;
  /** Monto estimado; null = sin monto. */
  amount: number | null;
  currency: Currency;
  /** Día del mes en que vence (1-31). */
  dueDay: number;
  /** Mensual: primer mes. Una vez: el mes del vencimiento. */
  month: string;
  recurring: boolean;
  /** Último mes de un mensual (null = sin fin). */
  endMonth: string | null;
  /**
   * Tarjeta con la que se paga (null = efectivo). undefined = no se toca
   * (sin la migración 0022 la columna no existe).
   */
  cardId?: string | null;
  /** Categoría (ej. Servicios, Expensas). undefined = no se toca (migración 0023). */
  categoryId?: string | null;
}

async function getUserClient() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return { supabase, userId: user?.id ?? null };
}

function done(error: { message: string } | null): BillResult {
  if (error) return { success: false, error: error.message };
  revalidatePath("/vencimientos", "layout");
  revalidatePath("/more");
  revalidatePath("/presupuesto", "layout");
  return { success: true };
}

function validate(input: BillInput): string | null {
  if (!input.name.trim()) return "Indicá qué tenés que pagar";
  if (input.name.trim().length > 40) return "Nombre: máximo 40 caracteres";
  if (input.amount != null && !(input.amount >= 0)) return "Monto inválido";
  if (!["ARS", "USD"].includes(input.currency)) return "Moneda inválida";
  if (!Number.isInteger(input.dueDay) || input.dueDay < 1 || input.dueDay > 31)
    return "Día de vencimiento: entre 1 y 31";
  if (!isMonthKey(input.month)) return "Mes inválido";
  if (input.endMonth != null) {
    if (!isMonthKey(input.endMonth)) return "Último mes inválido";
    if (input.endMonth < input.month) return "El último mes no puede ser anterior al primero";
  }
  return null;
}

function row(input: BillInput) {
  return {
    name: input.name.trim(),
    amount: input.amount && input.amount > 0 ? input.amount : null,
    currency: input.currency,
    due_day: input.dueDay,
    month: input.month,
    end_month: input.recurring ? input.endMonth : null,
    ...(input.cardId !== undefined ? { card_id: input.cardId } : {}),
    ...(input.categoryId !== undefined ? { category_id: input.categoryId } : {}),
  };
}

export async function createBill(input: BillInput): Promise<BillResult> {
  const invalid = validate(input);
  if (invalid) return { success: false, error: invalid };
  const { supabase, userId } = await getUserClient();
  if (!userId) return { success: false, error: "No autenticado" };
  const { error } = await supabase
    .from("bills")
    .insert({ user_id: userId, recurring: input.recurring, ...row(input) });
  return done(error);
}

export async function updateBill(id: string, input: BillInput): Promise<BillResult> {
  const invalid = validate(input);
  if (invalid) return { success: false, error: invalid };
  const { supabase, userId } = await getUserClient();
  if (!userId) return { success: false, error: "No autenticado" };
  const { error } = await supabase.from("bills").update(row(input)).eq("id", id).eq("user_id", userId);
  return done(error);
}

export async function deleteBill(id: string): Promise<BillResult> {
  const { supabase, userId } = await getUserClient();
  if (!userId) return { success: false, error: "No autenticado" };
  const { error } = await supabase.from("bills").delete().eq("id", id).eq("user_id", userId);
  return done(error);
}

/**
 * Marca (o desmarca) como pagado el vencimiento de un mes. `amount` = lo que
 * se pagó (el monto que se veía ese mes): pasa a ser "el último pagado".
 * Al desmarcar queda el monto del mes (sin fecha de pago).
 */
export async function setBillPaid(
  billId: string,
  month: string,
  paid: boolean,
  amount?: number | null
): Promise<BillResult> {
  if (!isMonthKey(month)) return { success: false, error: "Mes inválido" };
  if (amount != null && !(amount >= 0)) return { success: false, error: "Monto inválido" };
  const { supabase, userId } = await getUserClient();
  if (!userId) return { success: false, error: "No autenticado" };

  if (!paid) {
    const { error } = await supabase
      .from("bill_payments")
      .update({ paid_date: null })
      .eq("bill_id", billId)
      .eq("month", month)
      .eq("user_id", userId);
    if (error) return done(error);
    // Sin monto propio no queda nada que guardar.
    const { error: delError } = await supabase
      .from("bill_payments")
      .delete()
      .eq("bill_id", billId)
      .eq("month", month)
      .eq("user_id", userId)
      .is("amount", null);
    return done(delError);
  }

  const { error } = await supabase.from("bill_payments").upsert(
    {
      user_id: userId,
      bill_id: billId,
      month,
      paid_date: formatDate(nowInArgentina(), "yyyy-MM-dd"),
      ...(amount != null ? { amount } : {}),
    },
    { onConflict: "bill_id,month" }
  );
  return done(error);
}

/**
 * Monto de un servicio sólo para un mes (ej. expensas de este mes). null =
 * vuelve a tomar el último pagado. No cambia si está pagado o no.
 */
export async function setBillAmount(
  billId: string,
  month: string,
  amount: number | null
): Promise<BillResult> {
  if (!isMonthKey(month)) return { success: false, error: "Mes inválido" };
  if (amount != null && !(amount >= 0)) return { success: false, error: "Monto inválido" };
  const { supabase, userId } = await getUserClient();
  if (!userId) return { success: false, error: "No autenticado" };

  if (amount == null) {
    // Sin pagar: se borra la fila; pagado: se le saca el monto.
    const { error } = await supabase
      .from("bill_payments")
      .delete()
      .eq("bill_id", billId)
      .eq("month", month)
      .eq("user_id", userId)
      .is("paid_date", null);
    if (error) return done(error);
    const { error: updError } = await supabase
      .from("bill_payments")
      .update({ amount: null })
      .eq("bill_id", billId)
      .eq("month", month)
      .eq("user_id", userId);
    return done(updError);
  }

  const { error } = await supabase
    .from("bill_payments")
    .upsert({ user_id: userId, bill_id: billId, month, amount }, { onConflict: "bill_id,month" });
  return done(error);
}
