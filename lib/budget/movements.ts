/**
 * lib/budget/movements.ts
 *
 * Movimientos fechados del dinero disponible (migración 0034): pagos,
 * cobros, ajustes y aportes, cada uno en un lugar (banco, billetera,
 * efectivo) y en la moneda de ese lugar.
 *
 * - Saldo de un lugar en un mes = con cuánto arranca el mes (el saldo real
 *   cargado o, si no hay, cómo cerró el mes anterior) + ingresos − pagos −
 *   aportes ± ajustes del mes.
 * - Un ajuste deja el saldo calculado igual al real de hoy.
 * - Lo gastado (o cobrado) de un renglón = suma de sus movimientos del mes.
 *
 * Un gasto desde un lugar baja el saldo del lugar y lo que queda del
 * renglón. El Disponible del presupuesto sigue siendo planificado: sólo
 * cambia si el gasto se pasa de lo presupuestado (ver computeBudget,
 * `paidByLine`).
 */
import type {
  BudgetFund,
  BudgetFundBalance,
  BudgetLine,
  Currency,
  FundMovement,
  FundMovementKind,
} from "@/lib/supabase/database.types";

export const MOVEMENT_KIND_LABEL: Record<FundMovementKind, string> = {
  payment: "Pago",
  income: "Ingreso",
  adjustment: "Ajuste de saldo",
  investment: "Aporte a inversión",
};

/**
 * Cómo se llama un movimiento en el historial de un lugar. Los "payment" de
 * un renglón son gastos (aportes si el renglón es de Ahorro e inversiones);
 * los de Vencimientos siguen siendo pagos.
 */
export function movementKindLabel(
  kind: FundMovementKind,
  lineKind: BudgetLine["kind"] | null | undefined
): string {
  if (kind === "payment" && lineKind) return lineKind === "allocation" ? "Aporte" : "Gasto";
  return MOVEMENT_KIND_LABEL[kind];
}

/**
 * Gasto (o aporte) cargado desde un lugar: ¿alcanza el saldo del lugar en el
 * mes del gasto? Al editar, `excludeId` saca el propio movimiento (su monto
 * no cuenta como ya descontado). Devuelve null si alcanza o el saldo
 * disponible si no.
 */
export function insufficientBalance({
  fundId,
  date,
  amount,
  balances,
  movements,
  excludeId,
}: {
  fundId: string;
  date: string;
  /** En la moneda del lugar. */
  amount: number;
  balances: Pick<BudgetFundBalance, "fund_id" | "month" | "amount">[];
  movements: (MovementLike & { id?: string })[];
  excludeId?: string;
}): { available: number } | null {
  const { current } = fundBalance({
    fundId,
    month: monthOfDate(date),
    balances,
    movements: excludeId ? movements.filter((m) => m.id !== excludeId) : movements,
  });
  return round2(amount) > round2(current) ? { available: current } : null;
}

/** Lo mínimo de un movimiento para las cuentas. */
export type MovementLike = Pick<FundMovement, "fund_id" | "month" | "kind" | "amount"> &
  Partial<Pick<FundMovement, "line_id" | "date">>;

const round2 = (n: number) => Math.round(n * 100) / 100;

/** "YYYY-MM-DD" válido (fecha real). */
export function isDateKey(v: unknown): v is string {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const [y, m, d] = v.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

/** "2026-12-14" → "2026-12". */
export const monthOfDate = (date: string) => date.slice(0, 7);

/** Cuánto suma (o resta) el movimiento al saldo del lugar. */
export function signedAmount(m: Pick<MovementLike, "kind" | "amount">): number {
  const a = Number(m.amount);
  if (m.kind === "income" || m.kind === "adjustment") return a;
  return -a;
}

/**
 * Pasa un monto de una moneda a otra con el TC (ARS por 1 USD). null si
 * hace falta el TC y no hay.
 */
export function convertAmount(
  amount: number,
  from: Currency,
  to: Currency,
  rate: number | null
): number | null {
  if (from === to) return amount;
  if (!rate || rate <= 0) return null;
  return from === "USD" ? amount * rate : amount / rate;
}

export interface FundBalance {
  /** Con cuánto arrancó el mes (moneda del lugar). */
  opening: number;
  /** real: saldo cargado en el mes. carry: cómo cerró el anterior. none: nada todavía. */
  source: "real" | "carry" | "none";
  /** Movimientos del mes, con signo. */
  net: number;
  /** Saldo al día de hoy (o al cierre, en un mes pasado). */
  current: number;
}

/**
 * Saldo de un lugar en un mes, en su moneda. Arranca con el último saldo
 * real cargado (en ese mes o antes) y le suma los movimientos desde ese mes.
 * Sin saldos cargados, arranca en 0 con todos los movimientos anteriores.
 */
export function fundBalance({
  fundId,
  month,
  balances,
  movements,
}: {
  fundId: string;
  month: string;
  balances: Pick<BudgetFundBalance, "fund_id" | "month" | "amount">[];
  movements: MovementLike[];
}): FundBalance {
  const own = movements.filter((m) => m.fund_id === fundId);
  const lastReal = balances
    .filter((b) => b.fund_id === fundId && b.month <= month)
    .sort((a, b) => b.month.localeCompare(a.month))[0];

  const netOf = (pred: (m: MovementLike) => boolean) =>
    round2(own.filter(pred).reduce((s, m) => s + signedAmount(m), 0));

  const net = netOf((m) => m.month === month);
  let opening: number;
  let source: FundBalance["source"];
  if (lastReal && lastReal.month === month) {
    opening = Number(lastReal.amount);
    source = "real";
  } else if (lastReal) {
    opening = round2(
      Number(lastReal.amount) + netOf((m) => m.month >= lastReal.month && m.month < month)
    );
    source = "carry";
  } else {
    const before = own.filter((m) => m.month < month);
    opening = netOf((m) => m.month < month);
    source = before.length > 0 ? "carry" : "none";
  }
  return { opening, source, net, current: round2(opening + net) };
}

/**
 * Dinero disponible hoy, en pesos: lo que hay en los lugares que cuentan
 * para el mes, con los movimientos ya aplicados. Es sólo para mostrar: el
 * presupuesto sigue partiendo del saldo con el que arrancó el mes.
 *
 * - Mes con saldos reales: el saldo de hoy de cada lugar cargado o con
 *   movimientos en el mes.
 * - Mes que arranca con el sobrante calculado: ese sobrante ± los
 *   movimientos del mes.
 */
export function availableNow({
  month,
  funds,
  balances,
  movements,
  opening,
  rate,
}: {
  month: string;
  funds: Pick<BudgetFund, "id" | "currency" | "in_budget">[];
  balances: Pick<BudgetFundBalance, "fund_id" | "month" | "amount">[];
  movements: MovementLike[];
  opening: { amount: number; source: "real" | "carry" | "none" };
  rate: number | null;
}): number {
  const carry = opening.source === "carry";
  let total = carry ? opening.amount : 0;
  for (const f of funds) {
    if (f.in_budget === false) continue;
    const inMonth = (x: { fund_id: string; month: string }) => x.fund_id === f.id && x.month === month;
    if (!carry && !balances.some(inMonth) && !movements.some(inMonth)) continue;
    const b = fundBalance({ fundId: f.id, month, balances, movements });
    total += convertAmount(carry ? b.net : b.current, f.currency, "ARS", rate) ?? 0;
  }
  return round2(total);
}

/**
 * Ajuste para que el saldo calculado quede igual al real: real − actual.
 * 0 = no hace falta ajustar.
 */
export function adjustmentFor(real: number, current: number): number {
  return round2(real - current);
}

/** Qué tipo de movimiento hace avanzar un renglón: cobros los ingresos, pagos el resto. */
export function lineMovementKind(kind: BudgetLine["kind"]): "income" | "payment" {
  return kind === "income" ? "income" : "payment";
}

/**
 * Lo pagado (o cobrado) de un renglón en un mes, en la moneda del renglón.
 * Los movimientos de un lugar en otra moneda se pasan con el TC del mes; sin
 * TC no se pueden sumar y quedan afuera.
 */
export function lineDone({
  line,
  month,
  movements,
  fundCurrency,
  rate,
}: {
  line: Pick<BudgetLine, "id" | "kind" | "currency">;
  month: string;
  movements: MovementLike[];
  /** fund_id → moneda del lugar. */
  fundCurrency: Map<string, Currency> | Record<string, Currency>;
  rate: number | null;
}): number {
  const kind = lineMovementKind(line.kind);
  const curOf = (id: string) =>
    fundCurrency instanceof Map ? fundCurrency.get(id) : fundCurrency[id];
  let total = 0;
  for (const m of movements) {
    if (m.line_id !== line.id || m.month !== month || m.kind !== kind) continue;
    const v = convertAmount(Number(m.amount), curOf(m.fund_id) ?? line.currency, line.currency, rate);
    if (v != null) total += v;
  }
  return round2(total);
}

export interface LineProgress {
  /** Lo planificado que hay que pagar / cobrar. */
  target: number;
  /** Lo pagado / cobrado. */
  done: number;
  /** Lo que falta (nunca negativo). */
  left: number;
  /** Lo que se pagó / cobró de más. */
  over: number;
  complete: boolean;
  /** 0–1, para la barra. */
  ratio: number;
}

/**
 * Progreso de un renglón. `target` es lo que el renglón resta (o suma) del
 * disponible: en los renglones con envelope, lo que queda después de lo
 * gastado con tarjeta.
 */
export function lineProgress(target: number, done: number): LineProgress {
  const t = Math.max(round2(target), 0);
  const d = round2(done);
  const left = Math.max(round2(t - d), 0);
  const over = Math.max(round2(d - t), 0);
  return {
    target: t,
    done: d,
    left,
    over,
    complete: t > 0 ? d >= t : d > 0,
    ratio: t > 0 ? Math.min(1, Math.max(0, d / t)) : d > 0 ? 1 : 0,
  };
}

/* ─── Vínculos con vencimientos y créditos ─────────────────── */

/** A qué vencimiento o crédito está atado un movimiento. */
export type MovementLink =
  | { type: "bill"; billId: string; month: string }
  | { type: "card"; cardId: string; periodKey: string }
  | { type: "loan"; installmentId: string }
  | { type: "credit"; creditId: string; month: string | null };

type LinkColumns = Pick<
  FundMovement,
  | "bill_id"
  | "bill_month"
  | "card_id"
  | "card_period_key"
  | "loan_installment_id"
  | "credit_id"
  | "credit_month"
>;

/** Las columnas que identifican el vínculo (para guardar y para buscar). */
export function linkColumns(link: MovementLink): Partial<LinkColumns> {
  switch (link.type) {
    case "bill":
      return { bill_id: link.billId, bill_month: link.month };
    case "card":
      return { card_id: link.cardId, card_period_key: link.periodKey };
    case "loan":
      return { loan_installment_id: link.installmentId };
    case "credit":
      return { credit_id: link.creditId, credit_month: link.month };
  }
}

/** El movimiento es el de ese vencimiento / crédito. */
export function matchesLink(m: Partial<LinkColumns>, link: MovementLink): boolean {
  return Object.entries(linkColumns(link)).every(
    ([k, v]) => (m[k as keyof LinkColumns] ?? null) === (v ?? null)
  );
}

/** Al desmarcar un pago o un cobro: sus movimientos se borran. */
export function withoutLinked<T extends Partial<LinkColumns>>(movements: T[], link: MovementLink): T[] {
  return movements.filter((m) => !matchesLink(m, link));
}

/** Movimiento de un vencimiento pagado (o crédito cobrado) desde un lugar. */
export function linkedMovement({
  fundId,
  fundCurrency,
  date,
  kind,
  amount,
  currency,
  rate,
  link,
}: {
  fundId: string;
  fundCurrency: Currency;
  date: string;
  kind: "payment" | "income";
  /** Lo pagado, en la moneda del vencimiento. */
  amount: number;
  currency: Currency;
  rate: number | null;
  link: MovementLink;
}):
  | {
      ok: true;
      row: Pick<FundMovement, "fund_id" | "date" | "month" | "kind" | "amount"> & Partial<LinkColumns>;
    }
  | { ok: false; error: string } {
  if (!isDateKey(date)) return { ok: false, error: "Fecha inválida" };
  const converted = convertAmount(amount, currency, fundCurrency, rate);
  if (converted == null) return { ok: false, error: "Cargá el tipo de cambio del mes para pasar el monto" };
  const value = round2(converted);
  if (!(value > 0)) return { ok: false, error: "Monto inválido" };
  return {
    ok: true,
    row: {
      fund_id: fundId,
      date,
      month: monthOfDate(date),
      kind,
      amount: value,
      ...linkColumns(link),
    },
  };
}

/** Último lugar usado (para precargarlo): el del movimiento más reciente. */
export function lastUsedFundId(
  movements: Pick<FundMovement, "fund_id" | "created_at" | "kind">[],
  kinds?: FundMovementKind[]
): string | null {
  const rows = kinds ? movements.filter((m) => kinds.includes(m.kind)) : movements;
  let best: { fund_id: string; created_at: string } | null = null;
  for (const m of rows) if (!best || m.created_at > best.created_at) best = m;
  return best?.fund_id ?? null;
}

/**
 * Fecha por defecto al registrar un movimiento de `month`: hoy si es el mes
 * en curso; si no, el día más cercano a hoy dentro de ese mes.
 */
export function defaultDateFor(month: string, today: string): string {
  if (monthOfDate(today) === month) return today;
  if (month > monthOfDate(today)) return `${month}-01`;
  const [y, m] = month.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${month}-${String(last).padStart(2, "0")}`;
}
