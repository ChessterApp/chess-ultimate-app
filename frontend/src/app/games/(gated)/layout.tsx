import { requireAccess } from '@/lib/require-access';
import SuspendedGuard from '@/components/access/SuspendedGuard';
import Loading from '../loading';

export default function GamesLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <SuspendedGuard guard={requireAccess('/games')} fallback={<Loading />}>
      {children}
    </SuspendedGuard>
  );
}
