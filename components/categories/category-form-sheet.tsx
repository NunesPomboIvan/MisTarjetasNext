"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Check, Loader2, Palette, Trash2 } from "lucide-react";
import { createCategory, deleteCategory, updateCategory } from "@/actions/categories";
import { DeleteConfirmDialog } from "@/components/shared/delete-confirm-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { childrenOf, rootCategories } from "@/lib/categories";
import { COLOR_PAIRS, deriveColors } from "@/lib/category-colors";
import { cn } from "@/lib/utils";
import type { Category } from "@/lib/supabase/database.types";

export type CategoryFormTarget =
  | { mode: "new"; parentId?: string }
  | { mode: "edit"; category: Category };

type SavedCategory = { id: string; parent_id: string | null };

const EMOJIS = [
  "🛒", "🍔", "🚗", "💊", "🎬", "👕", "⚡",
  "✈️", "💻", "🏠", "🐾", "🎮", "📚", "🍷",
  "💈", "🏋️", "🎁", "☕", "👶", "📦",
];

/** Alta y edición de una categoría o subcategoría, con vista previa. */
export function CategoryFormSheet({
  target,
  categories,
  onClose,
  onSaved,
}: {
  target: CategoryFormTarget | null;
  categories: Category[];
  onClose: () => void;
  onSaved?: (category: SavedCategory) => void;
}) {
  return (
    <Sheet open={target != null} onOpenChange={(o) => !o && onClose()}>
      <SheetContent side="bottom" className="max-h-[94dvh] gap-0 rounded-t-3xl">
        {target && (
          <CategoryForm target={target} categories={categories} onClose={onClose} onSaved={onSaved} />
        )}
      </SheetContent>
    </Sheet>
  );
}

function CategoryForm({
  target,
  categories,
  onClose,
  onSaved,
}: {
  target: CategoryFormTarget;
  categories: Category[];
  onClose: () => void;
  onSaved?: (category: SavedCategory) => void;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const editing = target.mode === "edit" ? target.category : null;
  const roots = rootCategories(categories);
  const initialParent = editing
    ? (editing.parent_id ?? null)
    : target.mode === "new"
      ? (target.parentId ?? null)
      : null;
  // Una subcategoría nueva arranca con el emoji y el color de su principal.
  const base = editing ?? roots.find((c) => c.id === initialParent);

  const [name, setName] = useState(editing?.name ?? "");
  const [emoji, setEmoji] = useState(base?.emoji ?? "📦");
  const [colors, setColors] = useState(
    base ? { bg: base.color_bg, text: base.color_text } : { bg: COLOR_PAIRS[4].bg, text: COLOR_PAIRS[4].text }
  );
  const [parentId, setParentId] = useState<string | null>(initialParent);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const parent = roots.find((c) => c.id === parentId);
  const subCount = editing ? childrenOf(categories, editing.id).length : 0;
  const isCustomColor = !COLOR_PAIRS.some((p) => p.bg === colors.bg);
  const title = editing
    ? editing.parent_id
      ? "Editar subcategoría"
      : "Editar categoría"
    : parent
      ? "Nueva subcategoría"
      : "Nueva categoría";

  function save() {
    if (!name.trim()) return toast.error("El nombre es requerido");
    if (!emoji.trim()) return toast.error("Elegí un emoji");
    startTransition(async () => {
      const data = {
        name: name.trim(),
        emoji: emoji.trim(),
        color_bg: colors.bg,
        color_text: colors.text,
      };
      const result = editing
        ? await updateCategory(editing.id, data)
        : await createCategory({ ...data, parent_id: parentId });
      if (!result.success) {
        toast.error(result.error);
        return;
      }
      toast.success(editing ? "Cambios guardados" : parent ? "Subcategoría creada" : "Categoría creada");
      const id = editing?.id ?? result.id;
      if (id) onSaved?.({ id, parent_id: parentId });
      onClose();
      router.refresh();
    });
  }

  function remove() {
    if (!editing) return;
    startTransition(async () => {
      const result = await deleteCategory(editing.id);
      if (!result.success) {
        toast.error(result.error);
        return;
      }
      toast.success(editing.parent_id ? "Subcategoría eliminada" : "Categoría eliminada");
      setConfirmDelete(false);
      onClose();
      router.refresh();
    });
  }

  return (
    <>
      <SheetHeader className="px-5">
        <SheetTitle className="text-[20px] font-bold tracking-tight">{title}</SheetTitle>
      </SheetHeader>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 pb-5">
        {/* Vista previa */}
        <div
          className="flex items-center gap-3.5 rounded-[20px] p-4"
          style={{
            backgroundColor: colors.bg,
            color: `color-mix(in srgb, ${colors.text} 75%, black)`,
          }}
        >
          <span
            aria-hidden
            className="flex h-[60px] w-[60px] flex-shrink-0 items-center justify-center overflow-hidden rounded-[18px] bg-white text-[32px]"
          >
            {emoji}
          </span>
          <span className="min-w-0">
            <span className="block truncate text-[20px] font-bold">{name.trim() || "Sin nombre"}</span>
            <span className="block truncate text-[13px] font-medium">
              {parent ? `Subcategoría de ${parent.name}` : "Categoría principal"}
            </span>
          </span>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="category-name">Nombre</Label>
          <Input
            id="category-name"
            value={name}
            maxLength={30}
            placeholder={parent ? "Ej. Combustible" : "Ej. Mascotas"}
            onChange={(e) => setName(e.target.value)}
            className="h-12 rounded-[14px] px-3.5 text-[16px]"
          />
        </div>

        <div role="group" aria-label="Emoji" className="space-y-1.5">
          <Label htmlFor="category-emoji">Emoji</Label>
          <div className="grid grid-cols-7 gap-1.5">
            {EMOJIS.map((e) => (
              <button
                key={e}
                type="button"
                aria-label={`Emoji ${e}`}
                aria-pressed={emoji === e}
                onClick={() => setEmoji(e)}
                className={cn(
                  "h-11 rounded-[12px] text-[21px]",
                  emoji === e ? "bg-primary/10 ring-2 ring-inset ring-primary" : "bg-muted"
                )}
              >
                {e}
              </button>
            ))}
            {/* Cualquier otro, con el teclado */}
            <input
              id="category-emoji"
              aria-label="Otro emoji"
              value={EMOJIS.includes(emoji) ? "" : emoji}
              placeholder="Otro"
              maxLength={10}
              onChange={(e) => setEmoji(e.target.value)}
              className={cn(
                "h-11 min-w-0 rounded-[12px] bg-muted text-center text-[16px] text-foreground outline-none placeholder:text-[12px] placeholder:text-muted-foreground focus:ring-2 focus:ring-inset focus:ring-primary",
                !EMOJIS.includes(emoji) && emoji && "ring-2 ring-inset ring-primary"
              )}
            />
          </div>
        </div>

        <div role="group" aria-label="Color" className="space-y-1.5">
          <p className="text-sm font-medium leading-none">Color</p>
          <div className="grid grid-cols-9 gap-1.5">
            {COLOR_PAIRS.map((p) => {
              const on = colors.bg === p.bg;
              return (
                <button
                  key={p.bg}
                  type="button"
                  aria-label={p.label}
                  aria-pressed={on}
                  onClick={() => setColors({ bg: p.bg, text: p.text })}
                  className="flex h-11 items-center justify-center rounded-[12px]"
                  style={{
                    backgroundColor: p.bg,
                    color: p.text,
                    boxShadow: on ? `inset 0 0 0 2.5px ${p.text}` : undefined,
                  }}
                >
                  {on && <Check className="h-4 w-4" strokeWidth={3} aria-hidden />}
                </button>
              );
            })}
            <label
              className="relative flex h-11 cursor-pointer items-center justify-center rounded-[12px] border border-border text-muted-foreground focus-within:ring-2 focus-within:ring-primary"
              style={
                isCustomColor
                  ? {
                      backgroundColor: colors.bg,
                      color: colors.text,
                      boxShadow: `inset 0 0 0 2.5px ${colors.text}`,
                    }
                  : undefined
              }
            >
              <Palette className="h-4 w-4" aria-hidden />
              <input
                type="color"
                aria-label="Otro color"
                value={colors.text}
                onChange={(e) => setColors(deriveColors(e.target.value))}
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
              />
            </label>
          </div>
        </div>

        {/* La principal se elige al crear: después no cambia. */}
        {!editing && (
          <div role="group" aria-label="Dentro de" className="space-y-1.5">
            <p className="text-sm font-medium leading-none">Dentro de</p>
            <div className="flex flex-wrap gap-1.5">
              {[null, ...roots].map((c) => {
                const on = parentId === (c?.id ?? null);
                return (
                  <button
                    key={c?.id ?? "root"}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setParentId(c?.id ?? null)}
                    className={cn(
                      "h-11 rounded-[12px] border px-3 text-[13px] font-semibold",
                      on
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-card text-foreground"
                    )}
                  >
                    {c ? `${c.emoji} ${c.name}` : "Ninguna"}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      <div className="flex gap-2 border-t border-border px-5 pt-3 pb-[calc(env(safe-area-inset-bottom)+1rem)]">
        {editing && (
          <Button
            variant="outline"
            aria-label={`Eliminar ${editing.name}`}
            disabled={pending}
            onClick={() => setConfirmDelete(true)}
            className="h-12 w-12 flex-shrink-0 rounded-[12px] text-destructive"
          >
            <Trash2 className="h-[18px] w-[18px]" />
          </Button>
        )}
        <Button
          className="h-12 flex-1 rounded-[12px] text-[15px] font-semibold"
          disabled={pending}
          onClick={save}
        >
          {pending && !confirmDelete && <Loader2 className="h-4 w-4 animate-spin" />}
          {editing ? "Guardar cambios" : parent ? "Guardar subcategoría" : "Guardar categoría"}
        </Button>
      </div>

      {editing && (
        <DeleteConfirmDialog
          open={confirmDelete}
          onOpenChange={setConfirmDelete}
          pending={pending}
          onConfirm={remove}
          title={editing.parent_id ? "¿Eliminar subcategoría?" : "¿Eliminar categoría?"}
          description={
            subCount > 0
              ? `También se eliminan sus ${subCount} subcategoría${subCount === 1 ? "" : "s"}. Los consumos que usaban "${editing.name}" o sus subcategorías quedarán sin categoría.`
              : `Los consumos que usaban "${editing.name}" quedarán sin categoría.`
          }
        />
      )}
    </>
  );
}
