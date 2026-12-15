import React, { useCallback, useEffect, useId, useState } from 'react'
import { Box, ButtonBase, Collapse, Typography, useMediaQuery } from '@mui/material'
import { ChevronDown } from 'lucide-react'
import { useTranslations } from 'next-intl'
import BotCard, { nameBannerFontSize } from './BotCard'
import type { Bot, BotTier } from '@/data/bots'
import { TIER_LABELS } from '@/data/bots'
import { useBotRoster } from '@/hooks/useBotRoster'
import { botName, tierLabel, worldName } from '@/lib/botI18n'
import { displayFont, nunito } from '@/lib/fonts'

interface BotGridProps {
  selectedBotId: string | null
  onSelectBot: (bot: Bot) => void
}

const isTier = (key: string): key is BotTier => key in TIER_LABELS

/** Per-device memory of which groups are open, one entry per tenant roster. */
export const openGroupsStorageKey = (rosterKey: string) => `play:open-groups:${rosterKey}`

function readOpenGroups(rosterKey: string): string[] | null {
  try {
    const raw = window.localStorage.getItem(openGroupsStorageKey(rosterKey))
    const parsed: unknown = raw ? JSON.parse(raw) : null
    return Array.isArray(parsed) ? parsed.filter((k): k is string => typeof k === 'string') : null
  } catch {
    return null
  }
}

function writeOpenGroups(rosterKey: string, keys: string[]) {
  try {
    window.localStorage.setItem(openGroupsStorageKey(rosterKey), JSON.stringify(keys))
  } catch {
    // Private mode / quota — the groups just won't be remembered.
  }
}

export default function BotGrid({ selectedBotId, onSelectBot }: BotGridProps) {
  const t = useTranslations('bots')
  const roster = useBotRoster()
  const reduceMotion = useMediaQuery('(prefers-reduced-motion: reduce)')
  const idPrefix = useId()

  // First visit: only the roster's first group is open (Empire coaches on
  // chess-empire, beginner on chesster.io). Stored choices replace that after
  // mount, so the server render and the first client render match.
  const firstKey = roster.sections.find((s) => s.bots.length > 0)?.key
  const [openKeys, setOpenKeys] = useState<string[]>(firstKey ? [firstKey] : [])
  useEffect(() => {
    const stored = readOpenGroups(roster.key)
    setOpenKeys(stored ?? (firstKey ? [firstKey] : []))
  }, [roster.key, firstKey])

  // The group holding the picked bot is always open, so the selection is visible.
  const selectedKey = roster.sections.find((s) => s.bots.some((b) => b.id === selectedBotId))?.key
  useEffect(() => {
    if (selectedKey)
      setOpenKeys((keys) => (keys.includes(selectedKey) ? keys : [...keys, selectedKey]))
  }, [selectedKey])

  const toggle = useCallback(
    (key: string) => {
      setOpenKeys((keys) => {
        const next = keys.includes(key) ? keys.filter((k) => k !== key) : [...keys, key]
        writeOpenGroups(roster.key, next)
        return next
      })
    },
    [roster.key],
  )

  return (
    <Box>
      {roster.sections.map(({ key, world, bots }) => {
        if (bots.length === 0) return null

        // Tier sections get a tier sub-label; branded sections (coaches) don't.
        const tier = isTier(key) ? key : null
        // One name size per section, fitted to its longest word, so short names
        // don't render bigger than their neighbours.
        const nameFontSize = nameBannerFontSize(bots.map((b) => botName(t, b)).join(' '))
        const open = openKeys.includes(key)
        const panelId = `${idPrefix}-group-${key}`
        const countKey = tier ? 'groupCount' : 'groupCountCoaches'
        const countLabel = t.has(countKey)
          ? t(countKey, { count: bots.length })
          : String(bots.length)

        return (
          <Box
            key={key}
            sx={{
              mb: open ? 5 : 2.5,
              transition: reduceMotion ? 'none' : 'margin 250ms ease-out',
            }}
            data-testid={`roster-section-${key}`}
            data-open={open}
          >
            {/* World banner — the whole banner is the expand/collapse button */}
            <Box component="h2" sx={{ m: 0, mb: open ? (tier === 'beginner' ? 1.5 : 2.5) : 0 }}>
              <ButtonBase
                aria-expanded={open}
                aria-controls={panelId}
                onClick={() => toggle(key)}
                data-testid={`roster-toggle-${key}`}
                focusRipple
                sx={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 2,
                  textAlign: 'left',
                  font: 'inherit',
                  px: { xs: 2.5, sm: 3 },
                  py: { xs: 2, sm: 2.25 },
                  borderRadius: '22px',
                  background: world.headerGradient,
                  boxShadow: '0 10px 24px rgba(var(--ce-shadow-rgb, 40,50,78),.16)',
                  transition: reduceMotion
                    ? 'none'
                    : 'transform 120ms ease-out, filter 120ms ease-out',
                  '@media (hover: hover)': {
                    '&:hover': { filter: 'brightness(1.05)' },
                  },
                  '&:active': {
                    transform: reduceMotion ? 'none' : 'scale(0.985)',
                  },
                  '&.Mui-focusVisible': {
                    outline: '3px solid #fff',
                    outlineOffset: '3px',
                  },
                }}
              >
                <Box component="span" sx={{ display: 'block', flex: 1, minWidth: 0 }}>
                  <Typography
                    component="span"
                    sx={{
                      display: 'block',
                      fontFamily: displayFont.style.fontFamily,
                      fontWeight: 700,
                      fontSize: { xs: '26px', sm: '32px' },
                      lineHeight: 1.1,
                      color: '#fff',
                      textShadow: '0 2px 6px rgba(var(--ce-shadow-rgb, 40,50,78),.28)',
                    }}
                  >
                    <Box component="span" sx={{ mr: 1 }} aria-hidden="true">
                      {world.emoji}
                    </Box>
                    {worldName(t, world)}
                  </Typography>
                  {tier && (
                    <Typography
                      component="span"
                      sx={{
                        display: 'block',
                        mt: 0.25,
                        fontFamily: nunito.style.fontFamily,
                        fontWeight: 800,
                        fontSize: '14px',
                        letterSpacing: '0.06em',
                        textTransform: 'uppercase',
                        color: 'rgba(255,255,255,0.92)',
                      }}
                    >
                      {tierLabel(t, tier)}
                    </Typography>
                  )}

                  {/* Collectible subtitle (beginner heroes only) */}
                  {tier === 'beginner' && (
                    <Typography
                      component="span"
                      sx={{
                        display: 'block',
                        mt: 1,
                        fontFamily: nunito.style.fontFamily,
                        fontWeight: 700,
                        fontSize: '16px',
                        color: '#fff',
                      }}
                    >
                      {t.has('collectSubtitle')
                        ? t('collectSubtitle')
                        : 'Collect a win against every character!'}
                    </Typography>
                  )}
                </Box>

                {/* Count chip + chevron: what's inside stays visible when closed */}
                <Box
                  component="span"
                  sx={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 1,
                    flexShrink: 0,
                  }}
                >
                  <Box
                    component="span"
                    data-testid={`roster-count-${key}`}
                    sx={{
                      display: { xs: 'none', sm: 'inline-block' },
                      px: 1.5,
                      py: 0.5,
                      borderRadius: '999px',
                      background: 'rgba(255,255,255,0.22)',
                      fontFamily: nunito.style.fontFamily,
                      fontWeight: 800,
                      fontSize: '14px',
                      color: '#fff',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {countLabel}
                  </Box>
                  <Box
                    component="span"
                    aria-hidden="true"
                    sx={{
                      display: 'grid',
                      placeItems: 'center',
                      width: 44,
                      height: 44,
                      borderRadius: '50%',
                      background: 'rgba(255,255,255,0.22)',
                      color: '#fff',
                    }}
                  >
                    <ChevronDown
                      size={26}
                      strokeWidth={2.75}
                      style={{
                        transform: open ? 'rotate(180deg)' : 'none',
                        transition: reduceMotion
                          ? 'none'
                          : 'transform 250ms cubic-bezier(0.2, 0, 0, 1)',
                      }}
                    />
                  </Box>
                </Box>
              </ButtonBase>
            </Box>

            {/* Bot cards grid */}
            <Collapse
              in={open}
              id={panelId}
              timeout={reduceMotion ? 0 : 250}
              easing={{
                enter: 'cubic-bezier(0.2, 0, 0, 1)',
                exit: 'cubic-bezier(0.3, 0, 1, 1)',
              }}
              data-testid={`roster-panel-${key}`}
            >
              <Box
                sx={{
                  display: 'grid',
                  gridTemplateColumns: {
                    xs: '1fr',
                    sm: 'repeat(2, 1fr)',
                    md: 'repeat(4, 1fr)',
                  },
                  gap: '28px',
                }}
              >
                {bots.map((bot) => (
                  <BotCard
                    key={bot.id}
                    bot={bot}
                    selected={selectedBotId === bot.id}
                    onClick={() => onSelectBot(bot)}
                    nameFontSize={nameFontSize}
                  />
                ))}
              </Box>
            </Collapse>
          </Box>
        )
      })}
    </Box>
  )
}
