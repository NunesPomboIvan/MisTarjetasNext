"use client";

import { cn } from "@/lib/utils";
import { childrenOf } from "@/lib/categories";
import type { Category } from "@/lib/supabase/database.types";

/**
 * Fila de subcategorías debajo del selector de categorías: aparece cuando la
 * categoría elegida (o la madre de la subcategoría elegida) tiene hijas.
 * "General" deja el consumo en la madre.
 */
export function SubcategoryChips({
  categories,
  value,
  onChange,
  className,
}: {
  categories: Category[];
  value: string | null | undefined;
  onChange: (id: string | null) => void;
  className?: string;
}) {
  const selected = value ? categories.find((c) => c.id === value) : undefined;
  if (!selected) return null;
  const root = selected.parent_id
    ? (categories.find((c) => c.id === selected.parent_id) ?? selected)
    : selected;
  const subs = childrenOf(categories, root.id);
  if (subs.length === 0) return null;

  const chip = (id: string, label: string, emoji: string | null) => {
    const active = value === id;
    return (
      <button
        key={id}
        type="button"
        onClick={() => onChange(id)}
        aria-pressed={active}
        className={cn(
          "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[12px] font-semibold transition-all active:scale-[0.97]",
          active
            ? "border-transparent text-white shadow-sm"
            : "border-border bg-card/70 text-foreground/80 hover:border-primary/40 hover:text-foreground"
        )}
        style={active ? { background: root.color_text } : undefined}
      >
        {emoji && (
          <span className="text-sm leading-none" aria-hidden>
            {emoji}
          </span>
        )}
        <span className="whitespace-nowrap">{label}</span>
      </button>
    );
  };

  return (
    <div className={cn("space-y-1.5", className)}>
      <p className="text-[11px] font-medium text-muted-foreground">
        Subcategoría de {root.emoji} {root.name}
      </p>
      <div className="flex flex-wrap gap-1.5">
        {chip(root.id, "General", null)}
        {subs.map((s) => chip(s.id, s.name, s.emoji))}
      </div>
    </div>
  );
}
