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
  return (
    <Select
      value={selected ? selected.id : NONE}
      onValueChange={(v) => onChange(typeof v === "string" && v !== NONE ? v : null)}
    >
      <SelectTrigger id={id} className="h-10 w-full text-[14px]">
        <SelectValue>
          {selected ? `${selected.emoji} ${selected.name}` : "Sin categoría"}
        </SelectValue>
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={NONE} className="text-muted-foreground">
          Sin categoría
        </SelectItem>
        <SelectSeparator />
        {categories.map((c) => (
          <SelectItem key={c.id} value={c.id}>
            {c.emoji} {c.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
