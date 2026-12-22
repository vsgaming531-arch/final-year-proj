import { Bot, FileText, House, Lock, MessageSquareText, Octagon, Search, ShieldCheck, SlidersHorizontal } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, Navigate, NavLink, Outlet, useLocation } from 'react-router';
import { SessionProvider, useApi, useSession } from '../api/hooks';
import { ApiError } from '../api/OrchestratorApi';
import { markAllStopped, useAnyRunning } from '../state/chat';
import { showToast, usePalette } from '../state/ui';
import { Button } from './basics';
import { CommandPalette } from './CommandPalette';
import { Confirm, Toasts } from './overlays';

export const WORKSPACE = 'Pump House Maintenance';
const NAV = [
  { to: '/', name: 'Home', icon: House },
  { to: '/chat', name: 'Chat', icon: MessageSquareText },
  { to: '/documents', name: 'Documents', icon: FileText },
  { to: '/agents', name: 'Agents', icon: Bot },
  { to: '/privacy', name: 'Privacy', icon: ShieldCheck },
];

export function StopAllButton() {
  const api = useApi();
  const [asking, setAsking] = useState(false);
  return (
    <>
      <Button kind="danger" onClick={() => setAsking(true)}><Octagon aria-hidden />Stop all activity</Button>
      {asking && (
        <Confirm danger title="Stop all activity?" keep="Keep working" act="Stop all activity" onClose={() => setAsking(false)}
          onConfirm={async () => {
            await api.stopAll();
            markAllStopped();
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
  const running = useAnyRunning();
  return (
    <header className="top">
      <p style={{ fontWeight: 600 }}>{WORKSPACE}</p>
      <Button className="find" onClick={() => usePalette.setState({ open: true })}><Search aria-hidden />Find anything <span className="kbd">Ctrl K</span></Button>
      <Link to="/privacy" className="badge ok chip"><Lock aria-hidden />Offline - private</Link>
      {running && <StopAllButton />}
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
  const paletteOpen = usePalette((s) => s.open);
  useFocusOnNavigate();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        usePalette.setState({ open: true });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  if (session.error instanceof ApiError && session.error.code === 'no-account') return <Navigate to="/welcome" replace />;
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
      {paletteOpen && <CommandPalette onClose={() => usePalette.setState({ open: false })} />}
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
