/** Pantallas de alta de consumo / préstamo / gasto (`AddFlow`). */
export function isAddPath(path: string): boolean {
  return /^\/(nuevo|expenses\/new|prestamos\/new)\/?$/.test(path);
}

/** Pantallas de alta o edición: ahí "volver" va sin el acceso a Inicio. */
export function isFormPath(path: string): boolean {
  return isAddPath(path) || /\/(new|edit)\/?$/.test(path);
}
