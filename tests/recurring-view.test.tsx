import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { RecurringView, type RecurringItem } from "@/components/recurring/recurring-view";

const actions = vi.hoisted(() => ({
  updateInstallmentAmount: vi.fn(async () => ({ success: true })),
  updateRecurringAmountFrom: vi.fn(async () => ({ success: true })),
}));
vi.mock("@/actions/expenses", () => actions);
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("@/components/credits/credits-view", () => ({
  Stepper: (p: { value: string; onPrev: () => void; onNext: () => void }) => (
    <div>
      <button onClick={p.onPrev}>antes</button>
      <span data-testid="desde">{p.value}</span>
      <button onClick={p.onNext}>después</button>
    </div>
  ),
}));

const months = ["2026-01", "2026-02", "2026-03"].map((key, index) => ({
  index,
  key,
  amount: 100,
  excluded: false,
}));
const item: RecurringItem = {
  id: "e1",
  cardId: "c1",
  cardName: "Visa",
  description: "Seguro",
  currency: "ARS",
  emoji: null,
  color: null,
  startKey: "2026-01",
  currentIndex: 2,
  currentAmount: 100,
  currentArs: 100,
  nextChange: null,
  months,
};

beforeEach(() => {
  cleanup();
  vi.clearAllMocks();
  render(<RecurringView items={[item]} />);
  fireEvent.click(screen.getByRole("button", { name: /Seguro/ }));
});

describe("RecurringView", () => {
  it("cambia el importe desde el mes elegido (arranca en el actual)", async () => {
    expect(screen.getByTestId("desde")).toHaveTextContent("Marzo 2026");
    fireEvent.click(screen.getByText("antes"));
    fireEvent.change(screen.getByLabelText("Nuevo importe"), { target: { value: "150" } });
    expect(screen.getByText(/También reemplaza lo cargado hasta Marzo 2026/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cambiar importe" }));
    await waitFor(() =>
      expect(actions.updateRecurringAmountFrom).toHaveBeenCalledWith("e1", 1, 150, "c1")
    );
  });

  it("corrige un solo mes desde el historial", async () => {
    fireEvent.click(screen.getByRole("button", { name: /Enero 2026/ }));
    fireEvent.change(screen.getByLabelText("Importe de Enero 2026"), { target: { value: "80" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar sólo Enero 2026" }));
    await waitFor(() =>
      expect(actions.updateInstallmentAmount).toHaveBeenCalledWith("e1", 0, 80, "c1")
    );
    expect(actions.updateRecurringAmountFrom).not.toHaveBeenCalled();
  });
});
