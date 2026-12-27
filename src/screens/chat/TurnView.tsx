import { AlertTriangle, ArrowRight, Check, FileText, FolderCheck, RotateCw, ShieldAlert, SquareTerminal, Undo2 } from 'lucide-react';
import { useState } from 'react';
import { useAction, useApi, useSession } from '../../api/hooks';
import type { OutputFile, PendingAction, RunInput, RunResult } from '../../domain/types';
import { canAdminister, plural } from '../../domain/words';
import { carryOn, setKept, setResult, setScope, startRun, useChat, useChatOptions, type Turn } from '../../state/chat';
import { removeWithUndo } from '../../state/documents';
import { showToast } from '../../state/ui';
import { PersonAvatar } from '../../ui/Avatar';
import { ActionError, Banner, Button, FinishedSteps, LinkButton, Paper, SourceChip, Switch, Timeline } from '../../ui/basics';
import { FileButton } from '../../ui/files';
import { Dialog, PasswordDialog } from '../../ui/overlays';
import { AddProgram } from '../settings/Programs';
import { ScopeChip } from './Scope';
import { ToolCards } from './ToolCards';

type EditRequest = (input: RunInput) => void;

export function TurnView({ turn, onEdit }: { turn: Turn; onEdit: EditRequest }) {
  const user = useSession().data?.user;
  const { details } = useChatOptions();
  // While it works the cards are part of the work. Afterwards they stay when they say why it stopped, or on request.
  const cards = turn.phase !== 'working' && turn.tools.length > 0 && (details || turn.phase === 'waiting' || turn.phase === 'blocked');
  return (
    <>
      <div className="asked">
        <div className="stack g4">
          {user && <p className="muted small">{user.name}</p>}
          <div className="bubble">
            <p><span className="sr">You asked: </span>{turn.input.text}</p>
            {turn.input.file && <SourceChip docId={turn.input.file.docId} name={turn.input.file.name} />}
          </div>
        </div>
        {user && <PersonAvatar name={user.name} avatar={user.avatar} />}
      </div>
      <KeptLine turn={turn} />
      {cards && <div className="glass-flat"><ToolCards tools={turn.tools} open={details} /></div>}
      <TurnBody turn={turn} onEdit={onEdit} />
    </>
  );
}

/** Says that a file attached in Chat is kept in Documents, and offers not to. */
function KeptLine({ turn }: { turn: Turn }) {
  const file = turn.input.file;
  const remove = useAction((api) => removeWithUndo(api, { id: file!.docId, name: file!.name }, (kept) => setKept(turn.key, kept)));
  if (file?.saved === undefined) return null;
  return (
    <div style={{ alignSelf: 'flex-end', marginTop: -12, textAlign: 'right' }}>
      {file.saved ? (
        <p className="muted small">Saved to Documents so you can ask about it later. <button type="button" className="link-btn" disabled={remove.busy} onClick={() => remove.go()}>Don’t keep</button></p>
      ) : <p className="muted small" style={{ lineHeight: '44px' }}>Not kept in Documents.</p>}
      <ActionError error={remove.error} />
    </div>
  );
}

function TurnBody({ turn, onEdit }: { turn: Turn; onEdit: EditRequest }) {
  switch (turn.phase) {
    case 'working': return <Working turn={turn} />;
    case 'waiting': return turn.action ? <WaitingAction turn={turn} action={turn.action} onEdit={onEdit} /> : null;
    case 'done': return turn.result ? <Result turn={turn} result={turn.result} /> : null;
    case 'error': return <PageProblem turn={turn} />;
    case 'blocked': return <Blocked turn={turn} />;
    case 'stopped': return <p className="muted" role="status">{turn.action ? 'Cancelled. Nothing was changed.' : 'Stopped. Nothing was saved or changed.'} Your request is kept, so you can send it again.</p>;
    case 'failed': return <Banner tone="bad" title="This couldn’t be finished"><p>{turn.failure}</p></Banner>;
  }
}

function workingTitle(turn: Turn) {
  if (turn.action?.kind === 'move') return `Moving ${turn.action.moves.length} files`;
  if (turn.action?.kind === 'program') return 'Running the program';
  if (turn.action?.kind === 'system') return 'Changing the setting';
  return turn.steps.some((s) => s.done === 'Wrote the note') ? 'Working on your note' : 'Working on your request';
}
function Working({ turn }: { turn: Turn }) {
  const { details } = useChatOptions();
  const at = turn.steps.findIndex((s) => s.status === 'now');
  return (
    <section className="glass-flat pad stack g16">
      <h2>{workingTitle(turn)}</h2>
      <Timeline steps={turn.steps} />
      <ToolCards tools={turn.tools} open={details} />
      <p className="sr" aria-live="polite">{at >= 0 && `${turn.steps[at]!.doing}, step ${at + 1} of ${turn.steps.length}`}</p>
      <p className="muted">You can keep using other screens. {turn.action || !turn.steps.some((s) => s.done === 'Wrote the note') ? 'The result' : 'The note'} will be here when it is done.</p>
    </section>
  );
}

function WaitingAction({ turn, action, onEdit }: { turn: Turn; action: PendingAction; onEdit: EditRequest }) {
  const api = useApi();
  const role = useSession().data?.role;
  const [adding, setAdding] = useState(false);
  const decide = useAction(async (a, d: 'approve' | 'change' | 'cancel') => {
    await a.decideAction(action.id, d);
    if (d === 'approve') carryOn(turn.key);
  });
  if (action.kind === 'system') {
    return (
      <PasswordDialog title={`${action.title}?`} label="Enter your password to change this setting" act="Change this setting"
        onClose={() => void decide.go('cancel')} onDone={() => carryOn(turn.key)}
        onConfirm={(password) => api.confirmSystemChange(action.id, password)}>
        <p>{action.effect}</p>
        <p className="muted">This changes a setting of the whole computer. You confirm one change at a time.</p>
      </PasswordDialog>
    );
  }
  if (action.kind === 'program') {
    return (
      <section className="glass-raised pad stack g16" aria-label="Allow this program?">
        <div className="line"><SquareTerminal aria-hidden className="accent-ink" /><div><h2>Run this program?</h2><p>{action.purpose}</p></div></div>
        <pre className="mono command" style={{ margin: 0 }}>{action.command}</pre>
        <p className="muted">Runs in a sealed test area with no internet.</p>
        <ActionError error={decide.error} />
        <div className="cluster"><Button kind="primary" busy={decide.busy} onClick={() => decide.go('approve')}>Allow once</Button><Button disabled={decide.busy} onClick={() => decide.go('cancel')}>Cancel</Button>
          {role && canAdminister(role) && <button type="button" className="link-btn push" onClick={() => setAdding(true)}>Always allow this</button>}</div>
        {role && !canAdminister(role) && <p className="muted small">An administrator can allow this program for good in Settings.</p>}
        {adding && <AddProgram name={action.program} folder={action.folder} onClose={() => setAdding(false)} onAdded={() => showToast(`${action.program} is on the list. Choose Allow once to run it this time.`)} />}
      </section>
    );
  }
  return (
    <section className="glass-raised pad stack g16" aria-label="Check the changes">
      <div><h2>The {action.agent} wants to move {action.moves.length} files</h2><p className="muted" style={{ marginTop: 4 }}>Nothing moves until you choose Approve. You can undo it afterwards.</p></div>
      <div className="glass-flat scroll" tabIndex={0} role="region" aria-label="Files to move">
        <ul className="list">
          {action.moves.map((m) => (
            <li className="move" key={m.from}>
              <span><span className="sr">From </span>{m.from}</span><ArrowRight aria-hidden className="muted" /><span className="strong"><span className="sr">to </span>{m.to}</span>
            </li>
          ))}
        </ul>
      </div>
      <ActionError error={decide.error} />
      <div className="cluster">
        <Button kind="primary" busy={decide.busy} onClick={() => decide.go('approve')}>Approve</Button>
        <Button disabled={decide.busy} onClick={async () => { if (await decide.go('change')) onEdit(turn.input); }}>Change</Button>
        <Button disabled={decide.busy} onClick={() => decide.go('cancel')}>Cancel</Button>
      </div>
    </section>
  );
}

function Result({ turn, result }: { turn: Turn; result: RunResult }) {
  switch (result.kind) {
    case 'answer': return <Answer turn={turn} result={result} />;
    case 'files': return <MovedFiles turn={turn} result={result} />;
    case 'program': return (
      <Banner tone="ok" title="The program finished">
        <p>It ran in the sealed test area. Your files were not changed.</p>
        <pre className="mono command" style={{ margin: '8px 0 0', color: 'var(--g-text)' }}>{result.output}</pre>
      </Banner>
    );
    case 'system': return <Banner tone="ok" title="The setting is changed"><p>{result.done}. This is in the audit log.</p></Banner>;
  }
}

function MovedFiles({ turn, result }: { turn: Turn; result: Extract<RunResult, { kind: 'files' }> }) {
  const undo = useAction((api) => api.undo(result.actionId));
  return (
    <Banner raised tone="ok" icon={result.undone ? Undo2 : FolderCheck} title={result.undone ? `${result.moved} files are back where they were` : `Moved ${result.moved} files`}
      actions={!result.undone && (
        <Button busy={undo.busy} onClick={async () => {
          if (!(await undo.go())) return;
          setResult(turn.key, { ...result, undone: true });
          showToast(`Undone. ${result.moved} files are back where they were.`);
        }}><Undo2 aria-hidden />Undo</Button>
      )}>
      <p>{result.undone ? `Everything in ${result.folder} is as it was before.` : `They are sorted into folders in ${result.folder}.`}</p>
      <ActionError error={undo.error} />
    </Banner>
  );
}

function Answer({ turn, result }: { turn: Turn; result: Extract<RunResult, { kind: 'answer' }> }) {
  const [details, setDetails] = useState(false);
  const next = useChat((s) => s.scope);
  return (
    <>
      {turn.steps.length > 0 && <FinishedSteps steps={turn.steps} />}
      <div className="answer">
        <p role="status">{result.summary}</p>
        {result.findings.length > 0 && (
          <ol className="stack g16">
            {result.findings.map((f, i) => (
              <li className="line" key={f.title}><b style={{ width: 12 }}>{i + 1}</b><span><b>{f.title}</b> {f.text} <SourceChip {...f.source} /></span></li>
            ))}
          </ol>
        )}
        {result.shortened && <p className="muted small">Shortened to {result.shortened.words} words, the limit in Settings.{result.shortened.leftOut > 0 && ` ${plural(result.shortened.leftOut, 'finding')} left out.`}</p>}
        {result.findings.length > 0 && <div><ScopeChip used={turn.input} scope={next} onChange={setScope} /></div>}
      </div>
      {result.file && <OutputCard file={result.file} runId={turn.runId!} onSaved={() => setResult(turn.key, { ...result, file: { ...result.file!, saved: true } })} />}
      <div>
        <Switch label="Details" on={details} onChange={setDetails} />
        {details && (
          <dl className="glass-flat facts" style={{ marginTop: 8, padding: '16px 24px' }}>
            <dt className="muted">Model used</dt><dd>{result.details.model}</dd>
            <dt className="muted">Double-check</dt><dd>{result.details.check}</dd>
            <dt className="muted">Time taken</dt><dd>{result.details.time}</dd>
          </dl>
        )}
      </div>
    </>
  );
}

function OutputCard({ file, runId, onSaved }: { file: OutputFile; runId: string; onSaved: () => void }) {
  const [open, setOpen] = useState(false);
  const save = useAction((api) => api.saveOutput(runId));
  return (
    <div className="glass-flat row" style={{ padding: '12px 12px 12px 24px' }}>
      <FileText aria-hidden className="accent-ink" />
      <div className="grow">
        <p className="cut" style={{ fontWeight: 600 }}>{file.name}</p>
        <p className="muted small" role="status">{file.saved ? 'Saved in Documents' : `${file.size}, not saved yet`}</p>
        <ActionError error={save.error} />
      </div>
      <Button onClick={() => setOpen(true)} aria-label={`Open ${file.name}`}>Open</Button>
      {file.saved
        ? <span className="badge ok"><Check aria-hidden />Saved</span>
        : <Button kind="primary" busy={save.busy} aria-label={`Save ${file.name}`} onClick={async () => { if (await save.go()) onSaved(); }}>Save</Button>}
      {open && (
        <Dialog title={file.name} onClose={() => setOpen(false)} actions={<Button onClick={() => setOpen(false)}>Close the note</Button>}>
          <Paper heading={file.heading}>{file.lines.map((l) => <p key={l} style={{ marginBottom: 8 }}>{l}</p>)}</Paper>
        </Dialog>
      )}
    </div>
  );
}

function PageProblem({ turn }: { turn: Turn }) {
  const api = useApi();
  const again = (unreadablePage?: 'replace' | 'skip') => void startRun(api, { ...turn.input, unreadablePage }, { replace: turn.key });
  const { title, text, page } = turn.problem!;
  return (
    <>
      <Banner tone="warn" icon={AlertTriangle} title={title} actions={
        <>
          <FileButton kind="primary" accept=".pdf,.png,.jpg,.jpeg,.tif,.tiff" onFiles={() => again('replace')}>Replace page {page}</FileButton>
          <Button onClick={() => again()}><RotateCw aria-hidden />Try again</Button>
          <Button onClick={() => again('skip')}>Continue without it</Button>
        </>
      }><p>{text}</p></Banner>
      <p className="muted">Your request and the file are kept. Nothing was lost.</p>
    </>
  );
}

function Blocked({ turn }: { turn: Turn }) {
  const block = turn.block!;
  const save = useAction((api) => api.saveOutput(turn.runId!));
  const [saved, setSaved] = useState(false);
  return (
    <>
      <Banner tone="bad" icon={ShieldAlert} title="Your workspace rules don’t allow this" actions={
        <>
          {block.canSaveNote && (saved
            ? <span className="badge ok" role="status"><Check aria-hidden />Saved in Documents</span>
            : <Button kind="primary" busy={save.busy} onClick={async () => setSaved(await save.go())}>Save the note</Button>)}
          <LinkButton to="/settings?show=folder-access">See the rule</LinkButton>
        </>
      }><p>{block.text}</p><ActionError error={save.error} /></Banner>
      {block.contact && <p className="muted">If you need this done, ask {block.contact.name}, your {block.contact.role}.</p>}
    </>
  );
}
