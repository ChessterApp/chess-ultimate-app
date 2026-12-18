'use client'

import { useUser, useClerk } from '@clerk/nextjs'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useTranslations, useLocale } from 'next-intl'
import { useMemo } from 'react'
import { Avatar } from '@/components/gamification/Avatar'
import { CelebrationController } from '@/components/gamification/CelebrationController'
import { StreakBanner } from '@/components/gamification/StreakBanner'
import { XPDisplay } from '@/components/gamification/XPDisplay'
import SectionSkeleton from '@/components/skeletons/SectionSkeleton'
import { achievementsQuery, gamificationProfileQuery, inventoryQuery } from '@/lib/cache/queries'
import { useQueryDef } from '@/lib/cache/useCachedQuery'
import FamilySection from './FamilySection'
import LanguageRow from './LanguageRow'
import AvatarUpload from './AvatarUpload'
import IdlePrefetch from '@/components/IdlePrefetch'
import { useHydrated } from '@/hooks/useHydrated'
import { ChevronRight, Coins, Crown, Layers, Link2, LogOut, Medal, Palette, Settings, Shield, ShoppingBag, Trophy, User, UserCog } from 'lucide-react'
import { getDisplayName } from '@/lib/displayName'
import type { CEAchievement } from '@/lib/chess-empire-client'
import type { GamificationProfile } from '@/lib/gamification/profile'
import type { ItemRow } from '@/lib/gamification/items'

/** Pick the rank name for the active locale (kz → Kazakh column). */
function rankName(
  rank: NonNullable<GamificationProfile['rank']>,
  locale: string,
): string {
  if (locale === 'ru') return rank.name_ru
  if (locale === 'kz') return rank.name_kk
  return rank.name_en
}

const LINKED_DESTINATIONS = ['/avatar', '/shop', '/legion', '/cup', '/cards'] as const

export default function ProfilePage() {
  const { user, isLoaded } = useUser()
  const { signOut, openUserProfile } = useClerk()
  const hydrated = useHydrated()
  const router = useRouter()
  const t = useTranslations()
  const locale = useLocale()

  const signedIn = isLoaded && !!user
  const { data: profileData, isLoading: loadingProfile } = useQueryDef(
    signedIn ? gamificationProfileQuery<GamificationProfile | null>() : null,
  )
  const profile = profileData ?? null

  // Composited avatar loadout (§9.1) — resolve the equipped item per slot. Only for a
  // linked student: the route 400s on the apex host (no org) and the avatar needs a link.
  const { data: inventory } = useQueryDef(
    profile?.linked === true ? inventoryQuery<{ items: ItemRow[]; loadout: Record<string, string> }>() : null,
  )
  const equipped = useMemo(() => {
    const eq: Partial<Record<string, ItemRow>> = {}
    if (!inventory?.linked) return eq
    const byId = new Map(inventory.data.items.map((it) => [it.id, it]))
    for (const [slot, itemId] of Object.entries(inventory.data.loadout ?? {})) {
      const it = byId.get(itemId)
      if (it) eq[slot] = it
    }
    return eq
  }, [inventory])

  // Achievements strip (§9.1, repaired §3).
  const { data: achievementsData } = useQueryDef(
    signedIn ? achievementsQuery<{ achievements: CEAchievement[] }>() : null,
  )
  const achievements = achievementsData?.achievements ?? []

  const handleSignOut = async () => {
    await signOut()
    router.push('/')
  }

  // The server always renders the skeleton (Clerk isn't loaded there). Hydration
  // must render it too: on a slow load Clerk can be ready before this page
  // hydrates, and switching to the profile then is React #418.
  if (!hydrated || !isLoaded) {
    return <SectionSkeleton variant="list" />
  }

  if (!user) {
    router.push('/sign-in')
    return null
  }

  const linked = profile?.linked === true
  // Same name as the home greeting.
  const displayName = getDisplayName(user, t('common.chessPlayer'))

  return (
    <div className="min-h-screen bg-gray-50 animate-page-enter">
      {/* Rank-up / streak-milestone celebrations (§3, §5.5) */}
      <CelebrationController profile={profile} />
      {/* The linked student's cosmetics/legion pages (not in the main nav). */}
      {linked && <IdlePrefetch hrefs={LINKED_DESTINATIONS} />}

      {/* Profile Header */}
      <div data-ce-s2-hero>
        <div className="max-w-[1080px] mx-auto px-4 pt-2">
          <div className="flex items-center gap-4">
            <AvatarUpload square={linked}>
              {linked ? (
                <Avatar equipped={equipped} photoUrl={user.imageUrl} size={80} className="shrink-0" />
              ) : (
                <div className="w-20 h-20 rounded-full bg-gray-200 flex items-center justify-center overflow-hidden">
                  {user.imageUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={user.imageUrl} alt={displayName} className="w-full h-full object-cover" />
                  ) : (
                    <User className="h-10 w-10 text-gray-400" aria-hidden />
                  )}
                </div>
              )}
            </AvatarUpload>
            <div className="flex-1">
              <h1 className="text-3xl md:text-4xl font-bold tracking-tight text-gray-900">{displayName}</h1>
              <p className="text-gray-500">{user.emailAddresses[0]?.emailAddress}</p>
              {linked && profile && (
                <div className="flex items-center gap-3 mt-2 flex-wrap">
                  <XPDisplay xp={profile.xp} size="sm" />
                  {profile.rank && (
                    <>
                      <span className="text-gray-300">•</span>
                      <span className="text-sm text-gray-600">
                        {t('gamification.rankLabel')}: {rankName(profile.rank, locale)}
                      </span>
                    </>
                  )}
                  <span className="text-gray-300">•</span>
                  <span className="flex items-center gap-1 text-sm text-gray-600">
                    <Coins className="h-4 w-4" aria-hidden />
                    <span>{profile.coins}</span>
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="max-w-[1080px] mx-auto px-4 py-6 space-y-6">
        <LanguageRow />

        {loadingProfile ? (
          <div data-ce-card className="bg-white rounded-2xl shadow-md p-6 text-center text-gray-500">…</div>
        ) : linked && profile ? (
          <>
            {/* Rank + progress */}
            {profile.rank && (
              <div data-ce-card className="bg-white rounded-2xl shadow-md p-6">
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-3">
                    {profile.rank.icon_url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={profile.rank.icon_url} alt="" className="w-9 h-9 object-contain" />
                    ) : (
                      <Crown className="h-8 w-8 text-brand-600" aria-hidden />
                    )}
                    <div>
                      <div className="text-xs uppercase tracking-wide text-gray-400">
                        {t('gamification.rankLabel')}
                      </div>
                      <div className="text-xl font-bold text-gray-900">
                        {rankName(profile.rank, locale)}
                      </div>
                    </div>
                  </div>
                  <XPDisplay xp={profile.xp} size="lg" />
                </div>
                <div className="h-3 w-full rounded-full bg-gray-100 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-brand-600 transition-all"
                    style={{ width: `${profile.rank_progress.pct}%` }}
                  />
                </div>
                <div className="mt-2 text-sm text-gray-500">
                  {profile.rank_progress.next_code
                    ? t('gamification.toNextRank', {
                        xp: Math.max(
                          0,
                          profile.rank_progress.xp_for_next - profile.rank_progress.xp_into_rank,
                        ),
                      })
                    : t('gamification.maxRank')}
                </div>
              </div>
            )}

            {/* Tournament-week streak */}
            <StreakBanner
              streakDays={profile.streak.current_weeks}
              unit="weeks"
              nextMilestone={profile.streak.next_milestone}
            />

            {/* Stats since launch */}
            <div data-ce-card className="bg-white rounded-2xl shadow-md p-6">
              <h2 className="text-lg font-bold text-gray-900 mb-1">{t('profile.yourStats')}</h2>
              <p className="text-xs text-gray-400 mb-4">{t('gamification.sinceLaunch')}</p>
              <div className="grid grid-cols-3 gap-4">
                <div className="bg-brand-50 rounded-xl p-4 text-center">
                  <div className="ce-heading text-3xl font-bold text-brand-600">{profile.stats.tournaments_played}</div>
                  <div className="text-sm text-gray-600">{t('gamification.tournaments')}</div>
                </div>
                <div className="bg-brand-50 rounded-xl p-4 text-center">
                  <div className="ce-heading text-3xl font-bold text-brand-600">{profile.stats.wins_total}</div>
                  <div className="text-sm text-gray-600">{t('gamification.wins')}</div>
                </div>
                <div className="bg-brand-50 rounded-xl p-4 text-center">
                  <div className="ce-heading text-3xl font-bold text-brand-600">{profile.coins}</div>
                  <div className="text-sm text-gray-600">{t('gamification.coins')}</div>
                </div>
              </div>
            </div>

            {/* Cosmetics: customize avatar + shop */}
            <div className="grid grid-cols-2 gap-4">
              <Link
                href="/avatar"
                data-ce-card
                className="bg-white rounded-2xl shadow-md p-6 text-center hover:bg-gray-50 transition-colors"
              >
                <Palette className="h-8 w-8 mx-auto mb-1 text-brand-600" aria-hidden />
                <div className="font-semibold text-gray-900">{t('gamification.shop.customize')}</div>
              </Link>
              <Link
                href="/shop"
                data-ce-card
                className="bg-white rounded-2xl shadow-md p-6 text-center hover:bg-gray-50 transition-colors"
              >
                <ShoppingBag className="h-8 w-8 mx-auto mb-1 text-brand-600" aria-hidden />
                <div className="font-semibold text-gray-900">{t('gamification.shop.title')}</div>
              </Link>
            </div>

            {/* Legion & Cup */}
            <div className="grid grid-cols-2 gap-4">
              <Link
                href="/legion"
                data-ce-card
                className="bg-white rounded-2xl shadow-md p-6 text-center hover:bg-gray-50 transition-colors"
              >
                <div className="mb-1">
                  {profile.legion?.crest_url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={profile.legion.crest_url} alt="" className="w-10 h-10 mx-auto" />
                  ) : (
                    <Shield className="h-8 w-8 mx-auto text-brand-600" aria-hidden />
                  )}
                </div>
                <div className="font-semibold text-gray-900">
                  {profile.legion?.name || t('gamification.legion.title')}
                </div>
              </Link>
              <Link
                href="/cup"
                data-ce-card
                className="bg-white rounded-2xl shadow-md p-6 text-center hover:bg-gray-50 transition-colors"
              >
                <Trophy className="h-8 w-8 mx-auto mb-1 text-brand-600" aria-hidden />
                <div className="font-semibold text-gray-900">{t('gamification.cup.title')}</div>
              </Link>
            </div>

            {/* Pattern-card deck */}
            <Link
              href="/cards"
              data-ce-card
              className="flex items-center gap-3 bg-white rounded-2xl shadow-md p-6 hover:bg-gray-50 transition-colors"
            >
              <Layers className="h-8 w-8 text-brand-600" aria-hidden />
              <div className="flex-1 font-semibold text-gray-900">{t('patternCards.title')}</div>
              <ChevronRight className="h-5 w-5 text-gray-400" aria-hidden />
            </Link>

            {/* Trophy case — «Зал славы» (§7.4) */}
            <div data-ce-card className="bg-white rounded-2xl shadow-md p-6">
              <h2 className="flex items-center gap-2 text-lg font-bold text-gray-900 mb-4">
                <Trophy className="h-5 w-5 text-brand-600" aria-hidden /> {t('gamification.trophies.title')}
              </h2>
              {profile.trophies.length === 0 ? (
                <p className="text-sm text-gray-400">{t('gamification.trophies.empty')}</p>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
                  {profile.trophies.map((tr) => (
                    <div
                      key={tr.item_id}
                      className="rounded-xl border border-brand-200 bg-brand-50 p-3 flex flex-col items-center text-center"
                    >
                      {tr.art_url && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={tr.art_url} alt="" className="w-16 h-16 mb-2" />
                      )}
                      <div className="text-sm font-semibold text-gray-900">
                        {locale === 'ru' ? tr.name_ru : locale === 'kz' ? tr.name_kk : tr.name_en}
                      </div>
                      {tr.acquisition_note && (
                        <div className="text-xs text-brand-700 mt-1">{tr.acquisition_note}</div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Achievements strip (§9.1) */}
            <div data-ce-card className="bg-white rounded-2xl shadow-md p-6">
              <h2 className="flex items-center gap-2 text-lg font-bold text-gray-900 mb-4">
                <Medal className="h-5 w-5 text-brand-600" aria-hidden /> {t('empire.achievementsTitle')}
              </h2>
              {achievements.length === 0 ? (
                <p className="text-sm text-gray-400">{t('empire.achievementsEmpty')}</p>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
                  {achievements.slice(0, 9).map((a) => (
                    <div
                      key={a.id}
                      className="rounded-xl border border-gray-100 bg-gray-50 p-3 flex flex-col items-center text-center"
                    >
                      {a.icon_url ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={a.icon_url} alt="" className="w-12 h-12 mb-2" />
                      ) : (
                        <Medal className="h-10 w-10 mb-2 text-gray-400" aria-hidden />
                      )}
                      <div className="text-sm font-semibold text-gray-900">{a.name}</div>
                      {a.description && (
                        <div className="text-xs text-gray-500 mt-0.5">{a.description}</div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        ) : (
          /* Unlinked (D-8): gamification hidden until the account is linked. */
          <div data-ce-card className="bg-white rounded-2xl shadow-md p-6 text-center">
            <Link2 className="h-10 w-10 mx-auto mb-2 text-gray-400" aria-hidden />
            <h2 className="text-lg font-bold text-gray-900 mb-1">{t('gamification.notLinkedTitle')}</h2>
            <p className="text-sm text-gray-500">{t('gamification.notLinkedBody')}</p>
          </div>
        )}

        {/* Family — verified Chess Empire members on this account (self-hides
            when there are none). */}
        <FamilySection />

        {/* Account Actions */}
        <div data-ce-card className="bg-white rounded-2xl shadow-md p-6">
          <h2 className="text-lg font-bold text-gray-900 mb-4">{t('profile.account')}</h2>
          <div className="space-y-3">
            <Link
              href="/settings"
              className="w-full flex items-center justify-between p-3 bg-gray-50 rounded-xl hover:bg-gray-100 transition-colors"
            >
              <div className="flex items-center gap-3">
                <Settings className="h-5 w-5 text-gray-500" aria-hidden />
                <span className="font-medium text-gray-900">{t('profile.boardAppSettings')}</span>
              </div>
              <ChevronRight className="h-5 w-5 text-gray-400" aria-hidden />
            </Link>

            {/* Clerk's account modal — the app has no /user-profile route. */}
            <button
              onClick={() => openUserProfile()}
              className="w-full flex items-center justify-between p-3 bg-gray-50 rounded-xl hover:bg-gray-100 transition-colors"
            >
              <div className="flex items-center gap-3">
                <UserCog className="h-5 w-5 text-gray-500" aria-hidden />
                <span className="font-medium text-gray-900">{t('profile.accountSettings')}</span>
              </div>
              <ChevronRight className="h-5 w-5 text-gray-400" aria-hidden />
            </button>

            <button
              onClick={handleSignOut}
              className="w-full flex items-center justify-between p-3 bg-red-50 rounded-xl hover:bg-red-100 transition-colors"
            >
              <div className="flex items-center gap-3">
                <LogOut className="h-5 w-5 text-red-600" aria-hidden />
                <span className="font-medium text-red-600">{t('profile.signOut')}</span>
              </div>
              <ChevronRight className="h-5 w-5 text-red-400" aria-hidden />
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
