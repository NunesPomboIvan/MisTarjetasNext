"use client";

import { useState, useTransition } from "react";
import { AppLink as Link } from "@/components/shared/app-link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ChevronRight, Loader2, Pencil, Plus } from "lucide-react";
import { updateInstallmentAmount, updateRecurringAmountFrom } from "@/actions/expenses";
import { Stepper } from "@/components/credits/credits-view";
import { AmountInput } from "@/components/expenses/amount-input";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import type { RecurringMonth, RecurringSummary } from "@/lib/expenses/recurring";
import { parseLocalDate } from "@/lib/periods/calculate";
import { shiftMonthKey } from "@/lib/vencimientos";
import { capitalize, cn, formatCurrency, formatDate } from "@/lib/utils";
import type { Currency } from "@/lib/supabase/database.types";

export interface RecurringItem extends RecurringSummary {
  id: string;
  cardId: string;
  cardName: string;
  description: string;
  currency: Currency;
  emoji: string | null;
  color: string | null;
}

/** Hasta cuántos meses hacia adelante se puede programar un cambio. */
const FUTURE = 12;

const monthName = (key: string) =>
  capitalize(formatDate(parseLocalDate(`${key}-01`), "MMMM yyyy"));

/** "mar 2027", para que entre en la fila. */
const shortMonth = (key: string) =>
  formatDate(parseLocalDate(`${key}-01`), "MMM yyyy").replace(".", "");

/**
 * Finanzas → Gastos fijos: los consumos fijos mensuales de las tarjetas. Al
 * tocar uno se cambia el importe desde el mes que se elija, o el de un solo
 * mes desde el historial.
 */
export function RecurringView({ items }: { items: RecurringItem[] }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const open = items.find((i) => i.id === openId) ?? null;
  const total = items.reduce((s, i) => s + i.currentArs, 0);

  return (
    <>
      <section className="glass-card rounded-[20px] px-5 py-[18px]">
        <p className="text-[12px] font-medium text-muted-foreground">Total del período actual</p>
        <p className="mt-1 font-display text-[30px] font-bold leading-none tracking-tight tabular-nums text-foreground">
          {formatCurrency(total)}
        </p>
        <p className="mt-2 text-[12px] text-muted-foreground">
          {items.length} gasto{items.length === 1 ? "" : "s"} fijo{items.length === 1 ? "" : "s"} con tarjeta
        </p>
        <Link
          href="/expenses/new?recurring=1"
          className="btn-glass-primary mt-4 inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-lg text-sm font-medium"
        >
          <Plus className="h-4 w-4" />
          Nuevo gasto fijo
        </Link>
      </section>

      {items.length === 0 ? (
        <p className="py-4 text-center text-[13px] text-muted-foreground">
          Todavía no tenés gastos fijos en tus tarjetas
        </p>
      ) : (
        <section className="overflow-hidden rounded-[20px] border border-border bg-card [&>*:not(:last-child)]:border-b [&>*:not(:last-child)]:border-border">
          {items.map((i) => (
            <button
              key={i.id}
              type="button"
              onClick={() => setOpenId(i.id)}
              className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/50"
            >
              <span
                className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-[11px] text-[20px]"
                style={{ backgroundColor: i.color ?? "var(--muted)" }}
              >
                {i.emoji ?? "•"}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14px] font-medium text-foreground">{i.description}</span>
                <span className="block truncate text-[11.5px] text-muted-foreground">{i.cardName}</span>
                {(i.currentIndex < 0 || i.nextChange) && (
                  <span className="block truncate text-[11.5px] text-primary">
                    {i.currentIndex < 0
                      ? `Empieza en ${shortMonth(i.startKey)}`
                      : `${capitalize(shortMonth(i.nextChange!.key))}: ${formatCurrency(i.nextChange!.amount, i.currency)}`}
                  </span>
                )}
              </span>
              <span className="flex-shrink-0 text-[14px] font-semibold tabular-nums text-foreground">
                {formatCurrency(i.currentAmount, i.currency)}
              </span>
              <ChevronRight className="h-4 w-4 flex-shrink-0 text-muted-foreground/70" />
            </button>
          ))}
        </section>
      )}

      <Sheet open={open != null} onOpenChange={(o) => !o && setOpenId(null)}>
        <SheetContent
          side="bottom"
          className="max-h-[92dvh] overflow-y-auto rounded-t-3xl pb-[env(safe-area-inset-bottom)]"
        >
          {open && <RecurringDetail key={open.id} item={open} onClose={() => setOpenId(null)} />}
        </SheetContent>
      </Sheet>
    </>
  );
}

function RecurringDetail({ item, onClose }: { item: RecurringItem; onClose: () => void }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const current = Math.max(0, item.currentIndex);
  const [amount, setAmount] = useState<number | undefined>(undefined);
  const [from, setFrom] = useState(current);
  const [editing, setEditing] = useState<number | null>(null);
  const [monthAmount, setMonthAmount] = useState<number | undefined>(undefined);
  const prefix = item.currency === "USD" ? "US$" : "$";
  const fromKey = shiftMonthKey(item.startKey, from);
  // Meses posteriores que ya tienen un importe y también van a cambiar.
  const replaced = item.months.filter((m) => m.index > from && !m.excluded);

  function run(
    action: () => Promise<{ success: boolean; error?: string }>,
    message: string,
    after: () => void
  ) {
    startTransition(async () => {
      const r = await action();
      if (!r.success) {
        toast.error(r.error ?? "No se pudo guardar");
        return;
      }
      toast.success(message);
      after();
      router.refresh();
    });
  }

  function toggleMonth(m: RecurringMonth) {
    setEditing(editing === m.index ? null : m.index);
    setMonthAmount(m.amount);
  }

  return (
    <>
      <SheetHeader>
        <SheetTitle>{item.description}</SheetTitle>
        <SheetDescription>
          {item.cardName} · {formatCurrency(item.currentAmount, item.currency)} por mes
        </SheetDescription>
      </SheetHeader>

      <div className="space-y-5 px-4 pb-4">
        <section className="space-y-3 rounded-[16px] border border-border p-3">
          <div className="space-y-1.5">
            <Label htmlFor="recurring-amount">Nuevo importe</Label>
            <AmountInput
              id="recurring-amount"
              value={amount}
              onChange={setAmount}
              prefix={prefix}
              size="lg"
            />
          </div>
          <div className="space-y-1.5">
            <Label>Desde qué mes</Label>
            <Stepper
              value={monthName(fromKey)}
              onPrev={() => setFrom(from - 1)}
              onNext={() => setFrom(from + 1)}
              prevDisabled={from <= 0}
              nextDisabled={from >= current + FUTURE}
              prevLabel="Mes anterior"
              nextLabel="Mes siguiente"
            />
          </div>
          {amount ? (
            <p className="text-[12px] text-muted-foreground">
              Desde {monthName(fromKey)}:{" "}
              <strong className="text-foreground">{formatCurrency(amount, item.currency)}</strong>.
              {from > 0 && " Los meses anteriores no cambian."}
              {replaced.length > 0 &&
                ` También reemplaza lo cargado hasta ${monthName(replaced[replaced.length - 1].key)}.`}
            </p>
          ) : null}
          <Button
            className="btn-glass-primary h-10 w-full"
            disabled={pending || !amount}
            onClick={() =>
              run(
                () => updateRecurringAmountFrom(item.id, from, amount!, item.cardId),
                `Importe actualizado desde ${monthName(fromKey)}`,
                onClose
              )
            }
          >
            {pending && editing == null && <Loader2 className="h-4 w-4 animate-spin" />}
            Cambiar importe
          </Button>
        </section>

        <section className="space-y-2">
          <h3 className="px-1 text-[11px] font-bold uppercase tracking-[0.16em] text-muted-foreground">
            Mes a mes
          </h3>
          <p className="px-1 text-[12px] text-muted-foreground">
            Tocá un mes para corregir sólo ese importe. Es el mes en que cierra la tarjeta.
          </p>
          <div className="overflow-hidden rounded-[16px] border border-border [&>*:not(:last-child)]:border-b [&>*:not(:last-child)]:border-border">
            {[...item.months].reverse().map((m) => (
              <div key={m.index}>
                <button
                  type="button"
                  disabled={m.excluded || pending}
                  aria-expanded={editing === m.index}
                  onClick={() => toggleMonth(m)}
                  className="flex min-h-[44px] w-full items-center gap-2 px-3 py-2 text-left"
                >
                  <span className="min-w-0 flex-1 truncate text-[13.5px] text-foreground">
                    {monthName(m.key)}
                    {m.index === item.currentIndex && (
                      <span className="ml-2 rounded-md bg-primary/10 px-1.5 py-px text-[11px] font-semibold text-primary">
                        Actual
                      </span>
                    )}
                  </span>
                  <span
                    className={cn(
                      "text-[13.5px] font-semibold tabular-nums",
                      m.excluded ? "text-muted-foreground" : "text-foreground"
                    )}
                  >
                    {m.excluded ? "Eliminado" : formatCurrency(m.amount, item.currency)}
                  </span>
                  {!m.excluded && <Pencil className="h-3.5 w-3.5 flex-shrink-0 text-muted-foreground/70" />}
                </button>
                {editing === m.index && (
                  <div className="space-y-2 px-3 pb-3">
                    <Label htmlFor="recurring-month-amount" className="sr-only">
                      Importe de {monthName(m.key)}
                    </Label>
                    <AmountInput
                      id="recurring-month-amount"
                      value={monthAmount}
                      onChange={setMonthAmount}
                      prefix={prefix}
                      autoFocus
                    />
                    <Button
                      variant="outline"
                      className="h-9 w-full"
                      disabled={pending || !monthAmount || monthAmount === m.amount}
                      onClick={() =>
                        run(
                          () => updateInstallmentAmount(item.id, m.index, monthAmount!, item.cardId),
                          `Importe de ${monthName(m.key)} actualizado`,
                          () => setEditing(null)
                        )
                      }
                    >
                      {pending && <Loader2 className="h-4 w-4 animate-spin" />}
                      Guardar sólo {monthName(m.key)}
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>

        <Link
          href={`/expenses/${item.id}/edit?card_id=${item.cardId}`}
          className="block py-1 text-center text-[13px] font-medium text-primary"
        >
          Editar los demás datos
        </Link>
      </div>
    </>
  );
}
