"use client";

import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ChevronLeft, ChevronRight, Loader2 } from "lucide-react";
import { setBudgetAmount, setBudgetMonthRate } from "@/actions/budget";
import { AmountInput } from "@/components/expenses/amount-input";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { capitalize, cn, formatCurrency, formatDate } from "@/lib/utils";
import { computeBudget, type BudgetRow } from "@/lib/budget/calculate";
import { parseLocalDate } from "@/lib/periods/calculate";
import { shiftMonthKey } from "@/lib/vencimientos";
import type { BudgetLine, Currency } from "@/lib/supabase/database.types";

export interface BudgetCredit {
  amount: number;
  currency: Currency;
  month: string;
  collected: boolean;
}

interface BudgetViewProps {
  /** Mes inicial ("YYYY-MM"), de la URL o el actual. */
  initialMonth: string;
  lines: BudgetLine[];
  /** Montos propios de cada mes, de todos los meses. */
  values: { line_id: string; month: string; amount: number }[];
  credits: BudgetCredit[];
  /** Tarjetas + préstamos que vencen en cada mes. */
  cardsLoansByMonth: Record<string, number>;
  /** TC propio de cada mes que lo tenga. */
  rateByMonth: Record<string, number>;
  globalRate: number | null;
}

type Editing = { kind: "line"; row: BudgetRow } | { kind: "rate" } | null;

const fmtPct = (n: number) => `${n.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`;
const fmtMoney = (n: number, currency: "ARS" | "USD" = "ARS") => formatCurrency(n, currency);
const monthLabelOf = (key: string) =>
  capitalize(formatDate(parseLocalDate(`${key}-01`), "MMMM yyyy"));

/**
 * Presupuesto de un mes. Recibe los datos de TODOS los meses y calcula el
 * visible en el cliente: cambiar de mes es instantáneo, sin ir al servidor.
 */
export function BudgetView({
  initialMonth,
  lines,
  values,
  credits,
  cardsLoansByMonth,
  rateByMonth,
  globalRate,
}: BudgetViewProps) {
  const [editing, setEditing] = useState<Editing>(null);
  const [month, setMonth] = useState(initialMonth);
  const monthLabel = monthLabelOf(month);

  const customRate = rateByMonth[month] ?? null;
  const rate = customRate ?? globalRate;
  const monthCredits = credits.filter((c) => c.month === month);
  const pendingCredits = monthCredits.filter((c) => !c.collected).length;
  const creditsCount = monthCredits.length;

  const s = useMemo(
    () =>
      computeBudget({
        lines,
        monthValues: new Map(
          values.filter((v) => v.month === month).map((v) => [v.line_id, v.amount])
        ),
        credits: credits.filter((c) => c.month === month),
        cardsLoans: cardsLoansByMonth[month] ?? 0,
        rate,
      }),
    [lines, values, credits, cardsLoansByMonth, month, rate]
  );

  function goTo(delta: number) {
    const next = shiftMonthKey(month, delta);
    setMonth(next);
    // La URL refleja el mes (para volver o recargar) sin navegar.
    window.history.replaceState(null, "", `/presupuesto?m=${next}`);
  }

  const creditsSubtitle =
    creditsCount === 0
      ? "Automático · nadie te debe este mes"
      : pendingCredits === 0
        ? "Automático · todo cobrado"
        : `Automático · ${pendingCredits} a cobrar`;

  return (
    <>
      {/* Selector de mes */}
      <nav className="flex items-center justify-between rounded-full border border-border bg-card px-1.5 py-1.5">
        <MonthArrow label="Mes anterior" onClick={() => goTo(-1)}>
          <ChevronLeft className="h-5 w-5" />
        </MonthArrow>
        <span className="font-display text-[16px] font-semibold text-foreground">{monthLabel}</span>
        <MonthArrow label="Mes siguiente" onClick={() => goTo(1)}>
          <ChevronRight className="h-5 w-5" />
        </MonthArrow>
      </nav>

      {/* Resumen */}
      <section className="glass-card rounded-[20px] px-5 py-[18px]">
        <p className="text-[12px] font-medium text-muted-foreground">Disponible del mes</p>
        <p
          className={cn(
            "mt-1 font-display text-[30px] font-bold leading-none tracking-tight tabular-nums",
            s.available < 0 ? "text-destructive" : "text-foreground"
          )}
        >
          {fmtMoney(s.available)}
        </p>
        <div className="mt-4 grid grid-cols-2 gap-3 border-t border-border pt-3">
          <Stat label="Inversión total" value={fmtMoney(s.investmentTotal)} />
          <Stat
            label="En dólares"
            value={s.investmentUsd != null ? fmtMoney(s.investmentUsd, "USD") : "Sin TC"}
          />
        </div>
      </section>

      <BudgetSection title="Ingresos" total={s.totalIncome} sign="+">
        {s.incomes.map((r) => (
          <LineRow key={r.line.id} row={r} sign="+" onClick={() => setEditing({ kind: "line", row: r })} />
        ))}
        <AutoRow
          href="/creditos"
          label="Créditos"
          subtitle={creditsSubtitle}
          amount={s.credits}
          sign="+"
        />
      </BudgetSection>

      <BudgetSection title="Egresos" total={s.totalExpense} sign="−">
        <AutoRow
          href={`/periodos/${month}`}
          label="Tarjetas y préstamos"
          subtitle="Automático · lo que vence este mes"
          amount={s.cardsLoans}
          sign="−"
        />
        {s.expenses.map((r) => (
          <LineRow key={r.line.id} row={r} sign="−" onClick={() => setEditing({ kind: "line", row: r })} />
        ))}
      </BudgetSection>

      <BudgetSection title="Destino del disponible">
        {s.allocations.map((r) => (
          <LineRow
            key={r.line.id}
            row={r}
            pct={r.pct}
            onClick={() => setEditing({ kind: "line", row: r })}
          />
        ))}
        <Row
          label="Inversiones"
          subtitle="Lo que queda"
          amount={fmtMoney(s.remainder)}
          pct={s.remainderPct}
          negative={s.remainder < 0}
        />
        <Row
          label="Inversión total"
          subtitle="Lo que queda + destinos de inversión"
          amount={fmtMoney(s.investmentTotal)}
          strong
        />
        <Row
          label="En dólares"
          amount={s.investmentUsd != null ? fmtMoney(s.investmentUsd, "USD") : "—"}
          strong
        />
        <Row
          label="Tipo de cambio"
          subtitle={customRate != null ? "Propio de este mes" : "TC general"}
          amount={rate != null ? fmtMoney(rate) : "Configurar"}
          onClick={() => setEditing({ kind: "rate" })}
        />
      </BudgetSection>

      <p className="px-1 text-center text-[11.5px] text-muted-foreground">
        Tocá un renglón para cambiar su monto. Los montos fijos se repiten todos los meses.
      </p>

      <AmountSheet
        key={editing?.kind === "line" ? editing.row.line.id : (editing?.kind ?? "none")}
        editing={editing}
        month={month}
        monthLabel={monthLabel}
        customRate={customRate}
        globalRate={globalRate}
        onClose={() => setEditing(null)}
      />
    </>
  );
}

function MonthArrow({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className="flex h-9 w-9 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground active:scale-90"
    >
      {children}
    </button>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <p className="text-[11px] text-muted-foreground">{label}</p>
      <p className="truncate text-[15px] font-semibold tabular-nums text-foreground">{value}</p>
    </div>
  );
}

function BudgetSection({
  title,
  total,
  sign,
  children,
}: {
  title: string;
  total?: number;
  sign?: "+" | "−";
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-2">
      <div className="flex items-baseline justify-between px-1">
        <h2 className="text-[11px] font-bold uppercase tracking-[0.16em] text-muted-foreground">
          {title}
        </h2>
        {total != null && (
          <span
            className={cn(
              "text-[12px] font-semibold tabular-nums",
              sign === "−" ? "text-destructive" : "text-emerald-600 dark:text-emerald-400"
            )}
          >
            {sign} {fmtMoney(total)}
          </span>
        )}
      </div>
      <div className="overflow-hidden rounded-[20px] border border-border bg-card [&>*:not(:last-child)]:border-b [&>*:not(:last-child)]:border-border">
        {children}
      </div>
    </section>
  );
}

/** Fila genérica: botón si es editable, div si no. */
function Row({
  label,
  subtitle,
  amount,
  pct,
  negative,
  strong,
  onClick,
}: {
  label: string;
  subtitle?: string;
  amount: string;
  pct?: number;
  negative?: boolean;
  strong?: boolean;
  onClick?: () => void;
}) {
  const content = (
    <>
      <span className="min-w-0 flex-1">
        <span
          className={cn(
            "block truncate text-[14px] text-foreground",
            strong ? "font-semibold" : "font-medium"
          )}
        >
          {label}
        </span>
        {subtitle && (
          <span className="block truncate text-[12px] text-muted-foreground">{subtitle}</span>
        )}
      </span>
      {pct != null && (
        <span className="flex-shrink-0 rounded-full bg-primary/12 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-primary">
          {fmtPct(pct)}
        </span>
      )}
      <span
        className={cn(
          "flex-shrink-0 text-[14px] tabular-nums",
          strong ? "font-bold" : "font-semibold",
          negative ? "text-destructive" : "text-foreground"
        )}
      >
        {amount}
      </span>
    </>
  );
  const cls = "flex w-full items-center gap-2 px-4 py-3 text-left";
  return onClick ? (
    <button type="button" onClick={onClick} className={cn(cls, "transition-colors hover:bg-muted/50 active:bg-muted/80")}>
      {content}
    </button>
  ) : (
    <div className={cls}>{content}</div>
  );
}

function signed(amount: string, sign?: "+" | "−", isZero?: boolean) {
  return sign === "−" && !isZero ? `− ${amount}` : amount;
}

function LineRow({
  row,
  sign,
  pct,
  onClick,
}: {
  row: BudgetRow;
  sign?: "+" | "−";
  pct?: number;
  onClick: () => void;
}) {
  const usd = row.line.currency === "USD";
  const subtitle = [
    usd ? `≈ ${fmtMoney(row.ars)}` : null,
    row.custom ? "Sólo este mes" : null,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <Row
      label={row.line.name}
      subtitle={subtitle || undefined}
      amount={signed(fmtMoney(row.amount, row.line.currency), sign, row.amount === 0)}
      negative={sign === "−" && row.amount !== 0}
      pct={pct}
      onClick={onClick}
    />
  );
}

/** Renglón calculado por la app: navega a su origen. */
function AutoRow({
  href,
  label,
  subtitle,
  amount,
  sign,
}: {
  href: string;
  label: string;
  subtitle: string;
  amount: number;
  sign: "+" | "−";
}) {
  return (
    <Link
      href={href}
      className="flex w-full items-center gap-2 px-4 py-3 transition-colors hover:bg-muted/50 active:bg-muted/80"
    >
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[14px] font-medium text-foreground">{label}</span>
        <span className="block truncate text-[12px] text-muted-foreground">{subtitle}</span>
      </span>
      <span
        className={cn(
          "flex-shrink-0 text-[14px] font-semibold tabular-nums",
          sign === "−" && amount !== 0 ? "text-destructive" : "text-foreground"
        )}
      >
        {signed(fmtMoney(amount), sign, amount === 0)}
      </span>
      <ChevronRight className="h-4 w-4 flex-shrink-0 text-muted-foreground/70" />
    </Link>
  );
}

function AmountSheet({
  editing,
  month,
  monthLabel,
  customRate,
  globalRate,
  onClose,
}: {
  editing: Editing;
  month: string;
  monthLabel: string;
  customRate: number | null;
  globalRate: number | null;
  onClose: () => void;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const row = editing?.kind === "line" ? editing.row : null;
  const [value, setValue] = useState<number | undefined>(
    row ? row.amount : (customRate ?? globalRate ?? undefined)
  );

  function run(action: () => Promise<{ success: boolean; error?: string }>) {
    startTransition(async () => {
      const r = await action();
      if (!r.success) {
        toast.error(r.error ?? "No se pudo guardar");
        return;
      }
      onClose();
      router.refresh();
    });
  }

  const busy = pending ? <Loader2 className="h-4 w-4 animate-spin" /> : null;

  return (
    <Sheet open={editing != null} onOpenChange={(o) => !o && onClose()}>
      <SheetContent side="bottom" className="rounded-t-3xl pb-[env(safe-area-inset-bottom)]">
        <SheetHeader>
          <SheetTitle>{row ? row.line.name : "Tipo de cambio"}</SheetTitle>
          <SheetDescription>
            {row
              ? row.custom
                ? `${monthLabel} tiene un monto propio. Fijo: ${fmtMoney(Number(row.line.default_amount), row.line.currency)}`
                : `Monto de ${monthLabel}`
              : `ARS por 1 USD para pasar a pesos los montos en dólares de ${monthLabel}`}
          </SheetDescription>
        </SheetHeader>

        <div className="space-y-3 px-4 pb-4">
          <AmountInput
            value={value}
            onChange={setValue}
            prefix={row?.line.currency === "USD" ? "u$s" : "$"}
            size="lg"
            autoFocus
          />

          {row ? (
            <>
              <Button
                className="btn-glass-primary h-10 w-full"
                disabled={pending}
                onClick={() => run(() => setBudgetAmount(row.line.id, month, value ?? 0, "month"))}
              >
                {busy}
                Guardar sólo para {monthLabel}
              </Button>
              <Button
                variant="outline"
                className="h-10 w-full"
                disabled={pending}
                onClick={() => run(() => setBudgetAmount(row.line.id, month, value ?? 0, "fixed"))}
              >
                Guardar como monto fijo
              </Button>
              {row.custom && (
                <Button
                  variant="ghost"
                  className="h-10 w-full text-muted-foreground"
                  disabled={pending}
                  onClick={() => run(() => setBudgetAmount(row.line.id, month, null, "month"))}
                >
                  Volver al monto fijo
                </Button>
              )}
            </>
          ) : (
            <>
              <Button
                className="btn-glass-primary h-10 w-full"
                disabled={pending || !(value && value > 0)}
                onClick={() => run(() => setBudgetMonthRate(month, value ?? null))}
              >
                {busy}
                Usar para {monthLabel}
              </Button>
              {customRate != null && (
                <Button
                  variant="ghost"
                  className="h-10 w-full text-muted-foreground"
                  disabled={pending}
                  onClick={() => run(() => setBudgetMonthRate(month, null))}
                >
                  Usar el TC general{globalRate ? ` (${fmtMoney(globalRate)})` : ""}
                </Button>
              )}
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
