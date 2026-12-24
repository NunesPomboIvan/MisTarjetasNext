/**
 * lib/credits/split.ts
 *
 * Dividir un crédito nuevo entre varias personas (y yo, si me incluyo): el
 * monto cargado es el total a dividir, se reparte en partes iguales y se crea
 * un crédito por persona. Mi parte no se guarda.
 */
import type { CreditInput } from "@/actions/credits";
import { splitInstallments, validateCreditInput } from "@/lib/credits/validate";

export interface SplitPerson {
  debtor: string;
  /** Otro titular (queda enlazado, como en el alta normal). */
  counterpartTitularId?: string | null;
}

/** Clave para comparar nombres: sin mayúsculas ni espacios de más. */
export const personKey = (name: string) => name.trim().replace(/\s+/g, " ").toLocaleLowerCase("es");

/**
 * Suma a `people` el nombre que quedó escrito en "Agregar otra persona" sin
 * tocar el "+": si no, se perdía en silencio al guardar. Si ya existe (titular
 * o persona cargada) se usa esa; si ya está elegida o está vacío, no cambia.
 */
export function withPendingPerson(
  people: SplitPerson[],
  pendingName: string,
  known: string[],
  otherTitulares: { id: string; name: string }[]
): SplitPerson[] {
  const name = pendingName.trim().replace(/\s+/g, " ");
  const key = personKey(name);
  if (!key || people.some((p) => personKey(p.debtor) === key)) return people;
  const titular = otherTitulares.find((t) => personKey(t.name) === key);
  return [
    ...people,
    titular
      ? { debtor: titular.name, counterpartTitularId: titular.id }
      : { debtor: known.find((p) => personKey(p) === key) ?? name },
  ];
}

/**
 * Reparte `total` en `parts` partes iguales, en centavos; el sobrante del
 * redondeo va a la última, así la suma da exacto.
 */
export function splitShares(total: number, parts: number): number[] {
  if (!(parts >= 1)) return [];
  return splitInstallments(total, parts);
}

/** Suma exacta (en centavos) de una lista de montos. */
const sumCents = (amounts: number[]) => amounts.reduce((s, a) => s + Math.round(a * 100), 0) / 100;

/**
 * Un crédito por persona a partir del alta "total". Si `base.amounts` viene
 * (en cuotas por total), se divide el total y la parte de cada uno se reparte
 * en las mismas cuotas; si no, se divide el monto de cada cuota / mes.
 * Con `includeMe`, la última parte (la que lleva el sobrante) es la mía y no
 * se devuelve.
 */
export function splitCreditInput(base: CreditInput, people: SplitPerson[], includeMe: boolean): CreditInput[] {
  const parts = people.length + (includeMe ? 1 : 0);
  if (people.length === 0 || parts < 1) return [];
  const n = base.installments ?? 1;
  const total = base.amounts ? sumCents(base.amounts) : base.amount;
  const shares = splitShares(total, parts);
  return people.map((p, i) => {
    const share = shares[i];
    const amounts = base.amounts ? splitInstallments(share, n) : undefined;
    return {
      ...base,
      debtor: p.debtor.trim(),
      counterpartTitularId: p.counterpartTitularId ?? null,
      amount: amounts ? amounts[0] : share,
      amounts,
    };
  });
}

/** Valida la división: personas, participantes y cada crédito resultante. */
export function validateSplit(base: CreditInput, people: SplitPerson[], includeMe: boolean): string | null {
  if (people.length === 0) return "Elegí al menos una persona";
  if (people.length + (includeMe ? 1 : 0) < 2) return "Para dividir hacen falta al menos dos participantes";
  const keys = new Set<string>();
  for (const p of people) {
    const key = personKey(p.debtor);
    if (!key) return "Indicá la persona";
    if (keys.has(key)) return `${p.debtor.trim()} está repetido`;
    keys.add(key);
  }
  for (const input of splitCreditInput(base, people, includeMe)) {
    const invalid = validateCreditInput(input);
    if (invalid) return `${input.debtor}: ${invalid}`;
  }
  return null;
}
