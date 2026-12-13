"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Banknote, Building2, Loader2, Plus, Smartphone, Trash2 } from "lucide-react";
import { archiveFund, createFund, setFundBalances, setFundInBudget } from "@/actions/funds";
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
import { cn } from "@/lib/utils";
import { countsForMonth, FUND_KINDS, type FundKind } from "@/lib/budget/funds";
import type { BudgetFund, Currency } from "@/lib/supabase/database.types";

export const FUND_ICON: Record<FundKind, typeof Building2> = {
  bank: Building2,
  wallet: Smartphone,
  cash: Banknote,
};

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
  onClose,
}: {
  open: boolean;
  month: string;
  monthLabel: string;
  /** Los lugares activos (sin archivar) del titular. */
  funds: BudgetFund[];
  /** Saldos cargados en este mes: fund_id → monto. */
  balances: Record<string, number>;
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
  onClose,
}: {
  month: string;
  monthLabel: string;
  funds: BudgetFund[];
  balances: Record<string, number>;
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

  function remove(f: BudgetFund) {
    run(
      () => archiveFund(f.id),
      () => toast.success(`Se quitó ${f.name}`)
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
                    aria-label={`Quitar ${f.name}`}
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
