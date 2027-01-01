import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MainTabs } from "@/components/shared/main-tabs";
import { AddButton } from "@/components/shared/add-button";
import { BackButton } from "@/components/shared/back-button";

let pathname = "/presupuesto";
const push = vi.fn();
// Link fuera del router de Next: sólo avisa onNavigate, como el real.
vi.mock("next/link", () => ({
  default: ({
    onNavigate,
    prefetch: _p,
    unstable_dynamicOnHover: _d,
    ...props
  }: React.ComponentProps<"a"> & {
    onNavigate?: (e: { preventDefault: () => void }) => void;
    prefetch?: boolean;
    unstable_dynamicOnHover?: boolean;
  }) => {
    void _p;
    void _d;
    return (
      <a
        {...props}
        onClick={(e) => {
          e.preventDefault();
          onNavigate?.({ preventDefault: () => {} });
        }}
      />
    );
  },
}));
vi.mock("next/navigation", () => ({
  usePathname: () => pathname,
  useRouter: () => ({ push, prefetch: vi.fn() }),
}));

beforeEach(cleanup);

describe("MainTabs", () => {
  it.each([
    ["/presupuesto", "Presupuesto"],
    ["/tarjetas", "Tarjetas"],
    ["/cards/abc", "Tarjetas"],
    ["/periodos/2026-12", "Vencimientos"],
    ["/inversiones", "Inversiones"],
  ])("en %s marca %s", (path, label) => {
    pathname = path;
    render(<MainTabs />);
    expect(screen.getAllByRole("link").map((l) => l.textContent)).toEqual([
      "Presupuesto",
      "Tarjetas",
      "Vencimientos",
      "Inversiones",
    ]);
    expect(screen.getByRole("link", { current: "page" })).toHaveTextContent(label);
  });
});

describe("MainTabs al tocar", () => {
  it("marca la solapa en el momento y después vuelve a mandar la URL", () => {
    pathname = "/presupuesto";
    const { rerender } = render(<MainTabs />);
    const active = () => screen.getByRole("link", { current: "page" });
    fireEvent.click(screen.getByRole("link", { name: "Tarjetas" }));
    expect(active()).toHaveTextContent("Tarjetas");
    pathname = "/tarjetas";
    rerender(<MainTabs />);
    expect(active()).toHaveTextContent("Tarjetas");
    // Atrás: no queda pegada la solapa tocada.
    pathname = "/presupuesto";
    rerender(<MainTabs />);
    expect(active()).toHaveTextContent("Presupuesto");
  });
});

describe("AddButton", () => {
  it.each([
    ["/tarjetas", "/nuevo"],
    ["/cards/abc", "/nuevo?card_id=abc"],
  ])("en %s abre %s", (path, href) => {
    pathname = path;
    render(<AddButton />);
    fireEvent.click(screen.getByRole("button", { name: "Agregar" }));
    expect(push).toHaveBeenCalledWith(href);
  });
});

describe("BackButton", () => {
  it("en las pantallas internas suma el acceso a Inicio", () => {
    pathname = "/creditos";
    render(<BackButton iconOnly />);
    expect(screen.getByRole("button", { name: "Volver" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Ir al inicio" })).toHaveAttribute("href", "/presupuesto");
  });

  it("en las de alta y edición queda sólo volver", () => {
    pathname = "/expenses/1/edit";
    render(<BackButton />);
    expect(screen.getByRole("button", { name: "Volver" })).toBeInTheDocument();
    expect(screen.queryByRole("link")).toBeNull();
  });
});
