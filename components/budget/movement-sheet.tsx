"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Loader2, Trash2 } from "lucide-react";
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
import { isDateKey } from "@/lib/budget/movements";
import type { BudgetFund, Currency } from "@/lib/supabase/database.types";

export interface MovementDraft {
  fundId: string | null;
  date: string;
  amount: number | undefined;
  note: string;
}

/**
 * Alta o edición de un movimiento: monto, fecha, lugar y nota. El monto va
 * en la moneda del lugar elegido; `prefillFor` lo precarga (lo que falta
 * pagar / cobrar) y se recalcula al cambiar de lugar si no se tocó.
 */
export function MovementSheet({
  open,
  title,
  description,
  funds,
  initial,
  prefillFor,
  fixedFund,
  allowNegative,
  submitLabel,
  pending,
  onSubmit,
  onDelete,
  onClose,
}: {
  open: boolean;
  title: string;
  description?: string;
  funds: Pick<BudgetFund, "id" | "name" | "currency">[];
  initial: MovementDraft;
  /** Lo sugerido en la moneda de un lugar (undefined = sin sugerencia). */
  prefillFor?: (currency: Currency) => number | undefined;
  /** El lugar no se elige (ej. ingreso suelto desde un lugar). */
  fixedFund?: boolean;
  allowNegative?: boolean;
  submitLabel: string;
  pending: boolean;
  onSubmit: (draft: { fundId: string; date: string; amount: number; note: string }) => void;
  onDelete?: () => void;
  onClose: () => void;
}) {
  return (
    <Sheet open={open} onOpenChange={(o) => !o && !pending && onClose()}>
      <SheetContent
        side="bottom"
        className="max-h-[92dvh] overflow-y-auto rounded-t-3xl pb-[env(safe-area-inset-bottom)]"
      >
        <SheetHeader>
          <SheetTitle>{title}</SheetTitle>
          {description && <SheetDescription>{description}</SheetDescription>}
        </SheetHeader>
        {open && (
          <MovementForm
            funds={funds}
            initial={initial}
            prefillFor={prefillFor}
            fixedFund={fixedFund}
            allowNegative={allowNegative}
            submitLabel={submitLabel}
            pending={pending}
            onSubmit={onSubmit}
            onDelete={onDelete}
          />
        )}
      </SheetContent>
    </Sheet>
  );
}

function MovementForm({
  funds,
  initial,
  prefillFor,
  fixedFund,
  allowNegative,
  submitLabel,
  pending,
  onSubmit,
  onDelete,
}: {
  funds: Pick<BudgetFund, "id" | "name" | "currency">[];
  initial: MovementDraft;
  prefillFor?: (currency: Currency) => number | undefined;
  fixedFund?: boolean;
  allowNegative?: boolean;
  submitLabel: string;
  pending: boolean;
  onSubmit: (draft: { fundId: string; date: string; amount: number; note: string }) => void;
  onDelete?: () => void;
}) {
  const [fundId, setFundId] = useState<string | null>(initial.fundId ?? funds[0]?.id ?? null);
  const fund = funds.find((f) => f.id === fundId);
  const [amount, setAmount] = useState<number | undefined>(
    initial.amount ?? (fund ? prefillFor?.(fund.currency) : undefined)
  );
  const [touched, setTouched] = useState(initial.amount != null);
  const [date, setDate] = useState(initial.date);
  const [note, setNote] = useState(initial.note);

  function chooseFund(id: string) {
    setFundId(id);
    const next = funds.find((f) => f.id === id);
    // Precargado sin tocar: se pasa a la moneda del lugar nuevo.
    if (next && !touched && prefillFor) setAmount(prefillFor(next.currency));
  }

  function submit() {
    if (!fundId) return toast.error("Elegí un lugar");
    if (!isDateKey(date)) return toast.error("Elegí una fecha");
    if (amount == null || amount === 0 || (!allowNegative && amount < 0)) {
      return toast.error("Poné un monto mayor a 0");
    }
    onSubmit({ fundId, date, amount, note });
  }

  return (
    <div className="space-y-4 px-4 pb-4">
      <div className="space-y-1.5">
        <Label>Monto</Label>
        <AmountInput
          value={amount}
          onChange={(v) => {
            setAmount(v);
            setTouched(true);
          }}
          prefix={fund?.currency === "USD" ? "US$" : "$"}
          size="lg"
          signToggle={allowNegative}
          autoFocus
        />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="mov-date">Fecha</Label>
        <Input
          id="mov-date"
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          className="h-10"
        />
      </div>

      {!fixedFund && (
        <div className="space-y-1.5">
          <Label>Lugar</Label>
          <div className="grid grid-cols-2 gap-2">
            {funds.map((f) => (
              <button
                key={f.id}
                type="button"
                aria-pressed={fundId === f.id}
                className={cn(fieldOption(fundId === f.id), "truncate px-2 text-center text-[13px]")}
                onClick={() => chooseFund(f.id)}
              >
                {f.name}
                {f.currency === "USD" ? " (US$)" : ""}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="space-y-1.5">
        <Label htmlFor="mov-note">Nota (opcional)</Label>
        <Input
          id="mov-note"
          value={note}
          maxLength={120}
          placeholder="Ej: primera parte"
          onChange={(e) => setNote(e.target.value)}
          className="h-10"
        />
      </div>

      <Button className="btn-glass-primary h-10 w-full" disabled={pending} onClick={submit}>
        {pending && <Loader2 className="h-4 w-4 animate-spin" />}
        {submitLabel}
      </Button>
      {onDelete && (
        <Button variant="ghost" className="h-10 w-full text-destructive" disabled={pending} onClick={onDelete}>
          <Trash2 className="h-4 w-4" />
          Eliminar
        </Button>
      )}
    </div>
  );
}
