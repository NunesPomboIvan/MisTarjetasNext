/** Azul de la franja. El mismo valor está en globals.css (.folder-band). */
export const FOLDER_BAND_COLOR = "#0055A4";

/**
 * Franja azul de atrás: llega hasta el borde de arriba y queda fija al
 * scrollear. La clase folder-band pinta además la barra de estado del iPhone
 * (ver globals.css).
 */
export const FOLDER_BAND = "folder-band sticky top-0 z-20 -mx-4";
export const FOLDER_BAND_STYLE = {
  marginTop: "calc(-1 * (env(safe-area-inset-top) + 1.5rem))",
  paddingTop: "calc(env(safe-area-inset-top) + 0.875rem)",
};
