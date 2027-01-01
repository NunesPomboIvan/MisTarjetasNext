"use client";

import * as React from "react";
import Link from "next/link";
import { NavTransitionContext } from "./nav-transition";

// unstable_dynamicOnHover existe en el <Link> del App Router (ver
// next/dist/client/app-dir/link.d.ts) pero el tipo exportado de next/link es
// el compartido con Pages Router y no lo trae.
export type AppLinkProps = React.ComponentProps<typeof Link> & {
  unstable_dynamicOnHover?: boolean;
};

/** `<Link>` de Next con la animación de cambio de pantalla. */
export function AppLink({ onNavigate, ...props }: AppLinkProps) {
  const nav = React.useContext(NavTransitionContext);
  const { href, replace, scroll } = props;

  return (
    <Link
      {...props}
      onNavigate={(e) => {
        let prevented = false;
        onNavigate?.({
          preventDefault: () => {
            prevented = true;
            e.preventDefault();
          },
        });
        if (prevented || replace || typeof href !== "string") return;
        // Si se anima, la navegación la hace tryPush.
        if (nav?.tryPush(href, { scroll: scroll ?? true })) e.preventDefault();
      }}
    />
  );
}
