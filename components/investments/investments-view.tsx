"use client";

import { useLayoutEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { Check, Plus, Trash2 } from "lucide-react";
import {
  createInvestment,
  deleteInvestment,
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
import { cn, formatCurrency } from "@/lib/utils";
import { useOptimisticPatches } from "@/lib/hooks/use-optimistic-patches";
import type { Currency, Investment, InvestmentColor, InvestmentKind } from "@/lib/supabase/database.types";
import {
  INVESTMENT_COLORS,
  INVESTMENT_KINDS,
  investmentColor,
  investmentIcon,
  nextInvestmentColor,
} from "@/lib/investments/style";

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
          kind: p.input.kind,
          color: p.input.color ?? nextInvestmentColor(out.map((r) => r.color)),
          sort_order: out.length,
          created_at: now,
          updated_at: now,
        },
      ];
    } else if (p.type === "update") {
      out = out.map((r) =>
        r.id === p.id
          ? {
              ...r,
              name: p.input.name.trim(),
              currency: p.input.currency,
              amount: p.input.amount,
              kind: p.input.kind,
              color: p.input.color ?? r.color,
              updated_at: now,
            }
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

/** "15.296.522,03" → ["15.296.522", ",03"] (sin símbolo). */
function splitAmount(n: number): [string, string] {
  const s = new Intl.NumberFormat("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
  const i = s.lastIndexOf(",");
  return [s.slice(0, i), s.slice(i)];
}

/** Texto en una sola línea: si no entra, achica la fuente (hasta 11 px). */
function FitText({ children, size, className }: { children: string; size: number; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => {
      let px = size;
      el.style.fontSize = `${px}px`;
      while (el.scrollWidth > el.clientWidth && px > 11) {
        px -= 0.5;
        el.style.fontSize = `${px}px`;
      }
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [children, size]);
  return (
    <span ref={ref} className={cn("block overflow-hidden whitespace-nowrap", className)} style={{ fontSize: size }}>
      {children}
    </span>
  );
}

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

  const values = rows.map((r) => both(Number(r.amount), r.currency, rate));
  // Sin TC, los totales sólo suman lo que está en cada moneda.
  const totalArs = rate
    ? values.reduce((s, v) => s + (v.ars ?? 0), 0)
    : rows.filter((r) => r.currency === "ARS").reduce((s, r) => s + Number(r.amount), 0);
  const totalUsd = rate
    ? values.reduce((s, v) => s + (v.usd ?? 0), 0)
    : rows.filter((r) => r.currency === "USD").reduce((s, r) => s + Number(r.amount), 0);

  // % en dólares: lo que está en US$ (pasado a pesos con el TC) sobre el total.
  const usdArs = rows.reduce((s, r, i) => s + (r.currency === "USD" ? (values[i].ars ?? 0) : 0), 0);
  const usdShare = rate && totalArs > 0 ? (usdArs / totalArs) * 100 : null;
  // De mayor a menor (en pesos; sin TC, los dólares van por su importe).
  const sorted = rows
    .map((row, i) => ({ row, ars: values[i].ars }))
    .sort((a, b) => (b.ars ?? Number(b.row.amount)) - (a.ars ?? Number(a.row.amount)));

  function save(row: Investment | null, input: InvestmentInput) {
    if (row) mutate({ type: "update", id: row.id, input }, () => updateInvestment(row.id, input));
    else
      mutate({ type: "create", tempId: `${TEMP}${crypto.randomUUID()}`, input }, () =>
        createInvestment(input)
      );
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
      {/* Totales: pesos y dólares, cuánto hay en cada moneda y el dólar. */}
      <section className="rounded-[24px] border border-border/60 bg-card p-4">
        <TotalRow
          badge="$"
          badgeColor="#2F5BD3"
          amount={totalArs}
          className="text-foreground"
          centsClassName="text-muted-foreground"
        />
        <div className="my-3 h-px bg-border/70" />
        <TotalRow
          badge="US$"
          badgeColor="#0C7A67"
          amount={totalUsd}
          className="text-[#0B6E5C] dark:text-[#3FC9AE]"
          centsClassName="text-[#0B6E5C]/60 dark:text-[#3FC9AE]/60"
        />
        <div className="mt-4 grid grid-cols-3 gap-2">
          <Block label="US$" value={usdShare != null ? `${Math.round(usdShare)}%` : "—"} bg="#DDF4EF" fg="#0B6E5C" />
          <Block
            label="$"
            value={usdShare != null ? `${100 - Math.round(usdShare)}%` : "—"}
            bg="#E3EAFC"
            fg="#1F45B0"
          />
          <Link href="/settings/tipo-cambio" className="block transition-transform active:scale-95">
            <Block
              label="Dólar ›"
              value={rate ? fmtRate(rate) : "Configurar"}
              bg="#FDEFD6"
              fg="#6A4200"
            />
          </Link>
        </div>
      </section>

      <section className="space-y-2">
        <h2 className="px-1 text-[11px] font-bold uppercase tracking-[0.16em] text-muted-foreground">
          Mis inversiones
        </h2>
        <div className="grid auto-rows-[112px] grid-cols-2 gap-[10px]">
          {sorted.map(({ row, ars }, i) => {
            const n = sorted.length;
            // La más grande, alta a la izquierda (con 1 sola, todo el ancho;
            // con 2, las dos altas). Si sobra una al final, todo el ancho.
            const tall = n >= 2 && (i === 0 || (n === 2 && i === 1));
            const wide = n === 1 || (n > 3 && i === n - 1 && (n - 3) % 2 === 1);
            const color = investmentColor(row.color, i);
            const Icon = investmentIcon(row.kind);
            const share = ars != null && totalArs > 0 && (rate || row.currency === "ARS")
              ? (ars / totalArs) * 100
              : null;
            return (
              <button
                key={row.id}
                type="button"
                onClick={() => edit(row)}
                className={cn(
                  "flex min-w-0 flex-col justify-between rounded-[24px] p-3.5 text-left transition-transform active:scale-[0.97]",
                  tall && "row-span-2",
                  wide && "col-span-2"
                )}
                style={{ background: color.bg, color: color.fg }}
              >
                <span className="flex items-start justify-between gap-2">
                  <span
                    className="flex h-9 w-9 items-center justify-center rounded-full"
                    style={{ background: `${color.fg}26` }}
                  >
                    <Icon className="h-[18px] w-[18px]" strokeWidth={1.8} />
                  </span>
                  {share != null && (
                    <span className="text-[13px] font-bold tabular-nums">{Math.round(share)}%</span>
                  )}
                </span>
                <span className="block min-w-0">
                  <span className="block truncate text-[13.5px] font-medium" style={{ color: `${color.fg}BF` }}>
                    {row.name}
                  </span>
                  <FitText size={tall ? 17 : 16} className="font-bold tabular-nums">
                    {formatCurrency(Number(row.amount), row.currency)}
                  </FitText>
                </span>
              </button>
            );
          })}
        </div>
        <button
          type="button"
          onClick={() => setEditing({ row: null })}
          className="flex h-[52px] w-full items-center justify-center gap-2 rounded-[18px] border-2 border-dashed border-[#2F5BD3]/35 text-[14px] font-semibold text-[#2F5BD3] transition-colors hover:bg-[#2F5BD3]/5 dark:text-[#7DA0FF]"
        >
          <Plus className="h-4 w-4" strokeWidth={2.4} />
          Agregar inversión
        </button>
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
        usedColors={rows.map((r) => r.color)}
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
  usedColors,
  onSave,
  onDelete,
  onClose,
}: {
  editing: Editing;
  rate: number | null;
  usedColors: (InvestmentColor | null)[];
  onSave: (row: Investment | null, input: InvestmentInput) => void;
  onDelete: (row: Investment) => void;
  onClose: () => void;
}) {
  const row = editing?.row ?? null;
  const [name, setName] = useState(row?.name ?? "");
  const [currency, setCurrency] = useState<Currency>(row?.currency ?? "ARS");
  const [amount, setAmount] = useState<number | undefined>(row ? Number(row.amount) : undefined);
  const [kind, setKind] = useState<InvestmentKind>(row?.kind ?? "other");
  // Nueva: el primer color libre (se puede cambiar).
  const [color, setColor] = useState<InvestmentColor | null>(
    row ? row.color : editing ? nextInvestmentColor(usedColors) : null
  );
  const [confirmDelete, setConfirmDelete] = useState(false);

  const other = amount != null && rate ? both(amount, currency, rate) : null;

  function submit() {
    if (!name.trim()) return toast.error("Poné un nombre");
    onSave(row, { name, currency, amount: amount ?? 0, kind, color });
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
              <Label>Tipo</Label>
              <div className="grid grid-cols-4 gap-2">
                {INVESTMENT_KINDS.map((k) => (
                  <button
                    key={k.key}
                    type="button"
                    aria-pressed={kind === k.key}
                    className={cn(fieldOption(kind === k.key), "flex flex-col items-center gap-1 px-1 py-2 text-center")}
                    onClick={() => setKind(k.key)}
                  >
                    <k.icon className="h-5 w-5" strokeWidth={1.8} />
                    <span className="text-[12px]">{k.label}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label>Color</Label>
              <div className="flex items-center gap-3">
                {INVESTMENT_COLORS.map((c) => {
                  const on = color === c.key;
                  return (
                    <button
                      key={c.key}
                      type="button"
                      aria-label={c.label}
                      aria-pressed={on}
                      title={c.label}
                      onClick={() => setColor(c.key)}
                      className={cn(
                        "flex h-9 w-9 items-center justify-center rounded-full transition-transform active:scale-90",
                        on && "ring-2 ring-foreground ring-offset-2 ring-offset-background"
                      )}
                      style={{ background: c.bg, color: c.fg }}
                    >
                      {on && <Check className="h-4 w-4" strokeWidth={2.6} />}
                    </button>
                  );
                })}
              </div>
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

const fmtRate = (n: number) =>
  new Intl.NumberFormat("es-AR", {
    style: "currency",
    currency: "ARS",
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(n);

/** Fila de total: círculo con la moneda y el monto sin símbolo (centavos más chicos). */
function TotalRow({
  badge,
  badgeColor,
  amount,
  className,
  centsClassName,
}: {
  badge: string;
  badgeColor: string;
  amount: number;
  className: string;
  centsClassName: string;
}) {
  const [int, cents] = splitAmount(amount);
  return (
    <div className="flex items-center gap-3">
      <span
        className={cn(
          "flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full font-bold text-white",
          badge.length > 1 ? "text-[11px]" : "text-[16px]"
        )}
        style={{ background: badgeColor }}
      >
        {badge}
      </span>
      <p className={cn("min-w-0 font-display font-bold leading-none tracking-tight tabular-nums", className)}>
        <span className="text-[26px]">{int}</span>
        <span className={cn("text-[18px]", centsClassName)}>{cents}</span>
      </p>
    </div>
  );
}

function Block({ label, value, bg, fg }: { label: string; value: string; bg: string; fg: string }) {
  return (
    <div className="rounded-[12px] px-2 py-2.5 text-center" style={{ background: bg, color: fg }}>
      <p className="text-[11px] font-medium">{label}</p>
      <p className="truncate text-[15px] font-bold tabular-nums">{value}</p>
    </div>
  );
}
