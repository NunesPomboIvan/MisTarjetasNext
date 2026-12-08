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
 *
 * Subcategorías: lo gastado en una subcategoría cuenta para su renglón y
 * también para el de su madre (ej. Combustible suma en Transporte).
 */
import { format } from "date-fns";
import {
  getAmountInPeriodArs,
  getInstallmentIndexInPeriod,
  getPeriodByOffset,
} from "@/lib/periods/calculate";
import { billsForMonth, cardBillCharges, type BillPaymentRow } from "@/lib/bills";
import type { Bill, Card, Expense } from "@/lib/supabase/database.types";

export interface CategorySpend {
  inCards: number;
  outside: number;
  /** Los consumos que suman, para mostrar el detalle del renglón. */
  items: CategorySpendItem[];
}

export interface CategorySpendItem {
  /** Consumo de tarjeta o servicio de Vencimientos. */
  type: "card" | "bill";
  /** Consumo: id del gasto (para abrir su detalle). */
  expenseId?: string;
  name: string;
  /** Tarjeta, cuota, "Servicio"… */
  detail: string;
  amount: number;
  /** Para ordenar (fecha de compra, o mes del servicio). */
  date: string;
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
  parentOf,
}: {
  /** Sólo las categorías conectadas a algún renglón. */
  categoryIds: string[];
  cards: Card[];
  expenses: Expense[];
  bills: Bill[];
  payments: BillPaymentRow[];
  /** Meses en que se buscan servicios. */
  months: string[];
  /** id de categoría → id de su madre (sólo las subcategorías). */
  parentOf?: Map<string, string>;
}): CategorySpendByMonth {
  const out: CategorySpendByMonth = {};
  if (categoryIds.length === 0) return out;
  const wanted = new Set(categoryIds);
  // Renglones a los que suma una categoría: ella y su madre.
  const targets = (cat: string | null | undefined): string[] => {
    if (!cat) return [];
    const parent = parentOf?.get(cat);
    return [cat, ...(parent ? [parent] : [])].filter((c) => wanted.has(c));
  };
  const add = (
    month: string,
    cat: string,
    key: "inCards" | "outside",
    amount: number,
    item: Omit<CategorySpendItem, "amount">
  ) => {
    if (!(amount > 0)) return;
    const byCat = (out[month] ??= {});
    for (const t of targets(cat)) {
      const s = (byCat[t] ??= { inCards: 0, outside: 0, items: [] });
      s[key] += amount;
      s.items.push({ ...item, amount });
    }
  };

  // Consumos de tarjeta: cada cuota en el mes en que vence su resumen.
  const relevant = expenses.filter((e) => targets(e.category_id).length > 0);
  for (const card of cards) {
    const cardExpenses = relevant.filter((e) => e.card_id === card.id);
    if (cardExpenses.length === 0) continue;
    for (let off = -PAST_PERIODS; off <= FUTURE_PERIODS; off++) {
      const period = getPeriodByOffset(card, off);
      const month = format(period.due, "yyyy-MM");
      for (const e of cardExpenses) {
        const amount = getAmountInPeriodArs(e, period);
        if (!(amount > 0)) continue;
        const idx = getInstallmentIndexInPeriod(e, period);
        const cuota = !e.recurring && e.installments > 1 && idx >= 0 ? `Cuota ${idx + 1}/${e.installments}` : null;
        add(month, e.category_id!, "inCards", amount, {
          type: "card",
          expenseId: e.id,
          name: e.description,
          detail: [card.name, cuota].filter(Boolean).join(" · "),
          date: e.expense_date,
        });
      }
    }
  }

  // Servicios: en efectivo en su mes; con tarjeta, cuando vence el resumen.
  const catBills = bills.filter(
    (b) => targets(b.category_id).length > 0 && b.currency === "ARS"
  );
  const cardIds = new Set(cards.map((c) => c.id));
  const viaCard = (b: Bill) => b.card_id != null && cardIds.has(b.card_id);
  const cash = catBills.filter((b) => !viaCard(b));
  for (const month of months) {
    for (const o of billsForMonth(cash, payments, month)) {
      add(month, o.bill.category_id!, "outside", o.amount ?? 0, {
        type: "bill",
        name: o.bill.name,
        detail: "Servicio",
        date: `${month}-${String(o.bill.due_day).padStart(2, "0")}`,
      });
    }
  }
  const byId = new Map(catBills.map((b) => [b.id, b]));
  for (const ch of cardBillCharges(catBills.filter(viaCard), payments, cards, months)) {
    const bill = byId.get(ch.billId)!;
    const card = cards.find((c) => c.id === bill.card_id);
    add(ch.cardDueMonth, bill.category_id!, "outside", ch.amount, {
      type: "bill",
      name: bill.name,
      detail: card ? `Servicio · ${card.name}` : "Servicio",
      date: `${ch.cardDueMonth}-01`,
    });
  }

  return out;
}
