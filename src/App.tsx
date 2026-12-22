import { lazy, Suspense, useEffect, useState } from 'react';
import { Navigate, Route, Routes } from 'react-router';
import { Agents } from './screens/agents/Agents';
import { AuditLog } from './screens/audit/AuditLog';
import { Automations } from './screens/automations/Automations';
import { Chat } from './screens/chat/Chat';
import { CreateAgent } from './screens/create-agent/CreateAgent';
import { Documents } from './screens/documents/Documents';
import { Home } from './screens/home/Home';
import { Login } from './screens/login/Login';
import { ReviewAgent } from './screens/review/ReviewAgent';
import { Sessions } from './screens/sessions/Sessions';
import { Settings } from './screens/settings/Settings';
import { Welcome } from './screens/welcome/Welcome';
import { useFullScreenKeys } from './state/fullscreen';
import { usePreferences } from './state/ui';
import { LinkButton } from './ui/basics';
import { Page, Shell } from './ui/Shell';

// Left out of the packaged app: the condition is replaced with `false` in a build.
const Dev = import.meta.env.DEV ? lazy(() => import('./screens/dev/Dev')) : null;

function useTheme() {
  const { theme, reduceMotion, reduceTransparency } = usePreferences();
  const [systemDark, setSystemDark] = useState(() => window.matchMedia('(prefers-color-scheme: dark)').matches);
  useEffect(() => {
    const query = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => setSystemDark(query.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);
  useEffect(() => {
    document.documentElement.dataset.theme = theme === 'system' ? (systemDark ? 'dark' : 'light') : theme;
    document.documentElement.classList.toggle('calm', reduceMotion);
    document.documentElement.classList.toggle('solid', reduceTransparency);
  }, [theme, systemDark, reduceMotion, reduceTransparency]);
}

function NotFound() {
  return (
    <Page title="Screen not found">
      <h1>This screen doesn’t exist</h1>
      <p>Nothing was lost. Go back to Home and carry on from there.</p>
      <LinkButton kind="primary" className="start" to="/">Go to Home</LinkButton>
    </Page>
  );
}

export function App() {
  useTheme();
  useFullScreenKeys();
  return (
    <>
      <div className="orc-backdrop" aria-hidden />
      <Routes>
        <Route path="/welcome" element={<Welcome />} />
        <Route path="/login" element={<Login />} />
        {Dev && <Route path="/dev" element={<Suspense><Dev /></Suspense>} />}
        <Route element={<Shell />}>
          <Route path="/" element={<Home />} />
          <Route path="/chat" element={<Chat />} />
          <Route path="/documents" element={<Documents />} />
          <Route path="/agents" element={<Agents />} />
          <Route path="/agents/new" element={<CreateAgent />} />
          <Route path="/agents/:id/review" element={<ReviewAgent />} />
          <Route path="/automations" element={<Automations />} />
          <Route path="/sessions" element={<Sessions />} />
          <Route path="/audit" element={<AuditLog />} />
          <Route path="/privacy" element={<Navigate to="/audit" replace />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    </>
  );
}
