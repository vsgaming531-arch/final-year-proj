import { create } from 'zustand';
import { refreshAll } from '../api/hooks';
import { messageOf, type OrchestratorApi } from '../api/OrchestratorApi';
import type { PendingAction, RunBlock, RunEvent, RunInput, RunProblem, RunResult, SessionDetail, Step } from '../domain/types';

export interface Turn {
  key: number;
  input: RunInput;
  runId?: string;
  title: string;
  phase: 'working' | 'waiting' | 'done' | 'error' | 'blocked' | 'stopped' | 'failed';
  steps: Step[];
  action?: PendingAction;
  result?: RunResult;
  problem?: RunProblem;
  block?: RunBlock;
  failure?: string;
}
interface ChatState {
  /** Threads live here, not in the screen, so work goes on while other screens are open. */
  threads: Record<number, Turn[]>;
  /** The session each thread belongs to, once its first run has started. */
  sessions: Record<number, string>;
  current: number | null;
  /** The documents new questions may use. Left out for all of them. */
  scope?: string[];
}
const EMPTY = { threads: {}, sessions: {}, current: null, scope: undefined };
export const useChat = create<ChatState>(() => EMPTY);

let lastKey = 0;
export const isActive = (t: Turn) => t.phase === 'working' || t.phase === 'waiting';
/** How many agents are working for Chat, or waiting for an answer there. */
export const useChatRunning = () => useChat((s) => Object.values(s.threads).flat().filter(isActive).length);

const patch = (key: number, change: Partial<Turn>) =>
  useChat.setState((s) => ({
    threads: Object.fromEntries(Object.entries(s.threads).map(([id, turns]) => [id, turns.map((t) => (t.key === key ? { ...t, ...change } : t))])),
  }));
const find = (key: number) => Object.values(useChat.getState().threads).flat().find((t) => t.key === key);

/** What a turn looks like after an event. */
function after(event: RunEvent): Partial<Turn> {
  switch (event.type) {
    case 'started': return { runId: event.runId, title: event.title };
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
  const turn: Turn = { key, input, title: input.text, phase: 'working', steps: [] };
  useChat.setState((s) => {
    const before = s.threads[thread] ?? [];
    const kept = typeof where === 'object' ? before.filter((t) => t.key !== where.replace) : before;
    return { current: thread, threads: { ...s.threads, [thread]: [...kept, turn] } };
  });
  try {
    for await (const event of api.startRun({ ...input, sessionId: useChat.getState().sessions[thread] })) {
      const now = find(key);
      if (event.type === 'started') {
        useChat.setState((s) => ({ sessions: { ...s.sessions, [thread]: event.sessionId } }));
        if (now?.phase === 'stopped') {
          await api.stopRun(event.runId);
          break;
        }
      }
      if (!now || !isActive(now)) break;
      patch(key, after(event));
    }
  } catch (e) {
    patch(key, { phase: 'failed', failure: messageOf(e) });
  }
  refreshAll();
}

export async function stopTurn(api: OrchestratorApi, turn: Turn) {
  patch(turn.key, { phase: 'stopped' });
  if (turn.runId) await api.stopRun(turn.runId);
}
export function markChatStopped() {
  useChat.setState((s) => ({
    threads: Object.fromEntries(Object.entries(s.threads).map(([id, turns]) => [id, turns.map((t) => (isActive(t) ? { ...t, phase: 'stopped' as const } : t))])),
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
export function showSession(api: OrchestratorApi, { id, turns, resume }: SessionDetail) {
  const thread = ++lastKey;
  const shown = turns.map(({ runId, title, input, end }): Turn => ({ key: ++lastKey, input, runId, title, phase: 'done', steps: [], ...after(end) }));
  useChat.setState((s) => ({ current: thread, threads: { ...s.threads, [thread]: shown }, sessions: { ...s.sessions, [thread]: id } }));
  if (resume) void startRun(api, resume);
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
