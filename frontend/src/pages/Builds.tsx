import { Avatar, Box, Button, Paper, Stack, Typography } from '@mui/material';
import { ArrowDownToLine, Bot } from 'lucide-react';
import { BuildStatus } from '../components/BuildStatus';
import { Empty } from '../components/Empty';
import type { Build } from '../types';

/** Displays builds and requests a fresh download link when a build is ready. */
export function Builds({ builds, download }: { builds: Build[]; download: (build: Build) => Promise<void> }) {
  if (!builds.length) return <Empty Icon={ArrowDownToLine} title="No builds yet" text="Run an agent from a ticket to build a Windows executable." />;
  return <Stack spacing={1.5}>{builds.map(build => <Paper key={build.id} component="article" variant="outlined" sx={{ p: 2 }}>
    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ alignItems: { xs: 'flex-start', sm: 'center' } }}>
      <Avatar variant="rounded" sx={{ bgcolor: 'background.badge', color: 'text.primary' }}><Bot size={19} /></Avatar>
      <Box sx={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
        <Typography component="h2" variant="subtitle1" sx={{ fontWeight: 700 }}>{build.ticketTitle}</Typography>
        <Typography variant="body2" color="text.secondary">{build.projectName} · {new Date(build.createdAt).toLocaleString()}</Typography>
        {build.message && <Typography variant="body2">{build.message}</Typography>}
      </Box>
      <BuildStatus status={build.status} />
      {build.status === 'succeeded' && <Button variant="outlined" startIcon={<ArrowDownToLine size={16} />}
        onClick={() => void download(build)}>Download .exe</Button>}
    </Stack>
  </Paper>)}</Stack>;
}
