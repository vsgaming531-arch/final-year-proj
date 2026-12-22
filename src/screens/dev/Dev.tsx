import { useState } from 'react';
import { useNavigate } from 'react-router';
import { mockControl, api } from '../../api';
import type { MockControls } from '../../api/mock/createMockApi';
import { refreshAll } from '../../api/hooks';
import { ROLES, type Role } from '../../domain/types';
import { resetChat, startRun } from '../../state/chat';
import { hideToast, usePreferences, useToasts, type ThemeChoice } from '../../state/ui';
import { Button, Segmented } from '../../ui/basics';
import { KitchenSink } from './KitchenSink';

const REPORT = { docId: 'report-14', name: 'Inspection-report-14.pdf' };
const DARK_REPORT = { docId: 'report-15', name: 'Inspection-report-15.pdf' };
const SUMMARISE = 'Summarise this inspection report and list anything that needs action.';
const run = (nextRun: MockControls['nextRun'], text: string, file?: typeof REPORT) => {
  mockControl.set({ nextRun });
  void startRun(api, { text, file }, 'new');
};
interface Scenario { name: string; to: string; set?: Partial<MockControls>; role?: Role; before?: () => void }

const lists = (screen: string, to: string, key: 'recent' | 'documents' | 'agents' | 'privacy' | 'settings', empty = true): Scenario[] =>
  ([...(empty ? ['empty' as const] : []), 'loading' as const, 'error' as const]).map((state) => ({ name: `${screen}: ${state}`, to, set: { [key]: state } }));

export const SCENARIOS: Scenario[] = [
  { name: 'First run: new computer', to: '/', set: { newComputer: true } },
  { name: 'Home: normal', to: '/' },
  { name: 'Home: approver', to: '/', role: 'Supervisor' },
  ...lists('Home', '/', 'recent'),
  { name: 'Chat: empty', to: '/chat' },
  { name: 'Chat: working', to: '/chat', before: () => run('working', SUMMARISE, REPORT) },
  { name: 'Chat: answer ready', to: '/chat', before: () => run('answer', SUMMARISE, REPORT) },
  { name: 'Chat: error', to: '/chat', before: () => run('error', SUMMARISE, DARK_REPORT) },
  { name: 'Chat: blocked', to: '/chat', before: () => run('blocked', 'Email this note to the pump vendor.') },
  { name: 'Chat: preview changes', to: '/chat', before: () => run('move', 'Sort the files in Reports into folders by month.') },
  { name: 'Chat: run a program', to: '/chat', before: () => run('program', 'Write a small program that totals the Hours column.') },
  { name: 'Chat: system change', to: '/chat', role: 'Administrator', before: () => run('system', 'Keep this computer awake while an agent is working.') },
  { name: 'Documents: normal', to: '/documents' },
  ...lists('Documents', '/documents', 'documents'),
  { name: 'Documents: locked file', to: '/documents?file=boiler' },
  { name: 'Documents: needs attention', to: '/documents?file=invoice' },
  { name: 'Agents: normal', to: '/agents' },
  ...lists('Agents', '/agents', 'agents'),
  { name: 'Agents: updates waiting', to: '/agents', role: 'Supervisor' },
  { name: 'Agents: agent opened', to: '/agents?open=scan-summariser' },
  { name: 'Agents: suspended agent', to: '/agents?open=purchase-checker' },
  { name: 'Create an agent: test fails', to: '/agents/new?draft=shift-handover-writer', set: { failTest: true } },
  { name: 'Create an agent: normal', to: '/agents/new' },
  { name: 'Review: low risk', to: '/agents/meeting-task-lister/review', role: 'Supervisor' },
  { name: 'Review: medium risk', to: '/agents/purchase-checker/review', role: 'Supervisor' },
  { name: 'Review: high risk', to: '/agents/drawing-archiver/review', role: 'Administrator' },
  { name: 'Review: failed security test', to: '/agents/log-cleaner/review', role: 'Supervisor' },
  { name: 'Review: your own agent', to: '/agents/spare-parts-lister/review', role: 'Supervisor' },
  { name: 'Privacy: normal', to: '/privacy' },
  { name: 'Privacy: tampered', to: '/privacy', set: { tampered: true } },
  ...lists('Privacy', '/privacy', 'privacy', false),
  { name: 'Privacy: access, administrator', to: '/privacy?tab=access', role: 'Administrator' },
  { name: 'Privacy: access, read only', to: '/privacy?tab=access' },
  { name: 'Settings: normal', to: '/settings' },
  { name: 'Settings: administrator', to: '/settings', role: 'Administrator' },
  ...lists('Settings', '/settings', 'settings', false),
];

/** Development only. Everything here is reset to the seeded data first, except the role switcher. */
export default function Dev() {
  const navigate = useNavigate();
  const { theme, setTheme } = usePreferences();
  const [role, setRole] = useState<Role | null>(null);
  const open = (s: Scenario) => {
    mockControl.reset();
    resetChat();
    useToasts.getState().toasts.forEach((t) => hideToast(t.id));
    if (s.role) mockControl.setRole(s.role);
    if (s.set) mockControl.set(s.set);
    s.before?.();
    refreshAll();
    navigate(s.to);
  };
  return (
    <main id="main" className="page">
      <h1>Development states</h1>
      <p className="muted">This page is not part of the app. In the mock, any password with 10 or more characters is accepted.</p>
      <section className="stack"><h2>Theme</h2><div><Segmented<ThemeChoice> label="Theme" value={theme} onChange={setTheme} options={[{ value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }, { value: 'system', label: 'System' }]} /></div></section>
      <section className="stack">
        <h2>Sign in as</h2>
        <p className="muted">Keeps your data, so you can send an agent as one person and approve it as another.</p>
        <div className="cluster">{ROLES.map((r) => <Button key={r} aria-pressed={role === r} onClick={() => { mockControl.setRole(r); setRole(r); refreshAll(); }}>{r}</Button>)}
          <Button kind="primary" onClick={() => navigate('/')}>Go to Home</Button></div>
        <p role="status">{role && `Signed in as ${role}`}</p>
      </section>
      <section className="stack"><h2>Open a state</h2><div className="suggest">{SCENARIOS.map((s) => <Button key={s.name} onClick={() => open(s)}>{s.name}</Button>)}</div></section>
      <KitchenSink />
    </main>
  );
}
