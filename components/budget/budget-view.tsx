"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import { Check, ChevronDown, ChevronLeft, ChevronRight, Plus, RefreshCw, Undo2 } from "lucide-react";
import {
  adjustFundBalance,
  createMovement,
  deleteMovement,
  updateMovement,
} from "@/actions/movements";
import { MovementSheet } from "@/components/budget/movement-sheet";
import {
  convertAmount,
  defaultDateFor,
  availableNow,
  fundBalance,
  insufficientBalance,
  lastUsedFundId,
  lineDone,
  lineMovementKind,
  lineProgress,
  type LineProgress,
} from "@/lib/budget/movements";
import {
  addBudgetEntry,
  setBudgetAmount,
  setBudgetMonthRate,
  type BudgetEntryInput,
} from "@/actions/budget";
import { createCredit, type CreditInput } from "@/actions/credits";
import { AmountInput } from "@/components/expenses/amount-input";
import { NewCreditSheet, type OtherTitular } from "@/components/credits/credits-view";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { fieldOption } from "@/components/shared/field-styles";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { capitalize, cn, formatCurrency, formatDate } from "@/lib/utils";
import { computeBudget, expenseStatus, type BudgetRow } from "@/lib/budget/calculate";
import { parseLocalDate } from "@/lib/periods/calculate";
import { shiftMonthKey } from "@/lib/vencimientos";
import {
  applyBudgetPatches,
  balanceByPerson,
  creditInputToBudgetCredits,
  isTempId,
  newTempId,
  type BudgetCredit,
  type BudgetData,
  type BudgetPatch,
  type PersonBalance,
} from "@/lib/budget/optimistic";
import { validateBudgetEntry } from "@/lib/budget/validate";
import { useOptimisticPatches } from "@/lib/hooks/use-optimistic-patches";
import type { CategorySpend, CategorySpendByMonth, CategorySpendItem } from "@/lib/budget/categories";
import { lineCategoryIds, lineSpend } from "@/lib/budget/line-categories";
import { useSavingsCardPrefs } from "@/lib/budget/savings-card-prefs";
import { countsForMonth, FUND_KINDS, openingBalance } from "@/lib/budget/funds";
import {
  FUND_COLOR,
  FUND_ICON,
  FundDetailSheet,
  FundIconRow,
  FundsSheet,
} from "@/components/budget/funds-sheet";
import type { BudgetFund, BudgetLine, Currency, FundMovement } from "@/lib/supabase/database.types";

export type { BudgetCredit };

/** Un movimiento del dinero disponible, con el nombre de lo que pagó o cobró. */
export type BudgetMovement = Pick<
  FundMovement,
  "id" | "fund_id" | "date" | "month" | "kind" | "amount" | "line_id" | "note" | "created_at"
> & {
  /** Renglón, vencimiento, crédito o inversión vinculado. */
  label: string | null;
  /** Atado a un vencimiento o crédito (se crea / borra al marcarlo). */
  linked: boolean;
  /** Pago de un servicio (Vencimientos). */
  bill: boolean;
  /** "Gasto", "Aporte", "Pago" (de Vencimientos), "Ingreso"… */
  kindLabel: string;
};

type MovementEditing =
  // Cobro de un ingreso.
  | { mode: "line"; row: BudgetRow; progress: LineProgress }
  | { mode: "income"; fund: BudgetFund }
  | { mode: "edit"; movement: BudgetMovement }
  | null;

type PersonGroup = PersonBalance;

interface BudgetViewProps {
  /** Titular activo: qué se ve en la tarjeta de Ahorro es de cada uno. */
  titularId: string | null;
  /** Mes inicial ("YYYY-MM"), de la URL o el actual. */
  initialMonth: string;
  lines: BudgetLine[];
  /** Montos propios de cada mes, de todos los meses. */
  values: { line_id: string; month: string; amount: number }[];
  credits: BudgetCredit[];
  /** Tarjetas + préstamos que vencen en cada mes. */
  cardsLoansByMonth: Record<string, number>;
  /** Gastado por categoría en cada mes (renglones conectados a alguna). */
  categorySpendByMonth?: CategorySpendByMonth;
  /** id de categoría → nombre (renglones con varias categorías). */
  categoryLabels?: Record<string, string>;
  /** Subcategoría → su categoría padre. */
  categoryParents?: Record<string, string>;
  /** Hoy, "YYYY-MM-DD" (Argentina): ritmo del mes y meses ya cerrados. */
  today: string;
  /** TC propio de cada mes que lo tenga. */
  rateByMonth: Record<string, number>;
  globalRate: number | null;
  /** Los otros titulares: se pueden elegir al cargar un crédito / deuda. */
  otherTitulares?: OtherTitular[];
  /** Dinero disponible: lugares con plata del titular. null sin la migración 0029. */
  funds?: BudgetFund[] | null;
  /** Saldos reales cargados de esos lugares, de todos los meses. */
  fundBalances?: { fund_id: string; month: string; amount: number }[];
  /** Movimientos de esos lugares (pagos, cobros, ajustes, aportes). null sin la migración 0034. */
  movements?: BudgetMovement[] | null;
  /** Abre "Ajustar saldo" de ese lugar al entrar (desde el alta de un gasto sin saldo). */
  initialAdjustFundId?: string;
  /** Abre Dinero disponible al entrar (para agregar un lugar). */
  initialFundsOpen?: boolean;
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
  titularId,
  initialMonth,
  lines: serverLines,
  values: serverValues,
  credits: serverCredits,
  cardsLoansByMonth,
  categorySpendByMonth,
  categoryLabels = {},
  categoryParents = {},
  today,
  rateByMonth: serverRates,
  globalRate,
  otherTitulares,
  funds = null,
  fundBalances = [],
  movements = null,
  initialAdjustFundId,
  initialFundsOpen = false,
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
  // Las mismas personas para créditos y deudas (quien tiene un crédito se
  // puede elegir al cargar una deuda, y al revés).
  const peopleOf = () => [...new Set(credits.map((c) => c.debtor.trim()))];
  const [month, setMonth] = useState(initialMonth);
  const monthLabel = monthLabelOf(month);
  const currentMonthKey = today.slice(0, 7);

  const customRate = rateByMonth[month] ?? null;
  const rate = customRate ?? globalRate;
  // Qué renglones fijos se ven en la tarjeta de Ahorro (se elige en Renglones).
  const { prefs: savingsPrefs } = useSavingsCardPrefs(titularId);
  // Créditos / deudas del mes por persona, compensados: si alguien te debe
  // y le debés, queda sólo el saldo, en créditos o en deudas según quién
  // debe más (total en pesos).
  const { credits: creditsByDebtor, debts: debtsByPerson } = balanceByPerson(
    credits.filter((c) => c.month === month),
    rate
  );

  // El presupuesto de cualquier mes arrancando con `opening` en pesos (para
  // el visible y para ir pasando lo que sobra de un mes al siguiente).
  // Sin useMemo manual: lo memoiza el React Compiler.
  const rateOf = (m: string) => rateByMonth[m] ?? globalRate;
  function summaryOf(m: string, opening: number) {
    const r = rateOf(m);
    const byPerson = m === month ? { credits: creditsByDebtor, debts: debtsByPerson } : balanceByPerson(credits.filter((c) => c.month === m), r);
    return computeBudget({
      lines,
      monthValues: new Map(values.filter((v) => v.month === m).map((v) => [v.line_id, v.amount])),
      credits: byPerson.credits.map((g) => ({ amount: g.total, currency: "ARS" as const })),
      debts: byPerson.debts.map((g) => ({ amount: g.total, currency: "ARS" as const })),
      cardsLoans: cardsLoansByMonth[m] ?? 0,
      rate: r,
      categorySpend: categorySpendByMonth?.[m],
      opening,
      paidByLine: paidByLineOf(m),
    });
  }
  // Lo gastado (o aportado) desde un lugar en cada renglón del mes, en su
  // moneda: baja lo que queda del renglón; al disponible sólo lo que se pasa.
  function paidByLineOf(m: string): Record<string, number> {
    const ids = new Set(monthMovements(m).map((x) => x.line_id).filter(Boolean));
    return Object.fromEntries(
      lines
        .filter((l) => ids.has(l.id))
        .map((l) => [l.id, lineDone({ line: l, month: m, movements: movements ?? [], fundCurrency, rate: rateOf(m) })])
    );
  }
  const fundCurrency: Record<string, Currency> = Object.fromEntries(
    (funds ?? []).map((f) => [f.id, f.currency] as const)
  );
  const monthMovements = (m: string) => (movements ?? []).filter((x) => x.month === m);
  // Dinero disponible al empezar el mes: los saldos cargados, o lo que sobró
  // del anterior (después de gastos y destinos).
  // Eliminados recién (antes de que vuelva el servidor): salen del total ya.
  const [removedFunds, setRemovedFunds] = useState<Set<string>>(() => new Set());
  const liveFunds = (funds ?? []).filter((f) => !removedFunds.has(f.id));
  const opening = openingBalance({
    month,
    funds: liveFunds,
    balances: fundBalances,
    rateOf,
    remainderOf: (m, o) => summaryOf(m, o).remainder,
  });
  const s = summaryOf(month, opening.amount);
  const activeFunds = liveFunds.filter((f) => !f.archived);
  const monthFundBalances = Object.fromEntries(
    fundBalances.filter((b) => b.month === month).map((b) => [b.fund_id, b.amount] as const)
  );
  const [fundsOpen, setFundsOpen] = useState(initialFundsOpen);
  // Llegó con ?ajustar= o ?lugares=: se abrió lo pedido y la URL queda limpia
  // (para que recargar no lo vuelva a abrir).
  useEffect(() => {
    if (initialAdjustFundId || initialFundsOpen) {
      window.history.replaceState(null, "", `/presupuesto?m=${initialMonth}`);
    }
  }, [initialAdjustFundId, initialFundsOpen, initialMonth]);
  // Dinero disponible desplegado: arranca cerrado cada vez que se abre la app.
  const [fundsExpanded, setFundsExpanded] = useState(false);
  // Un lugar por dentro: sus saldos mes a mes.
  const [fundDetail, setFundDetail] = useState<BudgetFund | null>(null);
  const prevMonthLabel = monthLabelOf(shiftMonthKey(month, -1));
  const fundSubtitle = (f: BudgetFund) =>
    countsForMonth(f)
      ? FUND_KINDS.find((k) => k.value === f.kind)?.label
      : "No es para el mes · no se suma";
  // Último saldo cargado de un lugar hasta este mes (para verlo aunque el mes
  // arranque con lo que sobró).
  const lastBalanceOf = (f: BudgetFund) =>
    fundBalances
      .filter((b) => b.fund_id === f.id && b.month <= month)
      .sort((a, b) => b.month.localeCompare(a.month))[0];
  // Cada lugar con su monto (el del mes o el último cargado), de mayor a menor.
  const fundRows = activeFunds
    .map((f) => {
      const current = monthFundBalances[f.id];
      const last = current == null ? lastBalanceOf(f) : undefined;
      const amount = current ?? last?.amount;
      const ars = amount == null ? 0 : f.currency === "USD" ? amount * (rateOf(month) ?? 0) : amount;
      return { f, current, last, amount, ars };
    })
    .sort((a, b) => b.ars - a.ars);
  const latestFundBalances = Object.fromEntries(
    fundRows.filter((r) => r.amount != null).map((r) => [r.f.id, r.amount!] as const)
  );

  // ── Movimientos: gastos y cobros de renglones, saldo de cada lugar.
  const router = useRouter();
  const [moving, startMoving] = useTransition();
  const [movementEditing, setMovementEditing] = useState<MovementEditing>(null);
  const [adjusting, setAdjusting] = useState<BudgetFund | null>(
    () => (initialAdjustFundId && (funds ?? []).find((f) => f.id === initialAdjustFundId && !f.archived)) || null
  );
  // Se pueden registrar cobros: con la migración y algún lugar.
  const canMove = funds != null && movements != null && activeFunds.length > 0;
  const balanceOfFund = (f: BudgetFund) =>
    fundBalance({ fundId: f.id, month, balances: fundBalances, movements: movements ?? [] });
  const currentBalances = Object.fromEntries(activeFunds.map((f) => [f.id, balanceOfFund(f).current] as const));
  // Mes en curso: lo que hay hoy, con los gastos ya descontados. En los
  // otros meses, con cuánto arranca.
  const isCurrentMonth = month === currentMonthKey;
  const availableTotal =
    isCurrentMonth && movements != null
      ? availableNow({ month, funds: activeFunds, balances: fundBalances, movements, opening, rate })
      : opening.amount;
  const balanceLabel = month === currentMonthKey ? "Saldo hoy" : month < currentMonthKey ? "Saldo al cierre" : null;
  const movementCounts = Object.fromEntries(
    activeFunds.map((f) => [f.id, (movements ?? []).filter((m) => m.fund_id === f.id).length] as const)
  );
  const lineMovements = (line: BudgetLine) =>
    monthMovements(month).filter((m) => m.line_id === line.id && m.kind === lineMovementKind(line.kind));
  const lineDoneOf = (line: BudgetLine) =>
    lineDone({ line, month, movements: movements ?? [], fundCurrency, rate });
  function progressOf(r: BudgetRow): LineProgress {
    return lineProgress(r.amount, lineDoneOf(r.line));
  }
  /** Cobrar un ingreso. */
  function startCollect(r: BudgetRow) {
    if (isTempId(r.line.id)) {
      toast.info("Guardando… probá de nuevo en un momento");
      return;
    }
    setEditing(null);
    setMovementEditing({ mode: "line", row: r, progress: progressOf(r) });
  }
  function runMovement(action: () => Promise<{ success: boolean; error?: string }>, ok?: string) {
    startMoving(async () => {
      const res = await action();
      if (!res.success) {
        toast.error(res.error ?? "No se pudo guardar");
        return;
      }
      if (ok) toast.success(ok);
      setMovementEditing(null);
      setAdjusting(null);
      router.refresh();
    });
  }
  const fundName = (id: string) => (funds ?? []).find((f) => f.id === id)?.name ?? "Lugar eliminado";
  /**
   * Al editar un gasto o aporte: el monto no puede superar el saldo del lugar
   * en el mes del gasto (sin contar lo que ya descontaba este mismo).
   * Devuelve true si alcanza; si no, avisa con acceso a "Ajustar saldo".
   */
  function checkBalance(m: BudgetMovement, d: { fundId: string; date: string; amount: number }) {
    const fund = activeFunds.find((f) => f.id === d.fundId);
    if (!fund) return true;
    const short = insufficientBalance({
      fundId: fund.id,
      date: d.date,
      amount: d.amount,
      balances: fundBalances,
      movements: movements ?? [],
      excludeId: m.id,
    });
    if (!short) return true;
    toast.error(`En ${fund.name} tenés ${fmtMoney(short.available, fund.currency)}`, {
      action: {
        label: "Ajustar saldo",
        onClick: () => {
          setMovementEditing(null);
          setAdjusting(fund);
        },
      },
    });
    return false;
  }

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
  const expenses = s.expenses.filter((r) => visible(r) || r.spent !== 0);
  // Gastado en el mes, en pesos: tarjetas y préstamos + lo pagado desde un
  // lugar (renglones y servicios). Lo de tarjeta de cada renglón ya está en
  // el primer término. Pagar un resumen o una cuota no se vuelve a sumar.
  const spentTotal =
    s.cardsLoans +
    s.expenses.reduce(
      (sum, r) => sum + (convertAmount(r.envelope ? r.envelope.paid : r.spent, r.line.currency, "ARS", rate) ?? 0),
      0
    ) +
    monthMovements(month)
      .filter((m) => m.bill && m.kind === "payment" && !m.line_id)
      .reduce((sum, m) => sum + (convertAmount(Number(m.amount), fundCurrency[m.fund_id] ?? "ARS", "ARS", rate) ?? 0), 0);
  // Algún renglón con presupuesto sin terminar: el total lo incluye.
  const hasReserved = expenses.some((r) => r.planned > 0 && r.shown > 0);

  // Mes en curso: cuánto pasó (0–1), para comparar con lo gastado.
  const currentMonth = currentMonthKey;
  const pace =
    month === currentMonth
      ? Number(today.slice(8, 10)) / new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0).getDate()
      : undefined;
  // Lo gastado en los 3 meses anteriores, para el renglón que se edita.
  const history =
    editing?.kind === "line" && editing.row.envelope
      ? [1, 2, 3].map((k) => {
          const m = shiftMonthKey(month, -k);
          return { month: m, spent: lineSpend(editing.row.line, categorySpendByMonth?.[m]).inCards };
        })
      : undefined;

  // Destinos de inversión (USD Personales) e Inversiones (lo que queda del
  // disponible después de todos los destinos), en pesos. Nada baja de 0: si
  // el total no alcanza para los destinos se muestra lo que alcanza, y lo que
  // queda para Inversiones nunca es negativo.
  const investRows = s.allocations
    .filter((r) => r.line.is_investment)
    .reduce<{ rows: { row: BudgetRow; amount: number }[]; left: number }>(
      (acc, r) => {
        const ars = Math.min(Math.max(r.ars, 0), acc.left);
        return { rows: [...acc.rows, { row: r, amount: ars }], left: acc.left - ars };
      },
      { rows: [], left: Math.max(s.investmentTotal, 0) }
    ).rows;
  const invest = Math.max(s.remainder, 0);
  // Ahorro: la suma de los renglones de arriba, en dólares (null sin TC).
  const savingsUsd = rate ? (investRows.reduce((sum, r) => sum + r.amount, 0) + invest) / rate : null;

  /** Textos, valores iniciales y acciones del sheet de movimientos. */
  function movementSheetProps(e: MovementEditing) {
    const todayDate = defaultDateFor(month, today);
    if (e?.mode === "line") {
      const left = e.progress.left;
      return {
        title: `Cobrar ${e.row.line.name}`,
        description: `Cobrado ${fmtMoney(e.progress.done, e.row.line.currency)} de ${fmtMoney(e.progress.target, e.row.line.currency)} en ${monthLabel}.`,
        initial: {
          fundId: lastUsedFundId(
            (movements ?? []).filter((m) => activeFunds.some((f) => f.id === m.fund_id)),
            ["income"]
          ),
          date: todayDate,
          amount: undefined,
          note: "",
        },
        // Lo que falta, en la moneda del lugar (con el TC del mes).
        prefillFor: (c: Currency) => {
          if (!(left > 0)) return undefined;
          const v = convertAmount(left, e.row.line.currency, c, rate);
          return v == null ? undefined : Math.round(v * 100) / 100;
        },
        submitLabel: "Registrar cobro",
        onSubmit: (d: { fundId: string; date: string; amount: number; note: string }) =>
          runMovement(
            () =>
              createMovement({
                fundId: d.fundId,
                date: d.date,
                kind: "income",
                amount: d.amount,
                lineId: e.row.line.id,
                note: d.note,
              }),
            "Cobro registrado"
          ),
      };
    }
    if (e?.mode === "income") {
      return {
        title: `Ingreso en ${e.fund.name}`,
        description: "Plata que entró sin un renglón del presupuesto (una venta, un reintegro…).",
        initial: { fundId: e.fund.id, date: todayDate, amount: undefined, note: "" },
        submitLabel: "Agregar ingreso",
        onSubmit: (d: { fundId: string; date: string; amount: number; note: string }) =>
          runMovement(
            () => createMovement({ fundId: d.fundId, date: d.date, kind: "income", amount: d.amount, note: d.note }),
            "Ingreso agregado"
          ),
      };
    }
    if (e?.mode === "edit") {
      const m = e.movement;
      // Gasto o aporte cargado desde el "+": no puede dejar el lugar en negativo.
      const spending = m.kind === "payment" && m.line_id != null && !m.linked;
      return {
        title: m.label ?? m.kindLabel,
        description: m.linked
          ? "Está vinculado a un vencimiento o crédito: si lo desmarcás como pagado, se borra solo."
          : undefined,
        initial: { fundId: m.fund_id, date: m.date, amount: Number(m.amount), note: m.note ?? "" },
        submitLabel: "Guardar",
        onSubmit: (d: { fundId: string; date: string; amount: number; note: string }) =>
          (!spending || checkBalance(m, d)) &&
          runMovement(
            () => updateMovement(m.id, { fundId: d.fundId, date: d.date, amount: d.amount, note: d.note }),
            "Movimiento actualizado"
          ),
        onDelete: () => runMovement(() => deleteMovement(m.id), "Movimiento eliminado"),
      };
    }
    return {
      title: "",
      initial: { fundId: null, date: todayDate, amount: undefined, note: "" },
      submitLabel: "",
      onSubmit: () => {},
    };
  }

  function goTo(delta: number) {
    const next = shiftMonthKey(month, delta);
    setMonth(next);
    // La URL refleja el mes (para volver o recargar) sin navegar.
    window.history.replaceState(null, "", `/presupuesto?m=${next}`);
  }


  return (
    <>
      {/* Resumen: el mes (con sus flechas), el saldo del mes (Inversión
          total) en pesos y cómo se compone en dólares. */}
      <section className="glass-card rounded-[20px] px-5 pb-[18px] pt-2.5">
        <nav className="-mx-2.5 mb-3.5 flex items-center justify-between border-b border-border pb-2.5">
          <MonthArrow label="Mes anterior" onClick={() => goTo(-1)}>
            <ChevronLeft className="h-5 w-5" />
          </MonthArrow>
          <span className="font-display text-[16px] font-semibold text-foreground">{monthLabel}</span>
          <MonthArrow label="Mes siguiente" onClick={() => goTo(1)}>
            <ChevronRight className="h-5 w-5" />
          </MonthArrow>
        </nav>
        <p
          className={cn(
            "mt-1 font-display text-[30px] font-bold leading-none tracking-tight tabular-nums",
            s.investmentTotal < 0 ? "text-destructive" : "text-foreground"
          )}
        >
          {fmtMoney(s.investmentTotal)}
        </p>

        {/* Cómo se reparte: los destinos marcados para la tarjeta (USD
            Personales), que se tocan para editarlos, e Inversiones. Cierra
            con el Ahorro: todo eso en dólares. Qué se ve se elige en
            Renglones → Tarjeta de Ahorro. */}
        {(investRows.length > 0 || savingsPrefs.showInvestments) && (
        <div className="mt-4 space-y-1.5 border-t border-border pt-3">
          {investRows.map(({ row: r, amount }) => (
            <SavingsLine
              key={r.line.id}
              label={r.line.name}
              // Los renglones en dólares (USD Personales) se ven en dólares.
              value={
                r.line.currency === "USD" && rate ? fmtMoney(amount / rate, "USD") : fmtMoney(amount)
              }
              onClick={() => editLine(r)}
            />
          ))}
          {savingsPrefs.showInvestments && <SavingsLine label="Inversiones" value={fmtMoney(invest)} />}
        </div>
        )}
        {savingsPrefs.showSavings && (
        <div className="mt-3 flex items-center justify-between gap-3 border-t border-border pt-3">
          <span className="text-[14px] font-semibold text-foreground">Ahorro</span>
          {savingsUsd != null ? (
            <span className="rounded-lg bg-primary/10 px-2 py-0.5 text-[15px] font-bold tabular-nums text-primary dark:bg-[#0A2540] dark:text-[#5AA8FF]">
              {fmtMoney(savingsUsd, "USD")}
            </span>
          ) : (
            <span className="text-[12px] text-muted-foreground">Configurá el tipo de cambio</span>
          )}
        </div>
        )}
      </section>

      {month < currentMonth && <MonthClosing rows={s.expenses} monthLabel={monthLabel} />}

      {/* Las altas van en el "+" de cada sección (antes eran filas "Agregar…"
          que alargaban la lista). Créditos y deudas sólo si hay en el mes. */}
      {/* Dinero disponible: con cuánto arranca el mes (bancos, billeteras,
          efectivo). Se suma al disponible. Cada lugar se toca para ver sus
          saldos mes a mes. Sin la migración 0029, no está. */}
      {funds != null && (
        <FundsGroup
          total={availableTotal}
          empty={activeFunds.length === 0 && opening.source === "none"}
          expanded={fundsExpanded}
          onToggle={() => setFundsExpanded((o) => !o)}
          onEnter={() => setFundsOpen(true)}
        >
          {opening.source === "carry" && (
            <>
              <FundIconRow
                icon={Undo2}
                color="#888780"
                label={`Sobrante de ${prevMonthLabel}`}
                subtitle="Calculado · tocá para ajustar"
                amount={fmtMoney(opening.amount)}
                onClick={() => setFundsOpen(true)}
              />
              <FundIconRow
                icon={RefreshCw}
                action
                label="Cargar saldos reales de cada cuenta"
                onClick={() => setFundsOpen(true)}
              />
            </>
          )}
          {fundRows.map(({ f, current, last, amount }) => (
            <FundIconRow
              key={f.id}
              icon={FUND_ICON[f.kind]}
              color={FUND_COLOR[f.kind]}
              label={f.name}
              subtitle={
                // Con movimientos: el saldo de hoy (o al cierre del mes).
                // En el mes en curso el saldo de hoy va a la derecha.
                movements != null && isCurrentMonth && movementCounts[f.id] > 0
                  ? `Al inicio: ${fmtMoney(balanceOfFund(f).opening, f.currency)}`
                  : movements != null && balanceLabel && movementCounts[f.id] > 0
                  ? `${balanceLabel}: ${fmtMoney(currentBalances[f.id], f.currency)}`
                  : current != null
                    ? fundSubtitle(f)
                    : last
                      ? `Último saldo: ${fmtMoney(last.amount, f.currency)} (${monthLabelOf(last.month)})`
                      : "Sin saldo cargado"
              }
              amount={
                movements != null && isCurrentMonth && movementCounts[f.id] > 0
                  ? fmtMoney(currentBalances[f.id], f.currency)
                  : amount != null
                    ? fmtMoney(amount, f.currency)
                    : undefined
              }
              onClick={() => setFundDetail(f)}
            />
          ))}
          {opening.source === "real" && opening.carried != null && opening.carried !== opening.amount && (
            <FundIconRow
              icon={Undo2}
              color="#888780"
              label={`Sobrante calculado de ${prevMonthLabel}`}
              subtitle={`Diferencia con lo real: ${fmtMoney(opening.amount - opening.carried)}`}
              amount={fmtMoney(opening.carried)}
              onClick={() => setFundsOpen(true)}
            />
          )}
          <FundIconRow
            icon={Plus}
            action
            label="Agregar banco o efectivo"
            onClick={() => setFundsOpen(true)}
          />
          {/* Lo que sobra del mes pasa al siguiente. */}
          {opening.source !== "none" && (
            <p className="bg-primary/10 px-4 py-2.5 text-[12.5px] text-primary dark:bg-[#0A2540] dark:text-[#5AA8FF]">
              Sobra en {monthLabel}:{" "}
              <span className="font-semibold tabular-nums">{fmtMoney(Math.max(s.remainder, 0))}</span> → pasa a{" "}
              {monthLabelOf(shiftMonthKey(month, 1))}
            </p>
          )}
        </FundsGroup>
      )}

      <BudgetSection
        title="Ingresos"
        total={s.totalIncome}
        sign="+"
        add={[
          { label: "Ingreso", onClick: () => setEditing({ kind: "add", lineKind: "income" }) },
          { label: "Crédito", onClick: () => setNewCredit("credit") },
        ]}
      >
        {incomes.map((r) => (
          <LineRow
            key={r.line.id}
            row={r}
            sign="+"
            onClick={() => editLine(r)}
          />
        ))}
        {creditsByDebtor.length > 0 && (
          <PeopleGroup groups={creditsByDebtor} kind="credit" month={month} />
        )}
        {incomes.length === 0 && creditsByDebtor.length === 0 && (
          <EmptyRow text="Sin ingresos este mes. Tocá + para cargar uno." />
        )}
      </BudgetSection>

      <BudgetSection
        title="Egresos"
        total={s.totalExpense}
        sign="−"
        add={[
          { label: "Gasto", onClick: () => setEditing({ kind: "add", lineKind: "expense" }) },
          { label: "Deuda", onClick: () => setNewCredit("debt") },
        ]}
      >
        <AutoRow
          href={`/periodos/${month}`}
          label="Tarjetas y préstamos"
          amount={s.cardsLoans}
          sign="−"
        />
        {expenses.map((r) => (
          <ExpenseRow
            key={r.line.id}
            row={r}
            past={month < currentMonthKey}
            categories={lineCategoriesLabel(r.line, categoryLabels, categoryParents)}
            pace={pace}
            onClick={() => editLine(r)}
          />
        ))}
        {debtsByPerson.length > 0 && <PeopleGroup groups={debtsByPerson} kind="debt" month={month} />}
        {/* Lo gastado aparte: el total de arriba también cuenta lo
            presupuestado que falta gastar. */}
        <Row
          label={`Gastaste en ${monthLabel.split(" ")[0].toLowerCase()}`}
          subtitle={hasReserved ? "El total de arriba suma también lo que te queda por gastar" : undefined}
          wrap
          amount={fmtMoney(spentTotal)}
          strong
        />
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
        {/* No se puede invertir en negativo: si los destinos superan el
            disponible, Inversiones queda en 0. */}
        <Row label="Inversiones" amount={fmtMoney(invest)} pct={Math.max(s.remainderPct, 0)} />
        <Row
          label={customRate != null ? "Tipo de cambio del mes" : "Tipo de cambio"}
          amount={rate != null ? fmtMoney(rate) : "Configurar"}
          onClick={() => setEditing({ kind: "rate" })}
        />
      </BudgetSection>


      <AmountSheet
        key={editing?.kind === "line" ? editing.row.line.id : (editing?.kind ?? "none")}
        editing={editing}
        monthLabel={monthLabel}
        customRate={customRate}
        globalRate={globalRate}
        onSaveAmount={saveAmount}
        onSaveRate={saveRate}
        onClose={() => setEditing(null)}
        spend={
          editing?.kind === "line" && editing.row.envelope
            ? lineSpend(editing.row.line, categorySpendByMonth?.[month])
            : undefined
        }
        multiCategory={editing?.kind === "line" && lineCategoryIds(editing.row.line).length > 1}
        pace={pace}
        history={history}
        movementsSlot={
          editing?.kind === "line" &&
          movements != null &&
          (editing.row.line.kind === "income" ? canMove : lineMovements(editing.row.line).length > 0) ? (
            <LineMovements
              row={editing.row}
              done={lineDoneOf(editing.row.line)}
              progress={editing.row.line.kind === "income" ? progressOf(editing.row) : undefined}
              movements={lineMovements(editing.row.line)}
              fundName={fundName}
              fundCurrency={fundCurrency}
              monthLabel={monthLabel}
              onCollect={() => startCollect(editing.row)}
              onEdit={(m) => {
                setEditing(null);
                setMovementEditing({ mode: "edit", movement: m });
              }}
            />
          ) : undefined
        }
      />

      <FundDetailSheet
        fund={fundDetail}
        balances={fundBalances.filter((b) => b.fund_id === fundDetail?.id)}
        month={month}
        movements={movements == null ? null : movements.filter((m) => m.fund_id === fundDetail?.id)}
        balance={fundDetail ? balanceOfFund(fundDetail) : null}
        balanceLabel={balanceLabel}
        onLoad={() => {
          setFundDetail(null);
          setFundsOpen(true);
        }}
        onAdjust={() => {
          setAdjusting(fundDetail);
          setFundDetail(null);
        }}
        onAddIncome={() => {
          if (fundDetail) setMovementEditing({ mode: "income", fund: fundDetail });
          setFundDetail(null);
        }}
        onEditMovement={(m) => {
          setFundDetail(null);
          setMovementEditing({ mode: "edit", movement: m });
        }}
        onClose={() => setFundDetail(null)}
      />

      <MovementSheet
        key={
          movementEditing == null
            ? "movement-none"
            : movementEditing.mode === "line"
              ? `line-${movementEditing.row.line.id}`
              : movementEditing.mode === "income"
                ? `income-${movementEditing.fund.id}`
                : `edit-${movementEditing.movement.id}`
        }
        open={movementEditing != null}
        pending={moving}
        funds={movementEditing?.mode === "income" ? [movementEditing.fund] : activeFunds}
        fixedFund={movementEditing?.mode === "income"}
        allowNegative={movementEditing?.mode === "edit" && movementEditing.movement.kind === "adjustment"}
        {...movementSheetProps(movementEditing)}
        onClose={() => setMovementEditing(null)}
      />

      <AdjustSheet
        key={adjusting ? `adjust-${adjusting.id}` : "adjust-none"}
        fund={adjusting}
        current={adjusting ? (currentBalances[adjusting.id] ?? 0) : 0}
        pending={moving}
        onSave={(real) =>
          adjusting && runMovement(() => adjustFundBalance(adjusting.id, real), "Saldo ajustado")
        }
        onClose={() => setAdjusting(null)}
      />

      <FundsSheet
        open={fundsOpen}
        month={month}
        monthLabel={monthLabel}
        funds={activeFunds}
        balances={monthFundBalances}
        latest={latestFundBalances}
        currentBalances={movements != null && balanceLabel ? currentBalances : undefined}
        balanceLabel={balanceLabel ?? undefined}
        movementCounts={movementCounts}
        onRemoved={(id) => setRemovedFunds((r) => new Set(r).add(id))}
        onClose={() => setFundsOpen(false)}
      />

      <NewCreditSheet
        kind={newCredit ?? "credit"}
        open={newCredit != null}
        debtors={peopleOf()}
        month={month}
        otherTitulares={otherTitulares}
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
function PeopleGroup({
  groups,
  kind,
  month,
}: {
  groups: PersonGroup[];
  kind: "credit" | "debt";
  month: string;
}) {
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
            {/* Créditos: sólo la palabra, sin la cantidad de personas. */}
            {debt && <span className="ml-1.5 text-[12px] font-normal text-muted-foreground">{n}</span>}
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
          {/* La pantalla completa, abierta en el mismo mes. */}
          <Link
            href={`${debt ? "/deudas" : "/creditos"}?m=${month}`}
            className="flex w-full items-center gap-2 px-4 py-2.5 text-[13px] font-medium text-primary transition-colors hover:bg-muted/50 active:bg-muted/80"
          >
            <span className="flex-1">{debt ? "Ver todas las deudas" : "Ver todos los créditos"}</span>
            <ChevronRight className="h-4 w-4 flex-shrink-0" />
          </Link>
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
            {g.mixed ? " · saldo" : ""}
          </span>
        </span>
        {g.items.map((c, i) => (
          <span
            key={i}
            className="flex items-center gap-1 text-[11px] leading-snug text-muted-foreground"
          >
            {c.collected && <Check className="h-3 w-3 flex-shrink-0 text-emerald-500" strokeWidth={3} />}
            <span className="min-w-0 truncate">
              {/* Con créditos y deudas juntos, el signo dice para qué lado va. */}
              {c.detail} · {g.mixed ? (c.kind === "debt" ? "−" : "+") : ""}
              {fmtMoney(c.amount, c.currency)}
              {c.collected ? (c.kind === "debt" ? " · pagado" : " · cobrado") : ""}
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
      className="flex h-9 w-9 items-center justify-center rounded-[10px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground active:scale-90"
    >
      {children}
    </button>
  );
}

/** Renglón chico del resumen de ahorro. */
function SavingsLine({
  label,
  value,
  valueClassName,
  onClick,
}: {
  label: string;
  value: string;
  /** Color del monto (ej. rojo si es negativo, azul si falta cargar). */
  valueClassName?: string;
  /** Si está, la fila se toca para editar el monto. */
  onClick?: () => void;
}) {
  const content = (
    <>
      <span className="min-w-0 truncate text-muted-foreground">{label}</span>
      <span className={cn("flex-shrink-0 font-semibold tabular-nums text-foreground", valueClassName)}>
        {value}
      </span>
    </>
  );
  const cls = "flex w-full items-baseline justify-between gap-3 text-[13px]";
  return onClick ? (
    <button
      type="button"
      onClick={onClick}
      className={cn(cls, "-mx-1 w-[calc(100%+0.5rem)] rounded-md px-1 py-0.5 text-left transition-colors active:bg-muted/60")}
    >
      {content}
    </button>
  ) : (
    <div className={cn(cls, "py-0.5")}>{content}</div>
  );
}

/**
 * Dinero disponible agrupado: una fila con el total y un chevron; al tocarla
 * se despliegan los lugares (de mayor a menor). La flecha de la derecha entra
 * a la sección (saldos de cada lugar, altas y bajas). Sin lugares: el total
 * en $0, sin desplegable (tocarla entra a agregar uno).
 */
function FundsGroup({
  total,
  empty,
  expanded,
  onToggle,
  onEnter,
  children,
}: {
  total: number;
  empty: boolean;
  expanded: boolean;
  onToggle: () => void;
  onEnter: () => void;
  children: React.ReactNode;
}) {
  const open = expanded && !empty;
  return (
    <section className="overflow-hidden rounded-[20px] border border-border bg-card">
      <div className="flex items-stretch">
        <button
          type="button"
          onClick={empty ? onEnter : onToggle}
          aria-expanded={empty ? undefined : open}
          className="flex min-w-0 flex-1 items-center gap-2 py-3.5 pl-4 pr-2 text-left transition-colors hover:bg-muted/50 active:bg-muted/80"
        >
          <span className="min-w-0 flex-1 truncate text-[15px] font-semibold text-foreground">
            Dinero disponible
          </span>
          <span className="flex-shrink-0 text-[15px] font-semibold tabular-nums text-foreground">
            {fmtMoney(total)}
          </span>
          {!empty && (
            <ChevronDown
              className={cn(
                "h-4 w-4 flex-shrink-0 text-muted-foreground transition-transform duration-300",
                open && "rotate-180"
              )}
            />
          )}
        </button>
        <button
          type="button"
          onClick={onEnter}
          aria-label="Entrar a Dinero disponible"
          className="flex w-11 flex-shrink-0 items-center justify-center border-l border-border text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground active:bg-muted/80"
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>
      <div
        className={cn(
          "grid transition-[grid-template-rows] duration-300 ease-out",
          open ? "grid-rows-[1fr]" : "grid-rows-[0fr]"
        )}
      >
        <div
          inert={!open}
          className={cn(
            "min-h-0 overflow-hidden border-border [&>*:not(:last-child)]:border-b [&>*:not(:last-child)]:border-border",
            open && "border-t"
          )}
        >
          {children}
        </div>
      </div>
    </section>
  );
}

function BudgetSection({
  title,
  total,
  sign,
  add,
  children,
}: {
  title: string;
  total?: number;
  sign?: "+" | "−";
  /** Altas de la sección: un "+" en el título con estas opciones. */
  add?: { label: string; onClick: () => void }[];
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between gap-2 px-1">
        <h2 className="text-[11px] font-bold uppercase tracking-[0.16em] text-muted-foreground">
          {title}
        </h2>
        <span className="flex items-center gap-1.5">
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
          {add && (
            <DropdownMenu>
              <DropdownMenuTrigger
                aria-label={`Agregar a ${title}`}
                className="flex h-7 w-7 items-center justify-center rounded-full border border-border bg-card text-primary transition-colors hover:bg-muted active:scale-90"
              >
                <Plus className="h-4 w-4" strokeWidth={2.4} />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-48">
                {add.map((a) => (
                  <DropdownMenuItem key={a.label} onClick={a.onClick}>
                    {a.label}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </span>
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
  caption,
  wrap,
}: {
  label: string;
  subtitle?: string;
  /** Debajo del monto ("te quedan", "gastaste"…). */
  caption?: string;
  /** El subtítulo entra completo, en más de una línea si hace falta. */
  wrap?: boolean;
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
          <span className={cn("block text-[12px] text-muted-foreground", !wrap && "truncate")}>{subtitle}</span>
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
          "flex-shrink-0 text-right text-[14px] tabular-nums",
          strong ? "font-bold" : "font-semibold",
          negative ? "text-destructive" : "text-foreground"
        )}
      >
        {amount}
        {caption && (
          <span className={cn("block text-[11px] font-medium", !negative && "text-muted-foreground")}>
            {caption}
          </span>
        )}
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

/** "Servicios · Expensas": sólo si el renglón agrupa más de una categoría. */
function lineCategoriesLabel(
  line: BudgetLine,
  labels: Record<string, string>,
  parents: Record<string, string>
): string | undefined {
  const ids = lineCategoryIds(line);
  if (ids.length < 2) return undefined;
  // Subcategorías de una misma categoría (Mascotas → Alimento, Vacunas): el
  // renglón ya es esa categoría, no se listan.
  const parent = parents[ids[0]];
  if (parent && ids.every((id) => parents[id] === parent)) return undefined;
  return ids.map((id) => labels[id]).filter(Boolean).join(" · ") || undefined;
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
  return (
    <Row
      label={row.line.name}
      subtitle={usd ? `≈ ${fmtMoney(row.shownArs)}` : undefined}
      amount={signed(fmtMoney(row.shown, row.line.currency), sign, row.shown === 0)}
      negative={sign === "−" && row.shown !== 0}
      pct={pct}
      onClick={onClick}
    />
  );
}

/**
 * Renglón de gasto. Con presupuesto: lo que queda (o lo que te pasaste) y
 * cuánto va gastado. Sin presupuesto: lo gastado, nunca un restante en $0.
 */
function ExpenseRow({
  row,
  past,
  categories,
  pace,
  onClick,
}: {
  row: BudgetRow;
  /** Mes ya terminado. */
  past: boolean;
  /** Las categorías que agrupa (si son varias). */
  categories?: string;
  /** Mes en curso: cuánto pasó (0–1), marcado en la barra. */
  pace?: number;
  onClick: () => void;
}) {
  const { currency } = row.line;
  const { state, amount } = expenseStatus(row);
  const budgeted = state === "left" || state === "over";
  const progress = !budgeted
    ? state === "spent"
      ? "Sin presupuesto"
      : "Sin gastos este mes"
    : row.spent !== 0
      ? `Gastaste ${fmtMoney(row.spent, currency)} de ${fmtMoney(row.planned, currency)}`
      : past
        ? "No gastaste nada"
        : "Todavía no gastaste";
  return (
    <Row
      label={row.line.name}
      subtitle={[
        categories,
        progress,
        currency === "USD" && state === "left" ? `≈ ${fmtMoney(row.shownArs)}` : null,
      ]
        .filter(Boolean)
        .join(" · ")}
      wrap
      amount={state === "empty" ? "—" : fmtMoney(amount, currency)}
      caption={
        state === "left"
          ? past
            ? "te quedaron"
            : "te quedan"
          : state === "over"
            ? "te pasaste"
            : state === "spent"
              ? "gastaste"
              : undefined
      }
      negative={state === "over"}
      onClick={onClick}
      footer={
        budgeted ? (
          <SpendBar
            env={{ budget: row.planned, spent: row.spent, planned: row.envelope?.planned ?? 0 }}
            pace={pace}
          />
        ) : undefined
      }
    />
  );
}

/**
 * Dentro del detalle de un renglón. Gastos y Ahorro: lo cargado desde un
 * lugar en el mes ("Gastos de…" / "Aportes de…"), para editarlo o borrarlo.
 * Ingresos: los cobros y el botón "Cobrar".
 */
function LineMovements({
  row,
  done,
  progress,
  movements,
  fundName,
  fundCurrency,
  monthLabel,
  onCollect,
  onEdit,
}: {
  row: BudgetRow;
  /** Total del mes, en la moneda del renglón. */
  done: number;
  /** Sólo ingresos: lo que falta cobrar. */
  progress?: LineProgress;
  movements: BudgetMovement[];
  fundName: (id: string) => string;
  fundCurrency: Record<string, Currency>;
  monthLabel: string;
  onCollect: () => void;
  onEdit: (m: BudgetMovement) => void;
}) {
  const income = row.line.kind === "income";
  const title = income ? "Cobros" : row.line.kind === "allocation" ? "Aportes" : "Gastos";
  return (
    <div className="space-y-2 pt-2">
      <div className="flex items-baseline justify-between px-1">
        <p className="text-[13px] font-semibold text-foreground">
          {title} de {monthLabel}
        </p>
        <p className="text-[13px] font-semibold tabular-nums text-foreground">
          {fmtMoney(done, row.line.currency)}
        </p>
      </div>
      {movements.length === 0 ? (
        <p className="rounded-2xl border border-border px-4 py-3 text-[12.5px] text-muted-foreground">
          Todavía no registraste cobros. Podés cobrarlo en partes.
        </p>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-border [&>*:not(:last-child)]:border-b [&>*:not(:last-child)]:border-border/60">
          {movements.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => onEdit(m)}
              className="flex w-full items-center gap-2 px-4 py-2.5 text-left transition-colors hover:bg-muted/50 active:bg-muted/80"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13.5px] font-medium text-foreground">
                  {fundName(m.fund_id)}
                </span>
                <span className="block truncate text-[11.5px] text-muted-foreground">
                  {[formatDate(parseLocalDate(m.date), "dd/MM"), m.note].filter(Boolean).join(" · ")}
                </span>
              </span>
              <span className="flex-shrink-0 text-[13.5px] font-semibold tabular-nums text-foreground">
                {fmtMoney(Number(m.amount), fundCurrency[m.fund_id] ?? "ARS")}
              </span>
              <ChevronRight className="h-4 w-4 flex-shrink-0 text-muted-foreground/70" />
            </button>
          ))}
        </div>
      )}
      {income && progress && !progress.complete && (
        <Button variant="outline" className="h-10 w-full" onClick={onCollect}>
          Cobrar
          {progress.left > 0 ? ` · faltan ${fmtMoney(progress.left, row.line.currency)}` : ""}
        </Button>
      )}
    </div>
  );
}

/** Ajustar saldo: lo que hay hoy en el lugar; se guarda la diferencia. */
function AdjustSheet({
  fund,
  current,
  pending,
  onSave,
  onClose,
}: {
  fund: BudgetFund | null;
  current: number;
  pending: boolean;
  onSave: (real: number) => void;
  onClose: () => void;
}) {
  const [real, setReal] = useState<number | undefined>(fund ? current : undefined);
  const diff = real != null ? Math.round((real - current) * 100) / 100 : 0;
  return (
    <Sheet open={fund != null} onOpenChange={(o) => !o && !pending && onClose()}>
      <SheetContent
        side="bottom"
        className="max-h-[92dvh] overflow-y-auto rounded-t-3xl pb-[env(safe-area-inset-bottom)]"
      >
        <SheetHeader>
          <SheetTitle>Ajustar saldo{fund ? ` de ${fund.name}` : ""}</SheetTitle>
          <SheetDescription>
            Cargá lo que tenés hoy. Se guarda un ajuste con la diferencia, con fecha de hoy.
          </SheetDescription>
        </SheetHeader>
        <div className="space-y-3 px-4 pb-4">
          <AmountInput
            value={real}
            onChange={setReal}
            prefix={fund?.currency === "USD" ? "US$" : "$"}
            size="lg"
            autoFocus
          />
          <p className="px-1 text-[12.5px] text-muted-foreground">
            Saldo calculado: {fmtMoney(current, fund?.currency ?? "ARS")}
            {diff !== 0 && (
              <>
                {" · "}Ajuste:{" "}
                <span className="font-semibold tabular-nums text-foreground">
                  {diff > 0 ? "+" : "−"} {fmtMoney(Math.abs(diff), fund?.currency ?? "ARS")}
                </span>
              </>
            )}
            {real != null && diff === 0 && " · Tu saldo ya está al día"}
          </p>
          <Button
            className="btn-glass-primary h-10 w-full"
            disabled={pending || real == null || diff === 0}
            onClick={() => real != null && onSave(real)}
          >
            Guardar ajuste
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}

/**
 * Barra del renglón: lo gastado (lleno) y lo previsto sin cargar (suave).
 * Ámbar si con lo previsto te pasás; rojo si ya te pasaste. La rayita marca
 * cuánto pasó del mes en curso.
 */
function SpendBar({
  env,
  pace,
}: {
  env: Pick<NonNullable<BudgetRow["envelope"]>, "budget" | "spent" | "planned">;
  pace?: number;
}) {
  const spentPct = Math.min(100, (env.spent / env.budget) * 100);
  const plannedPct = Math.min(100 - spentPct, (env.planned / env.budget) * 100);
  const over = env.spent > env.budget;
  const willOver = !over && env.spent + env.planned > env.budget;
  return (
    <span className="relative mt-1.5 flex h-1.5 w-full overflow-hidden rounded-full bg-muted">
      <span
        className={cn("h-full", over ? "bg-destructive" : willOver ? "bg-[#FF9F0A]" : "bg-primary")}
        style={{ width: `${spentPct}%` }}
      />
      {plannedPct > 0 && (
        <span
          className={cn("h-full", willOver ? "bg-[#FF9F0A]/40" : "bg-primary/30")}
          style={{ width: `${plannedPct}%` }}
        />
      )}
      {pace != null && (
        <span
          aria-hidden
          className="absolute inset-y-0 w-0.5 bg-foreground/50"
          style={{ left: `calc(${Math.min(100, pace * 100)}% - 1px)` }}
        />
      )}
    </span>
  );
}

/**
 * Mes ya cerrado: cuánto sobró en los renglones con categoría y cuáles se
 * pasaron. Sólo aparece si hay alguno.
 */
function MonthClosing({ rows, monthLabel }: { rows: BudgetRow[]; monthLabel: string }) {
  const envs = rows.filter((r) => r.envelope && r.envelope.budget > 0);
  if (envs.length === 0) return null;
  const over = envs.filter((r) => r.envelope!.remaining < 0);
  const left = envs.reduce((s, r) => s + Math.max(0, r.envelope!.remaining), 0);
  return (
    <section className="space-y-1.5 rounded-[20px] border border-border bg-card px-4 py-3">
      <p className="text-[12px] font-medium text-muted-foreground">Cómo terminó {monthLabel}</p>
      <p className="text-[14px] font-semibold text-foreground">
        {over.length === 0 ? "Ningún renglón se pasó" : `Se pasaron ${over.length} de ${envs.length} renglones`}
        {left > 0 && <span className="font-normal text-muted-foreground"> · sobró {fmtMoney(left)}</span>}
      </p>
      {over.map((r) => (
        <div key={r.line.id} className="flex items-baseline justify-between gap-3 text-[13px]">
          <span className="min-w-0 truncate text-muted-foreground">{r.line.name}</span>
          <span className="flex-shrink-0 font-semibold tabular-nums text-destructive">
            + {fmtMoney(-r.envelope!.remaining)}
          </span>
        </div>
      ))}
    </section>
  );
}

function EmptyRow({ text }: { text: string }) {
  return <p className="px-4 py-3 text-[13px] text-muted-foreground">{text}</p>;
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
  subtitle?: string;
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
        {subtitle && (
          <span className="block truncate text-[12px] text-muted-foreground">{subtitle}</span>
        )}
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
  spend,
  multiCategory,
  pace,
  history,
  movementsSlot,
}: {
  /** Pagos / cobros del renglón (con el botón para registrar otro). */
  movementsSlot?: React.ReactNode;
  /** Mes en curso: cuánto pasó (0–1). */
  pace?: number;
  /** Lo gastado en los meses anteriores (el más reciente primero). */
  history?: { month: string; spent: number }[];
  /** Renglón con categorías: los consumos y vencimientos previstos del mes. */
  spend?: CategorySpend;
  /** El renglón agrupa varias categorías: se indica la de cada consumo. */
  multiCategory?: boolean;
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
    row ? row.planned : (customRate ?? globalRate ?? undefined)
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
      <SheetContent
        side="bottom"
        className="max-h-[92dvh] overflow-y-auto rounded-t-3xl pb-[env(safe-area-inset-bottom)]"
      >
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
            prefix={(row?.line.currency === "USD" && row.line.is_investment) ? "US$" : row?.line.currency === "USD" ? "u$s" : "$"}
            size="lg"
            // Con la lista de consumos abajo, el teclado la taparía.
            autoFocus={spend == null}
          />

          {row?.envelope && (
            <EnvelopeInsights
              env={row.envelope}
              pace={pace}
              history={history}
              onUse={(v) => setValue(v)}
            />
          )}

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
              {movementsSlot}
              {spend && (
                <SpendItems spend={spend} monthLabel={monthLabel} showCategory={multiCategory} />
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

/**
 * Lo gastado en un renglón con categorías (sólo consumos de tarjeta) y, aparte,
 * los vencimientos que todavía no tienen consumo cargado: no suman.
 */
function SpendItems({
  spend,
  monthLabel,
  showCategory,
}: {
  spend: CategorySpend;
  monthLabel: string;
  showCategory?: boolean;
}) {
  const items = spend.items;
  const sorted = [...items].sort((a, b) => b.amount - a.amount || b.date.localeCompare(a.date));
  const total = spend.inCards;
  const planned = [...spend.planned].sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
  const plannedTotal = planned.reduce((s, i) => s + i.amount, 0);
  const sub = (it: CategorySpendItem) =>
    [
      it.type === "card" ? capitalize(formatDate(parseLocalDate(it.date), "d MMM")) : null,
      it.detail,
      showCategory ? it.category : null,
    ]
      .filter(Boolean)
      .join(" · ");
  return (
    <div className="space-y-2 pt-2">
      <div className="flex items-baseline justify-between px-1">
        <p className="text-[13px] font-semibold text-foreground">Gastado en {monthLabel}</p>
        <p className="text-[13px] font-semibold tabular-nums text-foreground">{fmtMoney(total)}</p>
      </div>
      {sorted.length === 0 ? (
        <p className="rounded-2xl border border-border px-4 py-3 text-[12.5px] text-muted-foreground">
          Todavía no hay consumos {showCategory ? "de estas categorías" : "de esta categoría"} que venzan
          este mes.
        </p>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-border [&>*:not(:last-child)]:border-b [&>*:not(:last-child)]:border-border/60">
          {sorted.map((it, i) => {
            const content = (
              <>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13.5px] font-medium text-foreground">
                    {it.name}
                  </span>
                  <span className="block truncate text-[11.5px] text-muted-foreground">
                    {sub(it)}
                  </span>
                </span>
                <span className="flex-shrink-0 text-[13.5px] font-semibold tabular-nums text-foreground">
                  {fmtMoney(it.amount)}
                </span>
                {it.expenseId && (
                  <ChevronRight className="h-4 w-4 flex-shrink-0 text-muted-foreground/70" />
                )}
              </>
            );
            const cls = "flex w-full items-center gap-2 px-4 py-2.5";
            return it.expenseId ? (
              <Link
                key={i}
                href={`/expenses/${it.expenseId}`}
                className={cn(cls, "transition-colors hover:bg-muted/50 active:bg-muted/80")}
              >
                {content}
              </Link>
            ) : (
              <div key={i} className={cls}>
                {content}
              </div>
            );
          })}
        </div>
      )}
      {planned.length > 0 && (
        <>
          <div className="flex items-baseline justify-between px-1 pt-2">
            <p className="text-[13px] font-semibold text-muted-foreground">Previsto (sin cargar)</p>
            <p className="text-[13px] font-semibold tabular-nums text-muted-foreground">
              {fmtMoney(plannedTotal)}
            </p>
          </div>
          <div className="overflow-hidden rounded-2xl border border-dashed border-border opacity-70 [&>*:not(:last-child)]:border-b [&>*:not(:last-child)]:border-border/60">
            {planned.map((it) => (
              <Link
                key={it.key}
                href={newExpenseHref(it)}
                aria-label={`Cargar el consumo de ${it.name}`}
                className="flex w-full items-center gap-2 px-4 py-2.5 transition-colors hover:bg-muted/50 active:bg-muted/80"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13.5px] font-medium text-muted-foreground">
                    {it.name}
                  </span>
                  <span className="block truncate text-[11.5px] text-muted-foreground">
                    {[
                      capitalize(formatDate(parseLocalDate(it.date), "d MMM")),
                      it.detail,
                      showCategory ? it.category : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </span>
                <span className="flex-shrink-0 text-[13.5px] font-semibold tabular-nums text-muted-foreground">
                  {fmtMoney(it.amount)}
                </span>
                <Plus className="h-4 w-4 flex-shrink-0 text-primary" />
              </Link>
            ))}
          </div>
          <div className="flex items-baseline justify-between px-1">
            <p className="text-[12px] text-muted-foreground">Gastado + previsto</p>
            <p className="text-[12px] font-semibold tabular-nums text-muted-foreground">
              {fmtMoney(total + plannedTotal)}
            </p>
          </div>
        </>
      )}
      <p className="px-1 text-[11px] text-muted-foreground">
        Los consumos de tarjeta cuentan en el mes en que vence el resumen. Los vencimientos no
        suman: tocá uno para cargar su consumo y pasa a lo gastado.
      </p>
    </div>
  );
}

/** Alta del consumo de un vencimiento previsto, con tarjeta, nombre, monto y categoría. */
function newExpenseHref(it: CategorySpendItem): string {
  const q = new URLSearchParams({ desc: it.name, monto: String(Math.round(it.amount * 100) / 100) });
  if (it.cardId) q.set("card_id", it.cardId);
  if (it.categoryId) q.set("cat", it.categoryId);
  return `/nuevo?${q}`;
}

/**
 * Lo que ayuda a decidir el monto de un renglón con categorías: si con lo
 * previsto te pasás, el ritmo del mes, el mes anterior y el promedio.
 */
function EnvelopeInsights({
  env,
  pace,
  history,
  onUse,
}: {
  env: NonNullable<BudgetRow["envelope"]>;
  pace?: number;
  history?: { month: string; spent: number }[];
  onUse: (amount: number) => void;
}) {
  const lines: React.ReactNode[] = [];
  if (env.spent > env.budget && env.budget > 0) {
    lines.push(
      <p key="over" className="font-semibold text-destructive">
        Te pasaste {fmtMoney(env.spent - env.budget)}
      </p>
    );
  } else if (env.spent + env.planned > env.budget && env.budget > 0) {
    lines.push(
      <p key="will" className="font-semibold text-[#FF9F0A]">
        Con lo previsto te pasás {fmtMoney(env.spent + env.planned - env.budget)}
      </p>
    );
  }
  if (pace != null && env.budget > 0) {
    lines.push(
      <p key="pace">
        Pasó el {Math.round(pace * 100)}% del mes y llevás el{" "}
        {Math.round((env.spent / env.budget) * 100)}% gastado
      </p>
    );
  }
  const prev = history?.[0];
  if (prev && prev.spent > 0) {
    const diff = env.spent - prev.spent;
    lines.push(
      <p key="prev">
        {capitalize(formatDate(parseLocalDate(`${prev.month}-01`), "MMMM"))}: {fmtMoney(prev.spent)}
        {diff !== 0 && (
          <span className={diff > 0 ? "text-destructive" : "text-emerald-600 dark:text-emerald-400"}>
            {" "}
            {diff > 0 ? "↑" : "↓"} {fmtMoney(Math.abs(diff))} este mes
          </span>
        )}
      </p>
    );
  }
  const withData = (history ?? []).filter((h) => h.spent > 0);
  const avg = withData.length > 0 ? Math.round(withData.reduce((s, h) => s + h.spent, 0) / withData.length) : null;
  if (avg != null) {
    lines.push(
      <p key="avg" className="flex items-center justify-between gap-2">
        <span>
          Promedio {withData.length === 1 ? "del último mes" : `de los últimos ${withData.length} meses`}:{" "}
          {fmtMoney(avg)}
        </span>
        <button
          type="button"
          onClick={() => onUse(avg)}
          className="flex-shrink-0 rounded-full border border-border px-2.5 py-0.5 text-[12px] font-semibold text-primary transition-colors hover:bg-muted"
        >
          Usar
        </button>
      </p>
    );
  }
  if (lines.length === 0) return null;
  return (
    <div className="space-y-1 rounded-2xl border border-border px-3.5 py-2.5 text-[12.5px] text-muted-foreground">
      {lines}
    </div>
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
