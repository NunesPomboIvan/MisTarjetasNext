import { Skeleton } from "@/components/ui/skeleton";
import { LoadingBar } from "@/components/shared/skeletons";

export default function Loading() {
  return (
    <div className="space-y-5">
      <LoadingBar />
      <Skeleton className="h-32 w-full rounded-[20px]" />
      <div className="space-y-2">
        <Skeleton className="h-3.5 w-32" />
        <Skeleton className="h-40 w-full rounded-[20px]" />
      </div>
    </div>
  );
}
