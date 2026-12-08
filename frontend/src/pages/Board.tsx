import { useState } from 'react';
import type { DragEvent } from 'react';
import { Box, Button, Chip, InputAdornment, MenuItem, Paper, Stack, TextField, Typography } from '@mui/material';
import { Plus, Search } from 'lucide-react';
import { TicketCard, ticketDragType } from '../components/TicketCard';
import { stages } from '../ticketOptions';
import type { Build, Feature, Ticket, TicketStatus } from '../types';

/** Filters the current project's tickets and groups them into drop targets by status. */
export function Board({ tickets, features, builds, openTicket, newTicket, moveTicket }: {
  tickets: Ticket[];
  features: Feature[];
  builds: Build[];
  openTicket: (ticket: Ticket) => void;
  newTicket: (status: TicketStatus) => void;
  moveTicket: (ticket: Ticket, status: TicketStatus) => Promise<void>;
}) {
  const [search, setSearch] = useState('');
  const [featureId, setFeatureId] = useState('');
  const [over, setOver] = useState('');
  const query = search.trim().toLowerCase();
  const visible = tickets.filter(ticket => (!featureId || ticket.featureId === featureId)
    && `${ticket.title} ${ticket.description ?? ''}`.toLowerCase().includes(query));

  /** Accepts only this board's ticket payload and leaves unchanged tickets alone. */
  function drop(event: DragEvent<HTMLElement>, status: TicketStatus) {
    event.preventDefault();
    setOver('');
    const ticket = tickets.find(item => item.id === event.dataTransfer.getData(ticketDragType));
    if (ticket && ticket.status !== status) void moveTicket(ticket, status);
  }

  return <Stack component="section" aria-label="Ticket board" spacing={2}>
    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
      <TextField size="small" label="Search tickets" value={search} onChange={event => setSearch(event.target.value)}
        slotProps={{ input: { startAdornment: <InputAdornment position="start"><Search size={16} /></InputAdornment> } }} />
      <TextField select size="small" label="Filter by feature" value={featureId} onChange={event => setFeatureId(event.target.value)}
        sx={{ minWidth: 160 }}>
        <MenuItem value="">All features</MenuItem>
        {features.map(feature => <MenuItem key={feature.id} value={feature.id}>{feature.title}</MenuItem>)}
      </TextField>
    </Stack>
    <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, minmax(0, 1fr))', lg: 'repeat(4, minmax(0, 1fr))' },
      gap: 1.5, alignItems: 'start' }}>
      {stages.map(({ id, label, Icon, color }) => {
        const column = visible.filter(ticket => ticket.status === id);
        // Highlight only the column currently accepting the dragged ticket.
        const isDropTarget = over === id;
        return <Paper key={id} component="section" aria-label={label} variant="outlined"
          sx={{ p: 1.25, bgcolor: isDropTarget ? 'background.boardDropTarget' : 'background.board',
            borderColor: isDropTarget ? 'secondary.main' : 'divider' }}
          onDragOver={event => {
            if (event.dataTransfer.types.includes(ticketDragType)) {
              event.preventDefault();
              event.dataTransfer.dropEffect = 'move';
              setOver(id);
            }
          }}
          onDragLeave={event => { if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) setOver(''); }}
          onDrop={event => drop(event, id)}>
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mb: 1 }}>
            <Box component={Icon} size={17} sx={{ color, flex: 'none' }} />
            <Typography component="h2" variant="subtitle2">{label}</Typography>
            <Chip size="small" label={column.length} />
          </Stack>
          <Stack spacing={1}>
            {column.map(ticket => <TicketCard key={ticket.id} ticket={ticket}
              feature={features.find(feature => feature.id === ticket.featureId)}
              build={builds.find(build => build.ticketId === ticket.id)}
              open={openTicket} clearDropTarget={() => setOver('')} />)}
            <Button startIcon={<Plus size={16} />} onClick={() => newTicket(id)} aria-label={`Add ticket to ${label}`}
              sx={{ color: 'primary.dark' }}>
              Add ticket
            </Button>
          </Stack>
        </Paper>;
      })}
    </Box>
  </Stack>;
}
