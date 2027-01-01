"use client";

import { useLayoutEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { mainTabIndex } from "./main-tabs";

const DURATION_MS = 300;
const OFFSET_PX = 56;

/**
 * Al cambiar de solapa, el contenido entra deslizándose desde el lado de la
 * solapa tocada; el encabezado queda quieto. Sólo anima la entrada, así que no
 * demora el cambio ni bloquea los toques. Con "Reducir movimiento" es sólo un
 * fundido. Dentro de una misma solapa (ej. abrir una tarjeta) no hace nada.
 */
export function TabTransition({ children }: { children: React.ReactNode }) {
  const index = mainTabIndex(usePathname() ?? "/");
  const previous = useRef(index);
  const ref = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const from = previous.current;
    previous.current = index;
    if (from === index || from < 0 || index < 0) return;

    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const x = index > from ? OFFSET_PX : -OFFSET_PX;
    const animation = ref.current?.animate?.(
      still
        ? [{ opacity: 0 }, { opacity: 1 }]
        : [
            { opacity: 0, transform: `translateX(${x}px)` },
            { opacity: 1, transform: "none" },
          ],
      { duration: still ? 160 : DURATION_MS, easing: "cubic-bezier(0.22, 1, 0.36, 1)" }
    );
    return () => animation?.cancel();
  }, [index]);

  return (
    // clip (no hidden) para no crear un scroll propio: rompería lo que queda
    // pegado arriba. Los -mx-4/px-4 dejan llegar el contenido hasta el borde.
    <div className="-mx-4 flex flex-1 flex-col overflow-x-clip px-4">
      <div ref={ref} className="flex flex-1 flex-col">
        {children}
      </div>
    </div>
  );
}
