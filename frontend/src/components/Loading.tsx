import { CircularProgress, Stack, Typography } from '@mui/material';

/** Indicates that a workspace section is waiting for its initial API response. */
export function Loading() {
  return <Stack direction="row" spacing={1.5} role="status" sx={{ alignItems: 'center' }}>
    <CircularProgress size={20} aria-hidden="true" />
    <Typography color="text.secondary">Loading workspace…</Typography>
  </Stack>;
}
