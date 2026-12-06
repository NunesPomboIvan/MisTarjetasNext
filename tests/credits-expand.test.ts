import { describe, expect, it } from "vitest";
import { expandCredits } from "@/lib/credits/expand";
import type { Credit } from "@/lib/supabase/database.types";

function credit(extra: Partial<Credit>): Credit {
  return {
    id: "c",
    user_id: "u",
    debtor: "Juan",
    description: null,
    amount: 1000,
    currency: "ARS",
    month: "2027-01",
    group_id: null,
    installment: null,
    installments: null,
    collected: false,
    collected_date: null,
    recurring: false,
    end_month: null,
    kind: "credit",
    undated: false,
    created_at: "",
    ...extra,
  };
}

describe("expandCredits", () => {
  it("un crédito mensual sin fin genera un cobro por mes del rango", () => {
    const occ = expandCredits(
      [credit({ recurring: true, month: "2026-11" })],
      [{ credit_id: "c", month: "2026-12", collected_date: "2026-12-10" }],
      "2026-12",
      "2027-02"
    );
    expect(occ.map((o) => [o.month, o.collected])).toEqual([
      ["2026-12", true],
      ["2027-01", false],
      ["2027-02", false],
    ]);
    expect(occ[0].collectedDate).toBe("2026-12-10");
  });

  it("respeta el último mes", () => {
    const occ = expandCredits(
      [credit({ recurring: true, month: "2027-01", end_month: "2027-02" })],
      [],
      "2026-01",
      "2028-01"
    );
    expect(occ.map((o) => o.month)).toEqual(["2027-01", "2027-02"]);
  });

  it("los únicos salen en su mes, o siempre con keepAllSingles", () => {
    const c = [credit({ month: "2025-05", collected: true })];
    expect(expandCredits(c, [], "2027-01", "2027-12")).toHaveLength(0);
    expect(expandCredits(c, [], "2027-01", "2027-12", true)[0].collected).toBe(true);
  });
});

describe("expandCredits · mensual futuro", () => {
  it("muestra al menos el primer mes aunque empiece después del rango", () => {
    const occ = expandCredits(
      [credit({ recurring: true, month: "2027-03" })],
      [],
      "2000-01",
      "2026-12"
    );
    expect(occ.map((o) => o.month)).toEqual(["2027-03"]);
  });
});
