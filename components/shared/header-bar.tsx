import { AccountButton } from "@/components/shared/account-button";
import { AddButton } from "@/components/shared/add-button";
import { capitalize } from "@/lib/utils";

/**
 * Va sobre la franja azul (texto blanco).
 * Inicial y nombre del titular activo a la izquierda (abren Cuenta); el "+" a
 * la derecha.
 */
export function HeaderBar({
  activeName,
}: {
  /** Nombre del titular activo (no el de la cuenta). */
  activeName?: string | null;
}) {
  const name = activeName?.trim() ?? "";
  const displayName = name ? capitalize(name.split(/\s+/)[0]) : "";

  return (
    <div className="flex min-h-[40px] items-center justify-between gap-3">
      <AccountButton name={displayName} />
      <AddButton />
    </div>
  );
}
