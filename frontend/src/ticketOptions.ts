import { CircleCheck, CircleDashed, CircleDot } from 'lucide-react';

export const stages = [
  { id: 'backlog', label: 'Backlog', Icon: CircleDashed, color: 'text.secondary' },
  { id: 'planned', label: 'Planned', Icon: CircleDot, color: 'primary.main' },
  { id: 'in_progress', label: 'In progress', Icon: CircleDot, color: 'warning.dark' },
  { id: 'done', label: 'Done', Icon: CircleCheck, color: 'success.dark' },
] as const;
export const priorities = ['low', 'medium', 'high'] as const;
