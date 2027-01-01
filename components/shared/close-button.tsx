"use client";

import { X } from "lucide-react";
import { useNavigationBlocker } from "./navigation-blocker";
import { useNavStack } from "./nav-stack";
import { useNavTransition } from "./nav-transition";

/** Cruz de las pantallas de alta: vuelve a donde estabas. */
export function CloseButton({ href = "/presupuesto" }: { href?: string }) {
  const nav = useNavTransition();
  const { isBlocked, message } = useNavigationBlocker();
  const { canGoBack } = useNavStack();

  function close() {
    // Con cambios sin guardar, el "atrás" ya pide confirmación
    // (useUnsavedChangesGuard): no se pregunta dos veces.
    if (canGoBack) nav.back();
    else if (!isBlocked || window.confirm(message)) nav.pushBack(href);
  }

  return (
    <button
      type="button"
      onClick={close}
      aria-label="Cerrar"
      className="flex h-11 w-11 items-center justify-center rounded-full text-white/85 transition-colors hover:text-white active:scale-95"
    >
      <X className="h-5 w-5" strokeWidth={2.4} />
    </button>
  );
}
