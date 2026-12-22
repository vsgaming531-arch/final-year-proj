import { Layers } from 'lucide-react';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { refreshAll, useAction, useApi, useQuery, useSession } from '../../api/hooks';
import type { Worktree } from '../../domain/types';
import { canApprove, plural } from '../../domain/words';
import { showToast } from '../../state/ui';
import { ActionError, Badge, Button, Diff, EmptyState, LinkButton, LoadError, Loading, SkeletonRows, StatusBadge } from '../../ui/basics';
import { Confirm, Drawer, PasswordDialog } from '../../ui/overlays';

type Asking = 'merge' | 'discard' | null;
const canMerge = (w: Worktree) => w.filesChanged > 0 && w.state !== 'Merged';

export function Worktrees() {
  const worktrees = useQuery((api) => api.listWorktrees());
  const [params, setParams] = useSearchParams();
  const reviewed = worktrees.data?.find((w) => w.id === params.get('review'));
  const review = (id?: string) => setParams({ tab: 'worktrees', ...(id && { review: id }) }, { replace: true });
  return (
    <div className="stack g16">
      <p className="muted">A worktree is a separate working copy where an agent can try changes without touching your real files.</p>
      {worktrees.error ? <LoadError title="The worktrees couldn’t be opened" error={worktrees.error} retry={worktrees.retry} />
        : !worktrees.data ? <><Loading text="Opening the worktrees..." /><SkeletonRows rows={3} /></>
        : worktrees.data.length === 0 ? <EmptyState icon={Layers} action={<LinkButton to="/chat">Start a chat</LinkButton>}>No worktrees. When an agent tries changes safely, they appear here.</EmptyState>
        : <ul className="glass-flat list" aria-label="Worktrees">{worktrees.data.map((w) => <WorktreeRow key={w.id} worktree={w} onReview={() => review(w.id)} />)}</ul>}
      {reviewed && <ReviewDrawer worktree={reviewed} onClose={() => review()} />}
    </div>
  );
}

function WorktreeRow({ worktree: w, onReview }: { worktree: Worktree; onReview: () => void }) {
  return (
    <li className="row wraps" style={{ minHeight: 72 }}>
      <span className="grow"><span className="strong block">{w.name}</span><span className="muted small">{w.agent}, {w.folder}, {w.filesChanged ? `${plural(w.filesChanged, 'file')} changed` : 'no files changed'}</span></span>
      <State worktree={w} />
      <span className="actions">
        {w.filesChanged > 0 && <Button kind="quiet" aria-label={`Review changes in ${w.name}`} onClick={onReview}>Review changes</Button>}
        <Actions worktree={w} />
      </span>
    </li>
  );
}

const State = ({ worktree: w }: { worktree: Worktree }) => <span className="cluster" style={{ gap: 8 }}><StatusBadge status={w.state} />{w.sentForApproval && <Badge tone="warn">Sent for approval</Badge>}</span>;

/** Merging and discarding. The same buttons are in the list and in the drawer. */
function Actions({ worktree: w }: { worktree: Worktree }) {
  const api = useApi();
  const session = useSession().data;
  const [asking, setAsking] = useState<Asking>(null);
  const approver = !!session && canApprove(session.role) && session.user.id !== w.owner.id;
  const send = useAction((a) => a.mergeWorktree(w.id));
  if (w.state === 'Merged') return null;
  const merge = async () => {
    if (approver) return setAsking('merge');
    if (await send.go()) showToast('Sent for approval. Nothing is merged until someone approves it.');
  };
  return (
    <>
      <ActionError error={send.error} />
      {canMerge(w) && (approver || !w.sentForApproval) && <Button busy={send.busy} disabled={!session} aria-label={`Merge to real files: ${w.name}`} onClick={merge}>Merge to real files</Button>}
      <Button kind="danger" aria-label={`Discard ${w.name}`} onClick={() => setAsking('discard')}>Discard</Button>
      {asking === 'merge' && (
        <PasswordDialog title={`Merge ${w.name} into ${w.folder}?`} label="Enter your password to approve" act="Approve and merge" onClose={() => setAsking(null)} onConfirm={async (password) => {
          await api.mergeWorktree(w.id, password);
          refreshAll();
          showToast(`${plural(w.filesChanged, 'file')} in ${w.folder} ${w.filesChanged === 1 ? 'is' : 'are'} updated.`);
        }}>
          <p>{plural(w.filesChanged, 'real file')} in {w.folder} will change. {w.owner.name} started this work.</p>
          <p className="muted">Your name and the time go into the audit log.</p>
        </PasswordDialog>
      )}
      {asking === 'discard' && (
        <Confirm danger title="Discard these changes?" keep="Keep them" act="Discard changes" onClose={() => setAsking(null)} onConfirm={async () => {
          await api.discardWorktree(w.id);
          refreshAll();
          showToast(`${w.name} is discarded. The real files weren’t touched.`);
        }}><p>The real files aren’t touched.</p></Confirm>
      )}
    </>
  );
}

function ReviewDrawer({ worktree: w, onClose }: { worktree: Worktree; onClose: () => void }) {
  const diff = useQuery((api) => api.getWorktreeDiff(w.id), w.id);
  return (
    <Drawer wide title={w.name} badge={<State worktree={w} />} onClose={onClose}>
      <p>{w.agent} changed {plural(w.filesChanged, 'file')} in a copy of {w.folder}. Lines with a plus are new, and lines with a minus are taken out.</p>
      {diff.error ? <LoadError part title="The changes couldn’t be opened" error={diff.error} retry={diff.retry} /> : !diff.data ? <Loading text="Opening the changes..." /> : diff.data.files.map((f) => (
        <section key={f.name} className="stack g8"><h3 style={{ overflowWrap: 'anywhere' }}>{f.name}</h3><Diff lines={f.lines} /></section>
      ))}
      <div className="cluster rule" style={{ marginTop: 'auto' }}><Actions worktree={w} /></div>
    </Drawer>
  );
}
