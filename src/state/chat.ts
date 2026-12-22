import { create } from 'zustand';
import { refreshAll } from '../api/hooks';
import { messageOf, type OrchestratorApi } from '../api/OrchestratorApi';
import type { PastRun, PendingAction, RunBlock, RunInput, RunProblem, RunResult, Step } from '../domain/types';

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
  current: number | null;
}
export const useChat = create<ChatState>(() => ({ threads: {}, current: null }));

let lastKey = 0;
export const isActive = (t: Turn) => t.phase === 'working' || t.phase === 'waiting';
export const useAnyRunning = () => useChat((s) => Object.values(s.threads).some((turns) => turns.some(isActive)));

const patch = (key: number, change: Partial<Turn>) =>
  useChat.setState((s) => ({
    threads: Object.fromEntries(Object.entries(s.threads).map(([id, turns]) => [id, turns.map((t) => (t.key === key ? { ...t, ...change } : t))])),
  }));
const find = (key: number) => Object.values(useChat.getState().threads).flat().find((t) => t.key === key);

/** Starts work. Adds to the current thread, starts a new one, or replaces a turn that could not finish. */
export async function startRun(api: OrchestratorApi, input: RunInput, where: 'current' | 'new' | { replace: number } = 'current') {
  const key = ++lastKey;
  const turn: Turn = { key, input, title: input.text, phase: 'working', steps: [] };
  useChat.setState((s) => {
    const id = where === 'new' || s.current === null ? key : s.current;
    const before = s.threads[id] ?? [];
    const kept = typeof where === 'object' ? before.filter((t) => t.key !== where.replace) : before;
    return { current: id, threads: { ...s.threads, [id]: [...kept, turn] } };
  });
  try {
    for await (const event of api.startRun(input)) {
      const now = find(key);
      if (event.type === 'started' && now?.phase === 'stopped') {
        await api.stopRun(event.runId);
        break;
      }
      if (!now || !isActive(now)) break;
      switch (event.type) {
        case 'started': patch(key, { runId: event.runId, title: event.title }); break;
        case 'steps': patch(key, { steps: event.steps }); break;
        case 'needsApproval': patch(key, { phase: 'waiting', action: event.action }); break;
        case 'result': patch(key, { phase: 'done', result: event.result }); break;
        case 'error': patch(key, { phase: 'error', problem: event.problem }); break;
        case 'blocked': patch(key, { phase: 'blocked', block: event.block }); break;
        case 'cancelled': patch(key, { phase: 'stopped' }); break;
      }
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
export function markAllStopped() {
  useChat.setState((s) => ({
    threads: Object.fromEntries(Object.entries(s.threads).map(([id, turns]) => [id, turns.map((t) => (isActive(t) ? { ...t, phase: 'stopped' as const } : t))])),
  }));
}
/** Marks a waiting turn as working once its action is approved. Later events may already have arrived. */
export function carryOn(key: number) {
  if (find(key)?.phase === 'waiting') patch(key, { phase: 'working' });
}
export const setResult = (key: number, result: RunResult) => patch(key, { result });
export const newChat = () => useChat.setState({ current: null });

export function showPastRun(past: PastRun) {
  useChat.setState((s) => {
    const found = Object.entries(s.threads).find(([, turns]) => turns.some((t) => t.runId === past.runId));
    if (found) return { current: Number(found[0]) };
    const key = ++lastKey;
    const turn: Turn = { key, input: past.input, runId: past.runId, title: past.title, phase: 'done', steps: [], result: past.result };
    return { current: key, threads: { ...s.threads, [key]: [turn] } };
  });
}
export const resetChat = () => useChat.setState({ threads: {}, current: null });
