import { Bot, CalendarClock, FileText, House, LogOut, MessageSquareText, MessagesSquare, Octagon, PanelLeftClose, PanelLeftOpen, ScrollText, SlidersHorizontal, type LucideIcon } from 'lucide-react';
import { useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router';
import { useApi, useSession } from '../api/hooks';
import { messageOf } from '../api/OrchestratorApi';
import { plural } from '../domain/words';
import { useAutomationsRunning } from '../state/automations';
import { markChatStopped, useChatRunning } from '../state/chat';
import { showToast, usePreferences } from '../state/ui';
import { clearUserState } from '../state/user';
import { Button } from './basics';
import { Confirm } from './overlays';

const NAV = [
  { to: '/', name: 'Home', icon: House },
  { to: '/chat', name: 'Chat', icon: MessageSquareText },
  { to: '/documents', name: 'Documents', icon: FileText },
  { to: '/agents', name: 'Agents', icon: Bot },
  { to: '/automations', name: 'Automations', icon: CalendarClock },
  { to: '/sessions', name: 'Sessions', icon: MessagesSquare },
  { to: '/audit', name: 'Audit log', icon: ScrollText },
];
const NARROW = '(max-width: 899.98px)';

/** Whether the sidebar shows its labels, and Ctrl+B to change that. Until someone chooses, a narrow window hides them. */
export function useSidebar() {
  const { sidebar, setSidebar } = usePreferences();
  const [narrow, setNarrow] = useState(() => window.matchMedia(NARROW).matches);
  useEffect(() => {
    const query = window.matchMedia(NARROW);
    const onChange = () => setNarrow(query.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);
  const open = sidebar ? sidebar === 'shown' : !narrow;
  const toggle = () => setSidebar(open ? 'hidden' : 'shown');
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (!e.ctrlKey || e.altKey || e.shiftKey || e.metaKey || e.key.toLowerCase() !== 'b') return;
      e.preventDefault();
      // The sidebar is out of reach behind a dialog or a drawer.
      if (!e.repeat && !document.querySelector('.scrim')) toggle();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  return { open, toggle };
}

/** In the rail, the name of an item appears beside it. It stays while the pointer is on it, and Esc hides it. */
function useTips(open: boolean) {
  const [tip, setTip] = useState<{ text: string; top: number; left: number } | null>(null);
  const hide = () => setTip(null);
  useEffect(hide, [open]);
  const show = (target: Element) => {
    if (target.closest('.tip')) return;
    const item = target.closest<HTMLElement>('[data-tip]');
    if (!item) return hide();
    const box = item.getBoundingClientRect();
    setTip({ text: item.dataset.tip!, top: box.top + box.height / 2, left: box.right });
  };
  return {
    tip: tip && <div className="tip" role="tooltip" style={{ top: tip.top, left: tip.left }}><span>{tip.text}</span></div>,
    on: {
      onMouseOver: (e: React.MouseEvent) => show(e.target as Element),
      onMouseLeave: hide,
      onFocus: (e: React.FocusEvent) => e.target.matches(':focus-visible') && show(e.target),
      onBlur: hide,
      onScroll: hide,
      onClick: hide,
      onKeyDown: (e: KeyboardEvent) => e.key === 'Escape' && hide(),
    },
  };
}
/** What an item needs in the rail, where its label isn't shown. */
const inRail = (open: boolean, text: string) => (open ? {} : { 'aria-label': text, 'data-tip': text });

function NavItem({ to, name, icon: Icon, open }: { to: string; name: string; icon: LucideIcon; open: boolean }) {
  return <NavLink to={to} end={to === '/'} {...inRail(open, name)}><Icon aria-hidden />{open && name}</NavLink>;
}

function StopAllButton({ open }: { open: boolean }) {
  const api = useApi();
  const [asking, setAsking] = useState(false);
  return (
    <>
      <Button kind="danger" className="stop" {...inRail(open, 'Stop all activity')} onClick={() => setAsking(true)}><Octagon aria-hidden />{open && 'Stop all activity'}</Button>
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

function UserMenu({ open, name, role, working }: { open: boolean; name: string; role: string; working: number }) {
  const api = useApi();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [place, setPlace] = useState<CSSProperties | null>(null);
  /** How many agents were working when the question was asked, so it doesn't change while they stop. */
  const [asking, setAsking] = useState(0);
  const initials = name.split(' ').map((w) => w[0]).join('').slice(0, 2);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const id = useId();
  const shown = place !== null;
  const close = () => setPlace(null);
  const closeAndReturn = () => { close(); button.current?.focus(); };
  const items = () => [...(menu.current?.querySelectorAll<HTMLElement>('[role=menuitem]') ?? [])];

  // The menu is fixed to the window, because the list it sits in scrolls and would cut it off.
  const show = () => {
    const box = button.current!.getBoundingClientRect();
    setPlace({ left: Math.max(12, Math.min(box.left, window.innerWidth - 256)), ...(box.top > 160 ? { bottom: window.innerHeight - box.top + 12 } : { top: box.bottom + 8 }) });
  };
  useEffect(() => {
    if (!shown) return;
    items()[0]?.focus({ preventScroll: true });
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (!menu.current?.contains(target) && !button.current?.contains(target)) close();
    };
    document.addEventListener('pointerdown', onDown);
    window.addEventListener('resize', close);
    window.addEventListener('scroll', close);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      window.removeEventListener('resize', close);
      window.removeEventListener('scroll', close);
    };
  }, [shown]);
  useEffect(close, [open]);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') closeAndReturn();
    if (e.key === 'Tab') close();
    const all = items();
    const at = all.indexOf(document.activeElement as HTMLElement);
    const next = { ArrowDown: (at + 1) % all.length, ArrowUp: (at - 1 + all.length) % all.length, Home: 0, End: all.length - 1 }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    all[next]?.focus();
  };

  const logOut = async () => {
    await api.logout();
    clearUserState();
    // Only the screen is kept. What was open on it belongs to this person.
    navigate('/login', { replace: true, state: { from: pathname } });
  };
  const choose = () => {
    closeAndReturn();
    if (working > 0) setAsking(working);
    else logOut().catch((e: unknown) => showToast(messageOf(e)));
  };
  return (
    <div className="who-line">
      <button type="button" ref={button} className="who" aria-haspopup="menu" aria-expanded={shown} aria-controls={shown ? id : undefined}
        {...(open ? {} : { 'aria-label': `${name}, ${role}, ${initials}`, 'data-tip': `${name}, ${role}` })} onClick={() => (shown ? close() : show())}>
        <span className="avatar" aria-hidden>{initials}</span>
        {open && <span style={{ minWidth: 0 }}><span className="block strong">{name}</span><span className="muted small">{role}</span></span>}
      </button>
      {place && (
        <div className="user-menu glass-raised" ref={menu} style={place} onKeyDown={onKeyDown}>
          <div className="user-menu-head"><p className="strong">{name}</p><p className="muted small">{role}</p></div>
          <div role="menu" id={id} aria-label="Your account">
            <button type="button" role="menuitem" tabIndex={-1} onClick={choose}><LogOut aria-hidden />Log out</button>
          </div>
        </div>
      )}
      {asking > 0 && (
        <Confirm title={`Log out while ${plural(asking, 'agent')} ${asking === 1 ? 'is' : 'are'} working?`} keep="Cancel" act="Log out" onClose={() => setAsking(0)} onConfirm={logOut}>
          <p>{asking === 1 ? 'It' : 'They'} will stop. Nothing is lost.</p>
        </Confirm>
      )}
    </div>
  );
}

export function Sidebar({ open, toggle }: { open: boolean; toggle: () => void }) {
  const session = useSession().data;
  const working = useChatRunning() + useAutomationsRunning();
  const { tip, on } = useTips(open);
  const Toggle = open ? PanelLeftClose : PanelLeftOpen;
  const label = open ? 'Hide sidebar' : 'Show sidebar';
  return (
    <div className="side glass-panel">
      <nav className="nav" aria-label="Main" {...on}>
        <div className="nav-head">
          {open && <div className="grow"><p className="brand">Orchestrator</p><p className="muted small workspace" title={session?.workspace}>{session?.workspace}</p></div>}
          <button type="button" className="btn btn-q btn-icon toggle" aria-label={label} title={open ? label : undefined} data-tip={open ? undefined : label} aria-expanded={open} aria-keyshortcuts="Control+B" onClick={toggle}><Toggle aria-hidden /></button>
        </div>
        {NAV.map((item) => <NavItem key={item.to} {...item} open={open} />)}
        <div className="nav-end">
          {working > 0 && <StopAllButton open={open} />}
          <NavItem to="/settings" name="Settings" icon={SlidersHorizontal} open={open} />
          {session && <UserMenu open={open} name={session.user.name} role={session.role} working={working} />}
        </div>
        {tip}
      </nav>
    </div>
  );
}
