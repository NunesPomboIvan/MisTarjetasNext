/**
 * lib/bills.ts
 *
 * Vencimientos de servicios (Finanzas → Vencimientos): cada servicio vence un
 * día fijo del mes; los mensuales se repiten desde `month` hasta `end_month`
 * (o sin fin) y cada mes se marca como pagado aparte (bill_payments).
 */
import type { Bill, BillPayment } from "@/lib/supabase/database.types";

export interface BillOccurrence {
  bill: Bill;
  month: string;
  /** "YYYY-MM-DD"; si el mes es más corto que el día, el último día. */
  dueDateKey: string;
  paid: boolean;
  paidDate: string | null;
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

/** Los servicios que vencen en `month`, ordenados por fecha. */
export function billsForMonth(
  bills: Bill[],
  payments: Pick<BillPayment, "bill_id" | "month" | "paid_date">[],
  month: string
): BillOccurrence[] {
  const paidBy = new Map(payments.map((p) => [`${p.bill_id}:${p.month}`, p]));
  return bills
    .filter((b) => billAppliesTo(b, month))
    .map((bill) => {
      const p = paidBy.get(`${bill.id}:${month}`);
      return {
        bill,
        month,
        dueDateKey: billDueDateKey(month, bill.due_day),
        paid: p != null,
        paidDate: p?.paid_date ?? null,
      };
    })
    .sort((a, b) => a.dueDateKey.localeCompare(b.dueDateKey) || a.bill.name.localeCompare(b.bill.name));
}
