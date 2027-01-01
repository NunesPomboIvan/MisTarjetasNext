/** Azul de la franja. El mismo valor está en globals.css (.folder-band). */
export const FOLDER_BAND_COLOR = "#2360BD";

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

/**
 * Franja de las pantallas principales: titular + solapas. El titular (40 px) más
 * su margen se va al scrollear y quedan fijas las solapas.
 */
export const FOLDER_BAND_MAIN = "folder-band sticky z-20 -mx-4 mb-1";
export const FOLDER_BAND_MAIN_STYLE = {
  ...FOLDER_BAND_STYLE,
  top: "calc(-0.875rem - 40px - 0.25rem)",
};
