/**
 * lib/budget/movements-server.ts
 *
 * Movimientos atados a un vencimiento o a un crédito (migración 0034),
 * para las acciones que marcan algo como pagado / cobrado. Si falta la
 * migración, desmarcar no falla: simplemente no hay nada que borrar.
 */
import type { createClient } from "@/lib/supabase/server";
import type { Currency } from "@/lib/supabase/database.types";
import { linkColumns, linkedMovement, monthOfDate, type MovementLink } from "@/lib/budget/movements";

type Supabase = Awaited<ReturnType<typeof createClient>>;

/** TC de un mes: el propio del presupuesto o, si no tiene, el general. */
export async function monthRate(supabase: Supabase, userId: string, month: string): Promise<number | null> {
  const { data } = await supabase
    .from("budget_months")
    .select("exchange_rate")
    .eq("user_id", userId)
    .eq("month", month)
    .maybeSingle();
  if (data?.exchange_rate != null) return Number(data.exchange_rate);
  const { data: global } = await supabase
    .from("exchange_rate_history")
    .select("rate")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return global ? Number(global.rate) : null;
}

/** Un lugar del usuario (null si no existe o es de otro). */
export async function ownFund(supabase: Supabase, userId: string, fundId: string) {
  const { data } = await supabase
    .from("budget_funds")
    .select("id, currency")
    .eq("id", fundId)
    .eq("user_id", userId)
    .maybeSingle();
  return data as { id: string; currency: Currency } | null;
}

/** Filtra una consulta por las columnas del vínculo. */
interface LinkFilter {
  eq(column: string, value: string): LinkFilter;
  is(column: string, value: null): LinkFilter;
}
function byLink<Q>(query: Q, link: MovementLink): Q {
  let q = query as unknown as LinkFilter;
  for (const [col, v] of Object.entries(linkColumns(link))) {
    q = v == null ? q.is(col, null) : q.eq(col, v);
  }
  return q as unknown as Q;
}

/** Al desmarcar: se borran los movimientos del vínculo. */
export async function deleteLinkedMovements(supabase: Supabase, userId: string, link: MovementLink) {
  const { error } = await byLink(
    supabase.from("budget_fund_movements").delete().eq("user_id", userId),
    link
  );
  return error;
}

/**
 * Marca pagado (o cobrado) desde un lugar: reemplaza el movimiento del
 * vínculo por uno nuevo con la fecha de pago y el monto en la moneda del
 * lugar. Devuelve un mensaje si no se pudo.
 */
export async function recordLinkedMovement(
  supabase: Supabase,
  userId: string,
  {
    fundId,
    date,
    kind,
    amount,
    currency,
    link,
  }: {
    fundId: string;
    date: string;
    kind: "payment" | "income";
    amount: number;
    currency: Currency;
    link: MovementLink;
  }
): Promise<string | null> {
  const fund = await ownFund(supabase, userId, fundId);
  if (!fund) return "Lugar inválido";
  const rate = fund.currency === currency ? null : await monthRate(supabase, userId, monthOfDate(date));
  const built = linkedMovement({
    fundId,
    fundCurrency: fund.currency,
    date,
    kind,
    amount,
    currency,
    rate,
    link,
  });
  if (!built.ok) return built.error;
  await deleteLinkedMovements(supabase, userId, link);
  const { error } = await supabase
    .from("budget_fund_movements")
    .insert({ ...built.row, user_id: userId });
  return error ? error.message : null;
}

/**
 * Cambió el monto (o la fecha) de un vencimiento ya pagado: se actualiza su
 * movimiento, si tiene, en la moneda de su lugar.
 */
export async function updateLinkedMovements(
  supabase: Supabase,
  userId: string,
  link: MovementLink,
  { amount, currency, date }: { amount?: number; currency?: Currency; date?: string }
) {
  const { data } = await byLink(
    supabase.from("budget_fund_movements").select("id, fund_id, date").eq("user_id", userId),
    link
  );
  for (const m of (data ?? []) as { id: string; fund_id: string; date: string }[]) {
    const patch: { amount?: number; date?: string; month?: string } = {};
    if (date) {
      patch.date = date;
      patch.month = monthOfDate(date);
    }
    if (amount != null && currency && amount > 0) {
      const fund = await ownFund(supabase, userId, m.fund_id);
      if (fund) {
        const rate =
          fund.currency === currency ? null : await monthRate(supabase, userId, monthOfDate(date ?? m.date));
        const built = linkedMovement({
          fundId: m.fund_id,
          fundCurrency: fund.currency,
          date: date ?? m.date,
          kind: "payment",
          amount,
          currency,
          rate,
          link,
        });
        if (built.ok) patch.amount = built.row.amount;
      }
    }
    if (Object.keys(patch).length > 0) {
      await supabase.from("budget_fund_movements").update(patch).eq("id", m.id).eq("user_id", userId);
    }
  }
}
