import { createClient } from "@/lib/supabase/server";
import { SelectableExpenseList } from "@/components/expenses/selectable-expense-list";
import { getActiveTitularId } from "@/lib/titulares/server";
import { EmptyState } from "@/components/shared/empty-state";
import { BackButton } from "@/components/shared/back-button";
import { StickyPageHeader } from "@/components/shared/sticky-page-header";
import { MovimientosFilters } from "@/components/expenses/movimientos-filters";
import { LiveSearch } from "@/components/expenses/live-search";
import type { ExpenseWithAll, Card, Category } from "@/lib/supabase/database.types";
import { categoryFilterOptions } from "@/lib/categories";
import { categoryFilterIds } from "@/lib/category-filter";

export const metadata = { title: "Movimientos" };

export default async function ExpensesPage({
  searchParams,
}: {
  searchParams: Promise<{
    card_id?: string;
    category_id?: string;
    date_from?: string;
    date_to?: string;
    cuotas?: string;
    q?: string;
  }>;
}) {
  const filters = await searchParams;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const activeTitularId = await getActiveTitularId();

  // Tarjetas del titular activo: acotan tanto los movimientos como el filtro de tarjeta.
  let titularCardIds: string[] | null = null;
  if (activeTitularId) {
    const { data: titularCards } = await supabase
      .from("cards")
      .select("id")
      .eq("user_id", user!.id)
      .eq("titular_id", activeTitularId);
    titularCardIds = (titularCards ?? []).map((c) => c.id);
  }

  let query = supabase
    .from("expenses")
    .select("*, category:categories(*), card:cards(*)")
    .eq("user_id", user!.id)
    .order("expense_date", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(200);

  if (titularCardIds) query = query.in("card_id", titularCardIds);
  if (filters.card_id) query = query.eq("card_id", filters.card_id);
  if (filters.category_id) {
    query = query.in("category_id", await categoryFilterIds(supabase, filters.category_id));
  }
  if (filters.date_from) query = query.gte("expense_date", filters.date_from);
  if (filters.date_to) query = query.lte("expense_date", filters.date_to);
  if (filters.cuotas === "multi") query = query.gt("installments", 1);
  if (filters.cuotas === "single") query = query.eq("installments", 1);
  if (filters.q) query = query.ilike("description", `%${filters.q}%`);

  // Conteo total de consumos del titular activo, SIN los filtros de la vista:
  // distingue "la cuenta no tiene consumos" de "el filtro no devolvió nada".
  let totalCountQuery = supabase
    .from("expenses")
    .select("id", { count: "exact", head: true })
    .eq("user_id", user!.id);
  if (titularCardIds) totalCountQuery = totalCountQuery.in("card_id", titularCardIds);

  const [{ data: expensesData }, cardsResult, categoriesResult, totalCountResult] =
    await Promise.all([
      query,
      (activeTitularId
        ? supabase
            .from("cards")
            .select("id, name, last_four")
            .eq("user_id", user!.id)
            .eq("archived", false)
            .eq("titular_id", activeTitularId)
            .order("name")
        : supabase
            .from("cards")
            .select("id, name, last_four")
            .eq("user_id", user!.id)
            .eq("archived", false)
            .order("name")),
      supabase
        .from("categories")
        .select("*")
        .or(`user_id.eq.${user!.id},user_id.is.null`)
        .order("is_preset", { ascending: false })
        .order("name"),
      totalCountQuery,
    ]);

  const expenses = (expensesData ?? []) as ExpenseWithAll[];
  const hasAnyExpense = (totalCountResult.count ?? 0) > 0;
  const hasActiveFilters = Boolean(
    filters.card_id ||
      filters.category_id ||
      filters.date_from ||
      filters.date_to ||
      filters.cuotas ||
      filters.q,
  );
  const filterCards = (cardsResult.data ?? []) as Pick<
    Card,
    "id" | "name" | "last_four"
  >[];
  const filterCategories = (categoriesResult.data ?? []) as Pick<
    Category,
    "id" | "name" | "emoji" | "parent_id"
  >[];

  return (
    <div className="space-y-4">
      {/* Header */}
      <StickyPageHeader>
        <div className="flex items-center justify-between">
          <BackButton href="/tarjetas" />
          <h1 className="text-[15px] font-semibold text-foreground">Movimientos</h1>
          <MovimientosFilters
            basePath="/expenses"
            cards={filterCards.map((c) => ({
              id: c.id,
              label: `${c.name} ····${c.last_four}`,
            }))}
            categories={categoryFilterOptions(filterCategories)}
          />
        </div>
      </StickyPageHeader>

      <LiveSearch basePath="/expenses" label="Buscar consumo" />

      {expenses.length === 0 ? (
        hasAnyExpense || hasActiveFilters ? (
          <EmptyState
            icon={<span>🔍</span>}
            title="Sin resultados"
            description="No encontramos movimientos con estos filtros"
            action={{ label: "Limpiar filtros", href: "/expenses" }}
          />
        ) : (
          <EmptyState
            icon={<span>🧾</span>}
            title="Sin movimientos"
            description="Empezá registrando tu primer consumo"
            action={{ label: "Agregar consumo", href: "/expenses/new" }}
          />
        )
      ) : (
        <SelectableExpenseList
          groupByMonth
          items={expenses.map((exp) => ({
            expense: exp,
            cardId: exp.card_id ?? undefined,
            cardName: exp.card?.name,
            editHref: `/expenses/${exp.id}/edit${
              exp.card_id ? `?card_id=${exp.card_id}` : ""
            }`,
          }))}
        />
      )}
    </div>
  );
}

