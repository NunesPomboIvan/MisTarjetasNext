import { MainTabs } from "@/components/shared/main-tabs";
import { AccountButton } from "@/components/shared/account-button";
import { GreetingBar } from "@/components/shared/greeting-bar";
import { FOLDER_BAND_MAIN, FOLDER_BAND_MAIN_STYLE } from "@/components/shared/folder-band";
import { resolveTitulares } from "@/lib/titulares/server";

/**
 * Pantallas principales (Presupuesto, Tarjetas, Vencimientos, Inversiones) y las
 * que se abren desde ellas sin encabezado propio (detalle de tarjeta y
 * períodos): saludo + solapas arriba. Al ser un layout, el encabezado no se
 * vuelve a cargar al cambiar de solapa.
 */
export default async function MainLayout({ children }: { children: React.ReactNode }) {
  const { titulares, activeId, active } = await resolveTitulares();

  return (
    <>
      {/* Tapa la barra de estado: al scrollear el saludo se va por detrás y
          quedan fijas sólo las solapas. */}
      <div
        aria-hidden
        className="main-status fixed inset-x-0 top-0 z-30 mx-auto h-[env(safe-area-inset-top)] w-full max-w-lg bg-[#2360BD]"
      />
      <div className={`main-band ${FOLDER_BAND_MAIN}`} style={FOLDER_BAND_MAIN_STYLE}>
        <div className="px-4 pb-2">
          <GreetingBar
            titulares={titulares}
            activeId={activeId}
            activeName={active?.name}
            actions={<AccountButton />}
          />
        </div>
        <MainTabs />
      </div>
      <div className="flex flex-1 flex-col">{children}</div>
    </>
  );
}
