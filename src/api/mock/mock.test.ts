import { describe, expect, it } from 'vitest';
import type { AutomationInput, Draft, RunEvent, RunInput, SessionFilter, SettingsChange } from '../../domain/types';
import { localDay } from '../../domain/words';
import { sampleState } from '../../fixtures/sampleData';
import { createMockApi } from './createMockApi';

const fresh = () => createMockApi({ latency: () => 0, tick: 0 });
/** With the sample data, for everything that needs work that was done before. */
const make = () => createMockApi({ latency: () => 0, tick: 0, state: sampleState() });
const PASSWORD = 'long-enough-password';
type Mock = ReturnType<typeof make>;

async function collect<T>(events: AsyncIterable<T>, onEvent?: (e: T) => unknown): Promise<T[]> {
  const all: T[] = [];
  for await (const e of events) {
    all.push(e);
    void onEvent?.(e);
  }
  return all;
}
const EVERYTHING: SessionFilter = { show: 'all', background: true, completed: true, unrouted: true };
/** The reviews on the home screen of whoever is signed in. */
const waiting = async ({ api }: Mock) => (await api.dashboard()).attention.flatMap((a) => (a.kind === 'review' ? [a.id] : []));
const last = <T,>(list: T[]) => list[list.length - 1]!;
const runWith = ({ api }: Mock, input: RunInput, decide: 'approve' | 'change' | 'cancel') =>
  collect<RunEvent>(api.startRun(input), (e) => e.type === 'needsApproval' && setTimeout(() => void api.decideAction(e.action.id, decide)));
const changeSetting = async ({ api }: Pick<Mock, 'api'>, change: SettingsChange) => api.changeSettings(change, (await api.settings()).rev);
async function testedDraft({ api }: Mock, folder: string, can: Draft['access'][number]['can']) {
  const draft = await api.createDraft({ description: 'Write the shift note.', access: [{ folder, can }] });
  await collect(api.testDraft(draft.id));
  return draft;
}

describe('logging in and out', () => {
  it('ends the session and keeps everything else', async () => {
    const { api } = make();
    const kept = async () => [(await api.listDocuments()).length, (await api.listAgents()).length, (await api.listAutomations()).length, (await api.settings()).people.length];
    const before = await kept();
    await api.logout();
    await expect(api.session()).rejects.toMatchObject({ code: 'signed-out' });
    await expect(api.logout()).rejects.toMatchObject({ code: 'signed-out' });
    expect(await api.loginInfo()).toEqual({ workspace: 'Pump House Maintenance', name: undefined, lockedFor: undefined });
    await api.login(PASSWORD, ' meena krishnan ');
    expect(await kept()).toEqual(before);
    expect((await api.audit({})).entries.slice(0, 2)).toMatchObject([{ what: 'Logged in', who: 'Meena Krishnan' }, { what: 'Logged out', who: 'Meena Krishnan' }]);
  });
  it('stops what is running, and records that under the person who started it', async () => {
    const { api } = createMockApi({ latency: () => 0, tick: 60_000, state: sampleState() });
    const id = (await api.listAutomations())[0]!.id;
    const chat = collect(api.startRun({ text: 'Summarise the report.' }));
    const automation = collect(api.runAutomationNow(id));
    await new Promise((r) => setTimeout(r, 20));
    await api.logout();
    expect(last(await chat).type).toBe('cancelled');
    expect(last(await automation).type).toBe('cancelled');
    await api.login(PASSWORD, 'Arun Prakash');
    const entries = (await api.audit({})).entries.slice(0, 3);
    expect(entries.map((e) => [e.who, e.what.split(' ')[0]])).toEqual([['Arun Prakash', 'Logged'], ['Meena Krishnan', 'Logged'], ['Meena Krishnan', 'Stopped']]);
  });
  it('locks for 30 seconds after five wrong tries in a row', async () => {
    let time = Date.now();
    const { api } = createMockApi({ latency: () => 0, tick: 0, now: () => new Date(time), state: { ...sampleState(), currentUserId: '', password: PASSWORD } });
    const wrong = () => expect(api.login('not-the-password', 'Meena Krishnan')).rejects;
    for (let i = 0; i < 4; i++) await wrong().toMatchObject({ code: 'password', message: 'That password isn’t right. Try again.' });
    // A right one in between starts the count again.
    await api.login(PASSWORD, 'Meena Krishnan');
    await api.logout();
    for (let i = 0; i < 4; i++) await wrong().toMatchObject({ code: 'password' });
    await wrong().toMatchObject({ code: 'locked', retryIn: 30 });
    time += 12_000;
    await expect(api.login(PASSWORD, 'Meena Krishnan')).rejects.toMatchObject({ code: 'locked', retryIn: 18 });
    expect(await api.loginInfo()).toMatchObject({ lockedFor: 18 });
    time += 18_000;
    await api.login(PASSWORD, 'Meena Krishnan');
    expect(await api.session()).toMatchObject({ user: { name: 'Meena Krishnan' } });
  });
  it('gives the same answer for a name nobody has', async () => {
    const { api } = make();
    await api.logout();
    await expect(api.login(PASSWORD, 'Nobody')).rejects.toMatchObject({ code: 'password', message: 'That password isn’t right. Try again.' });
  });
  it('asks a computer without an account for the first run', async () => {
    const { api } = fresh();
    await expect(api.loginInfo()).rejects.toMatchObject({ code: 'no-account' });
    await expect(api.login(PASSWORD)).rejects.toMatchObject({ code: 'no-account' });
  });
});

describe('a fresh install', () => {
  const ACCOUNT = { name: 'Test Person', workspace: 'Test Team', password: 'a-very-long-password' };
  const setUp = async () => {
    const mock = fresh();
    await mock.api.createAccount(ACCOUNT);
    return mock.api;
  };
  it('has no account, and nothing answers before there is one', async () => {
    const { api } = fresh();
    await expect(api.session()).rejects.toMatchObject({ code: 'no-account' });
    await expect(api.dashboard()).rejects.toMatchObject({ code: 'no-account' });
  });
  it('makes the first person the only one, as administrator', async () => {
    const api = await setUp();
    expect(await api.session()).toMatchObject({ user: { name: 'Test Person' }, role: 'Administrator', workspace: 'Test Team' });
    expect((await api.settings()).people).toHaveLength(1);
    await expect(api.createAccount({ ...ACCOUNT, name: 'Someone else' })).rejects.toThrow('already has an account');
  });
  it('is empty, apart from one entry in the audit log', async () => {
    const api = await setUp();
    const lists = await Promise.all([api.listDocuments(), api.listRemovedDocuments(), api.listAgents(), api.listUpdates(), api.listAutomations(), api.listSessions(EVERYTHING), api.listWorktrees(), api.access()]);
    expect(lists.flat()).toEqual([]);
    expect(await api.systemInfo()).toBeNull();
    expect(await api.storageStats()).toEqual({ ready: 0, reading: 0, attention: 0, locked: 0, sizeMB: 0 });
    expect(await api.dashboard()).toEqual({ agentsLive: 0, runsToday: 0, documentsReady: 0, documentsReading: 0, nextAutomation: undefined, waitingForApproval: 0, blockedToday: 0, attention: [], recentRuns: [] });
    expect(await api.settings()).toMatchObject({ models: [], storage: { recycleFiles: 0 } });
    expect(await api.audit({})).toMatchObject({ verify: 'complete', blocked: 0, entries: [{ what: 'Account created', who: 'Test Person' }] });
  });
  it('keeps documents, folders, people and drafts that are added', async () => {
    const api = await setUp();
    const events = await collect(api.addDocuments([new File(['12345'], 'Dark password list.pdf')], { source: 'upload' }));
    expect(last(events).doc).toMatchObject({ status: 'ready', sizeMB: 0.000005 });
    // Nothing has counted the pages, so no number is made up.
    expect(events.every((e) => e.doc.pageCount === undefined && e.doc.pagesRead === undefined)).toBe(true);
    await api.updateAccess({ kind: 'folder', id: 'f1', folder: 'Plans', sensitivity: 'Normal', can: ['look'], rev: 0 });
    await expect(api.updateAccess({ kind: 'folder', id: 'f2', folder: 'plans', sensitivity: 'Normal', can: ['look'], rev: 0 })).rejects.toThrow('already in the list');
    const first = await api.createDraft({ description: 'Read the plans. List what is due.', access: [{ folder: 'Plans', can: ['look'] }] });
    expect(first).toMatchObject({ name: 'New agent', job: 'Read the plans.', instructions: '1. Read the plans.\n2. List what is due.' });
    // A second draft never writes over the first.
    expect((await api.createDraft({ description: 'Something else.', access: [] })).name).toBe('New agent 2');
    expect(await api.listAgents()).toHaveLength(2);
    expect(await api.dashboard()).toMatchObject({ documentsReady: 1, agentsLive: 0 });
  });
  it('says that the engine isn’t connected instead of making up an answer', async () => {
    const api = await setUp();
    const end = last(await collect(api.startRun({ text: 'Email this report to everyone' })));
    expect(end).toMatchObject({ type: 'failed', reason: expect.stringContaining('isn’t connected') });
    expect(await api.listSessions(EVERYTHING)).toMatchObject([{ title: 'Email this report to everyone', status: 'Failed' }]);
    const draft = await api.createDraft({ description: 'Read the plans.', access: [] });
    await expect(collect(api.testDraft(draft.id))).rejects.toThrow('isn’t connected');
    await expect(api.submitForApproval(draft.id, 'nobody')).rejects.toThrow('pass its tests');
  });
  it('accepts only the password that was chosen', async () => {
    const mock = fresh();
    await mock.api.createAccount(ACCOUNT);
    mock.control.arrange((db) => db.worktrees.push({ id: 'w', name: 'W', agent: 'A', folder: 'F', owner: { id: 'x', name: 'X' }, state: 'Has changes', filesChanged: 1, sentForApproval: true, diff: { files: [] } }));
    await expect(mock.api.mergeWorktree('w', 'another-long-password')).rejects.toThrow('isn’t right');
    await mock.api.mergeWorktree('w', ACCOUNT.password);
  });
});

describe('runs', () => {
  it('streams steps and then an answer with page numbers', async () => {
    const { api } = make();
    const events = await collect(api.startRun({ text: 'Summarise this', file: { docId: 'report-14', name: 'x' } }));
    expect(events.filter((e) => e.type === 'steps')).toHaveLength(4);
    const end = last(events);
    expect(end.type === 'result' && end.result.kind === 'answer' && end.result.findings.map((f) => f.source.page)).toEqual([3, 5]);
  });
  it('blocks email and says nothing was sent', async () => {
    const end = last(await collect(make().api.startRun({ text: 'Email this note to the vendor' })));
    expect(end.type === 'blocked' && end.block.text).toContain('nothing was sent');
  });
  it('moves files only after approval, and can undo', async () => {
    const mock = make();
    const end = last(await runWith(mock, { text: 'Sort my files' }, 'approve'));
    if (end.type !== 'result' || end.result.kind !== 'files') throw new Error('expected moved files');
    expect(end.result.moved).toBe(12);
    await mock.api.undo(end.result.actionId);
    const work = (await mock.api.listSessions(EVERYTHING)).find((s) => !s.pinned)!;
    expect(last((await mock.api.openSession(work.id)).turns).end).toMatchObject({ type: 'result', result: { undone: true } });
  });
  it.each(['change', 'cancel'] as const)('moves nothing on %s', async (decision) => {
    const mock = make();
    expect(last(await runWith(mock, { text: 'Sort my files' }, decision)).type).toBe('cancelled');
    expect((await mock.api.audit({})).entries.some((e) => e.what.startsWith('Moved'))).toBe(false);
  });
  it('stops a run that waits for approval', async () => {
    const { api } = make();
    const events = await collect<RunEvent>(api.startRun({ text: 'Sort my files' }), (e) => e.type === 'needsApproval' && void api.stopAll());
    expect(last(events).type).toBe('cancelled');
  });
  it('reports an unreadable page and can continue without it', async () => {
    const { api } = make();
    const input = { text: 'Summarise this', file: { docId: 'report-15', name: 'x' } };
    expect(last(await collect(api.startRun(input))).type).toBe('error');
    expect(last(await collect(api.startRun({ ...input, unreadablePage: 'skip' as const }))).type).toBe('result');
  });
  it('lets only administrators change system settings', async () => {
    const mock = make();
    const input = { text: 'Keep the computer from going to sleep' };
    expect(last(await collect(mock.api.startRun(input))).type).toBe('blocked');
    mock.control.setRole('Administrator');
    const events = await collect<RunEvent>(mock.api.startRun(input), (e) => {
      if (e.type === 'needsApproval') setTimeout(() => void mock.api.confirmSystemChange(e.action.id, 'short').catch(() => mock.api.confirmSystemChange(e.action.id, PASSWORD)));
    });
    expect(last(events)).toMatchObject({ type: 'result', result: { kind: 'system' } });
  });
});

describe('approval', () => {
  it('goes from draft to live through another person', async () => {
    const mock = make();
    const draft = await testedDraft(mock, 'Shift logs', ['look']);
    expect(draft.risk).toBe('Low');
    await mock.api.submitForApproval(draft.id, 'arun', 'Please check');
    mock.control.setRole('Supervisor');
    expect(await waiting(mock)).toContain(draft.id);
    await expect(mock.api.approve(draft.id, 'short')).rejects.toThrow('Nothing was approved');
    await mock.api.approve(draft.id, PASSWORD);
    expect((await mock.api.listAgents()).find((a) => a.id === draft.id)).toMatchObject({ status: 'Live', version: 1 });
    expect(await waiting(mock)).not.toContain(draft.id);
  });
  it('needs passed tests before sending, and new tests after an edit', async () => {
    const mock = make();
    const draft = await testedDraft(mock, 'Shift logs', ['look']);
    await mock.api.updateDraft(draft.id, { instructions: '1. Something else' }, draft.rev);
    await expect(mock.api.submitForApproval(draft.id, 'arun')).rejects.toThrow('pass its tests');
  });
  it('refuses self-approval, engineers and failed security tests', async () => {
    const mock = make();
    await expect(mock.api.approve('spare-parts-lister', PASSWORD)).rejects.toThrow('Only supervisors');
    mock.control.setRole('Supervisor');
    await expect(mock.api.approve('spare-parts-lister', PASSWORD)).rejects.toThrow('your own agent');
    await expect(mock.api.approve('log-cleaner', PASSWORD)).rejects.toThrow('security test');
  });
  it('needs two different people for high risk', async () => {
    const mock = make();
    const draft = await testedDraft(mock, 'Confidential', ['look']);
    expect(draft).toMatchObject({ risk: 'High', requiredApprovers: 2 });
    await mock.api.submitForApproval(draft.id, 'arun');
    mock.control.setRole('Supervisor');
    await mock.api.approve(draft.id, PASSWORD);
    await expect(mock.api.approve(draft.id, PASSWORD)).rejects.toThrow('already approved');
    expect((await mock.api.getReview(draft.id)).status).toBe('waiting');
    mock.control.setRole('Administrator');
    await mock.api.approve(draft.id, PASSWORD);
    expect((await mock.api.getReview(draft.id)).status).toBe('live');
  });
  it('sends a draft back with a note', async () => {
    const mock = make();
    mock.control.setRole('Supervisor');
    await mock.api.requestChanges('meeting-task-lister', 'Add dates');
    mock.control.setRole('Engineer');
    expect((await mock.api.listAgents()).find((a) => a.id === 'meeting-task-lister')).toMatchObject({ status: 'Draft', changeRequest: { note: 'Add dates' } });
    expect((await mock.api.getDraft('meeting-task-lister')).name).toBe('Meeting task lister');
  });
  it('changes the same draft when someone goes back to describe it again', async () => {
    const mock = make();
    const before = (await mock.api.listAgents()).length;
    const draft = await mock.api.createDraft({ description: 'Read the shift log.', access: [{ folder: 'Shift logs', can: ['look'] }] });
    await mock.api.updateDraft(draft.id, { name: 'Night note' }, draft.rev);
    const again = await mock.api.createDraft({ description: 'Read the shift log.', access: [{ folder: 'Shift logs', can: ['look', 'change'] }], replaces: draft.id });
    expect(again).toMatchObject({ id: draft.id, name: 'Night note', risk: 'Medium' });
    // The seeded draft of the same name is carried on, so nothing is added.
    expect((await mock.api.listAgents()).length).toBe(before);
  });
  it('keeps the requested access when a live agent is sent back and sent again', async () => {
    const mock = make();
    mock.control.setRole('Supervisor');
    await mock.api.requestChanges('purchase-checker', 'Name the file by date');
    mock.control.setRole('Engineer');
    expect((await mock.api.getDraft('purchase-checker')).access).toEqual([{ folder: 'Vendor invoices', can: ['look'] }, { folder: 'Reports', can: ['change'] }]);
    await collect(mock.api.testDraft('purchase-checker'));
    await mock.api.submitForApproval('purchase-checker', 'arun');
    expect(await mock.api.getReview('purchase-checker')).toMatchObject({
      isNew: false,
      permissionChanges: [{ folder: 'Reports', permission: 'change', change: 'added' }, { folder: 'Inspection reports', permission: 'look', change: 'removed' }],
    });
    mock.control.setRole('Supervisor');
    await mock.api.approve('purchase-checker', PASSWORD);
    const agent = (await mock.api.listAgents()).find((a) => a.id === 'purchase-checker')!;
    expect(agent).toMatchObject({ status: 'Live', version: 2 });
    expect(agent.changeRequest).toBeUndefined();
  });
  it('turns an approved suggestion into the next version, with the same access', async () => {
    const mock = make();
    await changeSetting(mock, { kind: 'suggestions', on: true });
    const agent = (await mock.api.listAgents()).find((a) => a.suggestion)!;
    const draft = await mock.api.createDraft({ description: agent.suggestion!, access: agent.access, basedOn: agent.id });
    await collect(mock.api.testDraft(draft.id));
    await mock.api.submitForApproval(draft.id, 'arun');
    expect((await mock.api.getReview(draft.id)).permissionChanges).toEqual([]);
    mock.control.setRole('Supervisor');
    await mock.api.approve(draft.id, PASSWORD);
    const agents = await mock.api.listAgents();
    expect(agents.find((a) => a.id === agent.id)).toMatchObject({ version: 4, status: 'Live' });
    expect(agents.some((a) => a.id === draft.id)).toBe(false);
  });
});

describe('rules', () => {
  it('lets only administrators change access, people and storage', async () => {
    const mock = make();
    const rule = (await mock.api.access())[0]!;
    await expect(mock.api.updateAccess(rule)).rejects.toThrow('administrator');
    await expect(changeSetting(mock, { kind: 'emptyRecycle' })).rejects.toThrow('administrator');
    mock.control.setRole('Administrator');
    await changeSetting(mock, { kind: 'emptyRecycle' });
    expect((await mock.api.settings()).storage.recycleFiles).toBe(0);
    await expect(changeSetting(mock, { kind: 'role', userId: 'kavitha', role: 'Engineer' })).rejects.toThrow('only administrator');
  });
  it('unlocks a file with its password, and keeps it safe without', async () => {
    const { api } = make();
    await expect(api.unlockDocument('boiler', 'x')).rejects.toThrow('file is safe');
    await api.unlockDocument('boiler', 'boiler');
    expect((await api.listDocuments()).find((d) => d.id === 'boiler')?.status).toBe('ready');
  });
  it('goes back to an earlier version', async () => {
    const { api } = make();
    await api.rollBack('scan-summariser', 2);
    expect((await api.listAgents()).find((a) => a.id === 'scan-summariser')).toMatchObject({ version: 2 });
  });
});

describe('automations', () => {
  const digest = (agentId: string): AutomationInput => ({ name: 'Pump digest', agentId, task: 'List what was done.', when: { kind: 'day', time: '06:00' }, catchUp: true, rev: 0 });
  it('needs a live agent that is approved to run on its own', async () => {
    const mock = make();
    await expect(mock.api.saveAutomation(digest('code-writer'))).rejects.toThrow('run programs');
    await expect(mock.api.saveAutomation(digest('purchase-checker'))).rejects.toThrow('isn’t live');
    await expect(mock.api.saveAutomation(digest('pump-history'))).rejects.toThrow('isn’t approved');
    await expect(mock.api.requestAutoRuns('code-writer')).rejects.toThrow('run programs');
    await mock.api.requestAutoRuns('pump-history');
    await expect(mock.api.saveAutomation(digest('pump-history'))).rejects.toThrow('isn’t approved');
    mock.control.setRole('Supervisor');
    expect(await waiting(mock)).toContain('pump-history--auto');
    await mock.api.approve('pump-history--auto', PASSWORD);
    expect((await mock.api.saveAutomation(digest('pump-history'))).agent).toBe('Pump history');
  });
  it('does not let anyone approve their own request for automatic runs', async () => {
    const mock = make();
    mock.control.setRole('Supervisor');
    await mock.api.requestAutoRuns('pump-history');
    expect(await waiting(mock)).not.toContain('pump-history--auto');
    await expect(mock.api.approve('pump-history--auto', PASSWORD)).rejects.toThrow('your own');
  });
  it('records a run as a background session', async () => {
    const { api } = make();
    const events = await collect(api.runAutomationNow('inspection-digest'));
    expect(last(events).type).toBe('result');
    const run = (await api.listAutomationRuns('inspection-digest'))[0]!;
    expect(run.result).toBe('Done');
    expect((await api.listSessions(EVERYTHING)).find((s) => s.id === run.sessionId)).toMatchObject({ background: true, status: 'Done' });
  });
  it('fails with a reason, and works once the cause is fixed', async () => {
    const { api } = make();
    expect(last(await collect(api.runAutomationNow('invoice-check')))).toMatchObject({ type: 'failed', reason: expect.stringContaining('Vendor-invoice-scan.pdf') });
    await api.resolveDocument('invoice', 'fix');
    expect(last(await collect(api.runAutomationNow('invoice-check'))).type).toBe('result');
    expect((await api.listAutomations()).find((a) => a.id === 'invoice-check')!.last).toEqual({ result: 'Done', reason: undefined });
  });
  it('has no next run while it is paused or the scheduler is off', async () => {
    const { api } = make();
    await api.setAutomationState('inspection-digest', 'paused');
    const next = async () => (await api.listAutomations()).filter((a) => a.nextAt).map((a) => a.id);
    expect(await next()).toEqual(expect.not.arrayContaining(['inspection-digest']));
    expect(await next()).toContain('index-documents');
    await api.setScheduler(false);
    expect(await next()).toEqual([]);
    expect((await api.dashboard()).nextAutomation).toBeUndefined();
  });
  it('is stopped by Stop all activity', async () => {
    const { api } = make();
    const events = await collect<RunEvent>(api.runAutomationNow('inspection-digest'), (e) => e.type === 'started' && void api.stopAll());
    expect(last(events).type).toBe('cancelled');
  });
});

describe('sessions and worktrees', () => {
  it('hides completed, background and unrouted sessions until asked', async () => {
    const { api } = make();
    const quiet = await api.listSessions({ show: 'current', background: false, completed: false, unrouted: false });
    expect(quiet.length).toBeGreaterThan(0);
    expect(quiet.some((s) => s.background || s.unrouted || s.archived || s.status === 'Done')).toBe(false);
    expect((await api.listSessions({ ...EVERYTHING, show: 'archived' })).every((s) => s.archived)).toBe(true);
    expect((await api.listSessions({ ...EVERYTHING, name: 'bearing' })).map((s) => s.id)).toEqual(['bearing-limits']);
  });
  it('archives, deletes and restores a session', async () => {
    const { api } = make();
    const ids = async (show: SessionFilter['show']) => (await api.listSessions({ ...EVERYTHING, show })).map((s) => s.id);
    await api.archiveSession('bearing-limits', true);
    expect(await ids('current')).not.toContain('bearing-limits');
    expect(await ids('archived')).toContain('bearing-limits');
    await api.archiveSession('bearing-limits', false);
    await api.deleteSession('bearing-limits');
    expect(await ids('all')).not.toContain('bearing-limits');
    await api.restoreSession('bearing-limits');
    expect(await ids('current')).toContain('bearing-limits');
  });
  it('adds a follow-up to the same session', async () => {
    const { api } = make();
    const first = await collect(api.startRun({ text: 'Summarise this' }));
    const sessionId = first[0]!.type === 'started' ? first[0]!.sessionId : '';
    await collect(api.startRun({ text: 'And the limits?', sessionId }));
    expect((await api.openSession(sessionId)).turns).toHaveLength(2);
  });
  it('merges a worktree only when another person approves it with a password', async () => {
    const mock = make();
    const find = async () => (await mock.api.listWorktrees()).find((w) => w.id === 'name-by-pump')!;
    await mock.api.mergeWorktree('name-by-pump', PASSWORD);
    expect(await find()).toMatchObject({ state: 'Has changes', sentForApproval: true });
    mock.control.setRole('Supervisor');
    expect((await mock.api.dashboard()).attention).toContainEqual(expect.objectContaining({ kind: 'worktree', id: 'name-by-pump' }));
    await expect(mock.api.mergeWorktree('name-by-pump', 'short')).rejects.toThrow('Nothing was merged');
    expect((await find()).state).toBe('Has changes');
    await mock.api.mergeWorktree('name-by-pump', PASSWORD);
    expect((await find()).state).toBe('Merged');
  });
});

describe('documents', () => {
  const file = (name: string) => new File(['x'], name);
  it('goes through queued, reading, indexing and ready', async () => {
    const { api } = make();
    const statuses = (await collect(api.addDocuments([file('New.pdf')], { source: 'chat' }))).map((e) => e.doc.status);
    expect([...new Set(statuses)]).toEqual(['queued', 'reading', 'indexing', 'ready']);
    expect((await api.listDocuments())[0]).toMatchObject({ name: 'New.pdf', source: 'chat', status: 'ready' });
  });
  it('asks about a duplicate, and keeps one or replaces', async () => {
    const { api } = make();
    const copies = async () => (await api.listDocuments()).filter((d) => d.name === 'Inspection-report-14.pdf');
    const add = async () => (await collect(api.addDocuments([file('inspection-report-14.pdf')], { source: 'upload' })))[0]!.doc;
    const first = await add();
    expect(first).toMatchObject({ status: 'duplicate', duplicateOf: 'report-14' });
    await api.resolveDocument(first.id, 'keep one');
    expect((await copies()).map((d) => d.id)).toEqual(['report-14']);
    const second = await add();
    await api.resolveDocument(second.id, 'replace');
    const after = await api.listDocuments();
    expect(after.some((d) => d.id === 'report-14')).toBe(false);
    expect(after.find((d) => d.id === second.id)?.status).toBe('ready');
  });
  it('removes a document and puts it back', async () => {
    const { api } = make();
    const has = async () => (await api.listDocuments()).some((d) => d.id === 'shift-log');
    await api.removeDocument('shift-log');
    expect(await has()).toBe(false);
    expect((await api.listRemovedDocuments()).map((d) => d.id)).toEqual(['shift-log']);
    await api.restoreDocument('shift-log');
    expect(await has()).toBe(true);
  });
  it('does not keep files from Chat when that is turned off', async () => {
    const { api } = make();
    await changeSetting({ api }, { kind: 'saveFromChat', on: false });
    const [first] = await collect(api.addDocuments([file('Private.pdf')], { source: 'chat' }));
    expect(first!.doc.temporary).toBe(true);
    expect((await api.listDocuments()).some((d) => d.name === 'Private.pdf')).toBe(false);
  });
  it('answers from the chosen documents only', async () => {
    const { api } = make();
    const end = last(await collect(api.startRun({ text: 'Summarise', scope: ['shift-log'] })));
    if (end.type !== 'result' || end.result.kind !== 'answer') throw new Error('expected an answer');
    expect(end.result.findings.length).toBeGreaterThan(0);
    expect(end.result.findings.every((f) => f.source.docId === 'shift-log')).toBe(true);
  });
});

describe('home and audit log', () => {
  it('counts approvals only for people who can approve', async () => {
    const mock = make();
    expect((await mock.api.dashboard()).waitingForApproval).toBeUndefined();
    mock.control.setRole('Supervisor');
    expect((await mock.api.dashboard()).waitingForApproval).toBe(3);
  });
  it('filters by type, person and day', async () => {
    const { api } = make();
    const all = (await api.audit({})).entries;
    const blocked = (await api.audit({ type: 'Blocked' })).entries;
    expect(blocked.length).toBeGreaterThan(0);
    expect(blocked.length).toBeLessThan(all.length);
    expect(blocked.every((e) => e.type === 'Blocked')).toBe(true);
    expect((await api.audit({ who: 'Arun Prakash' })).entries.every((e) => e.who === 'Arun Prakash')).toBe(true);
    const today = localDay();
    expect((await api.audit({ from: today, to: today })).entries.every((e) => localDay(new Date(e.at)) === today)).toBe(true);
    expect((await api.audit({ from: '2001-01-01', to: '2001-01-02' })).entries).toEqual([]);
  });
  it('says in the report when an entry was changed', async () => {
    const mock = make();
    expect((await mock.api.saveReport({})).text).toContain('The history is complete.');
    mock.control.set({ tampered: true });
    expect((await mock.api.audit({})).verify).toBe('tampered');
    expect((await mock.api.saveReport({})).text).toMatch(/TAMPERING DETECTED[^]*CHANGED LATER/);
  });
});
