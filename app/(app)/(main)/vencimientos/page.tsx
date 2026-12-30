import { createClient } from "@/lib/supabase/server";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { getActiveTitularId } from "@/lib/titulares/server";
import { computeDuesByMonth, shiftMonthKey } from "@/lib/vencimientos";
import { isMonthKey } from "@/lib/budget/calculate";
import { formatDate, nowInArgentina } from "@/lib/utils";
import { BillsView, type MonthDues } from "@/components/bills/bills-view";
import { matchBillExpenses, type BillPaymentRow } from "@/lib/bills";
import type {
  Bill,
  Card,
  Category,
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
    { error: cardColumnError },
    { data: categories },
    { error: categoryColumnError },
  ] = await Promise.all([
    supabase.from("bills").select("*").eq("user_id", userId).order("due_day").order("name"),
    // Con "*": la columna skipped (migración 0028) viene sólo si existe.
    supabase.from("bill_payments").select("*").eq("user_id", userId),
    cardsQuery,
    fetchAllRows(supabase.from("expenses").select("*").eq("user_id", userId)),
    loansQuery,
    supabase.from("loan_installments").select("*").eq("user_id", userId),
    supabase.from("card_period_payments").select("card_id, period_key").eq("user_id", userId).eq("paid", true),
    // ¿Está la migración 0022 (servicios con tarjeta)?
    supabase.from("bills").select("card_id").limit(1),
    supabase
      .from("categories")
      .select("*")
      .or(`user_id.eq.${userId},user_id.is.null`)
      .order("is_preset", { ascending: false })
      .order("name"),
    // ¿Está la migración 0023 (categorías)?
    supabase.from("bills").select("category_id").limit(1),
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

  // Servicios con tarjeta: NO son débito automático. Se pagan cargando el
  // consumo en la tarjeta (que ya suma a su resumen); el consumo que coincide
  // deja pagado al vencimiento.
  const allBills = (bills ?? []) as Bill[];
  const payments = (billPayments ?? []) as BillPaymentRow[];
  const allCards = (cards ?? []) as Card[];
  const today = formatDate(now, "yyyy-MM-dd");
  const links = matchBillExpenses({
    bills: allBills,
    payments,
    expenses: (expenses ?? []) as Expense[],
    cards: allCards,
    months: monthKeys,
    parentOf: new Map(
      ((categories ?? []) as Category[])
        .filter((c) => c.parent_id)
        .map((c) => [c.id, c.parent_id!] as const)
    ),
  });

  const initialMonth = isMonthKey(m) ? m : currentMonth;

  return (
    <div className="space-y-5">
      {billsError && (
        <p className="rounded-[20px] border border-border bg-card p-4 text-[13px] text-muted-foreground">
          Para cargar servicios falta aplicar la migración{" "}
          <code>0020_vencimientos_deudas.sql</code> en Supabase. Las tarjetas y préstamos ya se ven.
        </p>
      )}
      <BillsView
        bills={allBills}
        payments={payments}
        links={Object.fromEntries(links)}
        dues={dues}
        cards={allCards.map((c) => ({
          id: c.id,
          name: c.bank || c.name,
          lastFour: c.last_four,
          type: c.type,
          color: c.color,
        }))}
        canPickCard={!billsError && !cardColumnError}
        categories={(categories ?? []) as Category[]}
        canPickCategory={!billsError && !categoryColumnError}
        today={today}
        currentMonth={currentMonth}
        initialMonth={initialMonth}
        minMonth={shiftMonthKey(currentMonth, -PAST)}
        maxMonth={shiftMonthKey(currentMonth, FUTURE)}
        canAdd={!billsError}
      />
    </div>
  );
}
