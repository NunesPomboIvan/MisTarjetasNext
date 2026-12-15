"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Check, Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { createGoal, deleteGoal, setInvestmentGoal, updateGoal, type GoalInput } from "@/actions/goals";
import { AmountInput } from "@/components/expenses/amount-input";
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
import { ColorPicker, IconPicker, InvestmentIcon } from "@/components/investments/pickers";
import { cn, formatCurrency, formatDate } from "@/lib/utils";
import { parseLocalDate } from "@/lib/periods/calculate";
import { goalInvestments, goalProgress, type GoalProgress } from "@/lib/investments/goals";
import { investmentColor, nextInvestmentColor, normalizeColor } from "@/lib/investments/style";
import type { BudgetFund, Currency, Investment, SavingsGoal } from "@/lib/supabase/database.types";

const fmtDate = (d: string) => formatDate(parseLocalDate(d), "dd/MM/yyyy");

/** Las líneas de estado de un objetivo: meta superada, vencido, cuánto separar por mes. */
function goalNotes(goal: SavingsGoal, p: GoalProgress): { text: string; tone: "ok" | "warn" | "muted" }[] {
  const money = (n: number) => formatCurrency(n, goal.currency);
  const out: { text: string; tone: "ok" | "warn" | "muted" }[] = [];
  if (p.over > 0) out.push({ text: `Superaste la meta por ${money(p.over)}`, tone: "ok" });
  else if (p.complete) out.push({ text: "¡Llegaste a la meta!", tone: "ok" });
  else if (p.expired && goal.target_date)
    out.push({ text: `Venció el ${fmtDate(goal.target_date)}, faltaron ${money(p.left)}`, tone: "warn" });
  else if (p.monthly != null && p.monthsLeft != null)
    out.push({
      text: `Separá ${money(p.monthly)} por mes para llegar (${p.monthsLeft} ${p.monthsLeft === 1 ? "mes" : "meses"})`,
      tone: "muted",
    });
  if (p.partial) out.push({ text: "Cargá el tipo de cambio para ver el total", tone: "warn" });
  return out;
}

/** Sección "Objetivos": una card por objetivo con su progreso. */
export function GoalsSection({
  goals,
  investments,
  rate,
  today,
  onOpen,
  onNew,
}: {
  goals: SavingsGoal[];
  investments: Investment[];
  rate: number | null;
  today: string;
  onOpen: (g: SavingsGoal) => void;
  onNew: () => void;
}) {
  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between gap-2 px-1">
        <h2 className="text-[11px] font-bold uppercase tracking-[0.16em] text-muted-foreground">Objetivos</h2>
        <button
          type="button"
          onClick={onNew}
          aria-label="Nuevo objetivo"
          className="flex h-7 w-7 items-center justify-center rounded-full border border-border bg-card text-primary transition-colors hover:bg-muted active:scale-90"
        >
          <Plus className="h-4 w-4" strokeWidth={2.4} />
        </button>
      </div>
      {goals.length === 0 ? (
        <button
          type="button"
          onClick={onNew}
          className="w-full rounded-[20px] border border-dashed border-border px-4 py-3 text-left text-[13px] text-muted-foreground transition-colors hover:bg-muted/40"
        >
          Creá un objetivo (ej. Vacaciones) y asignale tus inversiones para ver cuánto te falta.
        </button>
      ) : (
        <div className="space-y-2">
          {goals.map((g, i) => (
            <GoalCard
              key={g.id}
              goal={g}
              position={i}
              progress={goalProgress(g, investments, rate, today)}
              onClick={() => onOpen(g)}
            />
          ))}
        </div>
      )}
    </section>
  );
}

function GoalCard({
  goal,
  position,
  progress: p,
  onClick,
}: {
  goal: SavingsGoal;
  position: number;
  progress: GoalProgress;
  onClick: () => void;
}) {
  const color = investmentColor(goal.color, position);
  const notes = goalNotes(goal, p);
  return (
    <button
      type="button"
      onClick={onClick}
      className="block w-full rounded-[20px] border border-border bg-card px-4 py-3 text-left transition-transform active:scale-[0.99]"
    >
      <span className="flex items-center gap-3">
        <span
          className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full"
          style={{ background: color.bg, color: color.fg }}
        >
          <InvestmentIcon icon={goal.icon ?? "target"} className="h-[18px] w-[18px] text-[17px]" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[14px] font-semibold text-foreground">{goal.name}</span>
          <span className="block truncate text-[12px] tabular-nums text-muted-foreground">
            {formatCurrency(p.progress, goal.currency)} de {formatCurrency(Number(goal.target_amount), goal.currency)}
          </span>
        </span>
        {p.complete ? (
          <span className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-emerald-500 text-white">
            <Check className="h-4 w-4" strokeWidth={3} />
          </span>
        ) : (
          <span className="flex-shrink-0 text-[14px] font-bold tabular-nums text-foreground">
            {Math.floor(p.rawPct)}%
          </span>
        )}
      </span>
      <span className="mt-2.5 flex h-1.5 w-full overflow-hidden rounded-full bg-muted">
        <span
          className={cn("h-full", p.complete ? "bg-emerald-500" : "bg-primary")}
          style={{ width: `${p.pct}%` }}
        />
      </span>
      {notes.map((n) => (
        <span
          key={n.text}
          className={cn(
            "mt-1.5 block text-[12px]",
            n.tone === "ok"
              ? "font-semibold text-emerald-600 dark:text-emerald-400"
              : n.tone === "warn"
                ? "font-semibold text-[#C77700]"
                : "text-muted-foreground"
          )}
        >
          {n.text}
        </span>
      ))}
    </button>
  );
}

/** Alta o edición de un objetivo. */
export function GoalSheet({
  open,
  goal,
  usedColors,
  assignIds,
  onSaved,
  onClose,
}: {
  open: boolean;
  /** null = nuevo. */
  goal: SavingsGoal | null;
  usedColors: (string | null)[];
  /** Al crear: inversiones que quedan asignadas al objetivo nuevo. */
  assignIds?: string[];
  onSaved: (id: string, name: string) => void;
  onClose: () => void;
}) {
  return (
    <Sheet open={open} onOpenChange={(o) => !o && onClose()}>
      <SheetContent
        side="bottom"
        className="max-h-[92dvh] overflow-y-auto rounded-t-3xl pb-[env(safe-area-inset-bottom)]"
      >
        <SheetHeader>
          <SheetTitle>{goal ? "Editar objetivo" : "Nuevo objetivo"}</SheetTitle>
          <SheetDescription>Una meta para juntar plata con una o varias inversiones.</SheetDescription>
        </SheetHeader>
        {open && (
          <GoalForm goal={goal} usedColors={usedColors} assignIds={assignIds} onSaved={onSaved} />
        )}
      </SheetContent>
    </Sheet>
  );
}

function GoalForm({
  goal,
  usedColors,
  assignIds,
  onSaved,
}: {
  goal: SavingsGoal | null;
  usedColors: (string | null)[];
  assignIds?: string[];
  onSaved: (id: string, name: string) => void;
}) {
  const [name, setName] = useState(goal?.name ?? "");
  const [icon, setIcon] = useState(goal?.icon ?? "target");
  const [moreIcons, setMoreIcons] = useState(false);
  const [color, setColor] = useState<string | null>(
    normalizeColor(goal?.color) ?? nextInvestmentColor(usedColors)
  );
  const [currency, setCurrency] = useState<Currency>(goal?.currency ?? "ARS");
  const [target, setTarget] = useState<number | undefined>(goal ? Number(goal.target_amount) : undefined);
  const [date, setDate] = useState(goal?.target_date ?? "");
  const [pending, setPending] = useState(false);

  async function submit() {
    if (!name.trim()) return toast.error("Poné un nombre");
    if (!(target && target > 0)) return toast.error("Poné la meta");
    const input: GoalInput = {
      name,
      icon,
      color,
      targetAmount: target,
      currency,
      targetDate: date || null,
    };
    setPending(true);
    const r = goal ? await updateGoal(goal.id, input) : await createGoal(input, assignIds);
    setPending(false);
    if (!r.success) return toast.error(r.error);
    onSaved(goal?.id ?? r.id ?? "", name.trim());
  }

  return (
    <div className="space-y-4 px-4 pb-4">
      <div className="space-y-1.5">
        <Label htmlFor="goal-name">Nombre</Label>
        <Input
          id="goal-name"
          value={name}
          maxLength={40}
          placeholder="Ej: Vacaciones, Auto, Fondo de emergencia"
          autoFocus={!goal}
          onChange={(e) => setName(e.target.value)}
          className="h-10"
        />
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
      <div className="space-y-1.5">
        <Label>Meta</Label>
        <AmountInput value={target} onChange={setTarget} prefix={currency === "USD" ? "US$" : "$"} size="lg" />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="goal-date">Fecha (opcional)</Label>
        <div className="flex items-center gap-2">
          <Input
            id="goal-date"
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="h-10 flex-1"
          />
          {date && (
            <Button variant="ghost" className="h-10" onClick={() => setDate("")}>
              Quitar
            </Button>
          )}
        </div>
      </div>
      <IconPicker value={icon} onChange={setIcon} more={moreIcons} onMore={() => setMoreIcons((m) => !m)} />
      <ColorPicker value={color} onChange={setColor} />
      <Button className="btn-glass-primary h-10 w-full" disabled={pending} onClick={submit}>
        {pending && <Loader2 className="h-4 w-4 animate-spin" />}
        {goal ? "Guardar" : "Crear objetivo"}
      </Button>
    </div>
  );
}

/** Un objetivo por dentro: progreso, sus inversiones, asignar o quitar, editar. */
export function GoalDetailSheet({
  goal,
  position,
  investments,
  rate,
  today,
  onEdit,
  onChanged,
  onClose,
}: {
  goal: SavingsGoal | null;
  position: number;
  investments: Investment[];
  rate: number | null;
  today: string;
  onEdit: () => void;
  /** Después de asignar, quitar o borrar: refresca. */
  onChanged: () => void;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const p = goal ? goalProgress(goal, investments, rate, today) : null;
  const own = goal ? goalInvestments(goal.id, investments) : [];
  const others = goal ? investments.filter((i) => i.goal_id !== goal.id) : [];
  const color = investmentColor(goal?.color, position);

  async function assign(inv: Investment, goalId: string | null) {
    setBusy(inv.id);
    const r = await setInvestmentGoal(inv.id, goalId);
    setBusy(null);
    if (!r.success) return toast.error(r.error);
    onChanged();
  }

  async function remove() {
    if (!goal) return;
    setBusy("delete");
    const r = await deleteGoal(goal.id);
    setBusy(null);
    setConfirmDelete(false);
    if (!r.success) return toast.error(r.error);
    toast.success(`Se eliminó ${goal.name}`);
    onClose();
    onChanged();
  }

  return (
    <>
      <Sheet open={goal != null && !confirmDelete} onOpenChange={(o) => !o && onClose()}>
        <SheetContent
          side="bottom"
          className="max-h-[92dvh] overflow-y-auto rounded-t-3xl pb-[env(safe-area-inset-bottom)]"
        >
          {goal && p && (
            <>
              <SheetHeader>
                <SheetTitle className="flex items-center gap-2.5">
                  <span
                    className="flex h-8 w-8 items-center justify-center rounded-full"
                    style={{ background: color.bg, color: color.fg }}
                  >
                    <InvestmentIcon icon={goal.icon ?? "target"} className="h-4 w-4 text-[15px]" />
                  </span>
                  {goal.name}
                </SheetTitle>
                <SheetDescription>
                  Meta: {formatCurrency(Number(goal.target_amount), goal.currency)}
                  {goal.target_date ? ` · para el ${fmtDate(goal.target_date)}` : ""}
                </SheetDescription>
              </SheetHeader>
              <div className="space-y-4 px-4 pb-4">
                <div className="rounded-[20px] border border-border bg-card px-4 py-3">
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="font-display text-[22px] font-bold tabular-nums text-foreground">
                      {formatCurrency(p.progress, goal.currency)}
                    </p>
                    <p className="text-[14px] font-bold tabular-nums text-foreground">{Math.floor(p.rawPct)}%</p>
                  </div>
                  <span className="mt-2 flex h-1.5 w-full overflow-hidden rounded-full bg-muted">
                    <span
                      className={cn("h-full", p.complete ? "bg-emerald-500" : "bg-primary")}
                      style={{ width: `${p.pct}%` }}
                    />
                  </span>
                  <p className="mt-1.5 text-[12px] text-muted-foreground">
                    {p.complete ? "Meta cumplida" : `Faltan ${formatCurrency(p.left, goal.currency)}`}
                  </p>
                  {goalNotes(goal, p)
                    .filter((n) => !(p.complete && n.tone === "ok" && n.text.startsWith("¡")))
                    .map((n) => (
                      <p
                        key={n.text}
                        className={cn(
                          "mt-1 text-[12px]",
                          n.tone === "ok"
                            ? "font-semibold text-emerald-600 dark:text-emerald-400"
                            : n.tone === "warn"
                              ? "font-semibold text-[#C77700]"
                              : "text-muted-foreground"
                        )}
                      >
                        {n.text}
                      </p>
                    ))}
                </div>

                <div className="space-y-2">
                  <h3 className="px-1 text-[11px] font-bold uppercase tracking-[0.16em] text-muted-foreground">
                    Sus inversiones
                  </h3>
                  {own.length === 0 ? (
                    <p className="px-1 text-[13px] text-muted-foreground">Todavía no tiene inversiones asignadas.</p>
                  ) : (
                    <div className="overflow-hidden rounded-[20px] border border-border bg-card [&>*:not(:last-child)]:border-b [&>*:not(:last-child)]:border-border">
                      {own.map((inv) => {
                        const c = p.contributions.find((x) => x.id === inv.id);
                        return (
                          <div key={inv.id} className="flex items-center gap-2 px-4 py-2.5">
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-[13.5px] font-medium text-foreground">
                                {inv.name}
                              </span>
                              <span className="block truncate text-[11.5px] tabular-nums text-muted-foreground">
                                {formatCurrency(Number(inv.amount), inv.currency)}
                                {c?.share != null ? ` · ${Math.round(c.share)}% del total` : " · sin TC"}
                              </span>
                            </span>
                            <Button
                              variant="ghost"
                              className="h-8 px-2 text-[12px] text-muted-foreground"
                              disabled={busy != null}
                              onClick={() => assign(inv, null)}
                            >
                              {busy === inv.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Quitar"}
                            </Button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {others.length > 0 && (
                  <div className="space-y-2">
                    <h3 className="px-1 text-[11px] font-bold uppercase tracking-[0.16em] text-muted-foreground">
                      Asignar
                    </h3>
                    <div className="overflow-hidden rounded-[20px] border border-border bg-card [&>*:not(:last-child)]:border-b [&>*:not(:last-child)]:border-border">
                      {others.map((inv) => (
                        <button
                          key={inv.id}
                          type="button"
                          disabled={busy != null}
                          onClick={() => assign(inv, goal.id)}
                          className="flex w-full items-center gap-2 px-4 py-2.5 text-left transition-colors hover:bg-muted/50 active:bg-muted/80 disabled:opacity-60"
                        >
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[13.5px] font-medium text-foreground">
                              {inv.name}
                            </span>
                            <span className="block truncate text-[11.5px] tabular-nums text-muted-foreground">
                              {formatCurrency(Number(inv.amount), inv.currency)}
                              {inv.goal_id ? " · está en otro objetivo" : ""}
                            </span>
                          </span>
                          {busy === inv.id ? (
                            <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                          ) : (
                            <Plus className="h-4 w-4 flex-shrink-0 text-primary" />
                          )}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <Button variant="outline" className="h-10 w-full" onClick={onEdit}>
                  <Pencil className="h-4 w-4" />
                  Editar objetivo
                </Button>
                <Button
                  variant="ghost"
                  className="h-10 w-full text-destructive"
                  onClick={() => setConfirmDelete(true)}
                >
                  <Trash2 className="h-4 w-4" />
                  Eliminar objetivo
                </Button>
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>

      <DeleteConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title="¿Eliminar objetivo?"
        description={goal ? `${goal.name}: sus inversiones quedan sin objetivo (no se borran).` : ""}
        pending={busy === "delete"}
        onConfirm={remove}
      />
    </>
  );
}

/**
 * Aportar a una inversión: monto (en su moneda), fecha y el lugar de donde
 * sale la plata. Suma a la inversión y queda fechado en ese lugar.
 */
export function ContributeSheet({
  investment,
  funds,
  today,
  pending,
  onSave,
  onClose,
}: {
  investment: Investment | null;
  /** Lugares del dinero disponible. null sin la migración 0029. */
  funds: Pick<BudgetFund, "id" | "name" | "currency">[] | null;
  today: string;
  pending: boolean;
  onSave: (input: { amount: number; date: string; fundId: string | null }) => void;
  onClose: () => void;
}) {
  const [amount, setAmount] = useState<number | undefined>();
  const [date, setDate] = useState(today);
  const [fundId, setFundId] = useState<string | null>(funds?.[0]?.id ?? null);
  return (
    <Sheet open={investment != null} onOpenChange={(o) => !o && !pending && onClose()}>
      <SheetContent
        side="bottom"
        className="max-h-[92dvh] overflow-y-auto rounded-t-3xl pb-[env(safe-area-inset-bottom)]"
      >
        <SheetHeader>
          <SheetTitle>Aportar a {investment?.name}</SheetTitle>
          <SheetDescription>
            Se suma a la inversión y queda registrado en el lugar de donde salió la plata.
          </SheetDescription>
        </SheetHeader>
        <div className="space-y-4 px-4 pb-4">
          <div className="space-y-1.5">
            <Label>Monto</Label>
            <AmountInput
              value={amount}
              onChange={setAmount}
              prefix={investment?.currency === "USD" ? "US$" : "$"}
              size="lg"
              autoFocus
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="contrib-date">Fecha</Label>
            <Input
              id="contrib-date"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="h-10"
            />
          </div>
          {funds && funds.length > 0 && (
            <div className="space-y-1.5">
              <Label>Sale de</Label>
              <div className="grid grid-cols-2 gap-2">
                {funds.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    aria-pressed={fundId === f.id}
                    className={cn(fieldOption(fundId === f.id), "truncate px-2 text-center text-[13px]")}
                    onClick={() => setFundId(f.id)}
                  >
                    {f.name}
                    {f.currency === "USD" ? " (US$)" : ""}
                  </button>
                ))}
                <button
                  type="button"
                  aria-pressed={fundId == null}
                  className={cn(fieldOption(fundId == null), "px-2 text-center text-[13px]")}
                  onClick={() => setFundId(null)}
                >
                  Sin lugar
                </button>
              </div>
            </div>
          )}
          <Button
            className="btn-glass-primary h-10 w-full"
            disabled={pending}
            onClick={() => {
              if (!(amount && amount > 0)) return toast.error("Poné un monto mayor a 0");
              if (!date) return toast.error("Elegí una fecha");
              onSave({ amount, date, fundId });
            }}
          >
            {pending && <Loader2 className="h-4 w-4 animate-spin" />}
            Aportar
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}

/** Selector "Objetivo" del formulario de una inversión. */
export function GoalSelect({
  goals,
  value,
  onChange,
  onNew,
}: {
  goals: Pick<SavingsGoal, "id" | "name">[];
  value: string | null;
  onChange: (id: string | null) => void;
  onNew: () => void;
}) {
  return (
    <div className="space-y-1.5">
      <Label>Objetivo</Label>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          aria-pressed={value == null}
          className={cn(fieldOption(value == null), "px-3 text-[13px]")}
          onClick={() => onChange(null)}
        >
          Ninguno
        </button>
        {goals.map((g) => (
          <button
            key={g.id}
            type="button"
            aria-pressed={value === g.id}
            className={cn(fieldOption(value === g.id), "max-w-[60%] truncate px-3 text-[13px]")}
            onClick={() => onChange(g.id)}
          >
            {g.name}
          </button>
        ))}
        <button
          type="button"
          onClick={onNew}
          className="inline-flex items-center gap-1 px-1 text-[13px] font-semibold text-primary"
        >
          <Plus className="h-3.5 w-3.5" />
          Nuevo objetivo
        </button>
      </div>
    </div>
  );
}
