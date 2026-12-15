import { createClient } from "@/lib/supabase/server";
import { getGlobalExchangeRate } from "@/lib/exchange/server";
import { resolveTitulares } from "@/lib/titulares/server";
import { forActiveTitular } from "@/lib/titulares/filter";
import { formatDate, nowInArgentina } from "@/lib/utils";
import { SectionHeader } from "@/components/shared/section-header";
import { InvestmentsView } from "@/components/investments/investments-view";
import type { BudgetFund, Investment, SavingsGoal } from "@/lib/supabase/database.types";

export const metadata = { title: "Inversiones" };

export default async function InversionesPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const { titulares, activeId } = await resolveTitulares();

  const [{ data, error }, globalRate, { data: goals, error: goalsError }, { data: funds, error: fundsError }] =
    await Promise.all([
      supabase.from("investments").select("*").eq("user_id", user!.id).order("sort_order"),
      getGlobalExchangeRate(),
      // Objetivos (migración 0035): sin la tabla no se muestran.
      supabase.from("savings_goals").select("*").eq("user_id", user!.id).order("sort_order"),
      // Lugares del dinero disponible (0029): de dónde sale un aporte.
      supabase
        .from("budget_funds")
        .select("*")
        .eq("user_id", user!.id)
        .eq("archived", false)
        .order("sort_order"),
    ]);

  return (
    <div className="space-y-5">
      <SectionHeader title="Inversiones" />
      {error ? (
        // Tabla inexistente = migración 0025 sin aplicar.
        <p className="rounded-[20px] border border-border bg-card p-4 text-[13px] text-muted-foreground">
          Falta aplicar la migración <code>0025_inversiones.sql</code> en Supabase.
        </p>
      ) : (
        <InvestmentsView
          investments={(data ?? []) as Investment[]}
          rate={globalRate?.rate ?? null}
          goals={goalsError ? null : ((goals ?? []) as SavingsGoal[]).map((g) => ({ ...g, target_amount: Number(g.target_amount) }))}
          funds={
            fundsError
              ? null
              : forActiveTitular((funds ?? []) as BudgetFund[], titulares, activeId).map((f) => ({
                  id: f.id,
                  name: f.name,
                  currency: f.currency,
                }))
          }
          today={formatDate(nowInArgentina(), "yyyy-MM-dd")}
        />
      )}
    </div>
  );
}
