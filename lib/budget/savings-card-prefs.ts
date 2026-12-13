"use client";

import * as React from "react";

/**
 * Qué se ve en la tarjeta de Ahorro del presupuesto (debajo del total del
 * mes), además de los destinos marcados para mostrarse ahí. Se guarda en el
 * dispositivo (localStorage): no va a la base.
 */
export interface SavingsCardPrefs {
  /** Renglón "Inversiones": lo que sobra después de los destinos. */
  showInvestments: boolean;
  /** Renglón "Ahorro": el total en dólares. */
  showSavings: boolean;
}

const KEY = "mt:savingsCardPrefs";
const DEFAULTS: SavingsCardPrefs = { showInvestments: true, showSavings: true };

function subscribe(cb: () => void) {
  if (typeof window === "undefined") return () => {};
  const handler = (e: StorageEvent) => {
    if (e.key === KEY) cb();
  };
  window.addEventListener("storage", handler);
  return () => window.removeEventListener("storage", handler);
}

// Se devuelve el texto guardado (estable entre renders); se parsea afuera.
function getSnapshot(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

function getServerSnapshot(): string | null {
  return null;
}

function parse(raw: string | null): SavingsCardPrefs {
  if (!raw) return DEFAULTS;
  try {
    const v = JSON.parse(raw) as Partial<SavingsCardPrefs>;
    return {
      showInvestments: v.showInvestments ?? DEFAULTS.showInvestments,
      showSavings: v.showSavings ?? DEFAULTS.showSavings,
    };
  } catch {
    return DEFAULTS;
  }
}

export function useSavingsCardPrefs(): {
  prefs: SavingsCardPrefs;
  setPref: (key: keyof SavingsCardPrefs, value: boolean) => void;
} {
  const raw = React.useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const prefs = React.useMemo(() => parse(raw), [raw]);

  const setPref = React.useCallback((key: keyof SavingsCardPrefs, value: boolean) => {
    try {
      const next = JSON.stringify({ ...parse(window.localStorage.getItem(KEY)), [key]: value });
      window.localStorage.setItem(KEY, next);
      // El evento storage no llega a la misma pestaña: se avisa a mano.
      window.dispatchEvent(new StorageEvent("storage", { key: KEY, newValue: next }));
    } catch {
      /* noop */
    }
  }, []);

  return { prefs, setPref };
}
