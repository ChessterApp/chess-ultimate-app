import React from 'react'
import { Box } from '@mui/material'
import type { SxProps, Theme } from '@mui/material'

interface PersonSilhouetteProps {
  /** Fill color of the head-and-shoulders figure. */
  color: string
  sx?: SxProps<Theme>
}

/**
 * Neutral head-and-shoulders placeholder for human bots (Chess Empire coaches)
 * until their real photos land. Deliberately a person, never an animal or
 * mascot — the zebra is Chesster's only mascot.
 */
export default function PersonSilhouette({ color, sx }: PersonSilhouetteProps) {
  return (
    <Box
      component="svg"
      viewBox="0 0 100 100"
      aria-hidden="true"
      data-testid="person-silhouette"
      sx={{ display: 'block', ...sx }}
    >
      <circle cx="50" cy="36" r="19" fill={color} />
      <path d="M14 100 C14 74 30 62 50 62 C70 62 86 74 86 100 Z" fill={color} />
    </Box>
  )
}
