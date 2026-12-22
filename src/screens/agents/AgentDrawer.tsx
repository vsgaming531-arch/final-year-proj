import { Play, Undo2 } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { refreshAll, useAction, useApi, useSession } from '../../api/hooks';
import type { Agent, Schedule } from '../../domain/types';
import { canApprove, formatDay, formatSchedule, formatWhen, PERMISSION_WORDS } from '../../domain/words';
import { startRun } from '../../state/chat';
import { showToast } from '../../state/ui';
import { ActionError, Badge, Banner, Button, LinkButton, NoLine, SelectField, StatusBadge, TextField, YesLine } from '../../ui/basics';
import { Confirm, Dialog, Drawer } from '../../ui/overlays';

export function AgentDrawer({ agent: a, onClose }: { agent: Agent; onClose: () => void }) {
  const api = useApi();
  const navigate = useNavigate();
  const session = useSession().data;
  const [target, setTarget] = useState<number | null>(null);
  const [scheduling, setScheduling] = useState(false);
  const mine = session?.user.id === a.owner.id;
  const has = (p: string) => a.access.some((f) => (f.can as string[]).includes(p));
  const canSchedule = !has('run') && !has('system');
  const approver = !!session && canApprove(session.role) && !mine;

  const goBack = async (version: number) => {
    const from = a.version;
    await api.rollBack(a.id, version);
    refreshAll();
    showToast(`Everyone now uses version ${version} of ${a.name}.`, () => {
      api.rollBack(a.id, from).then(
        () => { refreshAll(); showToast(`Version ${from} of ${a.name} is back in use.`); },
        () => showToast(`Version ${from} couldn’t be brought back. Version ${version} is still in use.`),
      );
    });
  };

  return (
    <Drawer title={a.name} badge={<StatusBadge status={a.status} />} onClose={onClose}>
      <p>{a.job}</p>
      {a.status === 'Suspended' && <Banner tone="bad" title="Needs approval again"><p>An update changes what this agent can access, so it is stopped until someone approves it.</p></Banner>}
      {a.changeRequest && <Banner tone="warn" title={`${a.changeRequest.by} asked for changes`} alert={false}><p>{a.changeRequest.note}</p></Banner>}
      <section>
        <h3>What it can access</h3>
        <ul className="stack g8" style={{ marginTop: 8 }}>
          {a.access.map((f) => <YesLine key={f.folder}><b>{f.folder}</b><span className="block">{f.can.map((p) => PERMISSION_WORDS[p]).join(', ')}</span></YesLine>)}
          {a.access.length === 0 && <li className="muted">No folders.</li>}
          {!has('change') && <NoLine>Can’t change files</NoLine>}
          <NoLine>Can’t go online</NoLine>
        </ul>
      </section>
      <section><h3>Approved by</h3><p style={{ marginTop: 4 }}>{a.approval ? `${a.approval.by}. ${formatWhen(a.approval.at)}` : 'Not approved yet'}</p></section>
      {a.version > 0 && (
        <section>
          <h3>Runs automatically</h3>
          <div className="cluster" style={{ justifyContent: 'space-between' }}>
            <p>{formatSchedule(a.schedule)}</p>
            {canSchedule && <button type="button" className="link-btn" aria-label="Edit when it runs" onClick={() => setScheduling(true)}>Edit</button>}
          </div>
          {!canSchedule && <p className="muted small">Only agents that look at or change files can run automatically. This one can {has('run') ? 'run programs' : 'change system settings'}, so someone has to start it.</p>}
        </section>
      )}
      {a.suggestion && <Suggestion agent={a} />}
      <section>
        <h3>Version history</h3>
        {a.versions.length === 0 ? <p style={{ marginTop: 4 }}>No live version yet.</p> : (
          <ul className="card list" style={{ marginTop: 8 }}>
            {a.versions.map((v) => (
              <li className="row" key={v.version} style={{ flexWrap: 'wrap' }}>
                <span className="grow" style={{ minWidth: 140 }}><b>Version {v.version}</b><span className="muted small block">{formatDay(v.at)}. {v.note}</span></span>
                {v.version === a.version ? <Badge tone={a.status === 'Live' ? 'ok' : 'neutral'}>{a.status === 'Live' ? 'In use' : 'Last used'}</Badge>
                  : a.status === 'Live' && <Button aria-label={`${v.version < a.version ? 'Go back to this version' : 'Use this version'}, version ${v.version}`} onClick={() => setTarget(v.version)}><Undo2 aria-hidden />{v.version < a.version ? 'Go back to this version' : 'Use this version'}</Button>}
              </li>
            ))}
          </ul>
        )}
      </section>
      <div className="stack" style={{ marginTop: 'auto' }}>
        {a.status === 'Live' && <Button kind="primary" onClick={() => { void startRun(api, { text: `Run ${a.name}.`, agentId: a.id }, 'new'); navigate('/chat'); }}><Play aria-hidden />Run {a.name}</Button>}
        {(a.status === 'Draft' || (a.changeRequest && a.status === 'Suspended')) && mine && <LinkButton kind="primary" to={`/agents/new?draft=${a.id}`}>Continue with the draft</LinkButton>}
        {a.hasReview && <LinkButton kind={approver ? 'primary' : 'default'} to={`/agents/${a.id}/review`}>{approver ? 'Review this agent' : 'See the review'}</LinkButton>}
      </div>

      {target !== null && (
        <Confirm title={target < a.version ? `Go back to version ${target} of ${a.name}?` : `Use version ${target} of ${a.name}?`} keep={`Keep version ${a.version}`} act={target < a.version ? `Go back to version ${target}` : `Use version ${target}`} onClose={() => setTarget(null)} onConfirm={() => goBack(target)}>
          <p>Version {a.version} stops running.</p>
          <p style={{ marginTop: 8 }}>Everyone in Pump House Maintenance will use version {target} straight away. Version {a.version} stays in the history, so you can switch back.</p>
        </Confirm>
      )}
      {scheduling && <ScheduleDialog agent={a} onClose={() => setScheduling(false)} />}
    </Drawer>
  );
}

function ScheduleDialog({ agent, onClose }: { agent: Agent; onClose: () => void }) {
  const [days, setDays] = useState<'never' | Schedule['days']>(agent.schedule?.days ?? 'never');
  const [time, setTime] = useState(agent.schedule?.time ?? '07:30');
  const save = useAction((api) => api.setSchedule(agent.id, days === 'never' ? null : { days, time }));
  const submit = async () => {
    if (!(await save.go())) return;
    showToast(days === 'never' ? `${agent.name} no longer runs automatically.` : `${agent.name} runs every ${days} at ${time}.`);
    onClose();
  };
  return (
    <Dialog title={`When should ${agent.name} run?`} onClose={onClose} onSubmit={submit} actions={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" type="submit" busy={save.busy} disabled={days !== 'never' && !time}>Save the times</Button></>}>
      <SelectField label="Runs automatically" value={days} onChange={(v) => setDays(v as typeof days)} options={[{ value: 'never', label: 'Not scheduled' }, { value: 'weekday', label: 'Every weekday' }, { value: 'day', label: 'Every day' }]} />
      {days !== 'never' && <TextField label="Time" type="time" value={time} onChange={(e) => setTime(e.target.value)} help="This computer has to be on at that time." />}
      <ActionError error={save.error} />
    </Dialog>
  );
}

function Suggestion({ agent }: { agent: Agent }) {
  const navigate = useNavigate();
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const api = useApi();
  const draft = async () => {
    setBusy(true);
    try {
      const made = await api.createDraft({ description: agent.suggestion!, access: agent.access, basedOn: agent.id });
      refreshAll();
      navigate(`/agents/new?draft=${made.id}`);
    } catch (e) {
      setError(e);
      setBusy(false);
    }
  };
  return (
    <section className="card stack" style={{ padding: 20 }}>
      <div className="cluster"><h3 className="grow">Suggestion</h3><Badge>Draft</Badge></div>
      <p>{agent.suggestion}</p>
      <p className="muted small">This changes the instructions only. What {agent.name} is allowed to do stays the same, and it goes through the normal review.</p>
      <ActionError error={error} />
      <Button className="start" busy={busy} onClick={draft}>Look at the draft</Button>
    </section>
  );
}
