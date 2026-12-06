import { requireAccess } from '@/lib/require-access';
import SuspendedGuard from '@/components/access/SuspendedGuard';
import Loading from './loading';

export default function PuzzleLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <SuspendedGuard guard={requireAccess('/puzzle')} fallback={<Loading />}>
      {children}
    </SuspendedGuard>
  );
}
