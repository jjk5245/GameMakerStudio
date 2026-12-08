import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  Alert, AppBar, Avatar, Box, Breadcrumbs, Button, Card, CardActionArea, CardContent, Checkbox, Chip,
  CircularProgress, CssBaseline, Dialog, DialogActions, DialogContent, DialogTitle, Drawer,
  FormControlLabel, IconButton, InputAdornment, List, ListItemButton, ListItemIcon, ListItemText, MenuItem, Paper,
  Snackbar, Stack, Tab, Tabs, TextField, Toolbar, Typography,
} from '@mui/material';
import { ThemeProvider } from '@mui/material/styles';
import {
  ArrowDownToLine, ArrowLeft, ArrowRight, ArrowUpRight, Bot, CircleCheck, CircleDashed,
  CircleDot, Command, Github, Grid2X2, Layers3, LayoutGrid, LogOut, Menu, Plus, Search, Settings, X, Zap,
} from 'lucide-react';
import { connect } from './client.js';
import { theme } from './theme.js';

const stages = [
  { id: 'backlog', label: 'Backlog', Icon: CircleDashed, color: 'text.secondary' },
  { id: 'planned', label: 'Planned', Icon: CircleDot, color: 'primary.main' },
  { id: 'in_progress', label: 'In progress', Icon: CircleDot, color: 'warning.dark' },
  { id: 'done', label: 'Done', Icon: CircleCheck, color: 'success.dark' },
];
const priorities = ['low', 'medium', 'high'];
const buildStates = {
  queued: { label: 'Queued', color: 'default' },
  running: { label: 'Running', color: 'info' },
  failed: { label: 'Failed', color: 'error' },
  succeeded: { label: 'Ready', color: 'success' },
  expired: { label: 'Expired', color: 'default' },
};
const ticketDragType = 'application/x-gms-ticket';
const sidebarWidth = 240;
const noBuilds = [];

/** Converts a project or account label to short initials. */
function initials(label) {
  return label.split(/[\s@._-]+/).slice(0, 2).map(word => word[0]?.toUpperCase()).join('');
}

/** Sorts workspace records in creation order. */
function oldestFirst(left, right) {
  return left.createdAt.localeCompare(right.createdAt);
}

/** Identifies builds whose status the dashboard should continue refreshing. */
function activeBuild(build) {
  return ['queued', 'running'].includes(build.status);
}

/** Displays the studio's product and company identity. */
function Brand() {
  return <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
    <Avatar variant="rounded" sx={{ bgcolor: 'secondary.main', color: 'text.primary' }}><Command size={22} /></Avatar>
    <Box>
      <Typography fontWeight={750}>Game Maker Studio</Typography>
      <Typography variant="body2">KellettAI</Typography>
    </Box>
  </Stack>;
}

/** Shares workspace navigation between the desktop and mobile MUI drawers. */
function Sidebar({ session, projects, selected, page, open, close, choose, navigate, createProject, reportError }) {
  const items = <Stack sx={{ minHeight: '100%', p: 2, gap: 2.5 }}>
    <Brand />
    <Box component="nav" aria-label="Workspace navigation" sx={{ overflow: 'auto' }}>
      <Typography variant="overline" sx={{ px: 1 }}>Workspace</Typography>
      <List disablePadding>
        <ListItemButton selected={page === 'builds'} onClick={() => navigate('builds')}>
          <ListItemIcon><ArrowDownToLine size={18} /></ListItemIcon>
          <ListItemText primary="Builds & downloads" />
        </ListItemButton>
      </List>
      <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', mt: 2, px: 1 }}>
        <Typography variant="overline">Projects</Typography>
        <IconButton size="small" aria-label="New project" title="New project" disabled={!createProject} onClick={createProject}>
          <Plus size={17} />
        </IconButton>
      </Stack>
      <List disablePadding>
        {projects.map(project => <ListItemButton key={project.id}
          selected={selected === project.id && page !== 'builds'} onClick={() => choose(project.id)}>
          <ListItemIcon><Avatar src={project.logo || undefined} alt="" variant="rounded"
            sx={{ width: 25, height: 25, bgcolor: 'primary.dark', color: 'primary.contrastText', fontSize: 10 }}>
            {initials(project.name)}
          </Avatar></ListItemIcon>
          <ListItemText slotProps={{ primary: { noWrap: true } }} primary={project.name} />
        </ListItemButton>)}
        {createProject && !projects.length && <ListItemButton onClick={createProject}>
          <ListItemIcon><Plus size={17} /></ListItemIcon><ListItemText primary="New project" />
        </ListItemButton>}
      </List>
    </Box>
    <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mt: 'auto', pt: 2, borderTop: 1, borderColor: 'primary.light' }}>
      <Avatar sx={{ width: 32, height: 32, bgcolor: 'background.badge', color: 'text.primary', fontSize: 12 }}>
        {initials(session.email)}
      </Avatar>
      <Typography variant="body2" noWrap title={session.email} sx={{ flex: 1 }}>{session.email}</Typography>
      {/* The local workspace opens without a Cognito session. */}
      {!session.local && <IconButton size="small" title="Sign out" aria-label="Sign out"
        onClick={() => session.logout().catch(error => reportError(error.message))}>
        <LogOut size={16} />
      </IconButton>}
    </Stack>
  </Stack>;

  // Keep the sidebar foreground readable when navigation items are highlighted.
  const paper = {
    width: sidebarWidth, bgcolor: 'primary.main', color: 'primary.contrastText',
    '& .MuiIconButton-root:not(.Mui-disabled), & .MuiListItemIcon-root': { color: 'inherit' },
    '& .MuiListItemIcon-root': { minWidth: 32 },
    '& .MuiListItemButton-root': { borderRadius: 1, px: 1 },
    '& .MuiListItemButton-root.Mui-selected, & .MuiListItemButton-root:hover, & .MuiListItemButton-root.Mui-focusVisible': {
      bgcolor: 'primary.dark',
    },
  };

  return <>
    <Drawer variant="permanent" sx={{ display: { xs: 'none', md: 'block' } }} slotProps={{ paper: { sx: paper } }}>
      {items}
    </Drawer>
    <Drawer open={open} onClose={close} sx={{ display: { xs: 'block', md: 'none' } }} slotProps={{ paper: { sx: paper } }}>
      {items}
    </Drawer>
  </>;
}

/** Shows a consistent status for the latest ticket run and the build list. */
function BuildStatus({ status }) {
  const { label, color } = buildStates[status] ?? { label: status, color: 'default' };
  return <Chip size="small" variant="outlined" color={color} label={label} />;
}

/** Opens a ticket for editing and lets its board card be dragged to another stage. */
function TicketCard({ ticket, feature, build, open, clearDropTarget }) {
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

/** Filters the current project's tickets and groups them into drop targets by status. */
function Board({ tickets, features, builds, openTicket, newTicket, moveTicket }) {
  const [search, setSearch] = useState('');
  const [featureId, setFeatureId] = useState('');
  const [over, setOver] = useState('');
  const query = search.trim().toLowerCase();
  const visible = tickets.filter(ticket => (!featureId || ticket.featureId === featureId)
    && `${ticket.title} ${ticket.description ?? ''}`.toLowerCase().includes(query));

  /** Accepts only this board's ticket payload and leaves unchanged tickets alone. */
  function drop(event, status) {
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
          onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOver(''); }}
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

/** Lists project features with counts derived from the loaded tickets. */
function Features({ features, tickets, edit, add }) {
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

/** Displays builds and requests a fresh download link when a build is ready. */
function Builds({ builds, download }) {
  if (!builds.length) return <Empty Icon={ArrowDownToLine} title="No builds yet" text="Run an agent from a ticket to build a Windows executable." />;
  return <Stack spacing={1.5}>{builds.map(build => <Paper key={build.id} component="article" variant="outlined" sx={{ p: 2 }}>
    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ alignItems: { xs: 'flex-start', sm: 'center' } }}>
      <Avatar variant="rounded" sx={{ bgcolor: 'background.badge', color: 'text.primary' }}><Bot size={19} /></Avatar>
      <Box sx={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
        <Typography component="h2" variant="subtitle1" fontWeight={700}>{build.ticketTitle}</Typography>
        <Typography variant="body2" color="text.secondary">{build.projectName} · {new Date(build.createdAt).toLocaleString()}</Typography>
        {build.message && <Typography variant="body2">{build.message}</Typography>}
      </Box>
      <BuildStatus status={build.status} />
      {build.status === 'succeeded' && <Button variant="outlined" startIcon={<ArrowDownToLine size={16} />}
        onClick={() => void download(build)}>Download .exe</Button>}
    </Stack>
  </Paper>)}</Stack>;
}

/** Provides a first action after the backend confirms that a section is empty. */
function Empty({ Icon, title, text, action, actionLabel }) {
  return <Paper variant="outlined" sx={{ p: { xs: 3, sm: 5 } }}>
    <Stack spacing={1.25} sx={{ alignItems: 'center', textAlign: 'center' }}>
      <Avatar variant="rounded" sx={{ bgcolor: 'background.badge', color: 'text.primary' }}><Icon size={22} /></Avatar>
      <Typography component="h2" variant="h6">{title}</Typography>
      <Typography color="text.secondary">{text}</Typography>
      {action && <Button variant="contained" startIcon={<Plus size={16} />} onClick={action}>{actionLabel}</Button>}
    </Stack>
  </Paper>;
}

/** Indicates that a workspace section is waiting for its initial API response. */
function Loading() {
  return <Stack direction="row" spacing={1.5} role="status" sx={{ alignItems: 'center' }}>
    <CircularProgress size={20} aria-hidden="true" />
    <Typography color="text.secondary">Loading workspace…</Typography>
  </Stack>;
}

/** Keeps dialog focus and closing behavior consistent during mutations. */
function FormDialog({ title, close, pending, children }) {
  return <Dialog open fullWidth maxWidth="sm" aria-labelledby="editor-title"
    onClose={pending ? undefined : close}>
    <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
      <DialogTitle id="editor-title">{title}</DialogTitle>
      <IconButton title="Close dialog" aria-label="Close dialog" onClick={close} disabled={pending} sx={{ mr: 2 }}>
        <X size={19} />
      </IconButton>
    </Stack>
    {children}
  </Dialog>;
}

/** Resizes an uploaded logo to keep project responses small and preserve transparency. */
async function encodeLogo(file) {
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
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/webp', 0.85);
  } finally {
    image.close();
  }
}

/** Edits a project, feature, or ticket and links an existing ticket to its recent builds. */
function Editor({ modal, features, builds, close, save, run, download }) {
  const { type, item = {}, status } = modal;
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const project = type === 'project';
  const newProject = project && !item.id;
  const projectRequestId = useRef(null);
  const ticket = type === 'ticket';
  const name = project ? 'name' : 'title';
  const descriptionLimit = project ? 1000 : ticket ? 4000 : 2000;
  const ticketBuilds = ticket && item.id ? builds.filter(build => build.ticketId === item.id).slice(0, 3) : [];

  /** Sends the submitted field values and keeps the form open when the API rejects them. */
  async function submit(event) {
    event.preventDefault();
    setPending(true);
    setError('');
    try {
      const fields = Object.fromEntries(new FormData(event.currentTarget));
      if (project) {
        const { logo, removeLogo } = fields;
        // Leave the current logo in place when an edit includes no upload or removal.
        delete fields.logo;
        delete fields.removeLogo;
        if (logo?.name) fields.logo = await encodeLogo(logo);
        else if (removeLogo) fields.logo = '';
      }
      if (newProject) {
        // Reuse the creation request if GitHub or the workspace API times out.
        projectRequestId.current ??= crypto.randomUUID();
        fields.requestId = projectRequestId.current;
      }
      await save(fields);
    } catch (error) {
      setError(error.message);
    } finally {
      setPending(false);
    }
  }

  return <FormDialog title={`${item.id ? 'Edit' : 'New'} ${type}`} close={close} pending={pending}>
    <Box component="form" onSubmit={submit}>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 0.5 }}>
          <TextField label={project ? 'Project name' : 'Title'} name={name} defaultValue={item[name] ?? ''}
            required autoFocus slotProps={{ htmlInput: { maxLength: project ? 80 : 100 } }} />
          <TextField label="Description" name="description" defaultValue={item.description ?? ''} multiline minRows={3}
            slotProps={{ htmlInput: { maxLength: descriptionLimit } }} />
          {project && <TextField label="Logo" name="logo" type="file" helperText="Optional. PNG, JPEG, or WebP up to 5 MB."
            slotProps={{ inputLabel: { shrink: true }, htmlInput: { accept: 'image/png,image/jpeg,image/webp' } }} />}
          {project && item.logo && <FormControlLabel control={<Checkbox name="removeLogo" />} label="Remove current logo" />}
          {ticket && <>
            <TextField select label="Feature" name="featureId" defaultValue={item.featureId ?? ''}>
              <MenuItem value="">No feature</MenuItem>
              {features.map(feature => <MenuItem key={feature.id} value={feature.id}>{feature.title}</MenuItem>)}
            </TextField>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
              <TextField fullWidth select label="Status" name="status" defaultValue={item.status ?? status ?? 'backlog'}>
                {stages.map(stage => <MenuItem key={stage.id} value={stage.id}>{stage.label}</MenuItem>)}
              </TextField>
              <TextField fullWidth select label="Priority" name="priority" defaultValue={item.priority ?? 'medium'}>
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
        {ticket && item.id && run && <Button startIcon={<Bot size={17} />} onClick={() => run(item)} disabled={pending} sx={{ mr: 'auto' }}>
          Run agent
        </Button>}
        <Button onClick={close} disabled={pending}>Cancel</Button>
        <Button type="submit" variant="contained" loading={pending}>{item.id ? 'Save changes' : `Create ${type}`}</Button>
      </DialogActions>
    </Box>
  </FormDialog>;
}

/** Collects the run prompt and agent token and keeps the request ID across retries. */
function RunDialog({ ticket, project, close, back, submitRun }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const requestId = useRef(null);

  /** Queues the ticket with its prompt and agent token. */
  async function submit(event) {
    event.preventDefault();
    setPending(true);
    setError('');
    try {
      requestId.current ??= crypto.randomUUID();
      const fields = Object.fromEntries(new FormData(event.currentTarget));
      await submitRun({ ...fields, requestId: requestId.current });
    } catch (error) {
      setError(error.message);
    } finally {
      setPending(false);
    }
  }

  return <FormDialog title="Run agent" close={close} pending={pending}>
    <Box component="form" autoComplete="off" onSubmit={submit}>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 0.5 }}>
          <Typography fontWeight={700} sx={{ overflowWrap: 'anywhere' }}>{ticket.title}</Typography>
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

/** Coordinates backend loads, project navigation, and workspace mutations. */
function Workspace({ session }) {
  const { request } = session;
  const [projects, setProjects] = useState(null);
  const [selected, setSelected] = useState('');
  const [page, setPage] = useState('board');
  const [data, setData] = useState(null);
  const [buildRecords, setBuilds] = useState(null);
  const [modal, setModal] = useState(null);
  const [loadErrors, setLoadErrors] = useState({});
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [mobile, setMobile] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const project = data?.project.id === selected ? data.project : null;
  const features = project ? data.features : [];
  const tickets = project ? data.tickets : [];
  const builds = buildRecords ?? noBuilds;
  const live = builds.some(activeBuild);
  const visibleLoadError = page === 'builds' ? loadErrors.builds
    : loadErrors.projects || (loadErrors.detail?.id === selected ? loadErrors.detail.message : '');

  useEffect(() => {
    let current = true;
    request('/projects').then(items => {
      if (!current) return;
      items.sort(oldestFirst);
      setProjects(items);
      setSelected(previous => items.some(item => item.id === previous) ? previous : items[0]?.id ?? '');
      setLoadErrors(previous => ({ ...previous, projects: '' }));
    }).catch(error => {
      if (current) setLoadErrors(previous => ({ ...previous, projects: error.message }));
    });
    return () => { current = false; };
  }, [request, refresh]);

  useEffect(() => {
    if (!selected) return;
    let current = true;
    // Ignore a late response for a project the user has already navigated away from.
    request(`/projects/${selected}`).then(result => {
      if (!current) return;
      setData({ ...result, tickets: result.tickets.sort(oldestFirst), features: result.features.sort(oldestFirst) });
      setLoadErrors(previous => ({ ...previous, detail: null }));
    }).catch(error => {
      if (current) setLoadErrors(previous => ({ ...previous, detail: { id: selected, message: error.message } }));
    });
    return () => { current = false; };
  }, [request, selected, refresh]);

  useEffect(() => {
    let current = true;
    let timer;

    /** Polls active builds without overlapping requests when the API is slow. */
    async function loadBuilds() {
      try {
        const items = await request('/builds');
        if (!current) return;
        // A just-queued job can take a moment to appear in DynamoDB's build index.
        setBuilds(previous => [...items, ...(previous ?? []).filter(build => activeBuild(build)
          && Date.now() - Date.parse(build.createdAt) < 2 * 60 * 60 * 1000
          && !items.some(item => item.id === build.id))].sort((a, b) => oldestFirst(b, a)));
        setLoadErrors(previous => ({ ...previous, builds: '' }));
      } catch (error) {
        if (current) setLoadErrors(previous => ({ ...previous, builds: error.message }));
      } finally {
        if (current && live) timer = setTimeout(loadBuilds, 4000);
      }
    }

    void loadBuilds();
    return () => { current = false; clearTimeout(timer); };
  }, [request, live, refresh]);

  /** Opens a workspace view and closes the mobile navigation. */
  function navigate(view) {
    setPage(view);
    setMobile(false);
  }

  /** Switches projects and returns to the project board. */
  function choose(id) {
    setSelected(id);
    setError('');
    navigate('board');
  }

  /** Opens the relevant editor with its existing values or creation defaults. */
  function edit(type, item, status) {
    setModal({ type, item, status });
    setMobile(false);
  }

  /** Updates the visible records from the API's saved response. */
  async function save(fields) {
    const { item, type } = modal;
    if (type === 'project') {
      const saved = await request(item ? `/projects/${item.id}` : '/projects', item ? 'PATCH' : 'POST', fields);
      // A retried creation can return a project already present in the sidebar.
      setProjects(previous => previous.some(project => project.id === saved.id)
        ? previous.map(project => project.id === saved.id ? saved : project)
        : [...previous, saved]);
      if (!item) {
        setData({ project: saved, features: [], tickets: [] });
        choose(saved.id);
      } else {
        setData(current => current?.project.id === saved.id ? { ...current, project: saved } : current);
      }
    } else {
      const collection = `${type}s`;
      const parent = `/projects/${selected}/${collection}`;
      const saved = await request(item ? `${parent}/${item.id}` : parent, item ? 'PATCH' : 'POST', fields);
      setData(current => current?.project.id === selected ? {
        ...current, [collection]: item ? current[collection].map(record => record.id === saved.id ? saved : record) : [...current[collection], saved],
      } : current);
    }
    setModal(null);
    setNotice(item ? 'Changes saved.' : `${type[0].toUpperCase() + type.slice(1)} created.`);
  }

  /** Persists a drag-and-drop status change using the ticket update route. */
  async function moveTicket(ticket, status) {
    try {
      const saved = await request(`/projects/${selected}/tickets/${ticket.id}`, 'PATCH', { status });
      setData(current => current?.project.id === selected ? {
        ...current, tickets: current.tickets.map(record => record.id === saved.id ? saved : record),
      } : current);
    } catch (error) {
      setError(error.message);
    }
  }

  /** Queues a build and switches to its progress view. */
  async function submitRun(fields) {
    const build = await request(`/projects/${selected}/tickets/${modal.item.id}/jobs`, 'POST', fields);
    setBuilds(previous => [build, ...(previous ?? []).filter(item => item.id !== build.id)]);
    setModal(null);
    navigate('builds');
    setNotice('Build submitted.');
  }

  /** Uses the returned signed URL as a direct browser download. */
  async function download(build) {
    try {
      const { url } = await request(`/projects/${build.projectId}/tickets/${build.ticketId}/jobs/${build.id}/download`);
      window.location.assign(url);
    } catch (error) {
      setError(error.message);
    }
  }

  /** Retries failed workspace reads while preserving any records already loaded. */
  function retry() {
    setError('');
    setLoadErrors({});
    setRefresh(value => value + 1);
  }

  const title = page === 'builds' ? 'Builds & downloads' : project?.name ?? 'Projects';
  const HeadingIcon = page === 'builds' ? ArrowDownToLine : Zap;
  const canCreateProject = Boolean(projects);

  return <Box sx={{ minHeight: '100dvh', pl: { md: `${sidebarWidth}px` } }}>
    <Sidebar session={session} projects={projects ?? []} selected={selected} page={page} open={mobile}
      close={() => setMobile(false)} navigate={navigate} choose={choose} createProject={canCreateProject ? () => edit('project') : undefined}
      reportError={setError} />
    <AppBar position="sticky" color="inherit" elevation={0} sx={{ borderBottom: 1, borderColor: 'divider' }}>
      <Toolbar sx={{ gap: 1.5 }}>
        <IconButton aria-label="Open navigation" onClick={() => setMobile(true)} sx={{ display: { md: 'none' } }} edge="start">
          <Menu size={22} />
        </IconButton>
        <Breadcrumbs aria-label="Current workspace location" sx={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
          <Typography variant="body2" color="text.secondary">Workspace</Typography>
          <Typography variant="body2" fontWeight={700}>{title}</Typography>
        </Breadcrumbs>
        <Button variant="outlined" startIcon={<Plus size={16} />} onClick={() => edit('project')} disabled={!canCreateProject}
          sx={{ flex: 'none', display: { xs: 'none', sm: 'inline-flex' } }}>New project</Button>
      </Toolbar>
    </AppBar>
    <Stack component="main" spacing={2.5} sx={{ p: { xs: 2, sm: 3, lg: 4 }, maxWidth: 1640, mx: 'auto' }}>
      {(error || visibleLoadError) && <Alert severity="error" action={<Stack direction="row" sx={{ alignItems: 'center' }}>
        <Button color="inherit" size="small" onClick={retry}>Retry</Button>
        {error && <IconButton color="inherit" size="small" aria-label="Dismiss error" onClick={() => setError('')}><X size={17} /></IconButton>}
      </Stack>}>{error || visibleLoadError}</Alert>}
      {(page === 'builds' || project) && <Stack direction={{ xs: 'column', lg: 'row' }} spacing={2} sx={{ alignItems: { lg: 'center' } }}>
        <Stack direction="row" spacing={2} sx={{ alignItems: 'center', flex: 1, minWidth: 0 }}>
          <Avatar src={page === 'builds' ? undefined : project.logo || undefined} alt="" variant="rounded"
            sx={{ width: 52, height: 52, bgcolor: 'background.badge', color: 'text.primary' }}><HeadingIcon size={25} /></Avatar>
          <Box sx={{ minWidth: 0, overflowWrap: 'anywhere' }}>
            <Typography component="h1" variant="h4">{title}</Typography>
            <Typography color="text.secondary">{page === 'builds' ? 'Track agent jobs and download Windows builds.' : project.description}</Typography>
          </Box>
        </Stack>
        {page !== 'builds' && <Stack direction="row" useFlexGap spacing={1} sx={{ flexWrap: 'wrap' }}>
          <Button href={project.repository} target="_blank" rel="noreferrer" variant="outlined"
            startIcon={<Github size={17} />} endIcon={<ArrowUpRight size={14} />}>Repository</Button>
          <Button variant="contained" startIcon={<Plus size={17} />} onClick={() => edit(page === 'features' ? 'feature' : 'ticket')}>
            {page === 'features' ? 'New feature' : 'New ticket'}
          </Button>
        </Stack>}
      </Stack>}
      {page === 'builds' && (buildRecords ? <Builds builds={builds} download={download} /> : !visibleLoadError && <Loading />)}
      {page !== 'builds' && project && <>
        <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap' }}>
          <Chip icon={<Layers3 size={15} />} size="small" label={`${features.length} ${features.length === 1 ? 'feature' : 'features'}`} />
          <Chip icon={<LayoutGrid size={15} />} size="small" label={`${tickets.length} ${tickets.length === 1 ? 'ticket' : 'tickets'}`} />
          <Chip icon={<CircleCheck size={15} />} size="small" label={`${tickets.filter(ticket => ticket.status === 'done').length} completed`} />
        </Stack>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center', borderBottom: 1, borderColor: 'divider' }}>
          <Tabs value={page} onChange={(_, value) => navigate(value)} aria-label="Project views">
            <Tab id="board-tab" aria-controls="project-view" value="board" label="Board" />
            <Tab id="features-tab" aria-controls="project-view" value="features" label="Features" />
          </Tabs>
          <Button startIcon={<Settings size={16} />} onClick={() => edit('project', project)}>Settings</Button>
        </Stack>
        <Box role="tabpanel" id="project-view" aria-labelledby={`${page}-tab`}>
          {page === 'features'
            ? <Features features={features} tickets={tickets} edit={item => edit('feature', item)} add={() => edit('feature')} />
            : <Board key={project.id} features={features} tickets={tickets} builds={builds.filter(build => build.projectId === project.id)}
              openTicket={item => edit('ticket', item)} newTicket={status => edit('ticket', undefined, status)} moveTicket={moveTicket} />}
        </Box>
      </>}
      {page !== 'builds' && !project && !visibleLoadError && (
        projects && !selected ? <Empty Icon={Grid2X2} title="Create your first project"
          text="Create a project with its own GitHub repository." action={() => edit('project')} actionLabel="New project" />
          : <Loading />
      )}
    </Stack>
    {modal?.type === 'run' && <RunDialog ticket={modal.item} project={project} close={() => setModal(null)}
      back={() => edit('ticket', modal.item)} submitRun={submitRun} />}
    {modal && modal.type !== 'run' && <Editor key={`${modal.type}:${modal.item?.id ?? ''}`} modal={modal} features={features} builds={builds}
      close={() => setModal(null)} save={save} run={session.local ? undefined : item => setModal({ type: 'run', item })} download={download} />}
    <Snackbar key={notice} open={Boolean(notice)} autoHideDuration={4000} onClose={() => setNotice('')} message={notice} />
  </Box>;
}

/** Loads the backend session or presents the Google sign-in button. */
function App() {
  const [session, setSession] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { connect().then(setSession).catch(error => setError(error.message)); }, []);
  if (session?.email) return <Workspace session={session} />;
  return <Box component="main" sx={{ minHeight: '100dvh', display: 'grid', placeItems: 'center', p: 2 }}>
    <Paper variant="outlined" sx={{ p: { xs: 3, sm: 4 }, width: '100%', maxWidth: 480 }}>
      <Stack spacing={2.5} sx={{ alignItems: 'flex-start' }}>
        <Brand />
        <Box>
          <Typography component="h1" variant="h4">Your game workspace</Typography>
          <Typography color="text.secondary" sx={{ mt: 1 }}>Plan features, assign tickets to agents, and download Windows builds.</Typography>
        </Box>
        {error && <Alert severity="error">{error}</Alert>}
        {session ? <Button variant="contained" endIcon={<ArrowRight size={17} />}
          onClick={() => session.login().catch(error => setError(error.message))}>Sign in with Google</Button>
          : error ? <Button variant="outlined" onClick={() => window.location.reload()}>Reload</Button> : <Loading />}
      </Stack>
    </Paper>
  </Box>;
}

// Match browser chrome to the navigation color from the theme.
document.querySelector('meta[name="theme-color"]').content = theme.palette.primary.main;

// Apply the same MUI theme to the sign-in screen and workspace.
createRoot(document.getElementById('root')).render(
  <ThemeProvider theme={theme}><CssBaseline /><App /></ThemeProvider>,
);
