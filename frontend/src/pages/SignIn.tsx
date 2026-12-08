import { Alert, Box, Button, Paper, Stack, Typography } from '@mui/material';
import { ArrowRight } from 'lucide-react';
import { Brand } from '../components/Brand';
import { Loading } from '../components/Loading';
import { errorMessage } from '../client';
import type { Session } from '../client';


/** Presents Google sign-in and reports connection failures. */
export function SignIn({ session, error, setError }: {
  session: Session | null; error: string; setError: (message: string) => void;
}) {
  return <Box component="main" sx={{ minHeight: '100dvh', display: 'grid', placeItems: 'center', p: 2 }}>
    <Paper variant="outlined" sx={{ p: { xs: 3, sm: 4 }, width: '100%', maxWidth: 480 }}>
      <Stack spacing={2.5} sx={{ alignItems: 'flex-start' }}>
        <Brand />
        <Box>
          <Typography component="h1" variant="h4">Your game workspace</Typography>
          <Typography color="text.secondary" sx={{ mt: 1 }}>Plan features, assign tickets to agents, and download Windows builds.</Typography>
        </Box>
        {error && <Alert severity="error">{error}</Alert>}
        {session?.login ? <Button variant="contained" endIcon={<ArrowRight size={17} />}
          onClick={() => session.login?.().catch(error => setError(errorMessage(error)))}>Sign in with Google</Button>
          : error ? <Button variant="outlined" onClick={() => window.location.reload()}>Reload</Button> : <Loading />}
      </Stack>
    </Paper>
  </Box>;
}
