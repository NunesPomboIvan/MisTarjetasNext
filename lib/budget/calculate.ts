/**
 * lib/budget/calculate.ts
 *
 * Cuentas del presupuesto mensual (Cuenta → Presupuesto). Replica la planilla:
 *
 *   Dinero al inicio + Ingresos + Créditos − Tarjetas/Préstamos − Gastos − Deudas = Disponible
 *
 * El disponible se reparte en "destinos" (USD inmueble, USD personales…) y lo
 * que sobra queda como "Inversiones". Inversión total = Inversiones + los
 * destinos marcados como inversión; en dólares, dividido el TC del mes.
 */
import type { BudgetLine, Credit, Currency } from "@/lib/supabase/database.types";
import type { CategorySpend } from "@/lib/budget/categories";
import { lineCategoryIds, lineSpend } from "@/lib/budget/line-categories";

export interface BudgetRow {
  line: BudgetLine;
  /** Monto en la moneda del renglón. */
  amount: number;
  /** Monto en pesos (USD × TC). */
  ars: number;
  /** true si el mes tiene un monto propio (no usa el fijo). */
  custom: boolean;
  /** Sólo destinos: porcentaje del disponible. */
  pct?: number;
  /**
   * Renglón conectado a categorías: lo presupuestado, lo gastado (sólo
   * consumos de tarjeta) y lo que queda. `amount` es lo que resta del
   * disponible: lo que queda por gastar (lo gastado ya está en Tarjetas). Los
   * vencimientos sin consumo cargado son parte de lo que queda por gastar.
   */
  envelope?: {
    budget: number;
    /** Lo gastado: con tarjeta + lo pagado desde un lugar del dinero disponible. */
    spent: number;
    /** Sólo lo gastado con tarjeta (es lo único que resta del disponible). */
    cardSpent: number;
    /** Lo pagado desde un lugar (movimientos del mes). */
    paid: number;
    remaining: number;
    /** Vencimientos sin consumo cargado: todavía no suman, pero van a venir. */
    planned: number;
  };
}

export interface BudgetSummary {
  incomes: BudgetRow[];
  expenses: BudgetRow[];
  allocations: BudgetRow[];
  credits: number;
  /** Dinero disponible al empezar el mes (en pesos). */
  opening: number;
  /** Deudas a pagar en el mes (en pesos). */
  debts: number;
  cardsLoans: number;
  totalIncome: number;
  totalExpense: number;
  available: number;
  /** Lo que queda después de los destinos. */
  remainder: number;
  remainderPct: number;
  investmentTotal: number;
  /** null si no hay TC. */
  investmentUsd: number | null;
}

interface BudgetParams {
  lines: BudgetLine[];
  /** line_id → monto del mes (pisa default_amount). */
  monthValues: Map<string, number>;
  credits: Pick<Credit, "amount" | "currency">[];
  /** Deudas del mes (plata que debés): restan como un gasto. */
  debts?: Pick<Credit, "amount" | "currency">[];
  cardsLoans: number;
  /** ARS por 1 USD. null = sin TC (los USD cuentan 0). */
  rate: number | null;
  /** Gastado del mes por categoría (renglones conectados a alguna). */
  categorySpend?: Record<string, CategorySpend>;
  /** Dinero disponible al empezar el mes (en pesos): se suma al disponible. */
  opening?: number;
  /**
   * Lo pagado desde un lugar en cada renglón (line_id → monto en su moneda).
   * Sólo se ve en el envelope (suma a lo gastado): no cambia el disponible,
   * que sigue siendo planificado.
   */
  paidByLine?: Record<string, number>;
}

export function toArsAmount(amount: number, currency: Currency, rate: number | null): number {
  return currency === "USD" ? amount * (rate ?? 0) : amount;
}

const pctOf = (part: number, total: number) => (total > 0 ? (part / total) * 100 : 0);

export function computeBudget({
  lines,
  monthValues,
  credits,
  debts = [],
  cardsLoans,
  rate,
  categorySpend = {},
  opening = 0,
  paidByLine = {},
}: BudgetParams): BudgetSummary {
  const rows = [...lines]
    .filter((l) => !l.archived)
    .sort((a, b) => a.sort_order - b.sort_order)
    .map((line): BudgetRow => {
      const custom = monthValues.has(line.id);
      const planned = custom ? monthValues.get(line.id)! : Number(line.default_amount);
      // Gasto en pesos conectado a categorías: lo gastado le va restando.
      if (lineCategoryIds(line).length > 0 && line.kind === "expense" && line.currency === "ARS") {
        const spend = lineSpend(line, categorySpend);
        const cardSpent = spend.inCards;
        const paid = paidByLine[line.id] ?? 0;
        const spent = cardSpent + paid;
        const plannedBills = spend.planned.reduce((s, p) => s + p.amount, 0);
        // Lo que falta gastar. Lo de tarjeta ya está en "Tarjetas y
        // préstamos": no se cuenta dos veces. Lo pagado desde un lugar es
        // parte de lo planificado: suma a lo gastado, pero no cambia lo que
        // resta del disponible.
        const amount = Math.max(planned - cardSpent, 0);
        return {
          line,
          amount,
          ars: amount,
          custom,
          envelope: {
            budget: planned,
            spent,
            cardSpent,
            paid,
            remaining: planned - spent,
            planned: plannedBills,
          },
        };
      }
      return { line, amount: planned, ars: toArsAmount(planned, line.currency, rate), custom };
    });

  const incomes = rows.filter((r) => r.line.kind === "income");
  const expenses = rows.filter((r) => r.line.kind === "expense");
  const allocations = rows.filter((r) => r.line.kind === "allocation");

  const sum = (rs: BudgetRow[]) => rs.reduce((s, r) => s + r.ars, 0);
  const arsSum = (cs: Pick<Credit, "amount" | "currency">[]) =>
    cs.reduce((s, c) => s + toArsAmount(Number(c.amount), c.currency, rate), 0);
  const creditsTotal = arsSum(credits);
  const debtsTotal = arsSum(debts);

  const totalIncome = sum(incomes) + creditsTotal;
  const totalExpense = sum(expenses) + cardsLoans + debtsTotal;
  const available = opening + totalIncome - totalExpense;
  const allocated = sum(allocations);
  const remainder = available - allocated;

  for (const r of allocations) r.pct = pctOf(r.ars, available);

  const investmentTotal =
    remainder + allocations.filter((r) => r.line.is_investment).reduce((s, r) => s + r.ars, 0);

  return {
    incomes,
    expenses,
    allocations,
    credits: creditsTotal,
    opening,
    debts: debtsTotal,
    cardsLoans,
    totalIncome,
    totalExpense,
    available,
    remainder,
    remainderPct: pctOf(remainder, available),
    investmentTotal,
    investmentUsd: rate ? investmentTotal / rate : null,
  };
}

/** Renglones sugeridos para arrancar (los de la planilla). */
export const DEFAULT_BUDGET_LINES: Pick<
  BudgetLine,
  "name" | "kind" | "currency" | "is_investment"
>[] = [
  { name: "Ingresos", kind: "income", currency: "ARS", is_investment: false },
  { name: "Comida mensual", kind: "expense", currency: "ARS", is_investment: false },
  { name: "Expensas", kind: "expense", currency: "ARS", is_investment: false },
  { name: "Combustible", kind: "expense", currency: "ARS", is_investment: false },
  { name: "Salidas + Deportes", kind: "expense", currency: "ARS", is_investment: false },
  { name: "Servicios", kind: "expense", currency: "ARS", is_investment: false },
  { name: "Comida laboral", kind: "expense", currency: "ARS", is_investment: false },
  { name: "USD - Inmueble", kind: "allocation", currency: "USD", is_investment: false },
  { name: "USD Personales", kind: "allocation", currency: "USD", is_investment: true },
];

/** "YYYY-MM" válido. */
export function isMonthKey(v: unknown): v is string {
  return typeof v === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(v);
}
