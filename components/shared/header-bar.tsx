import type * as React from "react";
import { AddButton } from "@/components/shared/add-button";
import { TitularSwitcher } from "@/components/titulares/titular-switcher";
import { capitalize } from "@/lib/utils";
import type { Titular } from "@/lib/supabase/database.types";

/**
 * Va sobre la franja azul (texto blanco).
 * Inicial del titular (abre el selector) + su nombre a la izquierda; accesos y
 * el "+" a la derecha.
 */
export function HeaderBar({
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
  const name = activeName?.trim() ?? "";
  const displayName = name ? capitalize(name.split(/\s+/)[0]) : "";

  return (
    <div className="flex min-h-[40px] items-center justify-between gap-3">
      <div className="flex min-w-0 items-center gap-2">
        {titulares.length > 0 && <TitularSwitcher titulares={titulares} activeId={activeId} />}
        {displayName && (
          <p className="truncate font-display text-[15px] font-bold tracking-tight text-white">{displayName}</p>
        )}
      </div>
      <div className="flex flex-shrink-0 items-center gap-1.5">
        {actions}
        <AddButton />
      </div>
    </div>
  );
}
