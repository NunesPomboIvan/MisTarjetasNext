import { createClient, DEFAULT_USER_ID } from "@/lib/supabase/server";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { nowInArgentina } from "@/lib/utils";
import type { BillPaymentRow } from "@/lib/bills";
import type { Bill, Card, Expense, Loan, LoanInstallment } from "@/lib/supabase/database.types";
import { dueTodayItems, type DueToday } from "./items";

/**
 * Lo que vence hoy, de todos los titulares. Si falla una lectura tira error:
 * con datos a medias diría "no vence nada", o avisaría algo ya pagado.
 */
export async function loadDueToday(): Promise<DueToday> {
  const supabase = await createClient();
  const userId = DEFAULT_USER_ID;

  const [cards, expenses, loans, installments, bills, billPayments, paid, categories, titulares] =
    await Promise.all([
      supabase.from("cards").select("*").eq("user_id", userId).eq("archived", false),
      fetchAllRows(supabase.from("expenses").select("*").eq("user_id", userId)),
      supabase.from("loans").select("*").eq("user_id", userId).eq("archived", false),
      supabase.from("loan_installments").select("*").eq("user_id", userId),
      supabase.from("bills").select("*").eq("user_id", userId),
      supabase.from("bill_payments").select("*").eq("user_id", userId),
      supabase
        .from("card_period_payments")
        .select("card_id, period_key")
        .eq("user_id", userId)
        .eq("paid", true),
      supabase.from("categories").select("id, parent_id").or(`user_id.eq.${userId},user_id.is.null`),
      supabase.from("titulares").select("id, name").eq("user_id", userId),
    ]);

  for (const r of [cards, expenses, loans, installments, bills, billPayments, paid, categories, titulares]) {
    if (r.error) throw new Error(`No se pudieron leer los vencimientos: ${r.error.message}`);
  }

  return dueTodayItems({
    cards: (cards.data ?? []) as Card[],
    expenses: (expenses.data ?? []) as Expense[],
    loans: (loans.data ?? []) as Loan[],
    installments: (installments.data ?? []) as LoanInstallment[],
    bills: (bills.data ?? []) as Bill[],
    billPayments: (billPayments.data ?? []) as BillPaymentRow[],
    paidCardPeriods: new Set((paid.data ?? []).map((x) => `${x.card_id}:${x.period_key}`)),
    categories: categories.data ?? [],
    titulares: titulares.data ?? [],
    now: nowInArgentina(),
  });
}
