import { cn } from "@/lib/utils";

/**
 * Logo de Finunia: la F con la moneda. Es el mismo dibujo que los íconos de la
 * app (public/ y app/): si cambia, regenerarlos con este SVG.
 */
export function BrandMark({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={cn("inline-block h-16 w-16 overflow-hidden rounded-[22.5%]", className)}
      style={{
        background: "linear-gradient(135deg, #3B82F6, #1D4FB0)",
        boxShadow: "0 12px 32px rgba(35, 96, 189, 0.35)",
      }}
    >
      <svg viewBox="0 0 512 512" fill="none" className="h-full w-full">
        <g stroke="#fff" strokeWidth="58" strokeLinecap="round" strokeLinejoin="round">
          <path d="M176 388V204C176 158 206 128 252 128H362" />
          <path d="M176 262H282" />
        </g>
        <circle cx="356" cy="262" r="35" fill="#FFD84D" />
      </svg>
    </span>
  );
}
