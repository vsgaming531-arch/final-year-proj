import { initialsOf } from '../domain/words';

/** Shapes on a 64 by 64 field. */
const SHAPES = [
  <rect key="square" x="6" y="6" width="52" height="52" rx="15" />,
  <path key="egg" d="M32 4C44 4 54 21 54 37C54 51 45 60 32 60S10 51 10 37C10 21 20 4 32 4Z" />,
  <path key="pentagon" d="M23.9 10.9Q32 5 40.1 10.9L51.5 19.2Q59.6 25 56.5 34.5L52.1 48Q49 57.5 39 57.5L25 57.5Q15 57.5 11.9 48L7.5 34.5Q4.4 25 12.5 19.2Z" />,
  <rect key="squircle" x="8" y="8" width="48" height="48" rx="19" transform="rotate(14 32 32)" />,
  <circle key="circle" cx="32" cy="32" r="28" />,
];
const FILLS = 6;

/** The same number for the same text, spread out so that similar ids look different. */
function numberOf(text: string): number {
  let h = 29;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return (h ^ (h >>> 16)) >>> 0;
}

/** A small face drawn from the agent's id. It only decorates: the name is always beside it. */
export function AgentAvatar({ id, look }: { id: string; look?: 'draft' | 'suspended' }) {
  const n = numberOf(id);
  const shape = n % SHAPES.length;
  const fill = (Math.floor(n / 5) % FILLS) + 1;
  const apart = 6 + (Math.floor(n / 30) % 5);
  const tilt = (Math.floor(n / 150) % 7) * 3 - 9;
  return (
    <svg className={look ? `avatar-face ${look}` : 'avatar-face'} viewBox="0 0 64 64" width="64" height="64" aria-hidden="true" focusable="false">
      <g fill={`var(--face-${fill})`}>{SHAPES[shape]}</g>
      <g fill="var(--face-eye)" transform={`rotate(${tilt} 32 32)`}>
        <ellipse cx={32 - apart} cy="31" rx="2.8" ry="4.4" />
        <ellipse cx={32 + apart} cy="31" rx="2.8" ry="4.4" />
      </g>
    </svg>
  );
}

/** The faces a person can choose from. They are drawn the same way as those of the agents. */
export const FACES = Array.from({ length: 12 }, (_, i) => `face-${i + 1}`);

/** The face someone chose, or their initials. It only decorates: the name is always beside it. */
export function PersonAvatar({ name, avatar, small }: { name: string; avatar?: string; small?: boolean }) {
  return <span className={small ? 'avatar small-avatar' : 'avatar'} aria-hidden>{avatar ? <AgentAvatar id={avatar} /> : initialsOf(name)}</span>;
}
