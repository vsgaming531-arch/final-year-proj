import { Bot, CalendarClock, FileText, House, MessageSquareText, MessagesSquare, Octagon, ScrollText, SlidersHorizontal } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Navigate, NavLink, Outlet, useLocation } from 'react-router';
import { SessionProvider, useApi, useSession } from '../api/hooks';
import { ApiError } from '../api/OrchestratorApi';
import { useAutomationsRunning } from '../state/automations';
import { markChatStopped, useChatRunning } from '../state/chat';
import { showToast } from '../state/ui';
import { Button } from './basics';
import { Confirm, Toasts } from './overlays';

const NAV = [
  { to: '/', name: 'Home', icon: House },
  { to: '/chat', name: 'Chat', icon: MessageSquareText },
  { to: '/documents', name: 'Documents', icon: FileText },
  { to: '/agents', name: 'Agents', icon: Bot },
  { to: '/automations', name: 'Automations', icon: CalendarClock },
  { to: '/sessions', name: 'Sessions', icon: MessagesSquare },
  { to: '/audit', name: 'Audit log', icon: ScrollText },
];

function StopAllButton() {
  const api = useApi();
  const [asking, setAsking] = useState(false);
  return (
    <>
      <Button kind="danger" className="push" onClick={() => setAsking(true)}><Octagon aria-hidden />Stop all activity</Button>
      {asking && (
        <Confirm danger title="Stop all activity?" keep="Keep working" act="Stop all activity" onClose={() => setAsking(false)}
          onConfirm={async () => {
            await api.stopAll();
            markChatStopped();
            showToast('Everything is stopped. Your files are safe.');
          }}>
          <p>Every agent working on this computer stops straight away. Work that isn’t finished is not saved. Your files stay as they are.</p>
        </Confirm>
      )}
    </>
  );
}

function Sidebar() {
  const session = useSession().data;
  return (
    <div className="side">
      <nav className="nav" aria-label="Main">
        <p className="brand">Orchestrator</p>
        {NAV.map(({ to, name, icon: Icon }) => <NavLink key={to} to={to} end={to === '/'}><Icon aria-hidden />{name}</NavLink>)}
        <div className="nav-end">
          <NavLink to="/settings"><SlidersHorizontal aria-hidden />Settings</NavLink>
          <div className="who" style={{ minHeight: 53 }}>
            {session && (
              <>
                <span className="avatar" aria-hidden>{session.user.name.split(' ').map((w) => w[0]).join('').slice(0, 2)}</span>
                <span style={{ minWidth: 0 }}><span className="block strong">{session.user.name}</span><span className="muted small">{session.role}</span></span>
              </>
            )}
          </div>
        </div>
      </nav>
    </div>
  );
}

function TopBar() {
  const chat = useChatRunning();
  const automations = useAutomationsRunning();
  const workspace = useSession().data?.workspace;
  return (
    <header className="top">
      <p className="cut" style={{ fontWeight: 600 }}>{workspace}</p>
      {(chat || automations) && <StopAllButton />}
    </header>
  );
}

/** Moves focus to the new screen when the path changes, so keyboard and screen reader users land there. */
function useFocusOnNavigate() {
  const { pathname } = useLocation();
  const first = useRef(pathname);
  useEffect(() => {
    if (first.current === pathname) return;
    first.current = '';
    document.getElementById('main')?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, [pathname]);
}

/** The frame around every screen except first run. It stays in place while the screen inside changes. */
export function Shell() {
  return <SessionProvider><Frame /></SessionProvider>;
}
function Frame() {
  const session = useSession();
  useFocusOnNavigate();
  if (session.error instanceof ApiError && session.error.code === 'no-account') return <Navigate to="/welcome" replace />;
  // Until it is known whether there is an account, nothing of the app is shown.
  if (!session.data && !session.error) return <p className="sr" role="status">Opening Orchestrator...</p>;
  return (
    <>
      <a className="btn skip" href="#main" onClick={(e) => { e.preventDefault(); document.getElementById('main')?.focus(); }}>Skip to the main content</a>
      <div className="app">
        <Sidebar />
        <div className="main">
          <TopBar />
          <Outlet />
        </div>
      </div>
      <Toasts />
    </>
  );
}

/** The main landmark. `title` also names the window. */
export function Page({ title, slim, children }: { title: string; slim?: boolean; children: ReactNode }) {
  useEffect(() => {
    document.title = `${title} - Orchestrator`;
  }, [title]);
  return <main id="main" tabIndex={-1} className={slim ? 'page slim' : 'page'}>{children}</main>;
}
