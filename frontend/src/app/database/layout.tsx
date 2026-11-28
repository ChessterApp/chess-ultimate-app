import { requireAccess } from '@/lib/require-access';
import SuspendedGuard from '@/components/access/SuspendedGuard';
import Loading from './loading';

export default function DatabaseLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <SuspendedGuard guard={requireAccess('/database')} fallback={<Loading />}>
      {children}
    </SuspendedGuard>
  );
}
