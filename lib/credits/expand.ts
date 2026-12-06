/**
 * lib/credits/expand.ts
 *
 * Un crédito puede ser único (o una cuota) o MENSUAL: se repite todos los
 * meses desde `month` hasta `end_month` (null = sin fin), y cada mes se
 * cobra por separado (credit_payments). Acá se "despliega" todo en cobros
 * concretos por mes, que es lo que muestran las pantallas y suma el
 * presupuesto.
 */
import type { Credit, CreditPayment } from "@/lib/supabase/database.types";

export interface CreditOccurrence {
  /** Único por cobro: id del crédito + mes. */
  key: string;
  credit: Credit;
  month: string;
  collected: boolean;
  collectedDate: string | null;
  /** Sin fecha de pago: no cae en ningún mes ni en el presupuesto. */
  undated: boolean;
}

/** "YYYY-MM" → índice de mes, para iterar sin fechas. */
const toIdx = (key: string) => {
  const [y, m] = key.split("-").map(Number);
  return y * 12 + (m - 1);
};
const fromIdx = (idx: number) =>
  `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, "0")}`;

/**
 * Cobros de todos los créditos entre `from` y `until` (inclusive).
 * Los créditos únicos aparecen en su mes aunque caigan fuera del rango si
 * `keepAllSingles` (las listas muestran todo lo único, cobrado o no).
 */
export function expandCredits(
  credits: Credit[],
  payments: Pick<CreditPayment, "credit_id" | "month" | "collected_date">[],
  from: string,
  until: string,
  keepAllSingles = false
): CreditOccurrence[] {
  const paid = new Map(payments.map((p) => [`${p.credit_id}:${p.month}`, p]));
  const out: CreditOccurrence[] = [];
  const fromI = toIdx(from);
  const untilI = toIdx(until);

  for (const c of credits) {
    if (!c.recurring) {
      const i = toIdx(c.month);
      if (keepAllSingles || (i >= fromI && i <= untilI)) {
        out.push({
          key: c.id,
          credit: c,
          month: c.month,
          collected: c.collected,
          collectedDate: c.collected_date,
          // Sin la migración 0021 no viene: con fecha.
          undated: c.undated === true,
        });
      }
      continue;
    }
    // Un mensual que todavía no empezó muestra al menos su primer mes.
    const untilFor = Math.max(untilI, toIdx(c.month));
    const start = Math.max(toIdx(c.month), fromI);
    const end = Math.min(c.end_month ? toIdx(c.end_month) : untilFor, untilFor);
    for (let i = start; i <= end; i++) {
      const month = fromIdx(i);
      const p = paid.get(`${c.id}:${month}`);
      out.push({
        key: `${c.id}:${month}`,
        credit: c,
        month,
        collected: p != null,
        collectedDate: p?.collected_date ?? null,
        undated: false,
      });
    }
  }

  return out.sort((a, b) => a.month.localeCompare(b.month));
}
