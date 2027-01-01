"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { toggleCardPeriodPaid } from "@/actions/cards";
import { toggleInstallmentPaid } from "@/actions/loans";
import { cn } from "@/lib/utils";
import { useFundPicker } from "@/components/budget/fund-picker";
import type { PeriodItemStatus } from "@/lib/vencimientos";

const STYLES: Record<PeriodItemStatus, string> = {
  paid: "border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
  overdue: "border-destructive/40 bg-destructive/10 text-destructive",
  pending: "border-border bg-transparent text-muted-foreground",
};

const LABELS: Record<PeriodItemStatus, string> = {
  paid: "Pagado",
  overdue: "Vencido",
  pending: "Pendiente",
};

type Props =
  | {
      kind: "card";
      cardId: string;
      periodKey: string;
      status: PeriodItemStatus;
      /** Total del resumen: el monto del movimiento si se elige desde dónde se pagó. */
      amount?: number;
      /** Banco de la tarjeta: si hay un lugar de ese banco, se paga desde ahí. */
      bank?: string;
    }
  | { kind: "loan"; installmentId: string; status: PeriodItemStatus };

/**
 * Pill de estado de un ítem del período que además togglea el pago con un tap.
 * Tarjetas → card_period_payments; préstamos → loan_installments. Se refleja al
 * instante en /periodos y en el detalle de la tarjeta/préstamo.
 */
export function PeriodPaidToggle(props: Props) {
  const { status } = props;
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const paid = status === "paid";
  const { pick, picker } = useFundPicker();

  async function toggle() {
    // Al pagar: "¿Desde dónde pagaste?" (opcional). Cerrar = no se marca.
    // Tarjetas: si hay un lugar del mismo banco, no se pregunta.
    let fundId: string | null = null;
    let autoFund: string | null = null;
    if (!paid && (props.kind === "loan" || (props.amount ?? 0) > 0)) {
      const picked = await pick({
        kind: "payment",
        bank: props.kind === "card" ? props.bank : null,
        onAutoPick: (name) => (autoFund = name),
      });
      if (picked === undefined) return;
      fundId = picked;
    }
    startTransition(async () => {
      const res =
        props.kind === "card"
          ? await toggleCardPeriodPaid(
              props.cardId,
              props.periodKey,
              !paid,
              fundId ? { fundId, amount: props.amount ?? 0 } : null
            )
          : await toggleInstallmentPaid(props.installmentId, !paid, fundId);
      if (!res.success) {
        toast.error(res.error);
        router.refresh();
        return;
      }
      toast.success(paid ? "Marcado como pendiente" : autoFund ? `Pagado desde ${autoFund}` : "Marcado como pagado");
      router.refresh();
    });
  }

  return (
    <>
    {picker}
    <button
      type="button"
      onClick={toggle}
      disabled={isPending}
      aria-pressed={paid}
      aria-label={paid ? "Marcar como pendiente" : "Marcar como pagado"}
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[10px] font-semibold transition-colors active:opacity-70 disabled:opacity-60",
        STYLES[status]
      )}
    >
      {isPending ? (
        <Loader2 className="h-3 w-3 animate-spin" />
      ) : paid ? (
        <Check className="h-3 w-3" />
      ) : null}
      {isPending ? "Guardando…" : LABELS[status]}
    </button>
    </>
  );
}
