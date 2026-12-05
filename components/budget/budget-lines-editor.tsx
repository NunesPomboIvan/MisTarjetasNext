"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowDown, ArrowUp, Loader2, Plus, Trash2 } from "lucide-react";
import {
  createBudgetLine,
  deleteBudgetLine,
  reorderBudgetLines,
  updateBudgetLine,
  type BudgetLineInput,
} from "@/actions/budget";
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
import { cn, formatCurrency } from "@/lib/utils";
import type { BudgetLine, BudgetLineKind } from "@/lib/supabase/database.types";

const KINDS: { value: BudgetLineKind; title: string; help: string }[] = [
  { value: "income", title: "Ingresos", help: "Suman al disponible del mes" },
  { value: "expense", title: "Gastos", help: "Se restan del disponible" },
  {
    value: "allocation",
    title: "Destinos",
    help: "A dónde va el disponible (USD, inmueble…). Lo que sobra queda en Inversiones",
  },
];

type Editing = { line: BudgetLine | null; kind: BudgetLineKind } | null;

export function BudgetLinesEditor({ lines }: { lines: BudgetLine[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [editing, setEditing] = useState<Editing>(null);

  function move(kind: BudgetLineKind, index: number, delta: -1 | 1) {
    const group = lines.filter((l) => l.kind === kind);
    const target = index + delta;
    if (target < 0 || target >= group.length) return;
    [group[index], group[target]] = [group[target], group[index]];
    // Orden global: ingresos, gastos, destinos.
    const ids = KINDS.flatMap((k) =>
      (k.value === kind ? group : lines.filter((l) => l.kind === k.value)).map((l) => l.id)
    );
    startTransition(async () => {
      const r = await reorderBudgetLines(ids);
      if (!r.success) toast.error(r.error);
      router.refresh();
    });
  }

  return (
    <>
      {KINDS.map((k) => {
        const group = lines.filter((l) => l.kind === k.value);
        return (
          <section key={k.value} className="space-y-2">
            <div className="px-1">
              <h2 className="text-[11px] font-bold uppercase tracking-[0.16em] text-muted-foreground">
                {k.title}
              </h2>
              <p className="text-[12px] text-muted-foreground">{k.help}</p>
            </div>
            <div className="overflow-hidden rounded-[20px] border border-border bg-card [&>*:not(:last-child)]:border-b [&>*:not(:last-child)]:border-border">
              {group.map((line, i) => (
                <div key={line.id} className="flex items-center gap-1 pl-4 pr-2">
                  <button
                    type="button"
                    onClick={() => setEditing({ line, kind: line.kind })}
                    className="min-w-0 flex-1 py-3 text-left"
                  >
                    <span className="block truncate text-[14px] font-medium text-foreground">
                      {line.name}
                    </span>
                    <span className="block truncate text-[12px] text-muted-foreground">
                      Fijo: {formatCurrency(Number(line.default_amount), line.currency)}
                      {line.is_investment ? " · Inversión" : ""}
                    </span>
                  </button>
                  <IconBtn label="Subir" disabled={pending || i === 0} onClick={() => move(k.value, i, -1)}>
                    <ArrowUp />
                  </IconBtn>
                  <IconBtn
                    label="Bajar"
                    disabled={pending || i === group.length - 1}
                    onClick={() => move(k.value, i, 1)}
                  >
                    <ArrowDown />
                  </IconBtn>
                </div>
              ))}
              <button
                type="button"
                onClick={() => setEditing({ line: null, kind: k.value })}
                className="flex w-full items-center gap-2 px-4 py-3 text-[14px] font-medium text-primary transition-colors hover:bg-muted/50"
              >
                <Plus className="h-4 w-4" />
                Agregar
              </button>
            </div>
          </section>
        );
      })}

      <LineSheet
        key={editing ? (editing.line?.id ?? `new-${editing.kind}`) : "none"}
        editing={editing}
        onClose={() => setEditing(null)}
      />
    </>
  );
}

function IconBtn({
  label,
  disabled,
  onClick,
  children,
}: {
  label: string;
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-30 [&>svg]:h-4 [&>svg]:w-4"
    >
      {children}
    </button>
  );
}

function LineSheet({ editing, onClose }: { editing: Editing; onClose: () => void }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const line = editing?.line ?? null;
  const [form, setForm] = useState<BudgetLineInput>({
    name: line?.name ?? "",
    kind: line?.kind ?? editing?.kind ?? "expense",
    currency: line?.currency ?? "ARS",
    default_amount: line ? Number(line.default_amount) : 0,
    is_investment: line?.is_investment ?? false,
  });
  const set = (patch: Partial<BudgetLineInput>) => setForm((f) => ({ ...f, ...patch }));

  function save() {
    startTransition(async () => {
      const r = line ? await updateBudgetLine(line.id, form) : await createBudgetLine(form);
      if (!r.success) {
        toast.error(r.error);
        return;
      }
      onClose();
      router.refresh();
    });
  }

  function remove() {
    if (!line) return;
    startTransition(async () => {
      const r = await deleteBudgetLine(line.id);
      if (!r.success) {
        toast.error(r.error);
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
        <SheetContent side="bottom" className="rounded-t-3xl pb-[env(safe-area-inset-bottom)]">
          <SheetHeader>
            <SheetTitle>{line ? "Editar renglón" : "Nuevo renglón"}</SheetTitle>
            <SheetDescription>
              El monto fijo se usa todos los meses, salvo los que tengan uno propio.
            </SheetDescription>
          </SheetHeader>

          <div className="space-y-4 px-4 pb-4">
            <div className="space-y-1.5">
              <Label htmlFor="line-name">Nombre</Label>
              <Input
                id="line-name"
                value={form.name}
                maxLength={40}
                placeholder="Ej: Expensas"
                onChange={(e) => set({ name: e.target.value })}
                className="h-10"
              />
            </div>

            <div className="space-y-1.5">
              <Label>Tipo</Label>
              <div className="grid grid-cols-3 gap-2">
                {KINDS.map((k) => (
                  <button
                    key={k.value}
                    type="button"
                    className={cn(fieldOption(form.kind === k.value), "text-center")}
                    onClick={() => set({ kind: k.value })}
                  >
                    {k.title}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label>Moneda</Label>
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
            </div>

            <div className="space-y-1.5">
              <Label>Monto fijo mensual</Label>
              <AmountInput
                value={form.default_amount}
                onChange={(v) => set({ default_amount: v ?? 0 })}
                prefix={form.currency === "USD" ? "u$s" : "$"}
              />
            </div>

            {form.kind === "allocation" && (
              <label className="flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2.5">
                <span>
                  <span className="block text-[13px] font-semibold text-foreground">
                    Cuenta como inversión
                  </span>
                  <span className="block text-[12px] text-muted-foreground">
                    Se suma a &quot;Inversión total&quot;
                  </span>
                </span>
                <input
                  type="checkbox"
                  className="h-5 w-5 accent-primary"
                  checked={form.is_investment}
                  onChange={(e) => set({ is_investment: e.target.checked })}
                />
              </label>
            )}

            <Button className="btn-glass-primary h-10 w-full" disabled={pending} onClick={save}>
              {pending && <Loader2 className="h-4 w-4 animate-spin" />}
              Guardar
            </Button>
            {line && (
              <Button
                variant="ghost"
                className="h-10 w-full text-destructive"
                disabled={pending}
                onClick={() => setConfirmDelete(true)}
              >
                <Trash2 className="h-4 w-4" />
                Eliminar renglón
              </Button>
            )}
          </div>
        </SheetContent>
      </Sheet>

      <DeleteConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={`Eliminar "${line?.name ?? ""}"`}
        description="Se borran también los montos que cargaste mes a mes para este renglón."
        pending={pending}
        onConfirm={remove}
      />
    </>
  );
}
