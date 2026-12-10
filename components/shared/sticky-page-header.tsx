import { cn } from "@/lib/utils";

interface StickyPageHeaderProps {
  children: React.ReactNode;
  className?: string;
}

/**
 * Header sticky para pantallas con scroll. Se pega al top del body
 * scrolleable con fondo sólido (el de la pantalla): el contenido pasa por
 * debajo sin verse encimado detrás del título. Sólo por debajo del borde
 * inferior hay un fundido corto para que no se corte seco. Compensa el `pt-6 px-4` del wrapper
 * de app/(app)/layout (y el safe-area-inset-top del body) con márgenes
 * negativos y aporta su propio padding: así, en reposo queda en el mismo
 * lugar, pero al scrollear cubre también la zona de la status bar/notch en
 * vez de dejar que el contenido se vea por detrás.
 */
export function StickyPageHeader({ children, className }: StickyPageHeaderProps) {
  return (
    <div
      className={cn("sticky top-0 z-20 -mx-4 px-4 pb-3", className)}
      style={{
        paddingTop: "calc(env(safe-area-inset-top) + 1.5rem)",
        marginTop: "calc(-1 * (env(safe-area-inset-top) + 1.5rem))",
      }}
    >
      <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 bg-background" />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-full -z-10 h-4"
        style={{ background: "linear-gradient(to bottom, var(--background), transparent)" }}
      />
      {children}
    </div>
  );
}
