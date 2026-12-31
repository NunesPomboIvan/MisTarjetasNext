import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { CardStatsClient } from "./client";
import { BackButton } from "@/components/shared/back-button";
import { StickyPageHeader } from "@/components/shared/sticky-page-header";
import type { Expense, Category } from "@/lib/supabase/database.types";
import { rollUpToParent } from "@/lib/categories";

interface PageProps {
  params: Promise<{ id: string }>;
}

export default async function CardStatsPage({ params }: PageProps) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  const { data: card } = await supabase
    .from("cards")
    .select("*")
    .eq("id", id)
    .eq("user_id", user!.id)
    .single();

  if (!card) notFound();

  const [{ data: expenses }, { data: categories }] = await Promise.all([
    fetchAllRows(
      supabase
        .from("expenses")
        .select("*, category:categories(*)")
        .eq("card_id", id)
        .eq("user_id", user!.id)
        .order("expense_date", { ascending: false })
    ),
    // Para sumar las subcategorías en su madre.
    supabase.from("categories").select("*").or(`user_id.eq.${user!.id},user_id.is.null`),
  ]);

  return (
    <div className="space-y-5">
      <StickyPageHeader>
        <div className="flex items-center justify-between">
          <BackButton href={`/cards/${id}`} />
          <h1 className="text-[15px] font-semibold text-foreground">Estadísticas</h1>
          <div className="w-[87px]" />
        </div>
      </StickyPageHeader>

      <CardStatsClient
        expenses={rollUpToParent(
          (expenses ?? []) as Array<Expense & { category: Category | null }>,
          (categories ?? []) as Category[]
        )}
      />
    </div>
  );
}
