import { Skeleton } from "@/components/ui/skeleton";
import { LoadingBar } from "@/components/shared/skeletons";
import { FOLDER_BAND, FOLDER_BAND_STYLE } from "@/components/shared/folder-band";

/**
 * Fallback al abrir la app (y de cualquier ruta de (app) sin su propio
 * loading.tsx): la franja azul con el saludo y las solapas, y el resumen.
 */
export default function Loading() {
  return (
    <div className="space-y-5">
      <div className={FOLDER_BAND} style={FOLDER_BAND_STYLE}>
        <div className="h-24" />
        <div className="-mb-px h-[21px] rounded-t-[20px] bg-background shadow-[0_1px_0_var(--background)]" />
      </div>
      <LoadingBar />
      <Skeleton className="h-32 w-full rounded-[20px]" />
      <div className="space-y-2">
        <Skeleton className="h-3.5 w-32" />
        <Skeleton className="h-40 w-full rounded-[20px]" />
      </div>
    </div>
  );
}
