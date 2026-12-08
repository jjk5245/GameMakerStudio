// Describe the workspace records returned by the API and the views that edit them.
export type Page = 'board' | 'features' | 'builds';
export type TicketStatus = 'backlog' | 'planned' | 'in_progress' | 'done';
export type Priority = 'low' | 'medium' | 'high';
export type BuildStatus = 'queued' | 'running' | 'failed' | 'succeeded' | 'expired';

interface RecordSummary {
  id: string;
  createdAt: string;
}

export interface Project extends RecordSummary {
  name: string;
  description?: string;
  logo?: string;
  repository: string;
}

export interface Feature extends RecordSummary {
  title: string;
  description?: string;
}

export interface Ticket extends Feature {
  status: TicketStatus;
  priority: Priority;
  featureId?: string;
}

export interface Build extends RecordSummary {
  projectId: string;
  projectName: string;
  ticketId: string;
  ticketTitle: string;
  status: BuildStatus;
  message?: string;
}

export interface ProjectDetail {
  project: Project;
  features: Feature[];
  tickets: Ticket[];
}

// Keep each editor paired with the kind of record it can submit.
export type EditorModal =
  | { type: 'project'; item?: Project }
  | { type: 'feature'; item?: Feature }
  | { type: 'ticket'; item?: Ticket; status?: TicketStatus };

export type Modal = EditorModal | { type: 'run'; item: Ticket };
export type RequestBody = Record<string, string>;
