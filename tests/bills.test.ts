import { describe, expect, it } from "vitest";
import {
  addCardBillsToDues,
  billAmountForMonth,
  billDueDateKey,
  billsForMonth,
  cardBillCharges,
} from "@/lib/bills";
import type { Bill, Card } from "@/lib/supabase/database.types";
import type { PeriodDetailCard } from "@/lib/vencimientos";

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

describe("monto de cada mes", () => {
  const b = bill({ id: "exp", name: "Expensas", amount: 100000 });

  it("sin pagos usa el estimado; sin estimado, nada", () => {
    expect(billAmountForMonth(b, [], "2026-04")).toEqual({ amount: 100000, source: "estimate" });
    expect(billAmountForMonth(bill({ amount: null }), [], "2026-04").source).toBe("none");
  });

  it("toma lo último que se pagó antes de ese mes", () => {
    const payments = [
      { bill_id: "exp", month: "2026-03", paid_date: "2026-03-08", amount: 120000 },
      { bill_id: "exp", month: "2026-05", paid_date: "2026-05-09", amount: 135000 },
      // Monto cargado a mano sin pagar: no cuenta como "último pagado".
      { bill_id: "exp", month: "2026-06", paid_date: null, amount: 999 },
    ];
    expect(billAmountForMonth(b, payments, "2026-04")).toEqual({
      amount: 120000,
      source: "last",
      fromMonth: "2026-03",
    });
    expect(billAmountForMonth(b, payments, "2026-07").amount).toBe(135000);
  });

  it("el monto propio del mes gana, y una fila sin fecha no es un pago", () => {
    const payments = [
      { bill_id: "exp", month: "2026-03", paid_date: "2026-03-08", amount: 120000 },
      { bill_id: "exp", month: "2026-04", paid_date: null, amount: 140000 },
    ];
    const [o] = billsForMonth([b], payments, "2026-04");
    expect(o.amount).toBe(140000);
    expect(o.amountSource).toBe("month");
    expect(o.paid).toBe(false);
  });
});

describe("servicios con tarjeta", () => {
  // Cierra el 23, vence el 5 del mes siguiente.
  const card = {
    id: "visa",
    name: "Visa",
    bank: "Galicia",
    last_four: "1234",
    type: "visa",
    color: "#123456",
    close_date: "2026-01-23",
    due_date: "2026-01-05",
    date_overrides: null,
  } as unknown as Card;
  const luz = bill({ id: "luz", name: "Luz", amount: 30000, due_day: 10, card_id: "visa" });

  it("entra al resumen que vence el mes siguiente", () => {
    const [ch] = cardBillCharges([luz], [], [card], ["2026-04"]);
    // Vence el 10/04 → período que cierra el 23/04 → resumen que vence el 05/05.
    expect(ch).toMatchObject({ periodKey: "2026-04", cardDueMonth: "2026-05", amount: 30000 });
  });

  it("suma al renglón de la tarjeta, o lo crea si no había consumos", () => {
    const charges = cardBillCharges([luz], [], [card], ["2026-04"]);
    const dues: Record<string, { cards: PeriodDetailCard[] }> = { "2026-05": { cards: [] } };
    addCardBillsToDues(dues, charges, [card], new Set(), "2026-04-01");
    expect(dues["2026-05"].cards).toHaveLength(1);
    expect(dues["2026-05"].cards[0]).toMatchObject({ amount: 30000, services: ["Luz"], status: "pending" });

    const withRow: Record<string, { cards: PeriodDetailCard[] }> = {
      "2026-05": { cards: [{ ...dues["2026-05"].cards[0], amount: 50000, services: undefined }] },
    };
    addCardBillsToDues(withRow, charges, [card], new Set(), "2026-04-01");
    expect(withRow["2026-05"].cards).toHaveLength(1);
    expect(withRow["2026-05"].cards[0].amount).toBe(80000);
  });

  it("los de efectivo y en dólares no van a la tarjeta", () => {
    expect(cardBillCharges([bill({ id: "gas" })], [], [card], ["2026-04"])).toEqual([]);
    expect(cardBillCharges([{ ...luz, currency: "USD" }], [], [card], ["2026-04"])).toEqual([]);
  });
});
