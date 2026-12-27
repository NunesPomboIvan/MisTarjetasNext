import { SectionHeader } from "@/components/shared/section-header";
import { CreditsPersonView } from "@/components/credits/credits-view";
import type { TitularCredit } from "@/lib/credits/titular";
import { loadCreditOccurrences } from "../../creditos/load";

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

export default async function DebtPersonPage({ params }: PersonPageProps) {
  const person = decodeName((await params).persona);
  const { occurrences, debtors, rate, currentMonth, otherTitulares } = await loadCreditOccurrences(0, "debt");

  const own = occurrences.filter((o) => o.credit.debtor.trim() === person);
  // Es otro titular (algún crédito suyo está enlazado).
  const titular = own.some((o) => (o.credit as TitularCredit).linked);

  return (
    <div className="space-y-5">
      <SectionHeader title={titular ? `${person} (Titular)` : person} backHref="/deudas" />
      <CreditsPersonView
        kind="debt"
        debtor={person}
        occurrences={own}
        debtors={debtors}
        otherTitulares={otherTitulares}
        rate={rate}
        currentMonth={currentMonth}
      />
    </div>
  );
}
