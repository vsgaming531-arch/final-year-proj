import { ChevronRight, Search } from 'lucide-react';
import { useId, useState } from 'react';
import { Link } from 'react-router';
import { findSettings, PAGES, type PageId } from './pages';

/** The menu beside the pages. Typing in the search shows single settings instead. */
export function Menu({ page, admin }: { page: PageId; admin: boolean }) {
  const [text, setText] = useState('');
  const id = useId();
  const found = findSettings(text, admin);
  return (
    <div className="set-menu">
      <h1>Settings</h1>
      <label className="sr" htmlFor={id}>Search settings</label>
      <div className="find glass-flat">
        <Search aria-hidden />
        <input id={id} className="field" type="search" autoComplete="off" placeholder="Search settings" value={text} onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setText('');
          }} />
      </div>
      <p className="sr" role="status">{text.trim() && (found.length ? `${found.length} found` : 'Nothing found')}</p>
      <nav aria-label="Settings">
        {text.trim() ? (
          found.length ? (
            <ul>{found.map((f) => (
              <li key={f.name}><Link to={`/settings?show=${f.at}`} onClick={() => setText('')}><span className="grow">{f.name}<span className="muted small block">{PAGES.find((p) => p.id === f.page)!.name}</span></span><ChevronRight aria-hidden className="muted" /></Link></li>
            ))}</ul>
          ) : <p className="muted" style={{ padding: '4px 12px', overflowWrap: 'anywhere' }}>Nothing found for “{text.trim()}”.</p>
        ) : (
          <ul>{PAGES.map(({ id: to, name, icon: Icon, ...p }) => (
            <li key={to} className={'gap' in p ? 'gap' : undefined}><Link to={`/settings?page=${to}`} aria-current={to === page ? 'page' : undefined}><Icon aria-hidden /><span>{name}</span></Link></li>
          ))}</ul>
        )}
      </nav>
    </div>
  );
}
