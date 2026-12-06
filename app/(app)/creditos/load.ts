import { createClient } from "@/lib/supabase/server";
import { getGlobalExchangeRate } from "@/lib/exchange/server";
import { expandCredits } from "@/lib/credits/expand";
import { shiftMonthKey } from "@/lib/vencimientos";
import { formatDate, nowInArgentina } from "@/lib/utils";
import type { Credit, CreditKind, CreditPayment } from "@/lib/supabase/database.types";

/**
 * Créditos desplegados en cobros por mes para las pantallas de Créditos:
 * los únicos y cuotas, todos; los mensuales, mes a mes hasta el actual.
 */
export async function loadCreditOccurrences(
  /** Meses después del actual hasta donde desplegar los mensuales. */
  monthsAhead = 0,
  /** Créditos (te deben) o deudas (debés). */
  kind: CreditKind = "credit"
) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const [{ data, error }, { data: payments }, global] = await Promise.all([
    supabase
      .from("credits")
      .select("*")
      .eq("user_id", user!.id)
      .order("month")
      .order("installment")
      .order("created_at"),
    // Sin la migración 0019 la tabla no existe: data null → sin cobros mensuales.
    supabase.from("credit_payments").select("credit_id, month, collected_date").eq("user_id", user!.id),
    getGlobalExchangeRate(),
  ]);

  // Sin la migración 0020 no hay `kind`: todo es crédito.
  const credits = ((data ?? []) as Credit[]).filter((c) => (c.kind ?? "credit") === kind);
  const currentMonth = formatDate(nowInArgentina(), "yyyy-MM");
  const occurrences = expandCredits(
    credits,
    (payments ?? []) as Pick<CreditPayment, "credit_id" | "month" | "collected_date">[],
    "2000-01",
    shiftMonthKey(currentMonth, monthsAhead),
    true
  );

  return {
    error,
    occurrences,
    debtors: [...new Set(credits.map((c) => c.debtor.trim()))].sort(),
    rate: global?.rate ?? null,
    currentMonth,
  };
}
