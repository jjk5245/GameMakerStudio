import { Card, CardActionArea, CardContent, Chip, Stack, Typography } from '@mui/material';
import { BuildStatus } from './BuildStatus';
import type { Build, Feature, Ticket } from '../types';

export const ticketDragType = 'application/x-gms-ticket';

/** Opens a ticket for editing and lets its board card be dragged to another stage. */
export function TicketCard({ ticket, feature, build, open, clearDropTarget }: {
  ticket: Ticket;
  feature?: Feature;
  build?: Build;
  open: (ticket: Ticket) => void;
  clearDropTarget: () => void;
}) {
  return <Card variant="outlined">
    <CardActionArea draggable onDragStart={event => {
      event.dataTransfer.setData(ticketDragType, ticket.id);
      event.dataTransfer.effectAllowed = 'move';
    }} onDragEnd={clearDropTarget} onClick={() => open(ticket)}>
      <CardContent sx={{ p: 1.5, overflowWrap: 'anywhere' }}>
        <Stack spacing={1}>
          <Typography component="h3" variant="subtitle2">{ticket.title}</Typography>
          {ticket.description && <Typography variant="body2" color="text.secondary" sx={{
            display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden',
          }}>{ticket.description}</Typography>}
          <Stack direction="row" useFlexGap spacing={0.5} sx={{ flexWrap: 'wrap' }}>
            {feature && <Chip size="small" label={feature.title} sx={{ maxWidth: '100%' }} />}
            <Chip size="small" variant="outlined" label={`${ticket.priority} priority`}
              color={ticket.priority === 'high' ? 'error' : ticket.priority === 'medium' ? 'warning' : 'default'} />
            {build && <BuildStatus status={build.status} />}
          </Stack>
        </Stack>
      </CardContent>
    </CardActionArea>
  </Card>;
}
