import type {
  AccessRule, Agent, AttentionItem, AuditFilter, Automation, Dashboard, Doc, DocProgress, Draft, DraftInput, Entry, FolderAccess, LogFilter, LogLine, Model, PendingAction, Review, Risk, Role, RunEvent, RunInput,
  RunResult, Session, SessionStatus, Settings, SettingsChange, Skill, Step, TestResult, ToolEvent, Usage, UsageRange, Worktree,
} from '../../domain/types';
import { BIG_CHANGE } from '../../domain/types';
import { ConfigProblem, isAgentLimit, isWordLimit, readConfig, writeConfig } from '../../domain/config';
import { agentLimitText, shortenAnswer, tooBig } from '../../domain/limits';
import { MODELS } from '../../domain/models';
import { checkSchedule, nextRun } from '../../domain/schedule';
import { canAdminister, canApprove, canReadLogs, canRunAlone, formatMB, formatSeconds, formatWhen, listPermissions, localDay, plural, sessionMatches } from '../../domain/words';
import { ApiError, type OrchestratorApi } from '../OrchestratorApi';
import { seal, unseal, type BackupData } from './backup';
import { createLine } from './line';
import { advancedFor, emptyState, fingerprintOf, redact, slug, type MockAutomation, type MockDoc, type MockSession, type MockSkill, type MockState, type MockWork, type MockWorktree, type RunScenario, type ToolPlan } from './state';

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
  usage: ListState;
  skills: ListState;
  logs: ListState;
  tampered: boolean;
  failTest: boolean;
  nextRun: RunScenario | null;
  /** Someone else saves the same record just before the next save. */
  editedElsewhere: boolean;
  /** The name of a model that doesn't answer. */
  brokenModel: string | null;
}
const CONTROLS: MockControls = {
  system: 'normal', dashboard: 'normal', documents: 'normal', agents: 'normal', automations: 'normal', sessions: 'normal', worktrees: 'normal', audit: 'normal', settings: 'normal',
  usage: 'normal', skills: 'normal', logs: 'normal', tampered: false, failTest: false, nextRun: null, editedElsewhere: false, brokenModel: null,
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

const STALE = 'This changed while you were editing. Reload to see the latest, or keep your version as a copy.';
const MAX_LOGS = 500;

type Run = { sessionId: string; stopped: boolean; stop: () => void; whenStopped: Promise<void> };
type Reply = 'approve' | 'change' | 'cancel';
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
  /** Runs wait here while as many agents work as Settings allow. */
  const line = createLine(() => db.settings.limits.agents);
  const decisions = new Map<string, (d: Reply) => void>();
  /** Everyone who watches the technical logs. */
  const watchers = new Set<() => void>();

  const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
  const wait = () => sleep(latency());
  const me = () => {
    const person = db.people.find((p) => p.id === db.currentUserId);
    if (!person) throw db.people.length ? new ApiError('signed-out', 'You are logged out. Log in to carry on.') : new ApiError('no-account', 'This computer has no account yet.');
    return person;
  };
  const lockedFor = () => Math.max(0, Math.ceil((lockedUntil - now().getTime()) / 1000));
  const iso = () => now().toISOString();

  function log(type: Entry['type'], what: string, detail = '', { who = me() as { id?: string; name: string }, result = 'Done' as Entry['result'] } = {}) {
    const at = iso();
    // Each fingerprint also covers the one before it, so the order is part of the history.
    const fingerprint = fingerprintOf([db.activity[0]?.fingerprint, at, who.name, what, type, result, detail].join('\n'));
    db.activity.unshift({ id: nextId('entry'), at, who: who.name, whoId: who.id, what, type, result, detail, fingerprint, changedLater: false });
  }
  /** Writes a technical log line. */
  function trace(level: LogLine['level'], source: string, text: string) {
    db.logs = [{ id: nextId('line'), at: iso(), level, source, text }, ...db.logs].slice(0, MAX_LOGS);
    for (const wake of [...watchers]) wake();
  }
  /** Refuses to save over a version the person has not seen. */
  function needLatest(record: { rev: number }, rev: number) {
    if (controls.editedElsewhere) {
      controls.editedElsewhere = false;
      db.script?.editElsewhere(record);
      record.rev++;
    }
    if (record.rev !== rev) throw new ApiError('conflict', STALE);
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
  function publicSession({ turns: _turns, tools: _tools, resume: _resume, owner: _owner, ...session }: MockSession): Session {
    return session;
  }
  const isMine = (x: { owner?: string }) => !x.owner || x.owner === db.currentUserId;
  const mySessions = () => db.sessions.filter(isMine).sort((a, b) => b.at.localeCompare(a.at));
  const newSession = (x: Pick<MockSession, 'title' | 'agent'> & Partial<MockSession>): MockSession => ({
    id: nextId('session'), place: 'main', at: iso(), status: 'Working', archived: false, background: false, unrouted: false, pinned: false, seconds: 0, words: 0, turns: [], tools: [], ...x,
  });

  /** Registers work that `abortRun` and `stopAll` can end, and counts it. */
  function beginRun(runId: string, session: MockSession) {
    let stop!: () => void;
    const whenStopped = new Promise<void>((r) => (stop = r));
    const run: Run = { sessionId: session.id, stopped: false, stop: () => { run.stopped = true; stop(); }, whenStopped };
    running.set(runId, run);
    /** Waits, and reports whether the run may carry on. */
    const carryOn = async (ms: number) => {
      await Promise.race([sleep(ms), whenStopped]);
      return !run.stopped;
    };
    const work: MockWork = { at: iso(), agent: session.agent, owner: session.owner, seconds: 0, words: 0 };
    db.work.unshift(work);
    trace('Info', 'Engine', `Started ${runId} in ${session.id}`);
    const began = now().getTime();
    const startedIn = db;
    /** Time spent waiting for the person is not work. */
    let waited = 0;
    const waitFor = async <T,>(answer: Promise<T>) => {
      const from = now().getTime();
      const result = await answer;
      waited += now().getTime() - from;
      return result;
    };
    const count = (words: number, result: SessionStatus) => {
      Object.assign(work, { seconds: Math.max(1, Math.round((now().getTime() - began - waited) / 1000)), words });
      session.seconds += work.seconds;
      session.words += words;
      if (db === startedIn) trace(result === 'Failed' ? 'Error' : result === 'Blocked' ? 'Warning' : 'Info', 'Engine', `${runId} ended after ${formatSeconds(work.seconds)}: ${result}`);
      return work.seconds;
    };
    /** Records a tool call, or a change to one, and tells the interface. */
    const report = (tool: ToolEvent): RunEvent => {
      const i = session.tools.findIndex((t) => t.id === tool.id);
      if (i < 0) session.tools.push(tool);
      else session.tools[i] = tool;
      return { type: 'tool', tool: copy(tool) };
    };
    const plan = ({ blocked, ...p }: ToolPlan, change: Partial<ToolEvent> = {}): ToolEvent =>
      ({ id: nextId('tool'), runId, at: iso(), result: blocked ? 'Blocked' : 'Allowed', working: !blocked, ...copy(p), ...change });
    /** Does the tool calls of one step. Returns false when it was stopped. */
    async function* act(plans: ToolPlan[] = []): AsyncGenerator<RunEvent, boolean> {
      for (const p of plans) {
        const tool = plan(p);
        yield report(tool);
        const goOn = await carryOn(tick / plans.length);
        if (tool.working) yield report({ ...tool, working: false, result: goOn ? tool.result : 'Stopped' });
        if (!goOn) return false;
      }
      return plans.length > 0 || carryOn(tick);
    }
    return { run, carryOn, waitFor, count, report, plan, act };
  }

  // Models --------------------------------------------------------------------

  /** Why a model can't run on this computer. */
  const modelProblem = (m: Model) => (controls.brokenModel === m.name ? 'It didn’t answer when it was tried.' : db.system ? tooBig(m, db.system.memory.totalGB) : undefined);
  /** The model that does the work: the chosen one, or the backup when that one can't run. */
  function pickModel(name?: string): { model?: Model; insteadOf?: { name: string; why: string }; problem?: string } {
    const { models, fallback } = db.settings;
    const chosen = models.find((m) => m.name === name) ?? models[0];
    const why = chosen && modelProblem(chosen);
    if (!chosen || !why) return { model: chosen };
    const backup = fallback.on ? models.find((m) => m.id === fallback.modelId) : undefined;
    if (backup && !modelProblem(backup)) {
      trace('Warning', 'Engine', `${chosen.name} couldn’t run, so ${backup.name} took over`);
      return { model: backup, insteadOf: { name: chosen.name, why } };
    }
    trace('Error', 'Engine', `${chosen.name} couldn’t run`);
    return { problem: `${chosen.name} couldn’t run. ${why} ${backup ? 'The backup model couldn’t run either.' : 'Choose a backup model in Settings, so another one can take over.'} Nothing was changed.` };
  }
  const switchedTool = (model: Model, { name, why }: { name: string; why: string }): ToolPlan =>
    ({ doing: `Using ${model.name}, because ${name} couldn’t run`, facts: [{ label: 'Model', value: model.name }, { label: 'Reason', value: why }] });
  /** What Settings say about every answer. */
  const asAllowed = (result: RunResult, model?: Model): RunResult =>
    shortenAnswer(result.kind === 'answer' && model ? { ...result, details: { ...result.details, model: model.name } } : result, db.settings.limits.words);
  const WAITING: RunEvent = { type: 'steps', steps: [{ doing: 'Waiting for another agent to finish', done: 'Waited for another agent', status: 'now' }] };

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
    const agent = db.agents.find((a) => a.id === input.agentId);
    const doc = findUsable(input.file?.docId);
    const { script } = db;
    const scenario = controls.nextRun ?? script?.choose(input, db) ?? 'answer';
    controls.nextRun = null;
    const title = !script ? shorten(input.text) : (scenario === 'answer' || scenario === 'error') && doc ? doc.heading : agent && scenario === 'answer' ? agent.name : script.titles[scenario];

    const handler = agent ?? db.agents.find((a) => a.id === script?.handlers[scenario]);
    let session = db.sessions.find((x) => x.id === input.sessionId);
    if (!session) {
      session = newSession({ title, agentId: handler?.id, agent: handler?.name ?? (script ? 'File agent' : 'Orchestrator'), owner: db.currentUserId });
      db.sessions.unshift(session);
    }
    const here = session;
    Object.assign(here, { at: iso(), status: 'Working', archived: false, resume: undefined });
    const { run, run: { whenStopped }, carryOn, waitFor, count, report, plan, act } = beginRun(runId, here);
    let ended = false;
    /** Records how the run ended, so the session can be opened again. */
    const end = (event: RunEvent, status: Session['status']): RunEvent => {
      ended = true;
      here.turns.push({ runId, title, input: copy(input), end: copy(event) });
      Object.assign(here, { at: iso(), status });
      count(script?.words(input) ?? 0, status);
      return copy(event);
    };
    let model: Model | undefined;
    const finish = (result: RunResult) => end({ type: 'result', result: asAllowed(result, model) }, 'Done');
    const cancel = () => end({ type: 'cancelled' }, 'Stopped');

    try {
      yield { type: 'started', runId, sessionId: here.id, title, agentId: here.agentId };
      if (!script) {
        if (!(await carryOn(latency()))) return yield cancel();
        return yield end({ type: 'failed', reason: `${NOT_CONNECTED} Nothing was changed, and your request is kept in Sessions.` }, 'Failed');
      }
      const queued = line.isFull();
      if (queued) yield copy(WAITING);
      await waitFor(Promise.race([line.enter(runId), whenStopped]));
      if (queued && run.stopped) return yield cancel();
      const picked = pickModel(input.model);
      if (picked.problem) return yield end({ type: 'failed', reason: picked.problem }, 'Failed');
      model = picked.model;
      if (model && picked.insteadOf) yield report(plan(switchedTool(model, picked.insteadOf), { working: false }));
      const names = script.steps[scenario];
      const tools = script.tools(scenario, input, db);
      const steps = (current: number): RunEvent => ({
        type: 'steps',
        steps: names.map(([doing, done], i): Step => ({ doing, done, status: i < current ? 'done' : i === current ? 'now' : 'next' })),
      });
      for (let i = 0; i < names.length; i++) {
        yield steps(i);
        if (scenario === 'working' && i === 1) {
          const stuck = tools[i]?.[0] && plan(tools[i][0]);
          if (stuck) yield report(stuck);
          await whenStopped;
          if (stuck) yield report({ ...stuck, working: false, result: 'Stopped' });
          return yield cancel();
        }
        if (!(yield* act(tools[i]))) return yield cancel();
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
      const action = script.action(scenario, id, input);
      const tool = plan(toolFor(action, script.moved.folder));
      if (action.kind === 'program' && db.programs.policy === 'never') {
        yield report({ ...tool, working: false, result: 'Blocked' });
        log('Blocked', `Stopped ${action.program} from running`, 'Settings say that agents may never run programs. Nothing was changed.', { result: 'Blocked' });
        return yield end({
          type: 'blocked',
          block: { text: 'Agents may never run programs on this computer. The program was stopped and nothing was changed.', canSaveNote: false, contact: helper('Administrator') },
        }, 'Blocked');
      }
      if (mayGoAhead(action, input, handler)) yield report(tool);
      else {
        yield report({ ...tool, result: 'Waiting for you' });
        const decision = new Promise<Reply>((r) => decisions.set(id, r));
        here.status = 'Needs approval';
        here.resume = copy(input);
        yield { type: 'needsApproval', action };
        const answer = await waitFor(Promise.race([decision, whenStopped.then(() => 'cancel' as const)]));
        decisions.delete(id);
        here.resume = undefined;
        yield report({ ...tool, working: answer === 'approve', result: answer === 'approve' ? 'Allowed' : 'Stopped' });
        if (answer !== 'approve') return yield cancel();
        here.status = 'Working';
      }
      const goOn = await carryOn(tick);
      yield report({ ...tool, working: false, result: goOn ? 'Allowed' : 'Stopped' });
      if (!goOn) return yield cancel();
      if (action.kind === 'move') {
        log('File changes', `Moved ${action.moves.length} files in ${script.moved.folder}`, `${script.moved.how} This can be undone.`);
        yield finish({ kind: 'files', actionId: id, moved: action.moves.length, folder: script.moved.folder, undone: false });
      } else if (action.kind === 'program') {
        log('Programs run', 'Ran a program in the sealed test area', `${action.purpose}${isListed(action) ? ' It is on the list of allowed programs, so nobody was asked.' : ''}`);
        yield finish({ kind: 'program', output: script.programOutput });
      } else {
        log('Settings', `Changed a system setting: ${action.title}`, action.effect);
        yield finish({ kind: 'system', done: action.title });
      }
    } finally {
      running.delete(runId);
      line.leave(runId);
      // The interface stopped listening part way through.
      if (!ended && here.status === 'Working') here.status = 'Stopped';
    }
  }

  /** The tool call that carries out something the person may have to approve. */
  const toolFor = (a: PendingAction, folder: string): ToolPlan =>
    a.kind === 'move' ? { doing: `Moving ${plural(a.moves.length, 'file')}`, folder, facts: [{ label: 'Files', value: String(a.moves.length) }, { label: 'Can be undone', value: 'Yes' }] }
    : a.kind === 'program' ? { doing: `Running ${a.program}`, folder: a.folder, facts: [{ label: 'Program', value: a.program }, { label: 'Runs in', value: 'The sealed test area' }] }
    : { doing: 'Changing a system setting', facts: [{ label: 'Setting', value: a.title }] };
  const isListed = (a: { program: string; folder: string }) =>
    db.programs.policy === 'list' && db.programs.list.some((p) => p.name.toLowerCase() === a.program.toLowerCase() && p.folder === a.folder);
  /** Small file changes can go ahead when the person chose that, and only where the agent was approved to change files. */
  function mayGoAhead(a: PendingAction, input: RunInput, agent?: Agent): boolean {
    if (a.kind === 'program') return isListed(a);
    const folder = db.script?.moved.folder;
    const canChange = (agent?.access ?? db.access.flatMap((r) => (r.kind === 'folder' ? [r] : []))).some((r) => r.folder === folder && r.can.includes('change'));
    return a.kind === 'move' && input.ask === 'big' && a.moves.length <= BIG_CHANGE && canChange;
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
    trace('Info', 'Documents', `Reading ${doc.name}`);
    // Nothing can count the pages yet, so none are claimed.
    yield { doc: publicDoc(doc) };
    await sleep(tick);
    const problem = db.script?.fileProblem(doc.name);
    if (problem) {
      Object.assign(doc, problem);
      trace('Warning', 'Documents', `${doc.name} needs attention`);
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
    const { id: starterId, name: starter } = me();
    const a = findAutomation(id);
    if (a.runs.some((r) => r.result === 'Working')) throw forbidden(`${a.name} is already running.`);
    const agent = findAgent(a.agentId);
    const runId = nextId('run');
    const input: RunInput = { text: a.task, agentId: a.agentId };
    const session = newSession({ title: a.name, agentId: agent.id, agent: agent.name, background: true });
    db.sessions.unshift(session);
    const { run, count, waitFor, report, plan, act } = beginRun(runId, session);
    const record: MockAutomation['runs'][number] = { id: runId, at: iso(), result: 'Working', seconds: 0, sessionId: session.id };
    a.runs.unshift(record);
    const end = (event: RunEvent, result: 'Done' | 'Failed' | 'Stopped', reason?: string): RunEvent => {
      Object.assign(record, { result, reason, seconds: count(db.script?.words(input) ?? 0, result) });
      session.turns.push({ runId, title: a.name, input, end: copy(event) });
      session.status = result;
      log('Automations', { Done: `Ran ${a.name}`, Failed: `${a.name} failed`, Stopped: `Stopped ${a.name}` }[result], reason ?? `${starter} started it with Run now.`, { who: { id: starterId, name: starter }, result });
      return event;
    };
    try {
      yield { type: 'started', runId, sessionId: session.id, title: a.name, agentId: agent.id };
      if (!db.script) {
        const reason = whyItFails(a)!;
        return yield end({ type: 'failed', reason }, 'Failed', reason);
      }
      const queued = line.isFull();
      if (queued) yield copy(WAITING);
      await waitFor(Promise.race([line.enter(runId), run.whenStopped]));
      if (queued && run.stopped) return yield end({ type: 'cancelled' }, 'Stopped');
      const { model, insteadOf, problem } = pickModel();
      if (problem) return yield end({ type: 'failed', reason: problem }, 'Failed', problem);
      if (model && insteadOf) yield report(plan(switchedTool(model, insteadOf), { working: false }));
      const names = db.script.automationSteps;
      const tools = db.script.automationTools(a, db);
      for (let i = 0; i < names.length; i++) {
        yield { type: 'steps', steps: names.map(([doing, done], j): Step => ({ doing, done, status: j < i ? 'done' : j === i ? 'now' : 'next' })) };
        if (!(yield* act(tools[i]))) return yield end({ type: 'cancelled' }, 'Stopped');
        const reason = i === 1 ? whyItFails(a) : undefined;
        if (reason) return yield end({ type: 'failed', reason }, 'Failed', reason);
      }
      yield end({ type: 'result', result: asAllowed(db.script.automationAnswer(a, db), model) }, 'Done');
    } finally {
      running.delete(runId);
      line.leave(runId);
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
      ...waitingReviews().map((r): AttentionItem => ({ kind: 'review', id: r.id, agent: r.about === 'agent' ? r.agentName : r.about === 'skill' ? `The skill ${r.agentName}` : `${r.agentName}, running on its own`, from: r.builder.name })),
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

  /** Runs since midnight, some days ago. */
  function usage(range: UsageRange): Usage {
    const today = now();
    const days = Array.from({ length: range }, (_, i) => localDay(new Date(today.getFullYear(), today.getMonth(), today.getDate() - (range - 1 - i))));
    const work = db.work.filter((w) => isMine(w) && localDay(new Date(w.at)) >= days[0]!);
    const finished = work.filter((w) => w.seconds > 0);
    const byAgent = [...new Set(work.map((w) => w.agent))].map((agent) => ({ agent, runs: work.filter((w) => w.agent === agent).length })).sort((a, b) => b.runs - a.runs || a.agent.localeCompare(b.agent));
    return {
      days: days.map((day) => ({ day, runs: work.filter((w) => localDay(new Date(w.at)) === day).length })),
      words: work.reduce((sum, w) => sum + w.words, 0),
      averageSeconds: finished.length ? Math.round(finished.reduce((sum, w) => sum + w.seconds, 0) / finished.length) : 0,
      busiest: byAgent[0],
    };
  }
  const NO_USAGE = (range: UsageRange): Usage => ({ days: usage(range).days.map(({ day }) => ({ day, runs: 0 })), words: 0, averageSeconds: 0 });

  // Audit log -----------------------------------------------------------------------

  function needLogAccess() {
    if (!canReadLogs(me().role)) throw forbidden('Only administrators and engineers can see the technical logs.');
  }
  const cleanLogs = (f: LogFilter): LogLine[] => db.logs
    .map((line) => ({ ...line, text: redact(line.text, db) }))
    .filter((line) => (!f.level || line.level === f.level) && (!f.text?.trim() || `${line.source} ${line.text}`.toLowerCase().includes(f.text.trim().toLowerCase())));

  const audited = (f: AuditFilter) => db.activity
    .filter((e) => (!f.type || e.type === f.type) && (!f.who || e.who === f.who) && (!f.from || localDay(new Date(e.at)) >= f.from) && (!f.to || localDay(new Date(e.at)) <= f.to))
    .map((e) => ({ ...e, changedLater: controls.tampered && e.id === 'e7' }));

  // Worktrees -------------------------------------------------------------------------

  const findWorktree = (id: string) => mustFind(db.worktrees.find((w) => w.id === id), 'worktree');
  const publicWorktree = ({ diff: _diff, ...w }: MockWorktree): Worktree => w;

  // Agents --------------------------------------------------------------------

  function riskOf(access: FolderAccess[]): Risk {
    const secret = new Set(db.access.flatMap((r) => (r.kind === 'folder' && r.sensitivity === 'Confidential' ? [r.folder] : [])));
    if (access.some((a) => a.can.includes('run') || a.can.includes('system') || secret.has(a.folder))) return 'High';
    return access.some((a) => a.can.includes('change')) ? 'Medium' : 'Low';
  }
  /** "night-report.md" becomes "Night report". */
  const nameOf = (file: string) => {
    const name = file.replace(/\.\w+$/, '').replace(/[-_]+/g, ' ').trim();
    return name.charAt(0).toUpperCase() + name.slice(1);
  };
  /** The name, job and instructions of a new draft. A name is only a suggestion the person can change. */
  function writeDraft({ skillFile, description, copyOf }: DraftInput): { name: string; job: string; instructions: string; known: boolean } {
    if (copyOf) return { ...copyOf, name: `${copyOf.name} copy`, known: false };
    const sentences = description.split(/(?<=\.)\s+/).filter(Boolean);
    const instructions = (sentences.length ? sentences : ['Follow the steps in the imported skill file.']).map((s, i) => `${i + 1}. ${s}`).join('\n');
    if (skillFile) {
      return { name: nameOf(skillFile), job: 'Does the job described in the imported skill file.', instructions, known: false };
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

  // Skills --------------------------------------------------------------------

  const findSkill = (id: string) => mustFind(db.skills.find((s) => s.id === id), 'skill');
  const skillReviewId = (s: MockSkill) => `skill--${s.id}`;
  const newNeeds = (s: MockSkill) => permissionChanges(s.approved, s.needs).filter((c) => c.change === 'added');
  function publicSkill({ on, agentIds, approved: _approved, ...s }: MockSkill): Skill {
    const missing = s.needs.map((n) => n.folder).filter((folder) => !db.access.some((r) => r.kind === 'folder' && r.folder === folder));
    const id = `skill--${s.id}`;
    return {
      ...s, missing, agents: db.agents.filter((a) => agentIds.includes(a.id)).map(({ id, name }) => ({ id, name })),
      tested: !!db.testResults.get(s.id)?.every((t) => t.passed), reviewId: db.reviews.get(id)?.status === 'waiting' ? id : undefined,
      status: s.stage === 'draft' ? 'Needs setup' : s.stage === 'suggested' || !on ? 'Disabled' : missing.length ? 'Needs setup' : 'Ready',
    };
  }
  /** Asks for a skill to be approved. Someone who can approve it has to agree, as for an agent. */
  function sendSkill(s: MockSkill, note: string, approver?: string) {
    const risk = riskOf(s.needs);
    const requiredApprovers = risk === 'High' ? 2 : 1;
    const isNew = s.stage !== 'approved';
    const id = skillReviewId(s);
    db.reviews.set(id, {
      id, about: 'skill', agentId: s.id, agentName: s.name, isNew, builder: { id: me().id, name: me().name }, sentAt: iso(), note,
      summary: [isNew ? `A new skill. ${s.description}` : `The skill ${s.name} needs more access than before`, 'Agents can only use it in folders they were given themselves'],
      permissionChanges: permissionChanges(s.approved, s.needs), touches: s.needs.map((n) => `${n.folder} folder`), risk,
      confirmFolder: risk === 'Medium' ? s.needs.find((n) => n.can.includes('change'))?.folder : undefined,
      requiredApprovers, approvals: [], tests: copy(db.testResults.get(s.id) ?? db.script?.tests ?? []), status: 'waiting', advanced: advancedFor(s.name, s.needs.map((n) => n.folder)),
      sentTo: approver && requiredApprovers === 1 ? [approver] : db.people.filter((p) => canApprove(p.role) && p.id !== db.currentUserId).map((p) => p.id),
    });
    s.changeRequest = undefined;
    log('Approvals', `Sent the skill ${s.name} for approval`, note ? `Message: ${note}` : 'Sent without a message.');
    return id;
  }

  // Settings ------------------------------------------------------------------

  function applySetting(change: SettingsChange, settings: Omit<Settings, 'people'>): void {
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
        needFreeName(change.name);
        db.people.push({ id: nextId('person'), name: change.name, role: change.role });
        return log('Settings', `Added ${change.name} as ${change.role}`);
      case 'addModel':
        settings.models.push({ id: nextId('model'), name: change.fileName.replace(/\.\w+$/, ''), use: 'Added from a file', size: formatMB(change.sizeMB), technicalName: change.fileName });
        return log('Settings', `Added a model from ${change.fileName}`);
      case 'emptyRecycle':
        needAdministrator();
        Object.assign(settings.storage, { recycleSize: '', recycleFiles: 0 });
        return log('Settings', 'Emptied the recycle folder');
      case 'suggestions':
        settings.suggestions = change.on;
        return log('Settings', change.on ? 'Turned on suggestions' : 'Turned off suggestions');
      case 'saveFromChat':
        settings.documents.saveFromChat = change.on;
        return log('Settings', change.on ? 'Turned on saving files from Chat' : 'Turned off saving files from Chat');
      case 'keepRemoved':
        needAdministrator();
        settings.documents.keepRemovedDays = change.days;
        return log('Settings', `Set removed documents to be kept for ${change.days} days`);
      case 'fallback': {
        needAdministrator();
        const backup = settings.models.find((m) => m.id === change.modelId);
        if (change.on && !backup) throw forbidden('Choose a model that is on this computer. Nothing was changed.');
        settings.fallback = { on: change.on, modelId: backup?.id };
        return log('Settings', change.on ? `Made ${backup!.name} the backup model` : 'Turned off the backup model');
      }
      case 'keepAwake':
        settings.keepAwake = change.when;
        return log('Settings', { never: 'Let this computer sleep as usual', working: 'Set this computer to stay awake while agents work', always: 'Set this computer to stay awake' }[change.when]);
      case 'maxAgents':
        needAdministrator();
        if (!isAgentLimit(change.count)) throw forbidden('That number of agents isn’t possible. Nothing was changed.');
        settings.limits.agents = change.count;
        line.move();
        return log('Settings', `Set how many agents work at the same time: ${agentLimitText(change.count)}`);
      case 'maxWords':
        needAdministrator();
        if (!isWordLimit(change.count)) throw forbidden('That length isn’t possible. Nothing was changed.');
        settings.limits.words = change.count;
        return log('Settings', change.count ? `Set answers to at most ${change.count} words` : 'Removed the limit on the length of answers');
      case 'quickEntry':
        settings.quickEntry = { on: change.on, keys: change.keys };
        return log('Settings', change.on ? `Set quick entry to ${change.keys}` : 'Turned off quick entry');
      case 'profile': {
        const name = change.name.trim();
        const person = me();
        if (!name) throw forbidden('Your name can’t be empty. Nothing was changed.');
        needFreeName(name, person.id);
        const before = person.name;
        Object.assign(person, { name, avatar: change.avatar });
        for (const owned of [...db.agents.map((a) => a.owner), ...db.worktrees.map((w) => w.owner), ...[...db.reviews.values()].map((r) => r.builder)]) if (owned.id === person.id) owned.name = name;
        return log('Settings', before === name ? 'Changed their picture' : `Changed their name from ${before} to ${name}`);
      }
    }
  }
  /** People log in with their name, so two can't share one. */
  function needFreeName(name: string, except?: string) {
    if (db.people.some((p) => p.id !== except && p.name.toLowerCase() === name.trim().toLowerCase())) throw forbidden(`Someone here is already called ${name}. Nothing was changed.`);
  }

  // Backup and configuration --------------------------------------------------

  /** Everything a backup holds. Work that is going on can't go on after it is restored, so it is saved as stopped. */
  function backupData(): BackupData {
    const { script: _script, system: _system, ...rest } = db;
    const data = copy(rest);
    data.docs = data.docs.filter((d) => !d.temporary);
    for (const d of data.docs) if (['queued', 'reading', 'indexing'].includes(d.status)) Object.assign(d, { status: 'attention', problem: 'It was still being read when the backup was made. Read it again.', pagesRead: undefined, indexed: undefined });
    for (const x of data.sessions) if (x.status === 'Working') x.status = 'Stopped';
    for (const r of data.automations.flatMap((a) => a.runs)) if (r.result === 'Working') r.result = 'Stopped';
    return { ...data, madeAt: iso(), counter };
  }
  /** Someone has to be an administrator, unless there is nothing here to replace. */
  const needRestore = () => { if (db.people.length) needAdministrator(); };

  /** Every difference between a file and this computer, with what makes it so. */
  function planConfig(text: string): { changes: { text: string; make: () => void }[]; skipped: string[] } {
    let config: ReturnType<typeof readConfig>;
    try {
      config = readConfig(text);
    } catch (e) {
      throw e instanceof ConfigProblem ? forbidden(e.message) : e;
    }
    const { settings: s, programs } = db;
    const changes: { text: string; make: () => void }[] = [];
    const skipped: string[] = [];
    const onOff = (on: boolean) => (on ? 'On' : 'Off');
    const differ = (from: unknown, to: unknown, text: string, make: () => void) => { if (to !== undefined && from !== to) changes.push({ text, make }); };
    const { documents: d, fallback: f, limits: l, quickEntry: q } = config;
    differ(s.suggestions, config.suggestions, `Let agents suggest better instructions: ${onOff(!!config.suggestions)}`, () => { s.suggestions = config.suggestions!; });
    differ(s.documents.saveFromChat, d?.saveFromChat, `Save files from Chat: ${onOff(!!d?.saveFromChat)}`, () => { s.documents.saveFromChat = d!.saveFromChat!; });
    differ(s.documents.keepRemovedDays, d?.keepRemovedDays, `Keep removed documents: ${d?.keepRemovedDays} days`, () => { s.documents.keepRemovedDays = d!.keepRemovedDays!; });
    if (f) {
      const backup = s.models.find((m) => m.name === f.model);
      if (f.on && !backup) skipped.push(`The backup model ${f.model ?? ''} isn’t on this computer, so that setting stays as it is.`.replace('  ', ' '));
      else if (f.on !== s.fallback.on || (f.on && backup!.id !== s.fallback.modelId)) changes.push({ text: `Backup model: ${f.on ? backup!.name : 'Off'}`, make: () => { s.fallback = { on: f.on, modelId: backup?.id }; } });
    }
    differ(s.keepAwake, config.keepAwake, `Keep this computer awake: ${{ never: 'Off', working: 'While agents work', always: 'Always' }[config.keepAwake ?? 'never']}`, () => { s.keepAwake = config.keepAwake!; });
    differ(s.limits.agents, l?.agents, `Agents at the same time: ${agentLimitText(l?.agents ?? 0)}`, () => { s.limits.agents = l!.agents!; });
    differ(s.limits.words, l?.words, `Length of an answer: ${l?.words ? `${l.words} words` : 'No limit'}`, () => { s.limits.words = l!.words!; });
    if (q && (q.on !== s.quickEntry.on || q.keys !== s.quickEntry.keys)) changes.push({ text: `Quick entry: ${q.on ? q.keys : 'Off'}`, make: () => { s.quickEntry = q; } });
    const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
    for (const { folder, sensitivity, can } of config.folders ?? []) {
      const old = db.access.find((r): r is Extract<AccessRule, { kind: 'folder' }> => r.kind === 'folder' && same(r.folder, folder));
      if (old && old.sensitivity === sensitivity && listPermissions(old.can) === listPermissions(can)) continue;
      changes.push({
        text: `${old ? 'Change' : 'Add'} the folder ${folder}: ${listPermissions(can) || 'No access'}${sensitivity === 'Confidential' ? ', confidential' : ''}`,
        make: () => { if (old) Object.assign(old, { sensitivity, can, rev: old.rev + 1 }); else db.access.push({ kind: 'folder', id: nextId('rule'), folder, sensitivity, can, rev: 1 }); },
      });
    }
    for (const { app, use, allowed } of config.apps ?? []) {
      const old = db.access.find((r): r is Extract<AccessRule, { kind: 'app' }> => r.kind === 'app' && same(r.app, app));
      if (old && old.allowed === allowed && old.use === use) continue;
      changes.push({
        text: `${old ? 'Change' : 'Add'} the app ${app}: ${allowed ? 'Allowed' : 'Not allowed'}`,
        make: () => { if (old) Object.assign(old, { use, allowed, rev: old.rev + 1 }); else db.access.push({ kind: 'app', id: nextId('rule'), app, use, allowed, rev: 1 }); },
      });
    }
    const p = config.programs;
    differ(programs.policy, p?.policy, `When an agent wants to run a program: ${{ ask: 'Ask every time', list: 'Ask unless on this list', never: 'Never allow' }[p?.policy ?? 'ask']}`, () => { programs.policy = p!.policy; });
    for (const { name, folder } of p?.list ?? []) {
      if (programs.list.some((x) => same(x.name, name) && x.folder === folder)) continue;
      changes.push({ text: `Allow the program ${name} in ${folder}`, make: () => { programs.list.push({ id: nextId('program'), name, folder }); } });
    }
    // The same line twice in a file is one change.
    return { changes: changes.filter((c, i) => changes.findIndex((x) => x.text === c.text) === i), skipped };
  }

  const api: OrchestratorApi = {
    async session() {
      await wait();
      const { id, name, avatar, role } = me();
      return { user: { id, name, avatar }, role, workspace: db.workspace };
    },

    systemInfo: () => listed(controls.system, readSystem, db.system, 'Windows didn’t answer in time. Nothing is wrong with your files.'),
    dashboard: async () => listed<Dashboard>(controls.dashboard, () => {
      const next = db.automations.map(publicAutomation).filter((a) => a.nextAt).sort((a, b) => a.nextAt!.localeCompare(b.nextAt!))[0];
      return {
        agentsLive: visibleAgents().filter((a) => a.status === 'Live').length,
        runsToday: db.work.filter((w) => isMine(w) && isToday(w.at)).length,
        documentsReady: saved().filter((d) => d.status === 'ready').length,
        documentsReading: saved().filter((d) => ['queued', 'reading', 'indexing'].includes(d.status)).length,
        nextAutomation: next && { name: next.name, at: next.nextAt! },
        waitingForApproval: canApprove(me().role) ? waitingReviews().length + waitingWorktrees().length : undefined,
        blockedToday: db.activity.filter((e) => e.type === 'Blocked' && isToday(e.at)).length,
        attention: attention(),
        recentRuns: mySessions().filter((x) => !x.archived).slice(0, 5).map(publicSession),
      };
    }, { agentsLive: 0, runsToday: 0, documentsReady: 0, documentsReading: 0, waitingForApproval: canApprove(me().role) ? 0 : undefined, blockedToday: 0, attention: [], recentRuns: [] }, 'Your work is safe. Try again.'),
    usage: (range) => listed(controls.usage, () => usage(range), NO_USAGE(range), 'Your work is safe. Try again.'),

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
    async listToolEvents(sessionId) {
      await wait();
      return copy(findSession(sessionId).tools);
    },
    async abortRun(sessionId) {
      for (const run of running.values()) if (run.sessionId === sessionId) run.stop();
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
        needLatest(old, input.rev ?? old.rev);
        if (input.description !== old.description) old.instructions = writeDraft(input).instructions;
        Object.assign(old, { description: input.description, access: copy(input.access), risk, requiredApprovers, advanced: advancedFor(old.name, input.access.map((a) => a.folder)), rev: old.rev + 1 });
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
        ...copy(input), id, name, job: foundJob, risk, requiredApprovers, instructions: written.instructions, rev: 1,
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
    async updateDraft(id, change, rev) {
      await wait();
      const draft = mustFind(db.drafts.get(id), 'draft');
      needLatest(draft, rev);
      Object.assign(draft, change, { rev: rev + 1 });
      findAgent(id).name = draft.name;
      draft.advanced = advancedFor(draft.name, draft.access.map((a) => a.folder));
      // A changed draft has to be tested again.
      db.testResults.delete(id);
      return copy(draft);
    },
    async *testDraft(id, sampleDocId) {
      if (!db.skills.some((s) => s.id === id)) mustFind(db.drafts.get(id), 'draft');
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
      const skill = db.skills.find((s) => s.id === id);
      const draft = skill ?? mustFind(db.drafts.get(id), 'draft');
      const tests = db.testResults.get(id);
      if (!tests?.every((t) => t.passed)) throw forbidden('The draft has to pass its tests before it can be sent. Nothing was sent.');
      if (approver === db.currentUserId) throw forbidden('You can’t approve your own agent. Choose someone else.');
      if (!('risk' in draft)) return void sendSkill(draft, note, approver);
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

      if (review.about === 'skill') {
        const s = findSkill(review.agentId);
        const version = Math.max(0, ...s.versions.map((v) => v.version)) + 1;
        // One that was already in use is on again. A new one waits until someone turns it on.
        Object.assign(s, {
          on: s.stage === 'approved', stage: 'approved', approved: copy(s.needs), changeRequest: undefined,
          versions: [{ version, at: iso(), note: version === 1 ? 'First version' : 'Has more access' }, ...s.versions],
        });
        review.status = 'live';
        return log('Approvals', `Approved the skill ${s.name}, version ${version}`, s.on ? 'Agents can use it.' : 'It is off until someone turns it on.');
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
      if (review.about === 'skill') {
        findSkill(review.agentId).changeRequest = { by: me().name, note };
        return log('Approvals', `Asked for changes to the skill ${review.agentName}`, `Note: ${note}`);
      }
      const agent = findAgent(id);
      Object.assign(agent, { status: agent.version > 0 ? 'Suspended' : 'Draft', hasReview: false, changeRequest: { by: me().name, note } });
      if (!db.drafts.has(id)) {
        db.drafts.set(id, {
          id, name: agent.name, job: agent.job, description: agent.job, instructions: `1. ${agent.job}`, access: withChanges(agent.access, review.permissionChanges), risk: review.risk,
          requiredApprovers: review.requiredApprovers, advanced: review.advanced, rev: 1,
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

    listSkills: () => listed(controls.skills, () => db.skills.filter((s) => s.stage !== 'suggested' || db.settings.suggestions).map(publicSkill), [], 'Your skills are safe. Try again.'),
    async setSkillState(id, state) {
      await wait();
      const s = findSkill(id);
      if (state === 'draft') {
        if (s.stage === 'suggested') s.stage = 'draft';
        log('Approvals', `Started a draft of the skill ${s.name}`, 'It has to pass its tests and be approved before agents can use it.');
        return {};
      }
      if (state === 'off') {
        s.on = false;
        log('Settings', `Turned off the skill ${s.name}`, 'Agents can’t use it until someone turns it on.');
        return {};
      }
      if (s.stage !== 'approved') throw forbidden(`${s.name} has to pass its tests and be approved before it can be turned on. Nothing was changed.`);
      if (newNeeds(s).length) return { reviewId: publicSkill(s).reviewId ?? sendSkill(s, '') };
      s.on = true;
      log('Settings', `Turned on the skill ${s.name}`, s.needs.length ? s.needs.map((n) => `${n.folder}: ${listPermissions(n.can)}.`).join(' ') : 'It needs no folders.');
      return {};
    },
    async removeSkill(id) {
      await wait();
      const s = findSkill(id);
      db.skills = db.skills.filter((x) => x !== s);
      db.reviews.delete(skillReviewId(s));
      db.testResults.delete(id);
      log('Settings', `Removed the skill ${s.name}`, 'Agents can’t use it any more.');
    },
    async importSkill(file) {
      await wait();
      let name = nameOf(file.name);
      for (let n = 2; db.skills.some((s) => s.name.toLowerCase() === name.toLowerCase()); n++) name = `${nameOf(file.name)} ${n}`;
      const skill: MockSkill = {
        id: nextId('skill'), name, stage: 'draft', on: false, agentIds: [], approved: [], versions: [], ...(db.script?.skill(file.name) ?? { description: 'Follows the steps in the imported file.', needs: [] }),
      };
      db.skills.unshift(skill);
      log('Approvals', `Imported the skill ${name}`, 'It is a draft. It has to pass its tests and be approved before agents can use it.');
      return copy(publicSkill(skill));
    },

    listAutomations: () => listed(controls.automations, () => db.automations.map(publicAutomation), [], 'Your automations are safe, and they still run at their set times. Try again.'),
    async saveAutomation(input) {
      await wait();
      const agent = findAgent(input.agentId);
      if (!input.name.trim() || !input.task.trim()) throw forbidden('An automation needs a name and something to do. Nothing was saved.');
      if (agent.status !== 'Live') throw forbidden(`${agent.name} isn’t live, so it can’t be used. Nothing was saved.`);
      if (!canRunAlone(agent.access)) throw forbidden(`${agent.name} can run programs or change system settings, so someone has to start it. Nothing was saved.`);
      if (agent.autoRuns !== 'approved') throw forbidden(`${agent.name} isn’t approved to run on its own yet. Nothing was saved.`);
      const wrong = input.when.kind === 'custom' ? checkSchedule(input.when.expr, now()) : undefined;
      if (wrong && 'problem' in wrong) throw forbidden(`${wrong.problem} Nothing was saved.`);
      const old = input.id ? findAutomation(input.id) : undefined;
      if (old) needLatest(old, input.rev);
      const saved: MockAutomation = { state: 'on', runs: [], ...old, ...copy(input), id: old?.id ?? nextId('automation'), rev: (old?.rev ?? 0) + 1 };
      if (old) db.automations[db.automations.indexOf(old)] = saved;
      else db.automations.unshift(saved);
      log('Automations', `${old ? 'Changed' : 'Added'} ${saved.name}`, `${agent.name} does the work.`);
      return publicAutomation(saved);
    },
    async validateSchedule(expr) {
      const checked = checkSchedule(expr, now());
      return 'next' in checked ? { ok: true, next: checked.next.map((d) => d.toISOString()) } : { ok: false, problem: checked.problem };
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

    listSessions: (f) => listed(controls.sessions, () => mySessions().map(publicSession).filter((x) => sessionMatches(x, f)).sort((a, b) => Number(b.pinned) - Number(a.pinned)), [], 'Your conversations are safe. Try again.'),
    async openSession(id) {
      await wait();
      const { title, agentId, turns, resume } = findSession(id);
      return copy({ id, title, agentId, turns, resume });
    },
    async resumeSession(id) {
      await wait();
      const x = findSession(id);
      x.archived = false;
      const { title, agentId, turns, status } = x;
      // Work that was stopped starts again, in the same conversation.
      return copy({ id, title, agentId, turns, resume: x.resume ?? (status === 'Stopped' ? turns.at(-1)?.input : undefined) });
    },
    async pinSession(id, pinned) {
      await wait();
      findSession(id).pinned = pinned;
    },
    async renameSession(id, name) {
      await wait();
      const x = findSession(id);
      if (!name.trim()) throw forbidden('A session needs a name. Nothing was changed.');
      x.title = name.trim();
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
    streamLogs(f) {
      needLogAccess();
      if (controls.logs === 'error') throw new ApiError('unavailable', 'The logs are safe and still being recorded. Try again.');
      let last: LogLine | undefined;
      let first = true;
      let open = true;
      let turn = 0;
      let wake = () => {};
      // Not a generator, because a generator can't be closed while it waits for the next line.
      const newLines = () => {
        const until = last;
        const fresh = until ? db.logs.slice(0, Math.max(0, db.logs.findIndex((l) => l.id === until.id))) : db.logs;
        last = db.logs[0];
        const ids = new Set(fresh.map((l) => l.id));
        return cleanLogs(f).filter((l) => ids.has(l.id));
      };
      const iterator: AsyncIterator<LogLine[]> = {
        async next() {
          if (first) {
            first = false;
            await wait();
            if (controls.logs === 'loading') await new Promise<void>((r) => (wake = r));
            const lines = newLines();
            return open ? { done: false, value: controls.logs === 'empty' ? [] : lines } : { done: true, value: undefined };
          }
          while (open) {
            const lines = controls.logs === 'empty' ? [] : newLines();
            if (lines.length) return { done: false, value: lines };
            await new Promise<void>((resolve) => {
              const { chatter } = db.script ?? {};
              const next = chatter?.[turn++ % chatter.length];
              const timer = next && controls.logs === 'normal' ? setTimeout(() => trace(next.level, next.source, next.text), tick * 2) : undefined;
              wake = () => {
                clearTimeout(timer);
                watchers.delete(wake);
                resolve();
              };
              watchers.add(wake);
            });
          }
          return { done: true, value: undefined };
        },
        async return() {
          open = false;
          wake();
          return { done: true, value: undefined };
        },
      };
      return { [Symbol.asyncIterator]: () => iterator };
    },
    async exportLogs(f) {
      await wait();
      needLogAccess();
      const lines = cleanLogs(f);
      log('Settings', 'Exported the technical logs', plural(lines.length, 'line'));
      return {
        name: `Technical-logs-${localDay(now())}.txt`,
        text: ['Orchestrator technical logs', `Saved ${formatWhen(iso(), now())} by ${me().name}`, 'Logs never include document contents.', '', ...lines.map((l) => `${l.at} | ${l.level} | ${l.source} | ${l.text}`)].join('\r\n'),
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
      const old = db.access.find((r) => r.id === rule.id);
      if (old) {
        needLatest(old, rule.rev);
        Object.assign(old, copy(rule), { rev: rule.rev + 1 });
        log('Settings', `Changed access for ${name}`);
        return { rev: old.rev };
      }
      if (db.access.some((r) => r.kind === rule.kind && (r.kind === 'folder' ? r.folder : r.app).toLowerCase() === name.toLowerCase())) throw forbidden(`${name} is already in the list. Nothing was added.`);
      db.access.push({ ...copy(rule), rev: 1 });
      log('Settings', `Added ${name} to the access list`);
      return { rev: 1 };
    },
    async listPrograms() {
      await wait();
      needAdministrator();
      return copy(db.programs);
    },
    async savePrograms(list, policy, { rev, password = '' }) {
      await wait();
      needAdministrator();
      const old = db.programs;
      needLatest(old, rev);
      const isIn = (where: typeof list, p: (typeof list)[number]) => where.some((x) => x.name.toLowerCase() === p.name.toLowerCase() && x.folder === p.folder);
      const added = list.filter((p) => !isIn(old.list, p));
      if (added.length) checkPassword(password, 'Nothing was added.');
      if (list.some((p) => !p.name.trim() || !p.folder)) throw forbidden('A program needs a name and a folder. Nothing was changed.');
      if (list.some((p, i) => isIn(list.slice(0, i), p))) throw forbidden('This program is already on the list for that folder. Nothing was added.');
      const removed = old.list.filter((p) => !isIn(list, p));
      db.programs = { policy, list: copy(list), rev: rev + 1 };
      for (const p of added) log('Settings', `Allowed ${p.name} to run in ${p.folder}`, 'It is on the list of allowed programs.');
      for (const p of removed) log('Settings', `Took ${p.name} off the list of allowed programs`, `It could run in ${p.folder}.`);
      if (policy !== old.policy) log('Settings', { ask: 'Set programs to be asked about every time', list: 'Set programs on the list to run without asking', never: 'Set programs to never run' }[policy]);
      return { rev: rev + 1 };
    },

    settings: () => listed(controls.settings, () => ({ ...db.settings, people: db.people }), { ...db.settings, people: db.people }, 'Nothing was changed. Try again.'),
    async changeSettings(change, rev) {
      await wait();
      needLatest(db.settings, rev);
      applySetting(change, db.settings);
      db.settings.rev++;
      return { rev: db.settings.rev };
    },

    async *checkSystem() {
      await wait();
      me();
      const { system, script } = db;
      const { models, fallback } = db.settings;
      const connected = !!script && !!system?.engine.online;
      const NOT_TRIED = 'It can’t be tried until Orchestrator is connected to its engine.';
      type Found = [status: 'ok' | 'problem' | 'unknown', text: string];
      const checks: [id: string, name: string, find: () => Found][] = [
        ['engine', 'Local engine', () => (connected ? ['ok', 'It is running.'] : system && script ? ['problem', 'It isn’t running. Start Orchestrator again.'] : ['unknown', 'Orchestrator isn’t connected to its engine yet.'])],
        ['memory', 'Memory', () => (!system ? ['unknown', 'The memory of this computer can’t be read yet.'] : [system.memory.usedGB / system.memory.totalGB > 0.9 ? 'problem' : 'ok', `${system.memory.usedGB.toFixed(1)} of ${system.memory.totalGB} GB is in use.`])],
        ['disk', 'Disk', () => (!system ? ['unknown', 'The disk of this computer can’t be read yet.'] : [system.disk.freeGB < 10 ? 'problem' : 'ok', `${system.disk.freeGB} GB is free.`])],
        ...(models.length ? models.map((m): (typeof checks)[number] => [m.id, m.name, () => {
          const why = modelProblem(m);
          return why ? ['problem', why] : connected ? ['ok', 'It fits in memory and answered.'] : ['unknown', NOT_TRIED];
        }]) : [['models', 'Models', () => ['problem', 'There are no models yet. Add one from a file.']] as (typeof checks)[number]]),
        ...(fallback.on ? [['backup', 'Backup model', () => {
          const backup = models.find((m) => m.id === fallback.modelId);
          if (!backup || modelProblem(backup)) return ['problem', 'It can’t run, so nothing would take over. Choose another one.'];
          return connected ? ['ok', `${backup.name} is ready to take over.`] : ['unknown', NOT_TRIED];
        }] as (typeof checks)[number]] : []),
      ];
      for (const [id, name, find] of checks) {
        yield { id, name, status: 'checking', text: 'Checking...' };
        await sleep(tick / 3);
        const [status, text] = find();
        yield { id, name, status, text };
      }
      trace('Info', 'Engine', 'Checked this computer');
    },
    async createBackup(password) {
      await wait();
      needAdministrator();
      if (password.length < MIN_PASSWORD) throw new ApiError('password', `Use at least ${MIN_PASSWORD} characters. No backup was made.`);
      const text = await seal(backupData(), password);
      log('Settings', 'Made a backup', 'Everything except the models, locked with a password.');
      return { name: `Orchestrator-backup-${localDay(now())}.json`, text };
    },
    async openBackup(text, password) {
      await wait();
      needRestore();
      const b = await unseal(text, password);
      return { madeAt: b.madeAt, workspace: b.workspace, people: b.people.length, documents: b.docs.length, agents: b.agents.length, automations: b.automations.length, sessions: b.sessions.length };
    },
    async restoreBackup(text, password) {
      await wait();
      needRestore();
      const { madeAt, counter: lastId, ...data } = await unseal(text, password);
      for (const run of running.values()) run.stop();
      // Lets the runs end while what they belong to is still here.
      await sleep(0);
      const { script, system } = db;
      const { models } = db.settings;
      const wanted = data.settings.models.find((m) => m.id === data.settings.fallback.modelId)?.name;
      const backup = models.find((m) => m.name === wanted);
      db = { ...data, currentUserId: '', script, system, settings: { ...data.settings, models, fallback: { on: data.settings.fallback.on && !!backup, modelId: backup?.id } } };
      // New things must not get the id of something that was restored.
      counter = Math.max(counter, lastId);
      wrongTries = lockedUntil = 0;
      line.move();
      log('Settings', 'Restored a backup', `It was made ${formatWhen(madeAt, now())}.`, { who: { name: 'Orchestrator' } });
    },
    async exportConfig() {
      await wait();
      needAdministrator();
      log('Settings', 'Exported the configuration');
      return { name: `Orchestrator-config-${localDay(now())}.json`, text: writeConfig(db.settings, db.access, db.programs) };
    },
    async checkConfig(text) {
      await wait();
      needAdministrator();
      const { changes, skipped } = planConfig(text);
      return { changes: changes.map((c) => c.text), skipped };
    },
    async importConfig(text, password) {
      await wait();
      needAdministrator();
      const { changes } = planConfig(text);
      checkPassword(password, 'Nothing was changed.');
      if (!changes.length) return;
      for (const c of changes) c.make();
      db.settings.rev++;
      db.programs.rev++;
      line.move();
      log('Settings', 'Imported a configuration', `${changes.map((c) => c.text).join('. ')}.`);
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
        trace('Warning', 'Sign-in', 'A wrong password was typed');
        if (++wrongTries < MAX_TRIES) throw new ApiError('password', 'That password isn’t right. Try again.');
        wrongTries = 0;
        lockedUntil = now().getTime() + LOCK_SECONDS * 1000;
        throw locked();
      }
      wrongTries = 0;
      db.currentUserId = person.id;
      log('Settings', 'Logged in');
      trace('Info', 'Sign-in', 'Someone logged in');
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
