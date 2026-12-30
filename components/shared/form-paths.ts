/** Pantallas de alta de consumo / préstamo / gasto (`AddFlow`). */
export function isAddPath(path: string): boolean {
  return /^\/(nuevo|expenses\/new|prestamos\/new)\/?$/.test(path);
}

/** Pantallas de alta o edición: ahí no va el "+" flotante. */
export function isFormPath(path: string): boolean {
  return isAddPath(path) || /\/(new|edit)\/?$/.test(path);
}
