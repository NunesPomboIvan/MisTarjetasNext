"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Loader2 } from "lucide-react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { toggleCardPeriodPaid } from "@/actions/cards";
import { cn, formatDate } from "@/lib/utils";
import { parseLocalDate } from "@/lib/periods/calculate";
import { useFundPicker } from "@/components/budget/fund-picker";

interface CardPeriodPaidToggleProps {
  cardId: string;
  periodKey: string;
  paid: boolean;
  paidDate: string | null;
  /** "onColor": chip translúcido para fondos de color (gradiente de la tarjeta). Default "neutral". */
  tone?: "neutral" | "onColor";
  /** Total del resumen en pesos: con él se puede elegir desde dónde se pagó. */
  amount?: number;
  /** Banco de la tarjeta: si hay un lugar de ese banco, se paga desde ahí. */
  bank?: string;
}

/** Vibración liviana al togglear (no-op donde no está soportado). */
function haptic() {
  try {
    navigator.vibrate?.(10);
  } catch {
    /* ignore */
  }
}

/**
 * Chip compacto de estado del período: "Pagado" / "Marcar pagado".
 * Reemplaza a la fila completa con checkbox. La lógica, el estado y la
 * persistencia son idénticos: se sigue escribiendo en `card_period_payments`
 * y se refleja al instante en /periodos.
 */
export function CardPeriodPaidToggle({
  cardId,
  periodKey,
  paid,
  paidDate,
  tone = "neutral",
  amount,
  bank,
}: CardPeriodPaidToggleProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [confirmOpen, setConfirmOpen] = useState(false);

  const { pick, picker } = useFundPicker();

  async function apply(next: boolean) {
    // Al pagar: "¿Desde dónde pagaste?" (opcional). Cerrar = no se marca.
    // Si hay un lugar del mismo banco, no se pregunta.
    let fundId: string | null = null;
    let autoFund: string | null = null;
    if (next && amount != null && amount > 0) {
      const picked = await pick({ kind: "payment", bank, onAutoPick: (name) => (autoFund = name) });
      if (picked === undefined) return;
      fundId = picked;
    }
    startTransition(async () => {
      const res = await toggleCardPeriodPaid(cardId, periodKey, next, fundId ? { fundId, amount: amount! } : null);
      if (!res.success) {
        toast.error(res.error);
        router.refresh();
        return;
      }
      toast.success(
        !next
          ? "Período marcado como no pagado"
          : autoFund
            ? `Pagado desde ${autoFund}`
            : "Período marcado como pagado"
      );
      router.refresh();
    });
  }

  function onClick() {
    if (isPending) return;
    haptic();
    if (paid) {
      // Des-marcar pide confirmación para evitar toques accidentales.
      setConfirmOpen(true);
    } else {
      apply(true);
    }
  }

  return (
    <>
      <button
        type="button"
        role="switch"
        aria-checked={paid}
        aria-label="Marcar período como pagado"
        onClick={onClick}
        disabled={isPending}
        title={
          paid && paidDate
            ? `Pagado el ${formatDate(parseLocalDate(paidDate), "d/M/yyyy")}`
            : undefined
        }
        className={cn(
          "relative inline-flex items-center gap-[4px] whitespace-nowrap rounded-full border px-[9px] py-[4px]",
          "text-[10px] font-semibold tracking-[0.01em] transition-colors duration-200",
          "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2",
          // Hit area mínima 44x44 sin agrandar el chip visualmente.
          "after:absolute after:left-1/2 after:top-1/2 after:h-11 after:min-w-[44px] after:w-full",
          "after:-translate-x-1/2 after:-translate-y-1/2 after:content-['']",
          tone === "onColor"
            ? cn(
                "border-white/30 text-white focus-visible:outline-white/60",
                paid
                  ? "bg-white/20 hover:bg-white/25 active:bg-white/30"
                  : "bg-white/15 hover:bg-white/20 active:bg-white/25"
              )
            : paid
            ? "border-emerald-400/25 bg-emerald-400/10 text-emerald-400 focus-visible:outline-emerald-400/60"
            : "border-foreground/15 bg-transparent text-muted-foreground hover:text-foreground/70 focus-visible:outline-foreground/40"
        )}
      >
        {isPending ? (
          <Loader2 className="h-2.5 w-2.5 animate-spin" aria-hidden="true" />
        ) : paid ? (
          <CheckCircle2
            key="paid"
            className={cn(
              "h-2.5 w-2.5 animate-in zoom-in-75 duration-200",
              tone === "onColor" && "text-emerald-300"
            )}
            aria-hidden="true"
          />
        ) : tone === "onColor" ? (
          <span className="h-[4px] w-[4px] flex-shrink-0 rounded-full bg-amber-400" aria-hidden="true" />
        ) : null}
        <span>{paid ? "Pagado" : "Pendiente de pago"}</span>
      </button>

      {picker}
      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Desmarcar período</AlertDialogTitle>
            <AlertDialogDescription>
              ¿Marcar este período como no pagado?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isPending}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setConfirmOpen(false);
                haptic();
                apply(false);
              }}
              disabled={isPending}
            >
              {isPending ? "Guardando…" : "Desmarcar"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
