import { RotateCw, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { refreshAll, useAction, useApi, useQuery, useSession } from '../../api/hooks';
import { messageOf } from '../../api/OrchestratorApi';
import type { Skill, TestResult } from '../../domain/types';
import { canApprove, formatDay, permissionIn } from '../../domain/words';
import { showToast } from '../../state/ui';
import { ActionError, Badge, Banner, Button, LinkButton, LoadError, Loading, NoLine, Note, SelectField, StatusBadge, YesLine } from '../../ui/basics';
import { Confirm, Drawer } from '../../ui/overlays';
import { TestRow } from '../create-agent/CreateAgent';

/** Turns a skill on or off. One that needs more access than was approved goes to the review first. */
export function useSkillSwitch() {
  const navigate = useNavigate();
  return useAction(async (api, s: Skill) => {
    const { reviewId } = await api.setSkillState(s.id, s.status === 'Disabled' ? 'on' : 'off');
    if (reviewId) {
      showToast(`${s.name} needs more access than before, so someone has to approve it first.`);
      navigate(`/agents/${reviewId}/review`);
    } else showToast(s.status === 'Disabled' ? `${s.name} is enabled.` : `${s.name} is disabled.`);
  });
}

export function SkillDrawer({ skill: s, onClose }: { skill: Skill; onClose: () => void }) {
  const api = useApi();
  const change = useSkillSwitch();
  const [removing, setRemoving] = useState(false);
  const suggested = s.stage === 'suggested';
  return (
    <Drawer title={s.name} badge={suggested ? <Badge>Suggested</Badge> : <StatusBadge status={s.status} />} onClose={onClose}>
      <p>{s.description}</p>
      {s.changeRequest && <Banner tone="warn" title={`${s.changeRequest.by} asked for changes`} alert={false}><p>{s.changeRequest.note}</p></Banner>}
      {s.missing.length > 0 && !suggested && (
        <Banner tone="warn" title="It can’t work yet" alert={false} actions={<LinkButton to="/settings?show=folder-access">Go to Folder access</LinkButton>}><p>It needs {s.missing.join(' and ')}, which {s.missing.length === 1 ? 'isn’t' : 'aren’t'} in Folder access. An administrator can add {s.missing.length === 1 ? 'it' : 'them'}.</p></Banner>
      )}
      {suggested && <Suggested skill={s} onClose={onClose} />}
      {s.stage === 'draft' && <DraftSteps skill={s} />}
      <section>
        <h3>What it needs</h3>
        <ul className="stack g8" style={{ marginTop: 8 }}>
          {s.needs.flatMap((n) => n.can.map((p) => <YesLine key={`${n.folder}-${p}`}>To {permissionIn(p, n.folder)}</YesLine>))}
          {s.needs.length === 0 && <li className="muted">No folders.</li>}
          <NoLine>Can’t go online</NoLine>
        </ul>
        <p className="muted small" style={{ marginTop: 8 }}>An agent can only use it in folders it was given itself.</p>
      </section>
      <section>
        <h3>Agents that use it</h3>
        {s.agents.length === 0 ? <p className="muted" style={{ marginTop: 4 }}>No agent uses it yet.</p> : <ul style={{ marginTop: 4 }}>{s.agents.map((a) => <li key={a.id}>{a.name}</li>)}</ul>}
      </section>
      <section>
        <h3>Versions</h3>
        {s.versions.length === 0 ? <p className="muted" style={{ marginTop: 4 }}>No approved version yet.</p> : (
          <ul className="glass-flat list" style={{ marginTop: 8 }}>
            {s.versions.map((v, i) => <li className="row" key={v.version}><span className="grow"><b>Version {v.version}</b><span className="muted small block">{formatDay(v.at)}. {v.note}</span></span>{i === 0 && <Badge tone={s.status === 'Ready' ? 'ok' : 'neutral'}>{s.status === 'Ready' ? 'In use' : 'Newest'}</Badge>}</li>)}
          </ul>
        )}
      </section>
      <div className="cluster" style={{ marginTop: 'auto' }}>
        {s.stage === 'approved' && <Button kind={s.status === 'Disabled' ? 'primary' : 'default'} busy={change.busy} onClick={() => void change.go(s)}>{s.status === 'Disabled' ? 'Enable' : 'Disable'}</Button>}
        {!suggested && <Button kind="danger" onClick={() => setRemoving(true)}><Trash2 aria-hidden />Remove</Button>}
        <ActionError error={change.error} />
      </div>
      {removing && (
        <Confirm danger title={`Remove ${s.name}?`} keep="Keep it" act="Remove this skill" onClose={() => setRemoving(false)} onConfirm={async () => {
          await api.removeSkill(s.id);
          refreshAll();
          showToast(`${s.name} is removed.`);
          onClose();
        }}>
          <p>{s.agents.length ? `${s.agents.map((a) => a.name).join(' and ')} can’t use it any more.` : 'No agent uses it.'} To get it back, import its file again. It has to be approved again too.</p>
        </Confirm>
      )}
    </Drawer>
  );
}

function Suggested({ skill: s, onClose }: { skill: Skill; onClose: () => void }) {
  const start = useAction((api) => api.setSkillState(s.id, 'draft'));
  const dismiss = useAction((api) => api.removeSkill(s.id));
  return (
    <section className="glass-flat pad stack">
      <h3>Why it is suggested</h3>
      <p>{s.reason}</p>
      <p className="muted small">It isn’t active. A draft has to pass its tests and be approved before any agent can use it.</p>
      <ActionError error={start.error ?? dismiss.error} />
      <div className="cluster">
        <Button kind="primary" busy={start.busy} onClick={async () => { if (await start.go()) showToast(`${s.name} is a draft now.`); }}>Start a draft</Button>
        <Button busy={dismiss.busy} onClick={async () => { if (await dismiss.go()) { showToast(`${s.name} is dismissed.`); onClose(); } }}>Dismiss</Button>
      </div>
    </section>
  );
}

/** What is left before a draft can be enabled: its tests, then someone's approval. */
function DraftSteps({ skill: s }: { skill: Skill }) {
  const api = useApi();
  const me = useSession().data?.user.id;
  const people = useQuery((a) => a.settings());
  const approvers = people.data?.people.filter((p) => canApprove(p.role) && p.id !== me) ?? [];
  const [picked, setPicked] = useState('');
  const approver = approvers.find((p) => p.id === picked) ?? approvers.find((p) => p.role === 'Supervisor') ?? approvers[0];
  const [results, setResults] = useState<TestResult[]>([]);
  const [running, setRunning] = useState('');
  const [error, setError] = useState('');
  const send = useAction((a) => a.submitForApproval(s.id, approver!.id));
  if (s.reviewId) return <Banner tone="warn" title="Waiting for approval" alert={false} actions={<LinkButton to={`/agents/${s.reviewId}/review`}>See the review</LinkButton>}><p>It can be enabled once someone else has approved it.</p></Banner>;
  const test = async () => {
    setResults([]);
    setError('');
    setRunning('Starting');
    try {
      for await (const e of api.testDraft(s.id)) {
        if (e.type === 'running') setRunning(e.name);
        if (e.type === 'finished') setResults((r) => [...r, e.result]);
      }
      refreshAll();
    } catch (e) {
      setError(messageOf(e));
    }
    setRunning('');
  };
  return (
    <section className="stack g16" aria-labelledby="skill-steps">
      <h3 id="skill-steps">Before it can be enabled</h3>
      <div className="stack g8">
        <p>{s.tested ? 'It passed its tests.' : 'It has to pass its tests. They work on a copy, so nothing is changed.'}</p>
        {(running || results.length > 0) && (
          <ul className="glass-flat list" aria-label="Tests">
            {results.map((r) => <TestRow key={r.name} result={r} />)}
            {running && <li className="row"><Loading text={`${running}...`} /></li>}
          </ul>
        )}
        {error && <Banner tone="bad" heading="h4" title="The tests couldn’t finish"><p>{error}</p></Banner>}
        <Button kind={s.tested ? 'default' : 'primary'} className="start" disabled={!!running} onClick={() => void test()}>{s.tested || results.length ? <><RotateCw aria-hidden />Test again</> : 'Run the tests'}</Button>
      </div>
      {people.error ? <LoadError part title="The list of approvers couldn’t be opened" error={people.error} retry={people.retry} />
        : people.data && approvers.length === 0 ? <Note>Nobody else here can approve it. Ask an administrator to add another supervisor.</Note>
        : (
          <div className="stack g8">
            <SelectField label="Who should approve it?" value={approver?.id ?? ''} disabled={!s.tested} onChange={setPicked} options={approvers.map((p) => ({ value: p.id, label: `${p.name}, ${p.role}` }))} />
            <ActionError error={send.error} />
            <Button kind={s.tested ? 'primary' : 'default'} className="start" busy={send.busy} disabled={!s.tested || !!running || !approver} onClick={async () => { if (await send.go()) showToast(`Sent to ${approver!.name}.`); }}>Send for approval</Button>
          </div>
        )}
    </section>
  );
}
