"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import Link from "next/link";
import { Check, ChevronDown, ChevronLeft, ChevronRight, Loader2, Minus, Plus, Repeat, Trash2 } from "lucide-react";
import {
  createCredit,
  deleteCredit,
  setCreditCollected,
  setCreditMonthCollected,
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
import type { CreditOccurrence } from "@/lib/credits/expand";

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

const occArs = (o: CreditOccurrence, rate: number | null) =>
  toArsAmount(Number(o.credit.amount), o.credit.currency, rate);

function groupByPerson(occurrences: CreditOccurrence[], rate: number | null): Person[] {
  const map = new Map<string, Person>();
  for (const o of occurrences) {
    const debtor = o.credit.debtor.trim();
    const p = map.get(debtor) ?? { debtor, pending: 0, pendingCount: 0, nextMonth: null };
    if (!o.collected) {
      p.pending += occArs(o, rate);
      p.pendingCount += 1;
      if (!p.nextMonth || o.month < p.nextMonth) p.nextMonth = o.month;
    }
    map.set(debtor, p);
  }
  return [...map.values()].sort(
    (a, b) => b.pending - a.pending || a.debtor.localeCompare(b.debtor)
  );
}

interface CreditsPeopleViewProps {
  /** Cobros por mes (los mensuales, desplegados también hacia adelante). */
  occurrences: CreditOccurrence[];
  /** TC general, para sumar los créditos en USD. */
  rate: number | null;
  currentMonth: string;
  /** Mes que se muestra al entrar (?m= o el actual). */
  initialMonth: string;
}

/**
 * Pantalla principal: un mes a la vez (con flechas para cambiar de período)
 * con quién te debe ese mes y cada cobro para marcar; abajo, todas las
 * personas con lo que te deben en total.
 */
export function CreditsPeopleView({
  occurrences,
  rate,
  currentMonth,
  initialMonth,
}: CreditsPeopleViewProps) {
  const router = useRouter();
  const [editing, setEditing] = useState<Editing>(null);
  const [month, setMonth] = useState(initialMonth);
  // Personas desplegadas en la vista del mes (todas cerradas al entrar).
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const toggle = (debtor: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(debtor)) next.delete(debtor);
      else next.add(debtor);
      return next;
    });

  function goTo(delta: number) {
    const next = shiftMonthKey(month, delta);
    setMonth(next);
    // La URL refleja el mes (para volver o recargar) sin navegar.
    window.history.replaceState(null, "", `/creditos?m=${next}`);
  }

  // Del mes elegido, agrupado por persona.
  const monthOcc = occurrences.filter((o) => o.month === month);
  const monthGroups = [
    ...monthOcc
      .reduce((map, o) => {
        const debtor = o.credit.debtor.trim();
        const g = map.get(debtor) ?? { debtor, total: 0, items: [] as CreditOccurrence[] };
        g.total += occArs(o, rate);
        g.items.push(o);
        return map.set(debtor, g);
      }, new Map<string, { debtor: string; total: number; items: CreditOccurrence[] }>())
      .values(),
  ].sort((x, y) => y.total - x.total);
  const monthPending = monthOcc.filter((o) => !o.collected).reduce((s, o) => s + occArs(o, rate), 0);
  const monthCollected = monthOcc.filter((o) => o.collected).reduce((s, o) => s + occArs(o, rate), 0);

  // Totales generales: los mensuales sólo cuentan hasta el mes actual (los
  // meses que vienen todavía no se deben).
  const owedSoFar = occurrences.filter((o) => !o.credit.recurring || o.month <= currentMonth);
  const people = groupByPerson(owedSoFar, rate);
  const totalPending = people.reduce((s, p) => s + p.pending, 0);
  const monthLabel = capitalize(formatDate(parseLocalDate(`${month}-01`), "MMMM yyyy"));

  return (
    <>
      {/* Selector de período */}
      <nav className="flex items-center justify-between rounded-full border border-border bg-card px-1.5 py-1.5">
        <button
          type="button"
          aria-label="Mes anterior"
          onClick={() => goTo(-1)}
          className="flex h-9 w-9 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground active:scale-90"
        >
          <ChevronLeft className="h-5 w-5" />
        </button>
        <span className="font-display text-[16px] font-semibold text-foreground">{monthLabel}</span>
        <button
          type="button"
          aria-label="Mes siguiente"
          onClick={() => goTo(1)}
          className="flex h-9 w-9 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground active:scale-90"
        >
          <ChevronRight className="h-5 w-5" />
        </button>
      </nav>

      <section className="glass-card rounded-[20px] px-5 py-[18px]">
        <p className="text-[12px] font-medium text-muted-foreground">A cobrar en {monthLabel}</p>
        <p className="mt-1 font-display text-[30px] font-bold leading-none tracking-tight tabular-nums text-foreground">
          {formatCurrency(monthPending)}
        </p>
        <p className="mt-2 text-[12px] text-muted-foreground">
          Cobrado:{" "}
          <span className="font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
            {formatCurrency(monthCollected)}
          </span>
          {" · "}Te deben en total:{" "}
          <span className="font-semibold tabular-nums text-foreground">
            {formatCurrency(totalPending)}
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

      {/* Quién te debe en este mes, con cada cobro para marcar */}
      {monthGroups.length === 0 ? (
        <p className="py-4 text-center text-[13px] text-muted-foreground">
          Nadie te debe en {monthLabel}
        </p>
      ) : (
        monthGroups.map((g) => (
          // Una tarjeta por persona: nombre y total; el detalle se despliega al tocarla.
          <section key={g.debtor} className="overflow-hidden rounded-[20px] border border-border bg-card">
            <button
              type="button"
              onClick={() => toggle(g.debtor)}
              aria-expanded={open.has(g.debtor)}
              className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/50"
            >
              <Avatar name={g.debtor} />
              <span className="min-w-0 flex-1 break-words text-[15px] font-semibold leading-tight text-foreground">
                {g.debtor}
              </span>
              <span className="flex-shrink-0 text-[15px] font-bold tabular-nums text-foreground">
                {formatCurrency(g.total)}
              </span>
              <ChevronDown
                className={`h-4 w-4 flex-shrink-0 text-muted-foreground/70 transition-transform ${open.has(g.debtor) ? "rotate-180" : ""}`}
              />
            </button>
            {open.has(g.debtor) && (
              <div className="border-t border-border bg-muted/20 [&>*:not(:last-child)]:border-b [&>*:not(:last-child)]:border-border/60">
                {g.items.map((o) => (
                  <CreditRow
                    key={o.key}
                    occ={o}
                    overdue={!o.collected && o.month < currentMonth}
                    onEdit={() => setEditing({ credit: o.credit })}
                    compact
                  />
                ))}
              </div>
            )}
          </section>
        ))
      )}

      {/* Todas las personas */}
      <PeopleSection title="Personas" people={people} currentMonth={currentMonth}>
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

      <CreditSheet
        key={editing ? (editing.credit?.id ?? `new-${month}`) : "none"}
        editing={editing}
        debtors={people.map((p) => p.debtor)}
        currentMonth={month}
        onClose={() => setEditing(null)}
        // Al crear, queda en este mes; si es otra persona nueva igual se ve acá.
        onSaved={() => router.refresh()}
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
              <Avatar name={p.debtor} muted={muted || p.pendingCount === 0} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14px] font-medium text-foreground">
                  {p.debtor}
                </span>
                {/* Sólo se avisa si hay algo vencido o si ya está todo cobrado. */}
                {(overdue || p.pendingCount === 0) && (
                  <span
                    className={cn(
                      "block truncate text-[12px]",
                      overdue ? "font-semibold text-[#FF9F0A]" : "text-muted-foreground"
                    )}
                  >
                    {overdue ? "Tiene cobros vencidos" : "Todo cobrado"}
                  </span>
                )}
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

function Avatar({ name, muted }: { name: string; muted?: boolean }) {
  return (
    <span
      className={cn(
        "flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full font-display text-[15px] font-bold text-white",
        muted && "opacity-50"
      )}
      style={{ background: "linear-gradient(135deg, #FFB020, #E08A00)" }}
    >
      {name.charAt(0).toUpperCase()}
    </span>
  );
}

interface CreditsPersonViewProps {
  debtor: string;
  /** Cobros de esta persona (los mensuales, hasta este mes). */
  occurrences: CreditOccurrence[];
  /** Todos los nombres, para el autocompletado al editar. */
  debtors: string[];
  rate: number | null;
  currentMonth: string;
}

/** Detalle de una persona: sus créditos, cobrar y cargar nuevos. */
export function CreditsPersonView({
  debtor,
  occurrences,
  debtors,
  rate,
  currentMonth,
}: CreditsPersonViewProps) {
  const router = useRouter();
  const [filter, setFilter] = useState<Filter>("pending");
  const [editing, setEditing] = useState<Editing>(null);

  const pending = occurrences.filter((o) => !o.collected);
  const totalPending = pending.reduce((s, o) => s + occArs(o, rate), 0);
  // Cobrados: los más recientes primero.
  const visible =
    filter === "pending"
      ? pending
      : occurrences.filter((o) => o.collected).reverse();
  // Créditos mensuales activos de esta persona.
  const monthly = [
    ...new Map(
      occurrences.filter((o) => o.credit.recurring).map((o) => [o.credit.id, o.credit])
    ).values(),
  ];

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

      {monthly.length > 0 && (
        <section className="space-y-2">
          <h2 className="px-1 text-[11px] font-bold uppercase tracking-[0.16em] text-muted-foreground">
            Todos los meses
          </h2>
          <div className="overflow-hidden rounded-[20px] border border-border bg-card [&>*:not(:last-child)]:border-b [&>*:not(:last-child)]:border-border">
            {monthly.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setEditing({ credit: c })}
                className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/50"
              >
                <Repeat className="h-4 w-4 flex-shrink-0 text-primary" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px] font-medium text-foreground">
                    {c.description || "Mensual"}
                  </span>
                  <span className="block truncate text-[12px] text-muted-foreground">
                    Desde {monthName(c.month)}
                    {c.end_month ? ` hasta ${monthName(c.end_month)}` : " · sin fin"}
                  </span>
                </span>
                <span className="flex-shrink-0 text-[14px] font-semibold tabular-nums text-foreground">
                  {formatCurrency(Number(c.amount), c.currency)}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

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
          {visible.map((o) => (
            <CreditRow
              key={o.key}
              occ={o}
              overdue={!o.collected && o.month < currentMonth}
              onEdit={() => setEditing({ credit: o.credit })}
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
  occ,
  overdue,
  onEdit,
  compact,
}: {
  occ: CreditOccurrence;
  overdue: boolean;
  onEdit: () => void;
  /** Detalle chico dentro de la tarjeta de una persona: sin el mes (ya
   *  está arriba), sólo "cobrado el…" o "vencido" si corresponde. */
  compact?: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const c = occ.credit;

  function toggle() {
    startTransition(async () => {
      // Mensual: se marca ese mes; único / cuota: el crédito.
      const r = c.recurring
        ? await setCreditMonthCollected(c.id, occ.month, !occ.collected)
        : await setCreditCollected(c.id, !occ.collected);
      if (!r.success) toast.error(r.error);
      else router.refresh();
    });
  }

  const detail = [
    c.description,
    c.installments ? `Cuota ${c.installment}/${c.installments}` : null,
    c.recurring ? "Mensual" : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const note = compact
    ? occ.collected && occ.collectedDate
      ? `Cobrado el ${formatDate(parseLocalDate(occ.collectedDate), "dd/MM")}`
      : overdue
        ? "Vencido"
        : null
    : occ.collected && occ.collectedDate
      ? `${monthName(occ.month)} · cobrado el ${formatDate(parseLocalDate(occ.collectedDate), "dd/MM/yyyy")}`
      : `${overdue ? "Vencido · " : ""}${monthName(occ.month)}`;

  return (
    <div className={cn("flex items-center gap-3 pr-4", compact ? "pl-4" : "pl-3")}>
      <button
        type="button"
        onClick={toggle}
        disabled={pending}
        aria-label={occ.collected ? "Marcar como pendiente" : "Marcar como cobrado"}
        className={cn(
          "flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full border-2 transition-colors",
          occ.collected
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
      <button
        type="button"
        onClick={onEdit}
        className={cn("flex min-w-0 flex-1 items-center gap-2 text-left", compact ? "py-2.5" : "py-3")}
      >
        <span className="min-w-0 flex-1">
          <span
            className={cn(
              "block truncate text-foreground",
              compact ? "text-[13px]" : "text-[14px] font-medium"
            )}
          >
            {detail || "Préstamo"}
          </span>
          {note && (
            <span
              className={cn(
                "block truncate text-[11.5px]",
                overdue ? "font-semibold text-[#FF9F0A]" : "text-muted-foreground"
              )}
            >
              {note}
            </span>
          )}
        </span>
        <span
          className={cn(
            "flex-shrink-0 tabular-nums",
            compact ? "text-[13px] font-medium" : "text-[14px] font-semibold",
            occ.collected ? "text-muted-foreground line-through" : "text-foreground"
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
    endMonth: credit?.end_month ?? null,
  });
  const set = (patch: Partial<CreditInput>) => setForm((f) => ({ ...f, ...patch }));
  // Cómo se cobra (sólo al crear): una vez, en cuotas o todos los meses.
  const [mode, setMode] = useState<"once" | "installments" | "monthly">("once");
  const monthly = credit ? credit.recurring : mode === "monthly";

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

  const n = mode === "installments" ? (form.installments ?? 2) : 1;
  const payload: CreditInput = { ...form, installments: n, recurring: !credit && monthly };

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
              <Label>{n > 1 ? "Monto de cada cuota" : monthly ? "Monto por mes" : "Monto"}</Label>
              <AmountInput
                value={form.amount}
                onChange={(v) => set({ amount: v ?? 0 })}
                prefix={form.currency === "USD" ? "u$s" : "$"}
                size="lg"
              />
            </div>

            {!credit && (
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    ["once", "Una vez"],
                    ["installments", "En cuotas"],
                    ["monthly", "Todos los meses"],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    className={cn(fieldOption(mode === value), "px-1 text-center text-[12px]")}
                    onClick={() => {
                      setMode(value);
                      if (value === "installments" && (form.installments ?? 1) < 2) set({ installments: 2 });
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}

            {/* Selectores propios en vez de <input type="month"/"number">: en
                iPhone el de mes nativo es más ancho y se montaba sobre Cuotas. */}
            <div className={cn("grid gap-2", mode === "installments" && !credit ? "grid-cols-2" : "grid-cols-1")}>
              <div className="min-w-0 space-y-1.5">
                <Label>{monthly ? "Desde" : n > 1 ? "Primera cuota" : "Mes de cobro"}</Label>
                <Stepper
                  value={monthName(form.month)}
                  onPrev={() => set({ month: shiftMonthKey(form.month, -1) })}
                  onNext={() => set({ month: shiftMonthKey(form.month, 1) })}
                  prevLabel="Mes anterior"
                  nextLabel="Mes siguiente"
                />
              </div>
              {!credit && mode === "installments" && (
                <div className="min-w-0 space-y-1.5">
                  <Label>Cuotas</Label>
                  <Stepper
                    value={String(n)}
                    onPrev={() => set({ installments: Math.max(2, n - 1) })}
                    onNext={() => set({ installments: Math.min(60, n + 1) })}
                    prevDisabled={n <= 2}
                    nextDisabled={n >= 60}
                    prevLabel="Menos cuotas"
                    nextLabel="Más cuotas"
                    numeric
                  />
                </div>
              )}
            </div>

            {/* Mensual existente: hasta cuándo se repite. */}
            {credit?.recurring && (
              <div className="space-y-1.5">
                <Label>Hasta</Label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    className={cn(fieldOption(form.endMonth == null), "text-center")}
                    onClick={() => set({ endMonth: null })}
                  >
                    Sin fin
                  </button>
                  <button
                    type="button"
                    className={cn(fieldOption(form.endMonth != null), "text-center")}
                    onClick={() => set({ endMonth: form.endMonth ?? (currentMonth < form.month ? form.month : currentMonth) })}
                  >
                    Hasta un mes
                  </button>
                </div>
                {form.endMonth != null && (
                  <Stepper
                    value={monthName(form.endMonth)}
                    onPrev={() => set({ endMonth: shiftMonthKey(form.endMonth!, -1) })}
                    onNext={() => set({ endMonth: shiftMonthKey(form.endMonth!, 1) })}
                    prevDisabled={form.endMonth <= form.month}
                    prevLabel="Mes anterior"
                    nextLabel="Mes siguiente"
                  />
                )}
              </div>
            )}

            {monthly && !credit && (
              <p className="text-[12px] text-muted-foreground">
                Se repite todos los meses y cada mes lo marcás como cobrado. Podés ponerle un
                último mes cuando quieras.
              </p>
            )}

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
                  () => (credit ? updateCredit(credit.id, payload) : createCredit(payload)),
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
        description={
          credit?.recurring
            ? `${credit.debtor}: se borra el crédito mensual con todos sus meses, también los cobrados. Si sólo dejó de pagarte, mejor ponele un último mes.`
            : `${credit?.debtor ?? ""}: ${credit ? formatCurrency(Number(credit.amount), credit.currency) : ""}`
        }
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
