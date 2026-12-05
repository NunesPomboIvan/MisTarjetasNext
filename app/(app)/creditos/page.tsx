import { createClient } from "@/lib/supabase/server";
import { getGlobalExchangeRate } from "@/lib/exchange/server";
import { SectionHeader } from "@/components/shared/section-header";
import { CreditsPeopleView } from "@/components/credits/credits-view";
import { formatDate, nowInArgentina } from "@/lib/utils";
import type { Credit } from "@/lib/supabase/database.types";

export const metadata = { title: "Créditos" };

export default async function CreditosPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const [{ data, error }, global] = await Promise.all([
    supabase
      .from("credits")
      .select("*")
      .eq("user_id", user!.id)
      .order("month")
      .order("created_at"),
    getGlobalExchangeRate(),
  ]);

  return (
    <div className="space-y-5">
      <SectionHeader title="Créditos" />
      {error ? (
        <p className="rounded-[20px] border border-border bg-card p-4 text-[13px] text-muted-foreground">
          Falta aplicar la migración <code>0018_presupuesto_creditos.sql</code> en Supabase.
        </p>
      ) : (
        <CreditsPeopleView
          credits={(data ?? []) as Credit[]}
          rate={global?.rate ?? null}
          currentMonth={formatDate(nowInArgentina(), "yyyy-MM")}
        />
      )}
    </div>
  );
}
