import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { CssBaseline } from '@mui/material';
import { ThemeProvider } from '@mui/material/styles';
import { connect, errorMessage } from './client';
import type { Session } from './client';
import { SignIn } from './pages/SignIn';
import { Workspace } from './pages/Workspace';
import { theme } from './theme';

/** Loads the session and directs the user to sign-in or their workspace. */
function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [error, setError] = useState('');
  useEffect(() => { connect().then(setSession).catch(error => setError(errorMessage(error))); }, []);
  return session?.email
    ? <Workspace session={{ ...session, email: session.email }} />
    : <SignIn session={session} error={error} setError={setError} />;
}

// Match browser chrome to the navigation color from the theme.
const themeColor = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
if (themeColor) themeColor.content = theme.palette.primary.main;

// Apply the same MUI theme to the sign-in screen and workspace.
const root = document.getElementById('root');
if (!root) throw new Error('Missing the workspace root element.');
createRoot(root).render(<ThemeProvider theme={theme}><CssBaseline /><App /></ThemeProvider>);
