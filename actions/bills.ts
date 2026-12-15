"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { isMonthKey } from "@/lib/budget/calculate";
import { formatDate, nowInArgentina } from "@/lib/utils";
import type { Currency } from "@/lib/supabase/database.types";
import { billAmountForMonth, type BillPaymentRow } from "@/lib/bills";
import { getGlobalExchangeRate } from "@/lib/exchange/server";
import { getCloseDayChoice, parseLocalDate } from "@/lib/periods/calculate";
import { createExpense } from "@/actions/expenses";
import {
  deleteLinkedMovements,
  recordLinkedMovement,
  updateLinkedMovements,
} from "@/lib/budget/movements-server";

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

const MISSING_0028 =
  "Para eliminar un solo mes falta aplicar la migración 0028 en Supabase";

/**
 * Elimina un vencimiento que se repite, desde el mes `month` (el de la
 * ocurrencia elegida, no el mes actual). Los meses anteriores no se tocan.
 * - "month": sólo esa ocurrencia; la serie sigue igual.
 * - "following": esa y las siguientes: la serie termina el mes anterior y se
 *   borra lo cargado de ahí en adelante. Si es el primer mes, no queda nada
 *   antes y se borra todo.
 * Los consumos que lo pagaban no se borran: quedan sueltos.
 */
export async function deleteBillOccurrence(
  billId: string,
  month: string,
  scope: "month" | "following"
): Promise<BillResult> {
  if (!isMonthKey(month)) return { success: false, error: "Mes inválido" };
  const { supabase, userId } = await getUserClient();
  if (!userId) return { success: false, error: "No autenticado" };

  const { data: bill, error: billError } = await supabase
    .from("bills")
    .select("id, month, recurring, end_month")
    .eq("id", billId)
    .eq("user_id", userId)
    .single();
  if (billError || !bill) return { success: false, error: billError?.message ?? "No existe" };

  if (!bill.recurring || (scope === "following" && month <= bill.month)) {
    const { error } = await supabase.from("bills").delete().eq("id", billId).eq("user_id", userId);
    return done(error);
  }

  if (scope === "month") {
    const { error } = await supabase
      .from("bill_payments")
      .upsert(
        { user_id: userId, bill_id: billId, month, paid_date: null, amount: null, skipped: true },
        { onConflict: "bill_id,month" }
      );
    if (error && /skipped/.test(error.message)) return { success: false, error: MISSING_0028 };
    return done(error);
  }

  const lastMonth = shiftMonth(month, -1);
  const { error } = await supabase
    .from("bills")
    .update({ end_month: bill.end_month && bill.end_month < lastMonth ? bill.end_month : lastMonth })
    .eq("id", billId)
    .eq("user_id", userId);
  if (error) return done(error);
  const { error: delError } = await supabase
    .from("bill_payments")
    .delete()
    .eq("bill_id", billId)
    .eq("user_id", userId)
    .gte("month", month);
  return done(delError);
}

function shiftMonth(key: string, delta: number): string {
  const [y, m] = key.split("-").map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

/**
 * Marca (o desmarca) como pagado el vencimiento de un mes. `amount` = lo que
 * se pagó (el monto que se veía ese mes): pasa a ser "el último pagado".
 * Al desmarcar queda el monto del mes (sin fecha de pago).
 *
 * `fundId`: el lugar desde donde se pagó (dinero disponible). Crea el
 * movimiento con la fecha de pago; al desmarcar se borra.
 */
export async function setBillPaid(
  billId: string,
  month: string,
  paid: boolean,
  amount?: number | null,
  fundId?: string | null
): Promise<BillResult> {
  if (!isMonthKey(month)) return { success: false, error: "Mes inválido" };
  if (amount != null && !(amount >= 0)) return { success: false, error: "Monto inválido" };
  const { supabase, userId } = await getUserClient();
  if (!userId) return { success: false, error: "No autenticado" };

  const link = { type: "bill" as const, billId, month };
  if (!paid) {
    // Sin la migración 0034 no hay nada que borrar: no falla.
    await deleteLinkedMovements(supabase, userId, link);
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

  const paidDate = formatDate(nowInArgentina(), "yyyy-MM-dd");
  const { error } = await supabase.from("bill_payments").upsert(
    {
      user_id: userId,
      bill_id: billId,
      month,
      paid_date: paidDate,
      ...(amount != null ? { amount } : {}),
    },
    { onConflict: "bill_id,month" }
  );
  if (error || !fundId) return done(error);

  const { data: bill } = await supabase
    .from("bills")
    .select("amount, currency")
    .eq("id", billId)
    .eq("user_id", userId)
    .maybeSingle();
  const value = amount ?? (bill?.amount != null ? Number(bill.amount) : null);
  if (!bill || value == null || !(value > 0)) {
    done(null);
    return { success: false, error: "Quedó pagado, pero sin monto no se pudo registrar de dónde salió" };
  }
  const movementError = await recordLinkedMovement(supabase, userId, {
    fundId,
    date: paidDate,
    kind: "payment",
    amount: value,
    currency: bill.currency,
    link,
  });
  done(null);
  return movementError
    ? { success: false, error: `Quedó pagado, pero no se registró el movimiento: ${movementError}` }
    : { success: true };
}

/**
 * Paga el vencimiento de un mes con una tarjeta de crédito: carga el consumo
 * en esa tarjeta (hoy, 1 pago, con el nombre, monto del mes, moneda y
 * categoría del servicio) y lo vincula al mes del servicio (expense_id, con
 * paid_date en null): queda pagado mientras exista el consumo.
 *
 * - Si hoy cierra la tarjeta, respeta su preferencia (close_day_next).
 * - En dólares usa el TC global; sin TC, o sin monto, no carga nada.
 * - Si el consumo ya estaba cargado (duplicado), vincula ése.
 * - Si falla el vínculo, borra el consumo recién creado.
 * - Sin la migración 0036: carga el consumo y marca paid_date.
 */
export async function payBillWithCard(
  billId: string,
  month: string,
  cardId: string
): Promise<BillResult & { message?: string }> {
  if (!isMonthKey(month)) return { success: false, error: "Mes inválido" };
  const { supabase, userId } = await getUserClient();
  if (!userId) return { success: false, error: "No autenticado" };

  const [{ data: bill }, { data: payments }, { data: card }] = await Promise.all([
    supabase.from("bills").select("*").eq("id", billId).eq("user_id", userId).maybeSingle(),
    // Con "*": skipped (0028) y expense_id (0036) vienen sólo si existen.
    supabase.from("bill_payments").select("*").eq("bill_id", billId).eq("user_id", userId),
    supabase
      .from("cards")
      .select("id, name, bank, close_date, due_date, date_overrides, close_day_next")
      .eq("id", cardId)
      .eq("user_id", userId)
      .maybeSingle(),
  ]);
  if (!bill) return { success: false, error: "No existe el servicio" };
  if (!card) return { success: false, error: "No existe la tarjeta" };

  const { amount } = billAmountForMonth(bill, (payments ?? []) as BillPaymentRow[], month);
  if (amount == null || !(amount > 0)) {
    return { success: false, error: "Cargá el monto del servicio para pagarlo con tarjeta" };
  }
  let exchangeRate: number | null = null;
  if (bill.currency === "USD") {
    const global = await getGlobalExchangeRate();
    if (!global) {
      return { success: false, error: "Para cargar un consumo en dólares falta el tipo de cambio global" };
    }
    exchangeRate = global.rate;
  }

  const today = formatDate(nowInArgentina(), "yyyy-MM-dd");
  // Compra del día de cierre: lo que diga la tarjeta (si no, null).
  const nextPeriod = getCloseDayChoice(card, parseLocalDate(today)) ? (card.close_day_next ?? false) : null;
  const created = await createExpense({
    card_id: card.id,
    category_id: bill.category_id ?? null,
    description: bill.name,
    total_amount: amount,
    installments: 1,
    installment_amount: amount,
    recurring: false,
    expense_date: today,
    currency: bill.currency,
    exchange_rate: exchangeRate,
    notes: null,
    next_period: nextPeriod,
    tags: [],
  });
  let expenseId: string;
  let isNew = true;
  if (created.success && created.id) {
    expenseId = created.id;
  } else if ("duplicate" in created && created.duplicate) {
    expenseId = created.duplicate.id;
    isNew = false;
  } else {
    return { success: false, error: (!created.success && created.error) || "No se pudo cargar el consumo" };
  }

  // Vínculo: pagado mientras exista el consumo (paid_date en null).
  const base = { user_id: userId, bill_id: billId, month, amount };
  let { error } = await supabase
    .from("bill_payments")
    .upsert({ ...base, paid_date: null, expense_id: expenseId }, { onConflict: "bill_id,month" });
  if (error && /expense_id/.test(error.message)) {
    // Sin la migración 0036: queda pagado a mano.
    ({ error } = await supabase
      .from("bill_payments")
      .upsert({ ...base, paid_date: today }, { onConflict: "bill_id,month" }));
  }
  if (error) {
    if (isNew) await supabase.from("expenses").delete().eq("id", expenseId).eq("user_id", userId);
    return done(error);
  }
  done(null);
  revalidatePath("/expenses");
  revalidatePath(`/cards/${card.id}`);
  return { success: true, message: `Consumo cargado en ${card.bank || card.name}` };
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
  if (!error && amount > 0) {
    // Ya pagado desde un lugar: el movimiento pasa a tener el monto nuevo.
    const { data: bill } = await supabase
      .from("bills")
      .select("currency")
      .eq("id", billId)
      .eq("user_id", userId)
      .maybeSingle();
    if (bill) {
      await updateLinkedMovements(supabase, userId, { type: "bill", billId, month }, { amount, currency: bill.currency });
    }
  }
  return done(error);
}
