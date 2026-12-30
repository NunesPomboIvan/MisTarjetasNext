import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MainTabs } from "@/components/shared/main-tabs";
import { AddButton } from "@/components/shared/add-button";

let pathname = "/presupuesto";
vi.mock("next/navigation", () => ({
  usePathname: () => pathname,
  useRouter: () => ({ push: vi.fn() }),
}));

beforeEach(cleanup);

describe("MainTabs", () => {
  it.each([
    ["/presupuesto", "Presupuesto"],
    ["/tarjetas", "Tarjetas"],
    ["/cards/abc", "Tarjetas"],
    ["/periodos/2026-12", "Vencimientos"],
    ["/more", "Cuenta"],
  ])("en %s marca %s", (path, label) => {
    pathname = path;
    render(<MainTabs />);
    expect(screen.getAllByRole("link").map((l) => l.textContent)).toEqual([
      "Presupuesto",
      "Tarjetas",
      "Vencimientos",
      "Cuenta",
    ]);
    expect(screen.getByRole("link", { current: "page" })).toHaveTextContent(label);
  });
});

describe("AddButton", () => {
  it.each(["/nuevo", "/expenses/new", "/cards/new", "/expenses/1/edit"])("no aparece en %s", (path) => {
    pathname = path;
    render(<AddButton />);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("aparece en las demás", () => {
    pathname = "/tarjetas";
    render(<AddButton />);
    expect(screen.getByRole("button", { name: "Agregar" })).toBeInTheDocument();
  });
});
