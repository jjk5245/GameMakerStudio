import { Avatar, Box, Drawer, IconButton, List, ListItemButton, ListItemIcon, ListItemText, Stack, Typography } from '@mui/material';
import { ArrowDownToLine, LogOut, Plus } from 'lucide-react';
import { Brand } from './Brand';
import type { Page, Project } from '../types';
import { errorMessage } from '../client';
import type { WorkspaceSession } from '../client';

export const sidebarWidth = 240;

/** Converts a project or account label to short initials. */
function initials(label: string) {
  return label.split(/[\s@._-]+/).slice(0, 2).map(word => word[0]?.toUpperCase()).join('');
}

/** Shares workspace navigation between the desktop and mobile MUI drawers. */
export function Sidebar({ session, projects, selected, page, open, close, choose, navigate, createProject, reportError }: {
  session: WorkspaceSession;
  projects: Project[];
  selected: string;
  page: Page;
  open: boolean;
  close: () => void;
  choose: (id: string) => void;
  navigate: (page: Page) => void;
  createProject?: () => void;
  reportError: (message: string) => void;
}) {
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
      {session.logout && <IconButton size="small" title="Sign out" aria-label="Sign out"
        onClick={() => session.logout?.().catch(error => reportError(errorMessage(error)))}>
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
