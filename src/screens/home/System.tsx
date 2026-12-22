import { Copy, Cpu, MonitorCog } from 'lucide-react';
import { useQuery } from '../../api/hooks';
import type { SystemInfo } from '../../domain/types';
import { showToast } from '../../state/ui';
import { Badge, Button, LoadError, ProgressBar } from '../../ui/basics';

const EVERY = 3000;

export function System() {
  const system = useQuery((api) => api.systemInfo(), '', EVERY);
  return (
    <section className="stack" aria-labelledby="system">
      <h2 id="system">System</h2>
      {system.data ? <SystemCard info={system.data} />
        : system.data === null ? <NotConnected />
        : system.error ? <LoadError part title="Can’t read system details" error={system.error} retry={system.retry} />
        : <><p className="sr" role="status">Opening the system details...</p><SystemSkeleton /></>}
    </section>
  );
}

function SystemSkeleton() {
  return (
    <div className="glass-flat pad stack g24" style={{ height: 444, overflow: 'hidden' }} aria-hidden>
      <span className="skel block" style={{ width: 180, height: 24 }} />
      <div className="meters">{[0, 1, 2].map((i) => <span className="skel block" key={i} style={{ height: 48 }} />)}</div>
      <div className="rule"><span className="skel block" style={{ width: 220, height: 24 }} /></div>
      <div className="rule stack">{['62%', '74%', '56%'].map((width) => <span className="skel block" key={width} style={{ width, height: 16 }} />)}</div>
    </div>
  );
}

function NotConnected() {
  return (
    <div className="glass-flat pad stack g8">
      <div className="cluster"><MonitorCog aria-hidden className="muted" /><h3 style={{ fontSize: 18 }}>This computer</h3><Badge>Not connected</Badge></div>
      <p className="muted">Processor, memory, disk and engine details show here once Orchestrator is connected to this computer.</p>
    </div>
  );
}

function SystemCard({ info }: { info: SystemInfo }) {
  const { cpu, memory, disk, engine } = info;
  const status = info.online ? 'Online' : 'Not responding';
  const details: [string, string][] = [
    ['Name', info.name], ['Status', status], ['Platform', info.platform], ['Operating system', info.os], ['Processor', info.processor], ['Orchestrator version', info.version],
  ];
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(details.map(([label, value]) => `${label}: ${value}`).join('\n'));
      showToast('Machine details copied.');
    } catch {
      showToast('The details couldn’t be copied. Select the text and copy it instead.');
    }
  };
  return (
    <div className="glass-flat pad stack g24">
      <div className="cluster">
        <MonitorCog aria-hidden className="muted" />
        <h3 style={{ fontSize: 18 }}>{info.name}</h3>
        <Badge tone={info.online ? 'ok' : 'bad'}>{status}</Badge>
        <span className="live push">Live</span>
      </div>
      <div className="meters">
        <Meter name="CPU" part={cpu.load / 100} text={`${cpu.load}% in use, ${cpu.cores} logical cores`} />
        <Meter name="Memory" part={memory.usedGB / memory.totalGB} text={`${memory.usedGB.toFixed(1)} GB used of ${memory.totalGB} GB`} />
        <Meter name="Disk" part={1 - disk.freeGB / disk.totalGB} text={`${disk.freeGB} GB available of ${disk.totalGB} GB`} />
      </div>
      <div className="cluster rule">
        <Cpu aria-hidden className="muted" />
        <h3>Local engine</h3>
        <Badge tone={engine.online ? 'ok' : 'bad'}>{engine.online ? 'Online' : 'Not running'}</Badge>
        <span className="push">{engine.model}, {engine.size}</span>
      </div>
      <div className="rule stack g8">
        <div className="cluster"><h3 className="grow">Machine details</h3><Button onClick={copy}><Copy aria-hidden />Copy</Button></div>
        <dl className="pairs">{details.map(([label, value]) => <div key={label}><dt className="muted">{label}</dt><dd>{value}</dd></div>)}</dl>
      </div>
    </div>
  );
}

function Meter({ name, part, text }: { name: string; part: number; text: string }) {
  return (
    <div className="stack g8">
      <h3>{name}</h3>
      <ProgressBar thin label={`${name} in use`} part={part} />
      <p className="muted small num">{text}</p>
    </div>
  );
}
