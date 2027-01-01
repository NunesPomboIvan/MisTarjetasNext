import { describe, expect, it } from "vitest";
import { navKind, staysUnderMainHeader } from "@/components/shared/nav-kind";

describe("navKind", () => {
  it("funde entre solapas, también al volver", () => {
    expect(navKind("/presupuesto", "/tarjetas", "forward")).toBe("tab");
    expect(navKind("/tarjetas", "/presupuesto", "back")).toBe("tab");
  });

  it("empuja al entrar y deshace al volver", () => {
    expect(navKind("/tarjetas", "/cards/abc", "forward")).toBe("push");
    expect(navKind("/cards/abc", "/tarjetas", "back")).toBe("pop");
    expect(navKind("/more", null, "back")).toBe("pop");
  });

  it("la casita y las solapas desde una pantalla interna se ven como volver", () => {
    expect(navKind("/categorias", "/presupuesto", "forward")).toBe("pop");
    expect(navKind("/cards/abc", "/vencimientos", "forward")).toBe("pop");
  });

  it("el alta sube y baja", () => {
    expect(navKind("/tarjetas", "/nuevo", "forward")).toBe("sheet-open");
    expect(navKind("/nuevo", "/tarjetas", "back")).toBe("sheet-close");
    expect(navKind("/nuevo", "/cards/new", "forward")).toBe("push");
    expect(navKind("/cards/new", "/nuevo", "back")).toBe("pop");
  });
});

describe("staysUnderMainHeader", () => {
  it("sólo si las dos pantallas tienen las solapas", () => {
    expect(staysUnderMainHeader("/tarjetas", "/cards/abc")).toBe(true);
    expect(staysUnderMainHeader("/vencimientos", "/periodos/2027-01")).toBe(true);
    expect(staysUnderMainHeader("/tarjetas", "/cards/new")).toBe(false);
    expect(staysUnderMainHeader("/cards/abc", "/cards/abc/movimientos")).toBe(false);
    expect(staysUnderMainHeader("/tarjetas", "/more")).toBe(false);
    expect(staysUnderMainHeader("/tarjetas", null)).toBe(false);
  });
});
