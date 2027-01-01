import { Settings, User } from "lucide-react";
import { GuardedLink } from "./guarded-link";

/**
 * Inicial y nombre del titular activo, a la izquierda de la franja azul: abre
 * Cuenta. La ruedita va como insignia del círculo. El cambio de titular está
 * arriba de todo en Cuenta (`TitularSwitcher`).
 */
export function AccountButton({ name }: { name: string }) {
  return (
    <GuardedLink
      href="/more"
      prefetch
      aria-label={name ? `Cuenta de ${name}` : "Cuenta"}
      // Alto fijo de 40 px: FOLDER_BAND_MAIN_STYLE lo descuenta al scrollear.
      // El after agranda el área táctil a 44 px.
      className="relative flex h-10 min-w-0 items-center gap-2.5 text-white transition-transform after:absolute after:-inset-y-0.5 after:inset-x-0 active:scale-[0.98]"
    >
      <span className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white text-[15px] font-bold text-[#2360BD]">
        {name ? name.charAt(0).toUpperCase() : <User className="h-5 w-5" />}
        <span className="absolute -right-1 -bottom-1 flex h-[18px] w-[18px] items-center justify-center rounded-full border-2 border-[#2360BD] bg-[#173F7D] text-white">
          <Settings className="h-2.5 w-2.5" strokeWidth={2.6} />
        </span>
      </span>
      <span className="flex min-w-0 flex-col">
        {name && (
          <span className="truncate font-display text-[15px] leading-[18px] font-bold tracking-tight">
            {name}
          </span>
        )}
        <span className={name ? "text-[12px] leading-[15px] text-white/85" : "text-[15px] font-bold"}>
          Cuenta
        </span>
      </span>
    </GuardedLink>
  );
}
