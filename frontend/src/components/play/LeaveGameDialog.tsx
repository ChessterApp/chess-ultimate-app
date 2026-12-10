'use client'

import { Box, Dialog, DialogTitle, DialogContent, DialogContentText, DialogActions } from '@mui/material'
import { useTranslations } from 'next-intl'
import type { Bot } from '@/data/bots'
import { gameTheme } from '@/data/bots'
import { playText } from '@/lib/botI18n'
import { displayFont, nunito } from '@/lib/fonts'

const INK = '#28324E'
const INK_SOFT = '#5C6784'
const LEAVE_RED = '#E5484D'

interface LeaveGameDialogProps {
  bot: Bot
  open: boolean
  onLeave: () => void
  onStay: () => void
}

/** "Leave the game?" confirm shown when exiting an unfinished bot game. Styled like the resign confirm. */
export default function LeaveGameDialog({ bot, open, onLeave, onStay }: LeaveGameDialogProps) {
  const t = useTranslations('bots')
  const { main, deep, tint } = gameTheme(bot)
  const buttonSx = {
    fontFamily: nunito.style.fontFamily,
    fontWeight: 800,
    fontSize: '14px',
    borderRadius: '999px',
    py: '9px',
    px: '18px',
    cursor: 'pointer',
  }

  return (
    <Dialog
      open={open}
      onClose={onStay}
      data-testid="leave-game-dialog"
      PaperProps={{ sx: { borderRadius: '20px', p: 1 } }}
    >
      <DialogTitle sx={{ fontFamily: displayFont.style.fontFamily, fontWeight: 700, color: INK }}>
        {playText(t, 'leaveConfirmTitle', 'Leave the game?')}
      </DialogTitle>
      <DialogContent>
        <DialogContentText sx={{ fontFamily: nunito.style.fontFamily, fontWeight: 700, color: INK_SOFT }}>
          {playText(t, 'leaveConfirmBody', 'Your progress will be lost.')}
        </DialogContentText>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2, gap: 1 }}>
        <Box
          component="button"
          type="button"
          data-testid="leave-game-stay"
          onClick={onStay}
          autoFocus
          sx={{ ...buttonSx, bgcolor: tint, color: deep, border: `2px solid ${main}` }}
        >
          {playText(t, 'leaveConfirmStay', 'Stay')}
        </Box>
        <Box
          component="button"
          type="button"
          data-testid="leave-game-leave"
          onClick={onLeave}
          sx={{ ...buttonSx, bgcolor: LEAVE_RED, color: '#fff', border: 'none' }}
        >
          {playText(t, 'leaveConfirmLeave', 'Leave')}
        </Box>
      </DialogActions>
    </Dialog>
  )
}
