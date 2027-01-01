import { Skeleton } from "@/components/ui/skeleton";
import { TitleHeaderSkeleton } from "@/components/shared/skeletons";

export default function Loading() {
  return (
    <div className="space-y-3">
      <TitleHeaderSkeleton />
      <Skeleton className="h-12 w-full rounded-[14px]" />
      <Skeleton className="h-[440px] w-full rounded-[20px]" />
      <Skeleton className="h-36 w-full rounded-[20px]" />
    </div>
  );
}
