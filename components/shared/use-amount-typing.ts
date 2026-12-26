"use client";

import * as React from "react";
import { amountCaret, formatTypedAmount } from "@/lib/utils";

/**
 * Tipeo en un input de monto formateado: devuelve una función que formatea lo
 * escrito y deja el cursor donde estaba. Al reescribir el valor (puntos de
 * miles, tope de 2 decimales) el navegador lo mandaría al final.
 */
export function useAmountTyping(display: string, setDisplay: (next: string) => void) {
  // Objeto nuevo en cada tecla: así el efecto corre aunque el texto no cambie
  // (ej: un tercer decimal que se descarta), que también mueve el cursor.
  const [caret, setCaret] = React.useState<{ el: HTMLInputElement; pos: number } | null>(null);

  React.useLayoutEffect(() => {
    // Sólo si sigue enfocado: en iOS setSelectionRange puede robar el foco.
    if (caret && document.activeElement === caret.el) {
      caret.el.setSelectionRange(caret.pos, caret.pos);
    }
  }, [caret]);

  return (e: React.ChangeEvent<HTMLInputElement>): string => {
    const el = e.currentTarget;
    const raw = el.value;
    const pasted = (e.nativeEvent as InputEvent).inputType === "insertFromPaste";
    const next = formatTypedAmount(raw, pasted ? "" : display);
    setDisplay(next);
    setCaret({ el, pos: amountCaret(raw, el.selectionStart ?? raw.length, next) });
    return next;
  };
}
