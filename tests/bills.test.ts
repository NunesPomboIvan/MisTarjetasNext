import { describe, expect, it } from "vitest";
import { billDueDateKey, billsForMonth } from "@/lib/bills";
import type { Bill } from "@/lib/supabase/database.types";

const bill = (p: Partial<Bill>): Bill => ({
  id: "b1",
  user_id: "u",
  name: "Luz",
  amount: 1000,
  currency: "ARS",
  due_day: 10,
  month: "2026-03",
  recurring: true,
  end_month: null,
  created_at: "",
  ...p,
});

describe("billDueDateKey", () => {
  it("usa el último día si el mes es más corto", () => {
    expect(billDueDateKey("2026-02", 31)).toBe("2026-02-28");
    expect(billDueDateKey("2026-04", 5)).toBe("2026-04-05");
  });
});

describe("billsForMonth", () => {
  it("repite los mensuales desde el primer mes hasta el último", () => {
    const b = bill({ end_month: "2026-05" });
    expect(billsForMonth([b], [], "2026-02")).toHaveLength(0);
    expect(billsForMonth([b], [], "2026-03")).toHaveLength(1);
    expect(billsForMonth([b], [], "2026-05")).toHaveLength(1);
    expect(billsForMonth([b], [], "2026-06")).toHaveLength(0);
  });

  it("los de una vez sólo en su mes", () => {
    const b = bill({ recurring: false });
    expect(billsForMonth([b], [], "2026-03")).toHaveLength(1);
    expect(billsForMonth([b], [], "2026-04")).toHaveLength(0);
  });

  it("marca pagado sólo el mes pagado y ordena por fecha", () => {
    const a = bill({ id: "a", name: "Gas", due_day: 20 });
    const b = bill({ id: "b", name: "Luz", due_day: 5 });
    const res = billsForMonth([a, b], [{ bill_id: "a", month: "2026-04", paid_date: "2026-04-18" }], "2026-04");
    expect(res.map((o) => o.bill.name)).toEqual(["Luz", "Gas"]);
    expect(res[1].paid).toBe(true);
    expect(res[0].paid).toBe(false);
    expect(billsForMonth([a], [{ bill_id: "a", month: "2026-04", paid_date: null }], "2026-05")[0].paid).toBe(false);
  });
});
