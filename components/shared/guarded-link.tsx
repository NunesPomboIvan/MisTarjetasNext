"use client";

import * as React from "react";
import Link from "next/link";
import { useNavigationBlocker } from "./navigation-blocker";

// unstable_dynamicOnHover existe en el <Link> del App Router (ver
// next/dist/client/app-dir/link.d.ts) pero el tipo exportado de next/link es
// el compartido con Pages Router y no lo trae.
type GuardedLinkProps = React.ComponentProps<typeof Link> & {
  unstable_dynamicOnHover?: boolean;
};

/**
 * `<Link>` de Next que, si hay un formulario con cambios sin guardar
 * (`useUnsavedChangesGuard`), pide confirmación antes de navegar.
 * Se usa en `BackButton` y `BottomNav`. Patrón oficial de Next (onNavigate).
 */
export function GuardedLink({ onNavigate, ...props }: GuardedLinkProps) {
  const { isBlocked, message } = useNavigationBlocker();

  return (
    <Link
      {...props}
      onNavigate={(e) => {
        if (isBlocked && !window.confirm(message)) {
          e.preventDefault();
          return;
        }
        onNavigate?.(e);
      }}
    />
  );
}
