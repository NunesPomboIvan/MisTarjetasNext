"use client";

import { useLayoutEffect } from "react";
import { usePathname } from "next/navigation";
import { FolderNotch, FolderPanelEdge, useFolderBandThemeColor } from "./folder-tabs";
import { GuardedLink } from "./guarded-link";
import { cn } from "@/lib/utils";

// El detalle de una tarjeta (/cards/:id) se abre desde Tarjetas, y los
// períodos de cada mes, desde Vencimientos o el presupuesto.
const TABS = [
  { href: "/presupuesto", label: "Presupuesto", match: ["/presupuesto"] },
  { href: "/tarjetas", label: "Tarjetas", match: ["/tarjetas", "/cards"] },
  { href: "/vencimientos", label: "Vencimientos", match: ["/vencimientos", "/periodos"] },
  { href: "/more", label: "Cuenta", match: ["/more"] },
];

/**
 * Navegación principal: solapas tipo carpeta, iguales a las de la pantalla de
 * alta (`FolderTabs`), pero cada una es un link a su pantalla. Ocupan todo el
 * ancho: la primera y la última siguen derecho hasta el borde.
 */
export function MainTabs() {
  const pathname = usePathname() ?? "/";
  useFolderBandThemeColor();

  // El encabezado se conserva entre solapas y el que scrollea es el <body>
  // (ver globals.css), así que Next no vuelve arriba solo al cambiar.
  useLayoutEffect(() => {
    document.body.scrollTop = 0;
  }, [pathname]);

  const activeIndex = TABS.findIndex((t) =>
    t.match.some((m) => pathname === m || pathname.startsWith(`${m}/`))
  );
  const last = TABS.length - 1;

  return (
    <>
      <nav aria-label="Principal" className="flex">
        {TABS.map((tab, i) => {
          const active = i === activeIndex;
          return (
            <GuardedLink
              key={tab.href}
              href={tab.href}
              // Al apoyar el dedo (o pasar el mouse) pide la pantalla con sus
              // datos, no sólo el skeleton. Ver experimental.dynamicOnHover.
              unstable_dynamicOnHover
              aria-current={active ? "page" : undefined}
              className={cn(
                "relative flex h-12 flex-auto items-center justify-center whitespace-nowrap px-2 text-[14px] outline-none transition-colors focus-visible:underline max-[374px]:px-1 max-[374px]:text-[12.5px]",
                active
                  ? "rounded-t-[20px] bg-background font-bold text-foreground"
                  : "font-medium text-white/85 hover:text-white"
              )}
            >
              {tab.label}
              {active && i > 0 && <FolderNotch side="left" />}
              {active && i < last && <FolderNotch side="right" />}
            </GuardedLink>
          );
        })}
      </nav>
      <FolderPanelEdge squareLeft={activeIndex === 0} squareRight={activeIndex === last} />
    </>
  );
}
