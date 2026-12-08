import { describe, expect, it } from "vitest";
import { budgetStartMonth, isMonthSettled } from "@/lib/budget/settled";

const paid = { status: "paid" as const };
const pending = { status: "pending" as const };

describe("budgetStartMonth", () => {
  it("mientras quede algo por pagar, abre en el mes actual", () => {
    expect(
      budgetStartMonth("2026-12", { cardsLoans: [paid, pending], bills: [], debts: [] })
    ).toBe("2026-12");
    expect(
      budgetStartMonth("2026-12", { cardsLoans: [paid], bills: [{ paid: false }], debts: [] })
    ).toBe("2026-12");
    expect(
      budgetStartMonth("2026-12", { cardsLoans: [paid], bills: [], debts: [{ collected: false }] })
    ).toBe("2026-12");
  });

  it("con todo pagado, abre en el siguiente (y cruza el año)", () => {
    expect(
      budgetStartMonth("2026-12", {
        cardsLoans: [paid, paid],
        bills: [{ paid: true }],
        debts: [{ collected: true }],
      })
    ).toBe("2027-01");
  });

  it("un mes sin nada que pagar no se da por terminado", () => {
    expect(isMonthSettled({ cardsLoans: [], bills: [], debts: [] })).toBe(false);
  });
});
