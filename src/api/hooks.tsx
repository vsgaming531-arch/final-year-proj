import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { create } from 'zustand';
import type { OrchestratorApi } from './OrchestratorApi';

const ApiContext = createContext<OrchestratorApi | null>(null);

export function ApiProvider({ api, children }: { api: OrchestratorApi; children: ReactNode }) {
  return <ApiContext.Provider value={api}>{children}</ApiContext.Provider>;
}
export function useApi(): OrchestratorApi {
  const api = useContext(ApiContext);
  if (!api) throw new Error('useApi needs an ApiProvider');
  return api;
}

/** Bumped after every change, so every mounted query reads fresh data. */
const useRevision = create<{ n: number }>(() => ({ n: 0 }));
export const refreshAll = () => useRevision.setState((s) => ({ n: s.n + 1 }));

export interface Query<T> {
  data: T | undefined;
  error: unknown;
  retry: () => void;
}

/**
 * Reads from the API. Keeps showing the last data while it refreshes. `key` identifies the arguments.
 * With `every`, reads again that many milliseconds after each answer.
 */
export function useQuery<T>(read: (api: OrchestratorApi) => Promise<T>, key = '', every?: number): Query<T> {
  const api = useApi();
  const revision = useRevision((s) => s.n);
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<{ key: string; data?: T; error?: unknown }>({ key });

  useEffect(() => {
    let current = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = () => {
      read(api).then(
        (data) => {
          if (!current) return;
          setState({ key, data });
          if (every) timer = setTimeout(load, every);
        },
        (error: unknown) => current && setState({ key, error }),
      );
    };
    load();
    return () => {
      current = false;
      clearTimeout(timer);
    };
    // `read` is an inline function; `key` stands for everything it depends on.
  }, [api, revision, attempt, key, every]);

  const retry = useCallback(() => {
    setState({ key });
    setAttempt((n) => n + 1);
  }, [key]);
  const fresh = state.key === key;
  return { data: fresh ? state.data : undefined, error: fresh ? state.error : undefined, retry };
}

/** Runs one change at a time, then refreshes every query. */
export function useAction<A extends unknown[]>(run: (api: OrchestratorApi, ...args: A) => Promise<unknown>) {
  const api = useApi();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const go = async (...args: A): Promise<boolean> => {
    setBusy(true);
    setError(undefined);
    try {
      await run(api, ...args);
      refreshAll();
      return true;
    } catch (e) {
      setError(e);
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { go, busy, error, clearError: () => setError(undefined) };
}

type Session = Query<Awaited<ReturnType<OrchestratorApi['session']>>>;
const SessionContext = createContext<Session>({ data: undefined, error: undefined, retry: () => {} });

/** Reads who is signed in once, so every part of a screen agrees and nothing appears late. */
export function SessionProvider({ children }: { children: ReactNode }) {
  return <SessionContext.Provider value={useQuery((api) => api.session())}>{children}</SessionContext.Provider>;
}
export const useSession = () => useContext(SessionContext);
