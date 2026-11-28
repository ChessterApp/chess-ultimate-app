import { requireAccess } from '@/lib/require-access';
import SuspendedGuard from '@/components/access/SuspendedGuard';
import Loading from './loading';

export default function EditorLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <SuspendedGuard guard={requireAccess('/editor')} fallback={<Loading />}>
      {children}
    </SuspendedGuard>
  );
}
