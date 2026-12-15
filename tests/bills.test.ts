import { describe, expect, it } from "vitest";
import {
  addCardBillsToDues,
  billAmountForMonth,
  billDueDateKey,
  billsForMonth,
  cardBillCharges,
  matchBillExpenses,
  similarBillName,
} from "@/lib/bills";
import type { Bill, Card } from "@/lib/supabase/database.types";
import type { BillPaymentRow } from "@/lib/bills";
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

describe("vencimientos con tarjeta: pagado / borrado de un mes", () => {
  const card = {
    id: "icbc",
    name: "ICBC",
    close_date: "2026-01-23",
    due_date: "2026-01-05",
    date_overrides: null,
  } as unknown as Card;
  const tel = bill({ id: "tel", name: "Telecom Personal", card_id: "icbc", category_id: "serv" } as Partial<Bill>);
  const expense = (p: Record<string, unknown>) =>
    ({
      id: "e1",
      card_id: "icbc",
      category_id: "serv",
      description: "Personal",
      installments: 1,
      installment_amount: 1000,
      installment_amounts: null,
      recurring: false,
      expense_date: "2026-04-08",
      currency: "ARS",
      exchange_rate: null,
      excluded_installments: [],
      next_period: null,
      ...p,
    }) as never;

  it("arranca como No pagado y lo deja pagado el consumo cargado", () => {
    expect(billsForMonth([tel], [], "2026-04")[0].paid).toBe(false);
    const links = matchBillExpenses({
      bills: [tel],
      payments: [],
      expenses: [expense({})],
      cards: [card],
      months: ["2026-04"],
    });
    const [o] = billsForMonth([tel], [], "2026-04", links);
    expect(o.paid).toBe(true);
    expect(o.paidDate).toBe("2026-04-08");
    // Sin el consumo (borrado) vuelve a No pagado.
    expect(billsForMonth([tel], [], "2026-04", new Map())[0].paid).toBe(false);
  });

  it("no vincula si cambia la tarjeta, la categoría o el nombre", () => {
    const run = (p: Record<string, unknown>) =>
      matchBillExpenses({ bills: [tel], payments: [], expenses: [expense(p)], cards: [card], months: ["2026-04"] }).size;
    expect(run({ card_id: "otra" })).toBe(0);
    expect(run({ category_id: "comida" })).toBe(0);
    expect(run({ description: "Supermercado" })).toBe(0);
    expect(run({})).toBe(1);
  });

  it("un consumo paga un solo vencimiento", () => {
    const tel2 = { ...tel, id: "tel2" };
    const links = matchBillExpenses({
      bills: [tel, tel2],
      payments: [],
      expenses: [expense({})],
      cards: [card],
      months: ["2026-04"],
    });
    expect(links.size).toBe(1);
  });

  it("solo este mes: saltea esa ocurrencia y deja el resto de la serie", () => {
    const payments = [{ bill_id: "tel", month: "2026-04", paid_date: null, amount: null, skipped: true }];
    expect(billsForMonth([tel], payments, "2026-03")).toHaveLength(1);
    expect(billsForMonth([tel], payments, "2026-04")).toHaveLength(0);
    expect(billsForMonth([tel], payments, "2026-05")).toHaveLength(1);
  });
});

describe("similarBillName", () => {
  it("compara sin tildes ni mayúsculas, por palabras enteras", () => {
    expect(similarBillName("Telecom Personal", "personal")).toBe(true);
    expect(similarBillName("AySA", "Aysa")).toBe(true);
    expect(similarBillName("Metrogas", "Metrogas SA")).toBe(true);
    expect(similarBillName("Gas", "Metrogas")).toBe(false);
    expect(similarBillName("Luz", "Luz")).toBe(true);
  });
});

describe("matchBillExpenses: orden de búsqueda", () => {
  // Cierra el 10, vence el 20.
  const cardA = {
    id: "macro",
    name: "Macro",
    close_date: "2026-01-10",
    due_date: "2026-01-20",
    date_overrides: null,
  } as unknown as Card;
  const cardB = { ...cardA, id: "macro2" } as Card;
  const cards = [cardA, cardB];
  const parentOf = new Map([["gas", "serv"]]);
  const gas = bill({ id: "gas", name: "Metrogas", due_day: 15, month: "2026-10", card_id: "macro", category_id: "serv" } as Partial<Bill>);
  const expense = (p: Record<string, unknown>) =>
    ({
      id: "e1",
      card_id: "macro",
      category_id: "serv",
      description: "Metrogas",
      installments: 1,
      installment_amount: 20000,
      installment_amounts: null,
      recurring: false,
      expense_date: "2026-12-15",
      currency: "ARS",
      exchange_rate: null,
      excluded_installments: [],
      next_period: null,
      ...p,
    }) as never;
  const match = (expenses: never[], opts: { bills?: Bill[]; payments?: BillPaymentRow[]; months?: string[] } = {}) =>
    matchBillExpenses({
      bills: opts.bills ?? [gas],
      payments: opts.payments ?? [],
      expenses,
      cards,
      months: opts.months ?? ["2026-11", "2026-12"],
      parentOf,
    });

  it("categoría madre / subcategoría: nombre parecido en la misma familia", () => {
    const links = match([expense({ description: "Metrogas SA", category_id: "gas" })]);
    expect(links.get("gas:2026-12")?.expenseId).toBe("e1");
    // Nombre parecido pero de otra familia: no.
    expect(match([expense({ description: "Metrogas SA", category_id: "comida" })]).size).toBe(0);
    // Nombre igual: alcanza en la misma tarjeta, sin importar la categoría.
    expect(match([expense({ category_id: "comida" })]).get("gas:2026-12")?.expenseId).toBe("e1");
  });

  it("otra tarjeta: nombre igual, misma familia y mismo mes", () => {
    expect(match([expense({ card_id: "macro2", category_id: "gas" })]).get("gas:2026-12")?.expenseId).toBe("e1");
    // Nombre parecido, otra familia u otro mes: no.
    expect(match([expense({ card_id: "macro2", description: "Metrogas SA" })]).size).toBe(0);
    expect(match([expense({ card_id: "macro2", category_id: "comida" })]).size).toBe(0);
    expect(match([expense({ card_id: "macro2", expense_date: "2027-01-02" })]).size).toBe(0);
    // Primero la misma tarjeta: el de la otra queda libre.
    const both = match([expense({ id: "otra", card_id: "macro2" }), expense({ expense_date: "2026-12-20" })]);
    expect(both.get("gas:2026-12")?.expenseId).toBe("e1");
  });

  it("cierre corrido: noviembre no se queda con el consumo de diciembre", () => {
    // Vence el 15/11, después del cierre del 10/11: entra en el resumen
    // 11/11–10/12, el mismo que el consumo del 05/12.
    const links = match([expense({ expense_date: "2026-12-05" })]);
    expect(links.get("gas:2026-12")?.expenseId).toBe("e1");
    expect(links.has("gas:2026-11")).toBe(false);
    // Sin el de diciembre en el mismo mes, sí lo toma noviembre (mismo resumen).
    const onlyNov = match([expense({ expense_date: "2026-12-05" })], { months: ["2026-11"] });
    expect(onlyNov.get("gas:2026-11")?.expenseId).toBe("e1");
  });

  it("expense_id: el consumo guardado, aunque el servicio no tenga tarjeta o sea de otro mes", () => {
    const cash = { ...gas, card_id: null } as Bill;
    const payments: BillPaymentRow[] = [
      { bill_id: "gas", month: "2026-11", paid_date: null, amount: 21000, expense_id: "e1" },
    ];
    const e = expense({ card_id: "macro2", description: "Pago gas", category_id: "comida", expense_date: "2026-12-02" });
    const links = match([e], { bills: [cash], payments });
    expect(links.get("gas:2026-11")).toEqual({ expenseId: "e1", description: "Pago gas", date: "2026-12-02" });
    const [nov] = billsForMonth([cash], payments, "2026-11", links);
    expect(nov.paid).toBe(true);
    // El guardado no lo toma otro mes.
    expect(links.has("gas:2026-12")).toBe(false);
    // Ese monto es "el último pagado" para los meses siguientes.
    expect(billAmountForMonth(cash, payments, "2026-12")).toEqual({ amount: 21000, source: "last", fromMonth: "2026-11" });
    // Borrado el consumo: vuelve a No pagado (y el vínculo queda en null).
    const gone = match([], { bills: [cash], payments });
    expect(billsForMonth([cash], payments, "2026-11", gone)[0].paid).toBe(false);
    const cleared = [{ ...payments[0], expense_id: null }];
    expect(billAmountForMonth(cash, cleared, "2026-12").source).toBe("estimate");
  });
});
