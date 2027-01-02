import { isAddPath } from "./form-paths";

export type NavDirection = "forward" | "back";

/** Animación de un cambio de pantalla (ver `data-nav` en globals.css). */
export type NavKind =
  /** Entre solapas: cambio directo, sin animación. */
  | "tab"
  /** Entrar a una pantalla: empuja desde la derecha. */
  | "push"
  /** Volver: la pantalla se va por la derecha. */
  | "pop"
  /** Abrir el alta ("+"): sube desde abajo. */
  | "sheet-open"
  /** Cerrar el alta: baja. */
  | "sheet-close";

const TAB_ROOT = /^\/(presupuesto|tarjetas|vencimientos|inversiones)\/?$/;
/** Pantallas del grupo (main): comparten el encabezado con las solapas. */
const MAIN = /^\/(presupuesto|tarjetas|vencimientos|inversiones|periodos(\/[^/]+)?|cards\/(?!new\/?$)[^/]+)\/?$/;

/** Las dos pantallas tienen el saludo y las solapas: el encabezado no se mueve. */
export function staysUnderMainHeader(from: string, to: string | null): boolean {
  return to !== null && MAIN.test(from) && MAIN.test(to);
}

/** `to` es null si se vuelve a una pantalla desconocida. */
export function navKind(from: string, to: string | null, direction: NavDirection): NavKind {
  const toTab = to !== null && TAB_ROOT.test(to);
  if (TAB_ROOT.test(from) && toTab) return "tab";
  if (isAddPath(from) && (direction === "back" || toTab)) return "sheet-close";
  if (direction === "back") return "pop";
  if (to !== null && isAddPath(to)) return "sheet-open";
  // La casita, o una solapa desde el detalle de una tarjeta.
  return toTab ? "pop" : "push";
}
