"use client";

import { useEffect, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { useNavigationBlocker } from "./navigation-blocker";
import { isFormPath } from "./form-paths";

/**
 * Botón flotante "+", lo único fijo abajo (la navegación está en las solapas
 * de arriba, `MainTabs`). No aparece en las pantallas de alta y edición.
 */
export function AddButton() {
  const pathname = usePathname() ?? "/";
  const router = useRouter();
  const { isBlocked, message } = useNavigationBlocker();
  const ref = useRef<HTMLButtonElement>(null);
  const hidden = isFormPath(pathname);

  // Cuánto tapa el botón desde el borde de abajo (con el safe area del
  // iPhone). El layout lo usa como padding inferior para que al final del
  // scroll se vea y se pueda tocar todo.
  useEffect(() => {
    const button = ref.current;
    if (!button) return;
    const root = document.documentElement;
    const measure = () => {
      const covered = Math.max(0, window.innerHeight - button.getBoundingClientRect().top);
      root.style.setProperty("--add-button-space", `${Math.ceil(covered)}px`);
    };
    measure();
    window.addEventListener("resize", measure);
    return () => {
      window.removeEventListener("resize", measure);
      root.style.removeProperty("--add-button-space");
    };
  }, [hidden]);

  if (hidden) return null;

  // Dentro de una tarjeta concreta (detalle o subpáginas) abre el alta con esa
  // tarjeta preseleccionada; en el resto, sin preselección.
  const cardMatch = pathname.match(/^\/cards\/([^/]+)/);

  function handleAdd() {
    if (isBlocked && !window.confirm(message)) return;
    router.push(cardMatch ? `/nuevo?card_id=${cardMatch[1]}` : "/nuevo");
  }

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[calc(1rem+max(env(safe-area-inset-bottom)-14px,0px))] z-50 flex justify-center">
      <button
        ref={ref}
        type="button"
        onClick={handleAdd}
        aria-label="Agregar"
        data-add-button
        // Opaco: flota sobre el contenido y no debe transparentarlo.
        className="gradient-primary pointer-events-auto flex h-[60px] w-[60px] items-center justify-center rounded-[18px] border border-white/15 text-white shadow-[0_10px_28px_-6px_rgba(0,0,0,0.6),0_0_20px_-4px_rgba(0,85,164,0.7)] transition-transform active:scale-95"
      >
        <Plus className="h-6 w-6" strokeWidth={2.6} />
      </button>
    </div>
  );
}
