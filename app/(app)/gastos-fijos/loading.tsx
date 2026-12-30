import { Skeleton } from "@/components/ui/skeleton";
import { BackHeaderSkeleton } from "@/components/shared/skeletons";

export default function Loading() {
  return (
    <div className="space-y-5">
      <BackHeaderSkeleton />
      <Skeleton className="h-28 w-full rounded-[20px]" />
      <Skeleton className="h-48 w-full rounded-[20px]" />
    </div>
  );
}
