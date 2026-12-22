import { FileText, List, SlidersHorizontal, X } from 'lucide-react';
import { useState } from 'react';
import { showToast } from '../../state/ui';
import {
  Badge, Banner, Button, Checkbox, Diff, EmptyState, IconButton, Note, Popover, ProgressBar, Segmented, SelectField, SkeletonRows, SourceChip, StatTile, StatusBadge, Stepper, Switch, TextArea, TextField, Timeline,
} from '../../ui/basics';
import { Confirm, Drawer, Toasts } from '../../ui/overlays';

export function KitchenSink() {
  const [on, setOn] = useState(true);
  const [layout, setLayout] = useState<'list' | 'grid'>('list');
  const [open, setOpen] = useState<'dialog' | 'drawer' | null>(null);
  return (
    <section className="stack g24" aria-label="Components">
      <h2>Components</h2>
      <div className="cluster"><Button kind="primary">Send for approval</Button><Button>Request changes</Button><Button kind="quiet">Details</Button><Button kind="danger">Delete draft</Button><Button disabled>Continue when ready</Button><IconButton label="Close"><X aria-hidden /></IconButton></div>
      <div className="cluster"><Badge>Neutral</Badge>{['Done', 'Needs attention', 'Suspended', 'Draft'].map((s) => <StatusBadge key={s} status={s} />)}<SourceChip docId="report-14" name="Inspection-report-14.pdf" page={3} /></div>
      <div className="glass-flat ledger strip"><StatTile label="Documents ready" value={24} note="2 still reading" to="/dev" /><StatTile label="Failing" value={1} tone="bad" pressed onClick={() => {}} /><StatTile label="Running now" value={0} /></div>
      <EmptyState icon={FileText} action={<Button>One action</Button>}>One sentence about what is missing.</EmptyState>
      <div><Popover label="Options" icon={SlidersHorizontal}><Switch label="Show completed" on={on} onChange={setOn} /></Popover></div>
      <Banner tone="ok" title="It worked"><p>Say what is true now.</p></Banner>
      <Banner tone="warn" title="Blocked by a rule" alert={false}><p>Say what was stopped and who can help.</p></Banner>
      <Banner tone="bad" title="Something went wrong" alert={false} actions={<Button>Try again</Button>}><p>Say what happened, then offer the fix.</p></Banner>
      <Note>A fact that always applies.</Note>
      <div className="halves">
        <div className="stack g16"><TextField label="Name" defaultValue="Shift handover writer" help="Pick a name your team will recognise." /><TextField label="Password" type="password" error="Use at least 10 characters." /><TextArea label="Message" /></div>
        <div className="stack g16"><SelectField label="Role" value="a" onChange={() => {}} options={[{ value: 'a', label: 'Supervisor' }]} /><Checkbox label="Look at files" checked={on} onChange={setOn} /><Switch label="Advanced" on={on} onChange={setOn} />
          <div><Segmented label="Layout" value={layout} onChange={setLayout} options={[{ value: 'list', label: 'List', icon: List }, { value: 'grid', label: 'Grid' }]} /></div>
          <ProgressBar label="Download progress" part={0.64} text="3.0 of 4.7 GB, about 4 minutes left" /></div>
      </div>
      <Stepper label="Example steps" steps={['Describe', 'Review the draft', 'Test']} current={1} />
      <Timeline steps={[{ doing: 'Reading the scan', done: 'Read the scan', status: 'done' }, { doing: 'Finding the key fields', done: 'Found the key fields', status: 'now' }, { doing: 'Writing the note', done: 'Wrote the note', status: 'next' }]} />
      <Diff lines={['  name: shift-handover-writer', '+   - read_document', '-   - /documents']} />
      <SkeletonRows rows={2} />
      <div className="cluster"><Button onClick={() => setOpen('dialog')}>Open a dialog</Button><Button onClick={() => setOpen('drawer')}>Open a drawer</Button><Button onClick={() => showToast('Moved 12 files.', () => showToast('Undone.'))}>Show a toast</Button></div>
      {open === 'dialog' && <Confirm title="Go back to version 2 of Scan summariser?" keep="Keep version 3" act="Go back to version 2" onClose={() => setOpen(null)} onConfirm={() => {}}><p>Version 3 stops running.</p></Confirm>}
      {open === 'drawer' && <Drawer title="Scan summariser" badge={<StatusBadge status="Live" />} onClose={() => setOpen(null)}><p>Turns a scanned report into a one-page note.</p></Drawer>}
      <Toasts />
    </section>
  );
}
