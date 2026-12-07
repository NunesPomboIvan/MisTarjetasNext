/**
 * lib/bills.ts
 *
 * Vencimientos de servicios (Finanzas → Vencimientos): cada servicio vence un
 * día fijo del mes; los mensuales se repiten desde `month` hasta `end_month`
 * (o sin fin) y cada mes se marca como pagado aparte (bill_payments).
 *
 * Monto de cada mes: el cargado a mano para ese mes, si no el último que se
 * pagó, si no el estimado del servicio. Una fila de bill_payments con
 * paid_date null es sólo el monto del mes, todavía sin pagar.
 *
 * Medio de pago: con `card_id` el servicio se paga con esa tarjeta, así que
 * no se paga aparte: suma al resumen que vence después (el mes siguiente).
 */
import { format } from "date-fns";
import { getPeriodForDate, parseLocalDate, type CardForPeriod } from "@/lib/periods/calculate";
import type { PeriodDetailCard } from "@/lib/vencimientos";
import type { Bill, BillPayment, Card } from "@/lib/supabase/database.types";

export type BillPaymentRow = Pick<BillPayment, "bill_id" | "month" | "paid_date"> & {
  amount?: number | null;
};

/** De dónde sale el monto de un mes. */
export type BillAmountSource = "month" | "last" | "estimate" | "none";

export interface BillAmount {
  amount: number | null;
  source: BillAmountSource;
  /** source "last": el mes de ese pago. */
  fromMonth?: string;
}

export interface BillOccurrence {
  bill: Bill;
  month: string;
  /** "YYYY-MM-DD"; si el mes es más corto que el día, el último día. */
  dueDateKey: string;
  paid: boolean;
  paidDate: string | null;
  amount: number | null;
  amountSource: BillAmountSource;
  /** amountSource "last": el mes de ese pago. */
  amountFromMonth?: string;
}

/** Fecha de vencimiento del servicio en un mes "YYYY-MM". */
export function billDueDateKey(month: string, dueDay: number): string {
  const [y, m] = month.split("-").map(Number);
  const last = new Date(y, m, 0).getDate();
  const day = Math.min(Math.max(1, dueDay), last);
  return `${month}-${String(day).padStart(2, "0")}`;
}

/** ¿El servicio vence en ese mes? */
export function billAppliesTo(bill: Pick<Bill, "month" | "recurring" | "end_month">, month: string) {
  if (!bill.recurring) return bill.month === month;
  return bill.month <= month && (bill.end_month == null || month <= bill.end_month);
}

/**
 * Monto del servicio en `month`: el propio del mes (cargado a mano o el que
 * se pagó), si no el del último mes pagado antes, si no el estimado.
 */
export function billAmountForMonth(
  bill: Pick<Bill, "id" | "amount">,
  payments: BillPaymentRow[],
  month: string
): BillAmount {
  let last: BillPaymentRow | null = null;
  for (const p of payments) {
    if (p.bill_id !== bill.id || p.amount == null) continue;
    if (p.month === month) return { amount: Number(p.amount), source: "month" };
    if (p.month < month && p.paid_date != null && (!last || p.month > last.month)) last = p;
  }
  if (last) return { amount: Number(last.amount), source: "last", fromMonth: last.month };
  if (bill.amount != null) return { amount: Number(bill.amount), source: "estimate" };
  return { amount: null, source: "none" };
}

/** Los servicios que vencen en `month`, ordenados por fecha. */
export function billsForMonth(
  bills: Bill[],
  payments: BillPaymentRow[],
  month: string
): BillOccurrence[] {
  const byKey = new Map(payments.map((p) => [`${p.bill_id}:${p.month}`, p]));
  return bills
    .filter((b) => billAppliesTo(b, month))
    .map((bill) => {
      const p = byKey.get(`${bill.id}:${month}`);
      const a = billAmountForMonth(bill, payments, month);
      return {
        bill,
        month,
        dueDateKey: billDueDateKey(month, bill.due_day),
        // Una fila sin fecha de pago es sólo el monto del mes.
        paid: p?.paid_date != null,
        paidDate: p?.paid_date ?? null,
        amount: a.amount,
        amountSource: a.source,
        amountFromMonth: a.fromMonth,
      };
    })
    .sort((a, b) => a.dueDateKey.localeCompare(b.dueDateKey) || a.bill.name.localeCompare(b.bill.name));
}

/** Un servicio pagado con tarjeta, en el resumen que lo cobra. */
export interface CardBillCharge {
  billId: string;
  name: string;
  cardId: string;
  /** Mes en que vence el servicio. */
  billMonth: string;
  amount: number;
  /** Período de la tarjeta en que entra (clave de cierre "YYYY-MM"). */
  periodKey: string;
  /** Vencimiento de ese resumen, "YYYY-MM-DD", y su mes. */
  cardDueDateKey: string;
  cardDueMonth: string;
  closeDateKey: string;
}

/**
 * Servicios con tarjeta de los meses `months`: cada uno entra en el período
 * de la tarjeta en que cae su vencimiento y se paga cuando vence ese resumen.
 * Sólo los en pesos con monto (el resumen se suma en pesos).
 */
export function cardBillCharges(
  bills: Bill[],
  payments: BillPaymentRow[],
  cards: (CardForPeriod & { id: string })[],
  months: string[]
): CardBillCharge[] {
  const cardById = new Map(cards.map((c) => [c.id, c]));
  const out: CardBillCharge[] = [];
  for (const bill of bills) {
    const card = bill.card_id ? cardById.get(bill.card_id) : undefined;
    if (!card || bill.currency !== "ARS") continue;
    for (const month of months) {
      if (!billAppliesTo(bill, month)) continue;
      const { amount } = billAmountForMonth(bill, payments, month);
      if (amount == null || amount <= 0) continue;
      const period = getPeriodForDate(card, parseLocalDate(billDueDateKey(month, bill.due_day)));
      out.push({
        billId: bill.id,
        name: bill.name,
        cardId: card.id,
        billMonth: month,
        amount,
        periodKey: period.key,
        cardDueDateKey: format(period.due, "yyyy-MM-dd"),
        cardDueMonth: format(period.due, "yyyy-MM"),
        closeDateKey: format(period.end, "yyyy-MM-dd"),
      });
    }
  }
  return out;
}

/**
 * Suma los servicios con tarjeta al resumen de cada mes (en el lugar):
 * al renglón de la tarjeta si ya está, si no agrega uno con sólo servicios.
 */
export function addCardBillsToDues(
  dues: Record<string, { cards: PeriodDetailCard[] }>,
  charges: CardBillCharge[],
  cards: Card[],
  paidCardPeriods: Set<string>,
  today: string
) {
  const cardById = new Map(cards.map((c) => [c.id, c]));
  for (const ch of charges) {
    const month = dues[ch.cardDueMonth];
    const card = cardById.get(ch.cardId);
    if (!month || !card) continue;
    let row = month.cards.find((c) => c.cardId === ch.cardId && c.periodKey === ch.periodKey);
    if (!row) {
      row = {
        cardId: card.id,
        name: card.bank || card.name,
        lastFour: card.last_four,
        cardType: card.type,
        accent: card.color || "#6366f1",
        closeDateKey: ch.closeDateKey,
        dueDateKey: ch.cardDueDateKey,
        amount: 0,
        status: paidCardPeriods.has(`${card.id}:${ch.periodKey}`)
          ? "paid"
          : ch.cardDueDateKey < today
            ? "overdue"
            : "pending",
        periodKey: ch.periodKey,
        offset: 0,
      };
      month.cards.push(row);
    }
    row.amount += ch.amount;
    row.services = [...(row.services ?? []), ch.name];
  }
}
