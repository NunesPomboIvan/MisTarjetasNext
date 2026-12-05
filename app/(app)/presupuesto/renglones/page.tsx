import { createClient } from "@/lib/supabase/server";
import { SectionHeader } from "@/components/shared/section-header";
import { BudgetLinesEditor } from "@/components/budget/budget-lines-editor";
import type { BudgetLine } from "@/lib/supabase/database.types";

export const metadata = { title: "Renglones del presupuesto" };

export default async function BudgetLinesPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { data } = await supabase
    .from("budget_lines")
    .select("*")
    .eq("user_id", user!.id)
    .eq("archived", false)
    .order("sort_order");

  return (
    <div className="space-y-5">
      <SectionHeader title="Renglones" backHref="/presupuesto" />
      <BudgetLinesEditor lines={(data ?? []) as BudgetLine[]} />
    </div>
  );
}
