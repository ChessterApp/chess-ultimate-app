'use client'

import { useOrganization } from '@/contexts/OrganizationContext'
import { CHESSTER_ROSTER, type BotRoster } from '@/data/bots'
import { EMPIRE_ROSTER } from '@/data/empireCoaches'

/** The /play bot roster for the current tenant. */
export function useBotRoster(): BotRoster {
  const { org } = useOrganization()
  return org?.slug === 'chess-empire' ? EMPIRE_ROSTER : CHESSTER_ROSTER
}
