import { useEffect, useRef, type ReactNode } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router';
import { SessionProvider, useQuery, useSession } from '../api/hooks';
import { ApiError } from '../api/OrchestratorApi';
import { useKeepAwake } from '../state/awake';
import { Toasts } from './overlays';
import { QuickEntry } from './QuickEntry';
import { Sidebar, useSidebar } from './Sidebar';

/** Moves focus to the new screen when the path changes, so keyboard and screen reader users land there. */
function useFocusOnNavigate() {
  const { pathname } = useLocation();
  const first = useRef(pathname);
  useEffect(() => {
    if (first.current === pathname) return;
    first.current = '';
    document.getElementById('main')?.focus({ preventScroll: true });
  }, [pathname]);
}

/** The frame around every screen except first run and logging in. It stays in place while the screen inside changes. */
export function Shell() {
  return <SessionProvider><Frame /></SessionProvider>;
}
/** What Settings ask for on every screen. */
function Everywhere() {
  const settings = useQuery((api) => api.settings()).data;
  useKeepAwake(settings?.keepAwake);
  return settings?.quickEntry.on ? <QuickEntry keys={settings.quickEntry.keys} /> : null;
}
function Frame() {
  const session = useSession();
  const { pathname, search, hash } = useLocation();
  const sidebar = useSidebar();
  useFocusOnNavigate();
  const problem = session.error instanceof ApiError ? session.error.code : undefined;
  if (problem === 'no-account') return <Navigate to="/welcome" replace />;
  if (problem === 'signed-out') return <Navigate to="/login" replace state={{ from: pathname + search + hash }} />;
  // Until it is known whether there is an account, nothing of the app is shown.
  if (!session.data && !session.error) return <p className="sr" role="status">Opening Orchestrator...</p>;
  return (
    <>
      <a className="btn skip" href="#main" onClick={(e) => { e.preventDefault(); document.getElementById('main')?.focus(); }}>Skip to the main content</a>
      <div className={sidebar.open ? 'app' : 'app rail'}>
        <Sidebar {...sidebar} />
        <div className="main"><div className="panel glass-panel"><Outlet /></div></div>
      </div>
      <Everywhere />
      <Toasts />
    </>
  );
}

/** The main landmark. `title` also names the window. `beside` is a panel to the right of it that scrolls by itself. */
export function Page({ title, slim, beside, children }: { title: string; slim?: boolean; beside?: ReactNode; children: ReactNode }) {
  useEffect(() => {
    document.title = `${title} - Orchestrator`;
  }, [title]);
  return <><main id="main" tabIndex={-1} className={slim ? 'page slim' : 'page'}>{children}</main>{beside}</>;
}
