import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ExpenseForm } from "@/components/expenses/expense-form";
import type { Card, Expense } from "@/lib/supabase/database.types";

const actions = vi.hoisted(() => ({
  createExpense: vi.fn(),
  updateExpense: vi.fn(async () => ({ success: true })),
  updateInstallmentAmount: vi.fn(async () => ({ success: true })),
  updateAllInstallmentAmounts: vi.fn(async () => ({ success: true })),
  updateRecurringAmountFrom: vi.fn(async () => ({ success: true })),
  getDescriptionSuggestions: vi.fn(async () => []),
}));
vi.mock("@/actions/expenses", () => actions);
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/",
}));
vi.mock("@/components/shared/navigation-blocker", () => ({ useUnsavedChangesGuard: () => {} }));

const CARD_ID = "7c9e6679-7425-40de-944b-e07fc1f90ae7";
const card = {
  id: CARD_ID,
  name: "Visa",
  last_four: "1234",
  close_date: "2026-01-23",
  due_date: "2026-02-10",
} as Card;
const expense = {
  id: "e1",
  card_id: CARD_ID,
  category_id: null,
  description: "Seguro",
  total_amount: 100,
  installments: 1,
  installment_amount: 100,
  installment_amounts: { "2": 130 },
  recurring: true,
  expense_date: "2026-01-05",
  currency: "ARS",
  tags: [],
} as unknown as Expense;

function renderForm(over: Partial<Expense> = {}) {
  render(<ExpenseForm cards={[card]} categories={[]} expense={{ ...expense, ...over }} installmentIndex={2} />);
}

beforeEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("ExpenseForm: importe de un consumo fijo mensual", () => {
  it.each([
    ["Este mes y los siguientes", "updateRecurringAmountFrom"],
    ["Solo este mes", "updateInstallmentAmount"],
  ] as const)("%s", async (label, action) => {
    renderForm();
    fireEvent.change(screen.getByLabelText(/Importe de este mes/), { target: { value: "150" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));
    fireEvent.click(await screen.findByRole("button", { name: label }));
    await waitFor(() => expect(actions[action]).toHaveBeenCalledWith("e1", 2, 150, CARD_ID));
    expect(actions.updateAllInstallmentAmounts).not.toHaveBeenCalled();
  });

  it.each(["Este mes y los siguientes", "Solo este mes"])(
    "%s: guarda también los demás datos, sin tocar los importes",
    async (label) => {
      renderForm();
      fireEvent.change(screen.getByLabelText(/Descripción/), { target: { value: "Seguro auto" } });
      fireEvent.change(screen.getByLabelText(/Importe de este mes/), { target: { value: "150" } });
      fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));
      fireEvent.click(await screen.findByRole("button", { name: label }));
      await waitFor(() => expect(actions.updateExpense).toHaveBeenCalled());
      expect((actions.updateExpense.mock.calls as unknown[][])[0][1]).toMatchObject({
        description: "Seguro auto",
        installment_amount: 100,
        installment_amounts: { "2": 130 },
      });
    }
  );

  it("si cambia la fecha, el importe va al mismo mes", async () => {
    renderForm();
    fireEvent.change(screen.getByLabelText(/Fecha/), { target: { value: "2026-02-05" } });
    fireEvent.change(screen.getByLabelText(/Importe de este mes/), { target: { value: "150" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));
    fireEvent.click(await screen.findByRole("button", { name: "Solo este mes" }));
    await waitFor(() =>
      expect(actions.updateInstallmentAmount).toHaveBeenCalledWith("e1", 1, 150, CARD_ID)
    );
  });

  it("si falla el guardado de los datos, no cambia el importe", async () => {
    actions.updateExpense.mockResolvedValueOnce({ success: false });
    renderForm();
    fireEvent.change(screen.getByLabelText(/Importe de este mes/), { target: { value: "150" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));
    fireEvent.click(await screen.findByRole("button", { name: "Solo este mes" }));
    await waitFor(() => expect(actions.updateExpense).toHaveBeenCalled());
    expect(actions.updateInstallmentAmount).not.toHaveBeenCalled();
  });

  it("en dólares conserva el tipo de cambio", async () => {
    renderForm({ currency: "USD", exchange_rate: 1400 });
    fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));
    await waitFor(() => expect(actions.updateExpense).toHaveBeenCalled());
    expect((actions.updateExpense.mock.calls as unknown[][])[0][1]).toMatchObject({
      exchange_rate: 1400,
    });
  });

  it("sin cambiar el importe no pisa el monto base con el del mes", async () => {
    renderForm();
    fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));
    await waitFor(() => expect(actions.updateExpense).toHaveBeenCalled());
    expect((actions.updateExpense.mock.calls as unknown[][])[0][1]).toMatchObject({
      installment_amount: 100,
    });
  });
});
