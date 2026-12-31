import { Settings } from "lucide-react";
import { GuardedLink } from "./guarded-link";

/** Ruedita junto al "+", en todas las pantallas principales: abre Cuenta. */
export function AccountButton() {
  return (
    <GuardedLink
      href="/more"
      prefetch
      aria-label="Cuenta"
      title="Cuenta"
      className="relative flex h-9 w-9 items-center justify-center rounded-full text-white/85 transition-colors after:absolute after:-inset-1 hover:bg-white/15 hover:text-white"
    >
      <Settings className="h-5 w-5" />
    </GuardedLink>
  );
}
