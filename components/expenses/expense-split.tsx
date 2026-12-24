"use client";

import * as React from "react";
import { toast } from "sonner";
import { Check, Link2, Plus, Users, X } from "lucide-react";

import { Input } from "@/components/ui/input";
import { AmountInput } from "./amount-input";
import { InstallmentPresets } from "./installment-presets";
import { FIELD_CARD, FIELD_ROW } from "@/components/shared/field-styles";
import { personKey, splitShares, withPendingPerson, type SplitPerson } from "@/lib/credits/split";
import { splitInstallments } from "@/lib/credits/validate";
import { cn, formatCurrency } from "@/lib/utils";
import type { Currency } from "@/lib/supabase/database.types";

export interface ExpenseSplitValue {
  /** Con quiénes se divide (vacío = no se divide). */
  people: SplitPerson[];
  /** Nombre escrito y todavía sin agregar: al guardar cuenta como una persona más. */
  pendingName: string;
  /** Mi parte se descuenta y no se carga como crédito. */
  includeMe: boolean;
  /** Cuotas del crédito (null = las mismas que el consumo). */
  installments: number | null;
  /** Monto de cada cuota del crédito (null = la parte dividida en las cuotas). */
  perInstallment: number | null;
}

/** Parte de cada persona (la menor, si el redondeo deja una distinta). */
function personShare(value: ExpenseSplitValue, total: number): number | null {
  if (!(total > 0) || value.people.length === 0) return null;
  const shares = splitShares(total, value.people.length + (value.includeMe ? 1 : 0));
  return Math.min(...shares.slice(0, value.people.length));
}

/**
 * Error de la división, o null si está bien: las cuotas del crédito nunca
 * pueden sumar más que la parte que le corresponde a cada persona.
 */
export function expenseSplitError(value: ExpenseSplitValue, total: number): string | null {
  if (value.people.length === 0) return null;
  const share = personShare(value, total);
  if (share == null) return "Cargá el importe del consumo para dividirlo";
  if (value.perInstallment == null) return null;
  if (!(value.perInstallment > 0)) return "El monto de la cuota del crédito tiene que ser mayor a 0";
  const n = value.installments ?? 1;
  if (Math.round(value.perInstallment * n * 100) > Math.round(share * 100)) {
    return `Las cuotas del crédito no pueden sumar más que la parte de cada uno (${formatCurrency(share)})`;
  }
  return null;
}

/**
 * "Dividir con…" del alta de un consumo: se eligen una o varias personas (o
 * se agrega una nueva) y al guardar a cada una se le carga un crédito por su
 * parte, en las mismas cuotas que el consumo.
 */
export function ExpenseSplit({
  people,
  otherTitulares,
  value,
  onChange,
  total,
  installments,
  currency,
}: {
  /** Personas ya cargadas en créditos / deudas. */
  people: string[];
  otherTitulares: { id: string; name: string }[];
  value: ExpenseSplitValue;
  onChange: (next: ExpenseSplitValue) => void;
  /** Total del consumo (con descuento). */
  total: number;
  installments: number;
  currency: Currency;
}) {
  const [open, setOpen] = React.useState(value.people.length > 0);
  const newName = value.pendingName;
  // Con el nombre a medio agregar incluido: es lo que se va a guardar.
  const allPeople = withPendingPerson(value.people, newName, people, otherTitulares);
  const same = (a: string, b: string) => personKey(a) === personKey(b);
  const isPicked = (name: string) => value.people.some((p) => same(p.debtor, name));

  function toggle(p: SplitPerson) {
    onChange({
      ...value,
      people: isPicked(p.debtor)
        ? value.people.filter((x) => !same(x.debtor, p.debtor))
        : [...value.people, p],
    });
  }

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
    onChange({ ...value, people: allPeople, pendingName: "" });
  }

  function close() {
    setOpen(false);
    onChange({ ...value, people: [], pendingName: "" });
  }

  // Nombres nuevos (todavía no tienen créditos): también se muestran como chip.
  const extra = value.people
    .filter((p) => !p.counterpartTitularId && !people.some((x) => same(x, p.debtor)))
    .map((p) => p.debtor);
  // Cuotas del crédito: las del consumo, salvo que se elijan otras.
  const n = Math.max(1, value.installments ?? (installments || 1));
  const share = personShare({ ...value, people: allPeople }, total);
  const autoPer = share != null ? splitInstallments(share, n)[0] : null;
  const per = value.perInstallment ?? autoPer;
  const creditTotal = value.perInstallment != null ? value.perInstallment * n : share;
  const error = expenseSplitError({ ...value, people: allPeople, installments: n }, total);

  const chip = (on: boolean) =>
    cn(
      "inline-flex max-w-full items-center gap-1 rounded-lg border px-2.5 py-1 text-[13px] font-semibold transition-colors",
      on
        ? "border-primary bg-primary/10 text-primary"
        : "border-border bg-transparent text-muted-foreground hover:text-foreground"
    );

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cn(FIELD_ROW, "flex w-full items-center gap-2 text-left text-muted-foreground transition-colors hover:text-foreground")}
      >
        <Users className="shrink-0 text-primary" />
        <span className="flex-1">Dividir con otras personas</span>
        <Plus className="shrink-0" />
      </button>
    );
  }

  return (
    <div className={cn(FIELD_CARD, "space-y-2.5 px-3 py-2.5")}>
      <div className="flex items-center gap-2">
        <Users className="h-3.5 w-3.5 shrink-0 text-primary" />
        <span className="flex-1 text-[13px] font-semibold text-foreground">Dividir con</span>
        <button
          type="button"
          onClick={close}
          aria-label="No dividir"
          className="flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground transition-colors hover:text-foreground"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {(otherTitulares.length > 0 || people.length > 0 || extra.length > 0) && (
        <div className="flex flex-wrap gap-1.5">
          {otherTitulares.map((t) => (
            <button
              key={t.id}
              type="button"
              aria-pressed={isPicked(t.name)}
              className={chip(isPicked(t.name))}
              onClick={() => toggle({ debtor: t.name, counterpartTitularId: t.id })}
            >
              <Link2 className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{t.name}</span>
            </button>
          ))}
          {[...people, ...extra].map((p) => (
            <button
              key={p}
              type="button"
              aria-pressed={isPicked(p)}
              className={chip(isPicked(p))}
              onClick={() => toggle({ debtor: p })}
            >
              {isPicked(p) && <Check className="h-3.5 w-3.5 shrink-0" />}
              <span className="truncate">{p}</span>
            </button>
          ))}
        </div>
      )}

      <div className="flex gap-2">
        <Input
          value={newName}
          maxLength={40}
          placeholder="Agregar otra persona"
          aria-label="Agregar otra persona"
          onChange={(e) => onChange({ ...value, pendingName: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              addName();
            }
          }}
          className="h-9 rounded-lg border-border bg-transparent text-[13px] font-semibold dark:bg-transparent"
        />
        <button
          type="button"
          aria-label="Agregar persona"
          disabled={!newName.trim()}
          onClick={addName}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border text-primary transition-colors disabled:opacity-40"
        >
          <Plus className="h-4 w-4" />
        </button>
      </div>

      <label className="flex cursor-pointer items-center gap-2">
        <input
          type="checkbox"
          checked={value.includeMe}
          onChange={(e) => onChange({ ...value, includeMe: e.target.checked })}
          className="h-3.5 w-3.5 rounded border-border accent-primary"
        />
        <span className="text-[13px] font-semibold text-foreground">Me incluyo</span>
        <span className="text-[11px] text-muted-foreground">(mi parte no se carga)</span>
      </label>

      {allPeople.length > 0 && (
        <div className="space-y-2 border-t border-border/60 pt-2.5">
          <p className="text-[11px] font-semibold text-muted-foreground">Cuotas del crédito</p>
          <InstallmentPresets
            value={n}
            onChange={(next) => onChange({ ...value, installments: next })}
            size="sm"
          />
          <div className="flex items-center gap-2">
            <span className="flex-1 text-[13px] font-semibold text-foreground">Monto por cuota</span>
            <div className="w-40 [&_input]:h-9 [&_input]:rounded-lg [&_input]:bg-transparent [&_input]:text-right [&_input]:text-[13px] [&_input]:font-semibold dark:[&_input]:bg-transparent">
              <AmountInput
                value={per}
                onChange={(v) => onChange({ ...value, perInstallment: v ?? null })}
                prefix={currency === "USD" ? "US$" : "$"}
                invalid={!!error}
              />
            </div>
          </div>
          {value.perInstallment != null && (
            <button
              type="button"
              onClick={() => onChange({ ...value, perInstallment: null })}
              className="text-[11px] font-semibold text-primary"
            >
              Dividir la parte en partes iguales
            </button>
          )}
          {error ? (
            <p className="text-[11px] font-medium text-destructive">{error}</p>
          ) : (
            share != null &&
            creditTotal != null && (
              <p className="text-[11px] text-muted-foreground">
                {allPeople.length === 1 ? `${allPeople[0].debtor} te debe` : "Cada uno te debe"}{" "}
                <span className="font-semibold text-foreground">{formatCurrency(creditTotal, currency)}</span>
                {n > 1 && per != null && (
                  <>
                    {" "}en {n} cuotas de{" "}
                    <span className="font-semibold text-foreground">{formatCurrency(per, currency)}</span>
                  </>
                )}
                {creditTotal < share - 0.005 && <> (le corresponde {formatCurrency(share, currency)})</>}
                . Se carga en Créditos.
              </p>
            )
          )}
        </div>
      )}
    </div>
  );
}
