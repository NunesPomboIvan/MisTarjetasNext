"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AppLink as Link } from "@/components/shared/app-link";
import { toast } from "sonner";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  Loader2,
  Plus,
  Trash2,
} from "lucide-react";
import { differenceInCalendarDays } from "date-fns";
import {
  createBill,
  deleteBillOccurrence,
  payBillWithCard,
  setBillAmount,
  setBillPaid,
  updateBill,
  type BillInput,
} from "@/actions/bills";
import { toggleCardPeriodPaid } from "@/actions/cards";
import { toggleInstallmentPaid } from "@/actions/loans";
import { AmountInput } from "@/components/expenses/amount-input";
import { Stepper } from "@/components/credits/credits-view";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DeleteConfirmDialog } from "@/components/shared/delete-confirm-dialog";
import { fieldOption } from "@/components/shared/field-styles";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  billsForMonth,
  type BillExpenseLink,
  type BillOccurrence,
  type BillPaymentRow,
} from "@/lib/bills";
import { shiftMonthKey } from "@/lib/vencimientos";
import type { PeriodDetailCard, PeriodDetailLoan } from "@/lib/vencimientos";
import { parseLocalDate } from "@/lib/periods/calculate";
import { capitalize, cn, formatCurrency, formatDate } from "@/lib/utils";
import { CategorySelect } from "@/components/shared/category-select";
import { useFundPicker } from "@/components/budget/fund-picker";
import type { Bill, CardType, Category, Currency } from "@/lib/supabase/database.types";

export interface MonthDues {
  cards: PeriodDetailCard[];
  loans: PeriodDetailLoan[];
}

interface BillsViewProps {
  bills: Bill[];
  payments: BillPaymentRow[];
  /** "bill_id:month" → consumo de tarjeta que paga ese vencimiento. */
  links: Record<string, BillExpenseLink>;
  /** Tarjetas y cuotas de préstamos de cada mes de la ventana. */
  dues: Record<string, MonthDues>;
  /** Tarjetas para elegir con cuál se paga un servicio. */
  cards: BillCard[];
  /** false si falta la migración 0022 (servicios con tarjeta). */
  canPickCard: boolean;
  categories: Category[];
  /** false si falta la migración 0023 (categorías). */
  canPickCategory: boolean;
  /** Hoy, "YYYY-MM-DD". */
  today: string;
  currentMonth: string;
  initialMonth: string;
  minMonth: string;
  maxMonth: string;
  /** false si falta la migración de servicios. */
  canAdd: boolean;
}

export interface BillCard {
  id: string;
  name: string;
  lastFour: string;
  /** Red (Visa, Mastercard…), para elegirla al pagar un servicio. */
  type?: CardType;
  color?: string | null;
}

/** Un vencimiento del mes, venga de un servicio, una tarjeta o un préstamo. */
interface DueItem {
  key: string;
  kind: "bill" | "card" | "loan";
  name: string;
  detail: string | null;
  dueDateKey: string;
  amount: number | null;
  currency: Currency;
  paid: boolean;
  paidDate: string | null;
  accent?: string;
  /** Tarjetas y préstamos: su pantalla. */
  href?: string;
  bill?: Bill;
  /** Servicios: el del mes que se ve (monto y de dónde sale). */
  occurrence?: BillOccurrence;
  /** fundId: el lugar desde donde se pagó (dinero disponible), si se eligió. */
  toggle?: (paid: boolean, fundId?: string | null) => Promise<{ success: boolean; error?: string }>;
  /** Pagado por un consumo cargado: no se destilda a mano (se avisa por qué). */
  locked?: string;
  /** Servicios: pagarlo con una tarjeta (carga el consumo en ella). */
  payWithCard?: (cardId: string) => Promise<{ success: boolean; error?: string; message?: string }>;
}

type Editing = { bill: Bill | null; occurrence?: BillOccurrence } | null;

/** De dónde sale el monto de un servicio en el mes. */
function amountNote(o: BillOccurrence): string | null {
  if (o.amountSource === "last" && o.amountFromMonth) return `Como en ${monthName(o.amountFromMonth)}`;
  if (o.amountSource === "estimate") return "Estimado";
  return null;
}

/**
 * Cuotas de préstamos del mes: las del mismo prestamista que vencen el mismo
 * día van en una sola fila (Mercado Pago suele tener muchas) y se marcan juntas.
 */
function groupLoans(loans: PeriodDetailLoan[], month: string): DueItem[] {
  const groups = new Map<string, PeriodDetailLoan[]>();
  for (const l of loans) {
    const k = `${l.name.trim().toLowerCase()}:${l.dueDateKey}`;
    groups.set(k, [...(groups.get(k) ?? []), l]);
  }
  return [...groups.values()].map((ls): DueItem => {
    const first = ls[0];
    const single = ls.length === 1;
    return {
      key: `loan:${ls.map((l) => l.installmentId).join(",")}`,
      kind: "loan",
      name: first.name,
      detail: single
        ? `Préstamo · Cuota ${first.installmentNumber}/${first.totalInstallments}`
        : `${ls.length} cuotas de préstamos`,
      dueDateKey: first.dueDateKey,
      amount: ls.reduce((s, l) => s + l.amount, 0),
      currency: "ARS",
      paid: ls.every((l) => l.status === "paid"),
      paidDate: null,
      accent: first.accent,
      href: single ? `/prestamos/${first.loanId}` : `/periodos/${month}`,
      toggle: async (paid, fundId) => {
        const results = await Promise.all(
          ls
            .filter((l) => (l.status === "paid") !== paid)
            .map((l) => toggleInstallmentPaid(l.installmentId, paid, fundId))
        );
        return results.find((r) => !r.success) ?? { success: true };
      },
    };
  });
}

const monthName = (key: string) =>
  capitalize(formatDate(parseLocalDate(`${key}-01`), "MMM yyyy")).replace(".", "");

const SUGGESTIONS = [
  "Luz",
  "Gas",
  "Agua",
  "Internet",
  "Celular",
  "Expensas",
  "ABL",
  "Patente",
  "Seguro del auto",
  "Prepaga",
  "Alquiler",
  "Colegio",
];

/**
 * Finanzas → Vencimientos: un mes a la vez, todo lo que hay que pagar con su
 * fecha para ir tildando lo pagado. Los servicios se cargan acá; las tarjetas
 * y las cuotas de préstamos salen solas de la app.
 */
export function BillsView({
  bills,
  payments,
  links,
  dues,
  cards,
  canPickCard,
  categories,
  canPickCategory,
  today,
  currentMonth,
  initialMonth,
  minMonth,
  maxMonth,
  canAdd,
}: BillsViewProps) {
  const [month, setMonth] = useState(initialMonth);
  const [editing, setEditing] = useState<Editing>(null);
  const monthLabel = capitalize(formatDate(parseLocalDate(`${month}-01`), "MMMM yyyy"));

  function edit(i: DueItem) {
    if (i.bill) setEditing({ bill: i.bill, occurrence: i.occurrence });
  }

  function goTo(delta: number) {
    const next = shiftMonthKey(month, delta);
    setMonth(next);
    window.history.replaceState(null, "", `/vencimientos?m=${next}`);
  }

  const monthDues = dues[month] ?? { cards: [], loans: [] };
  const cardById = new Map(cards.map((c) => [c.id, c]));
  const monthBills = billsForMonth(bills, payments, month, new Map(Object.entries(links)));
  // Todos se tildan, también los que se pagan con tarjeta (no es débito
  // automático): el consumo cargado en la tarjeta los deja pagados solos.
  const billItem = (o: BillOccurrence): DueItem => {
    const card = o.bill.card_id ? cardById.get(o.bill.card_id) : undefined;
    return {
    key: `bill:${o.bill.id}`,
    kind: "bill",
    name: o.bill.name,
    detail:
      [
        "Servicio",
        card ? `Con ${card.name}` : null,
        o.linkedExpense ? "consumo cargado" : null,
        o.bill.recurring ? null : "Una vez",
        o.linkedExpense ? null : amountNote(o),
      ]
        .filter(Boolean)
        .join(" · "),
    dueDateKey: o.dueDateKey,
    amount: o.amount,
    currency: o.bill.currency,
    paid: o.paid,
    paidDate: o.paidDate,
    bill: o.bill,
    occurrence: o,
    // Lo que se paga queda como "el último pagado" para los meses siguientes.
    toggle: (paid, fundId) => setBillPaid(o.bill.id, month, paid, o.amount, fundId),
    payWithCard: (cardId) => payBillWithCard(o.bill.id, month, cardId),
    locked: o.linkedExpense
      ? `Lo paga el consumo "${o.linkedExpense.description}". Si lo borrás, vuelve a "No pagado".`
      : undefined,
    };
  };
  const items: DueItem[] = [
    ...monthBills.map(billItem),
    ...monthDues.cards.map(
      (c): DueItem => ({
        key: `card:${c.cardId}:${c.periodKey}`,
        kind: "card",
        name: c.name,
        detail: [
          c.lastFour ? `Tarjeta - ${c.lastFour}` : "Tarjeta",
          c.services?.length ? `incluye ${c.services.join(", ")}` : null,
        ]
          .filter(Boolean)
          .join(" · "),
        dueDateKey: c.dueDateKey,
        amount: c.amount,
        currency: "ARS",
        paid: c.status === "paid",
        paidDate: null,
        accent: c.accent,
        href: `/cards/${c.cardId}`,
        toggle: (paid, fundId) =>
          toggleCardPeriodPaid(c.cardId, c.periodKey, paid, fundId ? { fundId, amount: c.amount } : null),
      })
    ),
    ...groupLoans(monthDues.loans, month),
  ].sort((a, b) => a.dueDateKey.localeCompare(b.dueDateKey) || a.name.localeCompare(b.name));

  const pending = items.filter((i) => !i.paid);
  const paid = items.filter((i) => i.paid);
  const pendingTotal = pending.reduce((s, i) => s + (i.currency === "ARS" ? (i.amount ?? 0) : 0), 0);
  const paidTotal = paid.reduce((s, i) => s + (i.currency === "ARS" ? (i.amount ?? 0) : 0), 0);
  const overdueCount = pending.filter((i) => i.dueDateKey < today).length;

  return (
    <>
      {/* Resumen, como en Presupuesto: el mes con sus flechas arriba y lo
          que falta pagar abajo, en una sola tarjeta. */}
      <section className="glass-card rounded-[20px] px-5 pb-[18px] pt-2.5">
        <nav className="-mx-2.5 mb-3.5 flex items-center justify-between border-b border-border pb-2.5">
          <button
            type="button"
            aria-label="Mes anterior"
            disabled={month <= minMonth}
            onClick={() => goTo(-1)}
            className="flex h-9 w-9 items-center justify-center rounded-[10px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground active:scale-90 disabled:opacity-30"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
          <span className="font-display text-[16px] font-semibold text-foreground">{monthLabel}</span>
          <button
            type="button"
            aria-label="Mes siguiente"
            disabled={month >= maxMonth}
            onClick={() => goTo(1)}
            className="flex h-9 w-9 items-center justify-center rounded-[10px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground active:scale-90 disabled:opacity-30"
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        </nav>
        <p className="text-[12px] font-medium text-muted-foreground">Falta pagar</p>
        <p className="mt-1 font-display text-[30px] font-bold leading-none tracking-tight tabular-nums text-foreground">
          {formatCurrency(pendingTotal)}
        </p>
        <p className="mt-2 text-[12px] text-muted-foreground">
          {pending.length === 0
            ? items.length > 0
              ? "Todo pagado 🎉"
              : "Nada por pagar"
            : `${pending.length} por pagar`}
          {overdueCount > 0 && (
            <span className="font-semibold text-[#FF9F0A]">
              {" · "}
              {overdueCount} vencido{overdueCount === 1 ? "" : "s"}
            </span>
          )}
          {paidTotal > 0 && (
            <>
              {" · "}Pagado:{" "}
              <span className="font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                {formatCurrency(paidTotal)}
              </span>
            </>
          )}
        </p>
        {canAdd && (
          <Button className="btn-glass-primary mt-4 h-10 w-full" onClick={() => setEditing({ bill: null })}>
            <Plus className="h-4 w-4" />
            Nuevo vencimiento
          </Button>
        )}
      </section>

      {items.length === 0 ? (
        <p className="py-4 text-center text-[13px] text-muted-foreground">
          No hay vencimientos en {monthLabel}
        </p>
      ) : (
        <>
          {pending.length > 0 && (
            <DueSection title="Por pagar">
              {pending.map((i) => (
                <DueRow key={i.key} item={i} cards={cards} today={today} onEdit={() => edit(i)} />
              ))}
            </DueSection>
          )}
          {paid.length > 0 && (
            <DueSection title="Pagados">
              {paid.map((i) => (
                <DueRow key={i.key} item={i} cards={cards} today={today} onEdit={() => edit(i)} />
              ))}
            </DueSection>
          )}
        </>
      )}

      <BillSheet
        key={editing ? (editing.bill?.id ?? `new-${month}`) : "none"}
        editing={editing}
        month={month}
        monthLabel={monthLabel}
        currentMonth={currentMonth}
        cards={cards}
        canPickCard={canPickCard}
        categories={categories}
        canPickCategory={canPickCategory}
        onClose={() => setEditing(null)}
      />
    </>
  );
}

function DueSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2">
      <h2 className="px-1 text-[11px] font-bold uppercase tracking-[0.16em] text-muted-foreground">{title}</h2>
      <div className="overflow-hidden rounded-[20px] border border-border bg-card [&>*:not(:last-child)]:border-b [&>*:not(:last-child)]:border-border">
        {children}
      </div>
    </section>
  );
}

/** Etiqueta bajo el monto: "5 días", "hoy", "hace 2 días". */
function dueLabel(dueDateKey: string, today: string): { text: string; overdue: boolean; soon: boolean } {
  const days = differenceInCalendarDays(parseLocalDate(dueDateKey), parseLocalDate(today));
  if (days < 0) return { text: `hace ${-days} día${days === -1 ? "" : "s"}`, overdue: true, soon: false };
  if (days === 0) return { text: "hoy", overdue: false, soon: true };
  return { text: `${days} día${days === 1 ? "" : "s"}`, overdue: false, soon: days <= 5 };
}

function DueRow({
  item,
  cards,
  today,
  onEdit,
}: {
  item: DueItem;
  cards: BillCard[];
  today: string;
  onEdit: () => void;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const { pick, pickPayment, picker } = useFundPicker();

  async function toggle() {
    if (item.locked) {
      toast.info(item.locked);
      return;
    }
    if (!item.toggle) return;
    const run = item.toggle;
    // Al pagar: "¿Desde dónde pagaste?" (opcional). Cerrar = no se marca.
    // Resumen de tarjeta: si hay un lugar del mismo banco, no se pregunta.
    let fundId: string | null = null;
    let autoFund: string | null = null;
    if (!item.paid) {
      const description =
        item.amount != null ? `${item.name} · ${formatCurrency(item.amount, item.currency)}` : item.name;
      // Servicios: también con una tarjeta (la del servicio, primero).
      const payWithCard = item.payWithCard;
      const picked = payWithCard
        ? await pickPayment({ description, cards, preferredCardId: item.bill?.card_id })
        : await pick({
            kind: "payment",
            description,
            bank: item.kind === "card" ? item.name : null,
            onAutoPick: (name) => (autoFund = name),
          });
      if (picked === undefined) return;
      if (picked !== null && typeof picked === "object") {
        startTransition(async () => {
          const r = await payWithCard!(picked.cardId);
          if (r.success) toast.success(r.message ?? "Consumo cargado");
          else toast.error(r.error ?? "No se pudo cargar el consumo");
          router.refresh();
        });
        return;
      }
      fundId = picked;
    }
    startTransition(async () => {
      const r = await run(!item.paid, fundId);
      if (!r.success) toast.error(r.error ?? "No se pudo guardar");
      else if (autoFund) toast.success(`Pagado desde ${autoFund}`);
      router.refresh();
    });
  }

  const due = dueLabel(item.dueDateKey, today);
  const tag = item.paid
    ? item.paidDate
      ? `Pagado ${formatDate(parseLocalDate(item.paidDate), "dd/MM")}`
      : "Pagado"
    : due.text;
  const dueDate = parseLocalDate(item.dueDateKey);

  const body = (
    <>
      <span
        className={cn(
          "flex h-10 w-10 flex-shrink-0 flex-col items-center justify-center rounded-[11px] bg-primary/10 leading-none text-primary",
          item.paid && "opacity-50"
        )}
      >
        <span className="text-[16px] font-bold tabular-nums">{formatDate(dueDate, "dd")}</span>
        <span className="mt-0.5 text-[10.5px] font-medium">{formatDate(dueDate, "MMM").replace(".", "")}</span>
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[14px] font-medium text-foreground">{item.name}</span>
        {item.detail ? (
          <span className="block truncate text-[11.5px] text-muted-foreground">{item.detail}</span>
        ) : null}
      </span>
      <span className="flex flex-shrink-0 flex-col items-end gap-1">
        <span
          className={cn(
            "text-[14px] font-semibold tabular-nums",
            item.paid ? "text-muted-foreground line-through" : "text-foreground"
          )}
        >
          {item.amount != null ? formatCurrency(item.amount, item.currency) : "—"}
        </span>
        <span
          className={cn(
            "rounded-md px-1.5 py-px text-[11px] font-semibold",
            item.paid
              ? "bg-emerald-500/10 text-emerald-600"
              : due.overdue
                ? "bg-[#FF9F0A]/15 text-[#C77700]"
                : due.soon
                  ? "bg-primary/10 text-primary"
                  : "bg-muted text-muted-foreground"
          )}
        >
          {tag}
        </span>
      </span>
    </>
  );

  return (
    <div className="flex items-center gap-3 pl-3 pr-4">
      {item.toggle ? (
      <button
        type="button"
        onClick={toggle}
        disabled={pending}
        aria-label={item.paid ? "Marcar como pendiente" : "Marcar como pagado"}
        className={cn(
          "flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full border-2 transition-colors",
          item.paid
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
      ) : (
        <span
          aria-label="Se paga con la tarjeta"
          className="flex h-7 w-7 flex-shrink-0 items-center justify-center text-muted-foreground"
        >
          <CreditCard className="h-4 w-4" />
        </span>
      )}
      {item.href ? (
        <Link href={item.href} className="flex min-w-0 flex-1 items-center gap-3 py-3">
          {body}
        </Link>
      ) : (
        <button type="button" onClick={onEdit} className="flex min-w-0 flex-1 items-center gap-3 py-3 text-left">
          {body}
        </button>
      )}
      {picker}
    </div>
  );
}

function BillSheet({
  editing,
  month,
  monthLabel,
  currentMonth,
  cards,
  canPickCard,
  categories,
  canPickCategory,
  onClose,
}: {
  editing: Editing;
  categories: Category[];
  canPickCategory: boolean;
  /** Mes que se está viendo: el primero por defecto al crear. */
  month: string;
  monthLabel: string;
  currentMonth: string;
  cards: BillCard[];
  canPickCard: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const bill = editing?.bill ?? null;
  const [form, setForm] = useState<BillInput>({
    name: bill?.name ?? "",
    amount: bill?.amount != null ? Number(bill.amount) : null,
    currency: bill?.currency ?? "ARS",
    dueDay: bill?.due_day ?? 10,
    month: bill?.month ?? month,
    recurring: bill?.recurring ?? true,
    endMonth: bill?.end_month ?? null,
    // Sin la migración 0022 no se manda (la columna no existe).
    cardId: canPickCard ? (bill?.card_id ?? null) : undefined,
    categoryId: canPickCategory ? (bill?.category_id ?? null) : undefined,
  });
  const occurrence = editing?.occurrence;
  const [monthAmount, setMonthAmount] = useState<number | null>(occurrence?.amount ?? null);
  const set = (patch: Partial<BillInput>) => setForm((f) => ({ ...f, ...patch }));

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

  return (
    <>
      <Sheet open={editing != null && !confirmDelete} onOpenChange={(o) => !o && onClose()}>
        <SheetContent
          side="bottom"
          className="max-h-[92dvh] overflow-y-auto rounded-t-3xl pb-[env(safe-area-inset-bottom)]"
        >
          <SheetHeader>
            <SheetTitle>{bill ? "Editar vencimiento" : "Nuevo vencimiento"}</SheetTitle>
            <SheetDescription>Un servicio o pago con su día de vencimiento, para no olvidarte.</SheetDescription>
          </SheetHeader>

          <div className="space-y-4 px-4 pb-4">
            {bill && occurrence && (
              <div className="space-y-2 rounded-[16px] border border-border p-3">
                <Label>Monto de {monthLabel}</Label>
                <AmountInput
                  value={monthAmount}
                  onChange={(v) => setMonthAmount(v ?? null)}
                  prefix={bill.currency === "USD" ? "u$s" : "$"}
                  size="lg"
                />
                <p className="text-[12px] text-muted-foreground">
                  {occurrence.amountSource === "month"
                    ? `Cargado para ${monthLabel}.`
                    : occurrence.amountSource === "last"
                      ? `Toma lo último que pagaste (${monthName(occurrence.amountFromMonth!)}). Cambialo si este mes es distinto.`
                      : "Todavía no pagaste ninguno: usa el estimado. Al marcarlo pagado, ese monto queda para los meses siguientes."}
                </p>
                <Button
                  className="btn-glass-primary h-10 w-full"
                  disabled={pending || monthAmount == null}
                  onClick={() => run(() => setBillAmount(bill.id, month, monthAmount))}
                >
                  Guardar monto de {monthLabel}
                </Button>
                {occurrence.amountSource === "month" && !occurrence.paid && (
                  <Button
                    variant="ghost"
                    className="h-9 w-full text-muted-foreground"
                    disabled={pending}
                    onClick={() => run(() => setBillAmount(bill.id, month, null))}
                  >
                    Volver a lo último pagado
                  </Button>
                )}
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="bill-name">¿Qué tenés que pagar?</Label>
              <Input
                id="bill-name"
                list="bill-suggestions"
                value={form.name}
                maxLength={40}
                placeholder="Ej: Luz"
                onChange={(e) => set({ name: e.target.value })}
                className="h-10"
              />
              <datalist id="bill-suggestions">
                {SUGGESTIONS.map((d) => (
                  <option key={d} value={d} />
                ))}
              </datalist>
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
              <Label>{bill ? "Monto estimado (si todavía no pagaste ninguno)" : "Monto aproximado (opcional)"}</Label>
              <AmountInput
                value={form.amount}
                onChange={(v) => set({ amount: v ?? null })}
                prefix={form.currency === "USD" ? "u$s" : "$"}
                size="lg"
              />
            </div>

            {canPickCategory && (
              <div className="space-y-1.5">
                <Label htmlFor="bill-category">Categoría (opcional)</Label>
                <p className="text-[12px] text-muted-foreground">
                  Si un renglón del presupuesto tiene esta categoría, este servicio le suma.
                </p>
                <CategorySelect
                  id="bill-category"
                  categories={categories}
                  value={form.categoryId ?? null}
                  onChange={(id) => set({ categoryId: id })}
                />
              </div>
            )}

            {canPickCard && (
              <div className="space-y-1.5">
                <Label>¿Cómo lo pagás?</Label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    className={cn(fieldOption(form.cardId == null), "text-center")}
                    onClick={() => set({ cardId: null })}
                  >
                    Efectivo / aparte
                  </button>
                  {cards.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      className={cn(fieldOption(form.cardId === c.id), "truncate text-center")}
                      onClick={() => set({ cardId: c.id })}
                    >
                      {c.name}
                      {c.lastFour ? ` ···· ${c.lastFour}` : ""}
                    </button>
                  ))}
                </div>
                {form.cardId != null && (
                  <p className="text-[12px] text-muted-foreground">
                    No es débito automático: cuando cargues el consumo en esa tarjeta, el
                    vencimiento queda pagado solo. También lo podés tildar a mano.
                  </p>
                )}
              </div>
            )}

            {!bill && (
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    [true, "Todos los meses"],
                    [false, "Una vez"],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={label}
                    type="button"
                    className={cn(fieldOption(form.recurring === value), "text-center")}
                    onClick={() => set({ recurring: value })}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              <div className="min-w-0 space-y-1.5">
                <Label>Vence el día</Label>
                <Stepper
                  value={String(form.dueDay)}
                  onPrev={() => set({ dueDay: Math.max(1, form.dueDay - 1) })}
                  onNext={() => set({ dueDay: Math.min(31, form.dueDay + 1) })}
                  prevDisabled={form.dueDay <= 1}
                  nextDisabled={form.dueDay >= 31}
                  prevLabel="Día anterior"
                  nextLabel="Día siguiente"
                  numeric
                />
              </div>
              <div className="min-w-0 space-y-1.5">
                <Label>{form.recurring ? "Desde" : "Mes"}</Label>
                <Stepper
                  value={monthName(form.month)}
                  onPrev={() => set({ month: shiftMonthKey(form.month, -1) })}
                  onNext={() => set({ month: shiftMonthKey(form.month, 1) })}
                  prevLabel="Mes anterior"
                  nextLabel="Mes siguiente"
                />
              </div>
            </div>

            {bill?.recurring && (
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
                    onClick={() =>
                      set({ endMonth: form.endMonth ?? (currentMonth < form.month ? form.month : currentMonth) })
                    }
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

            <Button
              className="btn-glass-primary h-10 w-full"
              disabled={pending}
              onClick={() => run(() => (bill ? updateBill(bill.id, form) : createBill(form)))}
            >
              {pending && <Loader2 className="h-4 w-4 animate-spin" />}
              Guardar
            </Button>
            {bill && (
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

      {bill?.recurring ? (
        <DeleteConfirmDialog
          open={confirmDelete}
          onOpenChange={setConfirmDelete}
          title={`Eliminar ${bill.name}`}
          description={`Se repite todos los meses. Los meses anteriores a ${monthLabel} no se tocan.`}
          pending={pending}
          actions={[
            {
              label: "Solo este mes",
              onClick: () => run(() => deleteBillOccurrence(bill.id, month, "month")),
            },
            {
              label: "Este y los siguientes",
              onClick: () => run(() => deleteBillOccurrence(bill.id, month, "following")),
            },
          ]}
        />
      ) : (
        <DeleteConfirmDialog
          open={confirmDelete}
          onOpenChange={setConfirmDelete}
          title="¿Eliminar este vencimiento?"
          description={bill?.name ?? ""}
          pending={pending}
          onConfirm={() => bill && run(() => deleteBillOccurrence(bill.id, month, "following"))}
        />
      )}
    </>
  );
}
