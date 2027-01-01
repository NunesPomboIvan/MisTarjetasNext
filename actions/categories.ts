"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { categorySchema } from "@/lib/schemas/category";
import type { CategoryFormData } from "@/lib/schemas/category";
import type { Category } from "@/lib/supabase/database.types";
import type { ActionResult } from "./cards";

type Supabase = Awaited<ReturnType<typeof createClient>>;

/**
 * ¿Ya hay una categoría visible (propia o predefinida) con ese nombre dentro
 * de la misma madre? Se compara en JS: sin la migración 0024 no existe
 * `parent_id` y todas cuentan como madres.
 */
async function nameTaken(
  supabase: Supabase,
  userId: string,
  name: string,
  parentId: string | null,
  exceptId?: string
) {
  const { data } = await supabase
    .from("categories")
    .select("*")
    .or(`user_id.eq.${userId},is_preset.eq.true`)
    .ilike("name", name);
  return ((data ?? []) as Category[]).some(
    (c) => c.id !== exceptId && (c.parent_id ?? null) === parentId
  );
}

function revalidateCategories() {
  revalidatePath("/settings");
  revalidatePath("/categorias");
  revalidatePath("/expenses");
  revalidatePath("/expenses/new");
  revalidatePath("/stats");
  revalidatePath("/presupuesto");
}

/** Crea una categoría personalizada del usuario (o una subcategoría). */
export async function createCategory(
  formData: CategoryFormData
): Promise<ActionResult & { category?: Category }> {
  const parsed = categorySchema.safeParse(formData);
  if (!parsed.success) {
    return {
      success: false,
      error: "Datos inválidos",
      fieldErrors: parsed.error.flatten().fieldErrors as Record<string, string[]>,
    };
  }

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { success: false, error: "No autenticado" };

  const { parent_id, ...fields } = parsed.data;
  const parentId = parent_id ?? null;

  if (parentId) {
    // Un solo nivel: la madre tiene que existir y no ser a su vez hija.
    const { data: parent } = await supabase
      .from("categories")
      .select("*")
      .eq("id", parentId)
      .maybeSingle();
    if (!parent) return { success: false, error: "No existe la categoría madre" };
    if ((parent as Category).parent_id) {
      return { success: false, error: "Una subcategoría no puede tener subcategorías" };
    }
  }

  if (await nameTaken(supabase, user.id, fields.name, parentId)) {
    return {
      success: false,
      error: parentId
        ? "Ya hay una subcategoría con ese nombre"
        : "Ya tenés una categoría con ese nombre",
    };
  }

  const { data, error } = await supabase
    .from("categories")
    // parent_id sólo si hay madre: sin la migración 0024 la columna no existe.
    .insert({ ...fields, ...(parentId ? { parent_id: parentId } : {}), user_id: user.id, is_preset: false })
    .select("*")
    .single();

  if (error) {
    if (error.code === "23505") {
      return { success: false, error: "Ya tenés una categoría con ese nombre" };
    }
    if (parentId && /parent_id/.test(error.message)) {
      return { success: false, error: "Falta aplicar la migración 0024_subcategorias.sql en Supabase" };
    }
    return { success: false, error: error.message };
  }

  revalidateCategories();
  return { success: true, id: data.id, category: data as Category };
}

/** Actualiza una categoría (nombre, emoji, color; la madre no cambia). */
export async function updateCategory(id: string, formData: CategoryFormData): Promise<ActionResult> {
  const parsed = categorySchema.safeParse(formData);
  if (!parsed.success) {
    return {
      success: false,
      error: "Datos inválidos",
      fieldErrors: parsed.error.flatten().fieldErrors as Record<string, string[]>,
    };
  }

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { success: false, error: "No autenticado" };

  const { parent_id: _ignored, ...fields } = parsed.data;
  void _ignored;

  const { data: current } = await supabase.from("categories").select("*").eq("id", id).maybeSingle();
  const parentId = (current as Category | null)?.parent_id ?? null;

  if (await nameTaken(supabase, user.id, fields.name, parentId, id)) {
    return { success: false, error: "Ya existe una categoría con ese nombre" };
  }

  // App de uso personal: permite editar tanto las propias como las
  // predefinidas (globales). Se conserva el id, así los consumos siguen ligados.
  const { error } = await supabase
    .from("categories")
    .update(fields)
    .eq("id", id)
    .or(`user_id.eq.${user.id},is_preset.eq.true`);

  if (error) {
    if (error.code === "23505") {
      return { success: false, error: "Ya tenés una categoría con ese nombre" };
    }
    return { success: false, error: error.message };
  }

  revalidateCategories();
  return { success: true };
}

/** Elimina una categoría.
 * Los consumos que la usaban quedan automáticamente sin categoría (ON DELETE SET NULL).
 * Sus subcategorías se borran con ella (ON DELETE CASCADE, migración 0024).
 */
export async function deleteCategory(id: string): Promise<ActionResult> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { success: false, error: "No autenticado" };

  // App de uso personal: permite eliminar tanto las propias como las
  // predefinidas. Los consumos asociados quedan sin categoría (ON DELETE SET NULL).
  const { error } = await supabase
    .from("categories")
    .delete()
    .eq("id", id)
    .or(`user_id.eq.${user.id},is_preset.eq.true`);

  if (error) return { success: false, error: error.message };

  revalidateCategories();
  return { success: true };
}
