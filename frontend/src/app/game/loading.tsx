import { INSTANT_LOADING } from '@/lib/feature-flags';

export default function Loading() {
  if (INSTANT_LOADING) {
    return <div className="min-h-screen bg-gray-50 dark:bg-[#141414] p-4 pb-20" />;
  }

  return (
    <div className="min-h-screen bg-gray-50 p-4 pb-20">
      <div className="animate-pulse">
        <div className="h-8 bg-gray-200 dark:bg-gray-700 rounded-lg w-48 mb-6" />
      </div>
      {/* Input cards */}
      <div className="animate-pulse space-y-4">
        <div className="h-32 bg-gray-200 dark:bg-gray-700 rounded-xl" />
        <div className="h-32 bg-gray-200 dark:bg-gray-700 rounded-xl" />
        <div className="h-24 bg-gray-200 dark:bg-gray-700 rounded-xl" />
      </div>
    </div>
  );
}
