/**
 * lib/credits/validate.ts
 *
 * Validación de un crédito / deuda, compartida por las server actions y el
 * cliente (que valida antes de aplicar el alta optimista y cerrar el sheet).
 */
import type { CreditInput } from "@/actions/credits";
import { isMonthKey } from "@/lib/budget/calculate";

export function validateCreditInput(input: CreditInput): string | null {
  if (!input.debtor.trim()) return "Indicá la persona";
  if (input.debtor.trim().length > 40) return "Nombre: máximo 40 caracteres";
  if (!(input.amount > 0)) return "Ingresá un monto mayor a 0";
  if (!["ARS", "USD"].includes(input.currency)) return "Moneda inválida";
  if (!isMonthKey(input.month)) return "Mes inválido";
  const n = input.installments ?? 1;
  if (!Number.isInteger(n) || n < 1 || n > 60) return "Cuotas: entre 1 y 60";
  if (input.endMonth != null) {
    if (!isMonthKey(input.endMonth)) return "Último mes inválido";
    if (input.endMonth < input.month) return "El último mes no puede ser anterior al primero";
  }
  return null;
}
