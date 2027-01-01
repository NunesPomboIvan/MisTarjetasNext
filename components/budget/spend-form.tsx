"use client";

import * as React from "react";
import { AppLink as Link } from "@/components/shared/app-link";
import { useRouter } from "next/navigation";
import { useNavTransition } from "@/components/shared/nav-transition";
import { toast } from "sonner";
import { ChevronDown, Plus } from "lucide-react";

import { createMovement } from "@/actions/movements";
import { setBudgetMonthRate } from "@/actions/budget";
import { AmountInput } from "@/components/expenses/amount-input";
import { HeroAmountInput } from "@/components/shared/amount-hero";
import { FIELD_BUTTON, FIELD_INPUT, FIELD_LABEL, FIELD_ROW } from "@/components/shared/field-styles";
import { FUND_COLOR, FUND_ICON, FundIconRow } from "@/components/budget/funds-sheet";
import { Button } from "@/components/ui/button";
import { DatePickerField } from "@/components/ui/date-picker-field";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { convertAmount, fundBalance, insufficientBalance, isDateKey, monthOfDate } from "@/lib/budget/movements";
import type { SpendData } from "@/lib/budget/spend-server";
import { cn, formatCurrency } from "@/lib/utils";

interface SpendFormProps {
  data: SpendData;
  /** Hoy, "YYYY-MM-DD" (Argentina). */
  today: string;
  /** Id del `<form>`: lo dispara el botón de guardar fijo del shell. */
  formId: string;
  onStateChange?: (state: { canSave: boolean; saving: boolean }) => void;
}

/**
 * "Gasto" del "+": un gasto (o un aporte a Ahorro e inversiones) pagado
 * desde un lugar del dinero disponible. Baja el saldo del lugar y suma a lo
 * gastado del renglón en el mes de la fecha. No es un consumo de tarjeta.
 *
 * El monto va en la moneda del lugar; si el renglón está en otra, se pasa
 * con el TC del mes (si no hay, se pide). No se puede gastar más de lo que
 * hay en el lugar en ese mes.
 */
export function SpendForm({ data, today, formId, onStateChange }: SpendFormProps) {
  const router = useRouter();
  const nav = useNavTransition();
  const [saving, startSaving] = React.useTransition();
  const { lines, funds } = data;

  const [amount, setAmount] = React.useState<number | undefined>();
  const [lineId, setLineId] = React.useState<string | null>(null);
  const [fundId, setFundId] = React.useState<string | null>(
    () => funds.find((f) => f.id === data.lastFundId)?.id ?? funds[0]?.id ?? null
  );
  const [date, setDate] = React.useState(today);
  const [note, setNote] = React.useState("");
  // TC cargado acá cuando el mes no tiene (se guarda como TC del mes).
  const [rateInput, setRateInput] = React.useState<number | undefined>();
  const [linePicker, setLinePicker] = React.useState(false);
  const [fundPicker, setFundPicker] = React.useState(false);

  const line = lines.find((l) => l.id === lineId) ?? null;
  const fund = funds.find((f) => f.id === fundId) ?? null;
  const month = isDateKey(date) ? monthOfDate(date) : monthOfDate(today);

  const balanceOf = (id: string) =>
    fundBalance({ fundId: id, month, balances: data.balances, movements: data.movements }).current;

  // Otra moneda: hace falta el TC del mes.
  const needsRate = line != null && fund != null && line.currency !== fund.currency;
  const knownRate = data.rateByMonth[month] ?? data.globalRate;
  const rate = knownRate ?? (rateInput && rateInput > 0 ? rateInput : null);
  const converted =
    needsRate && amount != null && amount > 0 ? convertAmount(amount, fund.currency, line.currency, rate) : null;

  const short =
    fund && amount != null && amount > 0 && isDateKey(date)
      ? insufficientBalance({
          fundId: fund.id,
          date,
          amount,
          balances: data.balances,
          movements: data.movements,
        })
      : null;

  const canSave =
    amount != null &&
    amount > 0 &&
    line != null &&
    fund != null &&
    isDateKey(date) &&
    short == null &&
    (!needsRate || rate != null);

  React.useEffect(() => {
    onStateChange?.({ canSave, saving });
  }, [canSave, saving, onStateChange]);

  const allocation = line?.kind === "allocation";

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!line) return toast.error("Elegí el renglón");
    if (!fund) return toast.error("Elegí de dónde sale la plata");
    if (!isDateKey(date)) return toast.error("Elegí una fecha");
    if (!(amount != null && amount > 0)) return toast.error("Poné un monto mayor a 0");
    if (short) return toast.error(`En ${fund.name} tenés ${formatCurrency(short.available, fund.currency)}`);
    if (needsRate && rate == null) return toast.error("Cargá el tipo de cambio del mes");
    startSaving(async () => {
      // El TC cargado acá queda como TC del mes (lo usa el renglón para sumar).
      if (needsRate && knownRate == null && rate != null) {
        const r = await setBudgetMonthRate(month, rate);
        if (!r.success) {
          toast.error(r.error);
          return;
        }
      }
      const res = await createMovement({
        fundId: fund.id,
        date,
        kind: "payment",
        amount,
        lineId: line.id,
        note,
      });
      if (!res.success) {
        toast.error(res.error);
        return;
      }
      toast.success(allocation ? "Aporte cargado" : "Gasto cargado");
      router.push(`/presupuesto?m=${month}`);
      router.refresh();
    });
  }

  if (lines.length === 0) {
    return (
      <div className="space-y-4 py-8 text-center">
        <p className="text-sm text-muted-foreground">
          Necesitás un renglón de gastos en el presupuesto para cargar un gasto.
        </p>
        <Button className="gradient-primary shadow-brand" onClick={() => nav.push("/presupuesto/renglones")}>
          Ir a renglones
        </Button>
      </div>
    );
  }

  if (funds.length === 0) {
    return (
      <div className="space-y-4 py-8 text-center">
        <p className="text-sm text-muted-foreground">
          Necesitás un lugar con plata (banco, billetera o efectivo) para cargar un gasto.
        </p>
        <Button className="gradient-primary shadow-brand" onClick={() => nav.push("/presupuesto?lugares=1")}>
          Agregar banco o efectivo
        </Button>
      </div>
    );
  }

  const expenseLines = lines.filter((l) => l.kind === "expense");
  const allocationLines = lines.filter((l) => l.kind === "allocation");

  return (
    <>
      <form id={formId} onSubmit={onSubmit} className="space-y-3">
        {/* Importe, en la moneda del lugar. */}
        <div className="relative -mx-4 px-4 pt-2 pb-1 text-center">
          <HeroAmountInput
            value={amount}
            onChange={setAmount}
            invalid={short != null}
            prefix={fund?.currency === "USD" ? "US$" : "$"}
          />
          {short && fund && (
            <div className="mt-1 space-y-2">
              <p className="text-xs text-destructive">
                En {fund.name} tenés {formatCurrency(short.available, fund.currency)}
              </p>
              <Link href={`/presupuesto?m=${month}&ajustar=${fund.id}`} className={FIELD_BUTTON}>
                Ajustar saldo
              </Link>
            </div>
          )}
          {converted != null && line && (
            <p className={cn(FIELD_LABEL, "mt-1")}>
              ≈ {formatCurrency(converted, line.currency)} en {line.name}
            </p>
          )}
        </div>

        <div className="space-y-3">
          {/* Renglón */}
          <button
            type="button"
            onClick={() => setLinePicker(true)}
            aria-label="Elegir renglón"
            className={cn(
              FIELD_ROW,
              "flex w-full min-w-0 items-center gap-2 text-left transition-colors",
              line ? "text-foreground" : "text-muted-foreground"
            )}
          >
            <span className="min-w-0 flex-1 truncate">{line ? line.name : "Renglón"}</span>
            <ChevronDown className="shrink-0 text-muted-foreground" />
          </button>

          {/* Lugar, con su saldo en el mes del gasto */}
          <button
            type="button"
            onClick={() => setFundPicker(true)}
            aria-label="Elegir de dónde sale la plata"
            className={cn(
              FIELD_ROW,
              "flex w-full min-w-0 items-center gap-2 text-left transition-colors",
              short ? "border-destructive text-destructive" : "text-foreground"
            )}
          >
            {fund && (
              <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: FUND_COLOR[fund.kind] }} />
            )}
            <span className="min-w-0 flex-1 truncate">{fund ? fund.name : "Lugar"}</span>
            {fund && (
              <span className="shrink-0 tabular-nums text-muted-foreground">
                {formatCurrency(balanceOf(fund.id), fund.currency)}
              </span>
            )}
            <ChevronDown className="shrink-0 text-muted-foreground" />
          </button>

          {/* TC del mes, si el renglón está en otra moneda y el mes no tiene */}
          {needsRate && knownRate == null && (
            <div className="space-y-1">
              <p className={FIELD_LABEL}>Tipo de cambio del mes (ARS por 1 USD)</p>
              <AmountInput value={rateInput} onChange={setRateInput} prefix="$" />
            </div>
          )}

          {/* Fecha */}
          <DatePickerField value={date} onChange={setDate} className={FIELD_ROW} />

          {/* Nota */}
          <div className={FIELD_INPUT}>
            <Input
              value={note}
              maxLength={120}
              placeholder="Nota (opcional)"
              onChange={(e) => setNote(e.target.value)}
            />
          </div>
        </div>
      </form>

      <Sheet open={linePicker} onOpenChange={setLinePicker}>
        <SheetContent side="bottom" showCloseButton={false} className="pb-safe max-h-[92dvh] overflow-y-auto px-0">
          <SheetHeader className="px-5 pb-2">
            <SheetTitle>Elegí el renglón</SheetTitle>
          </SheetHeader>
          {[
            { title: "Gastos", items: expenseLines },
            { title: "Ahorro e inversiones", items: allocationLines },
          ]
            .filter((g) => g.items.length > 0)
            .map((g) => (
              <div key={g.title} className="pb-2">
                <p className="px-5 pb-1 pt-2 text-[11px] font-bold uppercase tracking-[0.16em] text-muted-foreground">
                  {g.title}
                </p>
                <div className="divide-y divide-border/50">
                  {g.items.map((l) => (
                    <button
                      key={l.id}
                      type="button"
                      onClick={() => {
                        setLineId(l.id);
                        setLinePicker(false);
                      }}
                      className="flex w-full items-center gap-3.5 px-5 py-3.5 text-left transition-colors active:bg-muted/60"
                    >
                      <span className="min-w-0 flex-1 truncate text-[15px] font-medium text-foreground">
                        {l.name}
                        {l.currency === "USD" ? " (US$)" : ""}
                      </span>
                      {lineId === l.id && <span className="text-[13px] font-bold text-primary">✓</span>}
                    </button>
                  ))}
                </div>
              </div>
            ))}
        </SheetContent>
      </Sheet>

      <Sheet open={fundPicker} onOpenChange={setFundPicker}>
        <SheetContent side="bottom" showCloseButton={false} className="pb-safe max-h-[92dvh] overflow-y-auto px-0">
          <SheetHeader className="px-5 pb-2">
            <SheetTitle>¿De dónde sale la plata?</SheetTitle>
          </SheetHeader>
          <div className="divide-y divide-border/50">
            {funds.map((f) => (
              <FundIconRow
                key={f.id}
                icon={FUND_ICON[f.kind]}
                color={FUND_COLOR[f.kind]}
                label={f.id === fundId ? `${f.name} ✓` : f.name}
                subtitle={f.id === data.lastFundId ? "Último usado" : undefined}
                amount={formatCurrency(balanceOf(f.id), f.currency)}
                onClick={() => {
                  setFundId(f.id);
                  setFundPicker(false);
                }}
              />
            ))}
            <FundIconRow
              icon={Plus}
              action
              label="Agregar banco o efectivo"
              onClick={() => nav.push("/presupuesto?lugares=1")}
            />
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
