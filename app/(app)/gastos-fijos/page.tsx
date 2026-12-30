import { createClient } from "@/lib/supabase/server";
import { getActiveTitularId } from "@/lib/titulares/server";
import { summarizeRecurring } from "@/lib/expenses/recurring";
import { SectionHeader } from "@/components/shared/section-header";
import { RecurringView, type RecurringItem } from "@/components/recurring/recurring-view";
import type { Card, ExpenseWithCategory } from "@/lib/supabase/database.types";

export const metadata = { title: "Gastos fijos" };

/** Los consumos fijos mensuales de las tarjetas del titular activo. */
export default async function GastosFijosPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const activeTitularId = await getActiveTitularId();

  let cardsQuery = supabase.from("cards").select("*").eq("user_id", user!.id).eq("archived", false);
  if (activeTitularId) cardsQuery = cardsQuery.eq("titular_id", activeTitularId);

  const [{ data: cards, error: cardsError }, { data: expenses, error: expensesError }] =
    await Promise.all([
      cardsQuery,
      supabase
        .from("expenses")
        .select("*, category:categories(*)")
        .eq("user_id", user!.id)
        .eq("recurring", true)
        .order("description"),
    ]);

  const cardById = new Map(((cards ?? []) as Card[]).map((c) => [c.id, c]));
  const items = ((expenses ?? []) as ExpenseWithCategory[]).flatMap((e): RecurringItem[] => {
    const card = cardById.get(e.card_id);
    if (!card) return [];
    return [
      {
        id: e.id,
        cardId: card.id,
        cardName: `${card.bank || card.name} ···· ${card.last_four}`,
        description: e.description,
        currency: e.currency,
        emoji: e.category?.emoji ?? null,
        color: e.category?.color_bg ?? null,
        ...summarizeRecurring(card, e),
      },
    ];
  });

  return (
    <div className="space-y-5">
      <SectionHeader title="Gastos fijos" />
      {cardsError || expensesError ? (
        <p className="rounded-[20px] border border-border bg-card p-4 text-[13px] text-muted-foreground">
          No se pudieron cargar los gastos fijos. Probá de nuevo en un rato.
        </p>
      ) : (
        <RecurringView items={items} />
      )}
    </div>
  );
}
