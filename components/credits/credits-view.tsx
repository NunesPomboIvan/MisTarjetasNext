"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import Link from "next/link";
import { Check, ChevronLeft, ChevronRight, Loader2, Minus, Plus, Trash2 } from "lucide-react";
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
import { shiftMonthKey } from "@/lib/vencimientos";
import { parseLocalDate } from "@/lib/periods/calculate";
import { capitalize, cn, formatCurrency, formatDate } from "@/lib/utils";
import type { Credit } from "@/lib/supabase/database.types";

type Filter = "pending" | "collected";
type Editing = { credit: Credit | null } | null;

const monthName = (key: string) =>
  capitalize(formatDate(parseLocalDate(`${key}-01`), "MMM yyyy")).replace(".", "");

/** Link al detalle de una persona. */
export const personHref = (debtor: string) => `/creditos/${encodeURIComponent(debtor.trim())}`;

interface Person {
  debtor: string;
  /** Pendiente en pesos (USD × TC). */
  pending: number;
  pendingCount: number;
  /** Próximo mes a cobrar (o el más viejo vencido). */
  nextMonth: string | null;
}

function groupByPerson(credits: Credit[], rate: number | null): Person[] {
  const map = new Map<string, Person>();
  for (const c of credits) {
    const debtor = c.debtor.trim();
    const p = map.get(debtor) ?? { debtor, pending: 0, pendingCount: 0, nextMonth: null };
    if (!c.collected) {
      p.pending += toArsAmount(Number(c.amount), c.currency, rate);
      p.pendingCount += 1;
      if (!p.nextMonth || c.month < p.nextMonth) p.nextMonth = c.month;
    }
    map.set(debtor, p);
  }
  return [...map.values()].sort(
    (a, b) => b.pending - a.pending || a.debtor.localeCompare(b.debtor)
  );
}

interface CreditsPeopleViewProps {
  credits: Credit[];
  /** TC general, para sumar los créditos en USD. */
  rate: number | null;
  currentMonth: string;
}

/** Pantalla principal: las personas que te deben y cuánto. */
export function CreditsPeopleView({ credits, rate, currentMonth }: CreditsPeopleViewProps) {
  const router = useRouter();
  const [editing, setEditing] = useState<Editing>(null);

  const people = useMemo(() => groupByPerson(credits, rate), [credits, rate]);
  const owing = people.filter((p) => p.pendingCount > 0);
  const settled = people.filter((p) => p.pendingCount === 0);
  const totalPending = owing.reduce((s, p) => s + p.pending, 0);
  const thisMonth = credits
    .filter((c) => !c.collected && c.month <= currentMonth)
    .reduce((s, c) => s + toArsAmount(Number(c.amount), c.currency, rate), 0);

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
      </section>

      <PeopleSection title="Te deben" people={owing} currentMonth={currentMonth}>
        <button
          type="button"
          onClick={() => setEditing({ credit: null })}
          className="flex w-full items-center gap-3 px-4 py-3 text-[14px] font-medium text-primary transition-colors hover:bg-muted/50"
        >
          <span className="flex h-9 w-9 items-center justify-center rounded-full border border-dashed border-primary/50">
            <Plus className="h-4 w-4" />
          </span>
          Nueva persona
        </button>
      </PeopleSection>

      {settled.length > 0 && (
        <PeopleSection title="Saldadas" people={settled} currentMonth={currentMonth} muted />
      )}

      <CreditSheet
        key={editing ? "new" : "none"}
        editing={editing}
        debtors={people.map((p) => p.debtor)}
        currentMonth={currentMonth}
        onClose={() => setEditing(null)}
        onSaved={(debtor) => router.push(personHref(debtor))}
      />
    </>
  );
}

function PeopleSection({
  title,
  people,
  currentMonth,
  muted,
  children,
}: {
  title: string;
  people: Person[];
  currentMonth: string;
  muted?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <section className="space-y-2">
      <h2 className="px-1 text-[11px] font-bold uppercase tracking-[0.16em] text-muted-foreground">
        {title}
      </h2>
      <div className="overflow-hidden rounded-[20px] border border-border bg-card [&>*:not(:last-child)]:border-b [&>*:not(:last-child)]:border-border">
        {people.map((p) => {
          const overdue = p.nextMonth != null && p.nextMonth < currentMonth;
          return (
            <Link
              key={p.debtor}
              href={personHref(p.debtor)}
              className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/50 active:bg-muted/80"
            >
              <span
                className={cn(
                  "flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full font-display text-[15px] font-bold text-white",
                  muted && "opacity-50"
                )}
                style={{ background: "linear-gradient(135deg, #FFB020, #E08A00)" }}
              >
                {p.debtor.charAt(0).toUpperCase()}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14px] font-medium text-foreground">
                  {p.debtor}
                </span>
                <span
                  className={cn(
                    "block truncate text-[12px]",
                    overdue ? "font-semibold text-[#FF9F0A]" : "text-muted-foreground"
                  )}
                >
                  {p.pendingCount === 0
                    ? "Todo cobrado"
                    : `${p.pendingCount} pendiente${p.pendingCount === 1 ? "" : "s"} · ${overdue ? "vencido " : ""}${monthName(p.nextMonth!)}`}
                </span>
              </span>
              {p.pendingCount > 0 && (
                <span className="flex-shrink-0 text-[14px] font-semibold tabular-nums text-foreground">
                  {formatCurrency(p.pending)}
                </span>
              )}
              <ChevronRight className="h-4 w-4 flex-shrink-0 text-muted-foreground/70" />
            </Link>
          );
        })}
        {children}
      </div>
    </section>
  );
}

interface CreditsPersonViewProps {
  debtor: string;
  /** Créditos de esta persona. */
  credits: Credit[];
  /** Todos los nombres, para el autocompletado al editar. */
  debtors: string[];
  rate: number | null;
  currentMonth: string;
}

/** Detalle de una persona: sus créditos, cobrar y cargar nuevos. */
export function CreditsPersonView({
  debtor,
  credits,
  debtors,
  rate,
  currentMonth,
}: CreditsPersonViewProps) {
  const router = useRouter();
  const [filter, setFilter] = useState<Filter>("pending");
  const [editing, setEditing] = useState<Editing>(null);

  const pending = credits.filter((c) => !c.collected);
  const totalPending = pending.reduce(
    (s, c) => s + toArsAmount(Number(c.amount), c.currency, rate),
    0
  );
  const visible = credits.filter((c) => (filter === "pending" ? !c.collected : c.collected));

  return (
    <>
      <section className="glass-card rounded-[20px] px-5 py-[18px]">
        <p className="text-[12px] font-medium text-muted-foreground">Te debe</p>
        <p className="mt-1 font-display text-[30px] font-bold leading-none tracking-tight tabular-nums text-foreground">
          {formatCurrency(totalPending)}
        </p>
        <p className="mt-2 text-[12px] text-muted-foreground">
          {pending.length === 0
            ? "No tiene nada pendiente"
            : `${pending.length} pendiente${pending.length === 1 ? "" : "s"}`}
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

      {visible.length === 0 ? (
        <p className="py-8 text-center text-[13px] text-muted-foreground">
          {filter === "pending" ? "No te debe nada 🎉" : "Todavía no le cobraste ninguno"}
        </p>
      ) : (
        <div className="overflow-hidden rounded-[20px] border border-border bg-card [&>*:not(:last-child)]:border-b [&>*:not(:last-child)]:border-border">
          {visible.map((c) => (
            <CreditRow
              key={c.id}
              credit={c}
              overdue={!c.collected && c.month < currentMonth}
              onEdit={() => setEditing({ credit: c })}
            />
          ))}
        </div>
      )}

      <CreditSheet
        key={editing ? (editing.credit?.id ?? "new") : "none"}
        editing={editing}
        debtors={debtors}
        defaultDebtor={debtor}
        currentMonth={currentMonth}
        onClose={() => setEditing(null)}
        // Si le cambiaron el nombre, el crédito pasa a otra persona: vamos ahí.
        onSaved={(saved) => {
          if (saved.trim() !== debtor) router.replace(personHref(saved));
        }}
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
  defaultDebtor,
  currentMonth,
  onClose,
  onSaved,
}: {
  editing: Editing;
  debtors: string[];
  /** Persona precargada al crear (desde su detalle). */
  defaultDebtor?: string;
  currentMonth: string;
  onClose: () => void;
  /** Después de guardar (no al borrar), con el nombre guardado. */
  onSaved?: (debtor: string) => void;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const credit = editing?.credit ?? null;
  const [form, setForm] = useState<CreditInput>({
    debtor: credit?.debtor ?? defaultDebtor ?? "",
    description: credit?.description ?? "",
    amount: credit ? Number(credit.amount) : 0,
    currency: credit?.currency ?? "ARS",
    month: credit?.month ?? currentMonth,
    installments: 1,
  });
  const set = (patch: Partial<CreditInput>) => setForm((f) => ({ ...f, ...patch }));

  function run(action: () => Promise<{ success: boolean; error?: string }>, after?: () => void) {
    startTransition(async () => {
      const r = await action();
      if (!r.success) {
        toast.error(r.error ?? "No se pudo guardar");
        return;
      }
      setConfirmDelete(false);
      onClose();
      router.refresh();
      after?.();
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

            {/* Selectores propios en vez de <input type="month"/"number">: en
                iPhone el de mes nativo es más ancho y se montaba sobre Cuotas. */}
            <div className={cn("grid gap-2", credit ? "grid-cols-1" : "grid-cols-2")}>
              <div className="min-w-0 space-y-1.5">
                <Label>{n > 1 ? "Primera cuota" : "Mes de cobro"}</Label>
                <Stepper
                  value={monthName(form.month)}
                  onPrev={() => set({ month: shiftMonthKey(form.month, -1) })}
                  onNext={() => set({ month: shiftMonthKey(form.month, 1) })}
                  prevLabel="Mes anterior"
                  nextLabel="Mes siguiente"
                />
              </div>
              {!credit && (
                <div className="min-w-0 space-y-1.5">
                  <Label>Cuotas</Label>
                  <Stepper
                    value={String(n)}
                    onPrev={() => set({ installments: Math.max(1, n - 1) })}
                    onNext={() => set({ installments: Math.min(60, n + 1) })}
                    prevDisabled={n <= 1}
                    nextDisabled={n >= 60}
                    prevLabel="Menos cuotas"
                    nextLabel="Más cuotas"
                    numeric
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
                run(
                  () => (credit ? updateCredit(credit.id, form) : createCredit(form)),
                  () => onSaved?.(form.debtor)
                )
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

/** Valor con botones a los costados: ‹ Dic 2026 › o − 3 +. */
function Stepper({
  value,
  onPrev,
  onNext,
  prevDisabled,
  nextDisabled,
  prevLabel,
  nextLabel,
  numeric,
}: {
  value: string;
  onPrev: () => void;
  onNext: () => void;
  prevDisabled?: boolean;
  nextDisabled?: boolean;
  prevLabel: string;
  nextLabel: string;
  /** − / + en vez de flechas. */
  numeric?: boolean;
}) {
  const btn =
    "flex h-full w-9 flex-shrink-0 items-center justify-center text-muted-foreground transition-colors hover:text-foreground active:scale-90 disabled:opacity-30";
  return (
    <div className="flex h-10 w-full items-center rounded-lg border border-input dark:bg-input/30">
      <button type="button" aria-label={prevLabel} onClick={onPrev} disabled={prevDisabled} className={btn}>
        {numeric ? <Minus className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
      </button>
      <span className="min-w-0 flex-1 truncate text-center text-[14px] font-semibold tabular-nums text-foreground">
        {value}
      </span>
      <button type="button" aria-label={nextLabel} onClick={onNext} disabled={nextDisabled} className={btn}>
        {numeric ? <Plus className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
      </button>
    </div>
  );
}
