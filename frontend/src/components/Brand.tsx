import { Avatar, Box, Stack, Typography } from '@mui/material';
import { Command } from 'lucide-react';

/** Displays the studio's product and company identity. */
export function Brand() {
  return <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
    <Avatar variant="rounded" sx={{ bgcolor: 'secondary.main', color: 'text.primary' }}><Command size={22} /></Avatar>
    <Box>
      <Typography sx={{ fontWeight: 750 }}>Game Maker Studio</Typography>
      <Typography variant="body2">KellettAI</Typography>
    </Box>
  </Stack>;
}
