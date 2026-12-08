import { Avatar, Button, Paper, Stack, Typography } from '@mui/material';
import { Plus } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

/** Provides a first action after the backend confirms that a section is empty. */
export function Empty({ Icon, title, text, action, actionLabel }: {
  Icon: LucideIcon;
  title: string;
  text: string;
  action?: () => void;
  actionLabel?: string;
}) {
  return <Paper variant="outlined" sx={{ p: { xs: 3, sm: 5 } }}>
    <Stack spacing={1.25} sx={{ alignItems: 'center', textAlign: 'center' }}>
      <Avatar variant="rounded" sx={{ bgcolor: 'background.badge', color: 'text.primary' }}><Icon size={22} /></Avatar>
      <Typography component="h2" variant="h6">{title}</Typography>
      <Typography color="text.secondary">{text}</Typography>
      {action && <Button variant="contained" startIcon={<Plus size={16} />} onClick={action}>{actionLabel}</Button>}
    </Stack>
  </Paper>;
}
