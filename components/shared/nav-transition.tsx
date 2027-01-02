"use client";

import * as React from "react";
import { usePathname, useRouter } from "next/navigation";
import { useNavigationBlocker } from "./navigation-blocker";
import { navKind, staysUnderMainHeader, type NavDirection } from "./nav-kind";

/**
 * Animaciones entre pantallas (estilos en globals.css, `data-nav`).
 *
 * Usa `document.startViewTransition` directo y no `<ViewTransition>` de React
 * porque React no anima las navegaciones por historial, y los botones de volver
 * hacen `router.back()`. El gesto de volver del iPhone no pasa por acá: el
 * sistema ya lo anima.
 */

/**
 * Mientras se espera la pantalla nueva el navegador congela la actual. Si
 * tarda más que esto, se descongela y el cambio se ve sin animación.
 */
const MAX_WAIT_MS = 700;

/** Si el navegador no arranca la animación en este tiempo, se navega sin ella. */
const START_WAIT_MS = 300;

type PushOptions = Parameters<ReturnType<typeof useRouter>["push"]>[1];

interface NavTransitionValue {
  /** Navega con animación. false = no corresponde animar y no hizo nada. */
  tryPush: (href: string, options?: PushOptions) => boolean;
  push: (href: string) => void;
  /** Destino de respaldo de "volver": navega hacia adelante, se ve como volver. */
  pushBack: (href: string) => void;
  back: () => void;
}

/** Para `AppLink`, que también se usa fuera del provider (null). */
export const NavTransitionContext = React.createContext<NavTransitionValue | null>(null);

function canAnimate(): boolean {
  return (
    typeof document.startViewTransition === "function" &&
    !window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

export function NavTransitionProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { isBlocked } = useNavigationBlocker();
  /** Avisa al navegador que la pantalla nueva ya está en el DOM. */
  const arrivedRef = React.useRef<(() => void) | null>(null);
  const currentRef = React.useRef<ViewTransition | null>(null);
  /** Pantalla anterior, para saber qué animación deshace el "volver". */
  const previousRef = React.useRef<string | null>(null);
  const pathnameRef = React.useRef(pathname);

  React.useLayoutEffect(() => {
    if (pathnameRef.current !== pathname) {
      previousRef.current = pathnameRef.current;
      pathnameRef.current = pathname;
    }
    arrivedRef.current?.();
  }, [pathname]);

  const value = React.useMemo<NavTransitionValue>(() => {
    function animate(to: string | null, direction: NavDirection, navigate: () => void) {
      const from = window.location.pathname;
      const root = document.documentElement;

      arrivedRef.current?.();
      root.dataset.nav = navKind(from, to, direction);
      root.toggleAttribute("data-nav-main", staysUnderMainHeader(from, to));

      // El navegador llama a la función recién al dibujar un cuadro. Si no dibuja
      // (página tapada, ahorro de energía) el toque no se puede perder.
      let navigated = false;
      const startTimer = window.setTimeout(() => {
        navigated = true;
        transition.skipTransition();
        navigate();
      }, START_WAIT_MS);

      const transition = document.startViewTransition(
        () =>
          new Promise<void>((resolve) => {
            window.clearTimeout(startTimer);
            if (navigated) {
              resolve();
              return;
            }
            navigated = true;
            const timer = window.setTimeout(() => {
              transition.skipTransition();
              done();
            }, MAX_WAIT_MS);
            function done() {
              window.clearTimeout(timer);
              if (arrivedRef.current === done) arrivedRef.current = null;
              resolve();
            }
            arrivedRef.current = done;
            navigate();
          })
      );
      currentRef.current = transition;
      // Saltear la animación rechaza `ready`; no es un error.
      transition.ready.catch(() => {});
      const clean = () => {
        if (currentRef.current !== transition) return;
        currentRef.current = null;
        delete root.dataset.nav;
        root.removeAttribute("data-nav-main");
      };
      transition.finished.then(clean, clean);
    }

    function tryNavigate(href: string, direction: NavDirection, options?: PushOptions) {
      const target = new URL(href, window.location.href);
      // Mismo camino con otros filtros: es la misma pantalla.
      if (
        !canAnimate() ||
        target.origin !== window.location.origin ||
        target.pathname === window.location.pathname ||
        // Entre solapas el cambio es directo: con un fundido, los bloques
        // blancos de la pantalla anterior se ven encima de la nueva.
        navKind(window.location.pathname, target.pathname, direction) === "tab"
      ) {
        return false;
      }
      animate(target.pathname, direction, () => router.push(href, options));
      return true;
    }

    const tryPush = (href: string, options?: PushOptions) =>
      tryNavigate(href, "forward", options);

    return {
      tryPush,
      push: (href) => {
        if (!tryPush(href)) router.push(href);
      },
      pushBack: (href) => {
        if (!tryNavigate(href, "back")) router.push(href);
      },
      back: () => {
        // Con cambios sin guardar el "atrás" abre una confirmación: no se
        // puede congelar la pantalla detrás.
        // Entre solapas, igual que al tocarlas: sin animación.
        const isTabChange =
          navKind(window.location.pathname, previousRef.current, "back") === "tab";
        if (isBlocked || isTabChange || !canAnimate()) router.back();
        else animate(previousRef.current, "back", () => router.back());
      },
    };
  }, [router, isBlocked]);

  return <NavTransitionContext.Provider value={value}>{children}</NavTransitionContext.Provider>;
}

/** Navegación con animación. Fuera del provider navega normal. */
export function useNavTransition(): NavTransitionValue {
  const router = useRouter();
  const value = React.useContext(NavTransitionContext);
  return React.useMemo(
    () =>
      value ?? {
        tryPush: () => false,
        push: (href) => router.push(href),
        pushBack: (href) => router.push(href),
        back: () => router.back(),
      },
    [value, router]
  );
}
