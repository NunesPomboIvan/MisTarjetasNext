"use client";

import { useState } from "react";
import { AppLink as Link } from "@/components/shared/app-link";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { SectionHeader } from "@/components/shared/section-header";
import { CategoryFormSheet, type CategoryFormTarget } from "./category-form-sheet";
import {
  NO_CATEGORY_ID,
  splitTiles,
  squarify,
  type MosaicItem,
  type MosaicMonth,
  type TileRect,
} from "@/lib/category-mosaic";
import { childrenOf, rootCategories, rootIdMap } from "@/lib/categories";
import { parseLocalDate } from "@/lib/periods/calculate";
import { capitalize, cn, formatCurrency, formatDate } from "@/lib/utils";
import type { Category } from "@/lib/supabase/database.types";

/** Medidas de referencia del mosaico: el ancho real se adapta en porcentajes. */
const BOARD = { w: 358, h: 440 };

type Look = Pick<Category, "id" | "name" | "emoji" | "color_bg" | "color_text">;

const NO_CATEGORY: Look = {
  id: NO_CATEGORY_ID,
  name: "Sin categoría",
  emoji: "❓",
  color_bg: "#e7e5e4",
  color_text: "#57534e",
};

const monthName = (key: string) =>
  capitalize(formatDate(parseLocalDate(`${key}-01`), "MMMM yyyy"));

const money = (n: number) => formatCurrency(Math.round(n)).replace(/,00$/, "");

const percent = (part: number, total: number) => {
  const p = (part / total) * 100;
  return p > 0 && p < 1 ? "menos del 1%" : `${Math.round(p)}%`;
};

/** El color de texto de la categoría, más oscuro para que se lea sobre su fondo. */
const inkOf = (c: Look) => `color-mix(in srgb, ${c.color_text} 75%, black)`;

/** El fondo del bloque, apenas más intenso que el pastel: no se pierde con el de la pantalla. */
const fillOf = (c: Look) => `color-mix(in srgb, ${c.color_text} 7%, ${c.color_bg})`;

/** Borde fino del mismo tono que el bloque. */
const edgeOf = (c: Look) => `color-mix(in srgb, ${c.color_text} 35%, ${c.color_bg})`;

/**
 * Categorías: el mes como mosaico (bloques del tamaño de lo gastado). Al tocar
 * uno, abajo aparecen sus subcategorías, sus consumos y la edición.
 */
export function CategoriesView({
  categories,
  currentMonth,
  months,
  byMonth,
}: {
  categories: Category[];
  currentMonth: string;
  months: string[];
  byMonth: Record<string, MosaicMonth>;
}) {
  const [month, setMonth] = useState(currentMonth);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [form, setForm] = useState<CategoryFormTarget | null>(null);
  const [listOpen, setListOpen] = useState(false);

  const data = byMonth[month];
  const monthIndex = months.indexOf(month);
  const roots = rootCategories(categories);
  const lookOf = new Map<string, Look>([[NO_CATEGORY_ID, NO_CATEGORY], ...roots.map((c) => [c.id, c] as const)]);
  const { tiles, rest } = splitTiles(data.roots);
  const rects = squarify(tiles.map((t) => t.amount), BOARD.w, BOARD.h);
  const spent = new Map(data.roots.map((r) => [r.id, r]));
  const unused = roots.filter((c) => !spent.has(c.id));

  // Sin elección (o si se borró la elegida): la de mayor gasto del mes.
  const selected =
    (selectedId && (selectedId !== NO_CATEGORY_ID || spent.has(selectedId))
      ? lookOf.get(selectedId)
      : undefined) ?? lookOf.get(data.roots[0]?.id ?? roots[0]?.id ?? "");

  return (
    <div className="space-y-3">
      <SectionHeader
        title="Categorías"
        right={
          <button
            type="button"
            aria-label="Nueva categoría"
            onClick={() => setForm({ mode: "new" })}
            className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-[14px] bg-primary/10 text-primary transition-transform active:scale-95"
          >
            <Plus className="h-5 w-5" strokeWidth={2.4} />
          </button>
        }
      />

      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[12px] font-medium text-muted-foreground">Gastado en el mes</p>
          <p className="truncate font-display text-[20px] font-bold leading-tight tracking-tight tabular-nums text-foreground">
            {money(data.total)}
          </p>
        </div>
        <div className="flex flex-shrink-0 items-center rounded-[14px] border border-border bg-card">
          <MonthButton
            label="Mes anterior"
            disabled={monthIndex <= 0}
            onClick={() => setMonth(months[monthIndex - 1])}
          >
            <ChevronLeft className="h-[18px] w-[18px]" />
          </MonthButton>
          <span aria-live="polite" className="w-[116px] text-center text-[13px] font-semibold text-foreground">
            {monthName(month)}
          </span>
          <MonthButton
            label="Mes siguiente"
            disabled={monthIndex >= months.length - 1}
            onClick={() => setMonth(months[monthIndex + 1])}
          >
            <ChevronRight className="h-[18px] w-[18px]" />
          </MonthButton>
        </div>
      </div>

      {tiles.length > 0 ? (
        // El margen negativo compensa el aire de cada bloque contra los bordes.
        <div className="relative -mx-[3px]" style={{ height: BOARD.h }}>
          {tiles.map((t, i) => (
            <Tile
              key={t.id}
              look={lookOf.get(t.id)!}
              amount={t.amount}
              rect={rects[i]}
              active={selected?.id === t.id}
              onClick={() => setSelectedId(t.id)}
            />
          ))}
        </div>
      ) : (
        <p className="rounded-[20px] border border-border bg-card px-4 py-10 text-center text-[13px] text-muted-foreground">
          No hay consumos de tarjeta que venzan en {monthName(month).toLowerCase()}
        </p>
      )}

      {selected && (
        <SelectedPanel
          look={selected}
          amount={spent.get(selected.id)?.amount ?? 0}
          hasExpenses={spent.has(selected.id)}
          total={data.total}
          subs={childrenOf(categories, selected.id)}
          subSpend={data.subs}
          onSeeExpenses={() => setListOpen(true)}
          onEdit={(category) => setForm({ mode: "edit", category })}
          onNewSub={() => setForm({ mode: "new", parentId: selected.id })}
          category={roots.find((c) => c.id === selected.id)}
        />
      )}

      {rest.length > 0 && (
        <ChipGroup title="Con menos gasto">
          {rest.map((r) => {
            const look = lookOf.get(r.id)!;
            return (
              <CategoryChip
                key={r.id}
                look={look}
                detail={money(r.amount)}
                active={selected?.id === r.id}
                onClick={() => setSelectedId(r.id)}
              />
            );
          })}
        </ChipGroup>
      )}
      {unused.length > 0 && (
        <ChipGroup title="Sin gastos este mes">
          {unused.map((c) => (
            <CategoryChip
              key={c.id}
              look={c}
              active={selected?.id === c.id}
              onClick={() => setSelectedId(c.id)}
            />
          ))}
        </ChipGroup>
      )}

      <p className="px-1 text-[12px] text-muted-foreground">
        Los consumos de tarjeta cuentan en el mes en que vence el resumen, igual que en Presupuesto.
      </p>

      <Sheet open={listOpen} onOpenChange={setListOpen}>
        <SheetContent
          side="bottom"
          className="max-h-[85dvh] overflow-y-auto rounded-t-3xl pb-[env(safe-area-inset-bottom)]"
        >
          {selected && (
            <ExpenseList
              look={selected}
              month={monthName(month)}
              amount={spent.get(selected.id)?.amount ?? 0}
              items={spent.get(selected.id)?.items ?? []}
              categories={categories}
            />
          )}
        </SheetContent>
      </Sheet>

      <CategoryFormSheet
        target={form}
        categories={categories}
        onClose={() => setForm(null)}
        onSaved={(c) => setSelectedId(c.parent_id ?? rootIdMap(categories).get(c.id) ?? c.id)}
      />
    </div>
  );
}

function MonthButton({
  label,
  disabled,
  onClick,
  children,
}: {
  label: string;
  disabled: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="flex h-11 w-10 items-center justify-center text-muted-foreground transition-colors hover:text-foreground disabled:opacity-30"
    >
      {children}
    </button>
  );
}

function Tile({
  look,
  amount,
  rect,
  active,
  onClick,
}: {
  look: Look;
  amount: number;
  rect: TileRect;
  active: boolean;
  onClick: () => void;
}) {
  const ink = inkOf(look);
  // Bajito: todo en una línea. Grande: números grandes.
  const low = rect.h < 90;
  const big = rect.w > 150 && rect.h > 130;
  // Chico de ancho o de alto: letra y márgenes más chicos.
  const compact = rect.w < 105 || rect.h < 105;
  return (
    <div
      className="absolute p-[3px]"
      style={{
        left: `${(rect.x / BOARD.w) * 100}%`,
        top: rect.y,
        width: `${(rect.w / BOARD.w) * 100}%`,
        height: rect.h,
      }}
    >
      <button
        type="button"
        aria-pressed={active}
        onClick={onClick}
        className={cn(
          "flex h-full w-full overflow-hidden rounded-[16px] text-left transition-transform active:scale-[0.98]",
          low ? "items-center gap-2 px-3" : "flex-col justify-between",
          !low && (compact ? "p-2.5" : "p-3")
        )}
        style={{
          backgroundColor: fillOf(look),
          color: ink,
          boxShadow: active ? `inset 0 0 0 2.5px ${ink}` : `inset 0 0 0 1px ${edgeOf(look)}`,
        }}
      >
        <span
          aria-hidden
          className={cn("leading-none", big ? "text-[34px]" : compact || low ? "text-[18px]" : "text-[22px]")}
        >
          {look.emoji}
        </span>
        <span className="block w-full min-w-0">
          <span className={cn("block truncate font-semibold", compact || low ? "text-[12px]" : "text-[13px]")}>
            {look.name}
          </span>
          <span
            className={cn(
              "block truncate font-bold tracking-tight tabular-nums",
              big ? "text-[22px] leading-tight" : compact || low ? "text-[13px]" : "text-[16px]"
            )}
          >
            {money(amount)}
          </span>
        </span>
      </button>
    </div>
  );
}

function SelectedPanel({
  look,
  category,
  amount,
  hasExpenses,
  total,
  subs,
  subSpend,
  onSeeExpenses,
  onEdit,
  onNewSub,
}: {
  look: Look;
  /** Sin valor en "Sin categoría": no se edita. */
  category?: Category;
  amount: number;
  hasExpenses: boolean;
  total: number;
  subs: Category[];
  subSpend: Record<string, number>;
  onSeeExpenses: () => void;
  onEdit: (c: Category) => void;
  onNewSub: () => void;
}) {
  const sortedSubs = [...subs].sort((a, b) => (subSpend[b.id] ?? 0) - (subSpend[a.id] ?? 0));
  return (
    <section aria-label={look.name} className="rounded-[20px] border border-border bg-card p-4">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="min-w-0 truncate text-[16px] font-semibold text-foreground">
          <span aria-hidden>{look.emoji}</span> {look.name}
        </h2>
        <span className="flex-shrink-0 text-[13px] tabular-nums text-muted-foreground">
          {amount > 0
            ? `${money(amount)} · ${percent(amount, total)}`
            : hasExpenses
              ? money(amount)
              : "Sin gastos"}
        </span>
      </div>

      {category && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {sortedSubs.map((s) => (
            <button
              key={s.id}
              type="button"
              aria-label={`Editar subcategoría ${s.name}`}
              onClick={() => onEdit(s)}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-[10px] bg-muted px-2.5 text-[12.5px] font-medium text-foreground transition-transform active:scale-[0.97]"
            >
              <span aria-hidden>{s.emoji}</span>
              {s.name}
              {subSpend[s.id] > 0 && (
                <span className="tabular-nums text-muted-foreground">{money(subSpend[s.id])}</span>
              )}
            </button>
          ))}
          <button
            type="button"
            onClick={onNewSub}
            className="inline-flex min-h-[36px] items-center gap-1 rounded-[10px] border border-dashed border-muted-foreground/50 px-2.5 text-[12.5px] font-medium text-muted-foreground transition-colors hover:text-primary"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden />
            Subcategoría
          </button>
        </div>
      )}

      {(hasExpenses || category) && (
        <div className="mt-4 flex gap-2">
          {hasExpenses && (
            <Button className="h-11 flex-1" onClick={onSeeExpenses}>
              Ver consumos
            </Button>
          )}
          {category && (
            <Button
              variant="secondary"
              className={cn("h-11", hasExpenses ? "w-24" : "flex-1")}
              onClick={() => onEdit(category)}
            >
              Editar
            </Button>
          )}
        </div>
      )}
    </section>
  );
}

function ChipGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2 pt-1">
      <h2 className="px-1 text-[12px] font-semibold text-muted-foreground">{title}</h2>
      <div className="flex flex-wrap gap-1.5">{children}</div>
    </section>
  );
}

function CategoryChip({
  look,
  detail,
  active,
  onClick,
}: {
  look: Look;
  detail?: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "inline-flex min-h-[40px] items-center gap-1.5 rounded-[12px] border bg-card px-3 text-[13px] font-medium text-foreground transition-transform active:scale-[0.97]",
        active ? "border-primary ring-1 ring-primary" : "border-border"
      )}
    >
      <span aria-hidden>{look.emoji}</span>
      {look.name}
      {detail && <span className="tabular-nums text-muted-foreground">{detail}</span>}
    </button>
  );
}

/** Los consumos que suman en el bloque: el total coincide con el del mosaico. */
function ExpenseList({
  look,
  month,
  amount,
  items,
  categories,
}: {
  look: Look;
  month: string;
  amount: number;
  items: MosaicItem[];
  categories: Category[];
}) {
  const names = new Map(categories.map((c) => [c.id, c.name]));
  return (
    <>
      <SheetHeader>
        <SheetTitle>
          {look.emoji} {look.name}
        </SheetTitle>
        <SheetDescription>
          {month} · {money(amount)}
        </SheetDescription>
      </SheetHeader>
      <div className="px-4 pb-4">
        <div className="overflow-hidden rounded-[16px] border border-border [&>*:not(:last-child)]:border-b [&>*:not(:last-child)]:border-border">
          {items.map((it) => (
            <Link
              key={it.key}
              href={`/expenses/${it.expenseId}`}
              className="flex min-h-[52px] items-center gap-2 px-4 py-2.5 transition-colors hover:bg-muted/50"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14px] font-medium text-foreground">{it.name}</span>
                <span className="block truncate text-[12px] text-muted-foreground">
                  {[
                    formatDate(parseLocalDate(it.date), "d MMM"),
                    it.detail,
                    it.categoryId ? names.get(it.categoryId) : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </span>
              <span className="flex-shrink-0 text-[14px] font-semibold tabular-nums text-foreground">
                {formatCurrency(it.amount)}
              </span>
              <ChevronRight className="h-4 w-4 flex-shrink-0 text-muted-foreground/70" />
            </Link>
          ))}
        </div>
      </div>
    </>
  );
}
