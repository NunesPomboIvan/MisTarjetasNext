import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { HeaderBar } from "@/components/shared/header-bar";
import { TitularSwitcher } from "@/components/titulares/titular-switcher";
import type { Titular } from "@/lib/supabase/database.types";

const setActiveTitular = vi.hoisted(() => vi.fn(async () => ({ success: true })));
vi.mock("next/navigation", () => ({
  usePathname: () => "/presupuesto",
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
}));
vi.mock("@/actions/titulares", () => ({
  setActiveTitular,
  createTitular: vi.fn(),
  updateTitular: vi.fn(),
  deleteTitular: vi.fn(),
}));

const titulares = [
  { id: "a", name: "ivan", color: "#3b82f6" },
  { id: "b", name: "Ana", color: "#ef4444" },
] as Titular[];

describe("encabezado principal", () => {
  it("la inicial sola abre Cuenta", () => {
    render(<HeaderBar activeName="ivan perez" />);
    const link = screen.getByRole("link", { name: "Cuenta de Ivan" });
    expect(link.getAttribute("href")).toBe("/more");
    expect(link.textContent).toBe("I");
    expect(screen.getAllByRole("link")).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Agregar" })).toBeTruthy();
  });

  it("sin titular igual se puede entrar a Cuenta", () => {
    render(<HeaderBar activeName={null} />);
    expect(screen.getByRole("link", { name: "Cuenta" }).getAttribute("href")).toBe("/more");
  });
});

describe("cambiar de titular", () => {
  it("muestra el actual y cambia al elegir otro", async () => {
    render(<TitularSwitcher titulares={titulares} activeId="a" />);
    expect(screen.getByText("Ahora: Ivan")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Cambiar de titular/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Ana" }));
    await vi.waitFor(() => expect(setActiveTitular).toHaveBeenCalledWith("b"));
  });
});
