import { SectionHeader } from "@/components/shared/section-header";
import { CreditsPersonView } from "@/components/credits/credits-view";
import type { TitularCredit } from "@/lib/credits/titular";
import { loadCreditOccurrences } from "../load";

interface PersonPageProps {
  params: Promise<{ persona: string }>;
}

/** El segmento puede llegar codificado ("Mar%C3%ADa") o ya decodificado. */
function decodeName(raw: string): string {
  try {
    return decodeURIComponent(raw).trim();
  } catch {
    return raw.trim();
  }
}

export async function generateMetadata({ params }: PersonPageProps) {
  return { title: decodeName((await params).persona) };
}

export default async function CreditPersonPage({ params }: PersonPageProps) {
  const debtor = decodeName((await params).persona);
  const { occurrences, debtors, rate, currentMonth, otherTitulares } = await loadCreditOccurrences();

  const own = occurrences.filter((o) => o.credit.debtor.trim() === debtor);
  // Es otro titular (algún crédito suyo está enlazado).
  const titular = own.some((o) => (o.credit as TitularCredit).linked);

  return (
    <div className="space-y-5">
      <SectionHeader title={titular ? `${debtor} (Titular)` : debtor} backHref="/creditos" />
      <CreditsPersonView
        debtor={debtor}
        occurrences={own}
        debtors={debtors}
        otherTitulares={otherTitulares}
        rate={rate}
        currentMonth={currentMonth}
      />
    </div>
  );
}
