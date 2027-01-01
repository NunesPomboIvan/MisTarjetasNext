import { Settings, User } from "lucide-react";
import { GuardedLink } from "./guarded-link";

/**
 * Inicial del titular activo, a la izquierda de la franja azul: abre Cuenta. La
 * ruedita va como insignia del círculo. El cambio de titular está arriba de
 * todo en Cuenta (`TitularSwitcher`).
 */
export function AccountButton({ name }: { name: string }) {
  return (
    <GuardedLink
      href="/more"
      prefetch
      aria-label={name ? `Cuenta de ${name}` : "Cuenta"}
      // El aro (azul de la franja + blanco) es el mismo que el del "+". El after
      // agranda el área táctil a 44 px.
      className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white text-[15px] font-bold text-[#2360BD] shadow-[0_0_0_2.5px_#2360BD,0_0_0_4px_rgba(255,255,255,0.6)] transition-transform after:absolute after:-inset-1 active:scale-95"
    >
      {name ? name.charAt(0).toUpperCase() : <User className="h-5 w-5" />}
      <span className="absolute -right-1.5 -bottom-1.5 flex h-[18px] w-[18px] items-center justify-center rounded-full border-2 border-[#2360BD] bg-[#173F7D] text-white">
        <Settings className="h-2.5 w-2.5" strokeWidth={2.6} />
      </span>
    </GuardedLink>
  );
}
