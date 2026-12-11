import { createTheme, type ThemeOptions } from "@mui/material";
import { BRAND_HEX, BRAND_MD, CE_BRAND, CE_GOLD, CE_GOLD_TEXT, type SiteTheme } from "./brand";

// ─── Light MUI Theme ───
const lightOptions: ThemeOptions = {
  palette: {
    mode: 'light',
    primary: {
      main: '#1f2937',
      dark: '#111827',
      light: BRAND_HEX[600],
    },
    secondary: {
      main: BRAND_MD[400],
    },
    background: {
      default: '#fafaf9',
      paper: '#FFFFFF',
    },
    text: {
      primary: '#18181B',
      secondary: '#52525B',
    },
    success: { main: '#22C55E' },
    error: { main: '#EF4444' },
    warning: { main: '#F59E0B' },
    divider: '#e5e7eb',
  },
  shape: { borderRadius: 10 },
  components: {
    MuiCard: {
      styleOverrides: {
        root: { borderRadius: 16 },
      },
    },
    MuiPaper: {
      styleOverrides: {
        root: { borderRadius: 16 },
      },
    },
    MuiButton: {
      styleOverrides: {
        root: { borderRadius: 9999, textTransform: 'none' as const },
      },
    },
    MuiChip: {
      styleOverrides: {
        root: { borderRadius: 10 },
      },
    },
    MuiDialog: {
      styleOverrides: {
        paper: { borderRadius: 16 },
      },
    },
    MuiMenu: {
      styleOverrides: {
        paper: {
          backgroundImage: 'none !important',
          backgroundColor: '#FFFFFF !important',
          border: '1px solid #e5e7eb',
        },
      },
    },
    MuiPopover: {
      styleOverrides: {
        paper: {
          backgroundImage: 'none !important',
          backgroundColor: '#FFFFFF !important',
        },
      },
    },
    MuiSelect: {
      defaultProps: {
        MenuProps: {
          PaperProps: {
            sx: {
              backgroundImage: 'none !important',
              backgroundColor: '#FFFFFF !important',
              border: '1px solid #e5e7eb',
            },
          },
        },
      },
    },
  },
};
const chessterLightTheme = createTheme(lightOptions);

// ─── Dark MUI Theme ───
const darkOptions: ThemeOptions = {
  palette: {
    mode: 'dark',
    primary: {
      main: BRAND_HEX[500],
      dark: BRAND_HEX[600],
      light: BRAND_HEX[400],
    },
    secondary: {
      main: BRAND_MD[200],
    },
    background: {
      default: '#0f0f0f',
      paper: '#1a1a1a',
    },
    text: {
      primary: '#F0F0F0',
      secondary: '#A0A0A0',
    },
    success: { main: '#4ADE80' },
    error: { main: '#F87171' },
    warning: { main: '#FBBF24' },
    divider: '#2a2a2a',
  },
  shape: { borderRadius: 10 },
  components: {
    MuiCard: {
      styleOverrides: {
        root: { borderRadius: 16 },
      },
    },
    MuiPaper: {
      styleOverrides: {
        root: { borderRadius: 16 },
      },
    },
    MuiButton: {
      styleOverrides: {
        root: { borderRadius: 9999, textTransform: 'none' as const },
      },
    },
    MuiChip: {
      styleOverrides: {
        root: { borderRadius: 10 },
      },
    },
    MuiDialog: {
      styleOverrides: {
        paper: { borderRadius: 16 },
      },
    },
    MuiMenu: {
      styleOverrides: {
        paper: {
          backgroundImage: 'none !important',
          backgroundColor: '#1a1a1a !important',
          border: '1px solid #2a2a2a',
        },
      },
    },
    MuiPopover: {
      styleOverrides: {
        paper: {
          backgroundImage: 'none !important',
          backgroundColor: '#1a1a1a !important',
        },
      },
    },
    MuiSelect: {
      defaultProps: {
        MenuProps: {
          PaperProps: {
            sx: {
              backgroundImage: 'none !important',
              backgroundColor: '#1a1a1a !important',
              border: '1px solid #2a2a2a',
            },
          },
        },
      },
    },
  },
};
const chessterDarkTheme = createTheme(darkOptions);

// ─── Chess Empire: burgundy brand, gold as the dark-mode accent and for success (no green) ───
const empireLightTheme = createTheme({
  ...lightOptions,
  palette: {
    ...lightOptions.palette,
    primary: { main: '#1f2937', dark: '#111827', light: CE_BRAND[600] },
    secondary: { main: CE_BRAND[400] },
    success: { main: CE_GOLD_TEXT },
  },
});
const empireDarkTheme = createTheme({
  ...darkOptions,
  palette: {
    ...darkOptions.palette,
    primary: { main: CE_GOLD, dark: CE_BRAND[600], light: CE_BRAND[300] },
    secondary: { main: CE_BRAND[300] },
    success: { main: CE_GOLD },
  },
});

/** The MUI theme for a site theme and colour mode. */
export function muiThemeFor(siteTheme: SiteTheme, isDark: boolean) {
  if (siteTheme === 'chess-empire') return isDark ? empireDarkTheme : empireLightTheme;
  return isDark ? chessterDarkTheme : chessterLightTheme;
}
