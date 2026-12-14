/**
 * Color e ícono de las tarjetas de Inversiones. Cada inversión guarda su
 * color (un hex cualquiera; no depende de la posición) y su ícono (uno de
 * la lista o un emoji).
 */
import {
  Banknote,
  Bitcoin,
  Briefcase,
  Building2,
  Car,
  ChartColumn,
  ChartPie,
  Coins,
  CreditCard,
  DollarSign,
  Euro,
  Gem,
  Gift,
  Globe,
  GraduationCap,
  HandCoins,
  Heart,
  House,
  Landmark,
  Layers,
  Leaf,
  Lock,
  Plane,
  PiggyBank,
  Shield,
  Smartphone,
  Sprout,
  Star,
  Target,
  TrendingUp,
  Umbrella,
  Vault,
  Wallet,
  type LucideIcon,
} from "lucide-react";

/** Paleta sugerida, en orden: el primero libre es el que toma una inversión nueva. */
export const INVESTMENT_COLORS: { label: string; bg: string; fg: string }[] = [
  { label: "Azul", bg: "#2F5BD3", fg: "#FFFFFF" },
  { label: "Violeta", bg: "#6D3FD1", fg: "#FFFFFF" },
  { label: "Ámbar", bg: "#F6B445", fg: "#3A2604" },
  { label: "Lila", bg: "#E6DCFB", fg: "#2E1766" },
  { label: "Verde", bg: "#0C7A67", fg: "#FFFFFF" },
];

/** Íconos principales (los de siempre), primero en el selector. */
export const INVESTMENT_ICON_PRESETS = [
  { key: "landmark", label: "Banco" },
  { key: "trending-up", label: "Broker" },
  { key: "wallet", label: "Efectivo" },
  { key: "layers", label: "Otro" },
] as const;

export const INVESTMENT_ICONS: Record<string, LucideIcon> = {
  landmark: Landmark,
  "trending-up": TrendingUp,
  wallet: Wallet,
  layers: Layers,
  "piggy-bank": PiggyBank,
  banknote: Banknote,
  coins: Coins,
  "hand-coins": HandCoins,
  "dollar-sign": DollarSign,
  euro: Euro,
  bitcoin: Bitcoin,
  "credit-card": CreditCard,
  vault: Vault,
  "chart-pie": ChartPie,
  "chart-column": ChartColumn,
  "building-2": Building2,
  briefcase: Briefcase,
  house: House,
  car: Car,
  plane: Plane,
  gem: Gem,
  gift: Gift,
  "graduation-cap": GraduationCap,
  smartphone: Smartphone,
  shield: Shield,
  lock: Lock,
  umbrella: Umbrella,
  target: Target,
  star: Star,
  heart: Heart,
  globe: Globe,
  leaf: Leaf,
  sprout: Sprout,
};

export const DEFAULT_INVESTMENT_ICON = "layers";

export const isHexColor = (v: unknown): v is string => typeof v === "string" && /^#[0-9A-Fa-f]{6}$/.test(v);

/** Nombres de la versión anterior (0032), por si quedaron guardados así. */
const LEGACY_COLORS: Record<string, string> = {
  blue: "#2F5BD3",
  violet: "#6D3FD1",
  amber: "#F6B445",
  lilac: "#E6DCFB",
  green: "#0C7A67",
};

/** Color guardado → hex (acepta los nombres viejos); null si no es válido. */
export function normalizeColor(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const c = v.trim();
  if (/^#[0-9A-Fa-f]{6}$/.test(c)) return c;
  return LEGACY_COLORS[c.toLowerCase()] ?? null;
}

/** Un ícono válido: de la lista, o un texto corto (emoji). */
export const isInvestmentIcon = (v: unknown): v is string =>
  typeof v === "string" && (v in INVESTMENT_ICONS || (v.trim().length > 0 && [...v].length <= 4));

/** Texto legible sobre el fondo: el de la paleta, o blanco/oscuro según la luminancia. */
export function textColorFor(bg: string): string {
  const preset = INVESTMENT_COLORS.find((c) => c.bg.toLowerCase() === bg.toLowerCase());
  if (preset) return preset.fg;
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(bg.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.4 ? "#1A1A1A" : "#FFFFFF";
}

/** Colores de la tarjeta; sin color guardado, según la posición. */
export function investmentColor(color: string | null | undefined, position: number) {
  const bg = normalizeColor(color) ?? INVESTMENT_COLORS[position % INVESTMENT_COLORS.length].bg;
  return { bg, fg: textColorFor(bg) };
}

/** Primer color de la paleta que no usa ninguna; si están todos usados, el que menos se repite. */
export function nextInvestmentColor(used: (string | null | undefined)[]): string {
  const count = new Map(INVESTMENT_COLORS.map((c) => [c.bg.toLowerCase(), 0]));
  for (const c of used) {
    const k = normalizeColor(c)?.toLowerCase();
    if (k && count.has(k)) count.set(k, count.get(k)! + 1);
  }
  let best = INVESTMENT_COLORS[0].bg;
  for (const c of INVESTMENT_COLORS) if (count.get(c.bg.toLowerCase())! < count.get(best.toLowerCase())!) best = c.bg;
  return best;
}
