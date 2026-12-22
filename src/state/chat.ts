import { create } from 'zustand';
import { refreshAll } from '../api/hooks';
import { messageOf, type OrchestratorApi } from '../api/OrchestratorApi';
import type { AskBefore, PendingAction, RunBlock, RunEvent, RunInput, RunProblem, RunResult, SessionDetail, Step, ToolEvent } from '../domain/types';

export interface Turn {
  key: number;
  input: RunInput;
  runId?: string;
  title: string;
  phase: 'working' | 'waiting' | 'done' | 'error' | 'blocked' | 'stopped' | 'failed';
  steps: Step[];
  /** What the agent did, the oldest first. */
  tools: ToolEvent[];
  action?: PendingAction;
  result?: RunResult;
  problem?: RunProblem;
  block?: RunBlock;
  failure?: string;
}
/** How one conversation works. */
export interface ChatOptions {
  /** Left out for the model the engine picks. */
  model?: string;
  /** Keeps what the agent did open, with its details. */
  details: boolean;
  ask: AskBefore;
}
const OPTIONS: ChatOptions = { details: false, ask: 'always' };
/** The conversation that has not started yet. */
const NEXT = 0;
interface ChatState {
  /** Threads live here, not in the screen, so work goes on while other screens are open. */
  threads: Record<number, Turn[]>;
  /** The session each thread belongs to, once its first run has started. */
  sessions: Record<number, string>;
  /** The agent that works in each thread. */
  agents: Record<number, string | undefined>;
  /** What each thread is called once its session has a name of its own. */
  names: Record<number, string | undefined>;
  options: Record<number, ChatOptions>;
  current: number | null;
  /** The documents new questions may use. Left out for all of them. */
  scope?: string[];
}
const EMPTY = { threads: {}, sessions: {}, agents: {}, names: {}, options: {}, current: null, scope: undefined };
export const useChat = create<ChatState>(() => EMPTY);

let lastKey = 0;
export const isActive = (t: Turn) => t.phase === 'working' || t.phase === 'waiting';
/** How many agents are working for Chat, or waiting for an answer there. */
export const useChatRunning = () => useChat((s) => Object.values(s.threads).flat().filter(isActive).length);

const patch = (key: number, change: Partial<Turn>) =>
  useChat.setState((s) => ({
    threads: Object.fromEntries(Object.entries(s.threads).map(([id, turns]) => [id, turns.map((t) => (t.key === key ? { ...t, ...change } : t))])),
  }));
/** Ends a turn here, together with whatever was still going on in it. */
const stopped = (t: Turn): Turn => ({ ...t, phase: 'stopped', tools: t.tools.map((x) => (x.working ? { ...x, working: false, result: 'Stopped' } : x)) });
export const useChatOptions = () => useChat((s) => s.options[s.current ?? NEXT] ?? OPTIONS);
export const setChatOptions = (change: Partial<ChatOptions>) =>
  useChat.setState((s) => ({ options: { ...s.options, [s.current ?? NEXT]: { ...(s.options[s.current ?? NEXT] ?? OPTIONS), ...change } } }));
const find = (key: number) => Object.values(useChat.getState().threads).flat().find((t) => t.key === key);

/** What a turn looks like after an event. */
function after(event: RunEvent, tools: ToolEvent[] = []): Partial<Turn> {
  switch (event.type) {
    case 'started': return { runId: event.runId, title: event.title };
    case 'tool': return { tools: tools.some((t) => t.id === event.tool.id) ? tools.map((t) => (t.id === event.tool.id ? event.tool : t)) : [...tools, event.tool] };
    case 'steps': return { steps: event.steps };
    case 'needsApproval': return { phase: 'waiting', action: event.action };
    case 'result': return { phase: 'done', result: event.result };
    case 'error': return { phase: 'error', problem: event.problem };
    case 'blocked': return { phase: 'blocked', block: event.block };
    case 'failed': return { phase: 'failed', failure: event.reason };
    case 'cancelled': return { phase: 'stopped' };
  }
}

/** Starts work. Adds to the current thread, starts a new one, or replaces a turn that could not finish. */
export async function startRun(api: OrchestratorApi, input: RunInput, where: 'current' | 'new' | { replace: number } = 'current') {
  const key = ++lastKey;
  const { current } = useChat.getState();
  const thread = where === 'new' || current === null ? key : current;
  const turn: Turn = { key, input, title: input.text, phase: 'working', steps: [], tools: [] };
  useChat.setState((s) => {
    const before = s.threads[thread] ?? [];
    const kept = typeof where === 'object' ? before.filter((t) => t.key !== where.replace) : before;
    // What was chosen for the next conversation now belongs to this one.
    const { [NEXT]: next = OPTIONS, ...options } = s.options;
    const isNew = s.threads[thread] === undefined;
    return { current: thread, threads: { ...s.threads, [thread]: [...kept, turn] }, options: isNew && where !== 'new' ? { ...options, [thread]: next } : s.options };
  });
  const { model, ask } = useChat.getState().options[thread] ?? OPTIONS;
  try {
    for await (const event of api.startRun({ ...input, model, ask, sessionId: useChat.getState().sessions[thread] })) {
      const now = find(key);
      if (event.type === 'started') {
        if (now) useChat.setState((s) => ({ sessions: { ...s.sessions, [thread]: event.sessionId }, agents: { ...s.agents, [thread]: event.agentId } }));
        if (now?.phase === 'stopped') await api.abortRun(event.sessionId);
      }
      if (!now) break;
      // A stopped turn is final here, but the session still has to record how the work ended.
      if (isActive(now)) patch(key, after(event, now.tools));
    }
  } catch (e) {
    patch(key, { phase: 'failed', failure: messageOf(e) });
  }
  refreshAll();
}

export async function stopTurn(api: OrchestratorApi, turn: Turn) {
  const { threads, sessions } = useChat.getState();
  const thread = Object.entries(threads).find(([, turns]) => turns.some((t) => t.key === turn.key))?.[0];
  const session = thread && sessions[Number(thread)];
  patch(turn.key, stopped(find(turn.key) ?? turn));
  // Work that has no session yet is stopped as soon as it gets one.
  if (turn.runId && session) await api.abortRun(session);
}
export function markChatStopped() {
  useChat.setState((s) => ({
    threads: Object.fromEntries(Object.entries(s.threads).map(([id, turns]) => [id, turns.map((t) => (isActive(t) ? stopped(t) : t))])),
  }));
}
/** Marks a waiting turn as working once its action is approved. Later events may already have arrived. */
export function carryOn(key: number) {
  if (find(key)?.phase === 'waiting') patch(key, { phase: 'working' });
}
export const setResult = (key: number, result: RunResult) => patch(key, { result });
/** Records that a file attached in Chat is, or is no longer, kept in Documents. */
export const setKept = (key: number, saved: boolean) => {
  const file = find(key)?.input.file;
  if (file) patch(key, { input: { ...find(key)!.input, file: { ...file, saved } } });
};
export const newChat = () => useChat.setState({ current: null });
export const setScope = (scope?: string[]) => useChat.setState({ scope });

const threadOf = (sessionId: string) => {
  const found = Object.entries(useChat.getState().sessions).find(([, id]) => id === sessionId);
  return found && Number(found[0]);
};
/** Shows a session that was opened before. Reports whether there was one. */
export function showOpenSession(sessionId: string): boolean {
  const thread = threadOf(sessionId);
  if (thread === undefined) return false;
  useChat.setState({ current: thread });
  return true;
}
/** Shows a session from the API. Work that was waiting for a decision asks its question again. */
export function showSession(api: OrchestratorApi, { id, title, agentId, turns, resume }: SessionDetail, tools: ToolEvent[] = []) {
  const thread = ++lastKey;
  const shown = turns.map(({ runId, title, input, end }): Turn => ({ key: ++lastKey, input, runId, title, phase: 'done', steps: [], tools: tools.filter((t) => t.runId === runId), ...after(end) }));
  // The last request says how the conversation was set up.
  const { model, ask = 'always' } = resume ?? turns.at(-1)?.input ?? {};
  useChat.setState((s) => ({ current: thread, threads: { ...s.threads, [thread]: shown }, sessions: { ...s.sessions, [thread]: id }, agents: { ...s.agents, [thread]: agentId }, names: { ...s.names, [thread]: title }, options: { ...s.options, [thread]: { ...OPTIONS, model, ask } } }));
  if (resume) void startRun(api, resume);
}
/** Called when a session is renamed, so Chat shows the new name. */
export function renameThread(sessionId: string, name: string) {
  const thread = threadOf(sessionId);
  if (thread !== undefined) useChat.setState((s) => ({ names: { ...s.names, [thread]: name } }));
}
/** Called when a session is deleted, so Chat doesn't keep showing it. */
export function forgetSession(sessionId: string) {
  const thread = threadOf(sessionId);
  if (thread === undefined) return;
  useChat.setState((s) => {
    const { [thread]: _turns, ...threads } = s.threads;
    const { [thread]: _id, ...sessions } = s.sessions;
    return { threads, sessions, current: s.current === thread ? null : s.current };
  });
}
export const resetChat = () => useChat.setState(EMPTY);
