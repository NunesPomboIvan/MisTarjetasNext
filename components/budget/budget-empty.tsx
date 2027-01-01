"use client";

import { AppLink as Link } from "@/components/shared/app-link";
import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2, Wallet } from "lucide-react";
import { seedBudgetLines } from "@/actions/budget";
import { Button } from "@/components/ui/button";

/** Primer ingreso: ofrece arrancar con los renglones de la planilla. */
export function BudgetEmpty() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function seed() {
    startTransition(async () => {
      const r = await seedBudgetLines();
      if (!r.success) {
        toast.error(r.error);
        return;
      }
      router.refresh();
    });
  }

  return (
    <section className="glass-card flex flex-col items-center gap-3 rounded-[20px] px-6 py-8 text-center">
      <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/15 text-primary">
        <Wallet className="h-6 w-6" />
      </span>
      <div className="space-y-1">
        <h2 className="text-[16px] font-semibold text-foreground">Armá tu presupuesto</h2>
        <p className="text-[13px] text-muted-foreground">
          Ingresos, gastos fijos y a dónde va lo que sobra cada mes. Tarjetas, préstamos y
          créditos se suman solos.
        </p>
      </div>
      <Button className="btn-glass-primary mt-2 h-10 w-full" onClick={seed} disabled={pending}>
        {pending && <Loader2 className="h-4 w-4 animate-spin" />}
        Empezar con los renglones sugeridos
      </Button>
      <Link href="/presupuesto/renglones" className="text-[13px] font-medium text-primary">
        O armarlos de cero
      </Link>
    </section>
  );
}
