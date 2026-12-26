import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AmountInput } from "@/components/expenses/amount-input";
import { HeroAmountInput } from "@/components/shared/amount-hero";

function Harness({ initial, hero }: { initial: number; hero?: boolean }) {
  const [v, setV] = useState<number | undefined>(initial);
  const Comp = hero ? HeroAmountInput : AmountInput;
  return (
    <>
      <Comp value={v} onChange={setV} />
      <output>{String(v)}</output>
    </>
  );
}

/** "|" marca el cursor: escribe `typed` como lo dejaría el navegador y devuelve cómo queda. */
function type(typed: string) {
  const el = screen.getByRole("textbox") as HTMLInputElement;
  el.focus();
  const caret = typed.indexOf("|");
  fireEvent.change(el, {
    target: { value: typed.replace("|", ""), selectionStart: caret, selectionEnd: caret },
  });
  const p = el.selectionStart!;
  return `${el.value.slice(0, p)}|${el.value.slice(p)}`;
}

describe.each([false, true])("cursor en inputs de monto (hero: %s)", (hero) => {
  it.each([
    // [valor inicial, lo que deja el navegador, cómo tiene que quedar]
    [1234.56, "1.234,|6", "1.234,|6"], // borrar el primer decimal
    [1234.56, "1.234,7|56", "1.234,7|5"], // tercer decimal: se descarta el último
    [1234.56, "1.234,567|", "1.234,56|"],
    [1234.56, "1.234|56", "123.4|56"], // borrar la coma
    [1234.56, "1.24|,56", "124|,56"],
    [1234567, "1.24|.567", "124|.567"],
    [1234, "1.9|234", "19|.234"],
    [1234, "1|234", "1|.234"], // borrar un punto de miles
    [1234.56, "|,56", "0|,56"],
  ])("%s → %s", (initial, typed, expected) => {
    render(<Harness initial={initial} hero={hero} />);
    expect(type(typed)).toBe(expected);
  });

  it("borrar el último dígito de 1.256 da 125, no 1,25", () => {
    render(<Harness initial={1256} hero={hero} />);
    expect(type("1.25|")).toBe("125|");
    expect(screen.getByRole("status").textContent).toBe("125");
  });
});
