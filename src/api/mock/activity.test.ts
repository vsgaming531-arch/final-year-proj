import { describe, expect, it } from 'vitest';
import type { AutomationInput, LogLine, RunEvent, RunInput, SettingsChange, ToolEvent } from '../../domain/types';
import { sampleState } from '../../fixtures/sampleData';
import { createMockApi } from './createMockApi';
import { redact } from './state';

const make = (state = sampleState()) => createMockApi({ latency: () => 0, tick: 0, state });
const fresh = () => createMockApi({ latency: () => 0, tick: 0 });
type Mock = ReturnType<typeof make>;
const PASSWORD = 'long-enough-password';
const as = ({ control }: Mock, id: string) => control.arrange((db) => { db.currentUserId = id; });
const change = async ({ api }: Mock, c: SettingsChange) => api.changeSettings(c, (await api.settings()).rev);
const last = <T,>(list: T[]) => list[list.length - 1]!;

async function collect(mock: Mock, input: RunInput, onEvent?: (e: RunEvent) => unknown) {
  const all: RunEvent[] = [];
  for await (const e of mock.api.startRun(input)) {
    all.push(e);
    void onEvent?.(e);
  }
  return { all, session: all.flatMap((e) => (e.type === 'started' ? [e.sessionId] : []))[0]!, tools: all.flatMap((e) => (e.type === 'tool' ? [e.tool] : [])) };
}
const decide = ({ api }: Mock, how: 'approve' | 'cancel') => (e: RunEvent) => e.type === 'needsApproval' && setTimeout(() => void api.decideAction(e.action.id, how));
/** Every line of text in every document. None of it may leave the document through a card or a log. */
const contents = () => sampleState().docs.flatMap((d) => d.pages.flatMap((p) => p.lines)).filter((l) => l.length > 7);
const textOf = (tools: ToolEvent[]) => JSON.stringify(tools);
const REPORT = { docId: 'report-14', name: 'Inspection-report-14.pdf' };

describe('tool events', () => {
  it('stream while the agent works, first as working and then as finished', async () => {
    const { all, tools, session } = await collect(make(), { text: 'Summarise this.', file: REPORT });
    expect(tools[0]).toMatchObject({ doing: 'Reading Inspection-report-14.pdf, page 1', folder: 'Inspection reports', result: 'Allowed', working: true });
    expect(tools[1]).toMatchObject({ id: tools[0]!.id, working: false });
    expect(all.findIndex((e) => e.type === 'tool')).toBeLessThan(all.findIndex((e) => e.type === 'result'));
    expect(session).toBeTruthy();
  });
  it('are kept with the session, once each', async () => {
    const mock = make();
    const { tools, session } = await collect(mock, { text: 'Summarise this.', file: REPORT });
    const kept = await mock.api.listToolEvents(session);
    expect(kept).toHaveLength(new Set(tools.map((t) => t.id)).size);
    expect(kept.every((t) => !t.working)).toBe(true);
  });
  it('never hold any text from a file', async () => {
    const mock = make();
    const docs = await mock.api.listDocuments();
    const seen: ToolEvent[] = [];
    for (const d of docs.filter((x) => x.status === 'ready')) seen.push(...(await collect(mock, { text: 'Summarise this.', file: { docId: d.id, name: d.name } })).tools);
    for (const s of await mock.api.listSessions({ show: 'all', background: true, completed: true, unrouted: true })) seen.push(...(await mock.api.listToolEvents(s.id)));
    expect(seen.length).toBeGreaterThan(50);
    expect(contents().filter((line) => textOf(seen).includes(JSON.stringify(line).slice(1, -1)))).toEqual([]);
  });
  it('show what waits for the person, and what they chose', async () => {
    const mock = make();
    const allowed = await collect(mock, { text: 'Sort the files.' }, decide(mock, 'approve'));
    expect(allowed.tools.filter((t) => t.doing === 'Moving 12 files').map((t) => [t.result, t.working])).toEqual([['Waiting for you', true], ['Allowed', true], ['Allowed', false]]);
    const refused = await collect(mock, { text: 'Sort the files.' }, decide(mock, 'cancel'));
    expect(last(refused.tools)).toMatchObject({ result: 'Stopped', working: false });
  });
  it('show what was blocked', async () => {
    const { tools } = await collect(make(), { text: 'Email this note to the vendor.' });
    expect(last(tools)).toMatchObject({ doing: 'Sending Inspection-note-14.docx by email', result: 'Blocked', working: false });
  });
  it('are not made up when there is no engine', async () => {
    const mock = fresh();
    await mock.api.createAccount({ name: 'Someone', workspace: 'Here', password: PASSWORD });
    const { tools, session } = await collect(mock, { text: 'Summarise this.' });
    expect(tools).toEqual([]);
    expect(await mock.api.listToolEvents(session)).toEqual([]);
  });
});

describe('stopping one run', () => {
  it('leaves the others working', async () => {
    const mock = createMockApi({ latency: () => 0, tick: 40, state: sampleState() });
    const first = collect(mock, { text: 'Summarise this.', file: REPORT }, (e) => e.type === 'started' && void mock.api.abortRun(e.sessionId));
    const second = collect(mock, { text: 'Summarise this too.', file: REPORT });
    const [a, b] = await Promise.all([first, second]);
    expect(last(a.all).type).toBe('cancelled');
    expect(last(b.all).type).toBe('result');
    expect(last(await mock.api.listToolEvents(a.session))).toMatchObject({ result: 'Stopped', working: false });
  });
});

describe('asking before changes', () => {
  const small: RunInput = { text: 'Move three files into folders.' };
  it('asks about every change unless the person says otherwise', async () => {
    const mock = make();
    expect((await collect(mock, small, decide(mock, 'approve'))).all.some((e) => e.type === 'needsApproval')).toBe(true);
  });
  it('lets a small change go ahead, and still asks about a big one', async () => {
    const mock = make();
    expect((await collect(mock, { ...small, ask: 'big' })).all.some((e) => e.type === 'needsApproval')).toBe(false);
    expect((await collect(mock, { text: 'Sort the files.', ask: 'big' }, decide(mock, 'approve'))).all.some((e) => e.type === 'needsApproval')).toBe(true);
  });
  it('can’t go beyond what the agent was approved for', async () => {
    const mock = make();
    const run = await collect(mock, { ...small, ask: 'big', agentId: 'scan-summariser' }, decide(mock, 'cancel'));
    expect(run.all.some((e) => e.type === 'needsApproval')).toBe(true);
  });
});

describe('sessions', () => {
  const all = { show: 'all' as const, background: true, completed: true, unrouted: true };
  it('resumes with the whole history, and keeps going', async () => {
    const mock = make();
    await mock.api.archiveSession('note-14', true);
    const found = await mock.api.resumeSession('note-14');
    expect(found.turns).toHaveLength(1);
    expect(found.resume).toBeUndefined();
    await collect(mock, { text: 'And the other pumps?', sessionId: 'note-14' });
    expect((await mock.api.openSession('note-14')).turns.map((t) => t.input.text)).toEqual([found.turns[0]!.input.text, 'And the other pumps?']);
    expect((await mock.api.listSessions({ ...all, show: 'current' })).some((s) => s.id === 'note-14')).toBe(true);
  });
  it('starts stopped work again, and asks a waiting question again', async () => {
    const mock = createMockApi({ latency: () => 0, tick: 30, state: sampleState() });
    const { session } = await collect(mock, { text: 'Summarise this.', file: REPORT }, (e) => e.type === 'started' && void mock.api.abortRun(e.sessionId));
    expect((await mock.api.resumeSession(session)).resume).toMatchObject({ text: 'Summarise this.' });
    expect((await mock.api.resumeSession('sort-reports')).resume).toBeDefined();
  });
  it('puts pinned sessions first and keeps the rest in order', async () => {
    const { api } = make();
    await api.pinSession('old-drawings', true);
    const list = await api.listSessions(all);
    expect(list.slice(0, 2).map((s) => s.id)).toEqual(['bearing-limits', 'old-drawings']);
    const rest = list.slice(2).map((s) => s.at);
    expect(rest).toEqual([...rest].sort().reverse());
  });
  it('renames, and refuses an empty name', async () => {
    const { api } = make();
    await api.renameSession('note-14', '  Morning report ');
    expect((await api.listSessions(all)).find((s) => s.id === 'note-14')!.title).toBe('Morning report');
    await expect(api.renameSession('note-14', ' ')).rejects.toThrow('needs a name');
  });
  it('counts time and words', async () => {
    const mock = make();
    const { session } = await collect(mock, { text: 'Summarise this.', file: REPORT });
    const found = (await mock.api.listSessions(all)).find((s) => s.id === session)!;
    expect(found.seconds).toBeGreaterThan(0);
    expect(found.words).toBeGreaterThan(1000);
  });
});

describe('advanced schedules', () => {
  const now = () => new Date(2026, 11, 22, 12, 0);
  const check = (expr: string) => createMockApi({ latency: () => 0, now, state: sampleState(now()) }).api.validateSchedule(expr);
  it('gives the next three start times', async () => {
    const found = await check('30 7 * * MON-FRI');
    expect(found.ok && found.next.map((d) => new Date(d))).toEqual([new Date(2026, 11, 23, 7, 30), new Date(2026, 11, 24, 7, 30), new Date(2026, 11, 25, 7, 30)]);
  });
  it('says what is wrong', async () => {
    expect(await check('61 7 * * *')).toEqual({ ok: false, problem: 'The minute has to be between 0 and 59.' });
    expect(await check('0 0 31 2 *')).toMatchObject({ ok: false, problem: expect.stringContaining('never run') });
  });
  it('are checked again when they are saved', async () => {
    const { api } = make();
    const input = (expr: string): AutomationInput => ({ name: 'Nightly', agentId: 'document-helper', task: 'Read the new files.', when: { kind: 'custom', expr }, catchUp: true, rev: 0 });
    await expect(api.saveAutomation(input('every day'))).rejects.toThrow('Nothing was saved');
    expect((await api.saveAutomation(input('0 2 * * *'))).nextAt).toBeDefined();
  });
});

describe('skills', () => {
  const file = (name: string) => new File([''], name);
  it('stay a draft until their tests pass and someone approves them', async () => {
    const mock = make();
    const { api } = mock;
    const made = await api.importSkill(file('limit-checker.md'));
    const read = async () => (await api.listSkills()).find((s) => s.id === made.id)!;
    expect(made).toMatchObject({ name: 'Limit checker', stage: 'draft', status: 'Needs setup', tested: false });
    await expect(api.setSkillState(made.id, 'on')).rejects.toThrow('has to pass its tests and be approved');
    await expect(api.submitForApproval(made.id, 'arun')).rejects.toThrow('pass its tests');
    for await (const _ of api.testDraft(made.id));
    expect((await read()).tested).toBe(true);
    await expect(api.setSkillState(made.id, 'on')).rejects.toThrow('be approved');
    await expect(api.submitForApproval(made.id, 'meena')).rejects.toThrow('your own');
    await api.submitForApproval(made.id, 'arun');
    const { reviewId, stage } = await read();
    expect(stage).toBe('draft');
    as(mock, 'arun');
    await api.approve(reviewId!, PASSWORD);
    expect(await read()).toMatchObject({ stage: 'approved', status: 'Disabled', versions: [{ version: 1 }] });
    expect(await api.setSkillState(made.id, 'on')).toEqual({});
    expect((await read()).status).toBe('Ready');
  });
  it('need approval before they get more access', async () => {
    const mock = make();
    const { reviewId } = await mock.api.setSkillState('sort-by-pump', 'on');
    expect(await mock.api.getReview(reviewId!)).toMatchObject({ about: 'skill', status: 'waiting', permissionChanges: [{ folder: 'Reports', permission: 'change', change: 'added' }] });
    expect((await mock.api.listSkills()).find((s) => s.id === 'sort-by-pump')!.status).toBe('Disabled');
    expect((await mock.api.setSkillState('sort-by-pump', 'on')).reviewId).toBe(reviewId);
    as(mock, 'arun');
    await mock.api.approve(reviewId!, PASSWORD);
    expect((await mock.api.listSkills()).find((s) => s.id === 'sort-by-pump')).toMatchObject({ status: 'Ready', versions: [{ version: 2 }, { version: 1 }] });
  });
  it('are only suggested while suggestions are on, and never work until approved', async () => {
    const mock = make();
    const suggested = async () => (await mock.api.listSkills()).filter((s) => s.stage === 'suggested');
    expect(await suggested()).toEqual([]);
    await change(mock, { kind: 'suggestions', on: true });
    const [s] = await suggested();
    expect(s!.status).toBe('Disabled');
    await expect(mock.api.setSkillState(s!.id, 'on')).rejects.toThrow('be approved');
    await mock.api.setSkillState(s!.id, 'draft');
    expect((await mock.api.listSkills()).find((x) => x.id === s!.id)!.stage).toBe('draft');
  });
  it('need setup while a folder is missing', async () => {
    const skill = (await make().api.listSkills()).find((s) => s.id === 'boiler-trend')!;
    expect(skill).toMatchObject({ status: 'Needs setup', missing: ['Boiler logs'] });
  });
});

describe('usage', () => {
  it('has one number for each day, and agrees with Home', async () => {
    const mock = make();
    for (const range of [7, 14, 30] as const) expect((await mock.api.usage(range)).days).toHaveLength(range);
    const before = await mock.api.usage(14);
    expect(last(before.days).runs).toBe((await mock.api.dashboard()).runsToday);
    await collect(mock, { text: 'Summarise this.', file: REPORT });
    const after = await mock.api.usage(14);
    expect(last(after.days).runs).toBe(last(before.days).runs + 1);
    expect(after.words).toBeGreaterThan(before.words);
  });
  it('is empty at the start', async () => {
    const mock = fresh();
    await mock.api.createAccount({ name: 'Someone', workspace: 'Here', password: PASSWORD });
    const found = await mock.api.usage(7);
    expect([found.words, found.averageSeconds, found.busiest, found.days.reduce((n, d) => n + d.runs, 0)]).toEqual([0, 0, undefined, 0]);
  });
});

describe('technical logs', () => {
  const first = async ({ api }: Mock, filter = {}): Promise<LogLine[]> => {
    for await (const lines of api.streamLogs(filter)) return lines;
    return [];
  };
  it('hold no contents and no passwords, on screen or in a file', async () => {
    const mock = make();
    const shown = JSON.stringify(await first(mock)) + (await mock.api.exportLogs({})).text;
    expect(shown).not.toContain('82 °C');
    expect(shown).not.toContain('steam-2026');
    expect(shown).toContain('[removed]');
    expect(shown).toContain('Inspection-report-14.pdf');
  });
  it('take out passwords and text however they are written', () => {
    const db = { docs: [], password: 'a-very-long-one' };
    expect(redact('Opened it with password: abc and text="Total: 4"', db)).toBe('Opened it with password=[removed] and text=[removed]');
    expect(redact('Typed a-very-long-one', db)).toBe('Typed [removed]');
  });
  it('filter by level and by text', async () => {
    const mock = make();
    expect(new Set((await first(mock, { level: 'Error' })).map((l) => l.level))).toEqual(new Set(['Error']));
    expect((await first(mock, { text: 'EMAIL' })).map((l) => l.source)).toEqual(['Network guard']);
  });
  it('bring new lines, and end when nobody watches', async () => {
    const mock = make();
    const stream = mock.api.streamLogs({ text: 'started run' })[Symbol.asyncIterator]();
    await stream.next();
    const next = stream.next();
    await collect(mock, { text: 'Summarise this.', file: REPORT });
    expect((await next).value).toHaveLength(1);
    const waiting = stream.next();
    await stream.return!();
    expect((await waiting).done).toBe(true);
  });
  it('are for administrators and engineers', async () => {
    const mock = make();
    as(mock, 'arun');
    expect(() => mock.api.streamLogs({})).toThrow('administrators and engineers');
    await expect(mock.api.exportLogs({})).rejects.toThrow('administrators and engineers');
  });
});

describe('allowed programs', () => {
  const run: RunInput = { text: 'Write a small program that totals the Hours column.' };
  const asks = async (mock: Mock) => (await collect(mock, run, decide(mock, 'approve'))).all.some((e) => e.type === 'needsApproval');
  const add = { id: 'p', name: 'total_column.py', folder: 'Reports' };
  const admin = () => {
    const mock = make();
    as(mock, 'kavitha');
    return mock;
  };
  it('are for administrators, and adding one needs the password', async () => {
    await expect(make().api.listPrograms()).rejects.toThrow('administrator');
    const { api } = admin();
    const { list, policy, rev } = await api.listPrograms();
    expect(policy).toBe('ask');
    await expect(api.savePrograms([...list, add], policy, { rev, password: 'short' })).rejects.toMatchObject({ code: 'password' });
    expect((await api.listPrograms()).list).toHaveLength(1);
    expect(await api.savePrograms([], policy, { rev })).toEqual({ rev: rev + 1 });
  });
  it('decide whether the run asks', async () => {
    const mock = admin();
    expect(await asks(mock)).toBe(true);
    await mock.api.savePrograms([add], 'ask', { rev: 1, password: PASSWORD });
    expect(await asks(mock)).toBe(true);
    await mock.api.savePrograms([add], 'list', { rev: 2 });
    expect(await asks(mock)).toBe(false);
    await mock.api.savePrograms([{ ...add, folder: 'Shift logs' }], 'list', { rev: 3, password: PASSWORD });
    expect(await asks(mock)).toBe(true);
    await mock.api.savePrograms([add], 'never', { rev: 4, password: PASSWORD });
    const stopped = await collect(mock, run);
    expect(last(stopped.all).type).toBe('blocked');
    expect(last(stopped.tools).result).toBe('Blocked');
  });
});

describe('a save that is out of date', () => {
  const stale = { code: 'conflict', message: 'This changed while you were editing. Reload to see the latest, or keep your version as a copy.' };
  it('is refused for settings, access and programs', async () => {
    const mock = make();
    as(mock, 'kavitha');
    const { api } = mock;
    const { rev } = await api.settings();
    expect(await api.changeSettings({ kind: 'suggestions', on: true }, rev)).toEqual({ rev: rev + 1 });
    await expect(api.changeSettings({ kind: 'suggestions', on: false }, rev)).rejects.toMatchObject(stale);
    expect((await api.settings()).suggestions).toBe(true);
    const rule = (await api.access())[0]!;
    await api.updateAccess(rule);
    await expect(api.updateAccess(rule)).rejects.toMatchObject(stale);
    await api.savePrograms([], 'never', { rev: 1 });
    await expect(api.savePrograms([], 'ask', { rev: 1 })).rejects.toMatchObject(stale);
  });
  it('is refused for a draft, which can be kept as a copy', async () => {
    const { api } = make();
    const draft = await api.getDraft('shift-handover-writer');
    await api.updateDraft(draft.id, { instructions: '1. Theirs' }, draft.rev);
    await expect(api.updateDraft(draft.id, { instructions: '1. Mine' }, draft.rev)).rejects.toMatchObject(stale);
    await expect(api.createDraft({ ...draft, replaces: draft.id, description: 'Mine' })).rejects.toMatchObject(stale);
    expect((await api.getDraft(draft.id)).instructions).toBe('1. Theirs');
    const copy = await api.createDraft({ description: draft.description, access: draft.access, copyOf: { name: draft.name, job: draft.job, instructions: '1. Mine' } });
    expect(copy).toMatchObject({ name: 'Shift handover writer copy', instructions: '1. Mine', rev: 1 });
  });
  it('is refused for an automation', async () => {
    const { api } = make();
    const a = (await api.listAutomations())[0]!;
    const input: AutomationInput = { id: a.id, name: a.name, agentId: a.agentId, task: 'Theirs', when: a.when, catchUp: a.catchUp, rev: a.rev };
    expect((await api.saveAutomation(input)).rev).toBe(a.rev + 1);
    await expect(api.saveAutomation({ ...input, task: 'Mine' })).rejects.toMatchObject(stale);
    expect((await api.listAutomations()).find((x) => x.id === a.id)!.task).toBe('Theirs');
  });
});

describe('profile', () => {
  it('changes the name and picture of whoever is signed in, everywhere they are named', async () => {
    const mock = make();
    await change(mock, { kind: 'profile', name: ' Meena K ', avatar: 'face-2' });
    expect((await mock.api.session()).user).toEqual({ id: 'meena', name: 'Meena K', avatar: 'face-2' });
    expect((await mock.api.listAgents()).find((a) => a.owner.id === 'meena')!.owner.name).toBe('Meena K');
    expect((await mock.api.audit({})).entries[0]).toMatchObject({ who: 'Meena K', whoId: 'meena', what: 'Changed their name from Meena Krishnan to Meena K' });
  });
  it('refuses an empty name and one that is taken', async () => {
    const mock = make();
    await expect(change(mock, { kind: 'profile', name: ' ' })).rejects.toThrow('can’t be empty');
    await expect(change(mock, { kind: 'profile', name: 'arun prakash' })).rejects.toThrow('already called');
  });
});
