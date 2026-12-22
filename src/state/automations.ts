import { create } from 'zustand';
import { refreshAll } from '../api/hooks';
import { messageOf, type OrchestratorApi } from '../api/OrchestratorApi';

/** Automations started with Run now. They go on while other screens are open. The value says what is happening. */
export const useAutomationRuns = create<{ running: Record<string, string>; errors: Record<string, string> }>(() => ({ running: {}, errors: {} }));
export const useAutomationsRunning = () => useAutomationRuns((s) => Object.keys(s.running).length > 0);

const without = (map: Record<string, string>, id: string) => Object.fromEntries(Object.entries(map).filter(([key]) => key !== id));

/** Runs an automation to its end. Resolves with how it ended. */
export async function runNow(api: OrchestratorApi, id: string): Promise<'done' | 'failed' | 'stopped'> {
  useAutomationRuns.setState((s) => ({ running: { ...s.running, [id]: 'Starting' }, errors: without(s.errors, id) }));
  let ended: 'done' | 'failed' | 'stopped' = 'stopped';
  try {
    for await (const event of api.runAutomationNow(id)) {
      if (event.type === 'started') refreshAll();
      if (event.type === 'steps') {
        const step = event.steps.find((s) => s.status === 'now');
        if (step) useAutomationRuns.setState((s) => (id in s.running ? { running: { ...s.running, [id]: step.doing } } : s));
      }
      if (event.type === 'result') ended = 'done';
      if (event.type === 'failed') ended = 'failed';
    }
  } catch (e) {
    ended = 'failed';
    useAutomationRuns.setState((s) => ({ errors: { ...s.errors, [id]: messageOf(e) } }));
  }
  useAutomationRuns.setState((s) => ({ running: without(s.running, id) }));
  refreshAll();
  return ended;
}
export const resetAutomationRuns = () => useAutomationRuns.setState({ running: {}, errors: {} });
