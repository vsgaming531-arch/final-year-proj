import { describe, expect, it } from 'vitest';
import { shortenAnswer, tooBig } from '../../domain/limits';
import type { RunEvent, SettingsChange, SystemCheck } from '../../domain/types';
import { sampleState } from '../../fixtures/sampleData';
import { createMockApi } from './createMockApi';

const PASSWORD = 'long-enough-password';
const KEY = 'backup-password-1';
const make = (tick = 0) => {
  const mock = createMockApi({ latency: () => 0, tick, state: sampleState() });
  mock.control.setRole('Administrator');
  return mock;
};
type Mock = ReturnType<typeof make>;
async function collect<T>(events: AsyncIterable<T>): Promise<T[]> {
  const all: T[] = [];
  for await (const e of events) all.push(e);
  return all;
}
const change = async ({ api }: Mock, c: SettingsChange) => api.changeSettings(c, (await api.settings()).rev);
const ask = ({ api }: Mock, model?: string) => collect<RunEvent>(api.startRun({ text: 'Summarise the report.', model }));
const answerOf = (events: RunEvent[]) => {
  const e = events[events.length - 1]!;
  if (e.type !== 'result' || e.result.kind !== 'answer') throw new Error(`no answer: ${JSON.stringify(e)}`);
  return e.result;
};

describe('backup model', () => {
  it('takes over only when it is on, and the answer names it', async () => {
    const mock = make();
    mock.control.set({ brokenModel: 'General assistant' });
    expect((await ask(mock)).pop()).toMatchObject({ type: 'failed', reason: expect.stringContaining('Choose a backup model') });
    await change(mock, { kind: 'fallback', on: true, modelId: 'checker' });
    const events = await ask(mock);
    expect(answerOf(events).details.model).toBe('Checker');
    expect(events).toContainEqual(expect.objectContaining({ type: 'tool', tool: expect.objectContaining({ doing: 'Using Checker, because General assistant couldn’t run', working: false }) }));
  });
  it('stays out of the way while the chosen model works', async () => {
    const mock = make();
    await change(mock, { kind: 'fallback', on: true, modelId: 'checker' });
    expect(answerOf(await ask(mock)).details.model).toBe('General assistant');
    expect(answerOf(await ask(mock, 'Code helper')).details.model).toBe('Code helper');
  });
  it('says so when it can’t run either', async () => {
    const mock = make();
    await change(mock, { kind: 'fallback', on: true, modelId: 'checker' });
    mock.control.arrange((db) => { db.system!.memory.totalGB = 2; });
    expect((await ask(mock)).pop()).toMatchObject({ type: 'failed', reason: expect.stringContaining('The backup model couldn’t run either') });
  });
  it('also takes over in an automation', async () => {
    const mock = make();
    await change(mock, { kind: 'fallback', on: true, modelId: 'checker' });
    mock.control.set({ brokenModel: 'General assistant' });
    expect(answerOf(await collect(mock.api.runAutomationNow('inspection-digest'))).details.model).toBe('Checker');
  });
});

describe('checking this computer', () => {
  const results = async ({ api }: Mock) => {
    const last = new Map<string, SystemCheck>();
    for (const c of await collect(api.checkSystem())) last.set(c.id, c);
    return Object.fromEntries([...last.values()].map((c) => [c.id, c.status]));
  };
  it('tries everything', async () => {
    expect(await results(make())).toEqual({ engine: 'ok', memory: 'ok', disk: 'ok', general: 'ok', code: 'ok', checker: 'ok' });
  });
  it('finds a model that can’t run', async () => {
    const mock = make();
    mock.control.set({ brokenModel: 'Code helper' });
    await change(mock, { kind: 'fallback', on: true, modelId: 'code' });
    expect(await results(mock)).toMatchObject({ general: 'ok', code: 'problem', backup: 'problem' });
  });
  it('never claims that something works when nothing could try it', async () => {
    const mock = createMockApi({ latency: () => 0, tick: 0 });
    await mock.api.createAccount({ name: 'A', workspace: 'B', password: PASSWORD });
    await collect(mock.api.installModel('light'));
    expect(Object.values(await results(mock))).toEqual(['unknown', 'unknown', 'unknown', 'unknown']);
  });
  it('knows when a model needs too much memory', () => {
    const model = { id: 'm', name: 'M', use: '', size: '4.7 GB' };
    expect(tooBig(model, 16)).toBeUndefined();
    expect(tooBig(model, 4)).toContain('4.7 GB');
    expect(tooBig({ ...model, size: '900 MB' }, 4)).toBeUndefined();
  });
});

describe('agents at the same time', () => {
  const pause = (ms = 15) => new Promise((r) => setTimeout(r, ms));
  /** Starts a run and keeps what it sent so far. */
  const start = ({ api }: Mock) => {
    const events: RunEvent[] = [];
    const done = (async () => { for await (const e of api.startRun({ text: 'Summarise the report.' })) events.push(e); })();
    const session = () => events.flatMap((e) => (e.type === 'started' ? [e.sessionId] : []))[0]!;
    return { events, done, session, waits: () => events.some((e) => e.type === 'steps' && e.steps[0]!.doing.startsWith('Waiting for another')), works: () => events.some((e) => e.type === 'tool') };
  };
  it('makes the next one wait until a place is free', async () => {
    const mock = make(60_000);
    await change(mock, { kind: 'maxAgents', count: 1 });
    const [a, b, c] = [start(mock), start(mock), start(mock)];
    await pause();
    expect([a, b, c].map((r) => [r.waits(), r.works()])).toEqual([[false, true], [true, false], [true, false]]);
    // One that is stopped while it waits must not keep a place.
    await mock.api.abortRun(b.session());
    await b.done;
    expect(c.works()).toBe(false);
    await mock.api.abortRun(a.session());
    await a.done;
    await pause();
    expect(c.works()).toBe(true);
    await mock.api.stopAll();
    await c.done;
  });
  it('lets more start as soon as the limit is raised', async () => {
    const mock = make(60_000);
    await change(mock, { kind: 'maxAgents', count: 1 });
    const [a, b] = [start(mock), start(mock)];
    await pause();
    await change(mock, { kind: 'maxAgents', count: 0 });
    await pause();
    expect(b.works()).toBe(true);
    await mock.api.stopAll();
    await Promise.all([a.done, b.done]);
  });
});

describe('length of an answer', () => {
  it('is cut to the limit, and the answer says so', async () => {
    const mock = make();
    const whole = answerOf(await ask(mock));
    expect(whole.shortened).toBeUndefined();
    await change(mock, { kind: 'maxWords', count: 20 });
    const short = answerOf(await ask(mock));
    const words = [short.summary, ...short.findings.flatMap((f) => [f.title, f.text])].join(' ').split(/\s+/).filter(Boolean);
    expect(words).toHaveLength(20);
    expect(short.shortened).toEqual({ words: 20, leftOut: 1 });
    expect(short.file).toEqual(whole.file);
  });
  it('leaves a short answer as it is', () => {
    const result = { kind: 'answer' as const, summary: 'One two three', findings: [], details: { model: '', check: '', time: '' } };
    expect(shortenAnswer(result, 3)).toBe(result);
    expect(shortenAnswer(result, 2)).toMatchObject({ summary: 'One two...' });
  });
  it('and the other limits are for administrators, and refuse impossible numbers', async () => {
    const mock = make();
    for (const c of [{ kind: 'maxWords', count: 3 }, { kind: 'maxAgents', count: -1 }, { kind: 'maxAgents', count: 1.5 }, { kind: 'fallback', on: true, modelId: 'nope' }] as SettingsChange[]) await expect(change(mock, c)).rejects.toMatchObject({ code: 'not-allowed' });
    mock.control.setRole('Engineer');
    for (const c of [{ kind: 'maxWords', count: 50 }, { kind: 'maxAgents', count: 1 }, { kind: 'fallback', on: false }] as SettingsChange[]) await expect(change(mock, c)).rejects.toMatchObject({ code: 'not-allowed' });
  });
});

describe('backup', () => {
  const kept = async ({ api }: Mock) => ({
    docs: await api.listDocuments(), agents: await api.listAgents(), automations: (await api.listAutomations()).map((a) => a.id), access: await api.access(), programs: await api.listPrograms(),
    sessions: (await api.listSessions({ show: 'all', background: true, completed: true, unrouted: true })).map((s) => s.id),
  });
  it('moves everything to a new computer, where someone from the backup logs in', async () => {
    const old = make();
    // A document that is still being read is saved as one to read again, so there is none here.
    old.control.arrange((db) => { db.password = PASSWORD; db.docs = db.docs.filter((d) => !['queued', 'reading', 'indexing'].includes(d.status)); });
    const before = await kept(old);
    const people = (await old.api.settings()).people;
    // Also the drafts of other people, which the list of agents doesn’t show.
    let agents = 0;
    old.control.arrange((db) => { agents = db.agents.length; });
    const { name, text } = await old.api.createBackup(KEY);
    expect(name).toMatch(/^Orchestrator-backup-\d{4}-\d\d-\d\d\.json$/);

    const next = createMockApi({ latency: () => 0, tick: 0 });
    expect(await next.api.openBackup(text, KEY)).toMatchObject({ workspace: 'Pump House Maintenance', people: people.length, agents });
    await expect(next.api.session()).rejects.toMatchObject({ code: 'no-account' });
    await next.api.restoreBackup(text, KEY);
    await expect(next.api.session()).rejects.toMatchObject({ code: 'signed-out' });
    const admin = people.find((p) => p.role === 'Administrator')!;
    await expect(next.api.login('not-the-password', admin.name)).rejects.toMatchObject({ code: 'password' });
    await next.api.login(PASSWORD, admin.name);
    expect(await kept(next)).toEqual(before);
    // The models stay on the old computer.
    expect((await next.api.settings()).models).toEqual([]);
  });
  it('can’t be read without its password, and refuses a changed or foreign file', async () => {
    const mock = make();
    const { text } = await mock.api.createBackup(KEY);
    expect(text).not.toMatch(/Meena|Pump|inspection/i);
    const file = JSON.parse(text) as { data: string };
    const changed = JSON.stringify({ ...file, data: `${file.data[0] === 'A' ? 'B' : 'A'}${file.data.slice(1)}` });
    await expect(mock.api.openBackup(text, 'another-password')).rejects.toMatchObject({ code: 'password' });
    await expect(mock.api.restoreBackup(changed, KEY)).rejects.toMatchObject({ code: 'password' });
    for (const other of ['nonsense', 'null', '{"format":"orchestrator-config"}']) await expect(mock.api.openBackup(other, KEY)).rejects.toMatchObject({ code: 'not-found' });
    await expect(mock.api.createBackup('short')).rejects.toMatchObject({ code: 'password' });
    expect(await mock.api.session()).toBeTruthy();
  });
  it('is for administrators', async () => {
    const mock = make();
    const { text } = await mock.api.createBackup(KEY);
    mock.control.setRole('Engineer');
    for (const go of [() => mock.api.createBackup(KEY), () => mock.api.openBackup(text, KEY), () => mock.api.restoreBackup(text, KEY), () => mock.api.exportConfig(), () => mock.api.checkConfig('{}'), () => mock.api.importConfig('{}', PASSWORD)]) {
      await expect(go()).rejects.toMatchObject({ code: 'not-allowed' });
    }
  });
  it('never gives something new the id of something restored', async () => {
    const old = make();
    for (let i = 0; i < 3; i++) await ask(old);
    const { text } = await old.api.createBackup(KEY);
    const next = createMockApi({ latency: () => 0, tick: 0 });
    await next.api.restoreBackup(text, KEY);
    await next.api.login(PASSWORD, (await old.api.session()).user.name);
    await ask(next as Mock);
    const ids = (await kept(next as Mock)).sessions;
    expect(new Set(ids).size).toBe(ids.length);
  });
  it('saves work that is going on as stopped, and stops what runs when it is restored', async () => {
    const mock = make(60_000);
    const run = ask(mock);
    await new Promise((r) => setTimeout(r, 15));
    const { text } = await mock.api.createBackup(KEY);
    await mock.api.restoreBackup(text, KEY);
    expect((await run).pop()!.type).toBe('cancelled');
    mock.control.setRole('Administrator');
    const sessions = await mock.api.listSessions({ show: 'all', background: true, completed: true, unrouted: true });
    expect(sessions.filter((s) => s.status === 'Working')).toEqual([]);
  });
});

describe('configuration', () => {
  it('sets up another computer the same way, once', async () => {
    const old = make();
    await change(old, { kind: 'maxAgents', count: 3 });
    await change(old, { kind: 'maxWords', count: 250 });
    await change(old, { kind: 'keepAwake', when: 'working' });
    await change(old, { kind: 'quickEntry', on: true, keys: 'Alt+Q' });
    await change(old, { kind: 'fallback', on: true, modelId: 'checker' });
    const { text } = await old.api.exportConfig();
    expect(text).not.toMatch(/Meena|password/i);

    const next = createMockApi({ latency: () => 0, tick: 0 });
    await next.api.createAccount({ name: 'A', workspace: 'B', password: PASSWORD });
    const plan = await next.api.checkConfig(text);
    expect(plan.changes).toEqual(expect.arrayContaining(['Agents at the same time: 3 agents', 'Length of an answer: 250 words', 'Keep this computer awake: While agents work', 'Quick entry: Alt+Q', 'Allow the program count_pages.py in Reports']));
    expect(plan.skipped).toEqual([expect.stringContaining('Checker')]);
    await expect(next.api.importConfig(text, 'not-the-password')).rejects.toMatchObject({ code: 'password' });
    expect((await next.api.settings()).limits).toEqual({ agents: 0, words: 0 });
    await next.api.importConfig(text, PASSWORD);
    expect(await next.api.settings()).toMatchObject({ limits: { agents: 3, words: 250 }, keepAwake: 'working', quickEntry: { on: true, keys: 'Alt+Q' }, fallback: { on: false }, people: [{ name: 'A' }] });
    expect((await next.api.access()).length).toBe((await old.api.access()).length);
    expect((await next.api.checkConfig(text)).changes).toEqual([]);
    expect((await old.api.checkConfig(text)).changes).toEqual([]);
  });
  it.each([
    ['nonsense', 'can’t be read'], ['null', 'isn’t a configuration file'], ['{"format":"orchestrator-config","version":2}', 'another version'],
    ...['"limits":{"agents":-1}', '"limits":{"words":"many"}', '"limits":[]', '"keepAwake":"sometimes"', '"quickEntry":{"on":true,"keys":"F1"}', '"folders":[{"folder":"X","sensitivity":"Normal","can":["everything"]}]', '"programs":{"policy":"always"}', '"folders":[null]']
      .map((part) => [`{"format":"orchestrator-config","version":1,${part}}`, 'isn’t one that Orchestrator knows']),
  ])('refuses %s', async (text, message) => {
    const { api } = make();
    const before = await api.settings();
    await expect(api.importConfig(text, PASSWORD)).rejects.toMatchObject({ message: expect.stringContaining(message) });
    expect(await api.settings()).toEqual(before);
  });
  it('leaves alone what the file leaves out', async () => {
    const mock = make();
    await mock.api.importConfig('{"format":"orchestrator-config","version":1,"limits":{"agents":2}}', PASSWORD);
    expect((await mock.api.settings()).limits).toEqual({ agents: 2, words: 0 });
    expect(await mock.api.listPrograms()).toMatchObject({ policy: 'ask', list: [{ name: 'count_pages.py' }] });
  });
});
