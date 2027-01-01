/**
 * lib/budget/categories.ts
 *
 * Lo gastado en cada categoría por mes, para los renglones del presupuesto
 * conectados a una o más categorías (ej. "Hogar": Servicios + Expensas).
 *
 * - Gastado (inCards / items): SÓLO consumos de tarjeta, en el mes en que
 *   VENCE el resumen (cuando se pagan). Ya se restan en "Tarjetas y préstamos".
 * - Previsto (planned): vencimientos de esas categorías que todavía no tienen
 *   consumo cargado ni están marcados como pagados. No suman al gastado: el mismo pago no se cuenta dos veces
 *   (el vencimiento y el consumo con que se pagó). Los con tarjeta caen en el
 *   mes en que vence ese resumen; los en efectivo, en su mes y mientras no
 *   estén pagados.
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
import {
  billOccurrenceKey,
  billsForMonth,
  cardBillCharges,
  type BillLinks,
  type BillPaymentRow,
} from "@/lib/bills";
import type { Bill, Card, Expense } from "@/lib/supabase/database.types";

export interface CategorySpend {
  /** Gastado: sólo consumos de tarjeta. */
  inCards: number;
  /** Los consumos que suman, para mostrar el detalle del renglón. */
  items: CategorySpendItem[];
  /** Vencimientos sin consumo cargado: se muestran aparte y no suman. */
  planned: CategorySpendItem[];
}

export interface CategorySpendItem {
  /** Único por consumo y resumen (o vencimiento y mes): para no repetirlo. */
  key: string;
  /** Consumo de tarjeta o vencimiento previsto. */
  type: "card" | "bill";
  /** Consumo: id del gasto (para abrir su detalle). */
  expenseId?: string;
  name: string;
  /** Tarjeta, cuota, "Servicio"… */
  detail: string;
  /** Su categoría, para los renglones con varias ("Expensas"). */
  category?: string;
  /** Vencimiento previsto: para cargar su consumo con un toque. */
  categoryId?: string | null;
  cardId?: string | null;
  amount: number;
  /** Para ordenar (fecha de compra, o vencimiento del servicio). */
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
  links,
  categoryLabel,
  includeRefunds = false,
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
  /** Vencimientos ya pagados con un consumo (ver matchBillExpenses). */
  links?: BillLinks;
  /** id de categoría → nombre para mostrar. */
  categoryLabel?: Map<string, string>;
  /** Que las devoluciones (consumos en negativo) resten, en vez de no contarse. */
  includeRefunds?: boolean;
}): CategorySpendByMonth {
  const out: CategorySpendByMonth = {};
  const counts = (amount: number) => amount > 0 || (includeRefunds && amount < 0);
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
    key: "items" | "planned",
    item: Omit<CategorySpendItem, "category">
  ) => {
    if (!counts(item.amount)) return;
    const byCat = (out[month] ??= {});
    for (const t of targets(cat)) {
      const s = (byCat[t] ??= { inCards: 0, items: [], planned: [] });
      if (key === "items") s.inCards += item.amount;
      s[key].push({ ...item, category: categoryLabel?.get(cat) });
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
        if (!counts(amount)) continue;
        const idx = getInstallmentIndexInPeriod(e, period);
        const cuota = !e.recurring && e.installments > 1 && idx >= 0 ? `Cuota ${idx + 1}/${e.installments}` : null;
        add(month, e.category_id!, "items", {
          key: `card:${e.id}:${period.key}`,
          type: "card",
          expenseId: e.id,
          name: e.description,
          detail: [card.name, cuota].filter(Boolean).join(" · "),
          amount,
          date: e.expense_date,
        });
      }
    }
  }

  // Vencimientos sin consumo: previstos. En efectivo en su mes (si no se
  // pagaron); con tarjeta, cuando vence el resumen en que entran.
  const catBills = bills.filter((b) => targets(b.category_id).length > 0 && b.currency === "ARS");
  const cardIds = new Set(cards.map((c) => c.id));
  const viaCard = (b: Bill) => b.card_id != null && cardIds.has(b.card_id);
  const cash = catBills.filter((b) => !viaCard(b));
  for (const month of months) {
    // Pagados a mano o con un consumo vinculado (ej. pagado con una tarjeta).
    for (const o of billsForMonth(cash, payments, month, links)) {
      if (o.paid) continue;
      add(month, o.bill.category_id!, "planned", {
        key: `bill:${o.bill.id}:${month}`,
        type: "bill",
        name: o.bill.name,
        detail: "Vencimiento",
        categoryId: o.bill.category_id ?? null,
        amount: o.amount ?? 0,
        date: o.dueDateKey,
      });
    }
  }
  const byId = new Map(catBills.map((b) => [b.id, b]));
  // Marcado como pagado a mano: ya no se espera nada, aunque no haya consumo.
  const markedPaid = new Set(
    payments.filter((p) => p.paid_date != null).map((p) => billOccurrenceKey(p.bill_id, p.month))
  );
  for (const ch of cardBillCharges(catBills.filter(viaCard), payments, cards, months)) {
    const key = billOccurrenceKey(ch.billId, ch.billMonth);
    if (links?.has(key) || markedPaid.has(key)) continue;
    const bill = byId.get(ch.billId)!;
    const card = cards.find((c) => c.id === bill.card_id);
    add(ch.cardDueMonth, bill.category_id!, "planned", {
      key: `bill:${bill.id}:${ch.billMonth}`,
      type: "bill",
      name: bill.name,
      categoryId: bill.category_id ?? null,
      cardId: bill.card_id,
      detail: card ? `Vencimiento · ${card.bank || card.name}` : "Vencimiento",
      amount: ch.amount,
      date: `${ch.billMonth}-${String(bill.due_day).padStart(2, "0")}`,
    });
  }

  return out;
}
