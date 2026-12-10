'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect } from 'react';
import { useTranslations } from 'next-intl';
import { BookOpen, Building2, ChartLine, CreditCard, Gamepad2, Globe, Handshake, LayoutDashboard, Mail, Settings, Trophy, Users, type LucideIcon } from 'lucide-react';
import { useBranding } from '@/contexts/OrganizationContext';
import LanguageSwitcher from '@/components/LanguageSwitcher';

type MemberRole = 'owner' | 'admin' | 'teacher' | 'student';

interface NavItem {
  href: string;
  labelKey: string;
  icon: LucideIcon;
  roles: MemberRole[];
}

const NAV_ITEMS: NavItem[] = [
  { href: '/admin/dashboard', labelKey: 'dashboard', icon: LayoutDashboard, roles: ['owner', 'admin', 'teacher'] },
  { href: '/admin/students', labelKey: 'students', icon: Users, roles: ['owner', 'admin', 'teacher'] },
  { href: '/admin/courses', labelKey: 'courses', icon: BookOpen, roles: ['owner', 'admin'] },
  { href: '/admin/settings', labelKey: 'settings', icon: Settings, roles: ['owner', 'admin'] },
  { href: '/admin/settings/domain', labelKey: 'domain', icon: Globe, roles: ['owner', 'admin'] },
  { href: '/admin/settings/sender-domain', labelKey: 'senderDomain', icon: Mail, roles: ['owner', 'admin'] },
  { href: '/admin/settings/team', labelKey: 'team', icon: Handshake, roles: ['owner'] },
  { href: '/admin/settings/branches', labelKey: 'branches', icon: Building2, roles: ['owner', 'admin'] },
  { href: '/admin/analytics', labelKey: 'analytics', icon: ChartLine, roles: ['owner', 'admin', 'teacher'] },
  { href: '/admin/billing', labelKey: 'billing', icon: CreditCard, roles: ['owner'] },
  { href: '/admin/tournaments', labelKey: 'tournaments', icon: Trophy, roles: ['owner', 'admin'] },
  { href: '/admin/gamification', labelKey: 'gamification', icon: Gamepad2, roles: ['owner', 'admin'] },
];

interface AdminSidebarProps {
  currentRole: MemberRole;
  mobileOpen?: boolean;
  onClose?: () => void;
}

export default function AdminSidebar({ currentRole, mobileOpen = false, onClose }: AdminSidebarProps) {
  const pathname = usePathname();
  const branding = useBranding();
  const t = useTranslations('adminNav');

  const visibleItems = NAV_ITEMS.filter(item => item.roles.includes(currentRole));

  useEffect(() => {
    if (!mobileOpen || typeof document === 'undefined') return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [mobileOpen]);

  const navBody = (
    <>
      <div className="flex items-center gap-3 px-6 py-5 border-b border-gray-200 dark:border-gray-700">
        {branding.logoMarkUrl || branding.logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={branding.logoMarkUrl || branding.logoUrl || ''} alt={branding.name} className="h-8 w-8 rounded object-contain" />
        ) : (
          <div
            className="h-8 w-8 rounded flex items-center justify-center text-white font-bold text-sm"
            style={{ backgroundColor: 'var(--brand-primary)' }}
          >
            {branding.name.charAt(0)}
          </div>
        )}
        <div className="flex flex-col min-w-0">
          <span className="text-sm font-semibold text-gray-900 dark:text-gray-100 truncate">
            {branding.name}
          </span>
          <span className="text-xs text-gray-500 dark:text-gray-400">{t('panelSubtitle')}</span>
        </div>
      </div>

      <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
        {visibleItems.map(item => {
          const isActive = pathname === item.href || pathname?.startsWith(item.href + '/');
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={onClose}
              className={`flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
                isActive
                  ? 'bg-purple-50 dark:bg-purple-900/20 text-purple-700 dark:text-purple-300'
                  : 'text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700'
              }`}
              style={isActive ? { color: 'var(--brand-primary)' } : undefined}
            >
              <item.icon className="h-4 w-4" aria-hidden />
              <span>{t(item.labelKey)}</span>
            </Link>
          );
        })}

        <div className="pt-3 mt-3 border-t border-gray-200 dark:border-gray-700 space-y-1">
          <LanguageSwitcher variant="minimal" />
          <Link
            href="/dashboard"
            onClick={onClose}
            className="flex items-center gap-3 px-3 py-2 rounded-lg text-sm text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors"
          >
            <span className="text-base">←</span>
            <span>{t('backToApp')}</span>
          </Link>
        </div>
      </nav>
    </>
  );

  return (
    <>
      <aside className="hidden md:flex flex-col w-64 border-r border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800">
        {navBody}
      </aside>

      {mobileOpen && (
        <div
          className="md:hidden fixed inset-0 z-40 bg-black/50"
          onClick={onClose}
          aria-hidden="true"
        />
      )}
      <aside
        className={`md:hidden fixed inset-y-0 left-0 z-50 flex flex-col w-64 max-w-[80vw] border-r border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 shadow-xl transform transition-transform duration-200 ease-in-out ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
        aria-hidden={!mobileOpen}
      >
        {navBody}
      </aside>
    </>
  );
}
