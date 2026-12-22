import type {
  Agent, AttentionItem, AuditFilter, Automation, Dashboard, Doc, DocProgress, Draft, DraftInput, Entry, Review, Risk, Role, RunEvent, RunInput, RunResult, Session, Step, TestResult, Worktree,
} from '../../domain/types';
import { MODELS } from '../../domain/models';
import { nextRun } from '../../domain/schedule';
import { canAdminister, canApprove, canRunAlone, formatMB, formatWhen, localDay, plural, sessionMatches } from '../../domain/words';
import { ApiError, type OrchestratorApi } from '../OrchestratorApi';
import { advancedFor, emptyState, fingerprintOf, slug, type MockAutomation, type MockDoc, type MockSession, type MockState, type MockWorktree, type RunScenario } from './state';

export type ListState = 'normal' | 'empty' | 'loading' | 'error';

/** Switches the /dev page uses to reach any state. */
export interface MockControls {
  system: ListState;
  dashboard: ListState;
  documents: ListState;
  agents: ListState;
  automations: ListState;
  sessions: ListState;
  worktrees: ListState;
  audit: ListState;
  settings: ListState;
  tampered: boolean;
  failTest: boolean;
  nextRun: RunScenario | null;
}
const CONTROLS: MockControls = {
  system: 'normal', dashboard: 'normal', documents: 'normal', agents: 'normal', automations: 'normal', sessions: 'normal', worktrees: 'normal', audit: 'normal', settings: 'normal',
  tampered: false, failTest: false, nextRun: null,
};

export interface MockOptions {
  /** Waiting time for a request, in milliseconds. */
  latency?: () => number;
  /** Time between progress events, in milliseconds. */
  tick?: number;
  now?: () => Date;
  /** What is in the app at the start. Left out for a fresh install. */
  state?: MockState;
}

const MIN_PASSWORD = 10;
const MAX_TRIES = 5;
const LOCK_SECONDS = 30;
const copy = <T,>(value: T): T => structuredClone(value);
const NOT_CONNECTED = 'Orchestrator isn’t connected to its engine yet, so no agent can work.';

type Run = { stopped: boolean; stop: () => void; whenStopped: Promise<void> };
const WEEK = 7 * 86_400_000;

export function createMockApi({ latency = () => 300 + Math.random() * 600, tick = 1000, now = () => new Date(), state = emptyState() }: MockOptions = {}) {
  let db = state;
  let controls = { ...CONTROLS };
  let counter = 0;
  const nextId = (prefix: string) => `${prefix}-${++counter}`;
  let wrongTries = 0;
  let lockedUntil = 0;

  /** Every run in progress. Calling `stop` ends its waiting straight away. */
  const running = new Map<string, Run>();
  const decisions = new Map<string, (d: 'approve' | 'change' | 'cancel') => void>();

  const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
  const wait = () => sleep(latency());
  const me = () => {
    const person = db.people.find((p) => p.id === db.currentUserId);
    if (!person) throw db.people.length ? new ApiError('signed-out', 'You are logged out. Log in to carry on.') : new ApiError('no-account', 'This computer has no account yet.');
    return person;
  };
  const lockedFor = () => Math.max(0, Math.ceil((lockedUntil - now().getTime()) / 1000));
  const iso = () => now().toISOString();

  function log(type: Entry['type'], what: string, detail = '', { who = me().name, result = 'Done' as Entry['result'] } = {}) {
    const at = iso();
    // Each fingerprint also covers the one before it, so the order is part of the history.
    const fingerprint = fingerprintOf([db.activity[0]?.fingerprint, at, who, what, type, result, detail].join('\n'));
    db.activity.unshift({ id: nextId('entry'), at, who, what, type, result, detail, fingerprint, changedLater: false });
  }
  function mustFind<T>(value: T | undefined, what: string): T {
    if (!value) throw new ApiError('not-found', `This ${what} is no longer here. Nothing was changed.`);
    return value;
  }
  /** The mock has one password for everyone. */
  const isPassword = (password: string) => (db.password === undefined ? password.length >= MIN_PASSWORD : password === db.password);
  function checkPassword(password: string, safe: string) {
    if (!isPassword(password)) throw new ApiError('password', `That password isn’t right. ${safe} Try again.`);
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

  const findSession = (id: string) => mustFind(db.sessions.find((x) => x.id === id), 'session');
  const isToday = (at: string) => new Date(at).toDateString() === now().toDateString();
  const allTurns = () => [...db.sessions, ...db.removedSessions].flatMap((x) => x.turns);
  const resultOf = (runId: string) => {
    const end = allTurns().find((t) => t.runId === runId)?.end;
    return end?.type === 'result' ? end.result : undefined;
  };
  function publicSession({ turns: _turns, resume: _resume, owner: _owner, ...session }: MockSession): Session {
    return session;
  }
  const mySessions = () => db.sessions.filter((x) => !x.owner || x.owner === db.currentUserId).sort((a, b) => b.at.localeCompare(a.at));

  /** Registers work that `stopRun` and `stopAll` can end. */
  function beginRun(runId: string) {
    let stop!: () => void;
    const whenStopped = new Promise<void>((r) => (stop = r));
    const run: Run = { stopped: false, stop: () => { run.stopped = true; stop(); }, whenStopped };
    running.set(runId, run);
    /** Waits, and reports whether the run may carry on. */
    const carryOn = async (ms: number) => {
      await Promise.race([sleep(ms), whenStopped]);
      return !run.stopped;
    };
    return { run, carryOn };
  }

  // Runs ----------------------------------------------------------------------

  /** Files attached while automatic saving is off can be used, but are not in Documents. */
  const findUsable = (id?: string) => db.docs.find((d) => d.id === id);
  /** The start of a request, short enough for a title. */
  const shorten = (text: string) => (text.length > 60 ? `${text.slice(0, 57).trimEnd()}...` : text);
  /** Who can help when a rule stops something. */
  const helper = (role: Role) => {
    const person = db.people.find((p) => p.role === role && p.id !== db.currentUserId);
    return person && { name: person.name, role: person.role.toLowerCase() };
  };

  async function* startRun(input: RunInput): AsyncGenerator<RunEvent> {
    const runId = nextId('run');
    const { run, carryOn } = beginRun(runId);
    const whenStopped = run.whenStopped;
    const agent = db.agents.find((a) => a.id === input.agentId);
    const doc = findUsable(input.file?.docId);
    const { script } = db;
    const scenario = controls.nextRun ?? script?.choose(input, db) ?? 'answer';
    controls.nextRun = null;
    const title = !script ? shorten(input.text) : (scenario === 'answer' || scenario === 'error') && doc ? doc.heading : agent && scenario === 'answer' ? agent.name : script.titles[scenario];

    const handler = agent ?? db.agents.find((a) => a.id === script?.handlers[scenario]);
    let session = db.sessions.find((x) => x.id === input.sessionId);
    if (!session) {
      session = { id: nextId('session'), title, agentId: handler?.id, agent: handler?.name ?? (script ? 'File agent' : 'Orchestrator'), place: 'main', at: iso(), status: 'Working', archived: false, background: false, unrouted: false, owner: db.currentUserId, turns: [] };
      db.sessions.unshift(session);
    }
    const here = session;
    Object.assign(here, { at: iso(), status: 'Working', archived: false, resume: undefined });
    let ended = false;
    /** Records how the run ended, so the session can be opened again. */
    const end = (event: RunEvent, status: Session['status']): RunEvent => {
      ended = true;
      here.turns.push({ runId, title, input: copy(input), end: copy(event) });
      Object.assign(here, { at: iso(), status });
      return copy(event);
    };
    const finish = (result: RunResult) => end({ type: 'result', result }, 'Done');
    const cancel = () => end({ type: 'cancelled' }, 'Stopped');

    try {
      yield { type: 'started', runId, sessionId: here.id, title };
      if (!script) {
        if (!(await carryOn(latency()))) return yield cancel();
        return yield end({ type: 'failed', reason: `${NOT_CONNECTED} Nothing was changed, and your request is kept in Sessions.` }, 'Failed');
      }
      const names = script.steps[scenario];
      const steps = (current: number): RunEvent => ({
        type: 'steps',
        steps: names.map(([doing, done], i): Step => ({ doing, done, status: i < current ? 'done' : i === current ? 'now' : 'next' })),
      });
      for (let i = 0; i < names.length; i++) {
        yield steps(i);
        if (scenario === 'working' && i === 1) await whenStopped;
        if (!(await carryOn(tick))) return yield cancel();
        if (scenario === 'error' && i === 0) {
          return yield end({ type: 'error', problem: script.problem }, 'Failed');
        }
      }
      yield steps(names.length);

      if (scenario === 'blocked') {
        log('Blocked', 'Stopped a request to send an email', 'The request came from Chat. Nothing was sent.', { result: 'Blocked' });
        const contact = helper(me().role === 'Supervisor' ? 'Administrator' : 'Supervisor');
        return yield end({
          type: 'blocked',
          block: {
            text: 'Sending an email would let a file leave this computer. The request was stopped and nothing was sent. You can save the note here instead.',
            canSaveNote: true, contact: me().role === 'Administrator' ? undefined : contact,
          },
        }, 'Blocked');
      }
      if (scenario === 'system' && !canAdminister(me().role)) {
        log('Blocked', 'Stopped a change to a system setting', 'Only an administrator can change system settings. Nothing was changed.', { result: 'Blocked' });
        return yield end({
          type: 'blocked',
          block: { text: 'Only an administrator can change system settings. The request was stopped and nothing was changed.', canSaveNote: false, contact: helper('Administrator') },
        }, 'Blocked');
      }
      if (scenario === 'answer' || scenario === 'working' || scenario === 'error') return yield finish(script.answer(input, db));

      // Everything below changes something, so it waits for the person first.
      const id = nextId('action');
      const action = script.action(scenario, id);
      const decision = new Promise<'approve' | 'change' | 'cancel'>((r) => decisions.set(id, r));
      here.status = 'Needs approval';
      here.resume = copy(input);
      yield { type: 'needsApproval', action };
      const answer = await Promise.race([decision, whenStopped.then(() => 'cancel' as const)]);
      decisions.delete(id);
      here.resume = undefined;
      if (answer !== 'approve') return yield cancel();
      here.status = 'Working';
      if (!(await carryOn(tick))) return yield cancel();
      if (action.kind === 'move') {
        log('File changes', `Moved ${action.moves.length} files in ${script.moved.folder}`, `${script.moved.how} This can be undone.`);
        yield finish({ kind: 'files', actionId: id, moved: action.moves.length, folder: script.moved.folder, undone: false });
      } else if (action.kind === 'program') {
        log('Programs run', 'Ran a program in the sealed test area', action.kind === 'program' ? action.purpose : '');
        yield finish({ kind: 'program', output: script.programOutput });
      } else {
        log('Settings', `Changed a system setting: ${action.title}`, action.effect);
        yield finish({ kind: 'system', done: action.title });
      }
    } finally {
      running.delete(runId);
      // The interface stopped listening part way through.
      if (!ended && here.status === 'Working') here.status = 'Stopped';
    }
  }

  // Documents -------------------------------------------------------------------

  const usedIn = (id: string): Doc['usedIn'] => {
    const found = mySessions().filter((x) => x.turns.some((t) => t.end.type === 'result' && (t.input.file?.docId === id || (t.end.result.kind === 'answer' && t.end.result.findings.some((f) => f.source.docId === id)))));
    return found.filter((x, i) => found.findIndex((y) => y.title === x.title) === i).slice(0, 5).map((x) => ({ sessionId: x.id, title: x.title }));
  };
  const publicDoc = (d: MockDoc): Doc => copy({ ...d, usedIn: usedIn(d.id) });
  const saved = () => db.docs.filter((d) => !d.temporary);

  /** Reading, indexing and ready, one step per tick. */
  async function* readDocument(doc: MockDoc): AsyncGenerator<DocProgress> {
    doc.status = 'reading';
    // Nothing can count the pages yet, so none are claimed.
    yield { doc: publicDoc(doc) };
    await sleep(tick);
    const problem = db.script?.fileProblem(doc.name);
    if (problem) {
      Object.assign(doc, problem);
      return yield { doc: publicDoc(doc) };
    }
    Object.assign(doc, { status: 'indexing', pagesRead: undefined });
    for (const part of [0.3, 0.7, 1]) {
      doc.indexed = part;
      yield { doc: publicDoc(doc) };
      await sleep(tick / 2);
    }
    Object.assign(doc, { status: 'ready', problem: undefined, pagesRead: undefined, indexed: undefined });
    yield { doc: publicDoc(doc) };
  }

  // Automations -----------------------------------------------------------------

  const findAutomation = (id: string) => mustFind(db.automations.find((a) => a.id === id), 'automation');
  function publicAutomation({ runs, ...a }: MockAutomation): Automation {
    const agent = db.agents.find((x) => x.id === a.agentId);
    const last = runs.find((r) => r.result === 'Done' || r.result === 'Failed');
    return copy({
      ...a, agent: agent?.name ?? 'An agent that was removed', folders: agent?.access ?? [], running: runs.some((r) => r.result === 'Working'),
      nextAt: a.state === 'on' && db.schedulerOn ? nextRun(a.when, now()).toISOString() : undefined,
      last: last && { result: last.result as 'Done' | 'Failed', reason: last.reason },
    });
  }
  function whyItFails(a: MockAutomation): string | undefined {
    const agent = db.agents.find((x) => x.id === a.agentId);
    if (agent?.status !== 'Live') return `${agent?.name ?? 'Its agent'} isn’t live, so it can’t run. Choose another agent, or wait until it is approved. Nothing was changed.`;
    return db.script ? db.script.automationFailure(a, db) : `${NOT_CONNECTED} Nothing was changed.`;
  }

  async function* runAutomationNow(id: string): AsyncGenerator<RunEvent> {
    await wait();
    // Whoever started it may have logged out by now, or before it ends.
    const starter = me().name;
    const a = findAutomation(id);
    if (a.runs.some((r) => r.result === 'Working')) throw forbidden(`${a.name} is already running.`);
    const agent = findAgent(a.agentId);
    const runId = nextId('run');
    const { carryOn } = beginRun(runId);
    const started = now().getTime();
    const input: RunInput = { text: a.task, agentId: a.agentId };
    const session: MockSession = { id: nextId('session'), title: a.name, agentId: agent.id, agent: agent.name, place: 'main', at: iso(), status: 'Working', archived: false, background: true, unrouted: false, turns: [] };
    db.sessions.unshift(session);
    const record: MockAutomation['runs'][number] = { id: runId, at: iso(), result: 'Working', seconds: 0, sessionId: session.id };
    a.runs.unshift(record);
    const end = (event: RunEvent, result: 'Done' | 'Failed' | 'Stopped', reason?: string): RunEvent => {
      Object.assign(record, { result, reason, seconds: Math.max(1, Math.round((now().getTime() - started) / 1000)) });
      session.turns.push({ runId, title: a.name, input, end: copy(event) });
      session.status = result;
      log('Automations', { Done: `Ran ${a.name}`, Failed: `${a.name} failed`, Stopped: `Stopped ${a.name}` }[result], reason ?? `${starter} started it with Run now.`, { who: starter, result });
      return event;
    };
    try {
      yield { type: 'started', runId, sessionId: session.id, title: a.name };
      if (!db.script) {
        const reason = whyItFails(a)!;
        return yield end({ type: 'failed', reason }, 'Failed', reason);
      }
      const names = db.script.automationSteps;
      for (let i = 0; i < names.length; i++) {
        yield { type: 'steps', steps: names.map(([doing, done], j): Step => ({ doing, done, status: j < i ? 'done' : j === i ? 'now' : 'next' })) };
        if (!(await carryOn(tick))) return yield end({ type: 'cancelled' }, 'Stopped');
        const reason = i === 1 ? whyItFails(a) : undefined;
        if (reason) return yield end({ type: 'failed', reason }, 'Failed', reason);
      }
      yield end({ type: 'result', result: db.script.automationAnswer(a, db) }, 'Done');
    } finally {
      running.delete(runId);
      if (record.result === 'Working') Object.assign(record, { result: 'Stopped' });
      if (session.status === 'Working') session.status = 'Stopped';
    }
  }

  // Home --------------------------------------------------------------------------

  const waitingReviews = () => (!canApprove(me().role) ? [] : [...db.reviews.values()]
    .filter((r) => r.status === 'waiting' && r.sentTo.includes(db.currentUserId) && r.builder.id !== db.currentUserId && !r.approvals.some((a) => a.userId === db.currentUserId))
    .sort((a, b) => b.sentAt.localeCompare(a.sentAt)));
  const waitingWorktrees = () => (canApprove(me().role) ? db.worktrees.filter((w) => w.sentForApproval && w.owner.id !== db.currentUserId) : []);
  function attention(): AttentionItem[] {
    return [
      ...waitingReviews().map((r): AttentionItem => ({ kind: 'review', id: r.id, agent: r.about === 'agent' ? r.agentName : `${r.agentName}, running on its own`, from: r.builder.name })),
      ...waitingWorktrees().map((w): AttentionItem => ({ kind: 'worktree', id: w.id, name: w.name, from: w.owner.name })),
      ...db.automations.map(publicAutomation).filter((a) => a.last?.result === 'Failed').map((a): AttentionItem => ({ kind: 'automation', id: a.id, name: a.name, reason: a.last?.reason ?? '' })),
      ...saved().filter((d) => d.status === 'attention').map((d): AttentionItem => ({ kind: 'document', id: d.id, name: d.name, problem: d.problem ?? '' })),
      ...(canApprove(me().role) ? db.updates : []).map((u): AttentionItem => ({ kind: 'update', id: u.id, title: u.title, agents: u.agents.length })),
    ];
  }
  const drift = (value: number, by: number, min: number, max: number) => Math.min(max, Math.max(min, value + (Math.random() - 0.5) * by));
  function readSystem() {
    if (!db.system) return null;
    const { cpu, memory } = db.system;
    cpu.load = Math.round(drift(cpu.load, 8, 4, 46));
    memory.usedGB = Math.round(drift(memory.usedGB, 0.3, memory.totalGB * 0.68, memory.totalGB * 0.76) * 10) / 10;
    return db.system;
  }

  // Audit log -----------------------------------------------------------------------

  const audited = (f: AuditFilter) => db.activity
    .filter((e) => (!f.type || e.type === f.type) && (!f.who || e.who === f.who) && (!f.from || localDay(new Date(e.at)) >= f.from) && (!f.to || localDay(new Date(e.at)) <= f.to))
    .map((e) => ({ ...e, changedLater: controls.tampered && e.id === 'e7' }));

  // Worktrees -------------------------------------------------------------------------

  const findWorktree = (id: string) => mustFind(db.worktrees.find((w) => w.id === id), 'worktree');
  const publicWorktree = ({ diff: _diff, ...w }: MockWorktree): Worktree => w;

  // Agents --------------------------------------------------------------------

  function riskOf(access: DraftInput['access']): Risk {
    const secret = new Set(db.access.flatMap((r) => (r.kind === 'folder' && r.sensitivity === 'Confidential' ? [r.folder] : [])));
    if (access.some((a) => a.can.includes('run') || a.can.includes('system') || secret.has(a.folder))) return 'High';
    return access.some((a) => a.can.includes('change')) ? 'Medium' : 'Low';
  }
  /** The name, job and instructions of a new draft. A name is only a suggestion the person can change. */
  function writeDraft({ skillFile, description }: DraftInput): { name: string; job: string; instructions: string; known: boolean } {
    const sentences = description.split(/(?<=\.)\s+/).filter(Boolean);
    const instructions = (sentences.length ? sentences : ['Follow the steps in the imported skill file.']).map((s, i) => `${i + 1}. ${s}`).join('\n');
    if (skillFile) {
      const name = skillFile.replace(/\.\w+$/, '').replace(/[-_]+/g, ' ').trim();
      return { name: name.charAt(0).toUpperCase() + name.slice(1), job: 'Does the job described in the imported skill file.', instructions, known: false };
    }
    const found = db.script?.draft(description);
    return { name: 'New agent', job: sentences[0] ?? '', instructions, known: !!found, ...found };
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
  const forbidden = (message: string) => new ApiError('not-allowed', message);

  const api: OrchestratorApi = {
    async session() {
      await wait();
      const { id, name, role } = me();
      return { user: { id, name }, role, workspace: db.workspace };
    },

    systemInfo: () => listed(controls.system, readSystem, db.system, 'Windows didn’t answer in time. Nothing is wrong with your files.'),
    dashboard: async () => listed<Dashboard>(controls.dashboard, () => {
      const next = db.automations.map(publicAutomation).filter((a) => a.nextAt).sort((a, b) => a.nextAt!.localeCompare(b.nextAt!))[0];
      return {
        agentsLive: visibleAgents().filter((a) => a.status === 'Live').length,
        runsToday: mySessions().filter((x) => isToday(x.at)).length,
        documentsReady: saved().filter((d) => d.status === 'ready').length,
        documentsReading: saved().filter((d) => ['queued', 'reading', 'indexing'].includes(d.status)).length,
        nextAutomation: next && { name: next.name, at: next.nextAt! },
        waitingForApproval: canApprove(me().role) ? waitingReviews().length + waitingWorktrees().length : undefined,
        blockedToday: db.activity.filter((e) => e.type === 'Blocked' && isToday(e.at)).length,
        attention: attention(),
        recentRuns: mySessions().filter((x) => !x.archived).slice(0, 5).map(publicSession),
      };
    }, { agentsLive: 0, runsToday: 0, documentsReady: 0, documentsReading: 0, waitingForApproval: canApprove(me().role) ? 0 : undefined, blockedToday: 0, attention: [], recentRuns: [] }, 'Your work is safe. Try again.'),

    listDocuments: () => listed(controls.documents, () => saved().map(publicDoc), [], 'Another copy of Orchestrator may be using them. Close the other window, then try again. Your files are safe.'),
    async *addDocuments(files, { source }) {
      const temporary = source === 'chat' && !db.settings.documents.saveFromChat;
      const added: MockDoc[] = [];
      for (const file of files) {
        const old = saved().find((d) => d.name.toLowerCase() === file.name.toLowerCase());
        // The same file from Chat is already kept, so Chat uses the copy that is here.
        if (old && source === 'chat') {
          yield { doc: publicDoc(old) };
          continue;
        }
        const doc: MockDoc = {
          id: nextId('doc'), name: file.name, sizeMB: file.size / 1_000_000, source, addedAt: iso(), temporary: temporary || undefined,
          status: old ? 'duplicate' : 'queued', duplicateOf: old?.id, heading: file.name.replace(/\.\w+$/, '').replace(/[-_]+/g, ' '), pages: [],
        };
        db.docs.unshift(doc);
        if (!old) added.push(doc);
        if (!temporary && !old) log('Documents', `Added ${file.name}`, source === 'chat' ? 'Attached in Chat and saved automatically.' : 'Added from the Documents page.');
        yield { doc: publicDoc(doc) };
      }
      await sleep(tick / 2);
      for (const doc of added) if (db.docs.includes(doc)) yield* readDocument(doc);
    },
    async *readAgain(id) {
      await wait();
      const doc = findDoc(id);
      Object.assign(doc, { status: 'queued', problem: undefined });
      yield { doc: publicDoc(doc) };
      await sleep(tick / 2);
      yield* readDocument(doc);
    },
    async removeDocument(id) {
      await wait();
      const doc = findDoc(id);
      db.docs = db.docs.filter((d) => d !== doc);
      db.removedDocs.unshift({ doc, at: iso() });
      log('Documents', `Removed ${doc.name}`, `Questions can no longer use it. It can be put back for ${db.settings.documents.keepRemovedDays} days.`);
    },
    async restoreDocument(id) {
      await wait();
      const { doc } = mustFind(db.removedDocs.find((r) => r.doc.id === id), 'document');
      db.removedDocs = db.removedDocs.filter((r) => r.doc !== doc);
      db.docs.push(doc);
      db.docs.sort((a, b) => b.addedAt.localeCompare(a.addedAt));
      log('Documents', `Put ${doc.name} back`, 'Questions can use it again.');
    },
    async listRemovedDocuments() {
      await wait();
      return db.removedDocs.map(({ doc, at }) => ({ id: doc.id, name: doc.name, removedAt: at }));
    },
    storageStats: () => listed(controls.documents, () => {
      const count = (...statuses: Doc['status'][]) => saved().filter((d) => statuses.includes(d.status)).length;
      return {
        ready: count('ready'), reading: count('queued', 'reading', 'indexing'), attention: count('attention', 'duplicate'), locked: count('locked'),
        sizeMB: saved().reduce((sum, d) => sum + d.sizeMB, 0),
      };
    }, { ready: 0, reading: 0, attention: 0, locked: 0, sizeMB: 0 }, 'Your files are safe. Try again.'),

    startRun,
    async stopRun(runId) {
      running.get(runId)?.stop();
    },
    async stopAll() {
      await wait();
      for (const run of running.values()) run.stop();
      log('Settings', 'Stopped all activity', 'Every agent working on this computer was stopped. No files were changed.');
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
      for (const { end } of allTurns()) {
        if (end.type === 'result' && end.result.kind === 'files' && end.result.actionId === actionId) {
          end.result.undone = true;
          log('File changes', `Put ${end.result.moved} files back in ${end.result.folder}`, 'Everything is as it was before.');
          return;
        }
      }
      throw new ApiError('not-found', 'This can’t be undone any more. Your files were not touched.');
    },
    async saveOutput(runId) {
      await wait();
      const result = resultOf(runId);
      const file = mustFind(result?.kind === 'answer' && result.file ? result.file : db.script?.note, 'note');
      if (result?.kind === 'answer' && result.file) result.file.saved = true;
      db.docs = [
        { id: nextId('doc'), name: file.name, pageCount: 1, sizeMB: 0.05, source: 'chat', addedAt: iso(), madeByYou: true, status: 'ready', heading: file.heading, pages: [{ page: 1, lines: file.lines }] },
        ...db.docs.filter((d) => d.name !== file.name),
      ];
      log('Documents', `Saved ${file.name}`, 'One page, saved in Documents from Chat.');
    },

    async unlockDocument(id, password) {
      await wait();
      const doc = findDoc(id);
      if (password.length < 4) throw new ApiError('password', 'That password didn’t open the file. The file is safe. Check the password and try again.');
      doc.status = 'ready';
      doc.problem = undefined;
      log('Documents', `Unlocked ${doc.name}`, 'It was opened with its password and can be used for questions.');
    },
    async resolveDocument(id, how) {
      await wait();
      const doc = findDoc(id);
      if (how === 'skip' || how === 'keep one') {
        db.docs = db.docs.filter((d) => d !== doc);
        return;
      }
      if (how === 'replace') {
        db.docs = db.docs.filter((d) => d.id !== doc.duplicateOf);
        log('Documents', `Replaced ${doc.name}`, 'The new copy is used for questions from now on.');
      }
      Object.assign(doc, { status: 'ready', problem: undefined, duplicateOf: undefined });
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
        if (input.description !== old.description) old.instructions = writeDraft(input).instructions;
        Object.assign(old, { description: input.description, access: copy(input.access), risk, requiredApprovers, advanced: advancedFor(old.name, input.access.map((a) => a.folder)) });
        const agent = findAgent(old.id);
        if (agent.version === 0) agent.access = copy(input.access);
        db.testResults.delete(old.id);
        return copy(old);
      }
      const base = input.basedOn ? findAgent(input.basedOn) : undefined;
      const written = writeDraft(input);
      const [foundName, foundJob] = base ? [base.name, base.job] : [written.name, written.job];
      let id = base ? `${base.id}-next` : slug(foundName);
      let name = foundName;
      // Carry on with your own draft of the same job; otherwise use a free name.
      for (let n = 2; db.agents.some((a) => a.id === id && !((written.known || base) && a.status === 'Draft' && a.owner.id === db.currentUserId)); n++) {
        id = `${slug(foundName)}-${n}`;
        name = `${foundName} ${n}`;
      }
      const draft: Draft = {
        ...copy(input), id, name, job: foundJob, risk, requiredApprovers, instructions: written.instructions,
        advanced: advancedFor(name, input.access.map((a) => a.folder)),
      };
      const agent: Agent = { id, name, job: foundJob, owner: { id: me().id, name: me().name }, status: 'Draft', version: 0, versions: [], access: copy(input.access), autoRuns: 'no', hasReview: false };
      db.agents = [...db.agents.filter((a) => a.id !== id), agent];
      db.drafts.set(id, draft);
      db.testResults.delete(id);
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
      // A changed draft has to be tested again.
      db.testResults.delete(id);
      return copy(draft);
    },
    async *testDraft(id, sampleDocId) {
      mustFind(db.drafts.get(id), 'draft');
      const { script } = db;
      if (!script) {
        await wait();
        throw new ApiError('unavailable', 'Testing needs Orchestrator’s engine, which isn’t connected yet. Nothing was run, and your draft is saved.');
      }
      const unreadable = db.docs.find((d) => d.id === sampleDocId && d.problem);
      const results: TestResult[] = [];
      for (const [i, test] of script.tests.entries()) {
        yield { type: 'running', name: test.name };
        await sleep(tick * 0.6);
        const result: TestResult =
          i === 0 && unreadable ? { ...test, passed: false, detail: `${unreadable.name} has a page that can’t be read, so the agent had to guess. Pick another sample, or fix the file first.` }
          : controls.failTest && test.name === script.failedTest.name ? script.failedTest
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
      const files = (folder: string) => db.access.flatMap((r) => (r.kind === 'folder' && r.folder === folder && r.files !== undefined ? [`, ${plural(r.files, 'file')}`] : []))[0] ?? '';
      db.reviews.set(id, {
        id, about: 'agent', agentId: base?.id ?? id, agentName: draft.name, isNew: !base, builder: { id: me().id, name: me().name }, sentAt: iso(), note,
        summary: [base ? `A better version of ${base.name}: ${draft.description}` : `A new agent. ${draft.job}`, 'It writes a result, which the person chooses to save'],
        permissionChanges: permissionChanges(base?.access ?? [], draft.access),
        touches: draft.access.map((a) => `${a.folder} folder${files(a.folder)}`),
        risk: draft.risk, confirmFolder: draft.risk === 'Medium' ? draft.access.find((a) => a.can.includes('change'))?.folder : undefined,
        requiredApprovers: draft.requiredApprovers, approvals: [], tests: copy(tests), status: 'waiting', advanced: copy(draft.advanced),
        sentTo: draft.requiredApprovers > 1 ? db.people.filter((p) => canApprove(p.role)).map((p) => p.id) : [approver],
      });
      Object.assign(sent, { status: sent.version > 0 ? 'Suspended' : 'Waiting for approval', hasReview: true, changeRequest: undefined });
      log('Approvals', `Sent ${draft.name} for approval`, note ? `Message: ${note}` : 'Sent without a message.');
    },
    async requestAutoRuns(agentId) {
      await wait();
      const agent = findAgent(agentId);
      if (agent.status !== 'Live') throw forbidden('Only a live agent can run on its own. Nothing was sent.');
      if (!canRunAlone(agent.access)) throw forbidden(`${agent.name} can run programs or change system settings, so someone has to start it. Nothing was sent.`);
      const risk = riskOf(agent.access);
      const folders = agent.access.map((a) => a.folder);
      const id = `${agentId}--auto`;
      db.reviews.set(id, {
        id, about: 'automatic runs', agentId, agentName: agent.name, isNew: false, builder: { id: me().id, name: me().name }, sentAt: iso(), note: '',
        summary: [`Automations could start ${agent.name} at set times, with nobody at the computer`, 'It could look at and change files in its approved folders, and nothing else'],
        permissionChanges: [], touches: agent.access.map((a) => `${a.folder} folder`), risk, requiredApprovers: risk === 'High' ? 2 : 1, approvals: [], tests: db.script?.tests ?? [], status: 'waiting',
        advanced: advancedFor(agent.name, folders), sentTo: db.people.filter((p) => canApprove(p.role) && p.id !== db.currentUserId).map((p) => p.id),
      });
      Object.assign(agent, { autoRuns: 'waiting', autoRunsNote: undefined });
      log('Approvals', `Asked to let ${agent.name} run on its own`, 'A supervisor or administrator has to approve it.');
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
      if (review.approvals.length < review.requiredApprovers) return log('Approvals', `Gave the first approval for ${review.agentName}`, 'One more person has to approve it.');
      if (review.about === 'automatic runs') {
        review.status = 'live';
        findAgent(review.agentId).autoRuns = 'approved';
        return log('Approvals', `Approved ${review.agentName} to run on its own`, 'Automations can start it at set times.');
      }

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
      // Wider access has to be approved for automatic runs again.
      if (!canRunAlone(target.access)) target.autoRuns = 'no';
      if (target !== sent) {
        target.suggestion = undefined;
        db.agents = db.agents.filter((a) => a !== sent);
      }
      db.drafts.delete(id);
      log('Approvals', `Approved ${review.agentName}, version ${version}`, `${plural(review.requiredApprovers, 'approval')} ${review.requiredApprovers === 1 ? 'was' : 'were'} needed.`);
    },
    async requestChanges(id, note) {
      await wait();
      const review = mustFind(db.reviews.get(id), 'review');
      if (!canApprove(me().role) || review.builder.id === db.currentUserId) throw forbidden('Only another supervisor or administrator can ask for changes.');
      review.status = 'changes requested';
      if (review.about === 'automatic runs') {
        Object.assign(findAgent(review.agentId), { autoRuns: 'no', autoRunsNote: { by: me().name, note } });
        return log('Approvals', `Didn’t let ${review.agentName} run on its own yet`, `Note: ${note}`);
      }
      const agent = findAgent(id);
      Object.assign(agent, { status: agent.version > 0 ? 'Suspended' : 'Draft', hasReview: false, changeRequest: { by: me().name, note } });
      if (!db.drafts.has(id)) {
        db.drafts.set(id, {
          id, name: agent.name, job: agent.job, description: agent.job, instructions: `1. ${agent.job}`, access: withChanges(agent.access, review.permissionChanges), risk: review.risk,
          requiredApprovers: review.requiredApprovers, advanced: review.advanced,
        });
      }
      log('Approvals', `Asked for changes to ${review.agentName}`, `Note: ${note}`);
    },
    async rollBack(agentId, version) {
      await wait();
      const agent = findAgent(agentId);
      mustFind(agent.versions.find((v) => v.version === version), 'version');
      agent.version = version;
      log('Approvals', `Changed ${agent.name} to version ${version}`, 'Everyone uses this version now.');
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
      log('Approvals', `Approved a newer reading tool for ${batch.agents.length} agents`, `${batch.agents.join(', ')}. What they can access stays the same.`);
    },

    listAutomations: () => listed(controls.automations, () => db.automations.map(publicAutomation), [], 'Your automations are safe, and they still run at their set times. Try again.'),
    async saveAutomation(input) {
      await wait();
      const agent = findAgent(input.agentId);
      if (!input.name.trim() || !input.task.trim()) throw forbidden('An automation needs a name and something to do. Nothing was saved.');
      if (agent.status !== 'Live') throw forbidden(`${agent.name} isn’t live, so it can’t be used. Nothing was saved.`);
      if (!canRunAlone(agent.access)) throw forbidden(`${agent.name} can run programs or change system settings, so someone has to start it. Nothing was saved.`);
      if (agent.autoRuns !== 'approved') throw forbidden(`${agent.name} isn’t approved to run on its own yet. Nothing was saved.`);
      const old = input.id ? findAutomation(input.id) : undefined;
      const saved: MockAutomation = { state: 'on', runs: [], ...old, ...copy(input), id: old?.id ?? nextId('automation') };
      if (old) db.automations[db.automations.indexOf(old)] = saved;
      else db.automations.unshift(saved);
      log('Automations', `${old ? 'Changed' : 'Added'} ${saved.name}`, `${agent.name} does the work.`);
      return publicAutomation(saved);
    },
    async setAutomationState(id, state) {
      await wait();
      const a = findAutomation(id);
      a.state = state;
      log('Automations', state === 'on' ? `Resumed ${a.name}` : `Paused ${a.name}`, state === 'on' ? 'It runs at its set times again.' : 'It doesn’t run until someone resumes it.');
    },
    runAutomationNow,
    async listAutomationRuns(id) {
      await wait();
      return copy(findAutomation(id).runs.slice(0, 5));
    },
    async deleteAutomation(id) {
      await wait();
      const a = findAutomation(id);
      for (const r of a.runs) running.get(r.id)?.stop();
      db.automations = db.automations.filter((x) => x !== a);
      log('Automations', `Deleted ${a.name}`, 'Its past runs stay in Sessions.');
    },
    async scheduler() {
      await wait();
      return { on: db.schedulerOn };
    },
    async setScheduler(on) {
      await wait();
      db.schedulerOn = on;
      log('Automations', on ? 'Turned the scheduler on' : 'Turned the scheduler off', on ? 'Automations run at their set times again.' : 'No automation runs on its own until it is turned on.');
    },

    listSessions: (f) => listed(controls.sessions, () => mySessions().map(publicSession).filter((x) => sessionMatches(x, f)), [], 'Your conversations are safe. Try again.'),
    async openSession(id) {
      await wait();
      const { turns, resume } = findSession(id);
      return copy({ id, turns, resume });
    },
    async archiveSession(id, archived) {
      await wait();
      findSession(id).archived = archived;
    },
    async deleteSession(id) {
      await wait();
      const x = findSession(id);
      if (x.status === 'Working') throw forbidden('This session is still working. Stop it first, then delete it.');
      db.sessions = db.sessions.filter((y) => y !== x);
      db.removedSessions.push(x);
      log('Settings', `Deleted the session ${x.title}`, 'It is in the recycle folder.');
    },
    async restoreSession(id) {
      await wait();
      const x = mustFind(db.removedSessions.find((y) => y.id === id), 'session');
      db.removedSessions = db.removedSessions.filter((y) => y !== x);
      db.sessions.push(x);
      log('Settings', `Put the session ${x.title} back`);
    },
    listWorktrees: () => listed(controls.worktrees, () => db.worktrees.map(publicWorktree), [], 'Your real files are safe, and so are the copies. Try again.'),
    async getWorktreeDiff(id) {
      await wait();
      return copy(findWorktree(id).diff);
    },
    async mergeWorktree(id, password) {
      await wait();
      const w = findWorktree(id);
      if (w.state === 'Merged' || w.filesChanged === 0) throw forbidden('There is nothing to merge here.');
      if (!canApprove(me().role) || w.owner.id === db.currentUserId) {
        w.sentForApproval = true;
        return log('Approvals', `Asked to merge ${w.name}`, `${plural(w.filesChanged, 'changed file')} for ${w.folder}. Nothing is merged yet.`);
      }
      checkPassword(password ?? '', 'Nothing was merged.');
      Object.assign(w, { state: 'Merged', sentForApproval: false });
      log('File changes', `Merged ${plural(w.filesChanged, 'changed file')} into ${w.folder}`, `From the worktree ${w.name}. ${me().name} approved it.`);
    },
    async discardWorktree(id) {
      await wait();
      const w = findWorktree(id);
      db.worktrees = db.worktrees.filter((x) => x !== w);
      log('File changes', `Discarded the worktree ${w.name}`, 'The real files were not touched.');
    },

    audit: (f) => listed(
      controls.audit,
      () => ({
        entries: audited(f), verify: controls.tampered ? ('tampered' as const) : ('complete' as const),
        blocked: db.activity.filter((e) => e.type === 'Blocked' && now().getTime() - new Date(e.at).getTime() < WEEK).length,
      }),
      { entries: [], verify: 'complete' as const, blocked: 0 },
      'The history is safe and still being recorded. Try again.',
    ),
    async saveReport(f) {
      await wait();
      const entries = audited(f);
      log('Settings', 'Saved a history report', `${entries.length} ${entries.length === 1 ? 'entry' : 'entries'}`);
      return {
        name: `Audit-log-${localDay(now())}.txt`,
        text: [
          'Orchestrator audit log', `Saved ${formatWhen(iso(), now())} by ${me().name}`, controls.tampered ? 'TAMPERING DETECTED: at least one entry was changed after it was recorded.' : 'The history is complete.', '',
          ...entries.map((e) => [formatWhen(e.at, now()), e.who, e.what, e.result, e.fingerprint, e.changedLater ? 'CHANGED LATER' : ''].filter(Boolean).join(' | ')),
        ].join('\r\n'),
      };
    },
    async access() {
      await wait();
      return copy(db.access);
    },
    async updateAccess(rule) {
      await wait();
      needAdministrator();
      const name = rule.kind === 'folder' ? rule.folder : rule.app;
      if (db.access.some((r) => r.id === rule.id)) {
        db.access = db.access.map((r) => (r.id === rule.id ? copy(rule) : r));
        return log('Settings', `Changed access for ${name}`);
      }
      if (db.access.some((r) => r.kind === rule.kind && (r.kind === 'folder' ? r.folder : r.app).toLowerCase() === name.toLowerCase())) throw forbidden(`${name} is already in the list. Nothing was added.`);
      db.access.push(copy(rule));
      log('Settings', `Added ${name} to the access list`);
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
          return log('Settings', `Gave ${person.name} the ${change.role} role`);
        }
        case 'addPerson':
          needAdministrator();
          db.people.push({ id: nextId('person'), name: change.name, role: change.role });
          return log('Settings', `Added ${change.name} as ${change.role}`);
        case 'addModel':
          db.settings.models.push({ id: nextId('model'), name: change.fileName.replace(/\.\w+$/, ''), use: 'Added from a file', size: formatMB(change.sizeMB), technicalName: change.fileName });
          return log('Settings', `Added a model from ${change.fileName}`);
        case 'emptyRecycle':
          needAdministrator();
          Object.assign(db.settings.storage, { recycleSize: '', recycleFiles: 0 });
          return log('Settings', 'Emptied the recycle folder');
        case 'suggestions':
          db.settings.suggestions = change.on;
          return log('Settings', change.on ? 'Turned on suggestions' : 'Turned off suggestions');
        case 'saveFromChat':
          db.settings.documents.saveFromChat = change.on;
          return log('Settings', change.on ? 'Turned on saving files from Chat' : 'Turned off saving files from Chat');
        case 'keepRemoved':
          needAdministrator();
          db.settings.documents.keepRemovedDays = change.days;
          return log('Settings', `Set removed documents to be kept for ${change.days} days`);
      }
    },

    async createAccount({ name, workspace, password }) {
      await wait();
      if (db.people.length > 0) throw forbidden('This computer already has an account. Nothing was changed.');
      if (password.length < MIN_PASSWORD) throw new ApiError('password', `Use at least ${MIN_PASSWORD} characters. No account was created.`);
      const id = nextId('user');
      Object.assign(db, { workspace, password, currentUserId: id, people: [{ id, name, role: 'Administrator' }] });
      log('Settings', 'Account created', `${workspace} was set up on this computer.`);
    },
    async loginInfo() {
      await wait();
      if (!db.people.length) me();
      return { workspace: db.workspace, name: db.people.length === 1 ? db.people[0]!.name : undefined, lockedFor: lockedFor() || undefined };
    },
    async login(password, name) {
      await wait();
      if (!db.people.length) me();
      const locked = () => new ApiError('locked', 'Too many wrong tries.', lockedFor());
      if (lockedFor()) throw locked();
      const typed = name?.trim().toLowerCase();
      const person = db.people.length === 1 ? db.people[0] : db.people.find((p) => p.name.toLowerCase() === typed);
      // A name nobody has gets the same answer, so it doesn't show who works here.
      if (!person || !isPassword(password)) {
        if (++wrongTries < MAX_TRIES) throw new ApiError('password', 'That password isn’t right. Try again.');
        wrongTries = 0;
        lockedUntil = now().getTime() + LOCK_SECONDS * 1000;
        throw locked();
      }
      wrongTries = 0;
      db.currentUserId = person.id;
      log('Settings', 'Logged in');
    },
    async logout() {
      await wait();
      me();
      for (const run of running.values()) run.stop();
      // Lets the runs record that they stopped while there is still someone signed in.
      await sleep(0);
      log('Settings', 'Logged out');
      db.currentUserId = '';
    },
    async *installModel(choice, file) {
      const model = MODELS.find((m) => m.id === choice)!;
      const totalGB = model.sizeGB ?? (file?.size ?? 0) / 1_000_000_000;
      for (const part of [0, 0.21, 0.43, 0.64, 0.85, 1]) {
        yield { part, totalGB, ready: false };
        await sleep(tick * 0.8);
      }
      db.settings.models.push({
        id: nextId('model'), name: file ? file.name.replace(/\.\w+$/, '') : model.name, use: file ? 'Added from a file' : model.text, size: file ? formatMB(file.size / 1_000_000) : `${totalGB} GB`, technicalName: file?.name,
      });
      yield { part: 1, totalGB, ready: true };
    },
  };

  const control = {
    get: () => controls,
    set: (change: Partial<MockControls>) => {
      controls = { ...controls, ...change };
    },
    /** Changes the seeded data, to reach a state that needs several steps in the app. */
    arrange: (change: (db: MockState) => void) => change(db),
    /** Signs in as the person who has this role, or gives it to someone who can't approve. */
    setRole: (role: Role) => {
      const person = db.people.find((p) => p.role === role) ?? db.people.find((p) => !canApprove(p.role)) ?? me();
      db.currentUserId = person.id;
      person.role = role;
    },
    hasAccount: () => db.people.length > 0,
    /** Replaces everything. Without a state, the app is as a fresh install. */
    load: (state = emptyState()) => {
      for (const run of running.values()) run.stop();
      db = state;
      controls = { ...CONTROLS };
      wrongTries = lockedUntil = 0;
    },
  };
  return { api, control };
}
