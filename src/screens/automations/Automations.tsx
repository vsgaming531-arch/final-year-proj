import { CalendarClock, ChevronDown, Pencil, Play, Plus, RefreshCw, RotateCw, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { refreshAll, useAction, useApi, useQuery } from '../../api/hooks';
import { formatSchedule } from '../../domain/schedule';
import type { Automation } from '../../domain/types';
import { formatSeconds, formatWhen, listPermissions, whenInSentence } from '../../domain/words';
import { runNow, useAutomationRuns } from '../../state/automations';
import { showToast } from '../../state/ui';
import { ActionError, Badge, Banner, Button, EmptyState, IconButton, LinkButton, LoadError, Loading, SelectField, SkeletonRows, StatTile, StatusBadge, Switch } from '../../ui/basics';
import { Confirm } from '../../ui/overlays';
import { Page } from '../../ui/Shell';
import { AutomationDialog } from './AutomationDialog';

const noComma = (when: string) => when.replace(',', '');
/** The schedule inside a sentence: "every day at 07:30". Names of days keep their capital. */
const inSentence = (when: Automation['when']) => formatSchedule(when).replace(/^[EWO]/, (c) => c.toLowerCase());

export function Automations() {
  const automations = useQuery((api) => api.listAutomations());
  const scheduler = useQuery((api) => api.scheduler());
  const [params, setParams] = useSearchParams();
  const [agent, setAgent] = useState('');
  const [failingOnly, setFailingOnly] = useState(false);
  const [editing, setEditing] = useState<Automation | 'new' | null>(null);
  const open = params.get('open');
  const setOpen = (id: string | null) => setParams(id ? { open: id } : {}, { replace: true });

  // Another screen can link to one automation.
  const loaded = !!automations.data;
  useEffect(() => {
    if (loaded && open) document.getElementById(`automation-${open}`)?.scrollIntoView?.({ block: 'nearest' });
  }, [loaded, open]);

  const list = automations.data ?? [];
  const on = scheduler.data?.on ?? true;
  const failing = list.filter((a) => a.last?.result === 'Failed');
  const next = list.filter((a) => a.nextAt).sort((a, b) => a.nextAt!.localeCompare(b.nextAt!))[0];
  const turnedOn = list.filter((a) => a.state === 'on').length;
  const agents = [...new Set(list.map((a) => a.agent))];
  const shown = list.filter((a) => (!agent || a.agent === agent) && (!failingOnly || a.last?.result === 'Failed'));
  const toggle = useAction((api, value: boolean) => api.setScheduler(value));

  return (
    <Page title="Automations">
      <div className="cluster">
        <div className="grow">
          <h1>Automations</h1>
          <p className="muted" style={{ marginTop: 4 }}>{!automations.data ? 'Daily routines and scheduled work.' : next ? `Next up: ${next.name}, ${noComma(whenInSentence(next.nextAt!))}. ${turnedOn} on.` : `Nothing is coming up. ${turnedOn} on.`}</p>
        </div>
        <IconButton label="Refresh" onClick={refreshAll}><RefreshCw aria-hidden /></IconButton>
        {list.length > 0 && <Button kind="primary" onClick={() => setEditing('new')}><Plus aria-hidden />New automation</Button>}
      </div>
      {automations.error ? <LoadError title="Your automations couldn’t be opened" error={automations.error} retry={automations.retry} />
        : !automations.data ? <><p role="status" className="muted">Opening your automations...</p><SkeletonRows /></>
        : list.length === 0 ? <EmptyState icon={CalendarClock} action={<Button kind="primary" onClick={() => setEditing('new')}><Plus aria-hidden />New automation</Button>}>No automations yet. Add a daily routine and Orchestrator runs it for you.</EmptyState>
        : (
          <>
            <div className="glass-flat ledger strip">
              <div className="tile">
                <span className="muted">Scheduler</span>
                <span className="cluster" style={{ alignSelf: 'stretch', justifyContent: 'space-between', margin: '-8px 0' }}>
                  <span className="tile-value">{on ? 'On' : 'Off'}</span>
                  <Switch hideLabel label="Scheduler" on={on} disabled={toggle.busy || !scheduler.data} onChange={async (value) => {
                    if (await toggle.go(value)) showToast(value ? 'The scheduler is on. Automations run at their set times.' : 'Every automation is paused until you turn the scheduler on.');
                  }} />
                </span>
              </div>
              <StatTile label="Running now" value={list.filter((a) => a.running).length} />
              <StatTile label="Failing" value={failing.length} tone={failing.length ? 'bad' : undefined} pressed={failingOnly} onClick={() => setFailingOnly(!failingOnly)} />
              <StatTile label="Paused or off" value={on ? list.length - turnedOn : list.length} />
            </div>
            <ActionError error={toggle.error} />
            {next ? (
              <section className="glass-flat pad cluster" aria-labelledby="next-run">
                <CalendarClock aria-hidden className="accent-ink" />
                <div className="grow"><h2 id="next-run" className="muted" style={{ fontSize: 15, fontWeight: 400 }}>Next run</h2><p className="strong" style={{ fontSize: 18 }}>{next.name}</p><p className="muted">{noComma(formatWhen(next.nextAt!))}, {inSentence(next.when)}</p></div>
                <Button onClick={() => { setAgent(''); setFailingOnly(false); setOpen(next.id); }}>See runs</Button>
              </section>
            ) : !on && <Banner tone="warn" title="The scheduler is off" alert={false}><p>Nothing runs on its own until you turn it on. You can still use Run now.</p></Banner>}
            <section className="stack g16" aria-labelledby="all-automations">
              <div className="filters">
                <h2 id="all-automations" className="grow" style={{ lineHeight: '44px' }}>All automations</h2>
                {(failingOnly || agent) && <Button kind="quiet" onClick={() => { setFailingOnly(false); setAgent(''); }}>{failingOnly ? 'Showing failing only. Show all' : 'Show all'}</Button>}
                <SelectField label="Agent" value={agent} onChange={setAgent} options={[{ value: '', label: 'All agents' }, ...agents.map((a) => ({ value: a, label: a }))]} />
              </div>
              {shown.length === 0 ? <EmptyState icon={CalendarClock} action={<Button onClick={() => { setFailingOnly(false); setAgent(''); }}>Show all</Button>}>{failingOnly ? 'Nothing is failing.' : 'This agent has no automations.'}</EmptyState> : (
                <ul className="glass-flat list" aria-label="Automations">
                  {shown.map((a) => <AutomationRow key={a.id} automation={a} open={open === a.id} onToggle={() => setOpen(open === a.id ? null : a.id)} onEdit={() => setEditing(a)} />)}
                </ul>
              )}
            </section>
          </>
        )}
      {editing && <AutomationDialog key={editing === 'new' ? 'new' : `${editing.id}-${editing.rev}`} onReload={setEditing} automation={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} onSaved={(id) => { setEditing(null); setAgent(''); setFailingOnly(false); setOpen(id); }} />}
    </Page>
  );
}

function AutomationRow({ automation: a, open, onToggle, onEdit }: { automation: Automation; open: boolean; onToggle: () => void; onEdit: () => void }) {
  const panel = `automation-${a.id}-details`;
  return (
    <li id={`automation-${a.id}`}>
      <h3 style={{ fontWeight: 400, fontSize: 15 }}>
        <button type="button" className="expand" aria-expanded={open} aria-controls={open ? panel : undefined} onClick={onToggle}>
          <span className="initial" aria-hidden>{a.name.charAt(0).toUpperCase()}</span>
          <span className="grow"><span className="strong block">{a.name}</span><span className="muted small">{a.agent}, {inSentence(a.when)}</span></span>
          <span className="muted when">{a.state === 'paused' ? 'Paused' : a.nextAt ? noComma(formatWhen(a.nextAt)) : 'Scheduler off'}</span>
          <span style={{ width: 96 }}>{a.running ? <Badge>Working</Badge> : a.last ? <StatusBadge status={a.last.result} /> : <Badge>Never run</Badge>}</span>
          <ChevronDown aria-hidden className="muted" />
        </button>
      </h3>
      {open && <Details id={panel} automation={a} onEdit={onEdit} />}
    </li>
  );
}

function Details({ id, automation: a, onEdit }: { id: string; automation: Automation; onEdit: () => void }) {
  const api = useApi();
  const runs = useQuery((x) => x.listAutomationRuns(a.id), a.id);
  const step = useAutomationRuns((s) => s.running[a.id]);
  const runError = useAutomationRuns((s) => s.errors[a.id]);
  const [deleting, setDeleting] = useState(false);
  const setState = useAction((x, state: 'on' | 'paused') => x.setAutomationState(a.id, state));
  const busy = !!step || a.running;
  const start = async () => {
    const ended = await runNow(api, a.id);
    if (ended === 'done') showToast(`${a.name} is done.`);
  };
  const failed = a.last?.result === 'Failed' && !busy;
  return (
    <div id={id} className="expanded">
      <p>{a.task}</p>
      {failed && (
        <Banner tone="bad" heading="h4" title="The last run failed" alert={false} actions={<Button onClick={start}><RotateCw aria-hidden />Try again</Button>}><p>{a.last?.reason}</p></Banner>
      )}
      <section className="stack g4">
        <h4>Folders it uses</h4>
        <ul>{a.folders.map((f) => <li key={f.folder}>{f.folder}: <span className="muted">{listPermissions(f.can)}</span></li>)}{a.folders.length === 0 && <li className="muted">No folders.</li>}</ul>
      </section>
      <section className="stack g4">
        <h4>Last runs</h4>
        {!runs.data ? (runs.error ? <LoadError part title="The runs couldn’t be opened" error={runs.error} retry={runs.retry} /> : <Loading text="Opening the last runs..." />)
          : runs.data.length === 0 ? <p className="muted">It hasn’t run yet.</p> : (
            <ul className="list">
              {runs.data.map((r) => (
                <li className="row" key={r.id} style={{ padding: '4px 0' }}>
                  <span className="grow">{formatWhen(r.at)}{r.reason && <span className="muted small block">{r.reason}</span>}</span>
                  <span className="muted num" style={{ width: 72 }}>{r.result === 'Working' ? '' : formatSeconds(r.seconds)}</span>
                  <span style={{ width: 88 }}><StatusBadge status={r.result} /></span>
                  <LinkButton kind="quiet" to={`/chat?session=${r.sessionId}`} aria-label={`Open the run from ${whenInSentence(r.at)}`}>Open</LinkButton>
                </li>
              ))}
            </ul>
          )}
      </section>
      <ActionError error={setState.error ?? (runError && new Error(runError))} />
      <div className="cluster">
        <Button disabled={busy} onClick={start}><Play aria-hidden />{busy ? 'Running...' : 'Run now'}</Button>
        <Button disabled={setState.busy} onClick={async () => {
          const to = a.state === 'on' ? 'paused' : 'on';
          if (await setState.go(to)) showToast(to === 'on' ? `${a.name} runs at its set times again.` : `${a.name} is paused.`);
        }}>{a.state === 'on' ? 'Pause' : 'Resume'}</Button>
        <Button onClick={onEdit}><Pencil aria-hidden />Edit</Button>
        <Button kind="danger" disabled={busy} onClick={() => setDeleting(true)}><Trash2 aria-hidden />Delete</Button>
        <p role="status" className="muted">{step && `${step}...`}</p>
      </div>
      {deleting && (
        <Confirm danger title={`Delete ${a.name}?`} keep="Keep it" act="Delete this automation" onClose={() => setDeleting(false)} onConfirm={async () => {
          await api.deleteAutomation(a.id);
          refreshAll();
          showToast(`${a.name} is deleted.`);
        }}><p>It stops running for everyone. Its past runs stay in Sessions. This can’t be undone.</p></Confirm>
      )}
    </div>
  );
}
