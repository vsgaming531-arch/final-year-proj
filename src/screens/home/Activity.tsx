import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useQuery } from '../../api/hooks';
import type { Usage, UsageRange } from '../../domain/types';
import { formatCount, formatDay, formatSeconds, plural } from '../../domain/words';
import { LoadError, Segmented } from '../../ui/basics';

const RANGES: { value: `${UsageRange}`; label: string }[] = [{ value: '7', label: '7 days' }, { value: '14', label: '14 days' }, { value: '30', label: '30 days' }];
const PLOT = 132;
const TOP = 24;
const LABELS = 26;

/** Runs per day, with three numbers about the same days. */
export function Activity() {
  const [range, setRange] = useState<UsageRange>(14);
  const usage = useQuery((api) => api.usage(range), String(range));
  const data = usage.data;
  const total = data?.days.reduce((n, d) => n + d.runs, 0) ?? 0;
  return (
    <section aria-labelledby="usage" className="usage">
      <div className="cluster">
        <h3 id="usage" className="grow">Activity, last {range} days</h3>
        <Segmented label="Days to show" value={`${range}`} options={RANGES} onChange={(r) => setRange(Number(r) as UsageRange)} />
      </div>
      {usage.error ? <LoadError part title="The activity couldn’t be opened" error={usage.error} retry={usage.retry} />
        : !data ? <div className="usage-body"><p className="sr" role="status">Opening the activity...</p><span className="skel grow" style={{ height: TOP + PLOT + LABELS }} aria-hidden /></div>
        : total === 0 ? <p className="muted usage-none">No activity yet.</p>
        : (
          <div className="usage-body">
            <Chart days={data.days} />
            <dl className="usage-facts">
              <div><dt className="muted small">Words used</dt><dd className="num">{formatCount(data.words)}</dd></div>
              <div><dt className="muted small">Average run time</dt><dd className="num">{data.averageSeconds ? formatSeconds(data.averageSeconds) : 'Not known yet'}</dd></div>
              <div><dt className="muted small">Busiest agent</dt><dd>{data.busiest?.agent}<span className="muted small block">{plural(data.busiest?.runs ?? 0, 'run')}</span></dd></div>
            </dl>
          </div>
        )}
    </section>
  );
}

function useWidth() {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!box.current || !('ResizeObserver' in window)) return;
    const watch = new ResizeObserver(([entry]) => setWidth(entry!.contentRect.width));
    watch.observe(box.current);
    return () => watch.disconnect();
  }, []);
  return { box, width: width || 640 };
}

const dateOf = (day: string) => {
  const [y = 0, m = 1, d = 1] = day.split('-').map(Number);
  return new Date(y, m - 1, d, 12).toISOString();
};

/** One bar for each day. The pointer or the arrow keys read out a day, and a table holds the same numbers for screen readers. */
function Chart({ days }: { days: Usage['days'] }) {
  const { box, width } = useWidth();
  const [at, setAt] = useState<number | null>(null);
  const most = Math.max(...days.map((d) => d.runs));
  const band = width / days.length;
  const bar = Math.min(24, band - 2);
  const height = (runs: number) => (runs === 0 ? 0 : Math.max(4, (runs / most) * PLOT));
  const x = (i: number) => i * band + (band - bar) / 2;
  const floor = TOP + PLOT;
  // Dates are written from today backwards, as many as fit.
  const every = Math.ceil(72 / band);
  const named = (i: number) => (days.length - 1 - i) % every === 0;
  // The busiest day has its number on it, so the height of the others can be judged.
  const top = days.findIndex((d) => d.runs === most);
  const onKeyDown = (e: KeyboardEvent) => {
    const from = at ?? days.length;
    const to = { ArrowLeft: Math.max(0, from - 1), ArrowRight: Math.min(days.length - 1, from + 1), Home: 0, End: days.length - 1 }[e.key];
    if (e.key === 'Escape') setAt(null);
    if (to === undefined) return;
    e.preventDefault();
    setAt(to);
  };
  const day = at === null ? undefined : days[at];
  return (
    <div className="chart" ref={box}>
      <div tabIndex={0} role="group" aria-label="Runs per day. Use the arrow keys to read each day." onKeyDown={onKeyDown} onBlur={() => setAt(null)} onPointerLeave={() => setAt(null)}>
        <svg width="100%" height={floor + LABELS} aria-hidden focusable="false">
          {days.map((d, i) => {
            const h = height(d.runs);
            const r = Math.min(4, bar / 2);
            return (
              <g key={d.day} onPointerEnter={() => setAt(i)}>
                <rect x={i * band} y="0" width={band} height={floor + LABELS} fill="transparent" />
                {h > 0 && <path className={at === null || at === i ? 'chart-bar' : 'chart-bar faded'} d={`M${x(i)} ${floor}V${floor - h + r}Q${x(i)} ${floor - h} ${x(i) + r} ${floor - h}H${x(i) + bar - r}Q${x(i) + bar} ${floor - h} ${x(i) + bar} ${floor - h + r}V${floor}Z`} />}
                {i === top && at === null && <text className="chart-value" x={i * band + band / 2} y={floor - h - 8} textAnchor="middle">{d.runs}</text>}
                {named(i) && <text className="chart-date" x={i * band + band / 2} y={floor + 19} textAnchor={i === days.length - 1 && band < 60 ? 'end' : 'middle'} dx={i === days.length - 1 && band < 60 ? band / 2 : 0}>{formatDay(dateOf(d.day))}</text>}
              </g>
            );
          })}
          <line className="chart-floor" x1="0" x2={width} y1={floor + 0.5} y2={floor + 0.5} />
        </svg>
        <p className="sr" role="status">{day && `${formatDay(dateOf(day.day))}: ${plural(day.runs, 'run')}`}</p>
        {day && <div className="chart-tip" aria-hidden style={{ left: Math.min(width - 60, Math.max(60, (at! + 0.5) * band)), bottom: LABELS + height(day.runs) + 8 }}><b>{plural(day.runs, 'run')}</b><span className="muted">{formatDay(dateOf(day.day))}</span></div>}
      </div>
      <table className="sr">
        <caption>Runs per day</caption>
        <thead><tr><th scope="col">Day</th><th scope="col">Runs</th></tr></thead>
        <tbody>{days.map((d) => <tr key={d.day}><th scope="row">{formatDay(dateOf(d.day))}</th><td>{d.runs}</td></tr>)}</tbody>
      </table>
    </div>
  );
}
