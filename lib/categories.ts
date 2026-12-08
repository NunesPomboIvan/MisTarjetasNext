/**
 * lib/categories.ts
 * Subcategorías: una categoría con `parent_id` es hija de otra (un solo
 * nivel). Sin la migración 0024 `parent_id` no viene: todas son madres.
 */

type CategoryLike = { id: string; parent_id?: string | null };

/** Madre de una categoría (o null si es madre). */
export function parentIdOf(cat: CategoryLike | null | undefined): string | null {
  return cat?.parent_id ?? null;
}

/**
 * Mapa id → id de la madre (la propia si es madre). Si la madre no está en la
 * lista (borrada o no visible), la hija cuenta como madre.
 */
export function rootIdMap(categories: CategoryLike[]): Map<string, string> {
  const ids = new Set(categories.map((c) => c.id));
  const out = new Map<string, string>();
  for (const c of categories) {
    const p = parentIdOf(c);
    out.set(c.id, p && ids.has(p) ? p : c.id);
  }
  return out;
}

/** Las madres (o las hijas cuya madre no está en la lista). */
export function rootCategories<T extends CategoryLike>(categories: T[]): T[] {
  const ids = new Set(categories.map((c) => c.id));
  return categories.filter((c) => {
    const p = parentIdOf(c);
    return !p || !ids.has(p);
  });
}

/** Hijas de una madre, en el orden de la lista. */
export function childrenOf<T extends CategoryLike>(categories: T[], parentId: string): T[] {
  return categories.filter((c) => parentIdOf(c) === parentId);
}

/** La categoría y todas sus hijas: para filtrar por una madre. */
export function withChildrenIds(categories: CategoryLike[], id: string): string[] {
  return [id, ...childrenOf(categories, id).map((c) => c.id)];
}

/**
 * Orden para listas: cada madre seguida de sus hijas, con la profundidad
 * (0 madre, 1 hija) para la sangría.
 */
export function nestCategories<T extends CategoryLike>(categories: T[]): { category: T; depth: 0 | 1 }[] {
  const out: { category: T; depth: 0 | 1 }[] = [];
  for (const root of rootCategories(categories)) {
    out.push({ category: root, depth: 0 });
    for (const child of childrenOf(categories, root.id)) out.push({ category: child, depth: 1 });
  }
  return out;
}

/**
 * Para agrupar por categoría (estadísticas): cambia la categoría de cada
 * consumo por su madre, así las subcategorías suman en ella. `categories`
 * son todas las visibles (propias + predefinidas).
 */
export function rollUpToParent<T extends { category: C | null }, C extends CategoryLike>(
  items: T[],
  categories: C[]
): T[] {
  const byId = new Map(categories.map((c) => [c.id, c]));
  return items.map((item) => {
    const parentId = parentIdOf(item.category);
    const parent = parentId ? byId.get(parentId) : undefined;
    return parent ? { ...item, category: parent } : item;
  });
}

/** Opciones de un filtro: cada madre y abajo sus hijas con "↳". */
export function categoryFilterOptions(
  categories: Array<CategoryLike & { name: string; emoji: string | null }>
): { id: string; label: string }[] {
  return nestCategories(categories).map(({ category: c, depth }) => ({
    id: c.id,
    label: `${depth ? "  ↳ " : ""}${c.emoji ?? ""} ${c.name}`.trim(),
  }));
}
