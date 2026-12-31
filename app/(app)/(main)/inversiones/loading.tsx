import { Skeleton } from "@/components/ui/skeleton";
import { LoadingBar } from "@/components/shared/skeletons";

export default function Loading() {
  return (
    <div className="space-y-5">
      <LoadingBar />
      <Skeleton className="h-48 w-full rounded-[24px]" />
      <div className="space-y-2">
        <Skeleton className="h-3.5 w-32" />
        <Skeleton className="h-56 w-full rounded-[24px]" />
      </div>
    </div>
  );
}
