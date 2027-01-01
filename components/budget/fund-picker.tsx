"use client";

import { useRef, useState } from "react";
import { CreditCard } from "lucide-react";
import { listMovementFunds, type MovementFundOption } from "@/actions/movements";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { FUND_COLOR, FUND_ICON, FundIconRow } from "@/components/budget/funds-sheet";
import { fundForBank } from "@/lib/budget/bank-fund";
import { CARD_TYPE_LABEL } from "@/lib/cards/card-type-label";
import type { CardType } from "@/lib/supabase/database.types";

/** Lugar elegido, null = "Omitir", undefined = se cerró sin elegir (no se hace nada). */
export type FundPick = string | null | undefined;
/** Con tarjetas (pagar un servicio): también puede ser una tarjeta. */
export type PaymentPick = FundPick | { cardId: string };

/** Tarjeta de crédito para pagar un servicio. */
export interface PickerCard {
  id: string;
  name: string;
  lastFour: string;
  type?: CardType;
  color?: string | null;
}

interface PickOptions {
  /** payment: "¿Desde dónde pagaste?". income: "¿Dónde entró la plata?". */
  kind: "payment" | "income";
  /** Qué se paga / cobra (ej. "Luz · $ 25.000,00"). */
  description?: string;
  /**
   * Banco de la tarjeta cuyo resumen se paga: si hay un lugar de ese banco
   * se usa sin preguntar.
   */
  bank?: string | null;
  /** Se usó el lugar del mismo banco sin preguntar. */
  onAutoPick?: (fundName: string) => void;
}

interface PaymentPickOptions {
  description?: string;
  /** Tarjetas de crédito (sección "Tarjetas", arriba). */
  cards: PickerCard[];
  /** La del servicio: va primero. */
  preferredCardId?: string | null;
}

type PickerState = PickOptions & {
  funds: MovementFundOption[];
  lastFundId: string | null;
  cards: PickerCard[];
};

// Los lugares cambian poco: se reusan unos segundos entre toques seguidos.
const cache = new Map<string, { at: number; data: Promise<Awaited<ReturnType<typeof listMovementFunds>>> }>();
function loadFunds(kind: "payment" | "income") {
  const hit = cache.get(kind);
  if (hit && Date.now() - hit.at < 30_000) return hit.data;
  const data = listMovementFunds(kind).catch(() => ({ funds: [], lastFundId: null }));
  cache.set(kind, { at: Date.now(), data });
  return data;
}

/**
 * Selector opcional del lugar (dinero disponible) al marcar algo como
 * pagado o cobrado. `pick()` devuelve el lugar, null ("Omitir") o undefined
 * si se cerró. Sin lugares cargados no pregunta: devuelve null. Con `bank`
 * (resumen de tarjeta) usa el lugar del mismo banco, si hay uno solo.
 *
 * `pickPayment()` (pagar un servicio) suma las tarjetas de crédito arriba y
 * puede devolver `{ cardId }`. Con tarjetas pregunta aunque no haya lugares.
 */
export function useFundPicker() {
  const [state, setState] = useState<PickerState | null>(null);
  const resolver = useRef<((v: PaymentPick) => void) | null>(null);

  async function open(options: PickOptions, cards: PickerCard[]): Promise<PaymentPick> {
    const { funds, lastFundId } = await loadFunds(options.kind);
    if (funds.length === 0 && cards.length === 0) return null;
    return new Promise<PaymentPick>((resolve) => {
      resolver.current = resolve;
      setState({ ...options, funds, lastFundId, cards });
    });
  }

  async function pick(options: PickOptions): Promise<FundPick> {
    if (options.bank) {
      const { funds } = await loadFunds(options.kind);
      const same = fundForBank(options.bank, funds);
      if (same) {
        cache.clear();
        options.onAutoPick?.(same.name);
        return same.id;
      }
    }
    return (await open(options, [])) as FundPick;
  }

  async function pickPayment({ cards, preferredCardId, description }: PaymentPickOptions): Promise<PaymentPick> {
    // La del servicio, primero.
    const ordered = [...cards].sort(
      (a, b) => Number(b.id === preferredCardId) - Number(a.id === preferredCardId)
    );
    return open({ kind: "payment", description }, ordered);
  }

  function finish(v: PaymentPick) {
    resolver.current?.(v);
    resolver.current = null;
    setState(null);
    // Lo elegido pasa a ser el último usado.
    if (v) cache.clear();
  }

  // El último usado, primero.
  const ordered = state
    ? [...state.funds].sort((a, b) => Number(b.id === state.lastFundId) - Number(a.id === state.lastFundId))
    : [];

  const picker = (
    <Sheet open={state != null} onOpenChange={(o) => !o && finish(undefined)}>
      <SheetContent
        side="bottom"
        className="max-h-[92dvh] overflow-y-auto rounded-t-3xl pb-[env(safe-area-inset-bottom)]"
      >
        <SheetHeader>
          <SheetTitle>
            {state?.kind === "income" ? "¿Dónde entró la plata?" : "¿Desde dónde pagaste?"}
          </SheetTitle>
          <SheetDescription>
            {state?.description ? `${state.description}. ` : ""}
            {state?.cards.length
              ? "Con una tarjeta se carga el consumo; desde un lugar queda registrado ahí. Con la fecha de hoy."
              : "Queda registrado en ese lugar con la fecha de hoy."}
          </SheetDescription>
        </SheetHeader>
        <div className="space-y-3 px-4 pb-4">
          {state?.cards.length ? (
            <PickerSection title="Tarjetas">
              {state.cards.map((c) => (
                <FundIconRow
                  key={c.id}
                  icon={CreditCard}
                  color={c.color || "#6366f1"}
                  label={c.name}
                  subtitle={[c.type ? CARD_TYPE_LABEL[c.type] : null, c.lastFour ? `•••• ${c.lastFour}` : null]
                    .filter(Boolean)
                    .join(" · ")}
                  onClick={() => finish({ cardId: c.id })}
                />
              ))}
            </PickerSection>
          ) : null}
          {ordered.length > 0 ? (
            <PickerSection title={state?.cards.length ? "Dinero disponible" : undefined}>
              {ordered.map((f) => (
                <FundIconRow
                  key={f.id}
                  icon={FUND_ICON[f.kind]}
                  color={FUND_COLOR[f.kind]}
                  label={f.name}
                  subtitle={[
                    f.currency === "USD" ? "Dólares" : "Pesos",
                    f.id === state?.lastFundId ? "Último usado" : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                  onClick={() => finish(f.id)}
                />
              ))}
            </PickerSection>
          ) : null}
          <Button variant="ghost" className="h-10 w-full text-muted-foreground" onClick={() => finish(null)}>
            Omitir
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );

  return { pick, pickPayment, picker };
}

function PickerSection({ title, children }: { title?: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2">
      {title ? (
        <h3 className="px-1 text-[11px] font-bold uppercase tracking-[0.16em] text-muted-foreground">{title}</h3>
      ) : null}
      <div className="overflow-hidden rounded-[20px] border border-border bg-card [&>*:not(:last-child)]:border-b [&>*:not(:last-child)]:border-border">
        {children}
      </div>
    </section>
  );
}
