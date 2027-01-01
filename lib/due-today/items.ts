import { billsForMonth, matchBillExpenses, type BillPaymentRow } from "@/lib/bills";
import { formatDate } from "@/lib/utils";
import { computeDuesByMonth } from "@/lib/vencimientos";
import type {
  Bill,
  Card,
  Category,
  Currency,
  Expense,
  Loan,
  LoanInstallment,
  Titular,
} from "@/lib/supabase/database.types";

/** Algo que vence hoy y no está pagado. */
export interface DueTodayItem {
  key: string;
  name: string;
  detail: string;
  /** null = servicio sin monto cargado. */
  amount: number | null;
  currency: Currency;
  href: string;
}

export interface DueToday {
  /** "YYYY-MM-DD" en Argentina. */
  day: string;
  items: DueTodayItem[];
}

interface DueTodayParams {
  cards: Card[];
  expenses: Expense[];
  loans: Loan[];
  installments: LoanInstallment[];
  bills: Bill[];
  billPayments: BillPaymentRow[];
  paidCardPeriods: Set<string>;
  categories: Pick<Category, "id" | "parent_id">[];
  titulares: Pick<Titular, "id" | "name">[];
  now: Date;
}

/**
 * Tarjetas, cuotas de préstamos y servicios que vencen hoy y siguen sin pagar,
 * con las mismas reglas que Vencimientos. Incluye a todos los titulares; si
 * hay más de uno, dice de quién es.
 */
export function dueTodayItems(p: DueTodayParams): DueToday {
  const day = formatDate(p.now, "yyyy-MM-dd");
  const month = day.slice(0, 7);

  const owner = new Map(p.titulares.length > 1 ? p.titulares.map((t) => [t.id, t.name]) : []);
  const withOwner = (text: string, titularId: string | null | undefined) => {
    const name = titularId ? owner.get(titularId) : undefined;
    return name ? `${text} · ${name}` : text;
  };
  const cardTitular = new Map(p.cards.map((c) => [c.id, c.titular_id]));
  const loanTitular = new Map(p.loans.map((l) => [l.id, l.titular_id]));

  const dues = computeDuesByMonth(
    {
      cards: p.cards,
      expenses: p.expenses,
      loans: p.loans,
      allInstallments: p.installments,
      paidCardPeriods: p.paidCardPeriods,
      now: p.now,
    },
    [month]
  )[month];

  const links = matchBillExpenses({
    bills: p.bills,
    payments: p.billPayments,
    expenses: p.expenses,
    cards: p.cards,
    months: [month],
    parentOf: new Map(
      p.categories.filter((c) => c.parent_id).map((c) => [c.id, c.parent_id!] as const)
    ),
  });

  const items: DueTodayItem[] = [
    ...dues.cards
      .filter((c) => c.dueDateKey === day && c.status !== "paid")
      .map((c) => ({
        key: `card:${c.cardId}:${c.periodKey}`,
        name: c.name,
        detail: withOwner(`Tarjeta ${c.lastFour}`, cardTitular.get(c.cardId)),
        amount: c.amount,
        currency: "ARS" as const,
        href: `/cards/${c.cardId}`,
      })),
    ...dues.loans
      .filter((l) => l.dueDateKey === day && l.status !== "paid")
      .map((l) => ({
        key: `loan:${l.installmentId}`,
        name: l.name,
        detail: withOwner(
          `Préstamo · cuota ${l.installmentNumber} de ${l.totalInstallments}`,
          loanTitular.get(l.loanId)
        ),
        amount: l.amount,
        currency: "ARS" as const,
        href: `/prestamos/${l.loanId}`,
      })),
    ...billsForMonth(p.bills, p.billPayments, month, links)
      .filter((b) => b.dueDateKey === day && !b.paid)
      .map((b) => ({
        key: `bill:${b.bill.id}:${month}`,
        name: b.bill.name,
        detail: "Servicio",
        amount: b.amount,
        currency: b.bill.currency,
        href: "/vencimientos",
      })),
  ];

  return { day, items };
}

/** Título: "Hoy vence ICBC" / "Hoy vencen 3 pagos". */
export function dueTodayTitle(items: Pick<DueTodayItem, "name">[]): string {
  return items.length === 1 ? `Hoy vence ${items[0].name}` : `Hoy vencen ${items.length} pagos`;
}

/**
 * Notificación del celular. Sin importes: se lee con la pantalla bloqueada.
 */
export function dueTodayNotification({ day, items }: DueToday) {
  return {
    title: dueTodayTitle(items),
    body:
      items.length === 1
        ? `${items[0].detail}. Tocá para verlo.`
        : items.map((i) => i.name).join(", "),
    url: "/vencimientos",
    tag: `vence-${day}`,
  };
}
