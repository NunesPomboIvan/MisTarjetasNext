/**
 * lib/expenses/recurring.ts
 *
 * Gastos fijos (Finanzas → Gastos fijos): los consumos fijos mensuales de las
 * tarjetas, con su importe mes a mes. Cada mes es el período de la tarjeta
 * (mes de cierre), igual que en la pantalla de la tarjeta.
 */
import {
  getCurrentPeriod,
  getInstallmentAmountForIndex,
  getInstallmentPeriod,
  toArs,
  type CardForPeriod,
  type ExpenseForPeriod,
} from "@/lib/periods/calculate";
import { shiftMonthKey } from "@/lib/vencimientos";

type RecurringExpense = ExpenseForPeriod & { installment_amount: number };

export interface RecurringMonth {
  /** Índice 0-based desde el primer mes. */
  index: number;
  /** "YYYY-MM" (mes de cierre). */
  key: string;
  amount: number;
  /** Mes borrado con "Eliminar solo este período". */
  excluded: boolean;
}

export interface RecurringSummary {
  startKey: string;
  /** Mes en curso de la tarjeta; negativo si todavía no empezó. */
  currentIndex: number;
  /** Importe del mes en curso (o del primero, si no empezó). */
  currentAmount: number;
  /** Lo que suma al total del mes en curso, en pesos. */
  currentArs: number;
  /** Primer cambio de importe ya programado para más adelante. */
  nextChange: RecurringMonth | null;
  /** Del primero al actual, más los que vienen con importe distinto. */
  months: RecurringMonth[];
}

function monthsBetween(from: string, to: string): number {
  const [fy, fm] = from.split("-").map(Number);
  const [ty, tm] = to.split("-").map(Number);
  return (ty - fy) * 12 + (tm - fm);
}

export function summarizeRecurring(card: CardForPeriod, expense: RecurringExpense): RecurringSummary {
  const startKey = getInstallmentPeriod(card, expense, 0).key;
  const currentIndex = monthsBetween(startKey, getCurrentPeriod(card).key);
  const base = Math.max(0, currentIndex);

  // Después del último importe propio rige el monto base: con un mes más
  // alcanza para ver el próximo cambio.
  const lastOwn = Math.max(-1, ...Object.keys(expense.installment_amounts ?? {}).map(Number));
  const last = lastOwn >= base ? lastOwn + 1 : base;

  const months = Array.from({ length: last + 1 }, (_, index): RecurringMonth => ({
    index,
    key: shiftMonthKey(startKey, index),
    amount: Number(getInstallmentAmountForIndex(expense, index)),
    excluded: expense.excluded_installments?.includes(index) ?? false,
  }));
  const current = months[base];

  return {
    startKey,
    currentIndex,
    currentAmount: current.amount,
    currentArs: currentIndex < 0 || current.excluded ? 0 : toArs(expense, current.amount),
    nextChange: months.find((m) => m.index > base && m.amount !== current.amount) ?? null,
    months,
  };
}
