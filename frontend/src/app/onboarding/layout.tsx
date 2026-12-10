import { GameDataProvider } from '@/lib/onboarding/GameDataContext';

export default function OnboardingLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <GameDataProvider>
      <div className="min-h-screen bg-purple-800 safe-area-inset">
        {children}
      </div>
    </GameDataProvider>
  );
}
