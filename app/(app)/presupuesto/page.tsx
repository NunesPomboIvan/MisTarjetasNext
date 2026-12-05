import Link from "next/link";
import { ChevronLeft, ChevronRight, SlidersHorizontal } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { getActiveTitularId } from "@/lib/titulares/server";
import { getGlobalExchangeRate } from "@/lib/exchange/server";
import { computeMonthlyTotals, shiftMonthKey } from "@/lib/vencimientos";
import { computeBudget, isMonthKey } from "@/lib/budget/calculate";
import { parseLocalDate } from "@/lib/periods/calculate";
import { capitalize, formatDate, nowInArgentina } from "@/lib/utils";
import { SectionHeader } from "@/components/shared/section-header";
import { BudgetView } from "@/components/budget/budget-view";
import { BudgetEmpty } from "@/components/budget/budget-empty";
import type {
  BudgetLine,
  Card,
  Credit,
  Expense,
  Loan,
  LoanInstallment,
} from "@/lib/supabase/database.types";

export const metadata = { title: "Presupuesto" };

interface PresupuestoPageProps {
  searchParams: Promise<{ m?: string }>;
}

export default async function PresupuestoPage({ searchParams }: PresupuestoPageProps) {
  const { m } = await searchParams;
  const month = isMonthKey(m) ? m : formatDate(nowInArgentina(), "yyyy-MM");

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const userId = user!.id;
  const activeTitularId = await getActiveTitularId();

  let cardsQuery = supabase.from("cards").select("*").eq("user_id", userId).eq("archived", false);
  if (activeTitularId) cardsQuery = cardsQuery.eq("titular_id", activeTitularId);
  let loansQuery = supabase.from("loans").select("*").eq("user_id", userId).eq("archived", false);
  if (activeTitularId) loansQuery = loansQuery.eq("titular_id", activeTitularId);

  const [
    { data: lines, error: linesError },
    { data: values },
    { data: monthRow },
    { data: credits },
    globalRate,
    { data: cards },
    { data: expenses },
    { data: loans },
    { data: installments },
  ] = await Promise.all([
    supabase.from("budget_lines").select("*").eq("user_id", userId).order("sort_order"),
    supabase.from("budget_values").select("line_id, amount").eq("user_id", userId).eq("month", month),
    supabase
      .from("budget_months")
      .select("exchange_rate")
      .eq("user_id", userId)
      .eq("month", month)
      .maybeSingle(),
    supabase.from("credits").select("*").eq("user_id", userId).eq("month", month),
    getGlobalExchangeRate(),
    cardsQuery,
    supabase.from("expenses").select("*").eq("user_id", userId),
    loansQuery,
    supabase.from("loan_installments").select("*").eq("user_id", userId),
  ]);

  const monthLabel = capitalize(formatDate(parseLocalDate(`${month}-01`), "MMMM yyyy"));
  const header = (
    <SectionHeader
      title="Presupuesto"
      right={
        <Link
          href="/presupuesto/renglones"
          aria-label="Editar renglones"
          className="flex h-9 w-9 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <SlidersHorizontal className="h-[18px] w-[18px]" />
        </Link>
      }
    />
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

  const allLines = (lines ?? []) as BudgetLine[];
  if (allLines.length === 0) {
    return (
      <div className="space-y-5">
        {header}
        <BudgetEmpty />
      </div>
    );
  }

  const monthCredits = (credits ?? []) as Credit[];
  const customRate = monthRow?.exchange_rate != null ? Number(monthRow.exchange_rate) : null;
  const rate = customRate ?? globalRate?.rate ?? null;

  const cardsLoans =
    computeMonthlyTotals({
      cards: (cards ?? []) as Card[],
      expenses: (expenses ?? []) as Expense[],
      loans: (loans ?? []) as Loan[],
      allInstallments: (installments ?? []) as LoanInstallment[],
    }).get(month) ?? 0;

  const summary = computeBudget({
    lines: allLines,
    monthValues: new Map((values ?? []).map((v) => [v.line_id, Number(v.amount)])),
    credits: monthCredits,
    cardsLoans,
    rate,
  });

  return (
    <div className="space-y-5">
      {header}

      {/* Selector de mes */}
      <nav className="flex items-center justify-between rounded-full border border-border bg-card px-1.5 py-1.5">
        <MonthArrow href={`/presupuesto?m=${shiftMonthKey(month, -1)}`} label="Mes anterior">
          <ChevronLeft className="h-5 w-5" />
        </MonthArrow>
        <span className="font-display text-[16px] font-semibold text-foreground">{monthLabel}</span>
        <MonthArrow href={`/presupuesto?m=${shiftMonthKey(month, 1)}`} label="Mes siguiente">
          <ChevronRight className="h-5 w-5" />
        </MonthArrow>
      </nav>

      <BudgetView
        month={month}
        monthLabel={monthLabel}
        summary={summary}
        rate={rate}
        customRate={customRate}
        globalRate={globalRate?.rate ?? null}
        pendingCredits={monthCredits.filter((c) => !c.collected).length}
        creditsCount={monthCredits.length}
      />
    </div>
  );
}

function MonthArrow({
  href,
  label,
  children,
}: {
  href: string;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      replace
      scroll={false}
      aria-label={label}
      className="flex h-9 w-9 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground active:scale-90"
    >
      {children}
    </Link>
  );
}
