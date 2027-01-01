"use client";

import { useEffect, useLayoutEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import type { PrefetchKind } from "next/dist/client/components/router-reducer/router-reducer-types";
import { FolderNotch, FolderPanelEdge, useFolderBandThemeColor } from "./folder-tabs";
import { GuardedLink } from "./guarded-link";
import { cn } from "@/lib/utils";

// El detalle de una tarjeta (/cards/:id) se abre desde Tarjetas, y los
// períodos de cada mes, desde Vencimientos o el presupuesto.
const TABS = [
  { href: "/presupuesto", label: "Presupuesto", match: ["/presupuesto"] },
  { href: "/tarjetas", label: "Tarjetas", match: ["/tarjetas", "/cards"] },
  { href: "/vencimientos", label: "Vencimientos", match: ["/vencimientos", "/periodos"] },
  { href: "/inversiones", label: "Inversiones", match: ["/inversiones"] },
];

/** Solapa a la que pertenece una ruta (-1 si ninguna). */
export function mainTabIndex(path: string) {
  return TABS.findIndex((t) => t.match.some((m) => path === m || path.startsWith(`${m}/`)));
}

/** Cada cuánto se revisa si alguna solapa precargada venció. */
const RENEW_MS = 20_000;

/**
 * Mantiene las cuatro solapas precargadas con sus datos, para que cambiar sea
 * instantáneo. `<Link prefetch>` las pide al aparecer y después de cada
 * escritura, pero no cuando vencen por tiempo (staleTimes en next.config):
 * eso se renueva acá, sólo con la app a la vista. Si siguen vigentes, no
 * hace ningún pedido.
 */
function useKeepTabsWarm() {
  const router = useRouter();
  useEffect(() => {
    const renew = () => {
      if (document.visibilityState !== "visible") return;
      for (const tab of TABS) router.prefetch(tab.href, { kind: "full" as PrefetchKind });
    };
    const id = window.setInterval(renew, RENEW_MS);
    document.addEventListener("visibilitychange", renew);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", renew);
    };
  }, [router]);
}

/**
 * Navegación principal: solapas tipo carpeta, iguales a las de la pantalla de
 * alta (`FolderTabs`), pero cada una es un link a su pantalla. Ocupan todo el
 * ancho: la primera y la última siguen derecho hasta el borde.
 */
export function MainTabs() {
  const pathname = usePathname() ?? "/";
  useFolderBandThemeColor();
  useKeepTabsWarm();

  // El encabezado se conserva entre solapas y el que scrollea es el <body>
  // (ver globals.css), así que Next no vuelve arriba solo al cambiar.
  useLayoutEffect(() => {
    document.body.scrollTop = 0;
  }, [pathname]);

  // La solapa tocada se marca en el momento, sin esperar a que se arme la
  // pantalla nueva (Next recién cambia la ruta cuando está lista). Al cambiar
  // la ruta se olvida y vuelve a mandar la URL.
  const [tapped, setTapped] = useState<string | null>(null);
  const [lastPathname, setLastPathname] = useState(pathname);
  if (lastPathname !== pathname) {
    setLastPathname(pathname);
    setTapped(null);
  }
  const shown = tapped ?? pathname;

  const activeIndex = mainTabIndex(shown);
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
              // Con sus datos, no sólo el skeleton: al tocar ya está lista.
              prefetch
              // Si todavía no llegó, la pide al apoyar el dedo.
              unstable_dynamicOnHover
              onNavigate={() => setTapped(tab.href)}
              aria-current={active ? "page" : undefined}
              className={cn(
                "relative flex h-12 flex-auto items-center justify-center whitespace-nowrap px-2 text-[14px] outline-none [-webkit-tap-highlight-color:transparent] touch-manipulation focus-visible:underline max-[374px]:px-1 max-[374px]:text-[12.5px]",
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
