import { createClient } from "@/lib/supabase/server";
import { getGlobalExchangeRate } from "@/lib/exchange/server";
import { SectionHeader } from "@/components/shared/section-header";
import { CreditsPersonView } from "@/components/credits/credits-view";
import { formatDate, nowInArgentina } from "@/lib/utils";
import type { Credit } from "@/lib/supabase/database.types";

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

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const [{ data }, global] = await Promise.all([
    supabase
      .from("credits")
      .select("*")
      .eq("user_id", user!.id)
      .order("month")
      .order("installment")
      .order("created_at"),
    getGlobalExchangeRate(),
  ]);

  const all = (data ?? []) as Credit[];

  return (
    <div className="space-y-5">
      <SectionHeader title={debtor} backHref="/creditos" />
      <CreditsPersonView
        debtor={debtor}
        credits={all.filter((c) => c.debtor.trim() === debtor)}
        debtors={[...new Set(all.map((c) => c.debtor.trim()))].sort()}
        rate={global?.rate ?? null}
        currentMonth={formatDate(nowInArgentina(), "yyyy-MM")}
      />
    </div>
  );
}
