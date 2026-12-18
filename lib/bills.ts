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
 * (matchBillExpenses). Al pagarlo con una tarjeta desde Vencimientos (con o
 * sin `card_id`) se carga el consumo y se guarda en `expense_id`.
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
  /**
   * Consumo de tarjeta con que se pagó (migración 0036). Pagado mientras el
   * consumo exista: al borrarlo queda en null y vuelve a "No pagado".
   */
  expense_id?: string | null;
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
    const paid = p.paid_date != null || p.expense_id != null;
    if (p.month < month && paid && (!last || p.month > last.month)) last = p;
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

/** Raíz de la familia de una categoría: su madre, o ella misma. */
function categoryRoot(cat: string | null | undefined, parentOf?: Map<string, string>): string | null {
  if (!cat) return null;
  return parentOf?.get(cat) ?? cat;
}

/**
 * Vincula cada vencimiento con el consumo que lo paga. Se recalcula siempre
 * (no se guarda), así que al borrar el consumo vuelve solo a "No pagado".
 * Se busca por pasos, cada uno para TODOS los vencimientos antes del
 * siguiente (así un mes no se queda con el consumo de otro cuando se corre
 * el cierre de la tarjeta):
 *  1. El consumo guardado al pagar con tarjeta (bill_payments.expense_id),
 *     aunque el servicio no tenga tarjeta o el consumo sea de otro mes.
 *  2. Misma tarjeta y fecha del consumo en el mes del vencimiento.
 *  3. Misma tarjeta y mismo resumen.
 *  4. Otra tarjeta: nombre igual, misma familia de categorías y fecha en el
 *     mismo mes.
 * En 2 y 3 alcanza con el nombre igual (sin importar la categoría), o
 * parecido y de la misma familia (la madre y sus subcategorías).
 *
 * Un consumo paga un solo vencimiento (un fijo mensual, uno por mes); si hay
 * varios candidatos, el de fecha más cercana al vencimiento.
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
  const expenseById = new Map(expenses.map((e) => [e.id, e]));
  const savedExpense = new Map<string, string>();
  for (const p of payments) {
    if (p.expense_id && !p.skipped) savedExpense.set(billOccurrenceKey(p.bill_id, p.month), p.expense_id);
  }

  const occurrences = bills
    .flatMap((bill) =>
      months
        .filter((m) => billAppliesTo(bill, m) && !skipped.has(billOccurrenceKey(bill.id, m)))
        .map((month) => ({
          bill,
          month,
          key: billOccurrenceKey(bill.id, month),
          due: billDueDateKey(month, bill.due_day),
        }))
    )
    .sort((a, b) => a.due.localeCompare(b.due) || a.bill.name.localeCompare(b.bill.name));

  const usedKey = (e: LinkableExpense, month: string) => (e.recurring ? `${e.id}:${month}` : e.id);
  const dateOf = (e: LinkableExpense) => String(e.expense_date).slice(0, 10);
  const link = (o: (typeof occurrences)[number], e: LinkableExpense) => {
    used.add(usedKey(e, o.month));
    links.set(o.key, {
      expenseId: e.id,
      description: e.description,
      date: e.recurring ? o.due : dateOf(e),
    });
  };

  // 1. El consumo guardado.
  for (const o of occurrences) {
    const id = savedExpense.get(o.key);
    const e = id ? expenseById.get(id) : undefined;
    if (!e || used.has(usedKey(e, o.month))) continue;
    link(o, e);
  }

  const familyOf = (cat: string | null | undefined) => categoryRoot(cat, parentOf);
  const sameFamily = (a: string | null | undefined, b: string | null | undefined) =>
    familyOf(a) === familyOf(b);
  // Cada nombre se normaliza una sola vez: se compara cada servicio contra
  // todos los consumos (antes eran ~800k normalizaciones por pantalla).
  const normalized = new Map<string, string>();
  const norm = (s: string) => {
    let n = normalized.get(s);
    if (n === undefined) {
      n = normalizeName(s);
      normalized.set(s, n);
    }
    return n;
  };
  const sameName = (a: string, b: string) => {
    const x = norm(a);
    return x !== "" && x === norm(b);
  };
  const byCard = new Map<string, LinkableExpense[]>();
  for (const e of expenses) {
    const list = byCard.get(e.card_id);
    if (list) list.push(e);
    else byCard.set(e.card_id, [e]);
  }

  // Candidatos de cada servicio en su tarjeta (pasos 2 y 3): una sola vez.
  const candidates = new Map<string, LinkableExpense[]>();
  const sameCardCandidates = (bill: Bill) => {
    let list = candidates.get(bill.id);
    if (!list) {
      list = (byCard.get(bill.card_id!) ?? []).filter(
        (e) =>
          sameName(bill.name, e.description) ||
          (similarBillName(bill.name, e.description) && sameFamily(e.category_id, bill.category_id))
      );
      candidates.set(bill.id, list);
    }
    return list;
  };

  /** Un paso: para cada vencimiento sin consumo, el candidato más cercano. */
  const step = (
    eligible: (o: (typeof occurrences)[number]) => boolean,
    candidatesOf: (o: (typeof occurrences)[number]) => LinkableExpense[],
    accepts: (o: (typeof occurrences)[number], e: LinkableExpense) => boolean
  ) => {
    for (const o of occurrences) {
      if (links.has(o.key) || !eligible(o)) continue;
      const dueTime = parseLocalDate(o.due).getTime();
      let best: { e: LinkableExpense; dist: number } | null = null;
      for (const e of candidatesOf(o)) {
        if (used.has(usedKey(e, o.month)) || !accepts(o, e)) continue;
        const dist = Math.abs(parseLocalDate(dateOf(e)).getTime() - dueTime);
        if (!best || dist < best.dist) best = { e, dist };
      }
      if (best) link(o, best.e);
    }
  };
  const inMonth = (o: { month: string }, e: LinkableExpense) =>
    !e.recurring && dateOf(e).slice(0, 7) === o.month;
  const withCard = (o: { bill: Bill }) => o.bill.card_id != null && cardById.has(o.bill.card_id);

  // 2. Misma tarjeta, fecha en el mismo mes.
  step(withCard, (o) => sameCardCandidates(o.bill), inMonth);

  // 3. Misma tarjeta, mismo resumen.
  step(
    withCard,
    (o) => sameCardCandidates(o.bill),
    (o, e) => {
      const period = getPeriodForDate(cardById.get(o.bill.card_id!)!, parseLocalDate(o.due));
      return getAmountInPeriodArs(e, period) > 0;
    }
  );

  // 4. Otra tarjeta: nombre igual, misma familia y mismo mes. Los
  // candidatos sólo dependen del servicio: se buscan una vez por servicio.
  const otherCardCandidates = new Map<string, LinkableExpense[]>();
  step(
    withCard,
    (o) => {
      let list = otherCardCandidates.get(o.bill.id);
      if (!list) {
        list = expenses.filter(
          (e) => e.card_id !== o.bill.card_id && sameName(o.bill.name, e.description)
        );
        otherCardCandidates.set(o.bill.id, list);
      }
      return list;
    },
    (o, e) => inMonth(o, e) && sameFamily(e.category_id, o.bill.category_id)
  );

  return links;
}
