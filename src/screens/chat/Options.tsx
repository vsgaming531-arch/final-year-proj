import { SlidersHorizontal } from 'lucide-react';
import { useQuery } from '../../api/hooks';
import { BIG_CHANGE, type AskBefore } from '../../domain/types';
import { setChatOptions, useChat, useChatOptions } from '../../state/chat';
import { Popover, SelectField, Switch } from '../../ui/basics';

/** How this one conversation works. */
export function Options() {
  return <Popover label="Options" icon={SlidersHorizontal}><Fields /></Popover>;
}
function Fields() {
  const { model = '', details, ask } = useChatOptions();
  const agentId = useChat((s) => (s.current === null ? undefined : s.agents[s.current]));
  const models = useQuery((api) => api.settings()).data?.models ?? [];
  const agent = useQuery((api) => api.listAgents()).data?.find((a) => a.id === agentId);
  // An agent that was only approved to look at files never changes any, so there is nothing to choose.
  const canChange = !agent || agent.access.some((a) => a.can.includes('change'));
  return (
    <div className="stack g16">
      <SelectField label="Model" value={model} onChange={(m) => setChatOptions({ model: m || undefined })} options={[{ value: '', label: 'Chosen for you' }, ...models.map((m) => ({ value: m.name, label: m.name }))]} />
      <SelectField label="Ask before changes" value={canChange ? ask : 'always'} disabled={!canChange} onChange={(a) => setChatOptions({ ask: a as AskBefore })}
        options={[{ value: 'always', label: 'Always' }, { value: 'big', label: 'Only for big changes' }]}
        help={canChange ? `A change to more than ${BIG_CHANGE} files is big. Programs and system settings always follow the rules in Settings.` : `${agent.name} was only approved to look at files, so it can’t change any.`} />
      <div><Switch label="Show details" on={details} onChange={(on) => setChatOptions({ details: on })} /><p className="muted small">Keeps every step open, also after the answer.</p></div>
    </div>
  );
}
