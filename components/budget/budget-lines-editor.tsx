"use client";

import { useState } from "react";
import { toast } from "sonner";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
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
import {
  applyBudgetLinesPatches,
  isTempId,
  newTempId,
  type BudgetLinesPatch,
} from "@/lib/budget/optimistic";
import { validateBudgetLine } from "@/lib/budget/validate";
import { useOptimisticPatches } from "@/lib/hooks/use-optimistic-patches";
import { useSavingsCardPrefs, type SavingsCardPrefs } from "@/lib/budget/savings-card-prefs";
import { nestCategories } from "@/lib/categories";
import { categoriesTakenByOtherLines, lineCategoryIds } from "@/lib/budget/line-categories";
import type { BudgetLine, BudgetLineKind, Category } from "@/lib/supabase/database.types";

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

/** Los cambios se ven al instante (optimista); el refresh sincroniza atrás. */
export function BudgetLinesEditor({
  titularId,
  lines: serverLines,
  categories,
  canPickCategory,
  canPickMultiple,
}: {
  /** Titular activo: qué se ve en la tarjeta de Ahorro es de cada uno. */
  titularId: string | null;
  lines: BudgetLine[];
  categories: Category[];
  /** false si falta la migración 0023 (categorías en el presupuesto). */
  canPickCategory: boolean;
  /** false si falta la migración 0028: una sola categoría por renglón. */
  canPickMultiple: boolean;
}) {
  const categoryById = new Map(categories.map((c) => [c.id, c]));
  const [lines, mutate] = useOptimisticPatches<BudgetLine[], BudgetLinesPatch>(
    serverLines,
    applyBudgetLinesPatches
  );
  const [editing, setEditing] = useState<Editing>(null);
  // Hay un renglón recién creado sin id real: no se puede reordenar todavía.
  const pending = lines.some((l) => isTempId(l.id));

  function save(line: BudgetLine | null, input: BudgetLineInput) {
    if (line) {
      mutate({ type: "update", id: line.id, input }, () => updateBudgetLine(line.id, input));
    } else {
      mutate({ type: "create", tempId: newTempId(), input }, () => createBudgetLine(input));
    }
  }

  /** Muestra u oculta un destino en la tarjeta de Ahorro (y lo suma o no al total). */
  function toggleSavings(line: BudgetLine) {
    if (isTempId(line.id)) {
      toast.info("Guardando… probá de nuevo en un momento");
      return;
    }
    save(line, {
      name: line.name,
      kind: line.kind,
      currency: line.currency,
      default_amount: Number(line.default_amount),
      is_investment: !line.is_investment,
    });
  }

  function remove(line: BudgetLine) {
    mutate({ type: "delete", id: line.id }, () => deleteBudgetLine(line.id));
  }

  function edit(line: BudgetLine) {
    if (isTempId(line.id)) {
      toast.info("Guardando… probá de nuevo en un momento");
      return;
    }
    setEditing({ line, kind: line.kind });
  }

  function move(kind: BudgetLineKind, index: number, delta: -1 | 1) {
    const group = lines.filter((l) => l.kind === kind);
    const target = index + delta;
    if (target < 0 || target >= group.length) return;
    [group[index], group[target]] = [group[target], group[index]];
    // Orden global: ingresos, gastos, destinos.
    const ids = KINDS.flatMap((k) =>
      (k.value === kind ? group : lines.filter((l) => l.kind === k.value)).map((l) => l.id)
    );
    mutate({ type: "reorder", ids }, () => reorderBudgetLines(ids));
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
                    onClick={() => edit(line)}
                    className="min-w-0 flex-1 py-3 text-left"
                  >
                    <span className="block truncate text-[14px] font-medium text-foreground">
                      {line.name}
                    </span>
                    <span className="block truncate text-[12px] text-muted-foreground">
                      Fijo: {formatCurrency(Number(line.default_amount), line.currency)}
                      {line.is_investment ? " · En Ahorro" : ""}
                      {(() => {
                        const cats = lineCategoryIds(line).flatMap((id) => categoryById.get(id) ?? []);
                        if (cats.length === 0) return "";
                        if (cats.length === 1) return ` · ${cats[0].emoji} ${cats[0].name}`;
                        return ` · ${cats.map((c) => c.name).join(" · ")}`;
                      })()}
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

      <SavingsCardSection
        titularId={titularId}
        allocations={lines.filter((l) => l.kind === "allocation")}
        onToggleLine={toggleSavings}
      />

      <LineSheet
        key={editing ? (editing.line?.id ?? `new-${editing.kind}`) : "none"}
        editing={editing}
        categories={categories}
        canPickCategory={canPickCategory}
        canPickMultiple={canPickMultiple}
        takenBy={categoriesTakenByOtherLines(lines, editing?.line?.id ?? null)}
        onSave={save}
        onDelete={remove}
        onClose={() => setEditing(null)}
      />
    </>
  );
}

/**
 * Qué se ve en la tarjeta de Ahorro (arriba del presupuesto): los destinos se
 * guardan en el renglón (también cuentan para el total); Inversiones y Ahorro
 * se guardan en el dispositivo, por titular.
 */
function SavingsCardSection({
  titularId,
  allocations,
  onToggleLine,
}: {
  titularId: string | null;
  allocations: BudgetLine[];
  onToggleLine: (line: BudgetLine) => void;
}) {
  const { prefs, setPref } = useSavingsCardPrefs(titularId);
  const fixed: { key: keyof SavingsCardPrefs; name: string; detail: string }[] = [
    { key: "showInvestments", name: "Inversiones", detail: "Lo que sobra · en $" },
    { key: "showSavings", name: "Ahorro", detail: "El total · en US$" },
  ];
  return (
    <section className="space-y-2">
      <div className="px-1">
        <h2 className="text-[11px] font-bold uppercase tracking-[0.16em] text-muted-foreground">
          Tarjeta de Ahorro
        </h2>
        <p className="text-[12px] text-muted-foreground">Qué se ve debajo del total del mes</p>
      </div>
      <div className="overflow-hidden rounded-[20px] border border-border bg-card [&>*:not(:last-child)]:border-b [&>*:not(:last-child)]:border-border">
        {allocations.map((line) => (
          <SwitchRow
            key={line.id}
            name={line.name}
            detail={`Destino · en ${line.currency === "USD" ? "US$" : "$"}`}
            checked={line.is_investment}
            onChange={() => onToggleLine(line)}
          />
        ))}
        {fixed.map((f) => (
          <SwitchRow
            key={f.key}
            name={f.name}
            detail={f.detail}
            checked={prefs[f.key]}
            onChange={() => setPref(f.key, !prefs[f.key])}
          />
        ))}
      </div>
    </section>
  );
}

function SwitchRow({
  name,
  detail,
  checked,
  onChange,
}: {
  name: string;
  detail: string;
  checked: boolean;
  onChange: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3 px-4 py-3">
      <span className="min-w-0">
        <span className="block truncate text-[14px] font-medium text-foreground">{name}</span>
        <span className="block truncate text-[12px] text-muted-foreground">{detail}</span>
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={`Mostrar ${name} en la tarjeta de Ahorro`}
        onClick={onChange}
        className={cn(
          "relative inline-flex h-6 w-11 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200",
          checked ? "bg-primary" : "bg-input"
        )}
      >
        <span
          className={cn(
            "pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow-lg transition-transform duration-200",
            checked ? "translate-x-5" : "translate-x-0"
          )}
        />
      </button>
    </div>
  );
}

/**
 * Selección de categorías en chips (cada madre seguida de sus subcategorías).
 * Las que ya usa otro renglón aparecen deshabilitadas con su nombre.
 */
function CategoryChips({
  categories,
  selected,
  takenBy,
  multiple,
  onChange,
}: {
  categories: Category[];
  selected: string[];
  takenBy: Map<string, string>;
  multiple: boolean;
  onChange: (ids: string[]) => void;
}) {
  const chosen = new Set(selected);
  function toggle(id: string) {
    if (chosen.has(id)) onChange(selected.filter((s) => s !== id));
    else onChange(multiple ? [...selected, id] : [id]);
  }
  return (
    <div className="flex flex-wrap gap-1.5">
      {nestCategories(categories).map(({ category: c, depth }) => {
        const other = takenBy.get(c.id);
        const active = chosen.has(c.id);
        return (
          <button
            key={c.id}
            type="button"
            aria-pressed={active}
            disabled={other != null && !active}
            onClick={() => toggle(c.id)}
            className={cn(
              fieldOption(active),
              "px-2.5 py-1.5 text-[12.5px] disabled:cursor-not-allowed disabled:opacity-45",
              depth ? "font-medium" : undefined
            )}
          >
            {c.emoji} {c.name}
            {other != null && !active ? (
              <span className="font-normal"> — en {other}</span>
            ) : null}
          </button>
        );
      })}
    </div>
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

function LineSheet({
  editing,
  categories,
  canPickCategory,
  canPickMultiple,
  takenBy,
  onSave,
  onDelete,
  onClose,
}: {
  editing: Editing;
  categories: Category[];
  canPickCategory: boolean;
  canPickMultiple: boolean;
  /** Categoría → renglón que ya la usa (no se puede elegir en otro). */
  takenBy: Map<string, string>;
  onSave: (line: BudgetLine | null, input: BudgetLineInput) => void;
  onDelete: (line: BudgetLine) => void;
  onClose: () => void;
}) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const line = editing?.line ?? null;
  const [form, setForm] = useState<BudgetLineInput>({
    name: line?.name ?? "",
    kind: line?.kind ?? editing?.kind ?? "expense",
    currency: line?.currency ?? "ARS",
    default_amount: line ? Number(line.default_amount) : 0,
    is_investment: line?.is_investment ?? false,
    // Sin la migración 0023 no se manda (la columna no existe).
    category_ids: canPickCategory ? (line ? lineCategoryIds(line) : []) : undefined,
  });
  const set = (patch: Partial<BudgetLineInput>) => setForm((f) => ({ ...f, ...patch }));

  // Se aplica al instante y se cierra; si la acción falla, se revierte.
  function save() {
    const invalid = validateBudgetLine(form);
    if (invalid) {
      toast.error(invalid);
      return;
    }
    onSave(line, form);
    onClose();
  }

  function remove() {
    if (!line) return;
    onDelete(line);
    setConfirmDelete(false);
    onClose();
  }

  return (
    <>
      <Sheet open={editing != null && !confirmDelete} onOpenChange={(o) => !o && onClose()}>
        <SheetContent
          side="bottom"
          className="max-h-[92dvh] overflow-y-auto rounded-t-3xl pb-[env(safe-area-inset-bottom)]"
        >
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

            {canPickCategory && form.kind === "expense" && form.currency === "ARS" && (
              <div className="space-y-1.5">
                <Label>{canPickMultiple ? "Categorías (opcional)" : "Categoría (opcional)"}</Label>
                <p className="text-[12px] text-muted-foreground">
                  Lo que gastes con tarjeta en {canPickMultiple ? "esas categorías" : "esa categoría"}{" "}
                  (en el mes en que vence el resumen) le va restando al monto. Ej: Hogar con
                  Servicios + Expensas.
                </p>
                <CategoryChips
                  categories={categories}
                  selected={form.category_ids ?? []}
                  takenBy={takenBy}
                  multiple={canPickMultiple}
                  onChange={(ids) => set({ category_ids: ids })}
                />
              </div>
            )}

            {form.kind === "allocation" && (
              <label className="flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2.5">
                <span>
                  <span className="block text-[13px] font-semibold text-foreground">
                    Mostrar en la tarjeta de Ahorro
                  </span>
                  <span className="block text-[12px] text-muted-foreground">
                    Se suma al total del mes, arriba del presupuesto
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

            <Button className="btn-glass-primary h-10 w-full" onClick={save}>
              Guardar
            </Button>
            {line && (
              <Button
                variant="ghost"
                className="h-10 w-full text-destructive"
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
        pending={false}
        onConfirm={remove}
      />
    </>
  );
}
