"use client";

import * as React from "react";
import { AppLink, type AppLinkProps } from "./app-link";
import { useNavigationBlocker } from "./navigation-blocker";

/**
 * `<Link>` de Next que, si hay un formulario con cambios sin guardar
 * (`useUnsavedChangesGuard`), pide confirmación antes de navegar.
 * Se usa en `BackButton` y `MainTabs`. Patrón oficial de Next (onNavigate).
 */
export function GuardedLink({ onNavigate, ...props }: AppLinkProps) {
  const { isBlocked, message } = useNavigationBlocker();

  return (
    <AppLink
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
