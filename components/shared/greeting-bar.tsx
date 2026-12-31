import type * as React from "react";
import { AddButton } from "@/components/shared/add-button";
import { TitularSwitcher } from "@/components/titulares/titular-switcher";
import { capitalize, nowInArgentina } from "@/lib/utils";
import type { Titular } from "@/lib/supabase/database.types";

function greeting(hour: number): string {
  if (hour < 6) return "Buenas noches";
  if (hour < 13) return "Buen día";
  if (hour < 20) return "Buenas tardes";
  return "Buenas noches";
}

/**
 * Va sobre la franja azul (texto blanco).
 * Inicial del titular (abre el selector) + saludo a la izquierda; accesos y
 * el "+" a la derecha. La hora es la de Argentina (el SSR corre en UTC).
 */
export function GreetingBar({
  titulares,
  activeId,
  activeName,
  actions,
}: {
  titulares: Titular[];
  activeId: string | null;
  /** Nombre del titular activo (no el de la cuenta). */
  activeName?: string | null;
  /** Acciones extra, a la izquierda del "+". */
  actions?: React.ReactNode;
}) {
  const hour = nowInArgentina().getHours();
  const name = activeName?.trim() ?? "";
  const displayName = name ? capitalize(name.split(/\s+/)[0]) : "";

  return (
    <div className="flex min-h-[40px] items-center justify-between gap-3">
      <div className="flex min-w-0 items-center gap-2">
        {titulares.length > 0 && <TitularSwitcher titulares={titulares} activeId={activeId} />}
        <p className="truncate font-display text-[15px] font-bold tracking-tight text-white">
          {greeting(hour)}
          {displayName ? `, ${displayName}` : ""}
        </p>
      </div>
      <div className="flex flex-shrink-0 items-center gap-1.5">
        {actions}
        <AddButton />
      </div>
    </div>
  );
}
