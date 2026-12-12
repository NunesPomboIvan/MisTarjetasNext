/**
 * lib/budget/optimistic.ts
 *
 * Cambios optimistas del presupuesto: cada acción del usuario se describe
 * como un "patch" que se aplica en el cliente sobre los datos que mandó el
 * servidor, así los totales se recalculan al instante sin esperar al
 * router.refresh(). Replican lo que hacen las server actions de
 * actions/budget.ts y actions/credits.ts.
 *
 * Todos los patches son idempotentes: aplicarlos sobre datos que ya traen el
 * cambio (el refresh llegó antes de descartar el patch) no duplica nada.
 */
import type { BudgetLineInput } from "@/actions/budget";
import type { CreditInput } from "@/actions/credits";
import { sameLineName } from "@/lib/budget/validate";
import { toArsAmount } from "@/lib/budget/calculate";
import { inputCategoryIds } from "@/lib/budget/line-categories";
import { shiftMonthKey } from "@/lib/vencimientos";
import type { BudgetLine, BudgetLineKind, Currency } from "@/lib/supabase/database.types";

export interface BudgetCredit {
  amount: number;
  currency: Currency;
  month: string;
  collected: boolean;
  /** Quién debe. */
  debtor: string;
  /** "Pasajes · Cuota 2/3", "Alquiler · Mensual"… */
  detail: string;
  /** credit = te deben (suma); debt = debés (resta). */
  kind: "credit" | "debt";
}

export interface BudgetValueRow {
  line_id: string;
  month: string;
  amount: number;
}

/** Lo que el presupuesto recibe del servidor y se puede cambiar desde la UI. */
export interface BudgetData {
  lines: BudgetLine[];
  values: BudgetValueRow[];
  rateByMonth: Record<string, number>;
  /** "A invertir este mes" (US$) de cada mes que lo tenga. */
  investByMonth: Record<string, number>;
  credits: BudgetCredit[];
}

export type BudgetPatch =
  /** setBudgetAmount. */
  | { type: "amount"; lineId: string; month: string; amount: number | null; scope: "month" | "fixed" }
  /** setBudgetMonthRate. */
  | { type: "rate"; month: string; rate: number | null }
  /** setBudgetMonthInvest. */
  | { type: "invest"; month: string; amount: number | null }
  /** addBudgetEntry: renglón nuevo (con id temporal) o uno existente con ese nombre. */
  | {
      type: "entry";
      tempId: string;
      name: string;
      kind: "income" | "expense";
      currency: Currency;
      amount: number;
      month: string;
      scope: "month" | "fixed";
    }
  /** createCredit desde el presupuesto: los cobros que genera. */
  | { type: "credits"; items: BudgetCredit[] };

const TEMP_PREFIX = "tmp-";
let tempSeq = 0;
/** Id temporal de un renglón que todavía no volvió del servidor. */
export const newTempId = () => `${TEMP_PREFIX}${Date.now().toString(36)}-${++tempSeq}`;
export const isTempId = (id: string) => id.startsWith(TEMP_PREFIX);

/** Upsert / borrado del monto de un renglón en un mes. */
function setValue(values: BudgetValueRow[], lineId: string, month: string, amount: number | null) {
  const rest = values.filter((v) => !(v.line_id === lineId && v.month === month));
  return amount == null ? rest : [...rest, { line_id: lineId, month, amount }];
}

function applyAmount(
  data: BudgetData,
  p: { lineId: string; month: string; amount: number | null; scope: "month" | "fixed" }
): BudgetData {
  if (p.scope === "fixed") {
    return {
      ...data,
      lines: data.lines.map((l) =>
        l.id === p.lineId ? { ...l, default_amount: p.amount ?? 0 } : l
      ),
      values: setValue(data.values, p.lineId, p.month, null),
    };
  }
  return { ...data, values: setValue(data.values, p.lineId, p.month, p.amount) };
}

const nextSortOrder = (lines: BudgetLine[]) =>
  lines.reduce((max, l) => Math.max(max, l.sort_order), -1) + 1;

function tempLine(
  id: string,
  input: Pick<BudgetLine, "name" | "kind" | "currency" | "default_amount" | "is_investment"> & {
    category_ids?: string[];
  },
  lines: BudgetLine[]
): BudgetLine {
  const cats = inputCategoryIds(input) ?? [];
  return {
    id,
    user_id: "",
    name: input.name.trim(),
    kind: input.kind,
    currency: input.currency,
    default_amount: input.default_amount,
    is_investment: input.kind === "allocation" && input.is_investment,
    sort_order: nextSortOrder(lines),
    archived: false,
    category_id: cats[0] ?? null,
    category_ids: cats,
    created_at: new Date().toISOString(),
  };
}

const creditKey = (c: BudgetCredit) =>
  [c.kind, c.debtor, c.month, c.amount, c.currency, c.detail].join("\u0000");

export function applyBudgetPatch(data: BudgetData, patch: BudgetPatch): BudgetData {
  switch (patch.type) {
    case "amount":
      return applyAmount(data, patch);

    case "rate": {
      const rateByMonth = { ...data.rateByMonth };
      if (patch.rate == null) delete rateByMonth[patch.month];
      else rateByMonth[patch.month] = patch.rate;
      return { ...data, rateByMonth };
    }

    case "invest": {
      const investByMonth = { ...data.investByMonth };
      if (patch.amount == null) delete investByMonth[patch.month];
      else investByMonth[patch.month] = patch.amount;
      return { ...data, investByMonth };
    }

    case "entry": {
      // Igual que addBudgetEntry: si ya hay un renglón del mismo tipo con ese
      // nombre se carga ahí. Cuando vuelve el refresh, el renglón real aparece
      // con ese nombre y reemplaza al temporal.
      const match = data.lines.find(
        (l) => l.kind === patch.kind && !l.archived && sameLineName(l.name, patch.name)
      );
      if (match) {
        return applyAmount(data, {
          lineId: match.id,
          month: patch.month,
          amount: patch.amount,
          scope: patch.scope,
        });
      }
      const line = tempLine(
        patch.tempId,
        {
          name: patch.name,
          kind: patch.kind,
          currency: patch.currency,
          default_amount: patch.scope === "fixed" ? patch.amount : 0,
          is_investment: false,
        },
        data.lines
      );
      return {
        ...data,
        lines: [...data.lines, line],
        values:
          patch.scope === "month"
            ? setValue(data.values, line.id, patch.month, patch.amount)
            : data.values,
      };
    }

    case "credits": {
      // Los cobros que el servidor ya trae no se vuelven a sumar.
      const have = new Map<string, number>();
      for (const c of data.credits) have.set(creditKey(c), (have.get(creditKey(c)) ?? 0) + 1);
      const added = patch.items.filter((c) => {
        const k = creditKey(c);
        const n = have.get(k) ?? 0;
        if (n > 0) {
          have.set(k, n - 1);
          return false;
        }
        return true;
      });
      return added.length ? { ...data, credits: [...data.credits, ...added] } : data;
    }
  }
}

export const applyBudgetPatches = (data: BudgetData, patches: BudgetPatch[]) =>
  patches.reduce(applyBudgetPatch, data);

/** Detalle chico de un cobro, igual que lo arma la página del presupuesto. */
export function budgetCreditDetail(c: {
  description: string | null;
  installment: number | null;
  installments: number | null;
  recurring: boolean;
  kind?: "credit" | "debt" | null;
}) {
  return (
    [
      c.description,
      c.installments ? `${c.installment}/${c.installments}` : null,
      c.recurring ? "Mensual" : null,
    ]
      .filter(Boolean)
      .join(" · ") || (c.kind === "debt" ? "Deuda" : "Préstamo")
  );
}

/**
 * Cobros que genera un crédito nuevo (como createCredit + expandCredits):
 * uno por cuota, uno por mes hasta `until` si es mensual, ninguno si es una
 * deuda sin fecha.
 */
export function creditInputToBudgetCredits(input: CreditInput, until: string): BudgetCredit[] {
  if (input.undated) return [];
  const kind = input.kind ?? "credit";
  const base = {
    amount: input.amount,
    currency: input.currency,
    collected: false,
    debtor: input.debtor.trim(),
    kind,
  };
  const description = input.description.trim() || null;

  if (input.recurring) {
    const detail = budgetCreditDetail({
      description,
      installment: null,
      installments: null,
      recurring: true,
      kind,
    });
    const out: BudgetCredit[] = [];
    // Un mensual que todavía no empezó muestra al menos su primer mes.
    for (let m = input.month; out.length === 0 || m <= until; m = shiftMonthKey(m, 1)) {
      out.push({ ...base, month: m, detail });
    }
    return out;
  }

  const n = input.installments ?? 1;
  return Array.from({ length: n }, (_, i) => ({
    ...base,
    amount: input.amounts?.[i] ?? input.amount,
    month: shiftMonthKey(input.month, i),
    detail: budgetCreditDetail({
      description,
      installment: n > 1 ? i + 1 : null,
      installments: n > 1 ? n : null,
      recurring: false,
      kind,
    }),
  }));
}

/* ── Editor de renglones (/presupuesto/renglones) ─────────────────────── */

export type BudgetLinesPatch =
  | { type: "create"; tempId: string; input: BudgetLineInput }
  | { type: "update"; id: string; input: BudgetLineInput }
  | { type: "delete"; id: string }
  | { type: "reorder"; ids: string[] };

export function applyBudgetLinesPatch(lines: BudgetLine[], patch: BudgetLinesPatch): BudgetLine[] {
  switch (patch.type) {
    case "create": {
      // Ya volvió del servidor: no duplicar.
      const exists = lines.some(
        (l) => !isTempId(l.id) && l.kind === patch.input.kind && sameLineName(l.name, patch.input.name)
      );
      return exists ? lines : [...lines, tempLine(patch.tempId, patch.input, lines)];
    }
    case "update":
      return lines.map((l) =>
        l.id === patch.id
          ? {
              ...l,
              name: patch.input.name.trim(),
              kind: patch.input.kind as BudgetLineKind,
              currency: patch.input.currency,
              default_amount: patch.input.default_amount,
              is_investment: patch.input.kind === "allocation" && patch.input.is_investment,
              ...(() => {
                const cats = inputCategoryIds(patch.input);
                return cats === undefined ? {} : { category_id: cats[0] ?? null, category_ids: cats };
              })(),
            }
          : l
      );
    case "delete":
      return lines.filter((l) => l.id !== patch.id);
    case "reorder": {
      const pos = new Map(patch.ids.map((id, i) => [id, i]));
      return lines
        .map((l) => (pos.has(l.id) ? { ...l, sort_order: pos.get(l.id)! } : l))
        .sort((a, b) => a.sort_order - b.sort_order);
    }
  }
}

export const applyBudgetLinesPatches = (lines: BudgetLine[], patches: BudgetLinesPatch[]) =>
  patches.reduce(applyBudgetLinesPatch, lines);

/* ── Saldo por persona (créditos − deudas del mes) ────────────────────── */

export interface PersonBalance {
  debtor: string;
  /** Saldo en pesos, siempre positivo: lo que queda después de compensar. */
  total: number;
  /** Todos los cobros y pagos del mes de esa persona (créditos y deudas). */
  items: BudgetCredit[];
  /** true si tiene créditos y deudas a la vez (el total es un saldo). */
  mixed: boolean;
}

/**
 * Si una persona te debe y le debés en el mismo mes, se compensa: si te
 * debe más, el saldo va a créditos; si le debés más, a deudas. Saldo 0 (se
 * cancelan) queda en créditos, en cero. El nombre se compara sin mayúsculas.
 */
export function balanceByPerson(
  items: BudgetCredit[],
  rate: number | null
): { credits: PersonBalance[]; debts: PersonBalance[] } {
  const map = new Map<string, { debtor: string; net: number; items: BudgetCredit[]; kinds: Set<string> }>();
  for (const c of items) {
    const key = c.debtor.trim().toLocaleLowerCase("es");
    const g = map.get(key) ?? { debtor: c.debtor.trim(), net: 0, items: [], kinds: new Set<string>() };
    const ars = toArsAmount(c.amount, c.currency, rate);
    g.net += c.kind === "debt" ? -ars : ars;
    g.items.push(c);
    g.kinds.add(c.kind);
    map.set(key, g);
  }
  const credits: PersonBalance[] = [];
  const debts: PersonBalance[] = [];
  for (const g of map.values()) {
    const balance = { debtor: g.debtor, total: Math.abs(g.net), items: g.items, mixed: g.kinds.size > 1 };
    (g.net < 0 ? debts : credits).push(balance);
  }
  const byTotal = (a: PersonBalance, b: PersonBalance) => b.total - a.total;
  return { credits: credits.sort(byTotal), debts: debts.sort(byTotal) };
}
