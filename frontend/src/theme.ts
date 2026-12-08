import { createTheme, darken, lighten } from '@mui/material/styles';

// Register the workspace-specific surfaces with MUI's theme types.
declare module '@mui/material/styles' {
  interface TypeBackground {
    board: string;
    boardDropTarget: string;
    badge: string;
  }
}

// Screen colors for Sanzo Wada's palette No. 241.
const redOrange = '#dd4027';
const darkMediciBlue = '#547076';
const paleLemonYellow = '#ffefae';
const isabellaColor = '#c5a56e';

// The lightest Isabella tint also serves as readable text on blue controls.
const warmOffWhite = lighten(isabellaColor, 0.96);

export const theme = createTheme({
  palette: {
    primary: { main: darkMediciBlue, contrastText: warmOffWhite },
    secondary: { main: redOrange },
    background: {
      // Use Isabella tints to distinguish the page, paper, and board surfaces.
      default: lighten(isabellaColor, 0.82),
      paper: warmOffWhite,
      board: lighten(isabellaColor, 0.68),
      boardDropTarget: lighten(redOrange, 0.86),
      badge: paleLemonYellow,
    },
    // Darker blue shades keep body text readable on the board and badge surfaces.
    text: {
      primary: darken(darkMediciBlue, 0.65),
      secondary: darken(darkMediciBlue, 0.24),
    },
    divider: darken(isabellaColor, 0.12),
    // MUI's semantic colors continue to distinguish status and priority feedback.
  },
  shape: { borderRadius: 8 },
  typography: {
    fontFamily: 'Inter, "Segoe UI", sans-serif',
    h4: { fontWeight: 750, letterSpacing: '-0.035em' },
    h6: { fontWeight: 700 },
    button: { textTransform: 'none', fontWeight: 650 },
  },
});
