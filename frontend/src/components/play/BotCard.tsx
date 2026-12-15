import React from 'react'
import { Star } from 'lucide-react'
import { Box, Typography } from '@mui/material'
import { useTranslations } from 'next-intl'
import type { Bot } from '@/data/bots'
import { tierWorld } from '@/data/bots'
import { botDescription, botName, botPlayStyle } from '@/lib/botI18n'
import { displayFont, nunito } from '@/lib/fonts'
import PersonSilhouette from './PersonSilhouette'
import WorldScenery from './WorldScenery'

interface BotCardProps {
  bot: Bot
  selected?: boolean
  onClick: () => void
  /** Shared banner size so every card in a section matches; defaults to this card's own name. */
  nameFontSize?: string
}

const INK = '#28324E'
const INK_SOFT = '#5C6784'
const GOLD = '#FFC53D'
const GOLD_TEXT = '#6B4A00'

// Long patronymics ("Скандыровна") overflow narrow cards at 32px. Size the
// banner so the longest word fits the card width (Rubik bold ≈ 0.65em/char).
export function nameBannerFontSize(name: string): string {
  const longestWord = Math.max(...name.split(/\s+/).map((w) => w.length))
  return `min(32px, calc((100cqi - 32px) / ${(longestWord * 0.68).toFixed(2)}))`
}

export default function BotCard({ bot, selected = false, onClick, nameFontSize: sharedNameFontSize }: BotCardProps) {
  const t = useTranslations('bots')
  const world = bot.world ?? tierWorld(bot.tier)
  const name = botName(t, bot)
  // World frame themes the whole tier (border + card tint); beginner heroes keep
  // their personal signature colors on the name banner + chip so the four stay
  // distinct, everyone else inherits the world frame.
  const { main, deep, tint } = world.frame
  const signature = bot.colors ?? world.frame
  const nameFontSize = sharedNameFontSize ?? nameBannerFontSize(name)

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      onClick()
    }
  }

  return (
    <Box
      role="button"
      tabIndex={0}
      aria-pressed={selected}
      onClick={onClick}
      onKeyDown={handleKeyDown}
      sx={{
        cursor: 'pointer',
        borderRadius: '26px',
        overflow: 'hidden',
        bgcolor: tint,
        border: `5px solid ${main}`,
        boxShadow: '0 14px 30px rgba(var(--ce-shadow-rgb, 40,50,78),.14)',
        transition: 'transform 150ms ease, box-shadow 150ms ease',
        transform: selected ? 'scale(1.02)' : 'none',
        ...(selected && {
          boxShadow: `0 0 0 4px ${main}66, 0 18px 36px rgba(var(--ce-shadow-rgb, 40,50,78),.20)`,
        }),
        '&:hover': {
          transform: selected ? 'scale(1.02) translateY(-4px)' : 'translateY(-4px)',
          boxShadow: `0 22px 40px rgba(var(--ce-shadow-rgb, 40,50,78),.22)`,
        },
        '&:focus-visible': {
          outline: `3px solid ${main}`,
          outlineOffset: '2px',
        },
        '@media (prefers-reduced-motion: reduce)': {
          transition: 'none',
          transform: 'none',
          '&:hover': { transform: 'none' },
        },
      }}
    >
      {/* Card top: world scenery + art + rating pill + name banner */}
      <Box sx={{ position: 'relative', containerType: 'inline-size' }}>
        {bot.cardPhoto ? (
          /* Full-bleed photo: the whole tile is the uncropped picture */
          <Box
            component="img"
            src={bot.cardPhoto}
            alt={name}
            data-testid="bot-card-photo"
            sx={{ display: 'block', width: '100%', height: 'auto' }}
          />
        ) : (
        /* Square art slot — world scenery painted behind every card */
        <Box sx={{ position: 'relative', width: '100%', aspectRatio: '1 / 1' }}>
          <WorldScenery tier={bot.tier} world={bot.world} />

          {bot.avatar ? (
            <Box
              component="img"
              src={bot.avatar}
              alt={name}
              sx={{
                position: 'relative',
                display: 'block',
                width: '100%',
                height: '100%',
                objectFit: 'cover',
              }}
            />
          ) : bot.portrait === 'person' ? (
            <PersonSilhouette
              color="#FFFFFF"
              sx={{
                position: 'absolute',
                left: '27%',
                top: '14%',
                width: '46%',
                opacity: 0.92,
                filter: 'drop-shadow(0 4px 6px rgba(var(--ce-shadow-rgb, 40,50,78),.2))',
              }}
            />
          ) : (
            /* Friendly silhouette placeholder — drop-in art slot for bots whose
               character image is not ready yet. */
            <Box
              data-testid="bot-placeholder"
              sx={{
                position: 'absolute',
                inset: 0,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '14px',
              }}
            >
              <Box
                component="svg"
                viewBox="0 0 100 100"
                aria-hidden="true"
                sx={{ width: '46%', height: 'auto', filter: 'drop-shadow(0 4px 6px rgba(var(--ce-shadow-rgb, 40,50,78),.2))' }}
              >
                {/* Rounded pawn — a friendly, world-neutral stand-in */}
                <circle cx="50" cy="30" r="16" fill="#FFFFFF" opacity="0.92" />
                <path
                  d="M32 82 C32 60 44 52 50 52 C56 52 68 60 68 82 Z"
                  fill="#FFFFFF"
                  opacity="0.92"
                />
              </Box>
              <Box
                component="span"
                sx={{
                  bgcolor: 'rgba(255,255,255,0.9)',
                  color: deep,
                  fontFamily: nunito.style.fontFamily,
                  fontWeight: 800,
                  fontSize: '13px',
                  borderRadius: '999px',
                  px: '12px',
                  py: '4px',
                  boxShadow: '0 2px 6px rgba(var(--ce-shadow-rgb, 40,50,78),.18)',
                }}
              >
                {t.has('artComingSoon') ? t('artComingSoon') : 'Art coming soon'}
              </Box>
            </Box>
          )}
        </Box>
        )}

        {/* Rating pill */}
        <Box
          sx={{
            position: 'absolute',
            top: 12,
            left: 12,
            bgcolor: GOLD,
            color: GOLD_TEXT,
            fontFamily: nunito.style.fontFamily,
            fontWeight: 800,
            fontSize: '16px',
            borderRadius: '999px',
            px: '14px',
            py: '6px',
            boxShadow: '0 3px 8px rgba(var(--ce-shadow-rgb, 40,50,78),.25)',
          }}
        >
          <Star size="1em" fill="currentColor" aria-hidden style={{ verticalAlign: '-0.125em', marginRight: 4 }} />
          {bot.rating}
        </Box>

        {/* Name banner */}
        <Box
          sx={{
            position: 'absolute',
            left: 0,
            right: 0,
            bottom: 0,
            padding: '34px 16px 10px',
            background: `linear-gradient(180deg, transparent, color-mix(in srgb, ${signature.deep} 88%, black) 92%)`,
          }}
        >
          <Typography
            component="div"
            sx={{
              fontFamily: displayFont.style.fontFamily,
              fontWeight: 700,
              fontSize: nameFontSize,
              lineHeight: 1.1,
              color: '#fff',
              textAlign: 'center',
              overflowWrap: 'anywhere',
            }}
          >
            {name}
          </Typography>
        </Box>
      </Box>

      {/* Body: description + play-style chip (full-bleed photo cards show the name only) */}
      {!bot.cardPhoto && (
      <Box sx={{ padding: '16px 18px 20px' }}>
        <Typography
          component="p"
          sx={{
            fontFamily: nunito.style.fontFamily,
            fontSize: '15.5px',
            fontWeight: 700,
            color: INK_SOFT,
            lineHeight: 1.45,
            minHeight: '66px',
          }}
        >
          {botDescription(t, bot)}
        </Typography>

        <Box
          component="span"
          sx={{
            display: 'inline-block',
            mt: '10px',
            bgcolor: '#fff',
            border: `2.5px solid ${signature.main}`,
            color: INK,
            borderRadius: '999px',
            fontFamily: nunito.style.fontFamily,
            fontWeight: 800,
            fontSize: '15px',
            padding: '6px 16px',
          }}
        >
          {bot.emoji ? `${bot.emoji} ` : ''}
          {botPlayStyle(t, bot)}
        </Box>
      </Box>
      )}
    </Box>
  )
}
