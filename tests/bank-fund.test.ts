import { describe, expect, it } from "vitest";
import { fundForBank } from "@/lib/budget/bank-fund";

const fund = (id: string, name: string, extra = {}) => ({
  id,
  name,
  kind: "bank" as const,
  currency: "ARS" as const,
  in_budget: true,
  ...extra,
});

describe("fundForBank", () => {
  it("encuentra el mismo banco sin importar mayúsculas, acentos ni 'Banco'", () => {
    const funds = [fund("a", "ICBC"), fund("b", "Banco Nación"), fund("c", "Cuenta sueldo Macro")];
    expect(fundForBank("icbc", funds)?.id).toBe("a");
    expect(fundForBank("Nacion", funds)?.id).toBe("b");
    expect(fundForBank("Banco Macro", funds)?.id).toBe("c");
  });

  it("sin el banco, o sólo con palabras genéricas, no elige", () => {
    expect(fundForBank("Galicia", [fund("a", "ICBC"), fund("b", "Banco")])).toBeNull();
    expect(fundForBank("Banco", [fund("a", "Banco")])).toBeNull();
    expect(fundForBank(null, [fund("a", "ICBC")])).toBeNull();
  });

  it("con dos posibles no adivina, salvo que uno sea igual", () => {
    expect(fundForBank("Macro", [fund("a", "Macro sueldo 1"), fund("b", "Macro 2")])).toBeNull();
    expect(fundForBank("Macro", [fund("a", "Macro"), fund("b", "Macro 2")])?.id).toBe("a");
  });

  it("ignora dólares, efectivo y lugares fuera del mes", () => {
    const funds = [
      fund("a", "ICBC", { currency: "USD" }),
      fund("b", "ICBC", { in_budget: false }),
      fund("c", "ICBC", { kind: "cash" }),
    ];
    expect(fundForBank("ICBC", funds)).toBeNull();
    expect(fundForBank("ICBC", [...funds, fund("d", "ICBC")])?.id).toBe("d");
  });
});
