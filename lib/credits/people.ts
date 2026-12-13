/**
 * lib/credits/people.ts
 *
 * Personas que se pueden elegir al dividir un consumo: las que ya tienen
 * créditos o deudas con el titular activo y los otros titulares (quedan
 * enlazados).
 */
import { createClient } from "@/lib/supabase/server";
import { creditsForTitular } from "@/lib/credits/titular";
import { resolveTitulares } from "@/lib/titulares/server";
import type { Credit } from "@/lib/supabase/database.types";

export interface SplitPeopleOptions {
  people: string[];
  otherTitulares: { id: string; name: string }[];
}

export async function loadSplitPeople(): Promise<SplitPeopleOptions> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { people: [], otherTitulares: [] };

  const [{ data }, { titulares, activeId }] = await Promise.all([
    supabase.from("credits").select("*").eq("user_id", user.id),
    resolveTitulares(),
  ]);
  const all = creditsForTitular((data ?? []) as Credit[], titulares, activeId);
  const others = titulares
    .filter((t) => t.id !== activeId)
    .map((t) => ({ id: t.id, name: t.name.trim() }));
  const titularNames = new Set(others.map((t) => t.name.toLocaleLowerCase("es")));
  return {
    // Sin repetir los titulares (ya aparecen aparte, enlazados).
    people: [...new Set(all.map((c) => c.debtor.trim()))]
      .filter((n) => n && !titularNames.has(n.toLocaleLowerCase("es")))
      .sort((a, b) => a.localeCompare(b, "es")),
    otherTitulares: others,
  };
}
