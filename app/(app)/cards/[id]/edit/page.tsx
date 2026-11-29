import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getActiveTitularId } from "@/lib/titulares/server";
import { CardForm } from "@/components/cards/card-form";
import { StickyPageHeader } from "@/components/shared/sticky-page-header";
import { BackButton } from "@/components/shared/back-button";

export const metadata = { title: "Editar tarjeta" };

export default async function EditCardPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const activeTitularId = await getActiveTitularId();

  let parentsQuery = supabase
    .from("cards")
    .select("id, name, last_four, bank, type, close_date, due_date, color, credit_limit, close_day_next")
    .eq("user_id", user!.id)
    .eq("archived", false)
    .eq("is_extension", false)
    .order("created_at");
  if (activeTitularId) parentsQuery = parentsQuery.eq("titular_id", activeTitularId);

  const [{ data: card }, { data: allCards }] = await Promise.all([
    supabase.from("cards").select("*").eq("id", id).eq("user_id", user!.id).single(),
    parentsQuery,
  ]);

  if (!card) notFound();

  // Excluir la propia tarjeta de los posibles padres
  const availableParents = (allCards ?? []).filter((c) => c.id !== id);

  return (
    <div className="space-y-4">
      <StickyPageHeader>
        <div className="flex items-center gap-3">
          <BackButton href={`/cards/${id}`} />
          <div>
            <h1 className="font-display text-[20px] font-bold tracking-tight text-foreground">Editar tarjeta</h1>
            <p className="text-sm text-muted-foreground">{card.name} •••• {card.last_four}</p>
          </div>
        </div>
      </StickyPageHeader>

      <div className="rounded-[20px] border border-border bg-card p-5">
        <CardForm card={card} availableParents={availableParents} />
      </div>
    </div>
  );
}
