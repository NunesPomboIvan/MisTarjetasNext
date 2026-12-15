"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Banknote, Building2, ChevronRight, Loader2, Plus, Smartphone, Trash2 } from "lucide-react";
import { createFund, deleteFund, setFundBalances, setFundInBudget } from "@/actions/funds";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { AmountInput } from "@/components/expenses/amount-input";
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
import { parseLocalDate } from "@/lib/periods/calculate";
import { countsForMonth, FUND_KINDS, type FundKind } from "@/lib/budget/funds";
import { MOVEMENT_KIND_LABEL, signedAmount, type FundBalance } from "@/lib/budget/movements";
import type { BudgetFund, Currency, FundMovement } from "@/lib/supabase/database.types";

/** Movimiento del historial de un lugar. */
type HistoryMovement = Pick<FundMovement, "id" | "date" | "month" | "kind" | "amount" | "note"> & {
  label: string | null;
  /** "Gasto", "Aporte", "Pago"… (si no viene, el del tipo). */
  kindLabel?: string;
};

export const FUND_ICON: Record<FundKind, typeof Building2> = {
  bank: Building2,
  wallet: Smartphone,
  cash: Banknote,
};

/** Color del cuadradito de cada tipo de lugar. */
export const FUND_COLOR: Record<FundKind, string> = {
  bank: "#1D4ED8",
  wallet: "#00A3E0",
  cash: "#1D9E75",
};

/** Fila con ícono de color (como los vencimientos): lugares, sobrante, acciones. */
export function FundIconRow({
  icon: Icon,
  color,
  label,
  subtitle,
  amount,
  action,
  onClick,
}: {
  icon: typeof Building2;
  /** Fondo del cuadradito; sin color es una acción (texto azul, sin fondo). */
  color?: string;
  label: string;
  subtitle?: string;
  amount?: string;
  action?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/50 active:bg-muted/80"
    >
      {action ? (
        <Icon className="h-4 w-4 flex-shrink-0 text-primary" />
      ) : (
        <span
          className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-[10px] text-white"
          style={{ background: color }}
        >
          <Icon className="h-4 w-4" />
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span
          className={cn(
            "block truncate text-[14px] font-medium",
            action ? "text-primary" : "text-foreground"
          )}
        >
          {label}
        </span>
        {subtitle && <span className="block truncate text-[12px] text-muted-foreground">{subtitle}</span>}
      </span>
      {amount && (
        <span className="flex-shrink-0 text-[14px] font-semibold tabular-nums text-foreground">{amount}</span>
      )}
    </button>
  );
}

const monthLabelOf = (key: string) =>
  capitalize(formatDate(parseLocalDate(`${key}-01`), "MMMM yyyy"));

/**
 * Un lugar por dentro: el saldo de hoy, el historial de movimientos (por
 * mes, el más reciente primero) y los saldos cargados mes a mes.
 */
export function FundDetailSheet<M extends HistoryMovement>({
  fund,
  balances,
  month,
  movements,
  balance,
  balanceLabel,
  onLoad,
  onAdjust,
  onAddIncome,
  onEditMovement,
  onClose,
}: {
  fund: BudgetFund | null;
  /** Saldos cargados de este lugar, de todos los meses. */
  balances: { month: string; amount: number }[];
  /** Mes que se está viendo en el presupuesto. */
  month: string;
  /** Movimientos del lugar (todos los meses). null sin la migración 0034. */
  movements?: M[] | null;
  /** Saldo del lugar en el mes que se ve. */
  balance?: FundBalance | null;
  /** "Saldo hoy" / "Saldo al cierre" (null en meses futuros). */
  balanceLabel?: string | null;
  /** Abre la carga de saldos del mes. */
  onLoad: () => void;
  onAdjust?: () => void;
  onAddIncome?: () => void;
  onEditMovement?: (m: M) => void;
  onClose: () => void;
}) {
  const rows = [...balances].sort((a, b) => b.month.localeCompare(a.month));
  const Icon = fund ? FUND_ICON[fund.kind] : Building2;
  const byMonth = new Map<string, M[]>();
  for (const m of [...(movements ?? [])].sort(
    (a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id)
  )) {
    byMonth.set(m.month, [...(byMonth.get(m.month) ?? []), m]);
  }
  return (
    <Sheet open={fund != null} onOpenChange={(o) => !o && onClose()}>
      <SheetContent
        side="bottom"
        className="max-h-[92dvh] overflow-y-auto rounded-t-3xl pb-[env(safe-area-inset-bottom)]"
      >
        {fund && (
          <>
            <SheetHeader>
              <SheetTitle className="flex items-center gap-2.5">
                <span
                  className="flex h-8 w-8 items-center justify-center rounded-[10px] text-white"
                  style={{ background: FUND_COLOR[fund.kind] }}
                >
                  <Icon className="h-4 w-4" />
                </span>
                {fund.name}
              </SheetTitle>
              <SheetDescription>
                {FUND_KINDS.find((k) => k.value === fund.kind)?.label} ·{" "}
                {fund.currency === "USD" ? "Dólares" : "Pesos"} ·{" "}
                {countsForMonth(fund) ? "Cuenta para el disponible del mes" : "No es para el mes"}
              </SheetDescription>
            </SheetHeader>
            <div className="space-y-4 px-4 pb-4">
              {movements != null && balance && balanceLabel && (
                <div className="rounded-[20px] border border-border bg-card px-4 py-3">
                  <p className="text-[12px] font-medium text-muted-foreground">{balanceLabel}</p>
                  <p className="mt-0.5 font-display text-[24px] font-bold leading-tight tabular-nums text-foreground">
                    {formatCurrency(balance.current, fund.currency)}
                  </p>
                  <p className="mt-0.5 text-[12px] text-muted-foreground">
                    Arrancó {monthLabelOf(month)} con {formatCurrency(balance.opening, fund.currency)}
                    {balance.source === "real" ? " (cargado)" : balance.source === "carry" ? " (calculado)" : ""}
                  </p>
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    <Button variant="outline" className="h-9" onClick={onAdjust}>
                      Ajustar saldo
                    </Button>
                    <Button variant="outline" className="h-9" onClick={onAddIncome}>
                      Agregar ingreso
                    </Button>
                  </div>
                </div>
              )}

              {movements != null && (
                <div className="space-y-2">
                  <h3 className="px-1 text-[11px] font-bold uppercase tracking-[0.16em] text-muted-foreground">
                    Movimientos
                  </h3>
                  {byMonth.size === 0 ? (
                    <p className="text-[13px] text-muted-foreground">
                      Todavía no hay movimientos registrados en este lugar.
                    </p>
                  ) : (
                    [...byMonth.entries()].map(([m, list]) => (
                      <div key={m} className="space-y-1.5">
                        <p className="px-1 text-[12px] font-semibold text-muted-foreground">{monthLabelOf(m)}</p>
                        <div className="overflow-hidden rounded-[20px] border border-border bg-card [&>*:not(:last-child)]:border-b [&>*:not(:last-child)]:border-border">
                          {list.map((mv) => {
                            const v = signedAmount(mv);
                            return (
                              <button
                                key={mv.id}
                                type="button"
                                onClick={() => onEditMovement?.(mv)}
                                className="flex w-full items-center gap-2 px-4 py-2.5 text-left transition-colors hover:bg-muted/50 active:bg-muted/80"
                              >
                                <span className="min-w-0 flex-1">
                                  <span className="block truncate text-[13.5px] font-medium text-foreground">
                                    {mv.label ?? mv.kindLabel ?? MOVEMENT_KIND_LABEL[mv.kind]}
                                  </span>
                                  <span className="block truncate text-[11.5px] text-muted-foreground">
                                    {[
                                      formatDate(parseLocalDate(mv.date), "dd/MM"),
                                      mv.label ? (mv.kindLabel ?? MOVEMENT_KIND_LABEL[mv.kind]) : null,
                                      mv.note,
                                    ]
                                      .filter(Boolean)
                                      .join(" · ")}
                                  </span>
                                </span>
                                <span className="flex-shrink-0 text-[13.5px] font-semibold tabular-nums text-foreground">
                                  {v < 0 ? "− " : "+ "}
                                  {formatCurrency(Math.abs(v), fund.currency)}
                                </span>
                                <ChevronRight className="h-4 w-4 flex-shrink-0 text-muted-foreground/70" />
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}

              <div className="space-y-2">
                <h3 className="px-1 text-[11px] font-bold uppercase tracking-[0.16em] text-muted-foreground">
                  Saldos de arranque
                </h3>
                {rows.length === 0 ? (
                  <p className="text-[13px] text-muted-foreground">Todavía no le cargaste ningún saldo.</p>
                ) : (
                  <div className="overflow-hidden rounded-[20px] border border-border bg-card [&>*:not(:last-child)]:border-b [&>*:not(:last-child)]:border-border">
                    {rows.map((b) => (
                      <div key={b.month} className="flex items-center justify-between gap-3 px-4 py-3">
                        <span
                          className={cn(
                            "text-[14px]",
                            b.month === month ? "font-semibold text-foreground" : "text-muted-foreground"
                          )}
                        >
                          {monthLabelOf(b.month)}
                        </span>
                        <span className="text-[14px] font-semibold tabular-nums text-foreground">
                          {formatCurrency(b.amount, fund.currency)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <Button className="btn-glass-primary h-10 w-full" onClick={onLoad}>
                Cargar saldos de {monthLabelOf(month)}
              </Button>
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}

/**
 * Saldos reales de un mes: cuánta plata hay en cada banco, billetera o en
 * efectivo al empezar el mes. También se agregan y se quitan lugares.
 */
export function FundsSheet({
  open,
  month,
  monthLabel,
  funds,
  balances,
  latest,
  currentBalances,
  balanceLabel,
  movementCounts = {},
  onRemoved,
  onClose,
}: {
  open: boolean;
  month: string;
  monthLabel: string;
  /** Saldo de hoy de cada lugar (con sus movimientos). */
  currentBalances?: Record<string, number>;
  balanceLabel?: string;
  /** Cuántos movimientos tiene cada lugar: para el aviso al eliminar. */
  movementCounts?: Record<string, number>;
  /** Los lugares activos (sin archivar) del titular. */
  funds: BudgetFund[];
  /** Saldos cargados en este mes: fund_id → monto. */
  balances: Record<string, number>;
  /** Último saldo cargado de cada lugar hasta este mes: para el aviso al eliminar. */
  latest: Record<string, number>;
  /** Al eliminar un lugar: se saca de la lista y del total en el momento. */
  onRemoved: (id: string) => void;
  onClose: () => void;
}) {
  return (
    <Sheet open={open} onOpenChange={(o) => !o && onClose()}>
      <SheetContent
        side="bottom"
        className="max-h-[92dvh] overflow-y-auto rounded-t-3xl pb-[env(safe-area-inset-bottom)]"
      >
        <SheetHeader>
          <SheetTitle>Dinero disponible</SheetTitle>
          <SheetDescription>
            Cuánto tenés en cada lugar al empezar {monthLabel}. Reemplaza a lo que sobró del mes
            anterior.
          </SheetDescription>
        </SheetHeader>
        {/* key: al abrir de nuevo arranca con los saldos guardados. */}
        {open && (
          <FundsForm
            key={month}
            month={month}
            monthLabel={monthLabel}
            funds={funds}
            balances={balances}
            latest={latest}
            currentBalances={currentBalances}
            balanceLabel={balanceLabel}
            movementCounts={movementCounts}
            onRemoved={onRemoved}
            onClose={onClose}
          />
        )}
      </SheetContent>
    </Sheet>
  );
}

function FundsForm({
  month,
  monthLabel,
  funds,
  balances,
  latest,
  currentBalances,
  balanceLabel,
  movementCounts,
  onRemoved,
  onClose,
}: {
  month: string;
  monthLabel: string;
  funds: BudgetFund[];
  balances: Record<string, number>;
  latest: Record<string, number>;
  currentBalances?: Record<string, number>;
  balanceLabel?: string;
  movementCounts: Record<string, number>;
  onRemoved: (id: string) => void;
  onClose: () => void;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [amounts, setAmounts] = useState<Record<string, number | undefined>>(() => ({ ...balances }));
  const [adding, setAdding] = useState(funds.length === 0);
  const [name, setName] = useState("");
  const [kind, setKind] = useState<FundKind>("bank");
  const [currency, setCurrency] = useState<Currency>("ARS");
  const [inBudget, setInBudget] = useState(true);
  const hadBalances = Object.keys(balances).length > 0;
  // Lugar a eliminar que tiene plata: se confirma antes.
  const [confirming, setConfirming] = useState<BudgetFund | null>(null);

  function run(action: () => Promise<{ success: boolean; error?: string }>, after?: () => void) {
    startTransition(async () => {
      const r = await action();
      if (!r.success) {
        toast.error(r.error ?? "No se pudo guardar");
        return;
      }
      router.refresh();
      after?.();
    });
  }

  function add() {
    if (!name.trim()) {
      toast.error("Poné un nombre");
      return;
    }
    run(
      () => createFund({ name, kind, currency, inBudget }),
      () => {
        setName("");
        setInBudget(true);
        setAdding(false);
      }
    );
  }

  /** Saldo del lugar: el de este mes (aunque no esté guardado) o el último cargado. */
  const balanceOf = (f: BudgetFund) => amounts[f.id] ?? latest[f.id] ?? 0;

  function remove(f: BudgetFund) {
    if (balanceOf(f) !== 0 || (movementCounts[f.id] ?? 0) > 0) {
      setConfirming(f);
      return;
    }
    doRemove(f);
  }

  function doRemove(f: BudgetFund) {
    run(
      () => deleteFund(f.id),
      () => {
        setConfirming(null);
        setAmounts((a) => {
          const next = { ...a };
          delete next[f.id];
          return next;
        });
        onRemoved(f.id);
        toast.success(`Se eliminó ${f.name}`);
      }
    );
  }

  function save() {
    if (funds.length === 0) {
      toast.error("Agregá un banco o efectivo primero");
      return;
    }
    run(
      () => setFundBalances(month, funds.map((f) => ({ fundId: f.id, amount: amounts[f.id] ?? null }))),
      onClose
    );
  }

  // Sin saldos el mes vuelve a arrancar con lo que sobró del anterior.
  function clear() {
    run(() => setFundBalances(month, funds.map((f) => ({ fundId: f.id, amount: null }))), onClose);
  }

  return (
    <div className="space-y-4 px-4 pb-4">
      {funds.length > 0 && (
        <div className="space-y-3">
          {funds.map((f) => {
            const Icon = FUND_ICON[f.kind];
            return (
              <div key={f.id} className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <Label className="flex min-w-0 items-center gap-2">
                    <Icon className="h-4 w-4 flex-shrink-0 text-muted-foreground" />
                    <span className="truncate">{f.name}</span>
                  </Label>
                  <button
                    type="button"
                    aria-label={`Eliminar ${f.name}`}
                    disabled={pending}
                    onClick={() => remove(f)}
                    className="flex h-7 w-7 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-destructive disabled:opacity-40"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
                <AmountInput
                  value={amounts[f.id]}
                  onChange={(v) => setAmounts((a) => ({ ...a, [f.id]: v }))}
                  prefix={f.currency === "USD" ? "US$" : "$"}
                />
                {currentBalances?.[f.id] != null && balanceLabel && (
                  <p className="text-[12px] text-muted-foreground">
                    {balanceLabel}:{" "}
                    <span className="font-semibold tabular-nums text-foreground">
                      {formatCurrency(currentBalances[f.id], f.currency)}
                    </span>
                  </p>
                )}
                <InBudgetSwitch
                  checked={countsForMonth(f)}
                  disabled={pending}
                  onChange={(v) => run(() => setFundInBudget(f.id, v))}
                />
              </div>
            );
          })}
        </div>
      )}

      {adding ? (
        <div className="space-y-3 rounded-2xl border border-border p-3">
          <div className="space-y-1.5">
            <Label htmlFor="fund-name">Nuevo lugar</Label>
            <Input
              id="fund-name"
              value={name}
              maxLength={40}
              placeholder="Ej: Banco Macro, Mercado Pago, Efectivo"
              onChange={(e) => setName(e.target.value)}
              className="h-10"
            />
          </div>
          <div className="grid grid-cols-3 gap-2">
            {FUND_KINDS.map((k) => (
              <button
                key={k.value}
                type="button"
                className={cn(fieldOption(kind === k.value), "px-2 text-center text-[12.5px]")}
                onClick={() => setKind(k.value)}
              >
                {k.label}
              </button>
            ))}
          </div>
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
          <InBudgetSwitch checked={inBudget} onChange={setInBudget} />
          <Button variant="outline" className="h-10 w-full" disabled={pending} onClick={add}>
            {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
            Agregar
          </Button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setAdding(true)}
          className="flex w-full items-center gap-2 py-1 text-[14px] font-medium text-primary"
        >
          <Plus className="h-4 w-4" />
          Agregar banco, billetera o efectivo
        </button>
      )}

      {funds.length > 0 && (
        <Button className="btn-glass-primary h-10 w-full" disabled={pending} onClick={save}>
          {pending && <Loader2 className="h-4 w-4 animate-spin" />}
          Guardar saldos de {monthLabel}
        </Button>
      )}
      {hadBalances && (
        <Button variant="ghost" className="h-10 w-full" disabled={pending} onClick={clear}>
          Usar lo que sobró del mes anterior
        </Button>
      )}

      <AlertDialog open={confirming != null} onOpenChange={(o) => !o && !pending && setConfirming(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Eliminar {confirming?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              {confirming && balanceOf(confirming) !== 0 && (
                <>
                  Este lugar tiene {formatCurrency(balanceOf(confirming), confirming.currency)} disponibles.
                  Si lo eliminás, ese dinero se descuenta de tu saldo.{" "}
                </>
              )}
              {confirming && (movementCounts[confirming.id] ?? 0) > 0 && (
                <>
                  {movementCounts[confirming.id] === 1
                    ? "También se borra su único movimiento"
                    : `También se borran sus ${movementCounts[confirming.id]} movimientos`}{" "}
                  (pagos, cobros y ajustes).
                </>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={pending}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                if (confirming) doRemove(confirming);
              }}
              disabled={pending}
              className="bg-destructive text-white hover:bg-destructive/90"
            >
              {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Eliminar"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

/** "Cuenta para el disponible del mes": apagado para un plazo fijo o un ahorro. */
function InBudgetSwitch({
  checked,
  disabled,
  onChange,
}: {
  checked: boolean;
  disabled?: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-3 text-[12.5px] text-muted-foreground">
      <span>{checked ? "Cuenta para el disponible del mes" : "No es para el mes (ahorro, plazo fijo)"}</span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cn(
          "relative inline-flex h-5 w-9 flex-shrink-0 rounded-full border-2 border-transparent transition-colors duration-200 disabled:opacity-50",
          checked ? "bg-primary" : "bg-input"
        )}
      >
        <span
          className={cn(
            "pointer-events-none inline-block h-4 w-4 rounded-full bg-white shadow transition-transform duration-200",
            checked ? "translate-x-4" : "translate-x-0"
          )}
        />
      </button>
    </label>
  );
}
