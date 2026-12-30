"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Settings, TrendingUp } from "lucide-react";

const ACTION =
  "flex h-9 w-9 items-center justify-center rounded-full text-white/85 transition-colors hover:bg-white/15 hover:text-white";

/** Accesos junto al saludo, sólo en Presupuesto: Inversiones y Renglones. */
export function BudgetActions() {
  const pathname = usePathname() ?? "";
  if (!pathname.startsWith("/presupuesto")) return null;
  return (
    <>
      <Link href="/inversiones" aria-label="Inversiones" title="Inversiones" className={ACTION}>
        <TrendingUp className="h-[18px] w-[18px]" />
      </Link>
      <Link href="/presupuesto/renglones" aria-label="Editar renglones" className={ACTION}>
        <Settings className="h-[18px] w-[18px]" />
      </Link>
    </>
  );
}
