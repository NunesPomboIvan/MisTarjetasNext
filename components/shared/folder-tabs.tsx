"use client";

import { useEffect } from "react";
import type * as React from "react";
import { FOLDER_BAND, FOLDER_BAND_COLOR, FOLDER_BAND_STYLE } from "@/components/shared/folder-band";
import { cn } from "@/lib/utils";

interface FolderTabsProps<T extends string> {
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  "aria-label": string;
  /** A la derecha de las solapas (ej. cerrar). */
  trailing?: React.ReactNode;
}

/** Radio de las curvas (px): esquinas de la solapa, del panel y sus encastres. */
const R = 20;

export function useFolderBandThemeColor() {
  // Barra de estado del mismo azul donde se usa theme-color (Android y iOS
  // anteriores al 26). En iOS 26 sale del fondo de la página: globals.css.
  useEffect(() => {
    const metas = [...document.querySelectorAll<HTMLMetaElement>("meta[name=theme-color]")];
    const previous = metas.map((m) => m.content);
    metas.forEach((m) => (m.content = FOLDER_BAND_COLOR));
    return () => metas.forEach((m, i) => (m.content = previous[i]));
  }, []);
}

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
  trailing,
}: FolderTabsProps<T>) {
  const firstActive = options[0]?.value === value;

  useFolderBandThemeColor();

  return (
    <div className={FOLDER_BAND} style={FOLDER_BAND_STYLE}>
      <div className="flex items-center">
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
                "relative h-12 whitespace-nowrap px-4 text-[15px] max-[389px]:px-3 max-[350px]:px-2 max-[350px]:text-[13px] outline-none [-webkit-tap-highlight-color:transparent] touch-manipulation focus-visible:underline",
                active
                  ? "rounded-t-[20px] bg-background font-bold text-foreground"
                  : "font-medium text-white/85 hover:text-white"
              )}
            >
              {opt.label}
              {active && i > 0 && <FolderNotch side="left" />}
              {active && <FolderNotch side="right" />}
            </button>
          );
        })}
      </div>
      {trailing && <div className="ml-auto pr-2">{trailing}</div>}
      </div>
      <FolderPanelEdge squareLeft={firstActive} />
    </div>
  );
}

/**
 * Borde de arriba del panel. La solapa pegada a un costado sigue derecho por
 * ese lado, sin esquina.
 */
export function FolderPanelEdge({
  squareLeft = false,
  squareRight = false,
}: {
  squareLeft?: boolean;
  squareRight?: boolean;
}) {
  return (
    <div
      aria-hidden
      className="-mb-px h-[21px] bg-background shadow-[0_1px_0_var(--background)]"
      style={{ borderTopLeftRadius: squareLeft ? 0 : R, borderTopRightRadius: squareRight ? 0 : R }}
    />
  );
}

/**
 * Curva hacia afuera al pie de la solapa activa. Se superpone 1px con la
 * solapa y con el panel para que no se note el escalón donde se unen.
 */
export function FolderNotch({ side }: { side: "left" | "right" }) {
  return (
    <span
      aria-hidden
      className="pointer-events-none absolute -bottom-px"
      style={{
        [side]: -R,
        width: R + 1,
        height: R + 1,
        background: `radial-gradient(circle at ${side === "left" ? "0" : "100%"} 0, transparent ${R - 0.2}px, var(--background) ${R + 0.2}px)`,
      }}
    />
  );
}
