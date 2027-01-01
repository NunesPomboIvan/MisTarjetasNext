import { AuthGate } from "@/components/shared/auth-gate";
import { NavigationBlockerProvider } from "@/components/shared/navigation-blocker";
import { DueTodayAlert } from "@/components/home/due-today-alert";
import { NavStackProvider } from "@/components/shared/nav-stack";
import { NavTransitionProvider } from "@/components/shared/nav-transition";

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
        <NavTransitionProvider>
          <NavStackProvider>
            <div className="flex min-h-full flex-col bg-background">
              {/* El safe area de abajo ya lo suma el <body> (globals.css). */}
              <main className="flex flex-1 flex-col pb-4">
                <div className="mx-auto flex w-full max-w-lg flex-1 flex-col px-4 pt-6 pb-2">{children}</div>
              </main>
            </div>
            <DueTodayAlert />
          </NavStackProvider>
        </NavTransitionProvider>
      </NavigationBlockerProvider>
    </AuthGate>
  );
}
