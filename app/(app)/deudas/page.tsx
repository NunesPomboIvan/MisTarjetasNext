import { SectionHeader } from "@/components/shared/section-header";
import { CreditsPeopleView } from "@/components/credits/credits-view";
import { isMonthKey } from "@/lib/budget/calculate";
import { loadCreditOccurrences } from "../creditos/load";

export const metadata = { title: "Deudas" };

interface DeudasPageProps {
  searchParams: Promise<{ m?: string }>;
}

/** Plata que le debés a otros: la misma pantalla que Créditos, al revés. */
export default async function DeudasPage({ searchParams }: DeudasPageProps) {
  const { m } = await searchParams;
  const { error, occurrences, debtors, rate, currentMonth, otherTitulares } = await loadCreditOccurrences(36, "debt");

  return (
    <div className="space-y-5">
      <SectionHeader title="Deudas" />
      {error ? (
        <p className="rounded-[20px] border border-border bg-card p-4 text-[13px] text-muted-foreground">
          Falta aplicar la migración <code>0018_presupuesto_creditos.sql</code> en Supabase.
        </p>
      ) : (
        <CreditsPeopleView
          kind="debt"
          occurrences={occurrences}
          debtors={debtors}
          otherTitulares={otherTitulares}
          rate={rate}
          currentMonth={currentMonth}
          initialMonth={isMonthKey(m) ? m : currentMonth}
        />
      )}
    </div>
  );
}
