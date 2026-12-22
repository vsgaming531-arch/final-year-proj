import { FolderOpen, Minus, Plus } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router';
import { refreshAll, useAction, useApi, useQuery, useSession } from '../../api/hooks';
import type { Review, Risk } from '../../domain/types';
import { canApprove, firstName, permissionIn, whenInSentence } from '../../domain/words';
import { ActionError, AdvancedPanel, Badge, Banner, Button, LinkButton, LoadError, Loading, Note, Switch, TextArea, type Tone } from '../../ui/basics';
import { PasswordDialog } from '../../ui/overlays';
import { Page } from '../../ui/Shell';
import { TestRow } from '../create-agent/CreateAgent';

const RISK: Record<Risk, { tone: Tone; text: string }> = {
  Low: { tone: 'ok', text: 'One approver is enough.' },
  Medium: { tone: 'warn', text: 'It changes files, so you type the folder name to confirm.' },
  High: { tone: 'bad', text: 'Two people have to approve it.' },
};

export function ReviewAgent() {
  const { id = '' } = useParams();
  const review = useQuery((api) => api.getReview(id), id);
  const [advanced, setAdvanced] = useState(false);
  const r = review.data;
  if (!r) {
    return (
      <Page title="Review">
        <h1>Review</h1>
        {review.error ? <LoadError title="This review couldn’t be opened" error={review.error} retry={review.retry} /> : <Loading text="Opening the review..." />}
      </Page>
    );
  }
  const auto = r.about === 'automatic runs';
  const skill = r.about === 'skill';
  const badge = r.status === 'live' ? <Badge tone="ok">{auto || skill ? 'Approved' : 'Live'}</Badge> : r.status === 'changes requested' ? <Badge tone="warn">Changes requested</Badge> : <Badge tone="warn">Waiting for approval</Badge>;
  return (
    <Page title={`Review ${r.agentName}`}>
      <div className="cluster" style={{ alignItems: 'flex-start' }}>
        <div className="grow"><h1>Review: {r.agentName}{auto && ', running on its own'}{skill && ', a skill'}</h1><p className="muted" style={{ marginTop: 4 }}>{auto ? 'Asked for' : skill ? 'Sent' : 'Built'} by {r.builder.name}{skill ? ',' : '. Sent'} {whenInSentence(r.sentAt)}.</p></div>
        <div className="cluster" style={{ minHeight: 44 }}>{badge}<Switch label="Advanced" on={advanced} onChange={setAdvanced} /></div>
      </div>
      {r.status === 'changes requested' && <Banner tone="warn" title="Changes requested" alert={false} actions={<LinkButton to={skill ? '/agents?tab=skills' : '/agents'}>{skill ? 'Go to Skills' : 'Go to Agents'}</LinkButton>}><p>{firstName(r.builder.name)} sees your note {skill ? 'in Skills. Agents can’t use it' : auto ? 'when choosing this agent for an automation. It can’t run on its own' : 'in Agents. Nothing went live'}.</p></Banner>}
      <div className="cols">
        <div className="wide stack g24"><PermissionSheet key={r.id} review={r} /><Changes review={r} /><Tests review={r} /></div>
        <div className="narrow stack g24">
          <Decision review={r} />
          <section className="glass-flat pad stack">
            <h2>What this approval covers</h2>
            <p>{auto ? 'Automations may start this agent with nobody at the computer. They can look at and change files in its approved folders. They can’t run programs or change system settings.' : skill ? 'This exact version of the skill. An agent can follow it only in folders it was given itself. More access needs a new review.' : 'This exact agent, model and tool versions. A change to any of them needs a new review.'}</p>
          </section>
          {advanced && <AdvancedPanel info={r.advanced} />}
        </div>
      </div>
    </Page>
  );
}

/** The permit the approver signs. Once it is live, its heading says so, and signing it here plays the seal once. */
function PermissionSheet({ review: r }: { review: Review }) {
  const workspace = useSession().data?.workspace;
  const live = r.status === 'live';
  const [openedLive] = useState(live);
  const signed = live && !openedLive;
  const sheet = useRef<HTMLElement>(null);
  useEffect(() => {
    if (signed) sheet.current?.scrollIntoView?.({ block: 'nearest' });
  }, [signed]);
  const auto = r.about === 'automatic runs';
  const skill = r.about === 'skill';
  return (
    <section ref={sheet} className={signed ? 'glass-raised permit sealing' : 'glass-raised permit'} aria-labelledby="permit">
      <div className="permit-tag"><Badge tone={RISK[r.risk].tone}>{r.risk} risk</Badge></div>
      <div className="permit-head" role="status">
        {live && (
          <svg className="seal" viewBox="0 0 40 40" aria-hidden>
            <circle cx="20" cy="20" r="18.5" pathLength={1} strokeWidth="1.5" transform="rotate(-90 20 20)" />
            <path d="M12.5 20.5l5.2 5.2 10-11" pathLength={1} strokeWidth="2.5" />
          </svg>
        )}
        <div className="stack grow">
          <h2 id="permit">{!live ? r.agentName : auto ? 'Approved to run on its own' : skill ? 'Approved' : 'Approved and live'}</h2>
          {live && (auto
            ? <p>Automations can start {r.agentName} at set times now. You can pause them all with the scheduler switch in Automations.</p>
            : skill ? <p>{r.isNew ? `Agents can use ${r.agentName} once someone enables it in Skills.` : `Agents can use ${r.agentName} now.`} It can be disabled there at any time.</p>
            : <p>Everyone in {workspace} can run {r.agentName} now. {firstName(r.builder.name)} sees it in Agents. If something goes wrong, open the agent and go back to an earlier version.</p>)}
          {live && <LinkButton kind="primary" className="start" to={auto ? '/automations' : skill ? '/agents?tab=skills' : '/agents'}>{auto ? 'Go to Automations' : skill ? 'Go to Skills' : 'Go to Agents'}</LinkButton>}
        </div>
      </div>
      <h3>Permission changes</h3>
      {r.isNew && r.permissionChanges.length > 0 && <p className="muted">This {skill ? 'skill' : 'agent'} is new, so all of its access is new.</p>}
      {r.permissionChanges.length === 0 ? <p className="muted">Nothing changes. It keeps the access it already has.</p> : (
        <ul className="list">
          {r.permissionChanges.map((c) => {
            const added = c.change === 'added';
            return (
              <li key={`${c.folder}-${c.permission}`} className="row">
                {added ? <Plus aria-hidden className="warn-ink" /> : <Minus aria-hidden className="ok-ink" />}
                <span className="grow">{added ? `Can now ${permissionIn(c.permission, c.folder)}. It could not before.` : `Can no longer ${permissionIn(c.permission, c.folder)}. It could before.`}</span>
                <b className={added ? 'warn-ink' : 'ok-ink'}>{added ? 'Added' : 'Removed'}</b>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function Changes({ review: r }: { review: Review }) {
  return (
    <>
      <section className="glass-flat pad stack">
        <h2>What changed</h2>
        <ul className="bullets stack g8">{r.summary.map((s) => <li key={s}>{s}</li>)}</ul>
        {r.note && <p className="rule"><span className="muted">{firstName(r.builder.name)} wrote:</span> {r.note}</p>}
      </section>
      <section className="stack g8">
        <h2>What this will touch</h2>
        <ul className="glass-flat list">
          {r.touches.map((t) => <li className="row" key={t}><FolderOpen aria-hidden className="muted" />{t}</li>)}
          {r.touches.length === 0 && <li className="row muted">No folders. It only sees files a person gives it.</li>}
        </ul>
      </section>
    </>
  );
}
function Tests({ review: r }: { review: Review }) {
  return <section className="stack g8"><h2>Test results</h2><ul className="glass-flat list">{r.tests.map((t) => <TestRow key={t.name} result={t} />)}</ul></section>;
}

function Decision({ review: r }: { review: Review }) {
  const api = useApi();
  const session = useSession().data;
  const [approving, setApproving] = useState(false);
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState('');
  const [noteError, setNoteError] = useState('');
  const request = useAction((a) => a.requestChanges(r.id, note.trim()));
  const failure = r.tests.find((t) => t.security && !t.passed);
  const approved = r.approvals.length;
  const builder = firstName(r.builder.name);
  const auto = r.about === 'automatic runs';
  const skill = r.about === 'skill';
  const act = auto ? 'Approve automatic runs' : skill ? 'Approve this skill' : 'Approve and make live';

  let choice = null;
  if (r.status === 'waiting' && session) {
    if (session.user.id === r.builder.id) choice = <Note>You can’t approve your own {auto || skill ? 'request' : 'agent'}. Someone else always checks first.</Note>;
    else if (!canApprove(session.role)) choice = <Note>Only supervisors and administrators can approve agents.</Note>;
    else if (r.approvals.some((a) => a.userId === session.user.id)) choice = <Note>You have approved this. One more person has to approve it too.</Note>;
    else {
      choice = (
        <>
          <p className="muted">{builder} {auto || skill ? 'asked for this' : 'built this agent'}, so the decision is yours.</p>
          {failure && <Banner tone="bad" title={`You can’t approve this ${skill ? 'skill' : 'agent'} yet`}><p>It failed a security test. {failure.detail} Ask {builder} to change it.</p></Banner>}
          <Button kind="primary" disabled={!!failure} onClick={() => setApproving(true)}>{act}</Button>
          <Button aria-expanded={asking} onClick={() => setAsking(!asking)}>Request changes</Button>
          {asking && (
            <form className="stack" noValidate onSubmit={(e) => {
              e.preventDefault();
              if (!note.trim()) return setNoteError(`Write a note, so ${builder} knows what to change.`);
              setNoteError('');
              void request.go();
            }}>
              <TextArea label={`What should ${builder} change?`} style={{ height: 88 }} value={note} error={noteError} onChange={(e) => setNote(e.target.value)} />
              <ActionError error={request.error} />
              <Button type="submit" busy={request.busy} className="start">Send to {builder}</Button>
            </form>
          )}
        </>
      );
    }
  }
  return (
    <section className="glass-flat pad stack">
      <h2>{choice ? 'Your decision' : 'Risk'}</h2>
      {r.requiredApprovers > 1 && <div className="cluster"><Badge>{approved} of {r.requiredApprovers} approved</Badge></div>}
      <p>{RISK[r.risk].text}{r.requiredApprovers > 1 && approved > 0 && ` Approved so far by ${r.approvals.map((a) => a.name).join(' and ')}.`}</p>
      {choice}
      {approving && (
        <PasswordDialog title={auto ? `Let ${r.agentName} run on its own?` : approved + 1 < r.requiredApprovers || skill ? `Approve ${r.agentName}?` : `Make ${r.agentName} live?`} label="Enter your password to approve" act={act} typeToConfirm={r.confirmFolder}
          onClose={() => setApproving(false)}
          onConfirm={async (password) => {
            await api.approve(r.id, password);
            refreshAll();
          }}>
          <p>{approved + 1 < r.requiredApprovers ? 'Yours is the first of two approvals. A second person has to approve it too.' : auto ? 'Automations can start it straight away.' : skill ? (r.isNew ? 'Agents can use it once someone enables it.' : 'Agents can use it straight away.') : `Everyone in ${session?.workspace} will be able to run it straight away.`}</p>
          <p className="muted">Your name and the time go into the audit log.{!auto && !skill && ' You can go back to an earlier version later.'}</p>
        </PasswordDialog>
      )}
    </section>
  );
}
