'use client'

import { SignUp } from '@clerk/nextjs'
import { useLocale, useTranslations } from 'next-intl'
import Image from 'next/image'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useEffect, useMemo, useState } from 'react'
import LanguageSwitcher from '@/components/LanguageSwitcher'
import { useBranding, useOrganization } from '@/contexts/OrganizationContext'
import { useHydrated } from '@/hooks/useHydrated'
import {
  CE_INVITE_JWT_STORAGE_KEY,
  clearInviteOnboardingState,
  readStoredInviteJwt,
  readWelcomeOnboardingUrl,
} from '@/lib/invite-storage'
import { computeSignupGuard } from '@/lib/signup-guard'
import { readPendingAnswers, type PendingOnboardingAnswers } from '@/lib/onboarding/pendingAnswers'
import { brandFor } from '@/theme/brand'
import { useSiteTheme } from '@/theme/SiteThemeContext'
import XmasLogoHat from '@/components/xmas/XmasLogoHat'

interface InvitePreview {
  firstName: string | null
  expired: boolean
}

/**
 * Decode an invite JWT *without* verifying the signature, only to extract
 * the first name for a warm "Welcome <Name>" greeting and to check `exp`.
 * The webhook re-verifies the signature server-side — never trust this for
 * any auth-relevant decision.
 *
 * `graceSeconds` widens the `exp` check to absorb a wrong device clock: the
 * comparison uses `Date.now()`, so a device running an hour or more fast sees a
 * just-issued invite as already expired and bounces the student back to the
 * welcome search in a loop. The server enforces the real `exp` on claim.
 */
function previewInvite(jwt: string | null, graceSeconds = 0): InvitePreview | null {
  if (!jwt) return null
  const parts = jwt.split('.')
  if (parts.length !== 3) return null
  try {
    const payload = parts[1].replace(/-/g, '+').replace(/_/g, '/')
    const padded = payload + '='.repeat((4 - (payload.length % 4)) % 4)
    const json = atob(padded)
    const claims = JSON.parse(json) as {
      exp?: number
      first_name?: string
      student_first_name?: string
    }
    const now = Math.floor(Date.now() / 1000)
    return {
      firstName: claims.first_name ?? claims.student_first_name ?? null,
      expired: typeof claims.exp === 'number' && claims.exp + graceSeconds < now,
    }
  } catch {
    return null
  }
}

/**
 * Clock-skew grace for an invite that just arrived in the `?invite=` link from
 * the welcome flow. Covers a wrong time zone or a clock off by up to a day. A
 * copy replayed from storage gets no grace — it may be left over from an
 * earlier visit, and a returning student should be sent for a fresh invite.
 */
const LINK_INVITE_CLOCK_GRACE_SECONDS = 24 * 60 * 60

export default function SignUpPage() {
  const t = useTranslations()
  const locale = useLocale()
  const branding = useBranding()
  const siteTheme = useSiteTheme()
  const router = useRouter()
  const { isWhiteLabel, org } = useOrganization()
  // Clerk's form renders from clerk-js load state, which the server never
  // has; if clerk-js loads before this page hydrates, rendering it then
  // mismatches the server HTML (React #418). Mount it after hydration.
  const hydrated = useHydrated()
  const searchParams = useSearchParams()
  const pathname = usePathname()
  const queryInviteJwt = searchParams?.get('invite') ?? null

  // Storage fallback for the invite JWT. Clerk's multi-step sign-up drops the
  // `?invite=` query param after the CONTINUE button (e.g. on the OTP step), so
  // when it's absent we replay the copy the welcome flow stashed. Populated
  // client-only by the guard effect below (storage isn't available during SSR),
  // so first paint uses the query param and matches the server render.
  const [storedInviteJwt, setStoredInviteJwt] = useState<string | null>(null)
  const inviteJwt = queryInviteJwt ?? storedInviteJwt
  const invite = useMemo(
    () =>
      previewInvite(
        inviteJwt,
        queryInviteJwt ? LINK_INVITE_CLOCK_GRACE_SECONDS : 0,
      ),
    [inviteJwt, queryInviteJwt],
  )
  const isChessEmpire = org?.slug === 'chess-empire'
  const hasValidInvite = !!inviteJwt && invite !== null && !invite.expired

  // Any path beyond the base /sign-up route is a Clerk internal sub-step
  // (verify-email-address, sso-callback, continue, …). The guard must never
  // fire on these — Clerk drops the invite query param during its own
  // navigation, so a bounce here would kill an in-progress registration.
  const isClerkSubStep = /\/sign-up\/.+/.test(pathname ?? '')

  // Bare-registration guard: on a white-label org domain a sign-up MUST arrive
  // through the welcome flow with a valid invite JWT. Without one, clear any
  // stale invite/onboarding state and bounce back to onboarding so the user
  // re-does find-yourself → confirm. Main-domain sign-up is unaffected. Runs
  // client-side only (storage + host resolution), so it gates rendering via
  // `blocked` to avoid flashing the form before the redirect.
  //
  // The effective invite is resolved fresh from storage *inside* this effect —
  // `storedInviteJwt` state lags by a render, so relying on it here would bounce
  // a genuine storage-fallback visitor before their stashed JWT loads.
  const [blocked, setBlocked] = useState(false)
  useEffect(() => {
    const effectiveJwt = queryInviteJwt ?? readStoredInviteJwt()
    if (!queryInviteJwt && effectiveJwt) {
      // Surface the stored JWT to render so the unsafeMetadata prop and the
      // welcome greeting benefit from the fallback too.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setStoredInviteJwt(effectiveJwt)
    }
    const preview = previewInvite(
      effectiveJwt,
      queryInviteJwt ? LINK_INVITE_CLOCK_GRACE_SECONDS : 0,
    )
    const effectiveHasValidInvite =
      !!effectiveJwt && preview !== null && !preview.expired
    const decision = computeSignupGuard({
      isWhiteLabel,
      hasValidInvite: effectiveHasValidInvite,
      storedWelcomeUrl: readWelcomeOnboardingUrl(),
      isClerkSubStep,
    })
    if (decision.action === 'redirect') {
      clearInviteOnboardingState()
      // Client-only gate: the decision depends on sessionStorage + host, which
      // aren't available during SSR/first paint, so it must live in an effect.
      // Deriving it at render time would cause a hydration mismatch.
      setBlocked(true)
      router.replace(decision.target)
    }
  }, [queryInviteJwt, isWhiteLabel, isClerkSubStep, router])

  // Persist the invite JWT so the dashboard's no_link poller can replay it to
  // /link/claim if Clerk drops unsafeMetadata during an OAuth redirect. Written
  // to both storages: sessionStorage survives same-origin OAuth returns, and
  // localStorage is the belt-and-braces fallback (the JWT's own exp bounds it —
  // a stale value simply claims as expired and is cleared).
  useEffect(() => {
    if (!hasValidInvite || !inviteJwt) return
    try {
      sessionStorage.setItem(CE_INVITE_JWT_STORAGE_KEY, inviteJwt)
      localStorage.setItem(CE_INVITE_JWT_STORAGE_KEY, inviteJwt)
    } catch {
      // Storage disabled (private mode / blocked) — the webhook path still runs.
    }
  }, [hasValidInvite, inviteJwt])

  // Carry the anonymous onboarding answers into Clerk `unsafeMetadata` as a
  // backup to the localStorage copy, so the /onboarding/complete claim page can
  // recover them even if localStorage was cleared. Read client-only (storage is
  // unavailable during SSR) to avoid a hydration mismatch.
  const [pendingAnswers, setPendingAnswers] = useState<PendingOnboardingAnswers | null>(null)
  useEffect(() => {
    // Storage is unavailable during SSR, so this must run client-only in an effect.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPendingAnswers(readPendingAnswers())
  }, [])
  // `preferred_locale` picks the welcome-email language (see lib/welcome-drip).
  const unsafeMetadata = {
    preferred_locale: locale,
    ...(hasValidInvite && inviteJwt ? { inviteJwt } : {}),
    ...(pendingAnswers ? { onboardingAnswers: pendingAnswers } : {}),
  }

  const heading = isWhiteLabel
    ? `${t('auth.signUpTitle')} · ${branding.name}`
    : t('auth.signUpTitle')

  // Blocked bare sign-up: render nothing but a minimal placeholder while the
  // redirect to onboarding is in flight, so the Clerk form never appears.
  if (blocked) {
    return (
      <div
        data-testid="signup-blocked"
        className="flex min-h-screen items-center justify-center bg-brand-600 md:bg-gray-50"
      />
    )
  }

  return (
    <div className="auth-light relative flex flex-col items-center justify-start pt-16 md:justify-center md:pt-0 min-h-screen bg-brand-600 md:bg-gray-50 px-4 pb-[env(safe-area-inset-bottom)]">
      {/* Hide default Clerk branding and apply Duolingo-style design */}
      <style dangerouslySetInnerHTML={{ __html: `
        /* Hide Clerk branding */
        .cl-internal-b3fm6y,
        .cl-footerActionLink,
        [data-localization-key="signUp.start.actionLink"] {
          display: none !important;
        }

        /* Card container */
        .cl-card {
          background: var(--surface-card, #FFFFFF) !important;
          box-shadow: none !important;
          border: none !important;
          padding: 1rem !important;
          max-width: 100% !important;
          width: 100% !important;
          overflow: visible !important;
          box-sizing: border-box !important;
          margin: 0 !important;
        }

        /* Hide Clerk header on initial step — show on verification */
        .cl-header:not(:has(+ * .cl-otpCodeFieldInput)):not(:has(~ * .cl-otpCodeFieldInput)) {
          display: none !important;
        }
        /* Show header when OTP verification is active */
        .cl-signUp-verifyEmailAddress .cl-header,
        .cl-signUp-verifyPhoneNumber .cl-header {
          display: block !important;
        }

        /* Input fields - Duolingo style rounded */
        .cl-formFieldInput {
          border: 2px solid var(--border-default, #E4E4E7) !important;
          border-radius: 16px !important;
          padding: 16px 18px !important;
          font-size: 1rem !important;
          background: var(--surface-input, #FFFFFF) !important;
          color: var(--text-primary, #18181B) !important;
          height: auto !important;
          min-height: 56px !important;
          transition: border-color 0.2s ease !important;
        }

        .cl-formFieldInput:focus {
          border-color: var(--primary, var(--brand-alt-500)) !important;
          box-shadow: none !important;
          outline: none !important;
        }

        .cl-formFieldInput::placeholder {
          color: var(--text-tertiary, #A1A1AA) !important;
        }

        /* Form field labels - hide on initial step, show on verification */
        .cl-formFieldLabel {
          display: none !important;
        }
        .cl-signUp-verifyEmailAddress .cl-formFieldLabel,
        .cl-signUp-verifyPhoneNumber .cl-formFieldLabel {
          display: block !important;
        }

        /* Form field wrapper - tight spacing like Duolingo */
        .cl-formFieldRow {
          margin-bottom: 4px !important;
        }

        /* Form container - reduce overall gaps */
        .cl-form {
          gap: 4px !important;
        }

        /* OTP Verification - Mobile responsive styles */
        .cl-otpCodeFieldInput {
          min-width: 40px !important;
          min-height: 40px !important;
          width: 48px !important;
          height: 48px !important;
          font-size: 1.25rem !important;
          border: 2px solid var(--border-default, #E4E4E7) !important;
          border-radius: 12px !important;
          background: var(--surface-input, #FFFFFF) !important;
          color: var(--text-primary, #18181B) !important;
          text-align: center !important;
          transition: border-color 0.2s ease !important;
        }

        .cl-otpCodeFieldInput:focus {
          border-color: var(--primary, var(--brand-alt-500)) !important;
          box-shadow: 0 0 0 3px color-mix(in srgb, var(--brand-alt-500) 10%, transparent) !important;
          outline: none !important;
        }

        .cl-otpCodeField {
          gap: 8px !important;
          justify-content: center !important;
          flex-wrap: nowrap !important;
        }

        /* Verification step container needs proper spacing */
        .cl-signUp-verifyEmailAddress,
        .cl-signUp-verifyPhoneNumber {
          overflow: visible !important;
          min-height: 400px !important;
        }

        .cl-signUp-verifyEmailAddress .cl-form,
        .cl-signUp-verifyPhoneNumber .cl-form {
          gap: 16px !important;
        }

        /* Password visibility toggle */
        .cl-formFieldInputShowPasswordButton {
          color: var(--text-tertiary, #A1A1AA) !important;
          right: 16px !important;
        }

        /* Primary button - Duolingo style */
        .cl-formButtonPrimary {
          background: linear-gradient(to bottom, var(--primary, var(--brand-alt-500)), var(--primary-hover, var(--brand-alt-600))) !important;
          border: none !important;
          border-bottom: 4px solid var(--primary-hover, var(--brand-alt-600)) !important;
          border-radius: 16px !important;
          padding: 14px 24px !important;
          font-size: 0.875rem !important;
          font-weight: 700 !important;
          text-transform: uppercase !important;
          letter-spacing: 0.8px !important;
          color: var(--text-on-primary, #FFFFFF) !important;
          min-height: 54px !important;
          transition: all 0.15s ease !important;
          margin-top: 8px !important;
        }

        .cl-formButtonPrimary:hover {
          background: linear-gradient(to bottom, var(--primary-light-hover, var(--brand-hex-500)), var(--primary, var(--brand-alt-500))) !important;
          transform: translateY(-1px) !important;
        }

        .cl-formButtonPrimary:active {
          border-bottom-width: 2px !important;
          transform: translateY(2px) !important;
        }

        /* Divider - "OR" */
        .cl-dividerRow {
          margin: 20px 0 !important;
        }

        .cl-dividerLine {
          background: var(--border-default, #E4E4E7) !important;
        }

        .cl-dividerText {
          color: var(--text-tertiary, #A1A1AA) !important;
          font-size: 0.875rem !important;
          font-weight: 600 !important;
          text-transform: uppercase !important;
        }

        /* Social buttons container */
        .cl-socialButtons {
          gap: 12px !important;
        }

        /* Social buttons - Duolingo style */
        .cl-socialButtonsBlockButton {
          border: 2px solid var(--border-default, #E4E4E7) !important;
          border-radius: 16px !important;
          padding: 12px 16px !important;
          background: var(--surface-card, #FFFFFF) !important;
          min-height: 50px !important;
          transition: all 0.2s ease !important;
          flex: 1 !important;
        }

        .cl-socialButtonsBlockButton:hover {
          background: var(--surface-card-hover, #F4F4F5) !important;
          border-color: var(--border-strong, #D4D4D8) !important;
        }

        .cl-socialButtonsBlockButtonText {
          font-size: 0.875rem !important;
          font-weight: 700 !important;
          color: var(--text-primary, #18181B) !important;
          text-transform: uppercase !important;
        }

        .cl-socialButtonsIconButton {
          border: 2px solid var(--border-default, #E4E4E7) !important;
          border-radius: 16px !important;
          padding: 12px 20px !important;
          background: var(--surface-card, #FFFFFF) !important;
          min-height: 50px !important;
          min-width: 120px !important;
          transition: all 0.2s ease !important;
        }

        .cl-socialButtonsIconButton:hover {
          background: var(--surface-card-hover, #F4F4F5) !important;
          border-color: var(--border-strong, #D4D4D8) !important;
        }

        /* Social buttons provider icons */
        .cl-socialButtonsProviderIcon {
          width: 20px !important;
          height: 20px !important;
        }

        /* Footer area */
        .cl-footer {
          margin-top: 24px !important;
        }

        .cl-footerAction {
          justify-content: center !important;
        }

        .cl-footerActionText {
          color: var(--text-tertiary, #A1A1AA) !important;
          font-size: 0.875rem !important;
        }

        /* Root box */
        .cl-rootBox {
          width: 100% !important;
          max-width: 100% !important;
          margin: 0 auto !important;
        }

        /* Form container */
        .cl-form {
          gap: 0 !important;
        }

        /* Error messages */
        .cl-formFieldErrorText {
          color: var(--error, #EF4444) !important;
          font-size: 0.75rem !important;
          margin-top: 4px !important;
        }

        /* Hide "Secured by Clerk" and all Clerk footers on initial step */
        .cl-internal-1dauvpw,
        .cl-internal-mxmka,
        [aria-label*="Clerk"],
        .cl-footerPages,
        .cl-footerPagesLink {
          display: none !important;
        }
        /* Hide footer on initial sign-up step */
        .cl-signUp-start .cl-footer,
        .cl-signUp-start .cl-footerAction,
        .cl-signUp-start .cl-footerActionText,
        .cl-signUp-start .cl-footerActionLink {
          display: none !important;
        }
        /* Show footer during verification (resend code link) */
        .cl-signUp-verifyEmailAddress .cl-footer,
        .cl-signUp-verifyPhoneNumber .cl-footer {
          display: block !important;
        }

        /* Card box - prevent overflow */
        .cl-cardBox {
          width: 100% !important;
          max-width: 100% !important;
          margin: 0 !important;
          border: none !important;
          box-shadow: none !important;
        }

        /* Alternative sign-in text */
        .cl-footerActionLink__signIn {
          color: var(--primary, var(--brand-alt-500)) !important;
          font-weight: 700 !important;
          text-decoration: none !important;
        }

        .cl-footerActionLink__signIn:hover {
          text-decoration: underline !important;
        }

        /* Main internal content wrapper */
        .cl-main {
          padding: 0 !important;
        }

        /* Adjustments for layout */
        .cl-socialButtonsBlockButtonText__google,
        .cl-socialButtonsBlockButtonText__apple {
          text-transform: uppercase !important;
        }

        /* Hide Last Name field */
        .cl-formFieldRow__lastName,
        [data-field-id="lastName"],
        .cl-formField__lastName {
          display: none !important;
        }

        /* Make First Name field full width when Last Name is hidden */
        .cl-formFieldRow__firstName,
        [data-field-id="firstName"],
        .cl-formField__firstName {
          width: 100% !important;
          flex: 1 !important;
        }

        /* Hide the name row grid that contains both fields */
        .cl-formFieldRow:has(.cl-formField__lastName) {
          display: block !important;
        }
      `}} />

      <div className="relative w-full max-w-md bg-white md:bg-transparent rounded-3xl md:rounded-none p-4 md:p-0 mt-4 md:mt-0 shadow-xl md:shadow-none">
        <LanguageSwitcher variant="auth" className="absolute top-4 right-4 z-50" />
        {/* Tenant-aware branding above the form */}
        <div className="text-center mb-4 md:mb-6">
          <div className="relative inline-flex">
            <div className="bg-white rounded-full inline-flex items-center justify-center shadow-lg w-24 h-24 md:w-28 md:h-28 overflow-hidden">
              {branding.logoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={branding.logoUrl}
                  alt={branding.name}
                  className="w-full h-full object-contain"
                />
              ) : (
                <Image
                  src="/static/images/chesster-logo-v3.png"
                  alt={branding.name}
                  width={112}
                  height={112}
                  className="w-full h-full object-contain"
                />
              )}
            </div>
            {siteTheme === 'chess-empire' && <XmasLogoHat variant="badge" />}
          </div>
          <h1 className="text-2xl font-bold text-gray-800 mt-4">{heading}</h1>
          <p className="text-sm text-gray-500 mt-1">{t('auth.signUpSubtitle')}</p>
          {hasValidInvite && invite?.firstName && (
            <p data-testid="signup-invite-welcome" className="text-base font-semibold text-brand-600 mt-3">
              {t('welcome.signupWelcome', { firstName: invite.firstName })}
            </p>
          )}
        </div>

        {isChessEmpire && !hasValidInvite && (
          <div
            data-testid="signup-invite-missing-notice"
            className="mb-4 rounded-2xl border-2 border-brand-100 bg-brand-50 p-4 text-center"
          >
            <p className="text-sm text-brand-900">{t('welcome.signupNotice')}</p>
            <p className="text-xs text-brand-700 mt-1">{t('welcome.signupNoticeHint')}</p>
          </div>
        )}

        {hydrated && (
          <SignUp
            unsafeMetadata={unsafeMetadata}
            appearance={{
              layout: {
                socialButtonsPlacement: 'bottom',
                socialButtonsVariant: 'blockButton',
                termsPageUrl: '/terms',
                privacyPageUrl: '/privacy',
              },
              variables: {
                colorPrimary: siteTheme === 'chess-empire' ? brandFor(siteTheme).primary : branding.primaryColor || brandFor(siteTheme).primary,
                colorText: '#3c3c3c',
                colorTextSecondary: '#afafaf',
                colorBackground: '#ffffff',
                colorInputBackground: '#ffffff',
                colorInputText: '#3c3c3c',
                borderRadius: '16px',
                fontFamily: 'inherit',
              },
              elements: {
                rootBox: 'w-full',
                card: 'shadow-none border-0 bg-white p-4 rounded-3xl',
                headerTitle: 'text-2xl font-bold text-gray-800 text-center',
                headerSubtitle: 'text-sm text-gray-500 text-center',
                formFieldInput: 'rounded-2xl border-2 border-gray-200 py-4 px-5 text-base focus:border-brand-500',
                formFieldLabel: 'hidden',
                formButtonPrimary: 'bg-brand-600 hover:bg-brand-700 rounded-2xl py-4 font-bold uppercase tracking-wide border-b-4 border-brand-800 active:border-b-2 active:translate-y-0.5 transition-all',
                socialButtonsBlockButton: 'border-2 border-gray-200 rounded-2xl py-3 hover:bg-gray-50 transition-colors',
                socialButtonsBlockButtonText: 'font-bold uppercase text-sm text-gray-700',
                dividerLine: 'bg-gray-200',
                dividerText: 'text-gray-400 uppercase font-semibold text-sm',
                footerAction: '',
              },
            }}
          />
        )}

        {/* Custom footer with sign-in link */}
        <div className="text-center mt-4">
          <span className="text-gray-400 text-sm">{t('auth.haveAccount')} </span>
          <a href="/sign-in" className="text-brand-600 font-bold text-sm hover:underline">
            {t('common.signIn')}
          </a>
        </div>
      </div>

    </div>
  )
}
