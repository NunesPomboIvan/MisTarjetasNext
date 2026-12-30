"use client";

import { useEffect } from "react";
import { FOLDER_BAND, FOLDER_BAND_COLOR, FOLDER_BAND_STYLE } from "@/components/shared/folder-band";
import { cn } from "@/lib/utils";

interface FolderTabsProps<T extends string> {
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  "aria-label": string;
}

/** Radio de las curvas (px): esquinas de la solapa, del panel y sus encastres. */
const R = 20;

/**
 * Encabezado con solapas tipo carpeta: la activa se une al contenido de abajo
 * con curvas, las demás quedan como texto sobre la franja azul. Va primero en
 * la pantalla; lo que sigue se apoya en el fondo de la app.
 */
export function FolderTabs<T extends string>({
  options,
  value,
  onChange,
  "aria-label": ariaLabel,
}: FolderTabsProps<T>) {
  const firstActive = options[0]?.value === value;

  // Barra de estado del mismo azul donde se usa theme-color (Android y iOS
  // anteriores al 26). En iOS 26 sale del fondo de la página: globals.css.
  useEffect(() => {
    const metas = [...document.querySelectorAll<HTMLMetaElement>("meta[name=theme-color]")];
    const previous = metas.map((m) => m.content);
    metas.forEach((m) => (m.content = FOLDER_BAND_COLOR));
    return () => metas.forEach((m, i) => (m.content = previous[i]));
  }, []);

  return (
    <div className={FOLDER_BAND} style={FOLDER_BAND_STYLE}>
      <div role="tablist" aria-label={ariaLabel} className="flex">
        {options.map((opt, i) => {
          const active = opt.value === value;
          return (
            <button
              key={opt.value}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onChange(opt.value)}
              className={cn(
                "relative h-12 whitespace-nowrap px-4 text-[15px] max-[350px]:px-2.5 max-[350px]:text-[13px] outline-none transition-colors focus-visible:underline",
                active
                  ? "rounded-t-[20px] bg-background font-bold text-foreground"
                  : "font-medium text-white/85 hover:text-white"
              )}
            >
              {opt.label}
              {active && i > 0 && <Notch side="left" />}
              {active && <Notch side="right" />}
            </button>
          );
        })}
      </div>
      {/* Borde de arriba del panel. La primera solapa sigue derecho al lado
          izquierdo, sin esquina. */}
      <div
        aria-hidden
        className="-mb-px h-[21px] bg-background shadow-[0_1px_0_var(--background)]"
        style={{ borderTopRightRadius: R, borderTopLeftRadius: firstActive ? 0 : R }}
      />
    </div>
  );
}

/** Curva hacia afuera al pie de la solapa activa. */
function Notch({ side }: { side: "left" | "right" }) {
  return (
    <span
      aria-hidden
      className="pointer-events-none absolute bottom-0"
      style={{
        [side]: -R,
        width: R,
        height: R,
        background: `radial-gradient(circle at ${side === "left" ? "0" : "100%"} 0, transparent ${R - 0.5}px, var(--background) ${R}px)`,
      }}
    />
  );
}
