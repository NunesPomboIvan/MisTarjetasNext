"use client";

import { useRef, useState } from "react";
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

/** Lugar elegido, null = "Omitir", undefined = se cerró sin elegir (no se hace nada). */
export type FundPick = string | null | undefined;

interface PickOptions {
  /** payment: "¿Desde dónde pagaste?". income: "¿Dónde entró la plata?". */
  kind: "payment" | "income";
  /** Qué se paga / cobra (ej. "Luz · $ 25.000,00"). */
  description?: string;
}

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
 * si se cerró. Sin lugares cargados no pregunta: devuelve null.
 */
export function useFundPicker() {
  const [state, setState] = useState<
    (PickOptions & { funds: MovementFundOption[]; lastFundId: string | null }) | null
  >(null);
  const resolver = useRef<((v: FundPick) => void) | null>(null);

  async function pick(options: PickOptions): Promise<FundPick> {
    const { funds, lastFundId } = await loadFunds(options.kind);
    if (funds.length === 0) return null;
    return new Promise<FundPick>((resolve) => {
      resolver.current = resolve;
      setState({ ...options, funds, lastFundId });
    });
  }

  function finish(v: FundPick) {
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
            Queda registrado en ese lugar con la fecha de hoy.
          </SheetDescription>
        </SheetHeader>
        <div className="space-y-3 px-4 pb-4">
          <div className="overflow-hidden rounded-[20px] border border-border bg-card [&>*:not(:last-child)]:border-b [&>*:not(:last-child)]:border-border">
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
          </div>
          <Button variant="ghost" className="h-10 w-full text-muted-foreground" onClick={() => finish(null)}>
            Omitir
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );

  return { pick, picker };
}
