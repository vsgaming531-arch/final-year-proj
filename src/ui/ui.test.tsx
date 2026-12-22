import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../api/hooks';
import { createMockApi } from '../api/mock/createMockApi';
import { emptyState } from '../api/mock/state';
import { App } from '../App';
import { sampleState } from '../fixtures/sampleData';
import { AgentAvatar } from '../screens/agents/AgentAvatar';
import { formatSchedule, nextRun, previousRuns } from '../domain/schedule';
import type { When } from '../domain/types';
import { formatAgo, formatMB, formatSeconds, formatWhen } from '../domain/words';
import { hideToast, showToast, useToasts } from '../state/ui';
import { Switch, TextField } from './basics';
import { Confirm, PasswordDialog, Toasts } from './overlays';

describe('dates', () => {
  const now = new Date(2026, 11, 22, 12, 0);
  it.each([
    [new Date(2026, 11, 22, 9, 12), 'Today, 09:12'],
    [new Date(2026, 11, 21, 16, 20), 'Yesterday, 16:20'],
    [new Date(2026, 11, 18, 11, 5), '18 Dec, 11:05'],
    [new Date(2026, 11, 23, 3, 0), 'Tomorrow, 03:00'],
  ])('%s', (date, text) => expect(formatWhen(date.toISOString(), now)).toBe(text));
  // 22 December 2026 is a Tuesday.
  it.each<[When, string, Date]>([
    [{ kind: 'day', time: '07:30' }, 'Every day at 07:30', new Date(2026, 11, 23, 7, 30)],
    [{ kind: 'day', time: '18:00' }, 'Every day at 18:00', new Date(2026, 11, 22, 18, 0)],
    [{ kind: 'weekday', time: '07:30' }, 'Weekdays at 07:30', new Date(2026, 11, 23, 7, 30)],
    [{ kind: 'week', day: 1, time: '09:00' }, 'Every Monday at 09:00', new Date(2026, 11, 28, 9, 0)],
    [{ kind: 'week', day: 2, time: '12:00' }, 'Every Tuesday at 12:00', new Date(2026, 11, 29, 12, 0)],
    [{ kind: 'hours', every: 5 }, 'Every 5 hours', new Date(2026, 11, 22, 15, 0)],
    [{ kind: 'hours', every: 1 }, 'Every hour', new Date(2026, 11, 22, 13, 0)],
  ])('schedule %j', (when, text, next) => {
    expect(formatSchedule(when)).toBe(text);
    expect(nextRun(when, now)).toEqual(next);
  });
  it('skips the weekend on weekdays', () => {
    const friday = new Date(2026, 11, 25, 12, 0);
    expect(nextRun({ kind: 'weekday', time: '07:30' }, friday)).toEqual(new Date(2026, 11, 28, 7, 30));
    expect(previousRuns({ kind: 'weekday', time: '07:30' }, 2, new Date(2026, 11, 28, 8, 0))).toEqual([new Date(2026, 11, 28, 7, 30), new Date(2026, 11, 25, 7, 30)]);
  });
  it('shortens ages, times and sizes', () => {
    const ago = (minutes: number) => formatAgo(new Date(now.getTime() - minutes * 60_000).toISOString(), now);
    expect([ago(0), ago(12), ago(125), ago(60 * 73)]).toEqual(['just now', '12m ago', '2h ago', '3d ago']);
    expect([formatSeconds(41), formatSeconds(125)]).toEqual(['41s', '2m 05s']);
    expect([formatMB(0), formatMB(0.05), formatMB(2.4), formatMB(18.6), formatMB(4700)]).toEqual(['0 MB', '50 KB', '2.4 MB', '19 MB', '4.7 GB']);
  });
});

function DialogExample({ onConfirm = () => {} }) {
  const [open, setOpen] = useState(false);
  return <><button onClick={() => setOpen(true)}>Trigger</button>{open && <Confirm title="Go back?" keep="Keep it" act="Go back" onClose={() => setOpen(false)} onConfirm={onConfirm}><p>Text</p></Confirm>}</>;
}
describe('dialog', () => {
  it('keeps focus inside, closes on Esc and returns focus', async () => {
    const user = userEvent.setup();
    render(<DialogExample />);
    await user.click(screen.getByText('Trigger'));
    expect(screen.getByRole('alertdialog', { name: 'Go back?' })).toBeInTheDocument();
    expect(screen.getByText('Keep it')).toHaveFocus();
    await user.tab();
    expect(screen.getByText('Go back')).toHaveFocus();
    await user.tab();
    expect(screen.getByText('Keep it')).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(screen.getByText('Trigger')).toHaveFocus();
  });
  it('asks for the folder name and the password', async () => {
    const user = userEvent.setup();
    const confirm = vi.fn().mockResolvedValue(undefined);
    render(<PasswordDialog title="Approve" label="Password" act="Approve now" typeToConfirm="Reports" onClose={() => {}} onConfirm={confirm}>x</PasswordDialog>);
    await user.type(screen.getByLabelText('Password'), 'long-enough-password');
    await user.click(screen.getByText('Approve now'));
    expect(confirm).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('Type Reports');
    await user.type(screen.getByLabelText(/Type the folder name/), 'reports');
    await user.click(screen.getByText('Approve now'));
    expect(confirm).toHaveBeenCalledWith('long-enough-password');
  });
});

describe('toast', () => {
  afterEach(() => {
    vi.useRealTimers();
    useToasts.getState().toasts.forEach((t) => hideToast(t.id));
  });
  it('leaves after 6 seconds, but waits while hovered', () => {
    vi.useFakeTimers();
    render(<Toasts />);
    act(() => showToast('Moved'));
    act(() => vi.advanceTimersByTime(5000));
    fireEvent.mouseEnter(screen.getByText('Moved').parentElement!);
    act(() => vi.advanceTimersByTime(20000));
    expect(screen.getByText('Moved')).toBeInTheDocument();
    fireEvent.mouseLeave(screen.getByText('Moved').parentElement!);
    act(() => vi.advanceTimersByTime(1100));
    expect(screen.queryByText('Moved')).toBeNull();
  });
});

describe('basics', () => {
  it('links field errors to the field', () => {
    render(<TextField label="Name" error="Enter a name." />);
    expect(screen.getByLabelText('Name')).toHaveAccessibleDescription('Enter a name.');
  });
  it('announces a switch', async () => {
    const change = vi.fn();
    render(<Switch label="Advanced" on={false} onChange={change} />);
    await userEvent.click(screen.getByRole('switch', { name: 'Advanced', checked: false }));
    expect(change).toHaveBeenCalledWith(true);
  });
});

describe('agent avatar', () => {
  const draw = (id: string) => render(<AgentAvatar id={id} />).container.innerHTML;
  it('is the same for the same id, and is hidden from screen readers', () => {
    expect(draw('scan-summariser')).toBe(draw('scan-summariser'));
    expect(draw('scan-summariser')).toContain('aria-hidden="true"');
  });
  it('uses every shape and every colour', () => {
    const all = Array.from({ length: 200 }, (_, i) => draw(`agent-${i}`));
    expect(new Set(all.map((x) => /--face-(\d)/.exec(x)![1])).size).toBe(6);
    expect(new Set(all.map((x) => /<g fill="[^"]*">(.*?)<\/g>/.exec(x)![1])).size).toBe(5);
  });
});

describe('app', () => {
  function open(path: string, state = sampleState()) {
    const mock = createMockApi({ latency: () => 0, tick: 0, state });
    render(<ApiProvider api={mock.api}><MemoryRouter initialEntries={[path]}><App /></MemoryRouter></ApiProvider>);
    return mock;
  }
  it('works with any adapter that implements the interface', async () => {
    open('/');
    expect(await screen.findByRole('heading', { level: 1, name: 'Home' })).toBeInTheDocument();
    expect(await screen.findByText('Local engine')).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: /Documents ready/ })).toHaveTextContent('24');
    expect(screen.queryByText('Waiting for approval')).toBeNull();
  });
  it('opens the first run when there is no account, whatever the address', async () => {
    open('/documents', emptyState());
    expect(await screen.findByLabelText('Workspace name')).toBeInTheDocument();
    expect(screen.queryByRole('navigation')).toBeNull();
  });
  it('leaves the first run when there is an account', async () => {
    open('/welcome');
    expect(await screen.findByRole('heading', { level: 1, name: 'Home' })).toBeInTheDocument();
  });
  it('starts with logging in when there is an account and nobody is signed in', async () => {
    const mock = open('/documents', { ...sampleState(), currentUserId: '' });
    await userEvent.type(await screen.findByLabelText('Your name'), 'Meena Krishnan');
    await userEvent.type(screen.getByLabelText('Password'), 'long-enough-password{Enter}');
    expect(await screen.findByRole('heading', { level: 1, name: 'Documents' })).toBeInTheDocument();
    expect(await mock.api.session()).toMatchObject({ user: { name: 'Meena Krishnan' } });
  });
  it('sends the old Privacy address to the audit log', async () => {
    open('/privacy');
    expect(await screen.findByRole('heading', { level: 1, name: 'Audit log' })).toBeInTheDocument();
  });
  it('has no search shortcut', async () => {
    open('/');
    await userEvent.keyboard('{Control>}k{/Control}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('combobox')).toBeNull();
  });
  it('blocks Save for an agent that isn’t approved to run on its own', async () => {
    const user = userEvent.setup();
    open('/automations');
    await user.click(await screen.findByRole('button', { name: 'New automation' }));
    await screen.findByRole('option', { name: 'Pump history' });
    const dialog = within(screen.getByRole('dialog'));
    await user.selectOptions(dialog.getByLabelText('Agent'), 'Pump history');
    expect(dialog.getByText('This agent isn’t approved to run on its own yet')).toBeInTheDocument();
    expect(dialog.getByRole('button', { name: 'Save automation' })).toBeDisabled();
    await user.selectOptions(dialog.getByLabelText('Agent'), 'Scan summariser');
    expect(dialog.getByRole('button', { name: 'Save automation' })).toBeEnabled();
  });
});
