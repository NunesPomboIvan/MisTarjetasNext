/**
 * lib/budget/settled.ts
 *
 * El presupuesto abre en el mes actual mientras quede algo por pagar de lo
 * que vence en ese mes. Cuando ya se pagó todo (tarjetas, cuotas de
 * préstamos, servicios y deudas), el mes "terminó" y abre en el siguiente.
 */
import { shiftMonthKey } from "@/lib/vencimientos";

export interface MonthDuesStatus {
  /** Tarjetas y cuotas de préstamos que vencen en el mes. */
  cardsLoans: { status: "paid" | "overdue" | "pending" }[];
  /** Servicios en efectivo (los pagados con tarjeta van en el resumen). */
  bills: { paid: boolean }[];
  /** Deudas del mes (lo que le debés a alguien). */
  debts: { collected: boolean }[];
}

/** true si el mes tiene algo que pagar y ya está todo pagado. */
export function isMonthSettled({ cardsLoans, bills, debts }: MonthDuesStatus): boolean {
  const count = cardsLoans.length + bills.length + debts.length;
  if (count === 0) return false;
  return (
    cardsLoans.every((d) => d.status === "paid") &&
    bills.every((b) => b.paid) &&
    debts.every((d) => d.collected)
  );
}

/** Mes con el que abre el presupuesto: el actual, o el siguiente si ya está saldado. */
export function budgetStartMonth(currentMonth: string, dues: MonthDuesStatus): string {
  return isMonthSettled(dues) ? shiftMonthKey(currentMonth, 1) : currentMonth;
}
