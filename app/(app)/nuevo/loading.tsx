import { Skeleton } from "@/components/ui/skeleton";
import { FormSkeleton, LoadingBar } from "@/components/shared/skeletons";
import { FOLDER_BAND, FOLDER_BAND_STYLE } from "@/components/shared/folder-band";

export default function Loading() {
  return (
    <div className="space-y-5">
      {/* Franja de las solapas Tarjeta de crédito | Préstamo | Gasto */}
      <div className={FOLDER_BAND} style={FOLDER_BAND_STYLE}>
        <div className="h-12" />
        <div className="-mb-px h-[21px] rounded-t-[20px] bg-background shadow-[0_1px_0_var(--background)]" />
      </div>
      <LoadingBar />
      {/* Hero monto */}
      <div className="space-y-3 py-4 text-center">
        <Skeleton className="mx-auto h-3 w-16" />
        <Skeleton className="mx-auto h-12 w-48" />
      </div>
      <FormSkeleton fields={4} />
    </div>
  );
}
