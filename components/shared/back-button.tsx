"use client";

import { usePathname } from "next/navigation";
import { ChevronLeft, House } from "lucide-react";
import { isFormPath } from "./form-paths";
import { GuardedLink } from "./guarded-link";
import { useNavigationBlocker } from "./navigation-blocker";
import { useNavStack } from "./nav-stack";
import { useNavTransition } from "./nav-transition";

interface BackButtonProps {
  /**
   * Destino de respaldo: se usa SOLO cuando no hay historial in-app al que
   * volver (deep-link directo o refresh). En el flujo normal el botón hace un
   * pop real del stack (`router.back()`), así respeta siempre el origen real.
   */
  href?: string;
  /** Override manual del label del origen. Por defecto usa el de la pila. */
  label?: string;
  /**
   * Solo el ícono de flecha, sin texto. El área táctil se mantiene (botón
   * cuadrado de 40px) y el label de accesibilidad queda fijo en "Volver".
   */
  iconOnly?: boolean;
}

/**
 * "Volver" de las pantallas internas. Fuera de las de alta y edición va unido
 * a una casita que lleva derecho a Inicio (Presupuesto), sin tener que volver
 * pantalla por pantalla.
 */
export function BackButton({ href = "/", label, iconOnly = false }: BackButtonProps) {
  const nav = useNavTransition();
  const pathname = usePathname() ?? "/";
  const { isBlocked, message } = useNavigationBlocker();
  const { canGoBack, parentLabel } = useNavStack();

  const text = label ?? parentLabel ?? "Volver";

  function go() {
    if (isBlocked && !window.confirm(message)) return;
    if (canGoBack) nav.back();
    else nav.pushBack(href);
  }

  if (!isFormPath(pathname)) {
    const half =
      "flex h-full w-[42px] items-center justify-center text-muted-foreground transition-colors hover:text-foreground active:bg-muted";
    return (
      <div className="flex h-10 shrink-0 overflow-hidden rounded-full border border-border bg-card">
        <button
          type="button"
          onClick={go}
          aria-label={text === "Volver" ? "Volver" : `Volver a ${text}`}
          className={half}
        >
          <ChevronLeft className="h-5 w-5" />
        </button>
        <span aria-hidden className="my-2.5 w-px bg-border" />
        <GuardedLink href="/presupuesto" aria-label="Ir al inicio" className={half}>
          <House className="h-[18px] w-[18px]" />
        </GuardedLink>
      </div>
    );
  }

  if (iconOnly) {
    return (
      <button
        type="button"
        onClick={go}
        aria-label="Volver"
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-border bg-card text-muted-foreground transition-colors hover:text-foreground active:scale-95"
      >
        <ChevronLeft className="h-5 w-5 flex-shrink-0" />
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={go}
      aria-label={text === "Volver" ? "Volver" : `Volver a ${text}`}
      className="flex h-10 shrink-0 items-center gap-1 rounded-full border border-border bg-card pl-1.5 pr-3 text-muted-foreground transition-colors hover:text-foreground active:scale-95"
    >
      <ChevronLeft className="h-5 w-5 flex-shrink-0" />
      <span className="max-w-[38vw] truncate text-[13px] font-semibold">{text}</span>
    </button>
  );
}
