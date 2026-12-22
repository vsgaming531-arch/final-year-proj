import { describe, expect, it } from 'vitest';
import type { Draft, RunEvent, RunInput } from '../../domain/types';
import { createMockApi } from './createMockApi';

const make = () => createMockApi({ latency: () => 0, tick: 0 });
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
const last = <T,>(list: T[]) => list[list.length - 1]!;
const runWith = ({ api }: Mock, input: RunInput, decide: 'approve' | 'change' | 'cancel') =>
  collect<RunEvent>(api.startRun(input), (e) => e.type === 'needsApproval' && setTimeout(() => void api.decideAction(e.action.id, decide)));
async function testedDraft({ api }: Mock, folder: string, can: Draft['access'][number]['can']) {
  const draft = await api.createDraft({ description: 'Write the shift note.', access: [{ folder, can }] });
  await collect(api.testDraft(draft.id));
  return draft;
}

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
    const work = (await mock.api.listRecent()).find((r) => r.name === 'Moved 12 files')!;
    expect((await mock.api.openPastRun(work.opens.id)).result).toMatchObject({ undone: true });
  });
  it.each(['change', 'cancel'] as const)('moves nothing on %s', async (decision) => {
    const mock = make();
    expect(last(await runWith(mock, { text: 'Sort my files' }, decision)).type).toBe('cancelled');
    expect((await mock.api.privacy()).activity.some((e) => e.what.startsWith('Moved'))).toBe(false);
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
    expect((await mock.api.listReviews()).map((r) => r.id)).toContain(draft.id);
    await expect(mock.api.approve(draft.id, 'short')).rejects.toThrow('Nothing was approved');
    await mock.api.approve(draft.id, PASSWORD);
    expect((await mock.api.listAgents()).find((a) => a.id === draft.id)).toMatchObject({ status: 'Live', version: 1 });
    expect((await mock.api.listReviews()).map((r) => r.id)).not.toContain(draft.id);
  });
  it('needs passed tests before sending, and new tests after an edit', async () => {
    const mock = make();
    const draft = await testedDraft(mock, 'Shift logs', ['look']);
    await mock.api.updateDraft(draft.id, { instructions: '1. Something else' });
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
    await mock.api.updateDraft(draft.id, { name: 'Night note' });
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
    await mock.api.changeSettings({ kind: 'suggestions', on: true });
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
  it('schedules only agents that look at or change files', async () => {
    const { api } = make();
    await expect(api.setSchedule('code-writer', { days: 'day', time: '08:00' })).rejects.toThrow('run automatically');
    await api.setSchedule('document-helper', { days: 'day', time: '08:00' });
  });
  it('lets only administrators change access, people and storage', async () => {
    const mock = make();
    const rule = (await mock.api.access())[0]!;
    await expect(mock.api.updateAccess(rule)).rejects.toThrow('administrator');
    await expect(mock.api.changeSettings({ kind: 'emptyRecycle' })).rejects.toThrow('administrator');
    mock.control.setRole('Administrator');
    await mock.api.changeSettings({ kind: 'emptyRecycle' });
    expect((await mock.api.settings()).storage.recycleFiles).toBe(0);
    await expect(mock.api.changeSettings({ kind: 'role', userId: 'kavitha', role: 'Engineer' })).rejects.toThrow('only administrator');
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
  it('finds agents, documents, past work and settings', async () => {
    const { api } = make();
    expect(new Set((await api.search('')).map((h) => h.kind))).toEqual(new Set(['Agent', 'Document', 'Past work', 'Setting']));
    expect(await api.search('boiler')).toMatchObject([{ kind: 'Document', id: 'boiler' }]);
  });
});
