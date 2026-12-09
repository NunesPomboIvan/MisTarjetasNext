import { describe, expect, it } from "vitest";
import type { CreditInput } from "@/actions/credits";
import { personKey, splitCreditInput, splitShares, validateSplit } from "@/lib/credits/split";
import { splitInstallments } from "@/lib/credits/validate";

const base = (extra: Partial<CreditInput> = {}): CreditInput => ({
  debtor: "",
  description: "Cena",
  amount: 9000,
  currency: "ARS",
  month: "2027-01",
  installments: 1,
  kind: "credit",
  ...extra,
});

const sum = (xs: number[]) => xs.reduce((s, x) => s + Math.round(x * 100), 0) / 100;

describe("splitShares", () => {
  it("reparte en partes iguales", () => {
    expect(splitShares(9000, 3)).toEqual([3000, 3000, 3000]);
  });

  it("el sobrante del redondeo va a la última parte", () => {
    const shares = splitShares(100, 3);
    expect(shares).toEqual([33.33, 33.33, 33.34]);
    expect(sum(shares)).toBe(100);
  });

  it("con centavos sueltos también suma exacto", () => {
    const shares = splitShares(10.01, 4);
    expect(shares.slice(0, 3)).toEqual([2.5, 2.5, 2.5]);
    expect(sum(shares)).toBe(10.01);
  });
});

describe("splitCreditInput", () => {
  it("$9.000 entre yo, Juan y Ana: $3.000 para cada uno, mi parte no se guarda", () => {
    const out = splitCreditInput(base(), [{ debtor: "Juan" }, { debtor: "Ana" }], true);
    expect(out.map((c) => [c.debtor, c.amount])).toEqual([
      ["Juan", 3000],
      ["Ana", 3000],
    ]);
    expect(out[0].description).toBe("Cena");
  });

  it("si me incluyo, el sobrante queda en mi parte", () => {
    const out = splitCreditInput(base({ amount: 100 }), [{ debtor: "Juan" }, { debtor: "Ana" }], true);
    expect(out.map((c) => c.amount)).toEqual([33.33, 33.33]);
  });

  it("si no me incluyo, el sobrante va a la última persona", () => {
    const out = splitCreditInput(
      base({ amount: 100 }),
      [{ debtor: "Juan" }, { debtor: "Ana" }, { debtor: "Leo" }],
      false
    );
    expect(out.map((c) => c.amount)).toEqual([33.33, 33.33, 33.34]);
  });

  it("mantiene el titular enlazado", () => {
    const out = splitCreditInput(base(), [{ debtor: "Lu", counterpartTitularId: "t2" }, { debtor: "Ana" }], false);
    expect(out[0].counterpartTitularId).toBe("t2");
    expect(out[1].counterpartTitularId).toBeNull();
  });

  it("en cuotas por total: divide el total y reparte cada parte en las mismas cuotas", () => {
    const amounts = splitInstallments(9000, 4);
    const out = splitCreditInput(
      base({ amount: amounts[0], amounts, installments: 4 }),
      [{ debtor: "Juan" }, { debtor: "Ana" }],
      true
    );
    for (const c of out) {
      expect(c.amounts).toEqual([750, 750, 750, 750]);
      expect(c.amount).toBe(750);
      expect(c.installments).toBe(4);
    }
  });

  it("en cuotas por total con redondeo, cada parte suma exacto", () => {
    const amounts = splitInstallments(1000, 3);
    const out = splitCreditInput(base({ amount: amounts[0], amounts, installments: 3 }), [{ debtor: "Juan" }], true);
    expect(sum(out[0].amounts!)).toBe(500);
    expect(out[0].amounts).toEqual([166.66, 166.66, 166.68]);
  });

  it("por cuota y todos los meses: divide el monto de cada cuota / mes", () => {
    const each = splitCreditInput(base({ amount: 3000, installments: 6 }), [{ debtor: "Juan" }], true);
    expect(each[0]).toMatchObject({ amount: 1500, installments: 6 });
    expect(each[0].amounts).toBeUndefined();

    const monthly = splitCreditInput(base({ amount: 3000, recurring: true }), [{ debtor: "Juan" }, { debtor: "Ana" }], false);
    expect(monthly.map((c) => [c.amount, c.recurring])).toEqual([
      [1500, true],
      [1500, true],
    ]);
  });
});

describe("validateSplit", () => {
  it("acepta una división válida", () => {
    expect(validateSplit(base(), [{ debtor: "Juan" }], true)).toBeNull();
  });

  it("pide al menos una persona", () => {
    expect(validateSplit(base(), [], true)).toMatch(/al menos una persona/);
  });

  it("pide al menos dos participantes", () => {
    expect(validateSplit(base(), [{ debtor: "Juan" }], false)).toMatch(/dos participantes/);
  });

  it("no deja repetir personas aunque cambien mayúsculas o espacios", () => {
    expect(validateSplit(base(), [{ debtor: "Juan Pérez" }, { debtor: "  juan   pérez " }], true)).toMatch(
      /repetido/
    );
  });

  it("valida cada crédito resultante", () => {
    expect(validateSplit(base({ amount: 0 }), [{ debtor: "Juan" }], true)).toMatch(/monto/);
    expect(validateSplit(base({ amount: 0.01 }), [{ debtor: "Juan" }], true)).toMatch(/monto/);
    expect(validateSplit(base(), [{ debtor: "x".repeat(41) }], true)).toMatch(/40/);
  });
});

describe("personKey", () => {
  it("ignora mayúsculas y espacios", () => {
    expect(personKey("  Ana  María ")).toBe(personKey("ana maría"));
  });
});
