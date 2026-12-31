import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { AddFlow } from "@/components/shared/add-flow";
import type { SpendData } from "@/lib/budget/spend-server";

vi.mock("next/navigation", () => ({
  usePathname: () => "/nuevo",
  useRouter: () => ({ push: vi.fn(), back: vi.fn() }),
}));
vi.mock("@/components/expenses/new-expense-hero", () => ({ NewExpenseHero: () => <p>form tarjeta</p> }));
vi.mock("@/components/loans/loan-form", () => ({ LoanForm: () => <p>form préstamo</p> }));
vi.mock("@/components/budget/spend-form", () => ({ SpendForm: () => <p>form gasto</p> }));

const base = { cards: [], categories: [], globalRate: null, today: "2026-12-30", spend: {} as SpendData };

beforeEach(cleanup);

describe("AddFlow", () => {
  it("ofrece tarjeta, préstamo y gasto en ese orden, y arranca en tarjeta", () => {
    render(<AddFlow {...base} />);
    const tabs = screen.getAllByRole("tab");
    expect(tabs.map((t) => t.textContent)).toEqual(["Tarjeta de crédito", "Préstamo", "Gasto"]);
    expect(tabs[0]).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText("form tarjeta")).toBeVisible();
    expect(screen.getByText("form gasto")).not.toBeVisible();

    expect(screen.getByRole("button", { name: "Cerrar" })).toBeVisible();

    fireEvent.click(tabs[2]);
    expect(screen.getByText("form gasto")).toBeVisible();
    expect(screen.getByText("form tarjeta")).not.toBeVisible();
  });

  it("respeta con qué arranca y no muestra solapas en gastos de tarjeta", () => {
    const { unmount } = render(<AddFlow {...base} initialMode="prestamo" />);
    expect(screen.getByRole("tab", { name: "Préstamo" })).toHaveAttribute("aria-selected", "true");
    unmount();
    render(<AddFlow {...base} feeMode />);
    expect(screen.queryByRole("tab")).toBeNull();
  });
});
