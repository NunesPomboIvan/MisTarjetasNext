"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Check, ChevronDown, ChevronLeft, ChevronRight, Plus } from "lucide-react";
import {
  addBudgetEntry,
  setBudgetAmount,
  setBudgetMonthRate,
  type BudgetEntryInput,
} from "@/actions/budget";
import { createCredit, type CreditInput } from "@/actions/credits";
import { AmountInput } from "@/components/expenses/amount-input";
import { NewCreditSheet } from "@/components/credits/credits-view";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { fieldOption } from "@/components/shared/field-styles";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { capitalize, cn, formatCurrency, formatDate } from "@/lib/utils";
import { computeBudget, toArsAmount, type BudgetRow } from "@/lib/budget/calculate";
import { parseLocalDate } from "@/lib/periods/calculate";
import { shiftMonthKey } from "@/lib/vencimientos";
import {
  applyBudgetPatches,
  creditInputToBudgetCredits,
  isTempId,
  newTempId,
  type BudgetCredit,
  type BudgetData,
  type BudgetPatch,
} from "@/lib/budget/optimistic";
import { validateBudgetEntry } from "@/lib/budget/validate";
import { useOptimisticPatches } from "@/lib/hooks/use-optimistic-patches";
import type { CategorySpendByMonth } from "@/lib/budget/categories";
import type { BudgetLine, Currency } from "@/lib/supabase/database.types";

export type { BudgetCredit };

type PersonGroup = { debtor: string; total: number; items: BudgetCredit[] };

interface BudgetViewProps {
  /** Mes inicial ("YYYY-MM"), de la URL o el actual. */
  initialMonth: string;
  lines: BudgetLine[];
  /** Montos propios de cada mes, de todos los meses. */
  values: { line_id: string; month: string; amount: number }[];
  credits: BudgetCredit[];
  /** Tarjetas + préstamos que vencen en cada mes. */
  cardsLoansByMonth: Record<string, number>;
  /** Gastado por categoría en cada mes (renglones conectados a una). */
  categorySpendByMonth?: CategorySpendByMonth;
  /** TC propio de cada mes que lo tenga. */
  rateByMonth: Record<string, number>;
  globalRate: number | null;
}

type Editing =
  | { kind: "line"; row: BudgetRow }
  | { kind: "rate" }
  | { kind: "add"; lineKind: "income" | "expense" }
  | null;

const fmtPct = (n: number) => `${n.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`;
const fmtMoney = (n: number, currency: "ARS" | "USD" = "ARS") => formatCurrency(n, currency);
const monthLabelOf = (key: string) =>
  capitalize(formatDate(parseLocalDate(`${key}-01`), "MMMM yyyy"));

/**
 * Presupuesto de un mes. Recibe los datos de TODOS los meses y calcula el
 * visible en el cliente: cambiar de mes es instantáneo, sin ir al servidor.
 *
 * Los cambios (montos, TC, altas) se aplican al instante con un patch
 * optimista; el router.refresh() sincroniza con el servidor por detrás.
 */
export function BudgetView({
  initialMonth,
  lines: serverLines,
  values: serverValues,
  credits: serverCredits,
  cardsLoansByMonth,
  categorySpendByMonth,
  rateByMonth: serverRates,
  globalRate,
}: BudgetViewProps) {
  const server = useMemo<BudgetData>(
    () => ({
      lines: serverLines,
      values: serverValues,
      rateByMonth: serverRates,
      credits: serverCredits,
    }),
    [serverLines, serverValues, serverRates, serverCredits]
  );
  const [{ lines, values, rateByMonth, credits }, mutate] = useOptimisticPatches<
    BudgetData,
    BudgetPatch
  >(server, applyBudgetPatches);

  /** Monto de un renglón (sheet de edición). */
  function saveAmount(lineId: string, amount: number | null, scope: "month" | "fixed") {
    mutate({ type: "amount", lineId, month, amount, scope }, () =>
      setBudgetAmount(lineId, month, amount, scope)
    );
  }
  function saveRate(rate: number | null) {
    mutate({ type: "rate", month, rate }, () => setBudgetMonthRate(month, rate));
  }
  function saveEntry(input: BudgetEntryInput) {
    mutate({ type: "entry", tempId: newTempId(), ...input }, () => addBudgetEntry(input));
  }
  function saveCredit(input: CreditInput) {
    const until = shiftMonthKey(month > initialMonth ? month : initialMonth, 36);
    mutate({ type: "credits", items: creditInputToBudgetCredits(input, until) }, () =>
      createCredit(input)
    );
  }
  function editLine(row: BudgetRow) {
    // Recién agregado: todavía no tiene id real para guardar cambios.
    if (isTempId(row.line.id)) {
      toast.info("Guardando… probá de nuevo en un momento");
      return;
    }
    setEditing({ kind: "line", row });
  }

  const [editing, setEditing] = useState<Editing>(null);
  // Alta de un crédito o una deuda sin salir del presupuesto.
  const [newCredit, setNewCredit] = useState<"credit" | "debt" | null>(null);
  const peopleOf = (kind: "credit" | "debt") => [
    ...new Set(credits.filter((c) => (c.kind === "debt") === (kind === "debt")).map((c) => c.debtor)),
  ];
  const [month, setMonth] = useState(initialMonth);
  const monthLabel = monthLabelOf(month);

  const customRate = rateByMonth[month] ?? null;
  const rate = customRate ?? globalRate;
  const monthAll = credits.filter((c) => c.month === month);
  const monthCredits = monthAll.filter((c) => c.kind !== "debt");
  const monthDebts = monthAll.filter((c) => c.kind === "debt");
  // Créditos / deudas del mes agrupados por persona, con el total en pesos.
  const byPerson = (cs: BudgetCredit[]): PersonGroup[] =>
    [
      ...cs
        .reduce((map, c) => {
          const g = map.get(c.debtor) ?? { debtor: c.debtor, total: 0, items: [] as BudgetCredit[] };
          g.total += toArsAmount(c.amount, c.currency, rate);
          g.items.push(c);
          return map.set(c.debtor, g);
        }, new Map<string, PersonGroup>())
        .values(),
    ].sort((a, b) => b.total - a.total);
  const creditsByDebtor = byPerson(monthCredits);
  const debtsByPerson = byPerson(monthDebts);

  // Sin useMemo manual: lo memoiza el React Compiler.
  const s = computeBudget({
    lines,
    monthValues: new Map(values.filter((v) => v.month === month).map((v) => [v.line_id, v.amount])),
    credits: monthCredits,
    debts: monthDebts,
    cardsLoans: cardsLoansByMonth[month] ?? 0,
    rate,
    categorySpend: categorySpendByMonth?.[month],
  });

  // Renglones ocasionales (sin monto fijo, cargados en algún mes: aguinaldo,
  // un bono, un gasto puntual): sólo se muestran en los meses que tienen monto.
  const withValues = new Set(values.map((v) => v.line_id));
  const visible = (r: BudgetRow) =>
    r.custom ||
    r.envelope != null ||
    Number(r.line.default_amount) !== 0 ||
    !withValues.has(r.line.id);
  // Ingresos: sólo los que tienen monto este mes (los vacíos, como el
  // "Ingresos" sugerido, no suman nada; se cargan con "Agregar ingreso").
  const incomes = s.incomes.filter((r) => r.amount !== 0);
  const expenses = s.expenses.filter(visible);
  const incomeTotal = incomes.reduce((sum, r) => sum + r.ars, 0);

  function goTo(delta: number) {
    const next = shiftMonthKey(month, delta);
    setMonth(next);
    // La URL refleja el mes (para volver o recargar) sin navegar.
    window.history.replaceState(null, "", `/presupuesto?m=${next}`);
  }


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

      {/* Resumen: cuánto podés ahorrar este mes (Inversión total), en pesos
          y en dólares, y cómo se compone. */}
      <section className="glass-card rounded-[20px] px-5 py-[18px]">
        <p className="text-[12px] font-medium text-muted-foreground">Podés ahorrar este mes</p>
        <p
          className={cn(
            "mt-1 font-display text-[30px] font-bold leading-none tracking-tight tabular-nums",
            s.investmentTotal < 0 ? "text-destructive" : "text-foreground"
          )}
        >
          {fmtMoney(s.investmentTotal)}
        </p>
        <p
          className={cn(
            "mt-1.5 text-[17px] font-semibold tabular-nums",
            s.investmentTotal < 0 ? "text-destructive" : "text-primary"
          )}
        >
          {s.investmentUsd != null ? `≈ ${fmtMoney(s.investmentUsd, "USD")}` : "Configurá el tipo de cambio"}
        </p>

        <div className="mt-4 space-y-1.5 border-t border-border pt-3">
          {s.allocations
            .filter((r) => r.line.is_investment)
            .map((r) => (
              <SavingsLine
                key={r.line.id}
                label={r.line.name}
                value={fmtMoney(r.amount, r.line.currency)}
              />
            ))}
          <SavingsLine
            label="Inversiones (lo que queda)"
            value={fmtMoney(s.remainder)}
            negative={s.remainder < 0}
          />
          {s.allocations
            .filter((r) => !r.line.is_investment && r.amount !== 0)
            .map((r) => (
              <SavingsLine
                key={r.line.id}
                label={`${r.line.name} · aparte`}
                value={fmtMoney(r.amount, r.line.currency)}
                muted
              />
            ))}
        </div>
      </section>

      <BudgetSection title="Ingresos" total={s.totalIncome} sign="+">
        {incomes.map((r) => (
          <LineRow
            key={r.line.id}
            row={r}
            sign="+"
            // Con varias fuentes, cuánto pesa cada una.
            share={incomes.length > 1 && incomeTotal > 0 ? (r.ars / incomeTotal) * 100 : undefined}
            onClick={() => editLine(r)}
          />
        ))}
        <AddRow label="Agregar ingreso" onClick={() => setEditing({ kind: "add", lineKind: "income" })} />
        {/* Créditos: quién te debe este mes, con el detalle chico abajo. */}
        {creditsByDebtor.length === 0 ? (
          <AutoRow
            href="/creditos"
            label="Créditos"
            subtitle="Automático · nadie te debe este mes"
            amount={0}
            sign="+"
          />
        ) : (
          <PeopleGroup groups={creditsByDebtor} kind="credit" />
        )}
        <AddRow label="Agregar crédito" onClick={() => setNewCredit("credit")} />
      </BudgetSection>

      <BudgetSection title="Egresos" total={s.totalExpense} sign="−">
        <AutoRow
          href={`/periodos/${month}`}
          label="Tarjetas y préstamos"
          subtitle="Automático · lo que vence este mes"
          amount={s.cardsLoans}
          sign="−"
        />
        {expenses.map((r) => (
          <LineRow key={r.line.id} row={r} sign="−" onClick={() => editLine(r)} />
        ))}
        <AddRow label="Agregar gasto" onClick={() => setEditing({ kind: "add", lineKind: "expense" })} />
        {/* Deudas: a quién le debés este mes, con el detalle chico abajo. */}
        {debtsByPerson.length === 0 ? (
          <AutoRow
            href="/deudas"
            label="Deudas"
            subtitle="Automático · no le debés a nadie este mes"
            amount={0}
            sign="−"
          />
        ) : (
          <PeopleGroup groups={debtsByPerson} kind="debt" />
        )}
        <AddRow label="Agregar deuda" onClick={() => setNewCredit("debt")} />
      </BudgetSection>

      <BudgetSection title="Ahorro e inversiones">
        {s.allocations.map((r) => (
          <LineRow
            key={r.line.id}
            row={r}
            pct={r.pct}
            onClick={() => editLine(r)}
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
        monthLabel={monthLabel}
        customRate={customRate}
        globalRate={globalRate}
        onSaveAmount={saveAmount}
        onSaveRate={saveRate}
        onClose={() => setEditing(null)}
      />

      <NewCreditSheet
        kind={newCredit ?? "credit"}
        open={newCredit != null}
        debtors={peopleOf(newCredit ?? "credit")}
        month={month}
        onCreate={saveCredit}
        onClose={() => setNewCredit(null)}
      />

      <AddEntrySheet
        key={editing?.kind === "add" ? `add-${editing.lineKind}` : "add-none"}
        lineKind={editing?.kind === "add" ? editing.lineKind : null}
        lines={lines}
        month={month}
        monthLabel={monthLabel}
        onSave={saveEntry}
        onClose={() => setEditing(null)}
      />
    </>
  );
}

/**
 * Créditos (o deudas) del mes en un solo renglón con el total; al tocarlo se
 * despliega cada persona con su detalle.
 */
function PeopleGroup({ groups, kind }: { groups: PersonGroup[]; kind: "credit" | "debt" }) {
  const [open, setOpen] = useState(false);
  const debt = kind === "debt";
  const total = groups.reduce((s, g) => s + g.total, 0);
  const n = groups.length;
  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full items-center gap-2 px-4 py-3 text-left transition-colors hover:bg-muted/50 active:bg-muted/80"
      >
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[14px] font-medium text-foreground">
            {debt ? "Deudas" : "Créditos"}
          </span>
          <span className="block truncate text-[12px] text-muted-foreground">
            {debt
              ? `Le debés a ${n} persona${n === 1 ? "" : "s"}`
              : `${n} persona${n === 1 ? " te debe" : "s te deben"}`}
          </span>
        </span>
        <span
          className={cn(
            "flex-shrink-0 text-[14px] font-semibold tabular-nums",
            debt ? "text-destructive" : "text-foreground"
          )}
        >
          {signed(fmtMoney(total), debt ? "−" : "+", total === 0)}
        </span>
        <ChevronDown
          className={cn(
            "h-4 w-4 flex-shrink-0 text-muted-foreground/70 transition-transform",
            open && "rotate-180"
          )}
        />
      </button>
      {open && (
        <div className="border-t border-border/60 bg-muted/20 [&>*:not(:last-child)]:border-b [&>*:not(:last-child)]:border-border/60">
          {groups.map((g) => (
            <PersonRow key={g.debtor} group={g} kind={kind} />
          ))}
        </div>
      )}
    </div>
  );
}

/** Una persona con lo que debe (o le debés) este mes y el detalle chico abajo. */
function PersonRow({ group: g, kind }: { group: PersonGroup; kind: "credit" | "debt" }) {
  const debt = kind === "debt";
  return (
    <Link
      href={`${debt ? "/deudas" : "/creditos"}/${encodeURIComponent(g.debtor)}`}
      className="flex w-full items-start gap-2 px-4 py-3 transition-colors hover:bg-muted/50 active:bg-muted/80"
    >
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[14px] font-medium text-foreground">
          {g.debtor}
          <span className="ml-1.5 text-[11px] font-normal text-muted-foreground">
            {debt ? "le debés" : "te debe"}
          </span>
        </span>
        {g.items.map((c, i) => (
          <span
            key={i}
            className="flex items-center gap-1 text-[11px] leading-snug text-muted-foreground"
          >
            {c.collected && <Check className="h-3 w-3 flex-shrink-0 text-emerald-500" strokeWidth={3} />}
            <span className="min-w-0 truncate">
              {c.detail} · {fmtMoney(c.amount, c.currency)}
              {c.collected ? (debt ? " · pagado" : " · cobrado") : ""}
            </span>
          </span>
        ))}
      </span>
      <span className="flex-shrink-0 text-[14px] font-semibold tabular-nums text-foreground">
        {fmtMoney(g.total)}
      </span>
      <ChevronRight className="mt-0.5 h-4 w-4 flex-shrink-0 text-muted-foreground/70" />
    </Link>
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

/** Renglón chico del resumen de ahorro. */
function SavingsLine({
  label,
  value,
  negative,
  muted,
}: {
  label: string;
  value: string;
  negative?: boolean;
  muted?: boolean;
}) {
  return (
    <div className={cn("flex items-baseline justify-between gap-3 text-[13px]", muted && "opacity-60")}>
      <span className="min-w-0 truncate text-muted-foreground">{label}</span>
      <span
        className={cn(
          "flex-shrink-0 font-semibold tabular-nums",
          negative ? "text-destructive" : "text-foreground"
        )}
      >
        {value}
      </span>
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
  footer,
}: {
  label: string;
  subtitle?: string;
  /** Debajo del subtítulo (ej. la barra de lo gastado). */
  footer?: React.ReactNode;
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
        {footer}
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
  share,
  onClick,
}: {
  row: BudgetRow;
  sign?: "+" | "−";
  pct?: number;
  /** % del total de ingresos. */
  share?: number;
  onClick: () => void;
}) {
  const usd = row.line.currency === "USD";
  const env = row.envelope;
  const subtitle = [
    env
      ? env.budget > 0
        ? env.remaining >= 0
          ? `Gastaste ${fmtMoney(env.spent)} de ${fmtMoney(env.budget)}`
          : `Te pasaste ${fmtMoney(-env.remaining)} de ${fmtMoney(env.budget)}`
        : `Gastado: ${fmtMoney(env.spent)}`
      : null,
    usd ? `≈ ${fmtMoney(row.ars)}` : null,
    share != null ? `${Math.round(share)}% de los ingresos` : null,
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
      footer={
        env && env.budget > 0 ? (
          <span className="mt-1.5 block h-1.5 w-full overflow-hidden rounded-full bg-muted">
            <span
              className={cn(
                "block h-full rounded-full",
                env.remaining < 0 ? "bg-destructive" : "bg-primary"
              )}
              style={{ width: `${Math.min(100, (env.spent / env.budget) * 100)}%` }}
            />
          </span>
        ) : undefined
      }
    />
  );
}

function AddRow({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-center gap-2 px-4 py-3 text-[14px] font-medium text-primary transition-colors hover:bg-muted/50"
    >
      <Plus className="h-4 w-4" />
      {label}
    </button>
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
  monthLabel,
  customRate,
  globalRate,
  onSaveAmount,
  onSaveRate,
  onClose,
}: {
  editing: Editing;
  monthLabel: string;
  customRate: number | null;
  globalRate: number | null;
  onSaveAmount: (lineId: string, amount: number | null, scope: "month" | "fixed") => void;
  onSaveRate: (rate: number | null) => void;
  onClose: () => void;
}) {
  const row = editing?.kind === "line" ? editing.row : null;
  const [value, setValue] = useState<number | undefined>(
    // Renglón con categoría: se edita lo presupuestado, no lo que queda.
    row ? (row.envelope?.budget ?? row.amount) : (customRate ?? globalRate ?? undefined)
  );

  // Se aplica al instante (optimista) y se cierra; si falla, se revierte.
  function run(save: () => void) {
    save();
    onClose();
  }

  return (
    <Sheet
      open={editing != null && editing.kind !== "add"}
      onOpenChange={(o) => !o && onClose()}
    >
      <SheetContent side="bottom" className="rounded-t-3xl pb-[env(safe-area-inset-bottom)]">
        <SheetHeader>
          <SheetTitle>{row ? row.line.name : "Tipo de cambio"}</SheetTitle>
          <SheetDescription>
            {row
              ? row.custom
                ? `${monthLabel} tiene un monto propio. Fijo: ${fmtMoney(Number(row.line.default_amount), row.line.currency)}`
                : row.envelope
                  ? `Lo que tenés para gastar en ${monthLabel}. Lo gastado en la categoría le va restando.`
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
                onClick={() => run(() => onSaveAmount(row.line.id, value ?? 0, "month"))}
              >
                Guardar sólo para {monthLabel}
              </Button>
              <Button
                variant="outline"
                className="h-10 w-full"
                onClick={() => run(() => onSaveAmount(row.line.id, value ?? 0, "fixed"))}
              >
                Guardar como monto fijo
              </Button>
              {row.custom && (
                <Button
                  variant="ghost"
                  className="h-10 w-full text-muted-foreground"
                  onClick={() => run(() => onSaveAmount(row.line.id, null, "month"))}
                >
                  {Number(row.line.default_amount) === 0
                    ? `Quitar de ${monthLabel}`
                    : "Volver al monto fijo"}
                </Button>
              )}
            </>
          ) : (
            <>
              <Button
                className="btn-glass-primary h-10 w-full"
                disabled={!(value && value > 0)}
                onClick={() => run(() => onSaveRate(value ?? null))}
              >
                Usar para {monthLabel}
              </Button>
              {customRate != null && (
                <Button
                  variant="ghost"
                  className="h-10 w-full text-muted-foreground"
                  onClick={() => run(() => onSaveRate(null))}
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

/** Alta rápida de una fuente de ingreso o un gasto, fijo u ocasional. */
function AddEntrySheet({
  lineKind,
  lines,
  month,
  monthLabel,
  onSave,
  onClose,
}: {
  lineKind: "income" | "expense" | null;
  lines: BudgetLine[];
  month: string;
  monthLabel: string;
  onSave: (input: BudgetEntryInput) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState("");
  const [currency, setCurrency] = useState<Currency>("ARS");
  const [amount, setAmount] = useState<number | undefined>();
  const [scope, setScope] = useState<"month" | "fixed">("fixed");

  const isIncome = lineKind === "income";
  const sameKind = lines.filter((l) => l.kind === lineKind && !l.archived);
  // Si el nombre es uno que ya existe, se carga en ese renglón (con su moneda).
  const existing = sameKind.find(
    (l) => l.name.trim().toLocaleLowerCase("es") === name.trim().toLocaleLowerCase("es")
  );
  const effectiveCurrency = existing?.currency ?? currency;

  function save() {
    if (!lineKind) return;
    const input: BudgetEntryInput = {
      name: name.trim(),
      kind: lineKind,
      currency: effectiveCurrency,
      amount: amount ?? 0,
      month,
      scope,
    };
    // Se valida acá para no cerrar el sheet (y perder lo escrito) si falta algo.
    const invalid = validateBudgetEntry(input);
    if (invalid) {
      toast.error(invalid);
      return;
    }
    onSave(input);
    onClose();
  }

  return (
    <Sheet open={lineKind != null} onOpenChange={(o) => !o && onClose()}>
      <SheetContent
        side="bottom"
        className="max-h-[92dvh] overflow-y-auto rounded-t-3xl pb-[env(safe-area-inset-bottom)]"
      >
        <SheetHeader>
          <SheetTitle>{isIncome ? "Nuevo ingreso" : "Nuevo gasto"}</SheetTitle>
          <SheetDescription>
            {isIncome
              ? "Sueldo, honorarios, alquiler que cobrás, aguinaldo, un bono…"
              : "Un gasto fijo nuevo o uno puntual de este mes."}
          </SheetDescription>
        </SheetHeader>

        <div className="space-y-4 px-4 pb-4">
          <div className="space-y-1.5">
            <Label htmlFor="entry-name">{isIncome ? "Fuente" : "Gasto"}</Label>
            <Input
              id="entry-name"
              list="entry-names"
              value={name}
              maxLength={40}
              placeholder={isIncome ? "Ej: Sueldo, Aguinaldo" : "Ej: Seguro del auto"}
              onChange={(e) => setName(e.target.value)}
              className="h-10"
              autoFocus
            />
            <datalist id="entry-names">
              {sameKind.map((l) => (
                <option key={l.id} value={l.name} />
              ))}
            </datalist>
            {existing && (
              <p className="text-[12px] text-muted-foreground">
                Ya existe: se carga en ese renglón.
              </p>
            )}
          </div>

          {!existing && (
            <div className="grid grid-cols-2 gap-2">
              {(["ARS", "USD"] as const).map((c) => (
                <button
                  key={c}
                  type="button"
                  className={cn(fieldOption(currency === c), "text-center")}
                  onClick={() => setCurrency(c)}
                >
                  {c === "ARS" ? "Pesos" : "Dólares"}
                </button>
              ))}
            </div>
          )}

          <div className="space-y-1.5">
            <Label>Monto</Label>
            <AmountInput
              value={amount}
              onChange={setAmount}
              prefix={effectiveCurrency === "USD" ? "u$s" : "$"}
              size="lg"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              className={cn(fieldOption(scope === "fixed"), "text-center")}
              onClick={() => setScope("fixed")}
            >
              Todos los meses
            </button>
            <button
              type="button"
              className={cn(fieldOption(scope === "month"), "text-center")}
              onClick={() => setScope("month")}
            >
              Sólo {monthLabel}
            </button>
          </div>

          <Button className="btn-glass-primary h-10 w-full" onClick={save}>
            Agregar
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
