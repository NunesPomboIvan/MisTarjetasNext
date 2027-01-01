"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { useNavigationBlocker } from "./navigation-blocker";
import { useNavTransition } from "./nav-transition";

/**
 * Botón "+" de las pantallas principales: arriba a la derecha, sobre la franja
 * azul (`HeaderBar`). Las pantallas internas no lo llevan: se llega con la
 * casita de `BackButton`.
 */
export function AddButton() {
  const pathname = usePathname() ?? "/";
  const router = useRouter();
  const nav = useNavTransition();
  const { isBlocked, message } = useNavigationBlocker();

  // Dentro de una tarjeta concreta (detalle) abre el alta con esa tarjeta
  // preseleccionada; en el resto, sin preselección.
  const cardMatch = pathname.match(/^\/cards\/([^/]+)/);

  const href = cardMatch ? `/nuevo?card_id=${cardMatch[1]}` : "/nuevo";

  // Precargada, para que la pantalla suba apenas se toca.
  useEffect(() => {
    router.prefetch(href);
  }, [router, href]);

  function handleAdd() {
    if (isBlocked && !window.confirm(message)) return;
    nav.push(href);
  }

  return (
    <button
      type="button"
      onClick={handleAdd}
      aria-label="Agregar"
      // El after agranda el área táctil a 44 px sin agrandar el círculo.
      className="relative ml-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white text-[#2360BD] shadow-[0_0_0_2.5px_#2360BD,0_0_0_4px_rgba(255,255,255,0.6)] transition-transform after:absolute after:-inset-1 active:scale-95"
    >
      <Plus className="h-5 w-5" strokeWidth={2.6} />
    </button>
  );
}
