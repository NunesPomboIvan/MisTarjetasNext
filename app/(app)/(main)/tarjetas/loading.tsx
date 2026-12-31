import { Skeleton } from "@/components/ui/skeleton";
import { LoadingBar } from "@/components/shared/skeletons";

export default function Loading() {
  return (
    <div className="flex flex-1 flex-col space-y-6">
      <LoadingBar />
      <Skeleton className="h-[186px] w-[86%] rounded-[20px]" />
      <div className="space-y-2">
        <Skeleton className="h-3.5 w-40" />
        <Skeleton className="h-44 w-full rounded-[20px]" />
      </div>
    </div>
  );
}
