"use client";

import { createContext, useContext, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import Link from "next/link";
import { Check, ChevronDown, ChevronLeft, ChevronRight, Link2, Loader2, Minus, Pencil, Plus, Repeat, Trash2 } from "lucide-react";
import {
  createCredit,
  createCredits,
  deleteCredit,
  setCreditCollected,
  setCreditMonthCollected,
  updateCredit,
  updateCreditGroup,
  updateCreditPerson,
  type CreditInput,
} from "@/actions/credits";
import { AmountInput } from "@/components/expenses/amount-input";
import { useFundPicker } from "@/components/budget/fund-picker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { TypeSwitch } from "@/components/shared/type-switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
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
import { splitInstallments, validateCreditInput } from "@/lib/credits/validate";
import { personKey, splitCreditInput, splitShares, validateSplit, withPendingPerson, type SplitPerson } from "@/lib/credits/split";
import type { TitularCredit } from "@/lib/credits/titular";
import { shiftMonthKey } from "@/lib/vencimientos";
import { parseLocalDate } from "@/lib/periods/calculate";
import { capitalize, cn, formatCurrency, formatDate } from "@/lib/utils";
import type { Credit } from "@/lib/supabase/database.types";
import type { CreditOccurrence } from "@/lib/credits/expand";

type Filter = "pending" | "collected";
/** Opción del desplegable de personas para escribir una nueva. */
const NEW_PERSON = "__nueva_persona__";
/** newPerson: abre el alta escribiendo una persona nueva. */
type Editing = { credit: Credit | null; newPerson?: boolean } | null;

const monthName = (key: string) =>
  capitalize(formatDate(parseLocalDate(`${key}-01`), "MMM yyyy")).replace(".", "");

/** Créditos (plata que te deben) o deudas (plata que debés): misma pantalla, otros textos. */
export type CreditKind = "credit" | "debt";

const COPY = {
  credit: {
    base: "/creditos",
    hero: "A cobrar en",
    done: "Cobrado",
    doneList: "Cobrados",
    total: "Te deben en total",
    newOne: "Nuevo crédito",
    edit: "Editar crédito",
    nobody: "Nadie te debe en",
    personOverdue: "Tiene cobros vencidos",
    allDone: "Todo cobrado",
    personHero: "Te debe",
    nothingPending: "No te debe nada 🎉",
    noneDone: "Todavía no le cobraste ninguno",
    doneOn: "cobrado el",
    markDone: "Marcar como cobrado",
    sheetDesc: "Plata que te deben. Se suma al presupuesto del mes de cobro.",
    who: "¿Quién te debe?",
    month: "Mes de cobro",
    monthlyHelp:
      "Se repite todos los meses y cada mes lo marcás como cobrado. Podés ponerle un último mes cuando quieras.",
    deleteTitle: "Eliminar crédito",
    deleteMonthly:
      "se borra el crédito mensual con todos sus meses, también los cobrados. Si sólo dejó de pagarte, mejor ponele un último mes.",
    filter: "Filtrar créditos",
    undatedTitle: "Sin fecha de cobro",
    fallback: "Préstamo",
    avatar: "linear-gradient(135deg, #FFB020, #E08A00)",
  },
  debt: {
    base: "/deudas",
    hero: "A pagar en",
    done: "Pagado",
    doneList: "Pagadas",
    total: "Debés en total",
    newOne: "Nueva deuda",
    edit: "Editar deuda",
    nobody: "No le debés a nadie en",
    personOverdue: "Tiene pagos vencidos",
    allDone: "Todo pagado",
    personHero: "Le debés",
    nothingPending: "No le debés nada 🎉",
    noneDone: "Todavía no le pagaste ninguna",
    doneOn: "pagado el",
    markDone: "Marcar como pagado",
    sheetDesc: "Plata que debés. Se resta del presupuesto del mes de pago.",
    who: "¿A quién le debés?",
    month: "Mes de pago",
    monthlyHelp:
      "Se repite todos los meses y cada mes la marcás como pagada. Podés ponerle un último mes cuando quieras.",
    deleteTitle: "Eliminar deuda",
    deleteMonthly:
      "se borra la deuda mensual con todos sus meses, también los pagados. Si ya no le pagás, mejor ponele un último mes.",
    filter: "Filtrar deudas",
    undatedTitle: "Sin fecha de pago",
    fallback: "Deuda",
    avatar: "linear-gradient(135deg, #FF6B6B, #D9363E)",
  },
} as const;

const KindContext = createContext<CreditKind>("credit");
const useKind = () => useContext(KindContext);

/** Los otros titulares: se pueden elegir como persona (quedan enlazados). */
export type OtherTitular = { id: string; name: string };
const TitularesContext = createContext<OtherTitular[]>([]);
const TITULAR = "__titular__:";
const useCopy = () => COPY[useKind()];

/** Link al detalle de una persona. */
export const personHref = (debtor: string, kind: CreditKind = "credit") =>
  `${COPY[kind].base}/${encodeURIComponent(debtor.trim())}`;

/** ¿Es otro titular? (algún crédito suyo está enlazado). */
const isTitular = (occurrences: CreditOccurrence[]) =>
  occurrences.some((o) => (o.credit as TitularCredit).linked);

/** "(Titular)" al lado del nombre. */
function TitularTag() {
  return <span className="font-normal text-muted-foreground"> (Titular)</span>;
}

interface Person {
  debtor: string;
  /** Es otro titular. */
  titular: boolean;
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
    const p = map.get(debtor) ?? { debtor, titular: false, pending: 0, pendingCount: 0, nextMonth: null };
    if ((o.credit as TitularCredit).linked) p.titular = true;
    if (!o.collected) {
      p.pending += occArs(o, rate);
      p.pendingCount += 1;
      if (!o.undated && (!p.nextMonth || o.month < p.nextMonth)) p.nextMonth = o.month;
    }
    map.set(debtor, p);
  }
  return [...map.values()].sort(
    (a, b) => b.pending - a.pending || a.debtor.localeCompare(b.debtor)
  );
}

interface MonthGroup {
  /** "YYYY-MM", o "undated" para los sin fecha. */
  key: string;
  label: string;
  /** En pesos (USD × TC). */
  total: number;
  items: CreditOccurrence[];
  overdue: (currentMonth: string) => boolean;
}

/**
 * Cobros agrupados por mes, en el orden en que vienen (los sin fecha al
 * final), con el total de cada mes.
 */
function groupByMonth(occurrences: CreditOccurrence[], rate: number | null): MonthGroup[] {
  const map = new Map<string, MonthGroup>();
  for (const o of occurrences) {
    const key = o.undated ? "undated" : o.month;
    const g = map.get(key) ?? {
      key,
      label: o.undated ? "Sin fecha" : capitalize(formatDate(parseLocalDate(`${o.month}-01`), "MMMM yyyy")),
      total: 0,
      items: [],
      overdue: (current: string) => key !== "undated" && key < current,
    };
    g.total += occArs(o, rate);
    g.items.push(o);
    map.set(key, g);
  }
  const groups = [...map.values()];
  return [...groups.filter((g) => g.key !== "undated"), ...groups.filter((g) => g.key === "undated")];
}

interface CreditsPeopleViewProps {
  /** Cobros por mes (los mensuales, desplegados también hacia adelante). */
  occurrences: CreditOccurrence[];
  /** TC general, para sumar los créditos en USD. */
  rate: number | null;
  currentMonth: string;
  /** Mes que se muestra al entrar (?m= o el actual). */
  initialMonth: string;
  /** Todas las personas (de créditos y deudas), para el alta. */
  debtors?: string[];
  kind?: CreditKind;
  otherTitulares?: OtherTitular[];
}

/**
 * Pantalla principal: un mes a la vez (con flechas para cambiar de período)
 * con quién te debe ese mes y cada cobro para marcar; abajo, todas las
 * personas con lo que te deben en total.
 */
export function CreditsPeopleView({ kind = "credit", otherTitulares = [], ...props }: CreditsPeopleViewProps) {
  return (
    <KindContext.Provider value={kind}>
      <TitularesContext.Provider value={otherTitulares}>
        <PeopleView {...props} />
      </TitularesContext.Provider>
    </KindContext.Provider>
  );
}

function PeopleView({
  occurrences,
  rate,
  currentMonth,
  initialMonth,
  debtors = [],
}: Omit<CreditsPeopleViewProps, "kind" | "otherTitulares">) {
  const copy = useCopy();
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
    window.history.replaceState(null, "", `${copy.base}?m=${next}`);
  }

  // Agrupado por persona, con el total en pesos.
  const byPerson = (list: CreditOccurrence[]) =>
    [
      ...list
        .reduce((map, o) => {
          const debtor = o.credit.debtor.trim();
          const g = map.get(debtor) ?? { debtor, total: 0, items: [] as CreditOccurrence[] };
          g.total += occArs(o, rate);
          g.items.push(o);
          return map.set(debtor, g);
        }, new Map<string, { debtor: string; total: number; items: CreditOccurrence[] }>())
        .values(),
    ].sort((x, y) => y.total - x.total);
  // Del mes elegido (las sin fecha no caen en ningún mes).
  const monthOcc = occurrences.filter((o) => o.month === month && !o.undated);
  const monthGroups = byPerson(monthOcc);
  // Sin fecha y todavía pendientes: van en su propio sector.
  const undatedGroups = byPerson(occurrences.filter((o) => o.undated && !o.collected));

  // Tarjeta de una persona: nombre y total; el detalle se despliega al tocarla.
  const personCard = (
    g: { debtor: string; total: number; items: CreditOccurrence[] },
    section: string
  ) => {
    const id = `${section}:${g.debtor}`;
    return (
      <section key={id} className="overflow-hidden rounded-[20px] border border-border bg-card">
        <button
          type="button"
          onClick={() => toggle(id)}
          aria-expanded={open.has(id)}
          className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/50"
        >
          <Avatar name={g.debtor} />
          <span className="min-w-0 flex-1 break-words text-[15px] font-semibold leading-tight text-foreground">
            {g.debtor}
            {isTitular(g.items) && <TitularTag />}
          </span>
          <span className="flex-shrink-0 text-[15px] font-bold tabular-nums text-foreground">
            {formatCurrency(g.total)}
          </span>
          <ChevronDown
            className={`h-4 w-4 flex-shrink-0 text-muted-foreground/70 transition-transform ${open.has(id) ? "rotate-180" : ""}`}
          />
        </button>
        {open.has(id) && (
          <div className="border-t border-border bg-muted/20 [&>*:not(:last-child)]:border-b [&>*:not(:last-child)]:border-border/60">
            {g.items.map((o) => (
              <CreditRow
                key={o.key}
                occ={o}
                overdue={!o.collected && !o.undated && o.month < currentMonth}
                onEdit={() => setEditing({ credit: o.credit })}
                compact
              />
            ))}
          </div>
        )}
      </section>
    );
  };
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
        <p className="text-[12px] font-medium text-muted-foreground">{copy.hero} {monthLabel}</p>
        <p className="mt-1 font-display text-[30px] font-bold leading-none tracking-tight tabular-nums text-foreground">
          {formatCurrency(monthPending)}
        </p>
        <p className="mt-2 text-[12px] text-muted-foreground">
          {copy.done}:{" "}
          <span className="font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
            {formatCurrency(monthCollected)}
          </span>
          {" · "}{copy.total}:{" "}
          <span className="font-semibold tabular-nums text-foreground">
            {formatCurrency(totalPending)}
          </span>
        </p>
        <Button
          className="btn-glass-primary mt-4 h-10 w-full"
          onClick={() => setEditing({ credit: null })}
        >
          <Plus className="h-4 w-4" />
          {copy.newOne}
        </Button>
      </section>

      {/* Quién te debe en este mes, con cada cobro para marcar */}
      {monthGroups.length === 0 ? (
        <p className="py-4 text-center text-[13px] text-muted-foreground">
          {copy.nobody} {monthLabel}
        </p>
      ) : (
        monthGroups.map((g) => personCard(g, "month"))
      )}

      {/* Sin fecha establecida: fuera de los meses y del presupuesto. */}
      {undatedGroups.length > 0 && (
        <section className="space-y-2">
          <h2 className="px-1 text-[11px] font-bold uppercase tracking-[0.16em] text-muted-foreground">
            {copy.undatedTitle}
          </h2>
          {undatedGroups.map((g) => personCard(g, "undated"))}
        </section>
      )}

      {/* Todas las personas */}
      <PeopleSection title="Personas" people={people} currentMonth={currentMonth}>
        <button
          type="button"
          onClick={() => setEditing({ credit: null, newPerson: true })}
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
        debtors={[...people.map((p) => p.debtor), ...debtors]}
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
  const kind = useKind();
  const copy = COPY[kind];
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
              href={personHref(p.debtor, kind)}
              className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/50 active:bg-muted/80"
            >
              <Avatar name={p.debtor} muted={muted || p.pendingCount === 0} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14px] font-medium text-foreground">
                  {p.debtor}
                  {p.titular && <TitularTag />}
                </span>
                {/* Sólo se avisa si hay algo vencido o si ya está todo cobrado. */}
                {(overdue || p.pendingCount === 0) && (
                  <span
                    className={cn(
                      "block truncate text-[12px]",
                      overdue ? "font-semibold text-[#FF9F0A]" : "text-muted-foreground"
                    )}
                  >
                    {overdue ? copy.personOverdue : copy.allDone}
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
  const copy = useCopy();
  return (
    <span
      className={cn(
        "flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full font-display text-[15px] font-bold text-white",
        muted && "opacity-50"
      )}
      style={{ background: copy.avatar }}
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
  kind?: CreditKind;
  otherTitulares?: OtherTitular[];
}

/** Detalle de una persona: sus créditos, cobrar y cargar nuevos. */
export function CreditsPersonView({ kind = "credit", otherTitulares = [], ...props }: CreditsPersonViewProps) {
  return (
    <KindContext.Provider value={kind}>
      <TitularesContext.Provider value={otherTitulares}>
        <PersonView {...props} />
      </TitularesContext.Provider>
    </KindContext.Provider>
  );
}

function PersonView({
  debtor,
  occurrences,
  debtors,
  rate,
  currentMonth,
}: Omit<CreditsPersonViewProps, "kind" | "otherTitulares">) {
  const kind = useKind();
  const copy = COPY[kind];
  const router = useRouter();
  const [filter, setFilter] = useState<Filter>("pending");
  const [editing, setEditing] = useState<Editing>(null);
  const [editingPerson, setEditingPerson] = useState(false);
  // Si todo lo cargó otro titular, la persona ES ese titular: no se edita acá.
  const canEditPerson =
    occurrences.length === 0 || occurrences.some((o) => !(o.credit as TitularCredit).mirror);
  const linkedTitular = isTitular(occurrences);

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
        <p className="text-[12px] font-medium text-muted-foreground">{copy.personHero}</p>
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
          {copy.newOne}
        </Button>
        {canEditPerson && (
          <Button
            variant="ghost"
            className="mt-1 h-9 w-full text-[13px] text-muted-foreground"
            onClick={() => setEditingPerson(true)}
          >
            <Pencil className="h-3.5 w-3.5" />
            Editar persona
          </Button>
        )}
      </section>

      <PersonSheet
        key={editingPerson ? "open" : "closed"}
        open={editingPerson}
        debtor={debtor}
        linkedTitular={linkedTitular}
        onClose={() => setEditingPerson(false)}
      />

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
          { value: "collected", label: copy.doneList },
        ]}
        value={filter}
        onChange={setFilter}
        aria-label={copy.filter}
      />

      {visible.length === 0 ? (
        <p className="py-8 text-center text-[13px] text-muted-foreground">
          {filter === "pending" ? copy.nothingPending : copy.noneDone}
        </p>
      ) : (
        // Separado por mes, con lo que corresponde a cada uno.
        groupByMonth(visible, rate).map((g) => (
          <section key={g.key} className="space-y-2">
            <div className="flex items-baseline justify-between gap-3 px-1">
              <h2
                className={cn(
                  "text-[11px] font-bold uppercase tracking-[0.16em]",
                  g.overdue(currentMonth) && filter === "pending"
                    ? "text-[#FF9F0A]"
                    : "text-muted-foreground"
                )}
              >
                {g.label}
                {g.overdue(currentMonth) && filter === "pending" ? " · vencido" : ""}
              </h2>
              <span className="text-[13px] font-semibold tabular-nums text-foreground">
                {formatCurrency(g.total)}
              </span>
            </div>
            <div className="overflow-hidden rounded-[20px] border border-border bg-card [&>*:not(:last-child)]:border-b [&>*:not(:last-child)]:border-border">
              {g.items.map((o) => (
                <CreditRow
                  key={o.key}
                  occ={o}
                  overdue={!o.collected && !o.undated && o.month < currentMonth}
                  onEdit={() => setEditing({ credit: o.credit })}
                  compact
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
        defaultDebtor={debtor}
        currentMonth={currentMonth}
        onClose={() => setEditing(null)}
        // Si le cambiaron el nombre, el crédito pasa a otra persona: vamos ahí.
        onSaved={(saved) => {
          if (saved.trim() !== debtor) router.replace(personHref(saved, kind));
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
  const copy = useCopy();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const c = occ.credit;

  const { pick, picker } = useFundPicker();

  async function toggle() {
    // Al cobrar (o pagar una deuda): en qué lugar entró / de cuál salió la
    // plata (opcional). Cerrar = no se marca.
    let fundId: string | null = null;
    if (!occ.collected) {
      const picked = await pick({
        kind: c.kind === "debt" ? "payment" : "income",
        description: `${c.debtor.trim()} · ${formatCurrency(Number(c.amount), c.currency)}`,
      });
      if (picked === undefined) return;
      fundId = picked;
    }
    startTransition(async () => {
      // Mensual: se marca ese mes; único / cuota: el crédito.
      const r = c.recurring
        ? await setCreditMonthCollected(c.id, occ.month, !occ.collected, fundId)
        : await setCreditCollected(c.id, !occ.collected, fundId);
      if (!r.success) toast.error(r.error);
      router.refresh();
    });
  }

  const detail = [
    c.description,
    c.installments ? `Cuota ${c.installment}/${c.installments}` : null,
    c.recurring ? "Mensual" : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const when = occ.undated ? "Sin fecha" : monthName(occ.month);
  const note = compact
    ? occ.collected && occ.collectedDate
      ? `${capitalize(copy.doneOn)} ${formatDate(parseLocalDate(occ.collectedDate), "dd/MM")}`
      : overdue
        ? "Vencido"
        : null
    : occ.collected && occ.collectedDate
      ? `${when} · ${copy.doneOn} ${formatDate(parseLocalDate(occ.collectedDate), "dd/MM/yyyy")}`
      : `${overdue ? "Vencido · " : ""}${when}`;

  return (
    <div className={cn("flex items-center gap-3 pr-4", compact ? "pl-4" : "pl-3")}>
      {picker}
      <button
        type="button"
        onClick={toggle}
        disabled={pending}
        aria-label={occ.collected ? "Marcar como pendiente" : copy.markDone}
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
            {detail || copy.fallback}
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

/** Alta de un crédito o una deuda desde otra pantalla (el presupuesto). */
export function NewCreditSheet({
  kind,
  open,
  debtors,
  month,
  onCreate,
  onClose,
  otherTitulares = [],
}: {
  kind: CreditKind;
  open: boolean;
  otherTitulares?: OtherTitular[];
  /** Personas ya cargadas, para el desplegable. */
  debtors: string[];
  /** Mes en que cae por defecto. */
  month: string;
  /**
   * Alta optimista: se llama con el crédito ya validado, el sheet se cierra
   * al instante y quien lo recibe corre la acción (y revierte si falla).
   */
  onCreate?: (input: CreditInput) => void;
  onClose: () => void;
}) {
  return (
    <KindContext.Provider value={kind}>
      <TitularesContext.Provider value={otherTitulares}>
        <CreditSheet
          key={open ? `new-${kind}-${month}` : "none"}
          editing={open ? { credit: null } : null}
          debtors={debtors}
          currentMonth={month}
          onCreate={onCreate}
          onClose={onClose}
        />
      </TitularesContext.Provider>
    </KindContext.Provider>
  );
}

function CreditSheet({
  editing,
  debtors,
  defaultDebtor,
  currentMonth,
  onCreate,
  onClose,
  onSaved,
}: {
  editing: Editing;
  debtors: string[];
  /** Persona precargada al crear (desde su detalle). */
  defaultDebtor?: string;
  currentMonth: string;
  /** Alta optimista (ver NewCreditSheet). */
  onCreate?: (input: CreditInput) => void;
  onClose: () => void;
  /** Después de guardar (no al borrar), con el nombre guardado. */
  onSaved?: (debtor: string) => void;
}) {
  const kind = useKind();
  const copy = COPY[kind];
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const credit = editing?.credit ?? null;
  const otherTitulares = useContext(TitularesContext);
  // Crédito enlazado con otro titular: la persona no se cambia.
  const linked = (credit as TitularCredit | null)?.linked === true;
  const defaultTitular = credit
    ? undefined
    : otherTitulares.find((t) => t.name === (defaultDebtor ?? "").trim());
  const [form, setForm] = useState<CreditInput>({
    counterpartTitularId: defaultTitular?.id ?? null,
    debtor: credit?.debtor ?? defaultDebtor ?? "",
    description: credit?.description ?? "",
    amount: credit ? Number(credit.amount) : 0,
    currency: credit?.currency ?? "ARS",
    month: credit?.month ?? currentMonth,
    installments: 1,
    endMonth: credit?.end_month ?? null,
  });
  const set = (patch: Partial<CreditInput>) => setForm((f) => ({ ...f, ...patch }));
  // Personas para el desplegable (sin repetir, en orden alfabético).
  // Los titulares van aparte, arriba (si ya hay créditos con ellos, sus
  // nombres no se repiten como persona suelta).
  const titularNames = new Set(otherTitulares.map((t) => t.name));
  const people = [...new Set(debtors.map((d) => d.trim()).filter(Boolean))]
    .filter((p) => credit != null || !titularNames.has(p))
    .sort((a, b) => a.localeCompare(b, "es"));
  // Escribiendo una persona nueva (si todavía no hay ninguna, directamente).
  const [adding, setAdding] = useState(
    !linked &&
      !defaultTitular &&
      (editing?.newPerson === true ||
        (people.length === 0 && otherTitulares.length === 0) ||
        (form.debtor.trim() !== "" && !people.includes(form.debtor.trim())))
  );
  // Cómo se cobra (sólo al crear): una vez, en cuotas, todos los meses o
  // (deudas) sin fecha de pago.
  const [mode, setMode] = useState<"once" | "installments" | "monthly" | "undated">("once");
  const monthly = credit ? credit.recurring : mode === "monthly";
  // Al editar una deuda única se le puede poner o sacar la fecha.
  // También una cuota de una deuda en cuotas sin fecha: se fecha de a una.
  const canToggleDate = kind === "debt" && credit != null && !credit.recurring;
  const [undatedEdit, setUndatedEdit] = useState(credit?.undated === true);
  const undated = credit ? undatedEdit : mode === "undated";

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

  // Editando una cuota: sólo esa o todas las del grupo.
  const isGroup = credit?.group_id != null && (credit.installments ?? 0) > 1;
  const [scope, setScope] = useState<"one" | "all">("one");
  const editAll = isGroup && scope === "all";

  const n = editAll
    ? credit!.installments!
    : mode === "installments"
      ? (form.installments ?? 2)
      : mode === "undated"
        ? (form.installments ?? 1)
        : 1;
  // En cuotas el monto se carga como total y se reparte solo; "Por cuota"
  // queda para cargarlo (o arreglarlo) a mano. Editando todas las cuotas
  // arranca por cuota: el total exacto del grupo no se tiene acá.
  const [amountMode, setAmountMode] = useState<"total" | "each">(credit ? "each" : "total");
  const multi = n > 1 && (!credit || editAll);
  const byTotal = multi && amountMode === "total";
  const amounts = byTotal && form.amount > 0 ? splitInstallments(form.amount, n) : undefined;
  function switchAmountMode(next: "total" | "each") {
    if (next === amountMode) return;
    setAmountMode(next);
    if (form.amount > 0) {
      set({ amount: next === "each" ? Math.round((form.amount / n) * 100) / 100 : form.amount * n });
    }
  }

  const payload: CreditInput = {
    ...form,
    ...(amounts ? { amount: amounts[0], amounts } : {}),
    installments: n,
    recurring: !credit && monthly,
    kind,
    // Sólo se manda si cambia (o es una sin fecha nueva): sin la migración
    // 0021 el resto sigue andando.
    ...(credit
      ? undated !== (credit.undated === true)
        ? { undated }
        : {}
      : undated
        ? { undated: true }
        : {}),
  };

  // Dividir entre varias personas (sólo al crear un crédito): el monto es el
  // total a dividir y se crea un crédito por persona; mi parte no se guarda.
  const canSplit = !credit && kind === "credit" && !linked;
  const [split, setSplit] = useState(false);
  const [splitPeople, setSplitPeople] = useState<SplitPerson[]>([]);
  const [includeMe, setIncludeMe] = useState(true);
  const [newName, setNewName] = useState("");
  const splitting = canSplit && split;
  const samePerson = (a: string, b: string) => personKey(a) === personKey(b);
  const isPicked = (name: string) => splitPeople.some((p) => samePerson(p.debtor, name));
  function switchSplit(next: boolean) {
    if (next === split) return;
    setSplit(next);
    // La persona ya elegida arranca seleccionada.
    if (next && splitPeople.length === 0 && form.debtor.trim()) {
      setSplitPeople([{ debtor: form.debtor.trim(), counterpartTitularId: form.counterpartTitularId ?? null }]);
    }
  }
  function togglePerson(p: SplitPerson) {
    setSplitPeople((prev) =>
      prev.some((x) => samePerson(x.debtor, p.debtor))
        ? prev.filter((x) => !samePerson(x.debtor, p.debtor))
        : [...prev, p]
    );
  }
  // Con el nombre que quedó escrito sin tocar el "+": es lo que se guarda.
  const allSplitPeople = withPendingPerson(splitPeople, newName, people, otherTitulares);
  function addName() {
    const name = newName.trim().replace(/\s+/g, " ");
    if (!name) return;
    if (name.length > 40) {
      toast.error("Nombre: máximo 40 caracteres");
      return;
    }
    if (isPicked(name)) {
      toast.error(`${name} ya está en la lista`);
      return;
    }
    setSplitPeople(allSplitPeople);
    setNewName("");
  }
  // Nombres nuevos agregados al dividir (no están en la lista de personas).
  const extraNames = splitPeople.filter(
    (p) => !p.counterpartTitularId && !people.some((x) => samePerson(x, p.debtor))
  );
  const splitInputs = splitting ? splitCreditInput(payload, allSplitPeople, includeMe) : [];
  const participants = allSplitPeople.length + (includeMe ? 1 : 0);
  // Parte de cada uno del monto cargado (total, por cuota o por mes).
  const shares = splitting && form.amount > 0 && participants >= 2 ? splitShares(form.amount, participants) : [];
  const chip = (on: boolean) =>
    cn(
      "inline-flex max-w-full items-center gap-1 rounded-full border px-3 py-1 text-[13px] font-medium transition-colors",
      on
        ? "border-primary bg-primary text-primary-foreground"
        : "border-border bg-card text-foreground hover:bg-muted/50"
    );

  function save() {
    if (splitting) {
      const invalid = validateSplit(payload, allSplitPeople, includeMe);
      if (invalid) {
        toast.error(invalid);
        return;
      }
      if (onCreate) {
        splitInputs.forEach((input) => onCreate(input));
        onClose();
        return;
      }
      // Desde el detalle de una persona: si estaba incluida, se queda ahí.
      const here = defaultDebtor ? splitInputs.find((i) => samePerson(i.debtor, defaultDebtor)) : undefined;
      run(
        () => createCredits(splitInputs),
        () => onSaved?.(here ? defaultDebtor! : splitInputs[0].debtor)
      );
      return;
    }
    if (!credit && onCreate) {
      // Se valida acá para no cerrar el sheet si falta algo.
      const invalid = validateCreditInput(payload);
      if (invalid) {
        toast.error(invalid);
        return;
      }
      onCreate(payload);
      onClose();
      return;
    }
    run(
      () =>
        credit
          ? editAll
            ? updateCreditGroup(credit.id, payload)
            : updateCredit(credit.id, payload)
          : createCredit(payload),
      () => onSaved?.(form.debtor)
    );
  }

  return (
    <>
      <Sheet open={editing != null && !confirmDelete} onOpenChange={(o) => !o && onClose()}>
        <SheetContent
          side="bottom"
          className="max-h-[92dvh] overflow-y-auto rounded-t-3xl pb-[env(safe-area-inset-bottom)]"
        >
          <SheetHeader>
            <SheetTitle>{credit ? copy.edit : copy.newOne}</SheetTitle>
            <SheetDescription>{copy.sheetDesc}</SheetDescription>
          </SheetHeader>

          <div className="space-y-4 px-4 pb-4">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor={splitting ? "credit-split-name" : "credit-debtor"}>{copy.who}</Label>
                {canSplit && (
                  <PillSwitch
                    options={[
                      [false, "Una persona"],
                      [true, "Dividir"],
                    ]}
                    value={split}
                    onChange={switchSplit}
                  />
                )}
              </div>
              {splitting ? (
                <div className="space-y-2.5">
                  <div className="flex flex-wrap gap-1.5">
                    {otherTitulares.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        aria-pressed={isPicked(t.name)}
                        className={chip(isPicked(t.name))}
                        onClick={() => togglePerson({ debtor: t.name, counterpartTitularId: t.id })}
                      >
                        <Link2 className="h-3.5 w-3.5 flex-shrink-0" />
                        <span className="truncate">{t.name}</span>
                      </button>
                    ))}
                    {[...people, ...extraNames.map((p) => p.debtor)].map((p) => (
                      <button
                        key={p}
                        type="button"
                        aria-pressed={isPicked(p)}
                        className={chip(isPicked(p))}
                        onClick={() => togglePerson({ debtor: p })}
                      >
                        {isPicked(p) && <Check className="h-3.5 w-3.5 flex-shrink-0" />}
                        <span className="truncate">{p}</span>
                      </button>
                    ))}
                  </div>
                  <div className="flex gap-2">
                    <Input
                      id="credit-split-name"
                      value={newName}
                      maxLength={40}
                      placeholder="Agregar otra persona"
                      onChange={(e) => setNewName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          addName();
                        }
                      }}
                      className="h-10"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      aria-label="Agregar persona"
                      className="h-10 w-10 flex-shrink-0"
                      disabled={!newName.trim()}
                      onClick={addName}
                    >
                      <Plus className="h-4 w-4" />
                    </Button>
                  </div>
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={includeMe}
                    onClick={() => setIncludeMe((v) => !v)}
                    className="flex w-full items-start gap-2.5 rounded-md border border-border px-3 py-2 text-left transition-colors hover:bg-muted/50"
                  >
                    <span
                      className={cn(
                        "mt-0.5 flex h-4 w-4 flex-shrink-0 items-center justify-center rounded border",
                        includeMe ? "border-primary bg-primary text-primary-foreground" : "border-muted-foreground/50"
                      )}
                    >
                      {includeMe && <Check className="h-3 w-3" />}
                    </span>
                    <span className="min-w-0">
                      <span className="block text-[14px] font-medium text-foreground">Me incluyo</span>
                      <span className="block text-[12px] text-muted-foreground">
                        Mi parte se descuenta y no se carga como crédito
                      </span>
                    </span>
                  </button>
                </div>
              ) : linked ? (
                <div className="flex h-10 items-center gap-2 rounded-md border border-border bg-muted/40 px-3 text-[14px]">
                  <Link2 className="h-4 w-4 flex-shrink-0 text-primary" />
                  <span className="truncate font-medium text-foreground">
                    {form.debtor}
                    <TitularTag />
                  </span>
                </div>
              ) : adding ? (
                <>
                  <Input
                    id="credit-debtor"
                    value={form.debtor}
                    maxLength={40}
                    placeholder="Nombre de la persona"
                    autoFocus={people.length > 0}
                    onChange={(e) => set({ debtor: e.target.value })}
                    className="h-10"
                  />
                  {people.length > 0 && (
                    <button
                      type="button"
                      className="text-[12px] font-medium text-primary"
                      onClick={() => {
                        setAdding(false);
                        set({
                          debtor: people.includes(credit?.debtor.trim() ?? "") ? credit!.debtor.trim() : "",
                          counterpartTitularId: null,
                        });
                      }}
                    >
                      Elegir de la lista
                    </button>
                  )}
                </>
              ) : (
                <Select
                  value={
                    form.counterpartTitularId
                      ? TITULAR + form.counterpartTitularId
                      : form.debtor.trim() || null
                  }
                  onValueChange={(v) => {
                    if (v === NEW_PERSON) {
                      setAdding(true);
                      set({ debtor: "", counterpartTitularId: null });
                    } else if (typeof v === "string" && v.startsWith(TITULAR)) {
                      const t = otherTitulares.find((x) => TITULAR + x.id === v);
                      if (t) set({ debtor: t.name, counterpartTitularId: t.id });
                    } else if (typeof v === "string") set({ debtor: v, counterpartTitularId: null });
                  }}
                >
                  <SelectTrigger id="credit-debtor" className="h-10 w-full text-[14px]">
                    <SelectValue placeholder="Elegí una persona">
                      {form.debtor.trim() || undefined}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {/* Al crear: otro titular queda enlazado (lo ve al revés). */}
                    {!credit &&
                      otherTitulares.map((t) => (
                        <SelectItem key={t.id} value={TITULAR + t.id}>
                          <Link2 className="h-4 w-4 text-primary" />
                          {t.name}
                          <span className="text-[11px] text-muted-foreground">titular</span>
                        </SelectItem>
                      ))}
                    {!credit && otherTitulares.length > 0 && people.length > 0 && <SelectSeparator />}
                    {people.map((p) => (
                      <SelectItem key={p} value={p}>
                        {p}
                      </SelectItem>
                    ))}
                    <SelectSeparator />
                    <SelectItem value={NEW_PERSON} className="font-medium text-primary">
                      <Plus className="h-4 w-4" />
                      Agregar persona
                    </SelectItem>
                  </SelectContent>
                </Select>
              )}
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

            {isGroup && (
              <div className="space-y-1.5">
                <Label>Cambiar</Label>
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      ["one", `Sólo la cuota ${credit!.installment}`],
                      ["all", `Las ${credit!.installments} cuotas`],
                    ] as const
                  ).map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      className={cn(fieldOption(scope === value), "text-center")}
                      onClick={() => {
                        setScope(value);
                        // Vuelve al monto de esta cuota, por cuota.
                        setAmountMode("each");
                        set({ amount: Number(credit!.amount) });
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <Label>
                  {multi
                    ? byTotal
                      ? "Monto total"
                      : "Monto de cada cuota"
                    : n > 1 || isGroup
                      ? "Monto de esta cuota"
                      : monthly
                        ? "Monto por mes"
                        : splitting
                          ? "Monto total"
                          : "Monto"}
                  {splitting ? " a dividir" : ""}
                </Label>
                {multi && (
                  <PillSwitch
                    options={[
                      ["total", "Total"],
                      ["each", "Por cuota"],
                    ]}
                    value={amountMode}
                    onChange={switchAmountMode}
                  />
                )}
              </div>
              <AmountInput
                value={form.amount}
                onChange={(v) => set({ amount: v ?? 0 })}
                prefix={form.currency === "USD" ? "u$s" : "$"}
                size="lg"
              />
            </div>

            {!credit && (
              <div className={cn("grid gap-2", kind === "debt" ? "grid-cols-2" : "grid-cols-3")}>
                {(
                  [
                    ["once", "Una vez"],
                    ["installments", "En cuotas"],
                    ["monthly", "Todos los meses"],
                    ...(kind === "debt" ? ([["undated", "Sin fecha"]] as const) : []),
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    className={cn(fieldOption(mode === value), "px-1 text-center text-[12px]")}
                    onClick={() => {
                      setMode(value);
                      if (value === "installments" && (form.installments ?? 1) < 2) set({ installments: 2 });
                      // Sin fecha arranca en un solo pago.
                      if (value === "undated") set({ installments: 1 });
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}

            {/* La fecha se pone de a una cuota. */}
            {canToggleDate && !editAll && (
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  className={cn(fieldOption(!undated), "text-center")}
                  onClick={() => setUndatedEdit(false)}
                >
                  Con fecha
                </button>
                <button
                  type="button"
                  className={cn(fieldOption(undated), "text-center")}
                  onClick={() => setUndatedEdit(true)}
                >
                  Sin fecha
                </button>
              </div>
            )}

            {!credit && mode === "undated" && (
              <div className="space-y-1.5">
                <Label>Cuotas</Label>
                <Stepper
                  value={n === 1 ? "Un pago" : String(n)}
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

            {undated && (
              <p className="text-[12px] text-muted-foreground">
                {!credit && n > 1
                  ? "Ninguna cuota cae en un mes ni en el presupuesto: quedan en “Sin fecha de pago”. Tocá una cuota para ponerle el mes en que la vas a pagar."
                  : "No cae en ningún mes ni en el presupuesto: queda en “Sin fecha de pago” hasta que la marques como pagada o le pongas una fecha."}
              </p>
            )}

            {/* Selectores propios en vez de <input type="month"/"number">: en
                iPhone el de mes nativo es más ancho y se montaba sobre Cuotas. */}
            {!undated && (
              <div className={cn("grid gap-2", mode === "installments" && !credit ? "grid-cols-2" : "grid-cols-1")}>
                <div className="min-w-0 space-y-1.5">
                  <Label>
                    {monthly
                      ? "Desde"
                      : isGroup
                        ? "Mes de esta cuota"
                        : n > 1
                          ? "Primera cuota"
                          : copy.month}
                  </Label>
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
            )}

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
                {copy.monthlyHelp}
              </p>
            )}

            {shares.length > 0 && (
              <p className="text-[12px] text-muted-foreground">
                Entre {participants}
                {includeMe ? " (vos incluido)" : ""}:{" "}
                <span className="font-semibold text-foreground">
                  {allSplitPeople.length === 1 ? "te debe" : "cada uno te debe"} {formatCurrency(shares[0], form.currency)}
                  {byTotal ? ` en ${n} cuotas` : multi ? " por cuota" : monthly ? " por mes" : ""}
                </span>
                {!includeMe && shares[0] !== shares[shares.length - 1]
                  ? ` (${allSplitPeople[allSplitPeople.length - 1].debtor.trim()}: ${formatCurrency(shares[shares.length - 1], form.currency)})`
                  : ""}
                .
                {includeMe ? ` Tu parte (${formatCurrency(shares[shares.length - 1], form.currency)}) no se cuenta.` : ""}
              </p>
            )}
            {multi && form.amount > 0 && !splitting && (
              <p className="text-[12px] text-muted-foreground">
                {amounts ? (
                  <>
                    {amounts[0] === amounts[n - 1] ? (
                      <span className="font-semibold text-foreground">
                        {n} cuotas de {formatCurrency(amounts[0], form.currency)}
                      </span>
                    ) : (
                      <>
                        <span className="font-semibold text-foreground">
                          {n - 1} cuotas de {formatCurrency(amounts[0], form.currency)}
                        </span>{" "}
                        y la última de {formatCurrency(amounts[n - 1], form.currency)}
                      </>
                    )}
                    {editAll ? " (reemplaza el monto de todas)" : ""}
                  </>
                ) : (
                  <>
                    {n} cuotas de {formatCurrency(form.amount, form.currency)} ={" "}
                    <span className="font-semibold text-foreground">
                      {formatCurrency(form.amount * n, form.currency)}
                    </span>
                  </>
                )}
              </p>
            )}
            {editAll && form.month !== credit!.month && (
              <p className="text-[12px] text-muted-foreground">
                Todas las cuotas se corren {Math.abs(monthsBetween(credit!.month, form.month))}{" "}
                {Math.abs(monthsBetween(credit!.month, form.month)) === 1 ? "mes" : "meses"}{" "}
                {monthsBetween(credit!.month, form.month) > 0 ? "para adelante" : "para atrás"}.
              </p>
            )}

            <Button
              className="btn-glass-primary h-10 w-full"
              disabled={pending}
              onClick={save}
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
        title={copy.deleteTitle}
        description={
          credit?.recurring
            ? `${credit.debtor}: ${copy.deleteMonthly}`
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

/** Selector chico tipo pastilla (al lado de un label). */
function PillSwitch<T extends string | boolean>({
  options,
  value,
  onChange,
}: {
  options: readonly (readonly [T, string])[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div className="flex flex-shrink-0 rounded-full bg-muted p-0.5 text-[12px] font-medium">
      {options.map(([v, label]) => (
        <button
          key={String(v)}
          type="button"
          aria-pressed={value === v}
          onClick={() => onChange(v)}
          className={cn(
            "rounded-full px-2.5 py-0.5 transition-colors",
            value === v ? "bg-card text-foreground shadow-sm" : "text-muted-foreground"
          )}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

/** Meses de `from` a `to` (ambos "yyyy-MM"). */
function monthsBetween(from: string, to: string): number {
  const [fy, fm] = from.split("-").map(Number);
  const [ty, tm] = to.split("-").map(Number);
  return (ty - fy) * 12 + (tm - fm);
}

/**
 * Editar una persona: cambiarle el nombre o enlazarla con otro titular. Se
 * aplica a todos sus créditos y deudas del titular activo.
 */
function PersonSheet({
  open,
  debtor,
  linkedTitular,
  onClose,
}: {
  open: boolean;
  debtor: string;
  /** Hoy ya es un titular enlazado. */
  linkedTitular: boolean;
  onClose: () => void;
}) {
  const kind = useKind();
  const router = useRouter();
  const otherTitulares = useContext(TitularesContext);
  const [pending, startTransition] = useTransition();
  const [mode, setMode] = useState<"name" | "titular">(
    linkedTitular && otherTitulares.length > 0 ? "titular" : "name"
  );
  const [name, setName] = useState(debtor);
  const [titularId, setTitularId] = useState<string | null>(
    otherTitulares.find((t) => t.name === debtor)?.id ?? null
  );

  function save() {
    if (mode === "titular" && !titularId) return toast.error("Elegí un titular");
    if (mode === "name" && !name.trim()) return toast.error("Poné un nombre");
    startTransition(async () => {
      const r = await updateCreditPerson(
        debtor,
        mode === "titular" ? { titularId: titularId! } : { name }
      );
      if (!r.success) {
        toast.error(r.error);
        return;
      }
      onClose();
      if (r.name !== debtor) router.replace(personHref(r.name, kind));
      else router.refresh();
    });
  }

  return (
    <Sheet open={open} onOpenChange={(o) => !o && onClose()}>
      <SheetContent
        side="bottom"
        className="max-h-[92dvh] overflow-y-auto rounded-t-3xl pb-[env(safe-area-inset-bottom)]"
      >
        <SheetHeader>
          <SheetTitle>Editar persona</SheetTitle>
          <SheetDescription>Se cambia en todos sus créditos y deudas.</SheetDescription>
        </SheetHeader>

        <div className="space-y-4 px-4 pb-4">
          {otherTitulares.length > 0 && (
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  ["name", "Nombre"],
                  ["titular", "Un titular"],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  className={cn(fieldOption(mode === value), "text-center")}
                  onClick={() => setMode(value)}
                >
                  {label}
                </button>
              ))}
            </div>
          )}

          {mode === "name" ? (
            <div className="space-y-1.5">
              <Label htmlFor="person-name">Nombre</Label>
              <Input
                id="person-name"
                value={name}
                maxLength={40}
                autoFocus
                onChange={(e) => setName(e.target.value)}
                className="h-10"
              />
              <p className="text-[12px] text-muted-foreground">
                {linkedTitular
                  ? "Deja de estar enlazado: el otro titular ya no lo va a ver."
                  : "Si ya existe otra persona con ese nombre, se juntan."}
              </p>
            </div>
          ) : (
            <div className="space-y-1.5">
              <Label>Titular</Label>
              <div className="grid gap-2">
                {otherTitulares.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    className={cn(fieldOption(titularId === t.id), "flex items-center gap-2")}
                    onClick={() => setTitularId(t.id)}
                  >
                    <Link2 className="h-4 w-4 text-primary" />
                    {t.name}
                  </button>
                ))}
              </div>
              <p className="text-[12px] text-muted-foreground">
                Queda enlazado: ese titular lo ve al revés en sus créditos y deudas, y los dos lo
                pueden modificar.
              </p>
            </div>
          )}

          <Button className="btn-glass-primary h-10 w-full" disabled={pending} onClick={save}>
            {pending && <Loader2 className="h-4 w-4 animate-spin" />}
            Guardar
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}

/** Valor con botones a los costados: ‹ Dic 2026 › o − 3 +. */
export function Stepper({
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
