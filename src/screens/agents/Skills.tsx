import { FileUp, ListChecks } from 'lucide-react';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { useAction, useQuery } from '../../api/hooks';
import type { Skill } from '../../domain/types';
import { showToast } from '../../state/ui';
import { ActionError, Badge, Button, EmptyState, LoadError, Segmented, SkeletonRows, StatusBadge } from '../../ui/basics';
import { FileButton } from '../../ui/files';
import { SkillDrawer, useSkillSwitch } from './SkillDrawer';

type Filter = 'All' | Skill['status'] | 'Suggested';
const EMPTY: Record<Exclude<Filter, 'All'>, string> = {
  Ready: 'No skill is ready yet.', 'Needs setup': 'No skill needs setup.', Disabled: 'No skill is disabled.', Suggested: 'Nothing is suggested at the moment.',
};
/** A suggestion is only ever found under its own filter, so it can't be taken for a skill that is in use. */
const matches = (s: Skill, f: Filter) => (f === 'Suggested' ? s.stage === 'suggested' : s.stage !== 'suggested' && (f === 'All' || s.status === f));

export function Skills() {
  const skills = useQuery((api) => api.listSkills());
  const suggestions = useQuery((api) => api.settings()).data?.suggestions ?? false;
  const [filter, setFilter] = useState<Filter>('All');
  const [params, setParams] = useSearchParams();
  const add = useAction(async (api, file: File) => {
    const made = await api.importSkill(file);
    showToast(`${made.name} is a draft now. Test it, then send it for approval.`);
    open(made.id);
  });
  const open = (id?: string) => setParams(id ? { tab: 'skills', skill: id } : { tab: 'skills' }, { replace: true });
  const importButton = <FileButton accept=".md,.yaml,.yml,.zip,.skill" onFiles={([f]) => void add.go(f!)}><FileUp aria-hidden />Import a skill file</FileButton>;

  if (skills.error) return <LoadError title="Your skills couldn’t be opened" error={skills.error} retry={skills.retry} />;
  if (!skills.data) return <><p role="status" className="muted">Opening your skills...</p><SkeletonRows /></>;
  const shown = skills.data.filter((s) => matches(s, filter));
  const opened = skills.data.find((s) => s.id === params.get('skill'));
  const filters: Filter[] = ['All', 'Ready', 'Needs setup', 'Disabled', ...(suggestions ? ['Suggested' as const] : [])];
  return (
    <>
      <ActionError error={add.error} />
      {skills.data.length === 0 ? <EmptyState icon={ListChecks} action={importButton}>No skills yet. A skill is a set of steps an agent can follow for one kind of task.</EmptyState> : (
        <>
          <div className="filters">
            <Segmented<Filter> label="Status" value={filter} onChange={setFilter} options={filters.map((f) => ({ value: f, label: f }))} />
            <div className="push">{importButton}</div>
          </div>
          {shown.length === 0 ? <EmptyState icon={ListChecks} action={<Button onClick={() => setFilter('All')}>Show all skills</Button>}>{EMPTY[filter as keyof typeof EMPTY] ?? 'No skills yet.'}</EmptyState>
            : <ul className="glass-flat list" aria-label="Skills">{shown.map((s) => <SkillRow key={s.id} skill={s} onOpen={() => open(s.id)} />)}</ul>}
        </>
      )}
      {opened && <SkillDrawer key={opened.id} skill={opened} onClose={() => open()} />}
    </>
  );
}

function SkillRow({ skill: s, onOpen }: { skill: Skill; onOpen: () => void }) {
  const change = useSkillSwitch();
  const approved = s.stage === 'approved';
  return (
    <li className="row wraps" style={{ minHeight: 84 }}>
      <button type="button" className="doc-name" aria-haspopup="dialog" style={{ flexBasis: 280 }} onClick={onOpen}>
        <span className="stack g4">
          <span className="strong">{s.name}</span>
          <span className="muted small">{s.description}</span>
          <span className="muted small">{s.stage === 'suggested' ? s.reason : (s.agents.length ? `Used by ${s.agents.map((a) => a.name).join(', ')}` : 'No agent uses it yet')}</span>
        </span>
      </button>
      {s.stage === 'suggested' ? <Badge>Suggested</Badge> : <>{s.stage === 'draft' && <Badge>Draft</Badge>}<StatusBadge status={s.status} /></>}
      {approved
        ? <Button busy={change.busy} style={{ width: 96 }} aria-label={`${s.status === 'Disabled' ? 'Enable' : 'Disable'} ${s.name}`} onClick={() => void change.go(s)}>{s.status === 'Disabled' ? 'Enable' : 'Disable'}</Button>
        : <Button style={{ minWidth: 96 }} aria-label={`${s.stage === 'draft' ? 'Set up' : 'Open'} ${s.name}`} onClick={onOpen}>{s.stage === 'draft' ? 'Set up' : 'Open'}</Button>}
      <ActionError error={change.error} />
    </li>
  );
}
