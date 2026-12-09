import { SectionHeader } from "@/components/shared/section-header";
import { CreditsPeopleView } from "@/components/credits/credits-view";
import { isMonthKey } from "@/lib/budget/calculate";
import { loadCreditOccurrences } from "./load";

export const metadata = { title: "Créditos" };

interface CreditosPageProps {
  searchParams: Promise<{ m?: string }>;
}

export default async function CreditosPage({ searchParams }: CreditosPageProps) {
  const { m } = await searchParams;
  // Los mensuales se despliegan 3 años hacia adelante para poder navegar.
  const { error, occurrences, debtors, rate, currentMonth, otherTitulares } = await loadCreditOccurrences(36);

  return (
    <div className="space-y-5">
      <SectionHeader title="Créditos" />
      {error ? (
        <p className="rounded-[20px] border border-border bg-card p-4 text-[13px] text-muted-foreground">
          Falta aplicar la migración <code>0018_presupuesto_creditos.sql</code> en Supabase.
        </p>
      ) : (
        <CreditsPeopleView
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
