import { useEffect, useState } from 'react';
import { Alert, AppBar, Avatar, Box, Breadcrumbs, Button, Chip, IconButton, Snackbar, Stack, Tab, Tabs, Toolbar, Typography } from '@mui/material';
import { ArrowDownToLine, ArrowUpRight, CircleCheck, Github, Grid2X2, Layers3, LayoutGrid, Menu, Plus, Settings, X, Zap } from 'lucide-react';
import { Sidebar, sidebarWidth } from '../components/Sidebar';
import { Editor } from '../components/Editor';
import { Empty } from '../components/Empty';
import { Loading } from '../components/Loading';
import { RunDialog } from '../components/RunDialog';
import { Board } from './Board';
import { Builds } from './Builds';
import { Features } from './Features';
import { errorMessage } from '../client';
import type { WorkspaceSession } from '../client';
import type { Build, EditorModal, Feature, Modal, Page, Project, ProjectDetail, RequestBody, Ticket, TicketStatus } from '../types';

const noBuilds: Build[] = [];

/** Sorts workspace records in creation order. */
function oldestFirst(left: { createdAt: string }, right: { createdAt: string }) {
  return left.createdAt.localeCompare(right.createdAt);
}

/** Identifies builds whose status the dashboard should continue refreshing. */
function activeBuild(build: Build) {
  return ['queued', 'running'].includes(build.status);
}

/** Updates one collection without disturbing the display order of existing records. */
function saveRecord<Item extends { id: string }>(items: Item[], saved: Item, editing: boolean) {
  return editing ? items.map(item => item.id === saved.id ? saved : item) : [...items, saved];
}

/** Coordinates backend loads, project navigation, and workspace mutations. */
export function Workspace({ session }: { session: WorkspaceSession }) {
  const { request } = session;
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [selected, setSelected] = useState('');
  const [page, setPage] = useState<Page>('board');
  const [data, setData] = useState<ProjectDetail | null>(null);
  const [buildRecords, setBuilds] = useState<Build[] | null>(null);
  const [modal, setModal] = useState<Modal | null>(null);
  const [loadErrors, setLoadErrors] = useState<{ projects?: string; builds?: string; detail?: { id: string; message: string } | null }>({});
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [mobile, setMobile] = useState(false);
  const [refresh, setRefresh] = useState(0);
  // Only show detail that belongs to the current sidebar selection.
  const detail = data?.project.id === selected ? data : null;
  const project = detail?.project;
  const features = detail?.features ?? [];
  const tickets = detail?.tickets ?? [];
  const builds = buildRecords ?? noBuilds;
  const live = builds.some(activeBuild);
  const visibleLoadError = page === 'builds' ? loadErrors.builds
    : loadErrors.projects || (loadErrors.detail?.id === selected ? loadErrors.detail.message : '');

  useEffect(() => {
    let current = true;
    request<Project[]>('/projects').then(items => {
      if (!current) return;
      items.sort(oldestFirst);
      setProjects(items);
      setSelected(previous => items.some(item => item.id === previous) ? previous : items[0]?.id ?? '');
      setLoadErrors(previous => ({ ...previous, projects: '' }));
    }).catch(error => {
      if (current) setLoadErrors(previous => ({ ...previous, projects: errorMessage(error) }));
    });
    return () => { current = false; };
  }, [request, refresh]);

  useEffect(() => {
    if (!selected) return;
    let current = true;
    // Ignore a late response for a project the user has already navigated away from.
    request<ProjectDetail>(`/projects/${selected}`).then(result => {
      if (!current) return;
      setData({ ...result, tickets: result.tickets.sort(oldestFirst), features: result.features.sort(oldestFirst) });
      setLoadErrors(previous => ({ ...previous, detail: null }));
    }).catch(error => {
      if (current) setLoadErrors(previous => ({ ...previous, detail: { id: selected, message: errorMessage(error) } }));
    });
    return () => { current = false; };
  }, [request, selected, refresh]);

  useEffect(() => {
    let current = true;
    let timer: ReturnType<typeof setTimeout> | undefined;

    /** Polls active builds without overlapping requests when the API is slow. */
    async function loadBuilds() {
      try {
        const items = await request<Build[]>('/builds');
        if (!current) return;
        // A just-queued job can take a moment to appear in DynamoDB's build index.
        setBuilds(previous => [...items, ...(previous ?? []).filter(build => activeBuild(build)
          && Date.now() - Date.parse(build.createdAt) < 2 * 60 * 60 * 1000
          && !items.some(item => item.id === build.id))].sort((a, b) => oldestFirst(b, a)));
        setLoadErrors(previous => ({ ...previous, builds: '' }));
      } catch (error) {
        if (current) setLoadErrors(previous => ({ ...previous, builds: errorMessage(error) }));
      } finally {
        if (current && live) timer = setTimeout(loadBuilds, 4000);
      }
    }

    void loadBuilds();
    return () => { current = false; clearTimeout(timer); };
  }, [request, live, refresh]);

  /** Opens a workspace view and closes the mobile navigation. */
  function navigate(view: Page) {
    setPage(view);
    setMobile(false);
  }

  /** Switches projects and returns to the project board. */
  function choose(id: string) {
    setSelected(id);
    setError('');
    navigate('board');
  }

  /** Opens the relevant editor with its existing values or creation defaults. */
  function edit(editor: EditorModal) {
    setModal(editor);
    setMobile(false);
  }

  /** Updates the visible records from the API's saved response. */
  async function save(fields: RequestBody) {
    if (!modal || modal.type === 'run') return;
    const { item, type } = modal;
    if (type === 'project') {
      const saved = await request<Project>(item ? `/projects/${item.id}` : '/projects', item ? 'PATCH' : 'POST', fields);
      // A retried creation can return a project already present in the sidebar.
      setProjects(previous => (previous ?? []).some(project => project.id === saved.id)
        ? (previous ?? []).map(project => project.id === saved.id ? saved : project)
        : [...(previous ?? []), saved]);
      if (!item) {
        setData({ project: saved, features: [], tickets: [] });
        choose(saved.id);
      } else {
        setData(current => current?.project.id === saved.id ? { ...current, project: saved } : current);
      }
    } else {
      const parent = `/projects/${selected}/${type}s`;
      const path = item ? `${parent}/${item.id}` : parent;
      const method = item ? 'PATCH' : 'POST';
      // Keep feature and ticket responses paired with their own collections.
      if (type === 'feature') {
        const saved = await request<Feature>(path, method, fields);
        setData(current => current?.project.id === selected ? {
          ...current, features: saveRecord(current.features, saved, Boolean(item)),
        } : current);
      } else {
        const saved = await request<Ticket>(path, method, fields);
        setData(current => current?.project.id === selected ? {
          ...current, tickets: saveRecord(current.tickets, saved, Boolean(item)),
        } : current);
      }
    }
    setModal(null);
    setNotice(item ? 'Changes saved.' : `${type[0].toUpperCase() + type.slice(1)} created.`);
  }

  /** Persists a drag-and-drop status change using the ticket update route. */
  async function moveTicket(ticket: Ticket, status: TicketStatus) {
    try {
      const saved = await request<Ticket>(`/projects/${selected}/tickets/${ticket.id}`, 'PATCH', { status });
      setData(current => current?.project.id === selected ? {
        ...current, tickets: current.tickets.map(record => record.id === saved.id ? saved : record),
      } : current);
    } catch (error) {
      setError(errorMessage(error));
    }
  }

  /** Queues a build and switches to its progress view. */
  async function submitRun(fields: RequestBody) {
    if (modal?.type !== 'run') return;
    const build = await request<Build>(`/projects/${selected}/tickets/${modal.item.id}/jobs`, 'POST', fields);
    setBuilds(previous => [build, ...(previous ?? []).filter(item => item.id !== build.id)]);
    setModal(null);
    navigate('builds');
    setNotice('Build submitted.');
  }

  /** Uses the returned signed URL as a direct browser download. */
  async function download(build: Build) {
    try {
      const { url } = await request<{ url: string }>(`/projects/${build.projectId}/tickets/${build.ticketId}/jobs/${build.id}/download`);
      window.location.assign(url);
    } catch (error) {
      setError(errorMessage(error));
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
      close={() => setMobile(false)} navigate={navigate} choose={choose} createProject={canCreateProject ? () => edit({ type: 'project' }) : undefined}
      reportError={setError} />
    <AppBar position="sticky" color="inherit" elevation={0} sx={{ borderBottom: 1, borderColor: 'divider' }}>
      <Toolbar sx={{ gap: 1.5 }}>
        <IconButton aria-label="Open navigation" onClick={() => setMobile(true)} sx={{ display: { md: 'none' } }} edge="start">
          <Menu size={22} />
        </IconButton>
        <Breadcrumbs aria-label="Current workspace location" sx={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
          <Typography variant="body2" color="text.secondary">Workspace</Typography>
          <Typography variant="body2" sx={{ fontWeight: 700 }}>{title}</Typography>
        </Breadcrumbs>
        <Button variant="outlined" startIcon={<Plus size={16} />} onClick={() => edit({ type: 'project' })} disabled={!canCreateProject}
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
          <Avatar src={page === 'builds' ? undefined : project?.logo || undefined} alt="" variant="rounded"
            sx={{ width: 52, height: 52, bgcolor: 'background.badge', color: 'text.primary' }}><HeadingIcon size={25} /></Avatar>
          <Box sx={{ minWidth: 0, overflowWrap: 'anywhere' }}>
            <Typography component="h1" variant="h4">{title}</Typography>
            <Typography color="text.secondary">{page === 'builds' ? 'Track agent jobs and download Windows builds.' : project?.description}</Typography>
          </Box>
        </Stack>
        {page !== 'builds' && project && <Stack direction="row" useFlexGap spacing={1} sx={{ flexWrap: 'wrap' }}>
          <Button href={project.repository} target="_blank" rel="noreferrer" variant="outlined"
            startIcon={<Github size={17} />} endIcon={<ArrowUpRight size={14} />}>Repository</Button>
          <Button variant="contained" startIcon={<Plus size={17} />} onClick={() => edit({ type: page === 'features' ? 'feature' : 'ticket' })}>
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
          <Button startIcon={<Settings size={16} />} onClick={() => edit({ type: 'project', item: project })}>Settings</Button>
        </Stack>
        <Box role="tabpanel" id="project-view" aria-labelledby={`${page}-tab`}>
          {page === 'features'
            ? <Features features={features} tickets={tickets} edit={item => edit({ type: 'feature', item })} add={() => edit({ type: 'feature' })} />
            : <Board key={project.id} features={features} tickets={tickets} builds={builds.filter(build => build.projectId === project.id)}
              openTicket={item => edit({ type: 'ticket', item })} newTicket={status => edit({ type: 'ticket', status })} moveTicket={moveTicket} />}
        </Box>
      </>}
      {page !== 'builds' && !project && !visibleLoadError && (
        projects && !selected ? <Empty Icon={Grid2X2} title="Create your first project"
          text="Create a project with its own GitHub repository." action={() => edit({ type: 'project' })} actionLabel="New project" />
          : <Loading />
      )}
    </Stack>
    {modal?.type === 'run' && project && <RunDialog ticket={modal.item} project={project} close={() => setModal(null)}
      back={() => edit({ type: 'ticket', item: modal.item })} submitRun={submitRun} />}
    {modal && modal.type !== 'run' && <Editor key={`${modal.type}:${modal.item?.id ?? ''}`} modal={modal} features={features} builds={builds}
      close={() => setModal(null)} save={save} run={session.local ? undefined : item => setModal({ type: 'run', item })} download={download} />}
    <Snackbar key={notice} open={Boolean(notice)} autoHideDuration={4000} onClose={() => setNotice('')} message={notice} />
  </Box>;
}
