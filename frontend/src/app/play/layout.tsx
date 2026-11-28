import { requireAccess } from '@/lib/require-access';
import SuspendedGuard from '@/components/access/SuspendedGuard';
import Loading from './loading';

export default function PlayLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <SuspendedGuard guard={requireAccess('/play')} fallback={<Loading />}>
      {children}
    </SuspendedGuard>
  );
}
