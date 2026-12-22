import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../api/hooks';
import { createMockApi } from '../api/mock/createMockApi';
import { App } from '../App';
import { formatWhen, formatSchedule } from '../domain/words';
import { hideToast, showToast, usePreferences, useToasts } from '../state/ui';
import { Hint, Switch, TextField } from './basics';
import { Confirm, PasswordDialog, Toasts } from './overlays';

describe('dates', () => {
  const now = new Date(2026, 11, 22, 12, 0);
  it.each([
    [new Date(2026, 11, 22, 9, 12), 'Today, 09:12'],
    [new Date(2026, 11, 21, 16, 20), 'Yesterday, 16:20'],
    [new Date(2026, 11, 18, 11, 5), '18 Dec, 11:05'],
  ])('%s', (date, text) => expect(formatWhen(date.toISOString(), now)).toBe(text));
  it('describes a schedule', () => expect(formatSchedule({ days: 'weekday', time: '07:30' })).toBe('Every weekday at 07:30'));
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
  it('keeps a hint dismissed', async () => {
    const { unmount } = render(<Hint id="test">Tip</Hint>);
    await userEvent.click(screen.getByText('Got it'));
    unmount();
    render(<Hint id="test">Tip</Hint>);
    expect(screen.queryByText('Tip')).toBeNull();
    expect(usePreferences.getState().dismissedHints).toContain('test');
  });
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

describe('app', () => {
  function open(path: string) {
    const mock = createMockApi({ latency: () => 0, tick: 0 });
    render(<ApiProvider api={mock.api}><MemoryRouter initialEntries={[path]}><App /></MemoryRouter></ApiProvider>);
    return mock;
  }
  it('works with any adapter that implements the interface', async () => {
    open('/');
    expect(await screen.findByRole('heading', { level: 1, name: 'Good morning, Meena.' })).toBeInTheDocument();
    expect(await screen.findByText('Inspection-note-14.docx')).toBeInTheDocument();
    expect(screen.queryByText('Waiting for you')).toBeNull();
  });
  it('opens a palette result with the keyboard', async () => {
    const user = userEvent.setup();
    open('/');
    await user.keyboard('{Control>}k{/Control}');
    await user.type(screen.getByRole('combobox'), 'scan summ');
    await vi.waitFor(() => expect(screen.getAllByRole('option')).toHaveLength(1));
    await user.keyboard('{Enter}');
    expect(await screen.findByRole('dialog', { name: 'Scan summariser' })).toBeInTheDocument();
  });
});
