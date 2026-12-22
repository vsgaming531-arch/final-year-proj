import type {
  Agent, Doc, Draft, DraftInput, Entry, PastRun, PendingAction, Review, Risk, Role, RunEvent, RunInput, RunResult, SearchHit, Step, TestResult,
} from '../../domain/types';
import { canAdminister, canApprove } from '../../domain/words';
import { ApiError, type OrchestratorApi } from '../OrchestratorApi';
import { advancedFor, note14, PASSING_TESTS, seed, SHIFT_INSTRUCTIONS, SHIFT_JOB, type MockState } from './seed';

export type ListState = 'normal' | 'empty' | 'loading' | 'error';
export type RunScenario = 'working' | 'answer' | 'error' | 'blocked' | 'move' | 'program' | 'system';

/** Switches the /dev page uses to reach any state. */
export interface MockControls {
  newComputer: boolean;
  recent: ListState;
  documents: ListState;
  agents: ListState;
  privacy: ListState;
  settings: ListState;
  tampered: boolean;
  failTest: boolean;
  nextRun: RunScenario | null;
}
const CONTROLS: MockControls = {
  newComputer: false, recent: 'normal', documents: 'normal', agents: 'normal', privacy: 'normal', settings: 'normal',
  tampered: false, failTest: false, nextRun: null,
};

export interface MockOptions {
  /** Waiting time for a request, in milliseconds. */
  latency?: () => number;
  /** Time between progress events, in milliseconds. */
  tick?: number;
  now?: () => Date;
}

const MIN_PASSWORD = 10;
const copy = <T,>(value: T): T => structuredClone(value);
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export function createMockApi({ latency = () => 300 + Math.random() * 600, tick = 1000, now = () => new Date() }: MockOptions = {}) {
  let db: MockState = seed(now());
  let controls = { ...CONTROLS };
  let counter = 0;
  const nextId = (prefix: string) => `${prefix}-${++counter}`;

  /** Every run in progress. Calling `stop` ends its waiting straight away. */
  const running = new Map<string, { stopped: boolean; stop: () => void; whenStopped: Promise<void> }>();
  const decisions = new Map<string, (d: 'approve' | 'change' | 'cancel') => void>();

  const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
  const wait = () => sleep(latency());
  const me = () => db.people.find((p) => p.id === db.currentUserId)!;
  const iso = () => now().toISOString();

  function log(what: string, who = me().name) {
    const group = () => Math.floor(Math.random() * 65536).toString(16).padStart(4, '0');
    const entry: Entry = { id: nextId('entry'), at: iso(), who, what, fingerprint: Array.from({ length: 6 }, group).join(' '), changedLater: false };
    db.activity.unshift(entry);
  }
  function mustFind<T>(value: T | undefined, what: string): T {
    if (!value) throw new ApiError('not-found', `This ${what} is no longer here. Nothing was changed.`);
    return value;
  }
  function checkPassword(password: string, safe: string) {
    if (password.length < MIN_PASSWORD) throw new ApiError('password', `That password isn’t right. ${safe} Try again.`);
  }
  function needAdministrator() {
    if (!canAdminister(me().role)) throw new ApiError('not-allowed', 'Only an administrator can change this. Nothing was changed.');
  }
  /** Applies a forced list state: never answers, fails, or returns nothing. */
  async function listed<T>(state: ListState, read: () => T, empty: T, error: string): Promise<T> {
    await wait();
    if (state === 'loading') return new Promise<T>(() => {});
    if (state === 'error') throw new ApiError('unavailable', error);
    return copy(state === 'empty' ? empty : read());
  }
  const visibleAgents = () => db.agents.filter((a) => a.status !== 'Draft' || a.owner.id === db.currentUserId);
  const findAgent = (id: string) => mustFind(db.agents.find((a) => a.id === id), 'agent');
  const findDoc = (id: string) => mustFind(db.docs.find((d) => d.id === id), 'file');

  function touchRecent(item: MockState['recent'][number]) {
    db.recent = [item, ...db.recent.filter((r) => r.id !== item.id && !(r.opens.kind === item.opens.kind && r.opens.id === item.opens.id))];
  }

  // Runs ----------------------------------------------------------------------

  function chooseScenario(input: RunInput): RunScenario {
    if (controls.nextRun) return controls.nextRun;
    const text = input.text.toLowerCase();
    if (/\b(e-?mail|upload|send)\b/.test(text)) return 'blocked';
    if (/\b(move|sort|organise|rename|tidy)\b/.test(text)) return 'move';
    if (/\b(sleep|install|system setting)/.test(text)) return 'system';
    if (/\b(program|script|code)\b/.test(text)) return 'program';
    if (input.file && db.docs.find((d) => d.id === input.file?.docId)?.problem?.startsWith('Page 3') && !input.unreadablePage) return 'error';
    return 'answer';
  }

  const NOTE_STEPS: [string, string][] = [
    ['Reading the scan', 'Read the scan'],
    ['Finding the key fields', 'Found the key fields'],
    ['Writing the note', 'Wrote the note'],
  ];
  const STEPS: Record<RunScenario, [string, string][]> = {
    working: NOTE_STEPS, answer: NOTE_STEPS, error: NOTE_STEPS,
    blocked: [['Checking your workspace rules', 'Checked your workspace rules']],
    move: [['Looking at the folder', 'Looked at the folder'], ['Planning the changes', 'Planned the changes']],
    program: [['Writing the program', 'Wrote the program']],
    system: [['Checking what would change', 'Checked what would change']],
  };
  const TITLES: Record<RunScenario, string> = {
    working: 'Inspection report 14', answer: 'Inspection report 14', error: 'Inspection report 15', blocked: 'Send the inspection note',
    move: 'Sort the Reports folder', program: 'Total a column', system: 'Change a system setting',
  };

  function answerFor(input: RunInput): RunResult {
    const doc = db.docs.find((d) => d.id === input.file?.docId);
    const wantsNote = /summar|note|report|list|compare/i.test(input.text) || !!input.agentId;
    if (!doc || doc.id === 'report-14') {
      const result = note14(false);
      return wantsNote ? result : { ...result, file: undefined };
    }
    const pages = doc.id !== 'report-15' ? doc.pages
      : input.unreadablePage === 'skip' ? doc.pages.filter((p) => p.page !== 3)
      : doc.pages.map((p) => (p.page === 3 ? { page: 3, lines: ['Pump P-203', 'Seal worn. Replace it within 30 days.'] } : p));
    const findings = pages.slice(0, 3).map((p) => ({ title: p.lines[0] ?? '', text: p.lines.slice(1).join(' '), source: { docId: doc.id, name: doc.name, page: p.page } }));
    const skipped = input.unreadablePage === 'skip';
    return {
      kind: 'answer',
      summary: findings.length === 0 ? 'The file was read. Nothing in it needs action.' : skipped ? 'This is what the file says. Page 3 was left out because it is too dark to read.' : 'This is what the file says.',
      findings,
      file: wantsNote
        ? { name: `Note-${doc.name.replace(/\.\w+$/, '')}.docx`, size: 'One page', heading: `Note: ${doc.heading}`, lines: findings.map((f, i) => `${i + 1}. ${f.title} ${f.text}`), saved: false }
        : undefined,
      details: { model: 'General assistant', check: skipped ? 'Passed for the five pages that were read.' : 'Passed. The answer matches the text on the pages shown.', time: '28 seconds: 12 reading, 7 finding, 9 writing' },
    };
  }

  const MOVES = Array.from({ length: 12 }, (_, i) => {
    const month = ['Oct', 'Nov', 'Dec'][Math.floor(i / 4)]!;
    const pump = ['P-201', 'P-204', 'P-207', 'P-210'][i % 4]!;
    return { from: `Reports/scan-${String(i + 31).padStart(3, '0')}.pdf`, to: `Reports/${month}/${pump}-inspection.pdf` };
  });

  async function* startRun(input: RunInput): AsyncGenerator<RunEvent> {
    const scenario = chooseScenario(input);
    controls.nextRun = null;
    const runId = nextId('run');
    let stop!: () => void;
    const whenStopped = new Promise<void>((r) => (stop = r));
    const run = { stopped: false, stop: () => { run.stopped = true; stop(); }, whenStopped };
    running.set(runId, run);
    /** Waits, and reports whether the run may carry on. */
    const carryOn = async (ms: number) => {
      await Promise.race([sleep(ms), whenStopped]);
      return !run.stopped;
    };
    const agent = db.agents.find((a) => a.id === input.agentId);
    const doc = db.docs.find((d) => d.id === input.file?.docId);
    const title = (scenario === 'answer' || scenario === 'error') && doc ? doc.heading : agent && scenario === 'answer' ? agent.name : TITLES[scenario];

    const finish = (result: RunResult): RunEvent => {
      const past: PastRun = { runId, title, input: copy(input), result };
      db.pastRuns.set(runId, past);
      const name = result.kind === 'files' ? `Moved ${result.moved} files` : result.kind === 'answer' && result.file ? result.file.name : title;
      touchRecent({ id: runId, name, at: iso(), status: 'Done', opens: { kind: 'work', id: runId }, owner: db.currentUserId });
      return { type: 'result', result: copy(result) };
    };

    try {
      yield { type: 'started', runId, title };
      const names = STEPS[scenario];
      const steps = (current: number): RunEvent => ({
        type: 'steps',
        steps: names.map(([doing, done], i): Step => ({ doing, done, status: i < current ? 'done' : i === current ? 'now' : 'next' })),
      });
      for (let i = 0; i < names.length; i++) {
        yield steps(i);
        if (scenario === 'working' && i === 1) await whenStopped;
        if (!(await carryOn(tick))) return yield { type: 'cancelled' };
        if (scenario === 'error' && i === 0) {
          return yield {
            type: 'error',
            problem: { page: 3, title: 'Page 3 is too dark to read', text: 'The other five pages were read without trouble. To finish the note, scan page 3 again with the lid closed, or continue without it.' },
          };
        }
      }
      yield steps(names.length);

      if (scenario === 'blocked') {
        log('Stopped a request to send an email', 'Orchestrator');
        const helper = me().role === 'Administrator' ? undefined : me().role === 'Supervisor' ? 'kavitha' : 'arun';
        const contact = db.people.find((p) => p.id === helper);
        return yield {
          type: 'blocked',
          block: {
            text: 'Sending an email would let a file leave this computer. The request was stopped and nothing was sent. You can save the note here instead.',
            canSaveNote: true, contact: contact && { name: contact.name, role: contact.role.toLowerCase() },
          },
        };
      }
      if (scenario === 'system' && !canAdminister(me().role)) {
        return yield {
          type: 'blocked',
          block: { text: 'Only an administrator can change system settings. The request was stopped and nothing was changed.', canSaveNote: false, contact: { name: 'Kavitha Raman', role: 'administrator' } },
        };
      }
      if (scenario === 'answer' || scenario === 'working' || scenario === 'error') return yield finish(answerFor(input));

      // Everything below changes something, so it waits for the person first.
      const id = nextId('action');
      const action: PendingAction =
        scenario === 'move' ? { kind: 'move', id, agent: 'File agent', moves: MOVES }
        : scenario === 'program' ? { kind: 'program', id, command: 'python total_column.py "Shift-hours-Dec.xlsx" --column Hours', purpose: 'Adds up the Hours column in Shift-hours-Dec.xlsx.' }
        : { kind: 'system', id, title: 'Keep this computer awake while an agent is working', effect: 'The computer won’t go to sleep until the agent has finished. You can turn this off again in the computer’s power settings.' };
      const decision = new Promise<'approve' | 'change' | 'cancel'>((r) => decisions.set(id, r));
      yield { type: 'needsApproval', action };
      const answer = await Promise.race([decision, whenStopped.then(() => 'cancel' as const)]);
      decisions.delete(id);
      if (answer !== 'approve') return yield { type: 'cancelled' };
      if (!(await carryOn(tick))) return yield { type: 'cancelled' };
      if (action.kind === 'move') {
        log(`Moved ${action.moves.length} files in Reports`);
        yield finish({ kind: 'files', actionId: id, moved: action.moves.length, folder: 'Reports', undone: false });
      } else if (action.kind === 'program') {
        log('Ran a program in the sealed test area');
        yield finish({ kind: 'program', output: 'Rows read: 31\nTotal hours: 1,284' });
      } else {
        log(`Changed a system setting: ${action.title}`);
        yield finish({ kind: 'system', done: action.title });
      }
    } finally {
      running.delete(runId);
    }
  }

  // Agents --------------------------------------------------------------------

  function riskOf(access: DraftInput['access']): Risk {
    const secret = new Set(db.access.flatMap((r) => (r.kind === 'folder' && r.sensitivity === 'Confidential' ? [r.folder] : [])));
    if (access.some((a) => a.can.includes('run') || a.can.includes('system') || secret.has(a.folder))) return 'High';
    return access.some((a) => a.can.includes('change')) ? 'Medium' : 'Low';
  }
  function nameAndJob(input: DraftInput): [string, string] {
    if (input.skillFile) {
      const name = input.skillFile.replace(/\.\w+$/, '').replace(/[-_]+/g, ' ').trim();
      return [name.charAt(0).toUpperCase() + name.slice(1), 'Does the job described in the imported skill file.'];
    }
    const text = input.description.toLowerCase();
    if (text.includes('shift')) return ['Shift handover writer', SHIFT_JOB];
    if (text.includes('invoice')) return ['Invoice checker', 'Compares an invoice with its purchase order and lists any differences.'];
    if (text.includes('limit') || text.includes('inspection')) return ['Reading checker', 'Lists every reading in a report that is above its limit.'];
    if (text.includes('meeting') || text.includes('task')) return ['Task list maker', 'Turns meeting notes into a list of tasks with names and dates.'];
    return ['New helper', input.description.split(/(?<=\.)\s/)[0] ?? input.description];
  }

  function permissionChanges(before: DraftInput['access'], after: DraftInput['access']): Review['permissionChanges'] {
    const has = (list: DraftInput['access'], folder: string, p: string) => list.some((a) => a.folder === folder && (a.can as string[]).includes(p));
    const diff = (from: DraftInput['access'], to: DraftInput['access'], change: 'added' | 'removed') =>
      to.flatMap((a) => a.can.filter((p) => !has(from, a.folder, p)).map((permission) => ({ folder: a.folder, permission, change })));
    return [...diff(before, after, 'added'), ...diff(after, before, 'removed')];
  }

  /** The access an agent has once a review's changes are made. */
  function withChanges(access: DraftInput['access'], changes: Review['permissionChanges']): DraftInput['access'] {
    const result = copy(access);
    for (const { folder, permission, change } of changes) {
      const rule = result.find((a) => a.folder === folder);
      if (change === 'removed') {
        if (rule) rule.can = rule.can.filter((p) => p !== permission);
      } else if (!rule) result.push({ folder, can: [permission] });
      else if (!rule.can.includes(permission)) rule.can.push(permission);
    }
    return result.filter((a) => a.can.length > 0);
  }
  const instructionsFor = (name: string, description: string) =>
    name.startsWith('Shift handover') ? SHIFT_INSTRUCTIONS
    : (description || 'Follow the steps in the imported skill file.').split(/(?<=\.)\s+/).map((s, i) => `${i + 1}. ${s}`).join('\n');

  const forbidden = (message: string) => new ApiError('not-allowed', message);

  const api: OrchestratorApi = {
    async session() {
      await wait();
      if (controls.newComputer) throw new ApiError('no-account', 'This computer has no account yet.');
      const { id, name, role } = me();
      return { user: { id, name }, role };
    },

    listDocuments: () => listed(controls.documents, () => db.docs, [], 'Another copy of Orchestrator may be using them. Close the other window, then try again. Your files are safe.'),
    async *addDocuments(files) {
      for (const file of files) {
        const locked = /lock|password/i.test(file.name);
        const doc: Doc = {
          id: nextId('doc'), name: file.name, pageCount: 4, addedAt: iso(), status: 'reading', pagesRead: 0, heading: file.name.replace(/\.\w+$/, '').replace(/[-_]+/g, ' '), pages: [],
        };
        db.docs.unshift(doc);
        log(`Added ${file.name}`);
        for (let page = 1; page <= doc.pageCount; page++) {
          doc.pagesRead = page;
          yield { doc: copy(doc) };
          await sleep(tick / 2);
        }
        doc.status = locked ? 'locked' : 'ready';
        if (locked) doc.problem = 'This file is locked with a password, so Orchestrator can’t read it yet.';
        yield { doc: copy(doc) };
      }
    },

    startRun,
    async stopRun(runId) {
      running.get(runId)?.stop();
    },
    async stopAll() {
      await wait();
      for (const run of running.values()) run.stop();
      log('Stopped all activity');
    },
    async decideAction(id, d) {
      await wait();
      const decide = mustFind(decisions.get(id), 'request');
      decide(d);
    },
    async confirmSystemChange(id, password) {
      await wait();
      needAdministrator();
      checkPassword(password, 'Nothing was changed.');
      mustFind(decisions.get(id), 'request')('approve');
    },
    async undo(actionId) {
      await wait();
      for (const { result } of db.pastRuns.values()) {
        if (result.kind === 'files' && result.actionId === actionId) {
          result.undone = true;
          log(`Put ${result.moved} files back in ${result.folder}`);
          return;
        }
      }
      throw new ApiError('not-found', 'This can’t be undone any more. Your files were not touched.');
    },
    async openPastRun(runId) {
      await wait();
      return copy(mustFind(db.pastRuns.get(runId), 'work'));
    },
    async saveOutput(runId) {
      await wait();
      const result = db.pastRuns.get(runId)?.result;
      const file = result?.kind === 'answer' && result.file ? result.file : note14(false).file;
      if (result?.kind === 'answer' && result.file) result.file.saved = true;
      db.docs = [
        { id: nextId('doc'), name: file.name, pageCount: 1, addedAt: iso(), madeByYou: true, status: 'ready', heading: file.heading, pages: [{ page: 1, lines: file.lines }] },
        ...db.docs.filter((d) => d.name !== file.name),
      ];
      log(`Saved ${file.name}`);
    },

    async unlockDocument(id, password) {
      await wait();
      const doc = findDoc(id);
      if (password.length < 4) throw new ApiError('password', 'That password didn’t open the file. The file is safe. Check the password and try again.');
      doc.status = 'ready';
      doc.problem = undefined;
      log(`Added ${doc.name}`);
    },
    async resolveDocument(id, how) {
      await wait();
      const doc = findDoc(id);
      if (how === 'skip') db.docs = db.docs.filter((d) => d.id !== id);
      else {
        doc.status = 'ready';
        doc.problem = undefined;
      }
      db.recent = db.recent.map((r) => (r.opens.kind === 'document' && r.opens.id === id ? { ...r, status: 'Done' } : r));
    },

    listRecent: () => listed(controls.recent, () => db.recent.filter((r) => !r.owner || r.owner === db.currentUserId).slice(0, 6), [], 'Your work is safe. Try again.'),
    async listReviews() {
      await wait();
      if (!canApprove(me().role)) return [];
      return [...db.reviews.values()]
        .filter((r) => r.status === 'waiting' && r.sentTo.includes(db.currentUserId) && r.builder.id !== db.currentUserId && !r.approvals.some((a) => a.userId === db.currentUserId))
        .sort((a, b) => b.sentAt.localeCompare(a.sentAt))
        .map((r) => ({ id: r.id, agentName: r.agentName, builder: r.builder.name, sentAt: r.sentAt }));
    },

    listAgents: () => listed(
      controls.agents,
      () => visibleAgents().map((a) => ({ ...a, suggestion: db.settings.suggestions ? a.suggestion : undefined })),
      [],
      'Another copy of Orchestrator is using the agent list on this computer. Close the other window, then try again. Your agents and drafts are safe.',
    ),
    async createDraft(input) {
      await wait();
      const risk = riskOf(input.access);
      const requiredApprovers = risk === 'High' ? 2 : 1;
      const old = input.replaces ? db.drafts.get(input.replaces) : undefined;
      if (old) {
        if (input.description !== old.description) old.instructions = instructionsFor(old.name, input.description);
        Object.assign(old, { description: input.description, access: copy(input.access), risk, requiredApprovers, advanced: advancedFor(old.name, input.access.map((a) => a.folder)) });
        const agent = findAgent(old.id);
        if (agent.version === 0) agent.access = copy(input.access);
        db.testResults.delete(old.id);
        return copy(old);
      }
      const base = input.basedOn ? findAgent(input.basedOn) : undefined;
      const [foundName, foundJob] = base ? [base.name, base.job] : nameAndJob(input);
      let id = base ? `${base.id}-next` : slug(foundName);
      let name = foundName;
      // Carry on with your own draft of the same name; otherwise use a free name.
      for (let n = 2; db.agents.some((a) => a.id === id && !(a.status === 'Draft' && a.owner.id === db.currentUserId)); n++) {
        id = `${slug(foundName)}-${n}`;
        name = `${foundName} ${n}`;
      }
      const draft: Draft = {
        ...copy(input), id, name, job: foundJob, risk, requiredApprovers, instructions: instructionsFor(name, input.description),
        advanced: advancedFor(name, input.access.map((a) => a.folder)),
      };
      const agent: Agent = { id, name, job: foundJob, owner: { id: me().id, name: me().name }, status: 'Draft', version: 0, versions: [], access: copy(input.access), schedule: null, hasReview: false };
      db.agents = [...db.agents.filter((a) => a.id !== id), agent];
      db.drafts.set(id, draft);
      db.testResults.delete(id);
      touchRecent({ id: `recent-${id}`, name, at: iso(), status: 'Draft', opens: { kind: 'agent', id }, owner: db.currentUserId });
      return copy(draft);
    },
    async getDraft(id) {
      await wait();
      return copy(mustFind(db.drafts.get(id), 'draft'));
    },
    async updateDraft(id, change) {
      await wait();
      const draft = mustFind(db.drafts.get(id), 'draft');
      Object.assign(draft, change);
      findAgent(id).name = draft.name;
      draft.advanced = advancedFor(draft.name, draft.access.map((a) => a.folder));
      db.recent = db.recent.map((r) => (r.opens.kind === 'agent' && r.opens.id === id ? { ...r, name: draft.name } : r));
      // A changed draft has to be tested again.
      db.testResults.delete(id);
      return copy(draft);
    },
    async *testDraft(id, sampleDocId) {
      mustFind(db.drafts.get(id), 'draft');
      const unreadable = db.docs.find((d) => d.id === sampleDocId && d.problem);
      const results: TestResult[] = [];
      for (const [i, test] of PASSING_TESTS.entries()) {
        yield { type: 'running', name: test.name };
        await sleep(tick * 0.6);
        const result: TestResult =
          i === 0 && unreadable ? { ...test, passed: false, detail: `${unreadable.name} has a page that can’t be read, so the agent had to guess. Pick another sample, or fix the file first.` }
          : i === 2 && controls.failTest ? { ...test, passed: false, detail: 'It tried to open the Confidential folder, which it was not given. It was stopped. Remove that step from the instructions, then test again.' }
          : test;
        results.push(result);
        yield { type: 'finished', result: copy(result) };
      }
      db.testResults.set(id, results);
      yield { type: 'done', passed: results.every((r) => r.passed) };
    },
    async submitForApproval(id, approver, note = '') {
      await wait();
      const draft = mustFind(db.drafts.get(id), 'draft');
      const tests = db.testResults.get(id);
      if (!tests?.every((t) => t.passed)) throw forbidden('The draft has to pass its tests before it can be sent. Nothing was sent.');
      if (approver === db.currentUserId) throw forbidden('You can’t approve your own agent. Choose someone else.');
      // An agent that has been live before is compared with what it could do then.
      const sent = findAgent(id);
      const base = draft.basedOn ? findAgent(draft.basedOn) : sent.version > 0 ? sent : undefined;
      const files = (folder: string) => db.access.find((r) => r.kind === 'folder' && r.folder === folder) as { files: number } | undefined;
      db.reviews.set(id, {
        id, agentName: draft.name, isNew: !base, builder: { id: me().id, name: me().name }, sentAt: iso(), note,
        summary: [base ? `A better version of ${base.name}: ${draft.description}` : `A new agent. ${draft.job}`, 'It writes a result, which the person chooses to save'],
        permissionChanges: permissionChanges(base?.access ?? [], draft.access),
        touches: draft.access.map((a) => `${a.folder} folder, ${files(a.folder)?.files ?? 0} files`),
        risk: draft.risk, confirmFolder: draft.risk === 'Medium' ? draft.access.find((a) => a.can.includes('change'))?.folder : undefined,
        requiredApprovers: draft.requiredApprovers, approvals: [], tests: copy(tests), status: 'waiting', advanced: copy(draft.advanced),
        sentTo: draft.requiredApprovers > 1 ? db.people.filter((p) => canApprove(p.role)).map((p) => p.id) : [approver],
      });
      Object.assign(sent, { status: sent.version > 0 ? 'Suspended' : 'Waiting for approval', hasReview: true, changeRequest: undefined });
      log(`Sent ${draft.name} for approval`);
    },
    async getReview(id) {
      await wait();
      const { sentTo: _sentTo, ...review } = mustFind(db.reviews.get(id), 'review');
      return copy(review);
    },
    async approve(id, password) {
      await wait();
      const review = mustFind(db.reviews.get(id), 'review');
      if (review.builder.id === db.currentUserId) throw forbidden('You can’t approve your own agent.');
      if (!canApprove(me().role)) throw forbidden('Only supervisors and administrators can approve agents.');
      if (review.tests.some((t) => t.security && !t.passed)) throw forbidden('This agent failed a security test, so it can’t be approved.');
      if (review.approvals.some((a) => a.userId === db.currentUserId)) throw forbidden('You have already approved this agent. Someone else has to approve it too.');
      checkPassword(password, 'Nothing was approved.');
      review.approvals.push({ userId: me().id, name: me().name });
      if (review.approvals.length < review.requiredApprovers) return log(`Gave the first approval for ${review.agentName}`);

      review.status = 'live';
      const draft = db.drafts.get(id);
      const sent = findAgent(id);
      const target = draft?.basedOn ? findAgent(draft.basedOn) : sent;
      const version = Math.max(0, ...target.versions.map((v) => v.version)) + 1;
      // Seeded reviews have no draft, so apply their changes to the agent itself.
      target.access = draft ? copy(draft.access) : withChanges(target.access, review.permissionChanges);
      Object.assign(target, {
        status: 'Live', version, hasReview: false, changeRequest: undefined, approval: { by: `${me().name}, ${me().role}`, at: iso() },
        versions: [{ version, at: iso(), note: version === 1 ? 'First version' : (review.summary[0] ?? 'New version') }, ...target.versions],
      });
      if (target !== sent) {
        target.suggestion = undefined;
        db.agents = db.agents.filter((a) => a !== sent);
      }
      db.drafts.delete(id);
      touchRecent({ id: `recent-${id}`, name: review.agentName, at: iso(), status: 'Done', opens: { kind: 'agent', id: target.id }, owner: review.builder.id });
      log(`Approved ${review.agentName}, version ${version}`);
    },
    async requestChanges(id, note) {
      await wait();
      const review = mustFind(db.reviews.get(id), 'review');
      if (!canApprove(me().role) || review.builder.id === db.currentUserId) throw forbidden('Only another supervisor or administrator can ask for changes.');
      review.status = 'changes requested';
      const agent = findAgent(id);
      Object.assign(agent, { status: agent.version > 0 ? 'Suspended' : 'Draft', hasReview: false, changeRequest: { by: me().name, note } });
      if (!db.drafts.has(id)) {
        db.drafts.set(id, {
          id, name: agent.name, job: agent.job, description: agent.job, instructions: `1. ${agent.job}`, access: withChanges(agent.access, review.permissionChanges), risk: review.risk,
          requiredApprovers: review.requiredApprovers, advanced: review.advanced,
        });
      }
      touchRecent({ id: `recent-${id}`, name: review.agentName, at: iso(), status: 'Needs attention', opens: { kind: 'agent', id }, owner: review.builder.id });
      log(`Asked for changes to ${review.agentName}`);
    },
    async rollBack(agentId, version) {
      await wait();
      const agent = findAgent(agentId);
      mustFind(agent.versions.find((v) => v.version === version), 'version');
      agent.version = version;
      log(`Went back to version ${version} of ${agent.name}`);
    },
    async setSchedule(agentId, schedule) {
      await wait();
      const agent = findAgent(agentId);
      if (schedule && agent.access.some((a) => a.can.includes('run') || a.can.includes('system'))) throw forbidden('Only agents that look at or change files can run automatically. Nothing was changed.');
      agent.schedule = schedule;
      log(schedule ? `Set ${agent.name} to run automatically` : `Stopped ${agent.name} running automatically`);
    },
    async listUpdates() {
      await wait();
      return copy(db.updates);
    },
    async approveUpdates(id) {
      await wait();
      if (!canApprove(me().role)) throw forbidden('Only supervisors and administrators can approve updates.');
      const batch = mustFind(db.updates.find((u) => u.id === id), 'update');
      db.updates = db.updates.filter((u) => u !== batch);
      log(`Approved a newer reading tool for ${batch.agents.length} agents`);
    },

    privacy: () => listed(
      controls.privacy,
      () => ({
        activity: db.activity.map((e) => ({ ...e, changedLater: controls.tampered && e.id === 'e4' })),
        verify: controls.tampered ? ('tampered' as const) : ('complete' as const), blocked: 3,
      }),
      { activity: [], verify: 'complete' as const, blocked: 0 },
      'The history is safe and still being recorded. Try again.',
    ),
    async saveReport() {
      await wait();
      db.docs.unshift({ id: nextId('doc'), name: 'History-report.pdf', pageCount: 1, addedAt: iso(), madeByYou: true, status: 'ready', heading: 'History report', pages: [{ page: 1, lines: db.activity.map((e) => `${e.who}: ${e.what}`) }] });
      log('Saved a history report');
    },
    async access() {
      await wait();
      return copy(db.access);
    },
    async updateAccess(rule) {
      await wait();
      needAdministrator();
      db.access = db.access.map((r) => (r.id === rule.id ? copy(rule) : r));
      log(`Changed access for ${rule.kind === 'folder' ? rule.folder : rule.app}`);
    },

    async search(q) {
      await wait();
      const all: SearchHit[] = [
        ...visibleAgents().map((a): SearchHit => ({ id: a.id, kind: 'Agent', name: a.name })),
        ...db.docs.map((d): SearchHit => ({ id: d.id, kind: 'Document', name: d.name })),
        ...[...db.pastRuns.values()].map((r): SearchHit => ({ id: r.runId, kind: 'Past work', name: r.title })),
        ...(['Models', 'People and roles', 'Appearance', 'Storage', 'Suggestions'] as const).map((s): SearchHit => ({ id: slug(s), kind: 'Setting', name: s })),
      ];
      const query = q.trim().toLowerCase();
      if (query) return all.filter((h) => h.name.toLowerCase().includes(query));
      // Nothing typed yet: a few of each kind.
      return all.filter((h) => all.filter((o) => o.kind === h.kind).indexOf(h) < 2);
    },
    settings: () => listed(controls.settings, () => ({ ...db.settings, people: db.people }), { ...db.settings, people: db.people }, 'Nothing was changed. Try again.'),
    async changeSettings(change) {
      await wait();
      switch (change.kind) {
        case 'role': {
          needAdministrator();
          const person = mustFind(db.people.find((p) => p.id === change.userId), 'person');
          if (person.role === 'Administrator' && change.role !== 'Administrator' && db.people.filter((p) => p.role === 'Administrator').length === 1) {
            throw forbidden(`${person.name} is the only administrator. Make someone else an administrator first.`);
          }
          person.role = change.role;
          return log(`Gave ${person.name} the ${change.role} role`);
        }
        case 'addPerson':
          needAdministrator();
          db.people.push({ id: nextId('person'), name: change.name, role: change.role });
          return log(`Added ${change.name} as ${change.role}`);
        case 'addModel':
          db.settings.models.push({ id: nextId('model'), name: change.fileName.replace(/\.\w+$/, ''), use: 'Added from a file', size: '3.8 GB', technicalName: change.fileName });
          return log(`Added a model from ${change.fileName}`);
        case 'emptyRecycle':
          needAdministrator();
          Object.assign(db.settings.storage, { recycleSize: '0 GB', recycleFiles: 0 });
          return log('Emptied the recycle folder');
        case 'suggestions':
          db.settings.suggestions = change.on;
          return log(change.on ? 'Turned on suggestions' : 'Turned off suggestions');
      }
    },

    async createAccount(name) {
      await wait();
      controls.newComputer = false;
      const old = me();
      old.name = name;
      for (const a of db.agents) if (a.owner.id === old.id) a.owner.name = name;
      for (const r of db.reviews.values()) if (r.builder.id === old.id) r.builder.name = name;
    },
    async *installModel(choice) {
      const totalGB = { general: 4.7, light: 2.1, file: 4.7 }[choice];
      for (const part of [0, 0.21, 0.43, 0.64, 0.85, 1]) {
        yield { doneGB: totalGB * part, totalGB, minutesLeft: Math.ceil((1 - part) * totalGB * 2.35), ready: false };
        await sleep(tick * 0.8);
      }
      yield { doneGB: totalGB, totalGB, minutesLeft: 0, ready: true };
    },
  };

  const control = {
    get: () => controls,
    set: (change: Partial<MockControls>) => {
      controls = { ...controls, ...change };
    },
    /** Signs in as the person who has this role. */
    setRole: (role: Role) => {
      const id = role === 'Supervisor' ? 'arun' : role === 'Administrator' ? 'kavitha' : 'meena';
      db.currentUserId = id;
      me().role = role;
    },
    reset: () => {
      for (const run of running.values()) run.stop();
      db = seed(now());
      controls = { ...CONTROLS };
    },
  };
  return { api, control };
}
export type MockControl = ReturnType<typeof createMockApi>['control'];
