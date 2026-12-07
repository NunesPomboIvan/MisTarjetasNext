/**
 * lib/budget/categories.ts
 *
 * Lo gastado en cada categoría por mes, para los renglones del presupuesto
 * conectados a una categoría (ej. "Comida": $600.000 para el mes).
 *
 * - inCards: consumos de tarjeta, en el mes en que VENCE el resumen (cuando se
 *   pagan). Ya se restan en "Tarjetas y préstamos".
 * - outside: servicios de Vencimientos. Los en efectivo en su mes; los con
 *   tarjeta en el mes en que vence ese resumen. No se restan en otro lado.
 *
 * Sólo pesos: los servicios en dólares no se cuentan.
 */
import { format } from "date-fns";
import { getAmountInPeriodArs, getPeriodByOffset } from "@/lib/periods/calculate";
import { billsForMonth, cardBillCharges, type BillPaymentRow } from "@/lib/bills";
import type { Bill, Card, Expense } from "@/lib/supabase/database.types";

export interface CategorySpend {
  inCards: number;
  outside: number;
}

/** mes "YYYY-MM" → categoría → gastado. */
export type CategorySpendByMonth = Record<string, Record<string, CategorySpend>>;

/** Misma ventana de períodos que "Tarjetas y préstamos" (computeMonthlyTotals). */
const PAST_PERIODS = 6;
const FUTURE_PERIODS = 18;

export function computeCategorySpend({
  categoryIds,
  cards,
  expenses,
  bills,
  payments,
  months,
}: {
  /** Sólo las categorías conectadas a algún renglón. */
  categoryIds: string[];
  cards: Card[];
  expenses: Expense[];
  bills: Bill[];
  payments: BillPaymentRow[];
  /** Meses en que se buscan servicios. */
  months: string[];
}): CategorySpendByMonth {
  const out: CategorySpendByMonth = {};
  if (categoryIds.length === 0) return out;
  const wanted = new Set(categoryIds);
  const add = (month: string, cat: string, key: keyof CategorySpend, amount: number) => {
    if (!(amount > 0)) return;
    const byCat = (out[month] ??= {});
    const s = (byCat[cat] ??= { inCards: 0, outside: 0 });
    s[key] += amount;
  };

  // Consumos de tarjeta: cada cuota en el mes en que vence su resumen.
  const relevant = expenses.filter((e) => e.category_id && wanted.has(e.category_id));
  for (const card of cards) {
    const cardExpenses = relevant.filter((e) => e.card_id === card.id);
    if (cardExpenses.length === 0) continue;
    for (let off = -PAST_PERIODS; off <= FUTURE_PERIODS; off++) {
      const period = getPeriodByOffset(card, off);
      const month = format(period.due, "yyyy-MM");
      for (const e of cardExpenses) add(month, e.category_id!, "inCards", getAmountInPeriodArs(e, period));
    }
  }

  // Servicios: en efectivo en su mes; con tarjeta, cuando vence el resumen.
  const catBills = bills.filter(
    (b) => b.category_id && wanted.has(b.category_id) && b.currency === "ARS"
  );
  const cardIds = new Set(cards.map((c) => c.id));
  const viaCard = (b: Bill) => b.card_id != null && cardIds.has(b.card_id);
  const cash = catBills.filter((b) => !viaCard(b));
  for (const month of months) {
    for (const o of billsForMonth(cash, payments, month)) {
      add(month, o.bill.category_id!, "outside", o.amount ?? 0);
    }
  }
  const byId = new Map(catBills.map((b) => [b.id, b]));
  for (const ch of cardBillCharges(catBills.filter(viaCard), payments, cards, months)) {
    add(ch.cardDueMonth, byId.get(ch.billId)!.category_id!, "outside", ch.amount);
  }

  return out;
}
