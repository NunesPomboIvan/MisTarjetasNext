import { describe, expect, it } from "vitest";
import { applyRecurringAmountFrom } from "@/lib/expenses/installments";
import { getInstallmentAmountForIndex } from "@/lib/periods/calculate";

const base = { expense_date: "2026-01-05", installments: 1, recurring: true };
const amounts = (e: Parameters<typeof applyRecurringAmountFrom>[0], n = 5) =>
  Array.from({ length: n }, (_, i) => getInstallmentAmountForIndex({ ...base, ...e }, i));

describe("applyRecurringAmountFrom", () => {
  it("cambia ese mes y los siguientes, no los anteriores", () => {
    const e = applyRecurringAmountFrom({ installment_amount: 100 }, 2, 150);
    expect(amounts(e)).toEqual([100, 100, 150, 150, 150]);
  });

  it("conserva los importes de aumentos sucesivos", () => {
    const first = applyRecurringAmountFrom({ installment_amount: 100 }, 1, 150);
    expect(amounts(applyRecurringAmountFrom(first, 3, 200))).toEqual([100, 150, 150, 200, 200]);
  });

  it("respeta los importes propios anteriores y pisa los posteriores", () => {
    const e = { installment_amount: 100, installment_amounts: { "0": 90, "2": 120, "3": 130 } };
    expect(amounts(applyRecurringAmountFrom(e, 2, 150))).toEqual([90, 100, 150, 150, 150]);
  });

  it("desde el primer mes no deja importes propios", () => {
    expect(applyRecurringAmountFrom({ installment_amount: 100 }, 0, 150)).toEqual({
      installment_amount: 150,
      installment_amounts: null,
    });
  });
});
