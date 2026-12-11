import { createTheme } from "@mui/material";
import { BRAND_HEX, BRAND_MD } from "./brand";

// ─── Light MUI Theme ───
export const chessterLightTheme = createTheme({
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
});

// ─── Dark MUI Theme ───
export const chessterDarkTheme = createTheme({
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
});
