/**
 * lib/budget/bank-fund.ts
 *
 * El resumen de una tarjeta se paga desde el mismo banco: busca el lugar
 * (dinero disponible) que corresponde al banco de la tarjeta por su nombre.
 */
import type { BudgetFund } from "@/lib/supabase/database.types";

type Candidate = Pick<BudgetFund, "id" | "name" | "kind" | "currency" | "in_budget">;

/** Palabras que no identifican al banco ("Banco Macro", "Cuenta sueldo ICBC"). */
const GENERIC = new Set([
  "banco", "bank", "de", "del", "la", "el", "cuenta", "caja", "ahorro", "ahorros", "sueldo", "corriente", "pesos",
]);

function words(name: string): string[] {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w && !GENERIC.has(w));
}

/**
 * El lugar en pesos del mismo banco, o null si no hay ninguno o hay más de
 * uno posible (ahí se pregunta). Un nombre igual gana sobre uno parecido.
 * No cuentan el efectivo ni los lugares fuera del mes (ej. un plazo fijo).
 */
export function fundForBank<T extends Candidate>(bank: string | null | undefined, funds: T[]): T | null {
  const target = words(bank ?? "");
  if (target.length === 0) return null;
  const options = funds
    .filter((f) => f.kind !== "cash" && f.currency === "ARS" && f.in_budget !== false)
    .map((fund) => ({ fund, w: words(fund.name) }))
    .filter(({ w }) => w.length > 0);
  const exact = options.filter(({ w }) => w.join(" ") === target.join(" "));
  const found = exact.length
    ? exact
    : options.filter(({ w }) => target.every((t) => w.includes(t)) || w.every((t) => target.includes(t)));
  return found.length === 1 ? found[0].fund : null;
}
