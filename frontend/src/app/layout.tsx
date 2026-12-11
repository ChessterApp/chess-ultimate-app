import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { ClerkProvider } from '@clerk/nextjs'
import { getLocale, getMessages, getTimeZone } from 'next-intl/server';
import "./globals.css";
import "../styles/chess-animations.css";
import ClientShell from "@/components/ClientShell";
import LocaleProvider from "@/components/LocaleProvider";
import ServiceWorkerRegistration from "@/components/ServiceWorkerRegistration";
import PrefetchManager from "@/components/PrefetchManager";
import PostHogIdentify from "@/components/analytics/PostHogIdentify";
import PostHogRouteRecording from "@/components/analytics/PostHogRouteRecording";
import LocalStorageMigration from "@/components/LocalStorageMigration";
import { PowerSyncProvider } from "@/lib/powersync/PowerSyncProvider";
import { OrganizationProvider } from "@/contexts/OrganizationContext";
import BrandingInjector from "@/components/BrandingInjector";
import ImpersonationBanner from "@/components/super-admin/ImpersonationBanner";
import { buildMetadata } from "@/lib/org-metadata";
import { loadOrgFromHeaders } from "@/lib/org-from-headers";
import { buildClerkLocalization } from "@/lib/clerk-localization";
import { resolveMembershipContext } from "@/lib/access-membership";
import { MembershipProvider } from "@/components/providers/MembershipProvider";
import MembershipGate from "@/components/access/MembershipGate";
import { BRAND_HEX } from "@/theme/brand";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin", "cyrillic"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin", "cyrillic"],
});

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export async function generateMetadata(): Promise<Metadata> {
  const org = await loadOrgFromHeaders();
  return buildMetadata(org);
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  const locale = await getLocale();
  const messages = await getMessages();
  const timeZone = await getTimeZone();

  const org = await loadOrgFromHeaders();
  const clerkLocalization = buildClerkLocalization(locale, org?.name || 'Chesster');

  // Resolve the signed-in user's membership so restricted (frozen/expired)
  // members see the paused screen everywhere (MembershipGate). Best-effort: null → full access.
  // The personal-subscription override lifts the restriction for self-payers.
  const { state: membershipState, personalSubActive } =
    await resolveMembershipContext();

  return (
    <ClerkProvider localization={clerkLocalization}>
      <html lang={locale} suppressHydrationWarning>
        <head>
          <link rel="preconnect" href="https://clerk.chesster.io" />
          <link rel="preconnect" href="https://accounts.clerk.services" />
          <link rel="dns-prefetch" href="https://clerk.chesster.io" />
          <link rel="manifest" href="/manifest.webmanifest" />
          <meta name="theme-color" content={org?.primaryColor || BRAND_HEX[600]} />
          <meta name="mobile-web-app-capable" content="yes" />
          <meta name="apple-mobile-web-app-status-bar-style" content="default" />
          {org && org.customCss ? (
            <style dangerouslySetInnerHTML={{ __html: org.customCss }} />
          ) : null}
        </head>
        <body className={`${geistSans.variable} ${geistMono.variable} antialiased`} suppressHydrationWarning>
          <PostHogIdentify />
          <PostHogRouteRecording />
          <OrganizationProvider org={org}>
            <BrandingInjector />
            <ImpersonationBanner />
            <LocaleProvider serverLocale={locale} serverMessages={messages} timeZone={timeZone}>
              <PowerSyncProvider>
                <LocalStorageMigration />
                <ServiceWorkerRegistration />
                <PrefetchManager />
                <MembershipProvider
                  state={membershipState}
                  personalSubActive={personalSubActive}
                >
                  <MembershipGate>
                    <ClientShell>
                      {children}
                    </ClientShell>
                  </MembershipGate>
                </MembershipProvider>
              </PowerSyncProvider>
            </LocaleProvider>
          </OrganizationProvider>
        </body>
      </html>
    </ClerkProvider>
  )
}
