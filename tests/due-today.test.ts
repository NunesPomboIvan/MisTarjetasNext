import { describe, expect, it } from "vitest";
import { dueTodayItems, dueTodayNotification } from "@/lib/due-today/items";
import { parsePushTarget } from "@/lib/push/endpoint";
import type { Bill, Loan, LoanInstallment } from "@/lib/supabase/database.types";

const bill = (id: string, due_day: number, extra = {}) =>
  ({ id, name: id, due_day, month: "2026-01", end_month: null, recurring: true, amount: 100, currency: "ARS", card_id: null, category_id: null, ...extra }) as unknown as Bill;
const loan = { id: "l1", bank: "Nación", description: "Auto", color: null, currency: "ARS", titular_id: "t2" } as unknown as Loan;
const cuota = (id: string, due_date: string, paid: boolean) =>
  ({ id, loan_id: "l1", installment_number: 1, due_date, amount: 500, paid, exchange_rate: null }) as unknown as LoanInstallment;

const base = {
  cards: [],
  expenses: [],
  loans: [loan],
  installments: [] as LoanInstallment[],
  bills: [] as Bill[],
  billPayments: [],
  paidCardPeriods: new Set<string>(),
  categories: [],
  titulares: [{ id: "t1", name: "Ana" }, { id: "t2", name: "Beto" }],
  now: new Date(2027, 1, 28, 9),
};

describe("dueTodayItems", () => {
  it("sólo lo de hoy y sin pagar", () => {
    const { day, items } = dueTodayItems({
      ...base,
      installments: [cuota("a", "2027-02-28", false), cuota("b", "2027-02-28", true), cuota("c", "2027-02-27", false)],
      bills: [bill("Luz", 28), bill("Gas", 27), bill("Agua", 28)],
      billPayments: [{ bill_id: "Agua", month: "2027-02", paid_date: "2027-02-20" }],
    });
    expect(day).toBe("2027-02-28");
    expect(items.map((i) => i.name)).toEqual(["Nación", "Luz"]);
    expect(items[0].detail).toContain("Beto");
  });

  it("el servicio del 31 vence el último día del mes corto", () => {
    expect(dueTodayItems({ ...base, bills: [bill("Internet", 31)] }).items).toHaveLength(1);
  });

  it("la notificación no lleva importes", () => {
    const due = dueTodayItems({ ...base, bills: [bill("Luz", 28, { amount: 98765 }), bill("Gas", 28)] });
    const n = dueTodayNotification(due);
    expect(n.title).toBe("Hoy vencen 2 pagos");
    expect(JSON.stringify(n)).not.toMatch(/98\.?765/);
  });
});

describe("parsePushTarget", () => {
  const keys = { p256dh: "x", auth: "y" };
  it("acepta los servicios conocidos y rechaza el resto", () => {
    expect(parsePushTarget({ endpoint: "https://web.push.apple.com/abc", keys })).not.toBeNull();
    expect(parsePushTarget({ endpoint: "https://fcm.googleapis.com/fcm/send/abc", keys })).not.toBeNull();
    for (const endpoint of ["http://web.push.apple.com/a", "https://localhost/a", "https://evil-push.apple.com.ar/a", "https://evilpush.apple.com/a", "x"]) {
      expect(parsePushTarget({ endpoint, keys })).toBeNull();
    }
    expect(parsePushTarget({ endpoint: "https://web.push.apple.com/abc" })).toBeNull();
  });
});
