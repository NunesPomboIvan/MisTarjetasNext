import type * as React from "react";
import { Moon, Sun } from "lucide-react";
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
 * Saludo + selector de titular en la misma fila, altura acotada. El icono
 * cambia según sea de día (sol) o de noche (luna). La hora es la de
 * Argentina (el SSR corre en UTC).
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
  /** Acciones extra, a la izquierda del círculo del titular. */
  actions?: React.ReactNode;
}) {
  const hour = nowInArgentina().getHours();
  const isNight = hour < 6 || hour >= 20;
  const name = activeName?.trim() ?? "";
  const displayName = name ? capitalize(name.split(/\s+/)[0]) : "";

  return (
    <div className="flex min-h-[40px] items-center justify-between gap-3">
      <div className="flex min-w-0 items-center gap-2">
        {isNight ? (
          <Moon className="h-4 w-4 flex-shrink-0 text-white/80" />
        ) : (
          <Sun className="h-4 w-4 flex-shrink-0 text-amber-300" />
        )}
        <p className="truncate font-display text-[15px] font-bold tracking-tight text-white">
          {greeting(hour)}
          {displayName ? `, ${displayName}` : ""}
        </p>
      </div>
      <div className="flex flex-shrink-0 items-center gap-1.5">
        {actions}
        {titulares.length > 0 && <TitularSwitcher titulares={titulares} activeId={activeId} />}
      </div>
    </div>
  );
}
