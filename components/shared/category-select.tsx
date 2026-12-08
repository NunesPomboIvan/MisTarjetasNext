"use client";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { Category } from "@/lib/supabase/database.types";
import { nestCategories } from "@/lib/categories";

/** Opción "Sin categoría" (Select no admite null como valor de un ítem). */
const NONE = "__sin_categoria__";

/**
 * Categoría en un desplegable compacto (presupuesto y servicios). Para crear
 * categorías nuevas está el selector de los consumos.
 */
export function CategorySelect({
  categories,
  value,
  onChange,
  id,
}: {
  categories: Category[];
  value: string | null;
  onChange: (id: string | null) => void;
  id?: string;
}) {
  const selected = value ? categories.find((c) => c.id === value) : undefined;
  const parent = selected?.parent_id ? categories.find((c) => c.id === selected.parent_id) : undefined;
  return (
    <Select
      value={selected ? selected.id : NONE}
      onValueChange={(v) => onChange(typeof v === "string" && v !== NONE ? v : null)}
    >
      <SelectTrigger id={id} className="h-10 w-full text-[14px]">
        <SelectValue>
          {selected
            ? parent
              ? `${parent.emoji} ${parent.name} › ${selected.name}`
              : `${selected.emoji} ${selected.name}`
            : "Sin categoría"}
        </SelectValue>
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={NONE} className="text-muted-foreground">
          Sin categoría
        </SelectItem>
        <SelectSeparator />
        {/* Cada madre seguida de sus subcategorías, con sangría. */}
        {nestCategories(categories).map(({ category: c, depth }) => (
          <SelectItem key={c.id} value={c.id} className={depth ? "pl-7 text-[13px]" : undefined}>
            {c.emoji} {c.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
