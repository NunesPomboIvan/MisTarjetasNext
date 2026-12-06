/**
 * lib/budget/validate.ts
 *
 * Validaciones del presupuesto compartidas por las server actions y el
 * cliente (que valida antes de aplicar un cambio optimista y cerrar el sheet).
 */
import type { BudgetEntryInput, BudgetLineInput } from "@/actions/budget";
import { isMonthKey } from "@/lib/budget/calculate";

export function validateBudgetLine(input: BudgetLineInput): string | null {
  if (!input.name.trim()) return "El nombre es requerido";
  if (input.name.trim().length > 40) return "Máximo 40 caracteres";
  if (!["income", "expense", "allocation"].includes(input.kind)) return "Tipo inválido";
  if (!["ARS", "USD"].includes(input.currency)) return "Moneda inválida";
  if (!Number.isFinite(input.default_amount)) return "Monto inválido";
  return null;
}

export function validateBudgetEntry(input: BudgetEntryInput): string | null {
  const name = input.name.trim();
  if (!name) return "Poné un nombre";
  if (name.length > 40) return "Máximo 40 caracteres";
  if (!isMonthKey(input.month)) return "Mes inválido";
  if (!(input.amount > 0)) return "Ingresá un monto mayor a 0";
  if (!["income", "expense"].includes(input.kind)) return "Tipo inválido";
  if (!["ARS", "USD"].includes(input.currency)) return "Moneda inválida";
  return null;
}

/** Mismo criterio que addBudgetEntry para reusar un renglón por nombre. */
export const sameLineName = (a: string, b: string) =>
  a.trim().toLocaleLowerCase("es") === b.trim().toLocaleLowerCase("es");
