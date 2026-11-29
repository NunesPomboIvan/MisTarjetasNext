import type { ReactNode } from "react";
import { BackButton } from "./back-button";
import { StickyPageHeader } from "./sticky-page-header";

interface SectionHeaderProps {
  title: ReactNode;
  /** Destino de respaldo del botón volver (deep-link / refresh). */
  backHref?: string;
  /** Contenido extra junto al título (contador, subtítulo, etc.). */
  children?: ReactNode;
  /** Slot opcional a la derecha (acciones). */
  right?: ReactNode;
}

/**
 * Encabezado de las secciones de primer nivel que se abren desde Cuenta
 * (Tarjetas, Vencimientos, Cierres, Préstamos, Estadísticas, Ajustes…):
 * flecha de volver sólo ícono + título grande alineado a la izquierda.
 * Las sub-pantallas (detalle, edición) usan el título chico centrado.
 */
export function SectionHeader({ title, backHref = "/more", children, right }: SectionHeaderProps) {
  return (
    <StickyPageHeader>
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <BackButton href={backHref} iconOnly />
          <h1 className="truncate font-display text-[24px] font-bold tracking-tight text-foreground">
            {title}
          </h1>
          {children}
        </div>
        {right}
      </div>
    </StickyPageHeader>
  );
}
