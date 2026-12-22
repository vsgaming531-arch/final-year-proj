import { useEffect, useRef, useState } from 'react';
import { isConflict } from '../api/OrchestratorApi';
import { showToast } from '../state/ui';
import { Banner, Button } from './basics';
import { download } from './files';
import { Dialog } from './overlays';

const TITLE = 'This changed while you were editing.';
const TEXT = 'Reload to see the latest, or keep your version as a copy.';

/** Shown where someone was editing when another person saved first. What they typed stays until they choose. */
export function ConflictBanner({ onReload, onCopy, busy }: { onReload: () => void; onCopy: () => void; busy?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  // It comes after a click on Save, which can be far away from it in a long form.
  useEffect(() => { void box.current?.scrollIntoView?.({ block: 'nearest' }); }, []);
  return (
    <div ref={box}><Banner tone="warn" title={TITLE} actions={<><Button kind="primary" busy={busy} onClick={onReload}>Reload</Button><Button disabled={busy} onClick={onCopy}>Keep mine as a copy</Button></>}>
      <p>{TEXT}</p>
    </Banner></div>
  );
}

/** The same choice for a setting, which is a switch or a list and not a text. The copy is a text file. */
export function ConflictDialog({ error, mine, onReload }: { error: unknown; mine: string; onReload: () => void }) {
  if (!isConflict(error)) return null;
  const keep = () => {
    const name = 'My-settings.txt';
    download({ name, text: `Not saved in Settings, because someone else changed them first.\r\n\r\n${mine}\r\n` });
    showToast(`${name} is saved in your downloads.`);
    onReload();
  };
  return (
    <Dialog alert title={TITLE} onClose={onReload} actions={<><Button onClick={keep}>Keep mine as a copy</Button><Button kind="primary" data-autofocus onClick={onReload}>Reload</Button></>}>
      <p>{TEXT}</p>
      <p className="muted">The copy is a text file with the change you wanted to make.</p>
    </Dialog>
  );
}

/**
 * After a save, the screen still shows the old version until it has read the new one. `behind` is true for that
 * moment, so a second change can't be based on the first version.
 */
export function useSavedRev() {
  const [saved, setSaved] = useState<Record<string, number>>({});
  const mine = useRef('');
  return {
    behind: (id: string, rev: number) => rev < (saved[id] ?? 0),
    save: (id: string, { rev }: { rev: number }) => setSaved((s) => ({ ...s, [id]: rev })),
    /** What the person tried to save last, in plain words. */
    mine,
  };
}
