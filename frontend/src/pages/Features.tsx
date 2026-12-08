import { Box, Card, CardActionArea, CardContent, Stack, Typography } from '@mui/material';
import { Layers3 } from 'lucide-react';
import { Empty } from '../components/Empty';
import type { Feature, Ticket } from '../types';

/** Lists project features with counts derived from the loaded tickets. */
export function Features({ features, tickets, edit, add }: {
  features: Feature[];
  tickets: Ticket[];
  edit: (feature: Feature) => void;
  add: () => void;
}) {
  if (!features.length) return <Empty Icon={Layers3} title="No features yet" text="Create a feature to group related tickets." action={add} actionLabel="New feature" />;
  return <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 230px), 1fr))' }}>
    {features.map(feature => <Card key={feature.id} variant="outlined">
      <CardActionArea onClick={() => edit(feature)} sx={{ height: '100%' }}>
        <CardContent>
          <Stack spacing={1}>
            <Box component={Layers3} size={20} sx={{ color: 'primary.main' }} />
            <Typography component="h2" variant="h6" sx={{ overflowWrap: 'anywhere' }}>{feature.title}</Typography>
            {feature.description && <Typography variant="body2" color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>{feature.description}</Typography>}
            <Typography variant="body2" color="primary">
              {tickets.filter(ticket => ticket.featureId === feature.id).length} tickets
            </Typography>
          </Stack>
        </CardContent>
      </CardActionArea>
    </Card>)}
  </Box>;
}
