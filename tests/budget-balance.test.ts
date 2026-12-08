import { describe, expect, it } from "vitest";
import { balanceByPerson, type BudgetCredit } from "@/lib/budget/optimistic";

const item = (debtor: string, kind: "credit" | "debt", amount: number, currency: "ARS" | "USD" = "ARS"): BudgetCredit => ({
  amount,
  currency,
  month: "2027-01",
  collected: false,
  debtor,
  detail: "x",
  kind,
});

describe("balanceByPerson", () => {
  it("si te debe más de lo que le debés, el saldo va a créditos", () => {
    const r = balanceByPerson([item("Camila", "credit", 500), item("camila ", "debt", 200)], null);
    expect(r.debts).toEqual([]);
    expect(r.credits).toHaveLength(1);
    expect(r.credits[0]).toMatchObject({ debtor: "Camila", total: 300, mixed: true });
    expect(r.credits[0].items).toHaveLength(2);
  });

  it("si le debés más, el saldo va a deudas", () => {
    const r = balanceByPerson([item("Juan", "credit", 100), item("Juan", "debt", 1), ], 1000);
    expect(r.credits[0]).toMatchObject({ total: 99 });
    const r2 = balanceByPerson([item("Juan", "credit", 100), item("Juan", "debt", 1, "USD")], 1000);
    expect(r2.credits).toEqual([]);
    expect(r2.debts[0]).toMatchObject({ debtor: "Juan", total: 900, mixed: true });
  });

  it("sin compensación cada persona queda donde estaba", () => {
    const r = balanceByPerson([item("A", "credit", 10), item("B", "debt", 20)], null);
    expect(r.credits[0]).toMatchObject({ debtor: "A", total: 10, mixed: false });
    expect(r.debts[0]).toMatchObject({ debtor: "B", total: 20, mixed: false });
  });
});
