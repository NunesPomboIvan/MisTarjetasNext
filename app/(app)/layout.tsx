import { BottomNav } from "@/components/shared/bottom-nav";
import { AuthGate } from "@/components/shared/auth-gate";
import { NavigationBlockerProvider } from "@/components/shared/navigation-blocker";
import { NavStackProvider } from "@/components/shared/nav-stack";

// El cliente de Supabase usa un user_id fijo (sin cookies), así que Next no
// detecta APIs dinámicas y prerenderizaría estas páginas en build time. Eso
// congela los datos y, peor, calcula "días para vencer/cerrar" con la fecha
// del build. Forzamos render dinámico para que siempre use datos y fecha
// actuales en cada request.
export const dynamic = "force-dynamic";

export default function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <AuthGate>
      <NavigationBlockerProvider>
        <NavStackProvider>
          <div className="flex min-h-full flex-col bg-background">
            {/* Padding inferior = lo que tapa la barra flotante (medido en
                BottomNav, con el "+" y el safe area) + el fundido de su borde
                + un margen: la última fila queda visible y se puede tocar. */}
            <main className="flex flex-1 flex-col pb-[calc(var(--bottom-nav-space,calc(7rem+env(safe-area-inset-bottom)))+1.75rem)]">
              <div className="mx-auto flex w-full max-w-lg flex-1 flex-col px-4 pt-6 pb-2">{children}</div>
            </main>

            <BottomNav />
          </div>
        </NavStackProvider>
      </NavigationBlockerProvider>
    </AuthGate>
  );
}
