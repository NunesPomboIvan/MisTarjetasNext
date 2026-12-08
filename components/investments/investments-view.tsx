"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { ArrowDown, ArrowUp, ChevronRight, Plus, Trash2 } from "lucide-react";
import {
  createInvestment,
  deleteInvestment,
  reorderInvestments,
  updateInvestment,
  type InvestmentInput,
} from "@/actions/investments";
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
import { cn, formatCurrency, formatDate } from "@/lib/utils";
import { useOptimisticPatches } from "@/lib/hooks/use-optimistic-patches";
import type { Currency, Investment } from "@/lib/supabase/database.types";

type Patch =
  | { type: "create"; tempId: string; input: InvestmentInput }
  | { type: "update"; id: string; input: InvestmentInput }
  | { type: "delete"; id: string }
  | { type: "reorder"; ids: string[] };

const TEMP = "temp-";
const isTemp = (id: string) => id.startsWith(TEMP);

function applyPatches(rows: Investment[], patches: Patch[]): Investment[] {
  let out = rows;
  for (const p of patches) {
    const now = new Date().toISOString();
    if (p.type === "create") {
      out = [
        ...out,
        {
          id: p.tempId,
          user_id: "",
          name: p.input.name.trim(),
          currency: p.input.currency,
          amount: p.input.amount,
          sort_order: out.length,
          created_at: now,
          updated_at: now,
        },
      ];
    } else if (p.type === "update") {
      out = out.map((r) =>
        r.id === p.id
          ? { ...r, name: p.input.name.trim(), currency: p.input.currency, amount: p.input.amount, updated_at: now }
          : r
      );
    } else if (p.type === "delete") {
      out = out.filter((r) => r.id !== p.id);
    } else {
      const pos = new Map(p.ids.map((id, i) => [id, i]));
      out = [...out].sort((a, b) => (pos.get(a.id) ?? 0) - (pos.get(b.id) ?? 0));
    }
  }
  return out;
}

/** Importe en pesos y en dólares (con el TC; sin TC, sólo el propio). */
function both(amount: number, currency: Currency, rate: number | null) {
  if (currency === "ARS") return { ars: amount, usd: rate ? amount / rate : null };
  return { ars: rate ? amount * rate : null, usd: amount };
}

type Editing = { row: Investment | null } | null;

export function InvestmentsView({
  investments: serverRows,
  rate,
}: {
  investments: Investment[];
  /** Tipo de cambio general (ARS por 1 USD); null = sin configurar. */
  rate: number | null;
}) {
  const server = useMemo(
    () => serverRows.map((r) => ({ ...r, amount: Number(r.amount) })),
    [serverRows]
  );
  const [rows, mutate] = useOptimisticPatches<Investment[], Patch>(server, applyPatches);
  const [editing, setEditing] = useState<Editing>(null);
  const pending = rows.some((r) => isTemp(r.id));

  const values = rows.map((r) => both(Number(r.amount), r.currency, rate));
  // Sin TC, los totales sólo suman lo que está en cada moneda.
  const totalArs = rate
    ? values.reduce((s, v) => s + (v.ars ?? 0), 0)
    : rows.filter((r) => r.currency === "ARS").reduce((s, r) => s + Number(r.amount), 0);
  const totalUsd = rate
    ? values.reduce((s, v) => s + (v.usd ?? 0), 0)
    : rows.filter((r) => r.currency === "USD").reduce((s, r) => s + Number(r.amount), 0);

  function save(row: Investment | null, input: InvestmentInput) {
    if (row) mutate({ type: "update", id: row.id, input }, () => updateInvestment(row.id, input));
    else
      mutate({ type: "create", tempId: `${TEMP}${crypto.randomUUID()}`, input }, () =>
        createInvestment(input)
      );
  }

  function move(index: number, delta: -1 | 1) {
    const ids = rows.map((r) => r.id);
    const target = index + delta;
    if (target < 0 || target >= ids.length) return;
    [ids[index], ids[target]] = [ids[target], ids[index]];
    mutate({ type: "reorder", ids }, () => reorderInvestments(ids));
  }

  function edit(row: Investment) {
    if (isTemp(row.id)) {
      toast.info("Guardando… probá de nuevo en un momento");
      return;
    }
    setEditing({ row });
  }

  return (
    <>
      {/* Total en las dos monedas */}
      <section className="rounded-[24px] border border-border bg-card p-5">
        <p className="text-[12px] font-medium text-muted-foreground">
          {rate ? "Total invertido" : "Total en pesos"}
        </p>
        <p className="font-display text-[30px] font-bold leading-tight tracking-tight tabular-nums text-foreground">
          {formatCurrency(totalArs, "ARS")}
        </p>
        <p className="mt-0.5 text-[16px] font-semibold tabular-nums text-muted-foreground">
          {rate ? "≈ " : "Total en dólares: "}
          {formatCurrency(totalUsd, "USD")}
        </p>
        <Link
          href="/settings/tipo-cambio"
          className="mt-3 inline-flex items-center gap-1 text-[12px] font-medium text-primary"
        >
          {rate ? `Tipo de cambio: ${formatCurrency(rate, "ARS")}` : "Configurá el tipo de cambio para ver todo junto"}
          <ChevronRight className="h-3.5 w-3.5" />
        </Link>
      </section>

      <section className="space-y-2">
        <h2 className="px-1 text-[11px] font-bold uppercase tracking-[0.16em] text-muted-foreground">
          Mis inversiones
        </h2>
        <div className="overflow-hidden rounded-[20px] border border-border bg-card [&>*:not(:last-child)]:border-b [&>*:not(:last-child)]:border-border">
          {rows.map((row, i) => {
            const v = values[i];
            const other = row.currency === "ARS" ? v.usd : v.ars;
            const share = rate && totalArs > 0 && v.ars != null ? (v.ars / totalArs) * 100 : null;
            return (
              <div key={row.id} className="flex items-center gap-1 pl-4 pr-2">
                <button
                  type="button"
                  onClick={() => edit(row)}
                  className="flex min-w-0 flex-1 items-center gap-2 py-3 text-left"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] font-medium text-foreground">
                      {row.name}
                    </span>
                    <span className="block truncate text-[12px] text-muted-foreground">
                      {[
                        share != null ? `${Math.round(share)}%` : null,
                        `Actualizado ${formatDate(new Date(row.updated_at), "d MMM")}`,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </span>
                  <span className="flex-shrink-0 text-right">
                    <span className="block text-[14px] font-semibold tabular-nums text-foreground">
                      {formatCurrency(Number(row.amount), row.currency)}
                    </span>
                    {other != null && (
                      <span className="block text-[12px] tabular-nums text-muted-foreground">
                        ≈ {formatCurrency(other, row.currency === "ARS" ? "USD" : "ARS")}
                      </span>
                    )}
                  </span>
                </button>
                <IconBtn label="Subir" disabled={pending || i === 0} onClick={() => move(i, -1)}>
                  <ArrowUp />
                </IconBtn>
                <IconBtn
                  label="Bajar"
                  disabled={pending || i === rows.length - 1}
                  onClick={() => move(i, 1)}
                >
                  <ArrowDown />
                </IconBtn>
              </div>
            );
          })}
          <button
            type="button"
            onClick={() => setEditing({ row: null })}
            className="flex w-full items-center gap-2 px-4 py-3 text-[14px] font-medium text-primary transition-colors hover:bg-muted/50"
          >
            <Plus className="h-4 w-4" />
            Agregar inversión
          </button>
        </div>
        {rows.length === 0 && (
          <p className="px-1 text-[12px] text-muted-foreground">
            Agregá un renglón por cada inversión (plazo fijo, FCI, dólares, cripto…) y actualizá su
            importe cuando quieras.
          </p>
        )}
      </section>

      <InvestmentSheet
        key={editing ? (editing.row?.id ?? "new") : "none"}
        editing={editing}
        rate={rate}
        onSave={save}
        onDelete={(row) => mutate({ type: "delete", id: row.id }, () => deleteInvestment(row.id))}
        onClose={() => setEditing(null)}
      />
    </>
  );
}

function InvestmentSheet({
  editing,
  rate,
  onSave,
  onDelete,
  onClose,
}: {
  editing: Editing;
  rate: number | null;
  onSave: (row: Investment | null, input: InvestmentInput) => void;
  onDelete: (row: Investment) => void;
  onClose: () => void;
}) {
  const row = editing?.row ?? null;
  const [name, setName] = useState(row?.name ?? "");
  const [currency, setCurrency] = useState<Currency>(row?.currency ?? "ARS");
  const [amount, setAmount] = useState<number | undefined>(row ? Number(row.amount) : undefined);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const other = amount != null && rate ? both(amount, currency, rate) : null;

  function submit() {
    if (!name.trim()) return toast.error("Poné un nombre");
    onSave(row, { name, currency, amount: amount ?? 0 });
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
            <SheetTitle>{row ? row.name : "Nueva inversión"}</SheetTitle>
            <SheetDescription>
              {row ? "Actualizá el importe que tiene hoy." : "Un renglón con lo que tenés invertido."}
            </SheetDescription>
          </SheetHeader>

          <div className="space-y-4 px-4 pb-4">
            <div className="space-y-1.5">
              <Label htmlFor="inv-name">Nombre</Label>
              <Input
                id="inv-name"
                value={name}
                maxLength={40}
                placeholder="Ej: Plazo fijo, FCI, Dólares"
                autoFocus={!row}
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
              <Label>Importe</Label>
              <AmountInput
                value={amount}
                onChange={setAmount}
                prefix={currency === "USD" ? "u$s" : "$"}
                size="lg"
                autoFocus={row != null}
              />
              {other && (
                <p className="text-[12px] text-muted-foreground">
                  ≈{" "}
                  {currency === "ARS"
                    ? formatCurrency(other.usd ?? 0, "USD")
                    : formatCurrency(other.ars ?? 0, "ARS")}
                </p>
              )}
            </div>

            <Button className="btn-glass-primary h-10 w-full" onClick={submit}>
              Guardar
            </Button>
            {row && (
              <Button
                variant="ghost"
                className="h-10 w-full text-destructive"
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
        title="¿Eliminar inversión?"
        description={row ? `${row.name}: ${formatCurrency(Number(row.amount), row.currency)}` : ""}
        pending={false}
        onConfirm={() => {
          if (row) onDelete(row);
          setConfirmDelete(false);
          onClose();
        }}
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
