import { createClient } from "@/lib/supabase/server";
import { SectionHeader } from "@/components/shared/section-header";
import { BudgetLinesEditor } from "@/components/budget/budget-lines-editor";
import type { BudgetLine, Category } from "@/lib/supabase/database.types";

export const metadata = { title: "Renglones del presupuesto" };

export default async function BudgetLinesPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const [{ data }, { data: categories }, { error: categoryColumnError }] = await Promise.all([
    supabase
      .from("budget_lines")
      .select("*")
      .eq("user_id", user!.id)
      .eq("archived", false)
      .order("sort_order"),
    supabase
      .from("categories")
      .select("*")
      .or(`user_id.eq.${user!.id},user_id.is.null`)
      .order("is_preset", { ascending: false })
      .order("name"),
    // ¿Está la migración 0023 (categorías en el presupuesto)?
    supabase.from("budget_lines").select("category_id").limit(1),
  ]);

  return (
    <div className="space-y-5">
      <SectionHeader title="Renglones" backHref="/presupuesto" />
      <BudgetLinesEditor
        lines={(data ?? []) as BudgetLine[]}
        categories={(categories ?? []) as Category[]}
        canPickCategory={!categoryColumnError}
      />
    </div>
  );
}
