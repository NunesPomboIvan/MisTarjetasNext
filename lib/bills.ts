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
 * Medio de pago: con `card_id` el servicio se paga con esa tarjeta, pero NO es
 * débito automático: lo pagás vos y cargás el consumo en la tarjeta. Se tilda
 * como cualquier otro, o queda pagado solo cuando aparece el consumo
 * (matchBillExpenses).
 *
 * "Eliminar solo este mes": una fila de bill_payments con `skipped` borra esa
 * ocurrencia sin tocar la serie.
 */
import { format } from "date-fns";
import {
  getAmountInPeriodArs,
  getPeriodForDate,
  parseLocalDate,
  type CardForPeriod,
  type ExpenseForPeriod,
} from "@/lib/periods/calculate";
import type { PeriodDetailCard } from "@/lib/vencimientos";
import type { Bill, BillPayment, Card, Expense } from "@/lib/supabase/database.types";

export type BillPaymentRow = Pick<BillPayment, "bill_id" | "month" | "paid_date"> & {
  amount?: number | null;
  /** "Eliminar solo este mes" (migración 0028; sin ella no viene). */
  skipped?: boolean | null;
};

/** Un vencimiento pagado con un consumo cargado en la tarjeta. */
export interface BillExpenseLink {
  expenseId: string;
  description: string;
  /** Fecha del consumo, "YYYY-MM-DD". */
  date: string;
}

/** "bill_id:month" → consumo que lo paga. */
export type BillLinks = Map<string, BillExpenseLink>;

export const billOccurrenceKey = (billId: string, month: string) => `${billId}:${month}`;

/** Ocurrencias borradas con "Solo este mes", como "bill_id:month". */
export function skippedOccurrences(payments: BillPaymentRow[]): Set<string> {
  return new Set(payments.filter((p) => p.skipped).map((p) => billOccurrenceKey(p.bill_id, p.month)));
}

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
  /** Consumo de tarjeta que lo paga (ver matchBillExpenses). */
  linkedExpense?: BillExpenseLink;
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
    if (p.bill_id !== bill.id || p.amount == null || p.skipped) continue;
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
  month: string,
  /** Consumos que pagan cada vencimiento: lo dejan pagado. */
  links?: BillLinks
): BillOccurrence[] {
  const byKey = new Map(payments.map((p) => [billOccurrenceKey(p.bill_id, p.month), p]));
  return bills
    .filter((b) => billAppliesTo(b, month) && !byKey.get(billOccurrenceKey(b.id, month))?.skipped)
    .map((bill) => {
      const p = byKey.get(billOccurrenceKey(bill.id, month));
      const a = billAmountForMonth(bill, payments, month);
      const link = links?.get(billOccurrenceKey(bill.id, month));
      return {
        bill,
        month,
        dueDateKey: billDueDateKey(month, bill.due_day),
        // Una fila sin fecha de pago es sólo el monto del mes. Con un consumo
        // vinculado queda pagado aunque no se haya tildado.
        paid: p?.paid_date != null || link != null,
        paidDate: p?.paid_date ?? link?.date ?? null,
        amount: a.amount,
        amountSource: a.source,
        amountFromMonth: a.fromMonth,
        linkedExpense: link,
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
  const skipped = skippedOccurrences(payments);
  const out: CardBillCharge[] = [];
  for (const bill of bills) {
    const card = bill.card_id ? cardById.get(bill.card_id) : undefined;
    if (!card || bill.currency !== "ARS") continue;
    for (const month of months) {
      if (!billAppliesTo(bill, month) || skipped.has(billOccurrenceKey(bill.id, month))) continue;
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

/** Nombre para comparar: sin tildes, minúsculas, sólo letras y números. */
function normalizeName(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/**
 * ¿Mismo servicio? Igual, o uno contiene al otro como palabras enteras
 * ("Telecom Personal" ↔ "Personal", "Metrogas" ↔ "Metrogas SA"). Con menos
 * de 4 letras no alcanza para estar seguro.
 */
export function similarBillName(a: string, b: string): boolean {
  const x = normalizeName(a);
  const y = normalizeName(b);
  if (!x || !y) return false;
  if (x === y) return true;
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  return short.length >= 4 && ` ${long} `.includes(` ${short} `);
}

type LinkableExpense = Pick<
  Expense,
  "id" | "card_id" | "category_id" | "description" | "expense_date" | "recurring"
> &
  ExpenseForPeriod & { installment_amount: number };

/**
 * Vincula cada vencimiento con tarjeta con el consumo que lo paga: misma
 * tarjeta, misma categoría (o una subcategoría de ella), nombre igual o
 * parecido y del mismo mes (fecha del consumo en el mes del vencimiento, o
 * cae en el mismo resumen). No se guarda: se recalcula siempre, así que al
 * borrar el consumo el vencimiento vuelve solo a "No pagado".
 *
 * Un consumo paga un solo vencimiento por mes; si hay varios candidatos, el
 * de fecha más cercana al vencimiento.
 */
export function matchBillExpenses({
  bills,
  payments,
  expenses,
  cards,
  months,
  parentOf,
}: {
  bills: Bill[];
  payments: BillPaymentRow[];
  expenses: LinkableExpense[];
  cards: (CardForPeriod & { id: string })[];
  months: string[];
  /** id de categoría → id de su madre (subcategorías). */
  parentOf?: Map<string, string>;
}): BillLinks {
  const links: BillLinks = new Map();
  const cardById = new Map(cards.map((c) => [c.id, c]));
  const skipped = skippedOccurrences(payments);
  const used = new Set<string>();
  const byCard = new Map<string, LinkableExpense[]>();
  for (const e of expenses) byCard.set(e.card_id, [...(byCard.get(e.card_id) ?? []), e]);

  const occurrences = bills
    .filter((b) => b.card_id && cardById.has(b.card_id))
    .flatMap((bill) =>
      months
        .filter((m) => billAppliesTo(bill, m) && !skipped.has(billOccurrenceKey(bill.id, m)))
        .map((month) => ({ bill, month, due: billDueDateKey(month, bill.due_day) }))
    )
    .sort((a, b) => a.due.localeCompare(b.due) || a.bill.name.localeCompare(b.bill.name));

  // Candidatos de cada servicio (tarjeta, categoría y nombre): una sola vez.
  const candidates = new Map<string, LinkableExpense[]>();
  const candidatesOf = (bill: Bill) => {
    let list = candidates.get(bill.id);
    if (!list) {
      list = (byCard.get(bill.card_id!) ?? []).filter((e) => {
        const cat = e.category_id ?? null;
        const sameCategory =
          cat === (bill.category_id ?? null) || (cat != null && parentOf?.get(cat) === bill.category_id);
        return sameCategory && similarBillName(bill.name, e.description);
      });
      candidates.set(bill.id, list);
    }
    return list;
  };

  for (const { bill, month, due } of occurrences) {
    const list = candidatesOf(bill);
    if (list.length === 0) continue;
    const card = cardById.get(bill.card_id!)!;
    const period = getPeriodForDate(card, parseLocalDate(due));
    const dueTime = parseLocalDate(due).getTime();
    let best: { e: LinkableExpense; key: string; dist: number } | null = null;
    for (const e of list) {
      const date = String(e.expense_date).slice(0, 10);
      const sameMonth = !e.recurring && date.slice(0, 7) === month;
      if (!sameMonth && !(getAmountInPeriodArs(e, period) > 0)) continue;
      // Un fijo mensual paga un vencimiento por mes.
      const key = e.recurring ? `${e.id}:${month}` : e.id;
      if (used.has(key)) continue;
      const dist = Math.abs(parseLocalDate(date).getTime() - dueTime);
      if (!best || dist < best.dist) best = { e, key, dist };
    }
    if (!best) continue;
    used.add(best.key);
    links.set(billOccurrenceKey(bill.id, month), {
      expenseId: best.e.id,
      description: best.e.description,
      date: best.e.recurring ? due : String(best.e.expense_date).slice(0, 10),
    });
  }
  return links;
}
