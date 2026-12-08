import { useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Alert, Box, Button, DialogActions, DialogContent, Stack, TextField, Typography } from '@mui/material';
import { ArrowLeft, Github, Zap } from 'lucide-react';
import { FormDialog } from './FormDialog';
import { errorMessage } from '../client';
import type { Project, RequestBody, Ticket } from '../types';

/** Collects the run prompt and agent token and keeps the request ID across retries. */
export function RunDialog({ ticket, project, close, back, submitRun }: {
  ticket: Ticket;
  project: Project;
  close: () => void;
  back: () => void;
  submitRun: (fields: RequestBody) => Promise<void>;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const requestId = useRef<string | null>(null);

  /** Queues the ticket with its prompt and agent token. */
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError('');
    try {
      requestId.current ??= crypto.randomUUID();
      const form = new FormData(event.currentTarget);
      await submitRun({
        prompt: String(form.get('prompt') ?? ''),
        agentToken: String(form.get('agentToken') ?? ''),
        requestId: requestId.current,
      });
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setPending(false);
    }
  }

  return <FormDialog title="Run agent" close={close} pending={pending}>
    <Box component="form" autoComplete="off" onSubmit={submit}>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 0.5 }}>
          <Typography sx={{ fontWeight: 700, overflowWrap: 'anywhere' }}>{ticket.title}</Typography>
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
            <Github size={17} /><Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>{project.repository.replace('https://github.com/', '')}</Typography>
          </Stack>
          <TextField label="Prompt" name="prompt" multiline minRows={6} required autoFocus
            defaultValue={[ticket.title, ticket.description].filter(Boolean).join('\n\n')} slotProps={{ htmlInput: { maxLength: 12000 } }} />
          <TextField label="Agent token" name="agentToken" type="password" autoComplete="new-password" required
            slotProps={{ htmlInput: { maxLength: 2048 } }} />
          {error && <Alert severity="error">{error}</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button startIcon={<ArrowLeft size={16} />} onClick={back} disabled={pending} sx={{ mr: 'auto' }}>Back</Button>
        <Button type="submit" variant="contained" startIcon={<Zap size={16} />} loading={pending}>Queue build</Button>
      </DialogActions>
    </Box>
  </FormDialog>;
}
