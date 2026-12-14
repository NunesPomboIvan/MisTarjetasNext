/**
 * Color e ícono de las tarjetas de Inversiones. Cada inversión guarda su
 * color (fijo, no depende de la posición) y su tipo (define el ícono).
 */
import { Landmark, Layers, TrendingUp, Wallet, type LucideIcon } from "lucide-react";
import type { InvestmentColor, InvestmentKind } from "@/lib/supabase/database.types";

/** Paleta, en orden: el primero libre es el que toma una inversión nueva. */
export const INVESTMENT_COLORS: { key: InvestmentColor; label: string; bg: string; fg: string }[] = [
  { key: "blue", label: "Azul", bg: "#2F5BD3", fg: "#FFFFFF" },
  { key: "violet", label: "Violeta", bg: "#6D3FD1", fg: "#FFFFFF" },
  { key: "amber", label: "Ámbar", bg: "#F6B445", fg: "#3A2604" },
  { key: "lilac", label: "Lila", bg: "#E6DCFB", fg: "#2E1766" },
  { key: "green", label: "Verde", bg: "#0C7A67", fg: "#FFFFFF" },
];

export const INVESTMENT_KINDS: { key: InvestmentKind; label: string; icon: LucideIcon }[] = [
  { key: "bank", label: "Banco", icon: Landmark },
  { key: "broker", label: "Broker", icon: TrendingUp },
  { key: "cash", label: "Efectivo", icon: Wallet },
  { key: "other", label: "Otro", icon: Layers },
];

export const isInvestmentColor = (v: unknown): v is InvestmentColor =>
  INVESTMENT_COLORS.some((c) => c.key === v);
export const isInvestmentKind = (v: unknown): v is InvestmentKind =>
  INVESTMENT_KINDS.some((k) => k.key === v);

/** Colores de la tarjeta; sin color guardado (migración 0032 sin aplicar), según la posición. */
export function investmentColor(color: InvestmentColor | null | undefined, position: number) {
  return (
    INVESTMENT_COLORS.find((c) => c.key === color) ??
    INVESTMENT_COLORS[position % INVESTMENT_COLORS.length]
  );
}

export function investmentIcon(kind: InvestmentKind | null | undefined): LucideIcon {
  return (INVESTMENT_KINDS.find((k) => k.key === kind) ?? INVESTMENT_KINDS[3]).icon;
}

/** Primer color que no usa ninguna; si están todos usados, el que menos se repite. */
export function nextInvestmentColor(used: (InvestmentColor | null | undefined)[]): InvestmentColor {
  const count = new Map(INVESTMENT_COLORS.map((c) => [c.key, 0]));
  for (const c of used) if (c && count.has(c)) count.set(c, count.get(c)! + 1);
  let best = INVESTMENT_COLORS[0].key;
  for (const c of INVESTMENT_COLORS) if (count.get(c.key)! < count.get(best)!) best = c.key;
  return best;
}
