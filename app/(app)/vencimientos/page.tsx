import { createClient } from "@/lib/supabase/server";
import { getActiveTitularId } from "@/lib/titulares/server";
import { computeDuesByMonth, shiftMonthKey } from "@/lib/vencimientos";
import { isMonthKey } from "@/lib/budget/calculate";
import { formatDate, nowInArgentina } from "@/lib/utils";
import { SectionHeader } from "@/components/shared/section-header";
import { BillsView, type MonthDues } from "@/components/bills/bills-view";
import type {
  Bill,
  BillPayment,
  Card,
  Expense,
  Loan,
  LoanInstallment,
} from "@/lib/supabase/database.types";

export const metadata = { title: "Vencimientos" };

/** Meses antes / después del actual que se pueden recorrer sin ir al servidor. */
const PAST = 6;
const FUTURE = 12;

interface VencimientosPageProps {
  searchParams: Promise<{ m?: string }>;
}

/**
 * Todo lo que hay que pagar en el mes, con su fecha: los servicios que cargás
 * a mano, más las tarjetas y cuotas de préstamos que salen de la app.
 */
export default async function VencimientosPage({ searchParams }: VencimientosPageProps) {
  const { m } = await searchParams;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const userId = user!.id;
  const activeTitularId = await getActiveTitularId();

  let cardsQuery = supabase
    .from("cards")
    .select("*")
    .eq("user_id", userId)
    .eq("archived", false)
    .order("created_at");
  if (activeTitularId) cardsQuery = cardsQuery.eq("titular_id", activeTitularId);
  let loansQuery = supabase.from("loans").select("*").eq("user_id", userId).eq("archived", false);
  if (activeTitularId) loansQuery = loansQuery.eq("titular_id", activeTitularId);

  const [
    { data: bills, error: billsError },
    { data: billPayments },
    { data: cards },
    { data: expenses },
    { data: loans },
    { data: installments },
    { data: paidPeriods },
  ] = await Promise.all([
    supabase.from("bills").select("*").eq("user_id", userId).order("due_day").order("name"),
    supabase.from("bill_payments").select("bill_id, month, paid_date").eq("user_id", userId),
    cardsQuery,
    supabase.from("expenses").select("*").eq("user_id", userId),
    loansQuery,
    supabase.from("loan_installments").select("*").eq("user_id", userId),
    supabase.from("card_period_payments").select("card_id, period_key").eq("user_id", userId).eq("paid", true),
  ]);

  const now = nowInArgentina();
  const currentMonth = formatDate(now, "yyyy-MM");
  const paidCardPeriods = new Set((paidPeriods ?? []).map((p) => `${p.card_id}:${p.period_key}`));

  // Tarjetas y cuotas de cada mes de la ventana, en una sola pasada (antes se
  // recalculaba todo por cada mes y la página no terminaba de cargar).
  const monthKeys = Array.from({ length: PAST + FUTURE + 1 }, (_, i) =>
    shiftMonthKey(currentMonth, i - PAST)
  );
  const dues: Record<string, MonthDues> = computeDuesByMonth(
    {
      cards: (cards ?? []) as Card[],
      expenses: (expenses ?? []) as Expense[],
      loans: (loans ?? []) as Loan[],
      allInstallments: (installments ?? []) as LoanInstallment[],
      paidCardPeriods,
      now,
    },
    monthKeys
  );

  const initialMonth = isMonthKey(m) ? m : currentMonth;

  return (
    <div className="space-y-5">
      <SectionHeader title="Vencimientos" />
      {billsError && (
        <p className="rounded-[20px] border border-border bg-card p-4 text-[13px] text-muted-foreground">
          Para cargar servicios falta aplicar la migración{" "}
          <code>0020_vencimientos_deudas.sql</code> en Supabase. Las tarjetas y préstamos ya se ven.
        </p>
      )}
      <BillsView
        bills={(bills ?? []) as Bill[]}
        payments={(billPayments ?? []) as Pick<BillPayment, "bill_id" | "month" | "paid_date">[]}
        dues={dues}
        today={formatDate(now, "yyyy-MM-dd")}
        currentMonth={currentMonth}
        initialMonth={initialMonth}
        minMonth={shiftMonthKey(currentMonth, -PAST)}
        maxMonth={shiftMonthKey(currentMonth, FUTURE)}
        canAdd={!billsError}
      />
    </div>
  );
}
