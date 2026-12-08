import { Dialog, DialogTitle, IconButton, Stack } from '@mui/material';
import { X } from 'lucide-react';
import type { ReactNode } from 'react';

/** Keeps dialog focus and closing behavior consistent during mutations. */
export function FormDialog({ title, close, pending, children }: {
  title: string;
  close: () => void;
  pending: boolean;
  children: ReactNode;
}) {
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
