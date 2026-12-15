"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { isMonthKey } from "@/lib/budget/calculate";
import { validateCreditInput } from "@/lib/credits/validate";
import { personKey, splitCreditInput, type SplitPerson } from "@/lib/credits/split";
import { splitInstallments } from "@/lib/credits/validate";
import { addMonthsToKey, getPeriodByKey, getPeriodForDate, parseLocalDate } from "@/lib/periods/calculate";
import { shiftMonthKey } from "@/lib/vencimientos";
import { formatDate, nowInArgentina } from "@/lib/utils";
import { resolveTitulares } from "@/lib/titulares/server";
import { deleteLinkedMovements, recordLinkedMovement } from "@/lib/budget/movements-server";
import type { MovementLink } from "@/lib/budget/movements";
import type { Currency } from "@/lib/supabase/database.types";

export type CreditResult = { success: true } | { success: false; error: string };

export interface CreditInput {
  debtor: string;
  description: string;
  /** Monto de cada cuota. */
  amount: number;
  /**
   * Monto de cada cuota, en orden, cuando no son todas iguales (un total
   * repartido: la última se lleva el redondeo). Pisa a `amount`.
   */
  amounts?: number[];
  currency: Currency;
  /** Mes de cobro (de la primera cuota). */
  month: string;
  /** Sólo al crear: cantidad de cuotas mensuales. */
  installments?: number;
  /** Sólo al crear: se repite todos los meses (sin fin) desde `month`. */
  recurring?: boolean;
  /** Sólo al editar un mensual: último mes (null = sin fin). */
  endMonth?: string | null;
  /** Sólo al crear: crédito (te deben) o deuda (debés). */
  kind?: "credit" | "debt";
  /** Sin fecha de pago (sólo única vez). Al editar, sólo si viene. */
  undated?: boolean;
  /**
   * Sólo al crear: la persona es otro titular (queda enlazado: ese titular
   * lo ve al revés en sus créditos / deudas).
   */
  counterpartTitularId?: string | null;
}

async function getUserClient() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return { supabase, userId: user?.id ?? null };
}

function done(error: { message: string } | null): CreditResult {
  if (error) return { success: false, error: error.message };
  // Los créditos alimentan el presupuesto.
  revalidatePath("/creditos", "layout");
  revalidatePath("/deudas", "layout");
  revalidatePath("/presupuesto", "layout");
  return { success: true };
}

// Compartida con el cliente (alta optimista desde el presupuesto).
const validate = validateCreditInput;

type Supabase = Awaited<ReturnType<typeof createClient>>;

/**
 * Titular dueño y contraparte para un alta (migración 0026). Sin la
 * migración no se manda nada, así el resto sigue andando.
 */
async function titularFields(
  supabase: Supabase,
  input: CreditInput
): Promise<{ fields: { titular_id?: string; counterpart_titular_id?: string }; debtor: string } | { error: string }> {
  const debtor = input.debtor.trim();
  const { error: noColumn } = await supabase.from("credits").select("titular_id").limit(1);
  if (noColumn) {
    if (input.counterpartTitularId) return { error: "Falta aplicar la migración 0026_creditos_por_titular.sql" };
    return { fields: {}, debtor };
  }
  const { titulares, activeId } = await resolveTitulares();
  if (!activeId) return { fields: {}, debtor };
  if (!input.counterpartTitularId) return { fields: { titular_id: activeId }, debtor };

  const other = titulares.find((t) => t.id === input.counterpartTitularId);
  if (!other || other.id === activeId) return { error: "Titular inválido" };
  // El nombre lo pone el titular (así el dueño lo ve con ese nombre).
  return {
    fields: { titular_id: activeId, counterpart_titular_id: other.id },
    debtor: other.name.trim(),
  };
}

/** ¿Enlazado con otro titular? Ahí la persona no se cambia desde acá. */
async function isLinked(supabase: Supabase, id: string, userId: string) {
  const { data } = await supabase.from("credits").select("*").eq("id", id).eq("user_id", userId).maybeSingle();
  return data?.counterpart_titular_id != null;
}

/** Crea el crédito; con N cuotas genera una fila por mes consecutivo. */
export async function createCredit(input: CreditInput): Promise<CreditResult> {
  const invalid = validate(input);
  if (invalid) return { success: false, error: invalid };
  const { supabase, userId } = await getUserClient();
  if (!userId) return { success: false, error: "No autenticado" };

  const titular = await titularFields(supabase, input);
  if ("error" in titular) return { success: false, error: titular.error };

  if (input.recurring) {
    const { error } = await supabase.from("credits").insert({
      user_id: userId,
      ...titular.fields,
      debtor: titular.debtor,
      description: input.description.trim() || null,
      amount: input.amount,
      currency: input.currency,
      month: input.month,
      recurring: true,
      // Sólo las deudas mandan `kind`: así los créditos andan aunque falte la 0020.
      ...(input.kind === "debt" ? { kind: "debt" as const } : {}),
    });
    return done(error);
  }

  // Sin fecha también puede ser en cuotas: cada una queda sin mes y se le
  // pone la fecha después, cuando se decide pagarla.
  const n = input.installments ?? 1;
  const groupId = n > 1 ? crypto.randomUUID() : null;
  const rows = Array.from({ length: n }, (_, i) => ({
    user_id: userId,
    ...titular.fields,
    debtor: titular.debtor,
    description: input.description.trim() || null,
    amount: input.amounts?.[i] ?? input.amount,
    currency: input.currency,
    // Sin fecha: el mes es sólo el de alta (para ordenar), igual en todas.
    month: input.undated ? input.month : shiftMonthKey(input.month, i),
    group_id: groupId,
    installment: n > 1 ? i + 1 : null,
    installments: n > 1 ? n : null,
    // Sólo las deudas mandan `kind`: así los créditos andan aunque falte la 0020.
    ...(input.kind === "debt" ? { kind: "debt" as const } : {}),
    // Sólo se manda si es sin fecha: así no depende de la migración 0021.
    ...(input.undated ? { undated: true } : {}),
  }));

  const { error } = await supabase.from("credits").insert(rows);
  return done(error);
}

/**
 * Alta de varios créditos de una vez (un crédito dividido entre varias
 * personas): se valida todo antes de crear nada, y después se crea uno por
 * persona.
 */
export async function createCredits(inputs: CreditInput[]): Promise<CreditResult> {
  if (!Array.isArray(inputs) || inputs.length === 0) return { success: false, error: "Elegí al menos una persona" };
  if (inputs.length > 50) return { success: false, error: "Demasiadas personas" };
  const seen = new Set<string>();
  for (const input of inputs) {
    const invalid = validate(input);
    if (invalid) return { success: false, error: `${input.debtor.trim()}: ${invalid}` };
    const key = personKey(input.debtor);
    if (seen.has(key)) return { success: false, error: `${input.debtor.trim()} está repetido` };
    seen.add(key);
  }
  for (const input of inputs) {
    const r = await createCredit(input);
    if (!r.success) return { success: false, error: `${input.debtor.trim()}: ${r.error}` };
  }
  return { success: true };
}

/** Un consumo de tarjeta dividido con otras personas (al cargarlo). */
export interface ExpenseSplitInput {
  cardId: string;
  /** Fecha del consumo, "YYYY-MM-DD". */
  expenseDate: string;
  /** Compra del día de cierre que entra en el resumen siguiente. */
  nextPeriod?: boolean | null;
  description: string;
  currency: Currency;
  /** Total del consumo (con el descuento aplicado). */
  total: number;
  /** Cuotas del crédito (pueden ser distintas a las del consumo). */
  installments: number;
  /** Monto de cada cuota (null = la parte dividida en las cuotas). */
  perInstallment?: number | null;
  people: SplitPerson[];
  /** Mi parte se descuenta y no se carga como crédito. */
  includeMe: boolean;
}

/**
 * Créditos de un consumo dividido: el total se reparte en partes iguales y
 * cada persona queda con un crédito por su parte, en las mismas cuotas que el
 * consumo. Arranca el mes en que vence la tarjeta (la primera cuota).
 */
export async function createExpenseSplitCredits(input: ExpenseSplitInput): Promise<CreditResult> {
  if (!Array.isArray(input.people) || input.people.length === 0) {
    return { success: false, error: "Elegí al menos una persona" };
  }
  if (!(input.total > 0)) return { success: false, error: "El monto tiene que ser mayor a 0" };
  const n = Math.trunc(input.installments) || 1;
  if (n < 1 || n > 72) return { success: false, error: "Cuotas inválidas" };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.expenseDate)) return { success: false, error: "Fecha inválida" };

  const { supabase, userId } = await getUserClient();
  if (!userId) return { success: false, error: "No autenticado" };
  const { data: card } = await supabase
    .from("cards")
    .select("*")
    .eq("id", input.cardId)
    .eq("user_id", userId)
    .maybeSingle();
  if (!card) return { success: false, error: "Tarjeta no encontrada" };

  // Mes en que vence la primera cuota en la tarjeta.
  const period = getPeriodForDate(card, parseLocalDate(input.expenseDate));
  const first = input.nextPeriod ? getPeriodByKey(card, addMonthsToKey(period.key, 1)) : period;
  const month = formatDate(first.due, "yyyy-MM");

  const base: CreditInput = {
    debtor: "",
    description: input.description,
    amount: n > 1 ? splitInstallments(input.total, n)[0] : input.total,
    amounts: n > 1 ? splitInstallments(input.total, n) : undefined,
    currency: input.currency,
    month,
    installments: n,
    kind: "credit",
  };
  const inputs = splitCreditInput(base, input.people, input.includeMe);
  const per = input.perInstallment;
  if (per == null) return createCredits(inputs);

  // Cuotas a mano: nunca más que la parte que le corresponde a cada uno.
  if (!(per > 0)) return { success: false, error: "El monto de la cuota tiene que ser mayor a 0" };
  const share = Math.min(...inputs.map((i) => (i.amounts ? i.amounts.reduce((s, a) => s + a, 0) : i.amount)));
  if (Math.round(per * n * 100) > Math.round(share * 100)) {
    return { success: false, error: "Las cuotas del crédito no pueden sumar más que la parte de cada uno" };
  }
  return createCredits(inputs.map((i) => ({ ...i, amount: per, amounts: undefined })));
}

export async function updateCredit(id: string, input: CreditInput): Promise<CreditResult> {
  const invalid = validate({ ...input, installments: 1 });
  if (invalid) return { success: false, error: invalid };
  const { supabase, userId } = await getUserClient();
  if (!userId) return { success: false, error: "No autenticado" };

  const linked = await isLinked(supabase, id, userId);
  const { error } = await supabase
    .from("credits")
    .update({
      // Enlazado con otro titular: cada lado ve su propio nombre.
      ...(linked ? {} : { debtor: input.debtor.trim() }),
      description: input.description.trim() || null,
      amount: input.amount,
      currency: input.currency,
      month: input.month,
      // Sólo cambia en los mensuales (en los demás no viene).
      ...(input.endMonth !== undefined ? { end_month: input.endMonth } : {}),
      ...(input.undated !== undefined ? { undated: input.undated } : {}),
    })
    .eq("id", id)
    .eq("user_id", userId);
  return done(error);
}

/**
 * Edita todas las cuotas del grupo de `id`: persona, detalle, moneda y monto
 * (el mismo para todas, o `amounts` en orden de cuota). Si cambia el mes, se
 * corren todas la misma cantidad de meses. Lo cobrado y la fecha no se tocan.
 */
export async function updateCreditGroup(id: string, input: CreditInput): Promise<CreditResult> {
  const { supabase, userId } = await getUserClient();
  if (!userId) return { success: false, error: "No autenticado" };

  const { data: current } = await supabase
    .from("credits")
    .select("*")
    .eq("id", id)
    .eq("user_id", userId)
    .maybeSingle();
  if (!current?.group_id) return updateCredit(id, input);

  const { data: rows, error: rowsError } = await supabase
    .from("credits")
    .select("id, month, installment")
    .eq("group_id", current.group_id)
    .eq("user_id", userId);
  if (rowsError) return done(rowsError);

  const n = rows?.length ?? 0;
  const invalid = validate({ ...input, installments: input.amounts ? n : 1 });
  if (invalid) return { success: false, error: invalid };

  const delta = monthDiff(current.month, input.month);
  const common = {
    // Enlazado con otro titular: cada lado ve su propio nombre.
    ...(current.counterpart_titular_id != null ? {} : { debtor: input.debtor.trim() }),
    description: input.description.trim() || null,
    currency: input.currency,
  };
  const results = await Promise.all(
    (rows ?? []).map((r) =>
      supabase
        .from("credits")
        .update({
          ...common,
          amount: input.amounts?.[(r.installment ?? 1) - 1] ?? input.amount,
          ...(delta !== 0 ? { month: shiftMonthKey(r.month, delta) } : {}),
        })
        .eq("id", r.id)
        .eq("user_id", userId)
    )
  );
  return done(results.find((r) => r.error)?.error ?? null);
}

/** Meses de `from` a `to` (ambos "yyyy-MM"). */
function monthDiff(from: string, to: string): number {
  const [fy, fm] = from.split("-").map(Number);
  const [ty, tm] = to.split("-").map(Number);
  return (ty - fy) * 12 + (tm - fm);
}

/**
 * Marca un crédito (o una deuda) como cobrado / pagado. Con `fundId` registra
 * en qué lugar entró (o de cuál salió) la plata; al desmarcar se borra.
 */
export async function setCreditCollected(
  id: string,
  collected: boolean,
  fundId?: string | null
): Promise<CreditResult> {
  const { supabase, userId } = await getUserClient();
  if (!userId) return { success: false, error: "No autenticado" };

  const date = formatDate(nowInArgentina(), "yyyy-MM-dd");
  const { error } = await supabase
    .from("credits")
    .update({ collected, collected_date: collected ? date : null })
    .eq("id", id)
    .eq("user_id", userId);
  if (error) return done(error);
  return creditMovement(supabase, userId, { type: "credit", creditId: id, month: null }, collected, date, fundId);
}

/** Crea o borra el movimiento de un crédito cobrado / deuda pagada. */
async function creditMovement(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
  link: Extract<MovementLink, { type: "credit" }>,
  collected: boolean,
  date: string,
  fundId?: string | null
): Promise<CreditResult> {
  if (!collected) {
    await deleteLinkedMovements(supabase, userId, link);
    return done(null);
  }
  if (!fundId) return done(null);
  const { data: credit } = await supabase
    .from("credits")
    .select("amount, currency, kind")
    .eq("id", link.creditId)
    .eq("user_id", userId)
    .maybeSingle();
  const movementError = credit
    ? await recordLinkedMovement(supabase, userId, {
        fundId,
        date,
        // Sin la migración 0020 no viene kind: es crédito.
        kind: credit.kind === "debt" ? "payment" : "income",
        amount: Number(credit.amount),
        currency: credit.currency,
        link,
      })
    : "crédito no encontrado";
  done(null);
  return movementError
    ? { success: false, error: `Quedó marcado, pero no se registró el movimiento: ${movementError}` }
    : { success: true };
}

/** Borra un crédito, o todas sus cuotas si `wholeGroup`. */
export async function deleteCredit(id: string, wholeGroup = false): Promise<CreditResult> {
  const { supabase, userId } = await getUserClient();
  if (!userId) return { success: false, error: "No autenticado" };

  if (wholeGroup) {
    const { data } = await supabase
      .from("credits")
      .select("group_id")
      .eq("id", id)
      .eq("user_id", userId)
      .maybeSingle();
    if (data?.group_id) {
      const { error } = await supabase
        .from("credits")
        .delete()
        .eq("group_id", data.group_id)
        .eq("user_id", userId);
      return done(error);
    }
  }

  const { error } = await supabase.from("credits").delete().eq("id", id).eq("user_id", userId);
  return done(error);
}

/** Marca un mes de un crédito mensual como cobrado (o lo desmarca). */
export async function setCreditMonthCollected(
  creditId: string,
  month: string,
  collected: boolean,
  fundId?: string | null
): Promise<CreditResult> {
  if (!isMonthKey(month)) return { success: false, error: "Mes inválido" };
  const { supabase, userId } = await getUserClient();
  if (!userId) return { success: false, error: "No autenticado" };

  const link = { type: "credit" as const, creditId, month };
  if (!collected) {
    const { error } = await supabase
      .from("credit_payments")
      .delete()
      .eq("credit_id", creditId)
      .eq("month", month)
      .eq("user_id", userId);
    if (error) return done(error);
    return creditMovement(supabase, userId, link, false, "");
  }

  const date = formatDate(nowInArgentina(), "yyyy-MM-dd");
  const { error } = await supabase.from("credit_payments").upsert(
    { user_id: userId, credit_id: creditId, month, collected_date: date },
    { onConflict: "credit_id,month" }
  );
  if (error) return done(error);
  return creditMovement(supabase, userId, link, true, date, fundId);
}

/**
 * Último mes de un crédito mensual (deja de repetirse después).
 * null = vuelve a ser sin fin.
 */
export async function setCreditEndMonth(id: string, endMonth: string | null): Promise<CreditResult> {
  if (endMonth != null && !isMonthKey(endMonth)) return { success: false, error: "Mes inválido" };
  const { supabase, userId } = await getUserClient();
  if (!userId) return { success: false, error: "No autenticado" };

  const { error } = await supabase
    .from("credits")
    .update({ end_month: endMonth })
    .eq("id", id)
    .eq("user_id", userId);
  return done(error);
}

/**
 * Edita una persona en todos sus créditos y deudas del titular activo:
 * le cambia el nombre, o la enlaza con otro titular (pasa a ser ese titular
 * y él los ve al revés). Los que cargó otro titular no se tocan: ahí la
 * persona es ese titular.
 */
export async function updateCreditPerson(
  from: string,
  target: { name: string } | { titularId: string }
): Promise<{ success: true; name: string } | { success: false; error: string }> {
  const { supabase, userId } = await getUserClient();
  if (!userId) return { success: false, error: "No autenticado" };

  const { data, error } = await supabase.from("credits").select("*").eq("user_id", userId);
  if (error) return { success: false, error: error.message };
  const rows = data ?? [];
  const hasTitular = rows.some((r) => r.titular_id !== undefined);
  const { titulares, activeId } = await resolveTitulares();
  const first = titulares[0]?.id ?? null;

  let patch: { debtor: string; counterpart_titular_id?: string | null };
  if ("titularId" in target) {
    if (!hasTitular) return { success: false, error: "Falta aplicar la migración 0026_creditos_por_titular.sql" };
    const t = titulares.find((x) => x.id === target.titularId);
    if (!t || t.id === activeId) return { success: false, error: "Titular inválido" };
    patch = { debtor: t.name.trim(), counterpart_titular_id: t.id };
  } else {
    const name = target.name.trim();
    if (!name) return { success: false, error: "Poné un nombre" };
    if (name.length > 40) return { success: false, error: "Nombre: máximo 40 caracteres" };
    patch = { debtor: name, ...(hasTitular ? { counterpart_titular_id: null } : {}) };
  }

  const ids = rows
    .filter((r) => r.debtor.trim() === from.trim())
    .filter((r) => !hasTitular || !activeId || (r.titular_id ?? first) === activeId)
    .map((r) => r.id);
  if (ids.length === 0) {
    return { success: false, error: "No hay créditos de esta persona cargados por este titular" };
  }

  // De a tandas: la lista de ids va en la URL.
  for (let i = 0; i < ids.length; i += 100) {
    const { error: upErr } = await supabase
      .from("credits")
      .update(patch)
      .in("id", ids.slice(i, i + 100))
      .eq("user_id", userId);
    if (upErr) return { success: false, error: upErr.message };
  }
  const r = done(null);
  return r.success ? { success: true, name: patch.debtor } : r;
}
