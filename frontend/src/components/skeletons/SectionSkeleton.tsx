import { INSTANT_LOADING } from '@/lib/feature-flags';

export type SectionSkeletonVariant = 'list' | 'grid' | 'board';

const BLOCK = 'bg-gray-200 dark:bg-gray-700';

/**
 * Content-area loading state for a section's `loading.tsx` (the app shell stays
 * mounted around it). Same look as `learn/loading.tsx`: a minimal stable
 * placeholder when instant loading is on, a pulse skeleton otherwise.
 */
export default function SectionSkeleton({ variant = 'list' }: { variant?: SectionSkeletonVariant }) {
  if (INSTANT_LOADING) {
    return <div data-testid="section-skeleton" className="min-h-screen bg-gradient-to-b from-purple-50 to-white dark:from-[#141414] dark:to-[#141414] p-4 pb-20" />;
  }

  return (
    <div data-testid="section-skeleton" className="min-h-screen bg-gradient-to-b from-purple-50 to-white dark:from-[#141414] dark:to-[#141414] p-4 pb-20">
      {variant === 'board' ? (
        <div className="animate-pulse flex flex-col lg:flex-row items-center lg:items-start gap-4">
          <div className={`aspect-square w-full max-w-[480px] ${BLOCK} rounded-xl`} />
          <div className="w-full max-w-[480px] space-y-3">
            <div className={`h-6 ${BLOCK} rounded w-40`} />
            <div className={`h-12 ${BLOCK} rounded-xl`} />
            <div className={`h-32 ${BLOCK} rounded-xl`} />
          </div>
        </div>
      ) : (
        <>
          <div className="animate-pulse">
            <div className={`h-8 ${BLOCK} rounded-lg w-48 mb-2`} />
            <div className={`h-4 ${BLOCK} rounded w-64 mb-6`} />
          </div>
          {variant === 'grid' ? (
            <div className="animate-pulse grid grid-cols-2 md:grid-cols-3 gap-4">
              {Array.from({ length: 6 }, (_, i) => (
                <div key={i} className={`h-36 ${BLOCK} rounded-xl`} />
              ))}
            </div>
          ) : (
            <div className="animate-pulse space-y-4">
              {Array.from({ length: 4 }, (_, i) => (
                <div key={i} className={`h-24 ${BLOCK} rounded-xl`} />
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
