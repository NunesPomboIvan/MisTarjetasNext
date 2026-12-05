import { SectionHeader } from "@/components/shared/section-header";
import { CreditsPeopleView } from "@/components/credits/credits-view";
import { loadCreditOccurrences } from "./load";

export const metadata = { title: "Créditos" };

export default async function CreditosPage() {
  const { error, occurrences, rate, currentMonth } = await loadCreditOccurrences();

  return (
    <div className="space-y-5">
      <SectionHeader title="Créditos" />
      {error ? (
        <p className="rounded-[20px] border border-border bg-card p-4 text-[13px] text-muted-foreground">
          Falta aplicar la migración <code>0018_presupuesto_creditos.sql</code> en Supabase.
        </p>
      ) : (
        <CreditsPeopleView occurrences={occurrences} rate={rate} currentMonth={currentMonth} />
      )}
    </div>
  );
}
