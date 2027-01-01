import { createClient } from "@/lib/supabase/server";
import { CategoriesClient } from "./categories-client";

export const metadata = { title: "Categorías" };

export default async function CategoriasPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: categories } = await supabase
    .from("categories")
    .select("*")
    .or(`user_id.eq.${user!.id},user_id.is.null`)
    .order("is_preset", { ascending: false })
    .order("name");

  return <CategoriesClient categories={categories ?? []} />;
}
