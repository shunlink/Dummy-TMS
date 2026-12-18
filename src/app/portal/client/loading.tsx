import PortalPage from "@/components/portal/portal-page";
import { Skeleton } from "@/components/ui/skeleton";

export default function ClientPortalLoading() {
  return (
    <PortalPage>
      {/* Hero Banner Skeleton */}
      <Skeleton className="h-[170px] w-full rounded-2xl" />

      {/* Promo Banner Skeleton */}
      <Skeleton className="h-[60px] w-full rounded-xl mt-4" />

      {/* KPI Cards Skeleton */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 mt-6">
        {[...Array(4)].map((_, i) => (
          <div key={i} className="bg-white rounded-2xl border border-gray-200/80 p-5 flex items-center justify-between">
            <div className="flex items-center gap-3.5">
              <Skeleton className="h-11 w-11 rounded-xl" />
              <div className="space-y-2">
                <Skeleton className="h-3 w-24" />
                <Skeleton className="h-6 w-16" />
              </div>
            </div>
            <Skeleton className="h-4 w-4 rounded-full" />
          </div>
        ))}
      </div>

      {/* Main Grid Skeleton */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 mt-6">
        {/* Left Column */}
        <div className="lg:col-span-8 space-y-6">
          {/* Recent Shipments Skeleton */}
          <div className="bg-white rounded-2xl border border-gray-200/80 p-5 sm:p-6">
            <div className="flex items-center justify-between mb-6">
              <div className="space-y-2">
                <Skeleton className="h-5 w-40" />
                <Skeleton className="h-3 w-48" />
              </div>
              <Skeleton className="h-4 w-16" />
            </div>
            <div className="space-y-4">
              <Skeleton className="h-8 w-full" />
              {[...Array(3)].map((_, i) => (
                <Skeleton key={i} className="h-12 w-full" />
              ))}
            </div>
          </div>

          {/* Bottom Split Row Skeleton */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
            <div className="md:col-span-7 bg-white rounded-2xl border border-gray-200/80 p-5">
              <div className="space-y-2 mb-6">
                <Skeleton className="h-5 w-32" />
                <Skeleton className="h-3 w-48" />
              </div>
              <div className="space-y-4">
                {[...Array(3)].map((_, i) => (
                  <div key={i} className="flex gap-3">
                    <Skeleton className="h-2 w-2 rounded-full mt-1.5 shrink-0" />
                    <div className="flex-1 space-y-2">
                      <Skeleton className="h-4 w-3/4" />
                      <Skeleton className="h-3 w-1/2" />
                    </div>
                  </div>
                ))}
              </div>
            </div>
            <div className="md:col-span-5 bg-white rounded-2xl border border-gray-200/80 p-5 flex flex-col justify-between">
              <div className="space-y-2">
                <Skeleton className="h-5 w-32" />
                <Skeleton className="h-3 w-48" />
                <Skeleton className="h-8 w-32 mt-4" />
              </div>
              <div className="flex justify-end mt-4">
                <Skeleton className="h-16 w-16 rounded-2xl" />
              </div>
            </div>
          </div>
        </div>

        {/* Right Column */}
        <div className="lg:col-span-4 space-y-4">
          <div className="bg-white rounded-2xl border border-gray-200/80 p-5 sm:p-6">
            <div className="space-y-2 mb-6">
              <Skeleton className="h-5 w-32" />
              <Skeleton className="h-3 w-48" />
            </div>
            <div className="space-y-3.5">
              {[...Array(2)].map((_, i) => (
                <div key={i} className="p-4 rounded-xl border border-gray-100 flex items-center justify-between">
                  <div className="flex items-center gap-3.5">
                    <Skeleton className="h-10 w-10 rounded-full" />
                    <div className="space-y-2">
                      <Skeleton className="h-4 w-32" />
                      <Skeleton className="h-3 w-40" />
                    </div>
                  </div>
                  <Skeleton className="h-4 w-4 rounded-full" />
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </PortalPage>
  );
}