import { useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Alert, Box, Button, Checkbox, DialogActions, DialogContent, FormControlLabel, IconButton, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { ArrowDownToLine, Bot } from 'lucide-react';
import { BuildStatus } from './BuildStatus';
import { FormDialog } from './FormDialog';
import { priorities, stages } from '../ticketOptions';
import { errorMessage } from '../client';
import type { Build, EditorModal, Feature, RequestBody, Ticket } from '../types';

/** Resizes an uploaded logo to keep project responses small and preserve transparency. */
async function encodeLogo(file: File) {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) {
    throw new Error('Choose a PNG, JPEG, or WebP image up to 5 MB.');
  }
  const image = await createImageBitmap(file).catch(() => { throw new Error('Could not read the selected logo.'); });
  try {
    // Keep even a browser's PNG fallback under the API's storage limit.
    const scale = Math.min(1, 96 / Math.max(image.width, image.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Could not prepare the selected logo.');
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/webp', 0.85);
  } finally {
    image.close();
  }
}

/** Edits a project, feature, or ticket and links an existing ticket to its recent builds. */
export function Editor({ modal, features, builds, close, save, run, download }: {
  modal: EditorModal;
  features: Feature[];
  builds: Build[];
  close: () => void;
  save: (fields: RequestBody) => Promise<void>;
  run?: (ticket: Ticket) => void;
  download: (build: Build) => Promise<void>;
}) {
  const { type, item } = modal;
  const ticket = type === 'ticket' ? item : undefined;
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const project = type === 'project';
  const newProject = project && !item?.id;
  const projectRequestId = useRef<string | null>(null);
  const name = project ? 'name' : 'title';
  const descriptionLimit = project ? 1000 : type === 'ticket' ? 4000 : 2000;
  const ticketBuilds = ticket ? builds.filter(build => build.ticketId === ticket.id).slice(0, 3) : [];

  /** Sends the submitted field values and keeps the form open when the API rejects them. */
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError('');
    try {
      const form = new FormData(event.currentTarget);
      const fields: RequestBody = {};
      for (const [key, value] of form) {
        if (typeof value === 'string' && key !== 'removeLogo') fields[key] = value;
      }
      if (project) {
        const logo = form.get('logo');
        // Leave the current logo in place when an edit includes no upload or removal.
        if (logo instanceof File && logo.name) fields.logo = await encodeLogo(logo);
        else if (form.has('removeLogo')) fields.logo = '';
      }
      if (newProject) {
        // Reuse the creation request if GitHub or the workspace API times out.
        projectRequestId.current ??= crypto.randomUUID();
        fields.requestId = projectRequestId.current;
      }
      await save(fields);
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setPending(false);
    }
  }

  return <FormDialog title={`${item?.id ? 'Edit' : 'New'} ${type}`} close={close} pending={pending}>
    <Box component="form" onSubmit={submit}>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 0.5 }}>
          <TextField label={project ? 'Project name' : 'Title'} name={name} defaultValue={(type === 'project' ? item?.name : item?.title) ?? ''}
            required autoFocus slotProps={{ htmlInput: { maxLength: project ? 80 : 100 } }} />
          <TextField label="Description" name="description" defaultValue={item?.description ?? ''} multiline minRows={3}
            slotProps={{ htmlInput: { maxLength: descriptionLimit } }} />
          {project && <TextField label="Logo" name="logo" type="file" helperText="Optional. PNG, JPEG, or WebP up to 5 MB."
            slotProps={{ inputLabel: { shrink: true }, htmlInput: { accept: 'image/png,image/jpeg,image/webp' } }} />}
          {type === 'project' && item?.logo && <FormControlLabel control={<Checkbox name="removeLogo" />} label="Remove current logo" />}
          {type === 'ticket' && <>
            <TextField select label="Feature" name="featureId" defaultValue={ticket?.featureId ?? ''}>
              <MenuItem value="">No feature</MenuItem>
              {features.map(feature => <MenuItem key={feature.id} value={feature.id}>{feature.title}</MenuItem>)}
            </TextField>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
              <TextField fullWidth select label="Status" name="status" defaultValue={ticket?.status ?? modal.status ?? 'backlog'}>
                {stages.map(stage => <MenuItem key={stage.id} value={stage.id}>{stage.label}</MenuItem>)}
              </TextField>
              <TextField fullWidth select label="Priority" name="priority" defaultValue={ticket?.priority ?? 'medium'}>
                {priorities.map(priority => <MenuItem key={priority} value={priority}>
                  {priority[0].toUpperCase() + priority.slice(1)}
                </MenuItem>)}
              </TextField>
            </Stack>
          </>}
          {ticketBuilds.length > 0 && <Stack spacing={1}>
            <Typography variant="subtitle2">Recent builds</Typography>
            {ticketBuilds.map(build => <Stack key={build.id} direction="row" spacing={1} sx={{ alignItems: 'center' }}>
              <BuildStatus status={build.status} />
              <Typography variant="body2" color="text.secondary">{new Date(build.createdAt).toLocaleString()}</Typography>
              {build.status === 'succeeded' && <IconButton title="Download .exe" aria-label="Download .exe" onClick={() => void download(build)}>
                <ArrowDownToLine size={17} />
              </IconButton>}
            </Stack>)}
          </Stack>}
          {error && <Alert severity="error">{error}</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions sx={{ flexWrap: 'wrap', gap: 0.5 }}>
        {/* The workspace supplies a run action when an AWS worker is available. */}
        {ticket && run && <Button startIcon={<Bot size={17} />} onClick={() => run(ticket)} disabled={pending} sx={{ mr: 'auto' }}>
          Run agent
        </Button>}
        <Button onClick={close} disabled={pending}>Cancel</Button>
        <Button type="submit" variant="contained" loading={pending}>{item?.id ? 'Save changes' : `Create ${type}`}</Button>
      </DialogActions>
    </Box>
  </FormDialog>;
}
