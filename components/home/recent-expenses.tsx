"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { Money } from "@/components/shared/money";
import { parseLocalDate } from "@/lib/periods/calculate";
import { cn, formatDate } from "@/lib/utils";
import { CARD_TYPE_LABEL } from "@/lib/cards/card-type-label";
import type { CardType, Category, Expense } from "@/lib/supabase/database.types";

export type RecentExpense = Expense & {
  category: Category | null;
  card: { name: string; bank: string | null; last_four: string | null; type: CardType } | null;
};

/** "Macro · Visa 4016": banco, red y últimos 4 dígitos. */
function cardLabel(card: RecentExpense["card"]): string {
  if (!card) return "";
  const bank = card.bank || card.name;
  const brandAndNumber = [CARD_TYPE_LABEL[card.type], card.last_four].filter(Boolean).join(" ");
  return [bank, brandAndNumber].filter(Boolean).join(" · ");
}

/** Espacio debajo de la lista: el padding inferior del layout (pb-6 + pb-2). */
const BOTTOM_GAP = 32;

/** Hasta dónde puede llegar la lista: el borde de abajo menos el safe area (padding del body). */
function bottomLimit(): number {
  const safeArea = parseFloat(getComputedStyle(document.body).paddingBottom) || 0;
  return window.innerHeight - safeArea - BOTTOM_GAP;
}

/** Fecha de compra en formato "29/09/2026". */
function purchaseLabel(expenseDate: string): string {
  return formatDate(parseLocalDate(expenseDate), "dd/MM/yyyy");
}

interface RecentExpensesProps {
  expenses: RecentExpense[];
}

/**
 * Últimos consumos cargados (orden por created_at), con acceso al listado
 * completo. La home no scrollea: se muestran tantas filas como entren por
 * encima del borde de abajo (se mide al montar y al cambiar el tamaño).
 * La home se revalida desde las server actions de consumos
 * (revalidatePath("/", "layout")), así que la lista se actualiza sola al
 * cargar, editar o borrar.
 */
export function RecentExpenses({ expenses }: RecentExpensesProps) {
  const listRef = useRef<HTMLDivElement>(null);
  const dataKey = expenses.map((e) => e.id).join(",");
  // Cantidad de filas que entran, asociada a la lista y al alto medidos.
  // Mientras no hay medición vigente se renderizan todas para poder medirlas.
  const [fit, setFit] = useState<{ key: string; count: number } | null>(null);
  const visibleCount = fit && fit.key === dataKey ? fit.count : expenses.length;

  useLayoutEffect(() => {
    function measure() {
      const list = listRef.current;
      if (!list) return;
      const limit = bottomLimit();
      const rows = Array.from(list.querySelectorAll<HTMLElement>("[data-row]"));
      let count = 0;
      for (const row of rows) {
        // +4 por el padding inferior del contenedor (py-1).
        if (row.getBoundingClientRect().bottom + 4 <= limit) count++;
        else break;
      }
      setFit({ key: dataKey, count: Math.max(1, count) });
    }
    if (!fit || fit.key !== dataKey) measure();
  }, [dataKey, fit]);

  // Al abrir la app el layout todavía se acomoda después de la primera
  // medición (fuentes, alto del carrusel, alerta de vencimiento, viewport y
  // safe area de iOS), y la lista quedaba con una fila de más que no
  // entraba. Volvemos a medir ante cualquiera de esos cambios: se renderizan
  // todas las filas y el layout effect de arriba recorta antes del paint.
  // Se observa lo que está por encima de la lista (no la lista en sí), así recortarla no dispara otra medición.
  useEffect(() => {
    const list = listRef.current;
    const section = list?.closest("section");
    if (!list || !section) return;

    let frame = 0;
    const remeasure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => setFit(null));
    };

    const observer = new ResizeObserver(remeasure);
    for (let el = section.previousElementSibling; el; el = el.previousElementSibling) {
      observer.observe(el);
    }

    window.addEventListener("resize", remeasure);
    window.addEventListener("load", remeasure);
    window.addEventListener("pageshow", remeasure);
    window.visualViewport?.addEventListener("resize", remeasure);
    document.fonts?.ready.then(remeasure);

    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("resize", remeasure);
      window.removeEventListener("load", remeasure);
      window.removeEventListener("pageshow", remeasure);
      window.visualViewport?.removeEventListener("resize", remeasure);
    };
  }, []);

  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-[11px] font-bold uppercase tracking-[0.18em] text-muted-foreground">
          Últimos consumos
        </h2>
        {expenses.length > 0 && (
          <Link
            href="/expenses"
            className="text-[12px] font-semibold text-primary transition-opacity active:opacity-70"
          >
            Ver todos
          </Link>
        )}
      </div>

      <div ref={listRef} className="glass-card rounded-[20px] px-5 py-1">
        {expenses.length === 0 ? (
          <div className="flex flex-col items-center gap-3 py-6 text-center">
            <p className="text-[13px] text-muted-foreground">Todavía no cargaste consumos</p>
            <Link
              href="/nuevo"
              className="btn-glass-primary inline-flex h-9 items-center rounded-full px-4 text-[13px] font-semibold"
            >
              Cargar el primero
            </Link>
          </div>
        ) : (
          expenses.slice(0, visibleCount).map((expense, i) => {
            const cat = expense.category;
            const bg = cat?.color_bg ?? "#DCE6F2";
            const fg = cat?.color_text ?? "#2360BD";
            const label = cardLabel(expense.card);
            const amount = expense.recurring ? expense.installment_amount : expense.total_amount;
            return (
              <div key={expense.id} data-row>
                {i > 0 && <div className="h-px bg-border dark:bg-white/[0.16]" />}
                <Link
                  href={`/expenses/${expense.id}`}
                  aria-label={`Ver consumo ${expense.description}`}
                  className="group flex w-full items-center gap-3 py-2.5 text-left"
                >
                  {/* Mismo badge "3D" que el listado de cada tarjeta
                      (ExpenseItem): marco con luz + sombra y el emoji
                      flotando con sombra propia. */}
                  <div
                    className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-[13px] text-[22px]"
                    style={{
                      background: `radial-gradient(130% 130% at 32% 24%, #ffffff 0%, ${bg} 72%, ${bg} 100%)`,
                      boxShadow: `0 5px 12px -3px rgba(0,0,0,0.40), 0 2px 6px ${fg}40, inset 0 1px 1.5px rgba(255,255,255,0.95), inset 0 -2px 4px ${fg}26`,
                    }}
                  >
                    <span style={{ filter: "drop-shadow(0 2px 2px rgba(0,0,0,0.28))" }}>
                      {cat?.emoji ?? "🧾"}
                    </span>
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[14px] font-semibold leading-tight text-foreground">
                      {expense.description}
                    </p>
                    {label && <p className="truncate text-[11.5px] text-muted-foreground">{label}</p>}
                  </div>
                  <div className="flex flex-shrink-0 flex-col items-end">
                    <Money
                      amount={amount}
                      currency={expense.currency}
                      className={cn(
                        "text-[14px] font-semibold leading-tight tabular-nums text-foreground",
                        amount < 0 && "text-emerald-600 dark:text-emerald-400"
                      )}
                    />
                    <span className="text-[11.5px] text-muted-foreground">
                      {purchaseLabel(expense.expense_date)}
                    </span>
                  </div>
                </Link>
              </div>
            );
          })
        )}
      </div>
    </section>
  );
}
