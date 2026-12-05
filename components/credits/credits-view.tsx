"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Check, Loader2, Plus, Trash2 } from "lucide-react";
import {
  createCredit,
  deleteCredit,
  setCreditCollected,
  updateCredit,
  type CreditInput,
} from "@/actions/credits";
import { AmountInput } from "@/components/expenses/amount-input";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { TypeSwitch } from "@/components/shared/type-switch";
import { DeleteConfirmDialog } from "@/components/shared/delete-confirm-dialog";
import { fieldOption } from "@/components/shared/field-styles";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { toArsAmount } from "@/lib/budget/calculate";
import { parseLocalDate } from "@/lib/periods/calculate";
import { capitalize, cn, formatCurrency, formatDate } from "@/lib/utils";
import type { Credit } from "@/lib/supabase/database.types";

interface CreditsViewProps {
  credits: Credit[];
  /** TC general, para sumar los créditos en USD. */
  rate: number | null;
  currentMonth: string;
}

type Filter = "pending" | "collected";
type Editing = { credit: Credit | null } | null;

const monthName = (key: string) =>
  capitalize(formatDate(parseLocalDate(`${key}-01`), "MMM yyyy")).replace(".", "");

export function CreditsView({ credits, rate, currentMonth }: CreditsViewProps) {
  const [filter, setFilter] = useState<Filter>("pending");
  const [editing, setEditing] = useState<Editing>(null);

  const pending = credits.filter((c) => !c.collected);
  const ars = (c: Credit) => toArsAmount(Number(c.amount), c.currency, rate);
  const totalPending = pending.reduce((s, c) => s + ars(c), 0);
  const thisMonth = pending.filter((c) => c.month <= currentMonth).reduce((s, c) => s + ars(c), 0);

  // Agrupado por persona, con el pendiente de cada una.
  const groups = useMemo(() => {
    const visible = credits.filter((c) => (filter === "pending" ? !c.collected : c.collected));
    const map = new Map<string, Credit[]>();
    for (const c of visible) {
      const key = c.debtor.trim();
      map.set(key, [...(map.get(key) ?? []), c]);
    }
    return [...map.entries()]
      .map(([debtor, items]) => ({
        debtor,
        items,
        total: items.reduce((s, c) => s + toArsAmount(Number(c.amount), c.currency, rate), 0),
      }))
      .sort((a, b) => b.total - a.total);
  }, [credits, filter, rate]);

  const debtors = useMemo(
    () => [...new Set(credits.map((c) => c.debtor.trim()))].sort(),
    [credits]
  );

  return (
    <>
      <section className="glass-card rounded-[20px] px-5 py-[18px]">
        <p className="text-[12px] font-medium text-muted-foreground">Te deben</p>
        <p className="mt-1 font-display text-[30px] font-bold leading-none tracking-tight tabular-nums text-foreground">
          {formatCurrency(totalPending)}
        </p>
        <p className="mt-2 text-[12px] text-muted-foreground">
          A cobrar hasta este mes:{" "}
          <span className="font-semibold tabular-nums text-foreground">
            {formatCurrency(thisMonth)}
          </span>
        </p>
        <Button
          className="btn-glass-primary mt-4 h-10 w-full"
          onClick={() => setEditing({ credit: null })}
        >
          <Plus className="h-4 w-4" />
          Nuevo crédito
        </Button>
      </section>

      <TypeSwitch
        options={[
          { value: "pending", label: "Pendientes" },
          { value: "collected", label: "Cobrados" },
        ]}
        value={filter}
        onChange={setFilter}
        aria-label="Filtrar créditos"
      />

      {groups.length === 0 ? (
        <p className="py-8 text-center text-[13px] text-muted-foreground">
          {filter === "pending" ? "Nadie te debe plata 🎉" : "Todavía no cobraste ninguno"}
        </p>
      ) : (
        groups.map((g) => (
          <section key={g.debtor} className="space-y-2">
            <div className="flex items-baseline justify-between px-1">
              <h2 className="truncate text-[13px] font-semibold text-foreground">{g.debtor}</h2>
              <span className="text-[12px] font-semibold tabular-nums text-muted-foreground">
                {formatCurrency(g.total)}
              </span>
            </div>
            <div className="overflow-hidden rounded-[20px] border border-border bg-card [&>*:not(:last-child)]:border-b [&>*:not(:last-child)]:border-border">
              {g.items.map((c) => (
                <CreditRow
                  key={c.id}
                  credit={c}
                  overdue={!c.collected && c.month < currentMonth}
                  onEdit={() => setEditing({ credit: c })}
                />
              ))}
            </div>
          </section>
        ))
      )}

      <CreditSheet
        key={editing ? (editing.credit?.id ?? "new") : "none"}
        editing={editing}
        debtors={debtors}
        currentMonth={currentMonth}
        onClose={() => setEditing(null)}
      />
    </>
  );
}

function CreditRow({
  credit: c,
  overdue,
  onEdit,
}: {
  credit: Credit;
  overdue: boolean;
  onEdit: () => void;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function toggle() {
    startTransition(async () => {
      const r = await setCreditCollected(c.id, !c.collected);
      if (!r.success) toast.error(r.error);
      else router.refresh();
    });
  }

  const detail = [
    c.description,
    c.installments ? `Cuota ${c.installment}/${c.installments}` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="flex items-center gap-3 pl-3 pr-4">
      <button
        type="button"
        onClick={toggle}
        disabled={pending}
        aria-label={c.collected ? "Marcar como pendiente" : "Marcar como cobrado"}
        className={cn(
          "flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full border-2 transition-colors",
          c.collected
            ? "border-emerald-500 bg-emerald-500 text-white"
            : "border-muted-foreground/40 text-transparent hover:border-emerald-500"
        )}
      >
        {pending ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />
        ) : (
          <Check className="h-3.5 w-3.5" strokeWidth={3} />
        )}
      </button>
      <button type="button" onClick={onEdit} className="flex min-w-0 flex-1 items-center gap-2 py-3 text-left">
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[14px] font-medium text-foreground">
            {detail || "Préstamo"}
          </span>
          <span
            className={cn(
              "block truncate text-[12px]",
              overdue ? "font-semibold text-[#FF9F0A]" : "text-muted-foreground"
            )}
          >
            {c.collected && c.collected_date
              ? `Cobrado el ${formatDate(parseLocalDate(c.collected_date), "dd/MM/yyyy")}`
              : `${overdue ? "Vencido · " : ""}${monthName(c.month)}`}
          </span>
        </span>
        <span
          className={cn(
            "flex-shrink-0 text-[14px] font-semibold tabular-nums",
            c.collected ? "text-muted-foreground line-through" : "text-foreground"
          )}
        >
          {formatCurrency(Number(c.amount), c.currency)}
        </span>
      </button>
    </div>
  );
}

function CreditSheet({
  editing,
  debtors,
  currentMonth,
  onClose,
}: {
  editing: Editing;
  debtors: string[];
  currentMonth: string;
  onClose: () => void;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const credit = editing?.credit ?? null;
  const [form, setForm] = useState<CreditInput>({
    debtor: credit?.debtor ?? "",
    description: credit?.description ?? "",
    amount: credit ? Number(credit.amount) : 0,
    currency: credit?.currency ?? "ARS",
    month: credit?.month ?? currentMonth,
    installments: 1,
  });
  const set = (patch: Partial<CreditInput>) => setForm((f) => ({ ...f, ...patch }));

  function run(action: () => Promise<{ success: boolean; error?: string }>) {
    startTransition(async () => {
      const r = await action();
      if (!r.success) {
        toast.error(r.error ?? "No se pudo guardar");
        return;
      }
      setConfirmDelete(false);
      onClose();
      router.refresh();
    });
  }

  const n = form.installments ?? 1;

  return (
    <>
      <Sheet open={editing != null && !confirmDelete} onOpenChange={(o) => !o && onClose()}>
        <SheetContent
          side="bottom"
          className="max-h-[92dvh] overflow-y-auto rounded-t-3xl pb-[env(safe-area-inset-bottom)]"
        >
          <SheetHeader>
            <SheetTitle>{credit ? "Editar crédito" : "Nuevo crédito"}</SheetTitle>
            <SheetDescription>Plata que te deben. Se suma al presupuesto del mes de cobro.</SheetDescription>
          </SheetHeader>

          <div className="space-y-4 px-4 pb-4">
            <div className="space-y-1.5">
              <Label htmlFor="credit-debtor">¿Quién te debe?</Label>
              <Input
                id="credit-debtor"
                list="credit-debtors"
                value={form.debtor}
                maxLength={40}
                placeholder="Ej: Juan"
                onChange={(e) => set({ debtor: e.target.value })}
                className="h-10"
              />
              <datalist id="credit-debtors">
                {debtors.map((d) => (
                  <option key={d} value={d} />
                ))}
              </datalist>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="credit-desc">Detalle (opcional)</Label>
              <Input
                id="credit-desc"
                value={form.description}
                maxLength={60}
                placeholder="Ej: Pasajes del viaje"
                onChange={(e) => set({ description: e.target.value })}
                className="h-10"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              {(["ARS", "USD"] as const).map((c) => (
                <button
                  key={c}
                  type="button"
                  className={cn(fieldOption(form.currency === c), "text-center")}
                  onClick={() => set({ currency: c })}
                >
                  {c === "ARS" ? "Pesos" : "Dólares"}
                </button>
              ))}
            </div>

            <div className="space-y-1.5">
              <Label>{n > 1 ? "Monto de cada cuota" : "Monto"}</Label>
              <AmountInput
                value={form.amount}
                onChange={(v) => set({ amount: v ?? 0 })}
                prefix={form.currency === "USD" ? "u$s" : "$"}
                size="lg"
              />
            </div>

            <div className={cn("grid gap-2", credit ? "grid-cols-1" : "grid-cols-2")}>
              <div className="space-y-1.5">
                <Label htmlFor="credit-month">{n > 1 ? "Primera cuota" : "Mes de cobro"}</Label>
                <Input
                  id="credit-month"
                  type="month"
                  value={form.month}
                  onChange={(e) => set({ month: e.target.value })}
                  className="h-10"
                />
              </div>
              {!credit && (
                <div className="space-y-1.5">
                  <Label htmlFor="credit-n">Cuotas</Label>
                  <Input
                    id="credit-n"
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={60}
                    value={n}
                    onChange={(e) => set({ installments: Math.max(1, Number(e.target.value) || 1) })}
                    className="h-10"
                  />
                </div>
              )}
            </div>

            {!credit && n > 1 && form.amount > 0 && (
              <p className="text-[12px] text-muted-foreground">
                {n} cuotas de {formatCurrency(form.amount, form.currency)} ={" "}
                <span className="font-semibold text-foreground">
                  {formatCurrency(form.amount * n, form.currency)}
                </span>
              </p>
            )}

            <Button
              className="btn-glass-primary h-10 w-full"
              disabled={pending}
              onClick={() =>
                run(() => (credit ? updateCredit(credit.id, form) : createCredit(form)))
              }
            >
              {pending && <Loader2 className="h-4 w-4 animate-spin" />}
              Guardar
            </Button>
            {credit && (
              <Button
                variant="ghost"
                className="h-10 w-full text-destructive"
                disabled={pending}
                onClick={() => setConfirmDelete(true)}
              >
                <Trash2 className="h-4 w-4" />
                Eliminar
              </Button>
            )}
          </div>
        </SheetContent>
      </Sheet>

      <DeleteConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title="Eliminar crédito"
        description={`${credit?.debtor ?? ""}: ${credit ? formatCurrency(Number(credit.amount), credit.currency) : ""}`}
        pending={pending}
        {...(credit?.group_id
          ? {
              actions: [
                { label: "Sólo esta cuota", onClick: () => run(() => deleteCredit(credit.id)) },
                { label: "Todas las cuotas", onClick: () => run(() => deleteCredit(credit.id, true)) },
              ],
            }
          : { onConfirm: () => credit && run(() => deleteCredit(credit.id)) })}
      />
    </>
  );
}
