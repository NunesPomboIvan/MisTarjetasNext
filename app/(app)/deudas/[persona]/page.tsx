import { SectionHeader } from "@/components/shared/section-header";
import { CreditsPersonView } from "@/components/credits/credits-view";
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

  return (
    <div className="space-y-5">
      <SectionHeader title={person} backHref="/deudas" />
      <CreditsPersonView
        kind="debt"
        debtor={person}
        occurrences={occurrences.filter((o) => o.credit.debtor.trim() === person)}
        debtors={debtors}
        otherTitulares={otherTitulares}
        rate={rate}
        currentMonth={currentMonth}
      />
    </div>
  );
}
