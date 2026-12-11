"use client"

import { type ReactNode } from "react"
import { ThemeProvider } from "@mui/material/styles"
import CssBaseline from "@mui/material/CssBaseline"
import { useDarkMode } from "@/hooks/useDarkMode"
import { muiThemeFor } from "@/theme/theme"
import { useSiteTheme } from "@/theme/SiteThemeContext"

/**
 * MUI ThemeProvider wrapper that dynamically applies theme based on dark mode state.
 * Mounted on every route so the app shell's tree never changes shape. The global
 * CssBaseline reset is a leaf toggled per route: it only applies on pages built
 * for it and never changes non-MUI pages.
 */
export default function MuiProvider({ children, cssBaseline = true }: { children: ReactNode; cssBaseline?: boolean }) {
  const { isDark } = useDarkMode()
  const muiTheme = muiThemeFor(useSiteTheme(), isDark)

  return (
    <ThemeProvider theme={muiTheme}>
      {cssBaseline && <CssBaseline enableColorScheme />}
      {children}
    </ThemeProvider>
  )
}
