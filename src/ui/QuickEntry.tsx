import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { useApi } from '../api/hooks';
import type { QuickKeys } from '../domain/types';
import { startRun } from '../state/chat';
import { Button, TextArea } from './basics';
import { Dialog } from './overlays';

const MATCH: Record<QuickKeys, (e: KeyboardEvent) => boolean> = {
  'Ctrl+Shift+Space': (e) => e.code === 'Space' && e.ctrlKey && e.shiftKey && !e.altKey,
  'Ctrl+Space': (e) => e.code === 'Space' && e.ctrlKey && !e.shiftKey && !e.altKey,
  'Alt+Q': (e) => e.code === 'KeyQ' && e.altKey && !e.ctrlKey && !e.shiftKey,
};

/** Opens a small window for one request from any screen, while Orchestrator is the active window. */
export function QuickEntry({ keys }: { keys: QuickKeys }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || !MATCH[keys](e)) return;
      e.preventDefault();
      // A question that is already open comes first.
      if (!document.querySelector('.scrim')) setOpen(true);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [keys]);
  return open ? <Entry onClose={() => setOpen(false)} /> : null;
}

function Entry({ onClose }: { onClose: () => void }) {
  const api = useApi();
  const navigate = useNavigate();
  const [text, setText] = useState('');
  const send = () => {
    if (!text.trim()) return;
    void startRun(api, { text: text.trim() }, 'new');
    onClose();
    navigate('/chat');
  };
  return (
    <Dialog title="Quick entry" wide onClose={onClose} onSubmit={send} actions={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" type="submit" disabled={!text.trim()}>Send</Button></>}>
      <TextArea label="Your request" rows={3} value={text} data-autofocus help="Enter sends it to a new chat. Shift and Enter starts a new line." onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
          e.preventDefault();
          send();
        }} />
    </Dialog>
  );
}
