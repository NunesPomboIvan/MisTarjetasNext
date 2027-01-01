import { format } from "date-fns";
import { createClient } from "@/lib/supabase/server";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { getActiveTitularId } from "@/lib/titulares/server";
import { computeMosaicMonths } from "@/lib/category-mosaic";
import { shiftMonthKey } from "@/lib/vencimientos";
import { nowInArgentina } from "@/lib/utils";
import { SectionHeader } from "@/components/shared/section-header";
import { CategoriesView } from "@/components/categories/categories-view";
import type { Card, Category, Expense } from "@/lib/supabase/database.types";

export const metadata = { title: "Categorías" };

/**
 * Meses para recorrer. Hacia atrás, uno menos que los resúmenes que mira
 * computeCategorySpend: en las tarjetas que ya cerraron este mes, el más viejo
 * que alcanza vence un mes después y el sexto mes quedaría incompleto.
 */
const PAST = 5;
const FUTURE = 6;

/** Lo gastado por categoría en el mes (mosaico) y el alta/edición de categorías. */
export default async function CategoriasPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const activeTitularId = await getActiveTitularId();

  let cardsQuery = supabase.from("cards").select("*").eq("user_id", user!.id).eq("archived", false);
  if (activeTitularId) cardsQuery = cardsQuery.eq("titular_id", activeTitularId);

  const [
    { data: cards, error: cardsError },
    { data: expenses, error: expensesError },
    { data: categories, error: categoriesError },
  ] = await Promise.all([
    cardsQuery,
    fetchAllRows<Expense>(supabase.from("expenses").select("*").eq("user_id", user!.id)),
    supabase
      .from("categories")
      .select("*")
      .or(`user_id.eq.${user!.id},user_id.is.null`)
      .order("name"),
  ]);

  if (cardsError || expensesError || categoriesError) {
    return (
      <div className="space-y-5">
        <SectionHeader title="Categorías" />
        <p className="rounded-[20px] border border-border bg-card p-4 text-[13px] text-muted-foreground">
          No se pudieron cargar las categorías. Probá de nuevo en un rato.
        </p>
      </div>
    );
  }

  const currentMonth = format(nowInArgentina(), "yyyy-MM");
  const months = Array.from({ length: PAST + FUTURE + 1 }, (_, i) =>
    shiftMonthKey(currentMonth, i - PAST)
  );

  return (
    <CategoriesView
      categories={categories as Category[]}
      currentMonth={currentMonth}
      months={months}
      byMonth={computeMosaicMonths({
        cards: cards as Card[],
        expenses,
        categories: categories as Category[],
        months,
      })}
    />
  );
}
