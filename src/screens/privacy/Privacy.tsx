import { Download, RotateCw, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { useAction, useApi, useQuery, useSession } from '../../api/hooks';
import { messageOf } from '../../api/OrchestratorApi';
import type { AccessRule, PrivacyReport, Sensitivity } from '../../domain/types';
import { canAdminister, formatWhen, PERMISSION_WORDS, PERMISSIONS, plural } from '../../domain/words';
import { showToast } from '../../state/ui';
import { ActionError, Badge, Banner, Button, Checkbox, LoadError, Loading, Note, SkeletonRows, Switch, Tabs } from '../../ui/basics';
import { Page, StopAllButton } from '../../ui/Shell';

type Tab = 'activity' | 'access';

export function Privacy() {
  const [params, setParams] = useSearchParams();
  const [advanced, setAdvanced] = useState(false);
  const tab: Tab = params.get('tab') === 'access' ? 'access' : 'activity';
  return (
    <Page title="Privacy">
      <div className="cluster" style={{ minHeight: 44 }}><h1 className="grow">Privacy</h1>{tab === 'activity' && <Switch label="Advanced" on={advanced} onChange={setAdvanced} />}</div>
      <Tabs label="Privacy" value={tab} onChange={(t) => setParams(t === 'access' ? { tab: t } : {}, { replace: true })} tabs={[{ value: 'activity', label: 'Activity' }, { value: 'access', label: 'Access' }]}>
        {tab === 'activity' ? <Activity advanced={advanced} /> : <Access />}
      </Tabs>
    </Page>
  );
}

function Activity({ advanced }: { advanced: boolean }) {
  const api = useApi();
  const query = useQuery((a) => a.privacy());
  const [checked, setChecked] = useState<PrivacyReport>();
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState('');
  const save = useAction((a) => a.saveReport());
  const report = checked ?? query.data;
  if (!report) {
    return query.error ? <LoadError title="The history couldn’t be opened" error={query.error} retry={query.retry} /> : <><Loading text="Opening the history..." /><SkeletonRows /></>;
  }
  const verify = async () => {
    setChecking(true);
    setError('');
    try {
      setChecked(await api.privacy());
    } catch (e) {
      setError(messageOf(e));
    }
    setChecking(false);
  };
  const changed = report.activity.filter((e) => e.changedLater);
  return (
    <>
      <section className="card cluster" style={{ padding: 32, gap: '24px 32px', background: 'var(--green-soft)', borderColor: 'transparent' }}>
        <span className="ok-ink" style={{ display: 'grid', placeItems: 'center', width: 72, height: 72, borderRadius: '50%', background: 'var(--surface)' }}><ShieldCheck aria-hidden style={{ width: 38, height: 38 }} /></span>
        <div style={{ flex: '1 1 340px' }}>
          <h2 style={{ fontSize: 24, lineHeight: 1.3 }}>No network calls made by this app this week. {plural(report.blocked, 'attempt')} blocked.</h2>
          <p className="muted" style={{ marginTop: 4 }}>Orchestrator can only report its own activity. It can’t see other programs.</p>
        </div>
      </section>
      <section className="stack">
        <div className="cluster"><div className="grow"><h2>Activity history</h2><p className="muted">Who did what, and when. Verifying shows if anyone changed an entry later.</p></div>
          <Button kind="primary" disabled={checking} onClick={verify}>{checking ? 'Checking...' : checked ? <><RotateCw aria-hidden />Verify again</> : 'Verify'}</Button></div>
        {error && <Banner tone="bad" title="The history couldn’t be checked"><p>{error}</p></Banner>}
        {report.verify === 'tampered' ? (
          <Banner tone="bad" title="Tampering detected" actions={<Button busy={save.busy} onClick={async () => { if (await save.go()) showToast('Report saved in Documents.'); }}><Download aria-hidden />Save report</Button>}>
            <p>{changed.length === 1 ? `One entry from ${formatWhen(changed[0]!.at)} was` : `${changed.length} entries were`} changed after being recorded. Don’t delete anything. Save a report and give it to your administrator, Kavitha Raman.</p>
            <ActionError error={save.error} />
          </Banner>
        ) : checked && <Banner tone="ok" title="History is complete"><p>Every entry is in order and unchanged since it was recorded. Checked just now.</p></Banner>}
        <ul className="card list clip">
          {report.activity.map((e) => (
            <li className="row" key={e.id} style={e.changedLater ? { background: 'var(--red-soft)' } : undefined}>
              <span className="muted" style={{ width: 140 }}>{formatWhen(e.at)}</span>
              <span className="strong" style={{ width: 150 }}>{e.who}</span>
              <span style={{ flex: '1 1 220px' }}>{e.what}</span>
              {e.changedLater && <Badge tone="bad">Changed later</Badge>}
              <span className="mono muted"><span className="sr">Fingerprint </span>{advanced ? e.fingerprint : e.fingerprint.slice(0, 9)}</span>
            </li>
          ))}
          {report.activity.length === 0 && <li className="row muted">Nothing has been recorded yet.</li>}
        </ul>
      </section>
    </>
  );
}

function Access() {
  const rules = useQuery((a) => a.access());
  const session = useSession().data;
  const update = useAction((a, rule: AccessRule) => a.updateAccess(rule));
  if (!rules.data) return rules.error ? <LoadError title="The access list couldn’t be opened" error={rules.error} retry={rules.retry} /> : <Loading text="Opening the access list..." />;
  const editable = !!session && canAdminister(session.role);
  const change = async (rule: AccessRule) => {
    if (await update.go(rule)) showToast(`Access for ${rule.kind === 'folder' ? rule.folder : rule.app} is changed.`);
  };
  const locked = !editable || update.busy;
  return (
    <>
      {session && !editable && <Note>Only administrators can change this. You can see what agents here are allowed to open.</Note>}
      <ActionError error={update.error} />
      <section className="stack">
        <div><h2>Folders</h2><p className="muted">Agents can only open these folders, and only in the ways ticked here.</p></div>
        <ul className="card list">
          {rules.data.map((r) => r.kind === 'folder' && (
            <li key={r.id} style={{ padding: '12px 16px' }}>
              <div className="cluster">
                <h3 className="grow">{r.folder}<span className="muted small block" style={{ fontWeight: 400 }}>{r.files} files</span></h3>
                {editable ? (
                  <select className="field" style={{ width: 170 }} aria-label={`Sensitivity of ${r.folder}`} value={r.sensitivity} disabled={locked} onChange={(e) => void change({ ...r, sensitivity: e.target.value as Sensitivity })}>
                    <option>Normal</option><option>Confidential</option>
                  </select>
                ) : <Badge tone={r.sensitivity === 'Confidential' ? 'warn' : 'neutral'}>{r.sensitivity}</Badge>}
              </div>
              {editable ? (
                <fieldset className="perms" style={{ padding: 0 }}>
                  <legend className="sr">What agents may do in {r.folder}</legend>
                  {PERMISSIONS.map((p) => <Checkbox key={p} label={PERMISSION_WORDS[p]} checked={r.can.includes(p)} disabled={locked} onChange={(on) => void change({ ...r, can: PERMISSIONS.filter((x) => (x === p ? on : r.can.includes(x))) })} />)}
                </fieldset>
              ) : <p>{r.can.map((p) => PERMISSION_WORDS[p]).join(', ') || 'Nothing allowed'}</p>}
            </li>
          ))}
        </ul>
      </section>
      <section className="stack">
        <div><h2>Apps</h2><p className="muted">Agents can only use the apps that are allowed. None of them can go online.</p></div>
        <ul className="card list">
          {rules.data.map((r) => r.kind === 'app' && (
            <li className="row" key={r.id} style={{ minHeight: 64 }}>
              <span className="grow"><span className="strong block">{r.app}</span><span className="muted small">{r.use}</span></span>
              <Badge tone={r.allowed ? 'ok' : 'neutral'}>{r.allowed ? 'Allowed' : 'Not allowed'}</Badge>
              {editable && <Switch hideLabel label={`Allow ${r.app}`} on={r.allowed} disabled={update.busy} onChange={(allowed) => void change({ ...r, allowed })} />}
            </li>
          ))}
        </ul>
      </section>
      <section className="card pad cluster"><div className="grow" style={{ minWidth: 260 }}><h2>Stop everything</h2><p className="muted">Stops every agent working on this computer straight away. Your files stay as they are.</p></div><StopAllButton /></section>
    </>
  );
}
