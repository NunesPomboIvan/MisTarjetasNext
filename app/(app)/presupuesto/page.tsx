import Link from "next/link";
import { Settings, TrendingUp } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { resolveTitulares } from "@/lib/titulares/server";
import { creditsForTitular } from "@/lib/credits/titular";
import { forActiveTitular } from "@/lib/titulares/filter";
import { getGlobalExchangeRate } from "@/lib/exchange/server";
import { computeDuesByMonth, computeMonthlyTotals, shiftMonthKey } from "@/lib/vencimientos";
import { expandCredits } from "@/lib/credits/expand";
import { isMonthKey } from "@/lib/budget/calculate";
import { budgetCreditDetail } from "@/lib/budget/optimistic";
import { formatDate, nowInArgentina } from "@/lib/utils";
import { StickyPageHeader } from "@/components/shared/sticky-page-header";
import { GreetingBar } from "@/components/shared/greeting-bar";
import { BudgetView, type BudgetCredit, type BudgetMovement } from "@/components/budget/budget-view";
import { BudgetEmpty } from "@/components/budget/budget-empty";
import { computeCategorySpend } from "@/lib/budget/categories";
import { billsForMonth, matchBillExpenses, type BillPaymentRow } from "@/lib/bills";
import { lineCategoryIds } from "@/lib/budget/line-categories";
import { budgetStartMonth } from "@/lib/budget/settled";
import { movementKindLabel } from "@/lib/budget/movements";
import type {
  Bill,
  BudgetFund,
  BudgetLine,
  Card,
  Category,
  Credit,
  CreditPayment,
  Expense,
  FundMovement,
  Loan,
  LoanInstallment,
} from "@/lib/supabase/database.types";

export const metadata = { title: "Presupuesto" };

const PAGE_SIZE = 1000;

/**
 * Montos propios de todos los meses. Paginado: PostgREST devuelve como mucho
 * 1000 filas por consulta y, sin paginar, los montos que quedaban afuera
 * (orden arbitrario) no aparecían nunca, ni recargando.
 */
async function fetchAllBudgetValues(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string
) {
  const rows: { line_id: string; month: string; amount: number }[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await supabase
      .from("budget_values")
      .select("line_id, month, amount")
      .eq("user_id", userId)
      .order("month")
      .order("line_id")
      .range(from, from + PAGE_SIZE - 1);
    if (error) return { data: null, error };
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE_SIZE) return { data: rows, error: null };
  }
}

/**
 * Movimientos del dinero disponible (migración 0034), de todos los meses,
 * paginados como los montos. null si falta la tabla.
 */
async function fetchAllMovements(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string
): Promise<FundMovement[] | null> {
  const rows: FundMovement[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await supabase
      .from("budget_fund_movements")
      .select("*")
      .eq("user_id", userId)
      .order("date", { ascending: false })
      .order("created_at", { ascending: false })
      .range(from, from + PAGE_SIZE - 1);
    if (error) return null;
    rows.push(...((data ?? []) as FundMovement[]));
    if (!data || data.length < PAGE_SIZE) return rows;
  }
}

interface PresupuestoPageProps {
  searchParams: Promise<{
    m?: string;
    /** Abre "Ajustar saldo" de ese lugar (desde el alta de un gasto sin saldo). */
    ajustar?: string;
    /** "1": abre Dinero disponible (para agregar un lugar). */
    lugares?: string;
  }>;
}

export default async function PresupuestoPage({ searchParams }: PresupuestoPageProps) {
  const { m, ajustar, lugares } = await searchParams;
  const requestedMonth = isMonthKey(m) ? m : null;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const userId = user!.id;
  // Todo en una sola tanda: los titulares se resuelven junto con el resto y
  // las tarjetas/préstamos se filtran por titular acá (antes esperaban a los
  // titulares: una ida y vuelta más a Supabase antes de empezar).
  const [
    { titulares, activeId: activeTitularId, active: activeTitular },
    { data: lines, error: linesError },
    { data: values },
    { data: monthRows },
    { data: credits },
    { data: creditPayments },
    globalRate,
    { data: allCards },
    { data: expenses },
    { data: allLoans },
    { data: installments },
    { data: bills },
    { data: billPayments },
    { data: paidPeriods },
    { data: categories },
    { data: funds, error: fundsError },
    { data: fundBalances },
    movements,
    { data: investmentNames },
  ] = await Promise.all([
    resolveTitulares(),
    supabase.from("budget_lines").select("*").eq("user_id", userId).order("sort_order"),
    // Todos los meses de una vez: el cambio de mes se resuelve en el cliente
    // sin volver al servidor.
    fetchAllBudgetValues(supabase, userId),
    supabase.from("budget_months").select("month, exchange_rate").eq("user_id", userId),
    supabase.from("credits").select("*").eq("user_id", userId),
    // Sin la migración 0019 no existe: data null → sin meses cobrados.
    supabase.from("credit_payments").select("credit_id, month, collected_date").eq("user_id", userId),
    getGlobalExchangeRate(),
    supabase.from("cards").select("*").eq("user_id", userId).eq("archived", false),
    fetchAllRows(supabase.from("expenses").select("*").eq("user_id", userId)),
    supabase.from("loans").select("*").eq("user_id", userId).eq("archived", false),
    supabase.from("loan_installments").select("*").eq("user_id", userId),
    // Servicios de Vencimientos (para los renglones conectados a categorías).
    supabase.from("bills").select("*").eq("user_id", userId),
    // Con "*": la columna skipped (migración 0028) viene sólo si existe.
    supabase.from("bill_payments").select("*").eq("user_id", userId),
    // Resúmenes de tarjeta pagados: para saber si el mes actual ya está saldado.
    supabase
      .from("card_period_payments")
      .select("card_id, period_key")
      .eq("user_id", userId)
      .eq("paid", true),
    // Para sumar las subcategorías al renglón de su madre.
    supabase.from("categories").select("*").or(`user_id.eq.${userId},user_id.is.null`),
    // Dinero disponible (migración 0029): sin la tabla no se muestra la sección.
    // Los archivados (de antes de la 0031) no cuentan: el total sale sólo de
    // los lugares que existen.
    supabase
      .from("budget_funds")
      .select("*")
      .eq("user_id", userId)
      .eq("archived", false)
      .order("sort_order"),
    supabase.from("budget_fund_balances").select("fund_id, month, amount").eq("user_id", userId),
    fetchAllMovements(supabase, userId),
    // Nombres de las inversiones: para los aportes del historial de un lugar.
    supabase.from("investments").select("id, name").eq("user_id", userId),
  ]);

  const ofActiveTitular = <T extends { titular_id: string | null }>(rows: T[] | null) =>
    activeTitularId ? (rows ?? []).filter((r) => r.titular_id === activeTitularId) : rows;
  const cards = ofActiveTitular(allCards);
  const loans = ofActiveTitular(allLoans);

  const header = (
    // Es el inicio: saludo + titular, sin título ni flecha de volver. Va en
    // el header sticky (que sube con margen negativo): afuera lo tapaba.
    <StickyPageHeader>
      <GreetingBar
        titulares={titulares}
        activeId={activeTitularId}
        activeName={activeTitular?.name}
        actions={
          <>
            <Link
              href="/inversiones"
              aria-label="Inversiones"
              title="Inversiones"
              className="flex h-9 w-9 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <TrendingUp className="h-[18px] w-[18px]" />
            </Link>
            <Link
              href="/presupuesto/renglones"
              aria-label="Editar renglones"
              className="flex h-9 w-9 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <Settings className="h-[18px] w-[18px]" />
            </Link>
          </>
        }
      />
    </StickyPageHeader>
  );

  // Tabla inexistente = migración 0018 sin aplicar.
  if (linesError) {
    return (
      <div className="space-y-5">
        {header}
        <p className="rounded-[20px] border border-border bg-card p-4 text-[13px] text-muted-foreground">
          Falta aplicar la migración <code>0018_presupuesto_creditos.sql</code> en Supabase.
        </p>
      </div>
    );
  }

  // Los renglones del titular activo.
  const allLines = forActiveTitular((lines ?? []) as BudgetLine[], titulares, activeTitularId);
  const lineIds = new Set(allLines.map((l) => l.id));
  if (allLines.length === 0) {
    return (
      <div className="space-y-5">
        {header}
        <BudgetEmpty />
      </div>
    );
  }

  // Tarjetas + préstamos que vencen en cada mes.
  const cardsLoansByMonth = Object.fromEntries(
    computeMonthlyTotals({
      cards: (cards ?? []) as Card[],
      expenses: (expenses ?? []) as Expense[],
      loans: (loans ?? []) as Loan[],
      allInstallments: (installments ?? []) as LoanInstallment[],
    })
  );

  // Créditos por mes (los mensuales, desplegados 3 años para cada lado).
  const today = formatDate(nowInArgentina(), "yyyy-MM");
  const budgetCredits: BudgetCredit[] = expandCredits(
    creditsForTitular((credits ?? []) as Credit[], titulares, activeTitularId),
    (creditPayments ?? []) as Pick<CreditPayment, "credit_id" | "month" | "collected_date">[],
    shiftMonthKey(today, -36),
    shiftMonthKey(today, 36),
    true
  )
    // Las deudas sin fecha no caen en ningún mes.
    .filter((o) => !o.undated)
    .map((o) => ({
      amount: Number(o.credit.amount),
      currency: o.credit.currency,
      month: o.month,
      collected: o.collected,
      debtor: o.credit.debtor.trim(),
      // Sin la migración 0020 no viene: todo es crédito.
      kind: o.credit.kind ?? "credit",
      // Mismo armado que el alta optimista (así no se duplica al volver).
      detail: budgetCreditDetail(o.credit),
    }));

  // Vencimientos con tarjeta ya pagados con un consumo cargado: no van a
  // "Previsto" (y no se cuentan dos veces).
  const allCategories = (categories ?? []) as Category[];
  // Sin la migración 0024 no hay subcategorías: el mapa queda vacío.
  const parentOf = new Map(
    allCategories.filter((c) => c.parent_id).map((c) => [c.id, c.parent_id!] as const)
  );
  const allBills = (bills ?? []) as Bill[];
  const payments = (billPayments ?? []) as BillPaymentRow[];
  const spendMonths = Array.from({ length: 73 }, (_, i) => shiftMonthKey(today, i - 36));
  const billLinks = matchBillExpenses({
    bills: allBills,
    payments,
    expenses: (expenses ?? []) as Expense[],
    cards: (cards ?? []) as Card[],
    months: spendMonths,
    parentOf,
  });
  const categoryLabels = Object.fromEntries(
    allCategories.map((c) => [c.id, c.name] as const)
  );

  // Lo gastado por categoría y mes, para los renglones conectados a alguna
  // (sin la migración 0023 no hay ninguno y no se calcula nada).
  const categorySpendByMonth = computeCategorySpend({
    categoryIds: [...new Set(allLines.flatMap((l) => lineCategoryIds(l)))],
    cards: (cards ?? []) as Card[],
    expenses: (expenses ?? []) as Expense[],
    bills: allBills,
    payments,
    months: spendMonths,
    parentOf,
    links: billLinks,
    categoryLabel: new Map(Object.entries(categoryLabels)),
  });

  // Sin ?m=, abre en el mes actual; si ya se pagó todo lo que vence en él,
  // ese mes terminó y abre en el siguiente.
  const month =
    requestedMonth ??
    (() => {
      const activeCards = (cards ?? []) as Card[];
      const dues = computeDuesByMonth(
        {
          cards: activeCards,
          expenses: (expenses ?? []) as Expense[],
          loans: (loans ?? []) as Loan[],
          allInstallments: (installments ?? []) as LoanInstallment[],
          paidCardPeriods: new Set((paidPeriods ?? []).map((p) => `${p.card_id}:${p.period_key}`)),
          now: nowInArgentina(),
        },
        [today]
      )[today];
      // Todos los vencimientos se pagan aparte (con tarjeta no es débito
      // automático): pagados si se tildaron o ya está el consumo.
      return budgetStartMonth(today, {
        cardsLoans: [...dues.cards, ...dues.loans],
        bills: billsForMonth(allBills, payments, today, billLinks),
        debts: budgetCredits.filter((c) => c.kind === "debt" && c.month === today),
      });
    })();

  // Movimientos de los lugares del titular, con el nombre de lo que pagaron
  // o cobraron (renglón, vencimiento, crédito o inversión).
  const titularFunds = fundsError
    ? null
    : forActiveTitular((funds ?? []) as BudgetFund[], titulares, activeTitularId);
  const titularFundIds = new Set((titularFunds ?? []).map((f) => f.id));
  const nameOf = {
    line: new Map(((lines ?? []) as BudgetLine[]).map((l) => [l.id, l.name])),
    lineKind: new Map(((lines ?? []) as BudgetLine[]).map((l) => [l.id, l.kind])),
    bill: new Map(allBills.map((b) => [b.id, b.name])),
    card: new Map(((cards ?? []) as Card[]).map((c) => [c.id, c.name])),
    installment: new Map(
      ((installments ?? []) as LoanInstallment[]).map((i) => [
        i.id,
        ((loans ?? []) as Loan[]).find((l) => l.id === i.loan_id)?.description ?? "Préstamo",
      ])
    ),
    credit: new Map(
      ((credits ?? []) as Credit[]).map((c) => [
        c.id,
        `${c.kind === "debt" ? "Deuda" : "Crédito"} · ${c.debtor.trim()}`,
      ])
    ),
    investment: new Map((investmentNames ?? []).map((i) => [i.id, i.name])),
  };
  const labelOf = (m: FundMovement): string | null =>
    (m.line_id && nameOf.line.get(m.line_id)) ||
    (m.bill_id && (nameOf.bill.get(m.bill_id) ?? "Servicio")) ||
    (m.card_id && (nameOf.card.get(m.card_id) ?? "Tarjeta")) ||
    (m.loan_installment_id && (nameOf.installment.get(m.loan_installment_id) ?? "Cuota de préstamo")) ||
    (m.credit_id && (nameOf.credit.get(m.credit_id) ?? "Crédito")) ||
    (m.investment_id && (nameOf.investment.get(m.investment_id) ?? "Inversión")) ||
    null;
  const budgetMovements: BudgetMovement[] | null =
    movements == null
      ? null
      : movements
          .filter((m) => titularFundIds.has(m.fund_id))
          .map((m) => ({
            id: m.id,
            fund_id: m.fund_id,
            date: m.date,
            month: m.month,
            kind: m.kind,
            amount: Number(m.amount),
            line_id: m.line_id,
            note: m.note,
            created_at: m.created_at,
            label: labelOf(m),
            bill: Boolean(m.bill_id),
            linked: Boolean(m.bill_id || m.card_id || m.loan_installment_id || m.credit_id),
            kindLabel: movementKindLabel(m.kind, m.line_id ? nameOf.lineKind.get(m.line_id) : null),
          }));

  const rateByMonth: Record<string, number> = {};
  for (const r of monthRows ?? []) {
    if (r.exchange_rate != null) rateByMonth[r.month] = Number(r.exchange_rate);
  }

  return (
    <div className="space-y-5">
      {header}
      <BudgetView
        titularId={activeTitularId}
        initialMonth={month}
        lines={allLines}
        values={(values ?? [])
          .filter((v) => lineIds.has(v.line_id))
          .map((v) => ({ ...v, amount: Number(v.amount) }))}
        credits={budgetCredits}
        cardsLoansByMonth={cardsLoansByMonth}
        categorySpendByMonth={categorySpendByMonth}
        categoryLabels={categoryLabels}
        categoryParents={Object.fromEntries(parentOf)}
        today={formatDate(nowInArgentina(), "yyyy-MM-dd")}
        rateByMonth={rateByMonth}
        globalRate={globalRate?.rate ?? null}
        funds={titularFunds}
        movements={budgetMovements}
        fundBalances={(fundBalances ?? []).map((b) => ({ ...b, amount: Number(b.amount) }))}
        initialAdjustFundId={ajustar}
        initialFundsOpen={lugares === "1"}
        otherTitulares={titulares
          .filter((t) => t.id !== activeTitularId)
          .map((t) => ({ id: t.id, name: t.name.trim() }))}
      />
    </div>
  );
}
