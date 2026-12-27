import { useState } from 'react';
import { useNavigate } from 'react-router';
import { mockControl, api } from '../../api';
import type { MockControls } from '../../api/mock/createMockApi';
import { refreshAll } from '../../api/hooks';
import { ROLES, type Role } from '../../domain/types';
import type { MockDoc, MockState } from '../../api/mock/state';
import { sampleState } from '../../fixtures/sampleData';
import { resetAutomationRuns } from '../../state/automations';
import { resetChat, startRun } from '../../state/chat';
import { resetReading } from '../../state/documents';
import { hideToast, usePreferences, useToasts, type ThemeChoice } from '../../state/ui';
import { Button, Segmented } from '../../ui/basics';
import { PAGES } from '../settings/pages';
import { KitchenSink } from './KitchenSink';

const REPORT = { docId: 'report-14', name: 'Inspection-report-14.pdf' };
const DARK_REPORT = { docId: 'report-15', name: 'Inspection-report-15.pdf' };
const SUMMARISE = 'Summarise this inspection report and list anything that needs action.';
const run = (nextRun: MockControls['nextRun'], text: string, file?: typeof REPORT) => {
  mockControl.set({ nextRun });
  void startRun(api, { text, file }, 'new');
};
interface Scenario { name: string; to: string; set?: Partial<MockControls>; role?: Role; before?: () => void; fresh?: boolean }

/** Puts one more document at the top of the list, as if it had just been added. */
const withDocument = (change: Partial<MockDoc>) => () => mockControl.arrange((db) => {
  db.docs.unshift({ id: 'new', name: 'Inspection-report-16.pdf', pageCount: 96, sizeMB: 7.4, addedAt: new Date().toISOString(), source: 'upload', status: 'ready', heading: 'Inspection report 16', pages: [], ...change });
});
const arrange = (change: (db: MockState) => void) => () => mockControl.arrange(change);

const lists = (screen: string, to: string, key: 'system' | 'dashboard' | 'documents' | 'agents' | 'automations' | 'sessions' | 'worktrees' | 'audit' | 'settings' | 'usage' | 'skills' | 'logs', empty = true): Scenario[] =>
  ([...(empty ? ['empty' as const] : []), 'loading' as const, 'error' as const]).map((state) => ({ name: `${screen}: ${state}`, to, set: { [key]: state } }));

export const SCENARIOS: Scenario[] = [
  { name: 'First run: new computer', to: '/', fresh: true },
  { name: 'Log in: one person', to: '/login', before: arrange((db) => { Object.assign(db, { currentUserId: '', people: db.people.slice(-1) }); }) },
  { name: 'Log in: several people', to: '/login', before: arrange((db) => { db.currentUserId = ''; }) },
  { name: 'Home: normal', to: '/' },
  { name: 'Home: approver', to: '/', role: 'Supervisor' },
  { name: 'Home: empty dashboard', to: '/', set: { dashboard: 'empty' } },
  { name: 'Home: system error', to: '/', set: { system: 'error' } },
  { name: 'Home: dashboard error', to: '/', set: { dashboard: 'error' } },
  ...lists('Home: activity', '/', 'usage'),
  { name: 'Home: loading', to: '/', set: { system: 'loading', dashboard: 'loading' } },
  { name: 'Chat: empty', to: '/chat' },
  { name: 'Chat: working', to: '/chat', before: () => run('working', SUMMARISE, REPORT) },
  { name: 'Chat: answer ready', to: '/chat', before: () => run('answer', SUMMARISE, REPORT) },
  { name: 'Chat: error', to: '/chat', before: () => run('error', SUMMARISE, DARK_REPORT) },
  { name: 'Chat: blocked', to: '/chat', before: () => run('blocked', 'Email this note to the pump vendor.') },
  { name: 'Chat: preview changes', to: '/chat', before: () => run('move', 'Sort the files in Reports into folders by month.') },
  { name: 'Chat: run a program', to: '/chat', before: () => run('program', 'Write a small program that totals the Hours column.') },
  { name: 'Chat: program for an administrator', to: '/chat', role: 'Administrator', before: () => run('program', 'Write a small program that totals the Hours column.') },
  { name: 'Chat: programs never allowed', to: '/chat', before: () => { mockControl.arrange((db) => { db.programs.policy = 'never'; }); run('program', 'Write a small program that totals the Hours column.'); } },
  { name: 'Chat: activity shown', to: '/chat?session=note-14', before: () => usePreferences.getState().setActivity(true) },
  { name: 'Chat: system change', to: '/chat', role: 'Administrator', before: () => run('system', 'Keep this computer awake while an agent is working.') },
  { name: 'Documents: normal', to: '/documents' },
  ...lists('Documents', '/documents', 'documents'),
  { name: 'Documents: locked file', to: '/documents?file=boiler' },
  { name: 'Documents: needs attention', to: '/documents?file=invoice' },
  { name: 'Documents: queued', to: '/documents?file=new', before: withDocument({ status: 'queued' }) },
  { name: 'Documents: reading', to: '/documents?file=new', before: withDocument({ status: 'reading', pagesRead: 38 }) },
  { name: 'Documents: indexing', to: '/documents?file=new', before: withDocument({ status: 'indexing', indexed: 0.6 }) },
  { name: 'Documents: duplicate', to: '/documents?file=new', before: withDocument({ name: 'Inspection-report-14.pdf', status: 'duplicate', duplicateOf: 'report-14' }) },
  { name: 'Documents: 200 files', to: '/documents', before: arrange((db) => {
    for (let i = db.docs.length; i < 200; i++) db.docs.push({ ...db.docs[1]!, id: `many-${i}`, name: `Inspection-report-${100 + i}.pdf` });
  }) },
  { name: 'Documents: saved from chat', to: '/documents?file=new', before: withDocument({ source: 'chat' }) },
  { name: 'Agents: normal', to: '/agents' },
  ...lists('Agents', '/agents', 'agents'),
  { name: 'Skills: normal', to: '/agents?tab=skills' },
  ...lists('Skills', '/agents?tab=skills', 'skills'),
  { name: 'Skills: suggested', to: '/agents?tab=skills', before: arrange((db) => { db.settings.suggestions = true; }) },
  { name: 'Skills: skill opened', to: '/agents?tab=skills&skill=read-scans' },
  { name: 'Skills: needs setup', to: '/agents?tab=skills&skill=boiler-trend' },
  { name: 'Skills: draft', to: '/agents?tab=skills&skill=check-guards', before: arrange((db) => { db.skills.find((s) => s.id === 'check-guards')!.stage = 'draft'; }) },
  { name: 'Agents: updates waiting', to: '/agents', role: 'Supervisor' },
  { name: 'Agents: agent opened', to: '/agents?open=scan-summariser' },
  { name: 'Agents: suspended agent', to: '/agents?open=purchase-checker' },
  { name: 'Create an agent: test fails', to: '/agents/new?draft=shift-handover-writer', set: { failTest: true } },
  { name: 'Create an agent: normal', to: '/agents/new' },
  { name: 'Create an agent: changed by someone else', to: '/agents/new?draft=shift-handover-writer', set: { editedElsewhere: true } },
  { name: 'Review: low risk', to: '/agents/meeting-task-lister/review', role: 'Supervisor' },
  { name: 'Review: medium risk', to: '/agents/purchase-checker/review', role: 'Supervisor' },
  { name: 'Review: high risk', to: '/agents/drawing-archiver/review', role: 'Administrator' },
  { name: 'Review: failed security test', to: '/agents/log-cleaner/review', role: 'Supervisor' },
  { name: 'Review: your own agent', to: '/agents/spare-parts-lister/review', role: 'Supervisor' },
  { name: 'Automations: normal', to: '/automations' },
  { name: 'Automations: failing', to: '/automations?open=invoice-check' },
  { name: 'Automations: changed by someone else', to: '/automations?open=inspection-digest', set: { editedElsewhere: true } },
  { name: 'Automations: scheduler off', to: '/automations', before: arrange((db) => { db.schedulerOn = false; }) },
  ...lists('Automations', '/automations', 'automations'),
  { name: 'Sessions: normal', to: '/sessions' },
  { name: 'Sessions: every kind', to: '/sessions?background=1&completed=1' },
  { name: 'Sessions: hidden completed', to: '/sessions', before: arrange((db) => { db.sessions = db.sessions.filter((s) => s.status === 'Done' && !s.background); }) },
  ...lists('Sessions', '/sessions', 'sessions'),
  { name: 'Worktrees: with changes', to: '/sessions?tab=worktrees' },
  { name: 'Worktrees: changes opened', to: '/sessions?tab=worktrees&review=name-by-pump' },
  { name: 'Worktrees: waiting for approval', to: '/sessions?tab=worktrees', role: 'Supervisor', before: arrange((db) => { db.worktrees[0]!.sentForApproval = true; }) },
  ...lists('Worktrees', '/sessions?tab=worktrees', 'worktrees'),
  { name: 'Audit log: normal', to: '/audit' },
  { name: 'Audit log: tampered', to: '/audit', set: { tampered: true } },
  ...lists('Audit log', '/audit', 'audit'),
  { name: 'Technical logs: normal', to: '/audit?tab=logs' },
  ...lists('Technical logs', '/audit?tab=logs', 'logs'),
  { name: 'Settings: normal', to: '/settings' },
  { name: 'Settings: changed by someone else', to: '/settings', role: 'Administrator', set: { editedElsewhere: true } },
  { name: 'Settings: a model can’t run', to: '/settings?show=model-fallback', role: 'Administrator', set: { brokenModel: 'General assistant' } },
  { name: 'Settings: administrator', to: '/settings', role: 'Administrator' },
  ...PAGES.slice(1).map(({ id, name }): Scenario => ({ name: `Settings: ${name}`, to: `/settings?page=${id}`, role: 'Administrator' })),
  ...lists('Settings', '/settings', 'settings', false),
];

/** Development only. Every state starts from the sample data, except the first run. Nothing is loaded until a button is pressed. */
export default function Dev() {
  const navigate = useNavigate();
  const { theme, setTheme } = usePreferences();
  const [role, setRole] = useState<Role | null>(null);
  const open = (s: Scenario) => {
    mockControl.load(s.fresh ? undefined : sampleState());
    resetChat();
    resetAutomationRuns();
    resetReading();
    usePreferences.getState().setActivity(false);
    useToasts.getState().toasts.forEach((t) => hideToast(t.id));
    if (s.role) mockControl.setRole(s.role);
    if (s.set) mockControl.set(s.set);
    s.before?.();
    refreshAll();
    navigate(s.to);
  };
  return (
    <div className="app solo"><div className="panel glass-panel"><main id="main" className="page">
      <h1>Development states</h1>
      <p className="muted">This page is not part of the app. In the mock, any password with 10 or more characters is accepted.</p>
      <section className="stack"><h2>Theme</h2><div><Segmented<ThemeChoice> label="Theme" value={theme} onChange={setTheme} options={[{ value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }, { value: 'system', label: 'System' }]} /></div></section>
      <section className="stack">
        <h2>Sign in as</h2>
        <p className="muted">Keeps your data, so you can send an agent as one person and approve it as another.</p>
        <div className="cluster">{ROLES.map((r) => <Button key={r} aria-pressed={role === r} onClick={() => { if (!mockControl.hasAccount()) mockControl.load(sampleState()); mockControl.setRole(r); setRole(r); refreshAll(); }}>{r}</Button>)}
          <Button kind="primary" onClick={() => navigate('/')}>Go to Home</Button></div>
        <p role="status">{role && `Signed in as ${role}`}</p>
      </section>
      <section className="stack"><h2>Open a state</h2><div className="suggest">{SCENARIOS.map((s) => <Button key={s.name} onClick={() => open(s)}>{s.name}</Button>)}</div></section>
      <KitchenSink />
    </main></div></div>
  );
}
