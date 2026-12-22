import { AlertTriangle, ChevronDown, Download, ScrollText, ShieldCheck } from 'lucide-react';
import { useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useAction, useApi, useQuery, useSession } from '../../api/hooks';
import { messageOf } from '../../api/OrchestratorApi';
import { AUDIT_TYPES, type AuditFilter, type AuditReport, type Entry } from '../../domain/types';
import { canReadLogs, formatWhen, plural } from '../../domain/words';
import { showToast } from '../../state/ui';
import { ActionError, Badge, Button, EmptyState, LoadError, SelectField, SkeletonRows, StatusBadge, Switch, Tabs, TextField } from '../../ui/basics';
import { PersonAvatar } from '../../ui/Avatar';
import { download } from '../../ui/files';
import { Page } from '../../ui/Shell';
import { TechnicalLogs } from './TechnicalLogs';

type Tab = 'history' | 'logs';
export function AuditLog() {
  const [params, setParams] = useSearchParams();
  const role = useSession().data?.role;
  const [advanced, setAdvanced] = useState(false);
  // For everyone else there is only the history, so there is nothing to switch between.
  const maySeeLogs = !!role && canReadLogs(role);
  const tab: Tab = maySeeLogs && params.get('tab') === 'logs' ? 'logs' : 'history';
  return (
    <Page title="Audit log">
      <div className="cluster" style={{ minHeight: 44 }}><h1 className="grow">Audit log</h1>{tab === 'history' && <Switch label="Advanced" on={advanced} onChange={setAdvanced} />}</div>
      {!maySeeLogs ? <History advanced={advanced} /> : (
        <Tabs<Tab> label="Audit log" value={tab} onChange={(t) => setParams(t === 'logs' ? { tab: t } : {}, { replace: true })} tabs={[{ value: 'history', label: 'History' }, { value: 'logs', label: 'Technical logs' }]}>
          {tab === 'logs' ? <TechnicalLogs /> : <History advanced={advanced} />}
        </Tabs>
      )}
    </Page>
  );
}

/** The record that can't be changed without it showing. */
function History({ advanced }: { advanced: boolean }) {
  const api = useApi();
  const [params, setParams] = useSearchParams();
  const [checked, setChecked] = useState(false);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState('');
  const get = (key: string) => params.get(key) || undefined;
  const filter: AuditFilter = { type: AUDIT_TYPES.find((t) => t === get('type')), from: get('from'), to: get('to'), who: get('who') };
  const filtered = Object.values(filter).some(Boolean);
  const query = useQuery((a) => a.audit(filter), JSON.stringify(filter));
  // Keep the last answer on screen while a new filter is applied.
  const last = useRef<AuditReport>();
  if (query.data) last.current = query.data;
  const report = query.data ?? last.current;

  const everyone = useQuery((a) => a.settings()).data?.people ?? [];
  const people = everyone.map((p) => p.name);
  const save = useAction((a) => a.saveReport(filter).then((file) => { download(file); showToast(`${file.name} is saved in your downloads.`); }));
  const change = (key: keyof AuditFilter, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };
  const verify = async () => {
    setChecking(true);
    setChecked(false);
    setError('');
    try {
      await api.audit(filter);
      setChecked(true);
      query.retry();
    } catch (e) {
      setError(messageOf(e));
    }
    setChecking(false);
  };
  const saveButton = <Button busy={save.busy} onClick={() => save.go()}><Download aria-hidden />Save report</Button>;

  return (
    <>
      {query.error ? <LoadError title="The history couldn’t be opened" error={query.error} retry={query.retry} />
        : !report ? <><p role="status" className="muted">Opening the history...</p><SkeletonRows /></>
        : (
          <>
            <Status report={report} checked={checked} checking={checking} onVerify={verify} saveButton={saveButton} />
            <ActionError error={error ? new Error(error) : save.error} />
            <p className="muted">No network calls made by this app this week. {plural(report.blocked, 'attempt')} blocked. Orchestrator can only report its own activity.</p>
            <div className="filters" role="group" aria-label="Filters">
              <SelectField label="Type" value={filter.type ?? ''} onChange={(v) => change('type', v)} options={[{ value: '', label: 'All' }, ...AUDIT_TYPES.map((t) => ({ value: t, label: t }))]} />
              <TextField label="From" type="date" value={filter.from ?? ''} max={filter.to} onChange={(e) => change('from', e.target.value)} />
              <TextField label="To" type="date" value={filter.to ?? ''} min={filter.from} onChange={(e) => change('to', e.target.value)} />
              <SelectField label="Person" value={filter.who ?? ''} onChange={(v) => change('who', v)} options={[{ value: '', label: 'Everyone' }, ...people.map((p) => ({ value: p, label: p })), { value: 'Orchestrator', label: 'Orchestrator' }]} />
              {report.verify === 'complete' && <div className="push">{saveButton}</div>}
            </div>
            <p className="sr" role="status">{query.data && `${report.entries.length} ${report.entries.length === 1 ? 'entry' : 'entries'} shown`}</p>
            {report.entries.length > 0 ? <ul className="glass-flat list" aria-label="History">{report.entries.map((e) => <EntryRow key={e.id} entry={e} advanced={advanced} avatar={everyone.find((p) => p.id === e.whoId)?.avatar} />)}</ul>
              : filtered ? <EmptyState icon={ScrollText} action={<Button onClick={() => setParams({}, { replace: true })}>Show everything</Button>}>Nothing in the history matches these filters.</EmptyState>
              : <EmptyState icon={ScrollText} action={<Button onClick={verify}>Check again</Button>}>Nothing has been recorded yet.</EmptyState>}
          </>
        )}
    </>
  );
}

function Status({ report, checked, checking, onVerify, saveButton }: { report: AuditReport; checked: boolean; checking: boolean; onVerify: () => void; saveButton: React.ReactNode }) {
  const tampered = report.verify === 'tampered';
  const Icon = tampered ? AlertTriangle : ShieldCheck;
  return (
    <section className={`msg ${tampered ? 'bad' : 'ok'}`} style={{ alignItems: 'center', flexWrap: 'wrap' }} aria-labelledby="history">
      <Icon aria-hidden />
      <div className="grow" role={tampered ? 'alert' : 'status'} style={{ minWidth: 260 }}>
        <h2 id="history" style={{ fontSize: 18 }}>{tampered ? 'Tampering detected' : 'History is complete'}</h2>
        <p>{tampered ? 'An entry was changed after it was recorded. Don’t delete anything. Save a report and give it to your administrator.' : 'Every entry is in order and unchanged since it was recorded.'}{checked && ' Checked just now.'}</p>
      </div>
      {tampered && saveButton}
      <Button kind={tampered ? 'default' : 'primary'} disabled={checking} onClick={onVerify}>{checking ? 'Checking...' : 'Verify'}</Button>
    </section>
  );
}

function EntryRow({ entry: e, advanced, avatar }: { entry: Entry; advanced: boolean; avatar?: string }) {
  const [open, setOpen] = useState(false);
  const panel = `entry-${e.id}`;
  return (
    <li style={e.changedLater ? { background: 'var(--red-soft)' } : undefined}>
      <button type="button" className="expand" aria-expanded={open} aria-controls={open ? panel : undefined} onClick={() => setOpen(!open)}>
        <span className="muted when">{formatWhen(e.at)}</span>
        <span className="strong entry-who"><PersonAvatar small name={e.who} avatar={avatar} />{e.who}</span>
        <span className="grow" style={{ flexBasis: 200 }}>{e.what}</span>
        {advanced && <span className="mono muted"><span className="sr">Fingerprint </span>{e.fingerprint.slice(0, 9)}</span>}
        {e.changedLater ? <Badge tone="bad">Changed later</Badge> : <StatusBadge status={e.result} />}
        <ChevronDown aria-hidden className="muted" />
      </button>
      {open && (
        <dl className="facts" id={panel} style={{ padding: '4px 24px 20px 168px' }}>
          <dt className="muted">Type</dt><dd>{e.type}</dd>
          {e.detail && <><dt className="muted">Details</dt><dd>{e.detail}</dd></>}
          {e.changedLater && <><dt className="muted">Problem</dt><dd>This entry was changed after it was recorded.</dd></>}
          {advanced && <><dt className="muted">Full fingerprint</dt><dd className="mono">{e.fingerprint}</dd></>}
        </dl>
      )}
    </li>
  );
}
