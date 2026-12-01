/** The subset of a Clerk user the display name is built from. */
export interface DisplayNameUser {
  firstName?: string | null
  fullName?: string | null
  username?: string | null
  primaryEmailAddress?: { emailAddress?: string | null } | null
}

/**
 * One name for the signed-in user, shared by the home greeting and the profile
 * header so they never disagree: Clerk first name → full name → username →
 * Chesster profile name → email local part → `fallback` (translated by caller).
 */
export function getDisplayName(
  user: DisplayNameUser | null | undefined,
  fallback: string,
  profileName?: string | null,
): string {
  const emailLocal = user?.primaryEmailAddress?.emailAddress?.split('@')[0]
  const candidates = [user?.firstName, user?.fullName, user?.username, profileName, emailLocal]
  for (const name of candidates) {
    const trimmed = name?.trim()
    if (trimmed) return trimmed
  }
  return fallback
}
