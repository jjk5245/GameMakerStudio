import { Chip } from '@mui/material';
import type { ChipProps } from '@mui/material';

const buildStates: Partial<Record<string, { label: string; color: ChipProps['color'] }>> = {
  queued: { label: 'Queued', color: 'default' },
  running: { label: 'Running', color: 'info' },
  failed: { label: 'Failed', color: 'error' },
  succeeded: { label: 'Ready', color: 'success' },
  expired: { label: 'Expired', color: 'default' },
};

/** Shows a consistent status for the latest ticket run and the build list. */
export function BuildStatus({ status }: { status: string }) {
  const { label, color } = buildStates[status] ?? { label: status, color: 'default' };
  return <Chip size="small" variant="outlined" color={color} label={label} />;
}
