/**
 * Checks that text and control edges can be read on every glass surface, in both themes, with and without
 * transparency. Glass lets the backdrop through, so each pair is measured against the worst thing that can lie
 * behind it. Runs in `npm run build` and stops it below 4.5:1 for text or 3:1 for control edges.
 */
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../src/styles/tokens.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const VERBOSE = process.argv.includes('--all');

/** The tokens of one theme, in the order the browser applies them. */
function tokens(...selectors) {
  const found = {};
  for (const [, selector, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!selectors.includes(selector.trim())) continue;
    for (const part of body.split(';')) {
      const at = part.indexOf(':');
      if (at > 0) found[part.slice(0, at).trim()] = part.slice(at + 1).trim();
    }
  }
  return found;
}
const THEMES = { light: tokens('.orc'), dark: tokens('.orc', '.orc[data-theme="dark"]') };

function colour(value) {
  const hex = /^#([0-9a-f]{6})$/i.exec(value);
  if (hex) return [0, 2, 4].map((i) => parseInt(hex[1].slice(i, i + 2), 16)).concat(1);
  const rgba = /^rgba\(([^)]+)\)$/.exec(value);
  if (rgba) return rgba[1].split(',').map(Number);
  throw new Error(`Can’t read the colour ${value}`);
}
const clamp = (x) => Math.min(255, Math.max(0, x));
const mix = (top, under, part) => under.slice(0, 3).map((u, i) => top[i] * part + u * (1 - part));
const over = (top, under) => mix(top, under, top[3]);
const dim = (c, by) => c.map((x) => x * by);
/** The same sums as the CSS filter saturate(). */
const saturate = ([r, g, b], s) => [
  (0.213 + 0.787 * s) * r + (0.715 - 0.715 * s) * g + (0.072 - 0.072 * s) * b,
  (0.213 - 0.213 * s) * r + (0.715 + 0.285 * s) * g + (0.072 - 0.072 * s) * b,
  (0.213 - 0.213 * s) * r + (0.715 - 0.715 * s) * g + (0.072 + 0.928 * s) * b,
].map(clamp);
const light = (c) => {
  const [r, g, b] = c.map((x) => (x / 255 <= 0.04045 ? x / 255 / 12.92 : ((x / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => {
  const [hi, lo] = [light(a), light(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

const TEXT = ['--g-text', '--g-muted', '--accent', '--green', '--amber', '--red'];
const TINTS = { '--accent-soft': ['--g-text', '--g-muted', '--accent'], '--green-soft': ['--g-text', '--g-muted', '--green'], '--amber-soft': ['--g-text', '--g-muted', '--amber'], '--red-soft': ['--g-text', '--g-muted', '--red'] };

/** Every surface, as a list of the colours it can turn out to be. */
function glassSurfaces(t) {
  const c = (name) => colour(t[name]);
  const glow = Number(t['--glow']);
  // Where glows overlap the result lies between these, so the extremes are enough.
  const backdrop = [c('--bd-base').slice(0, 3), ...['a', 'b', 'c'].map((g) => mix(c(`--bd-glow-${g}`), c('--bd-base'), glow))];
  /** What a colour looks like through glass: the filters first, then the tint. */
  const through = (tint, dimmed) => (b) => over(c(tint), dim(saturate(b, Number(t['--saturate'])), Number(t[dimmed])).map(clamp));
  // The main panel has the tint and the dimming in one colour and no filter.
  const fill = t['--pane-fill'] === 'var(--glass)' ? '--glass' : '--pane-fill';
  const panel = [...backdrop.map(through('--glass', '--dim-pane')), ...backdrop.map((b) => over(c(fill), b))];
  const group = panel.map((p) => over(c('--glass'), p));
  const sheet = panel.map((p) => over(c('--glass-strong'), p));
  // Behind a floating layer there can also be a sheet of paper or a primary button. The blur is wider than a
  // button is tall, so at most 57% of the button's colour is left.
  const behind = [...panel, ...group, c('--paper').slice(0, 3), ...panel.map((p) => mix(c('--accent'), p, 0.57))];
  const dialog = behind.map((b) => over(c('--scrim'), b)).map(through('--glass-strong', '--dim-dialog'));
  const float = behind.map(through('--glass-strong', '--dim-float'));
  // Each of them also holds badges and hovered rows, groups and buttons, and fields.
  const inside = (list) => [...list, ...['--g-sunk', '--glass', '--g-well'].flatMap((tint) => list.map((b) => over(c(tint), b)))];
  const chosen = [...panel, ...group, ...panel.map((b) => over(c('--g-sunk'), b))].map((b) => over(c('--g-on'), b));
  return { 'chosen row': chosen, panel: inside(panel), group: inside(group), 'raised card': inside(sheet), dialog: inside(dialog), 'popover or toast': inside(float) };
}
const solidSurfaces = (t) => ({ 'solid surface': [colour(t['--surface']).slice(0, 3)], 'solid sunken': [colour(t['--sunken']).slice(0, 3)], 'solid page': [colour(t['--bg']).slice(0, 3)] });

const failures = [];
let pairs = 0;
function measure(theme, name, ink, surface, behind, limit) {
  const worst = Math.min(...behind.map((b) => ratio(ink, b)));
  pairs++;
  const line = `${theme}: ${name} on ${surface} is ${worst.toFixed(2)}:1, and needs ${limit}:1`;
  if (worst < limit) failures.push(line);
  else if (VERBOSE) console.log(line);
}
for (const [theme, t] of Object.entries(THEMES)) {
  const c = (name) => colour(t[name]).slice(0, 3);
  for (const [surface, behind] of Object.entries(glassSurfaces(t))) {
    for (const ink of surface === 'chosen row' ? TEXT.slice(0, 3) : TEXT) measure(theme, ink, c(ink), surface, behind, 4.5);
    // Edges of fields and switches, and the focus ring. The hairlines between rows only decorate.
    for (const edge of ['--g-field', '--accent']) measure(theme, `${edge} edge`, c(edge), surface, behind, 3);
  }
  for (const [surface, behind] of Object.entries(solidSurfaces(t))) {
    for (const ink of ['--text', '--muted', ...TEXT.slice(2)]) measure(theme, ink, c(ink), surface, behind, 4.5);
    for (const edge of ['--field', '--accent']) measure(theme, `${edge} edge`, c(edge), surface, behind, 3);
  }
  for (const [tint, inks] of Object.entries(TINTS)) for (const ink of [...inks, '--text', '--muted']) measure(theme, ink, c(ink), tint, [c(tint)], 4.5);
  for (const fill of ['--accent', '--accent-hover']) measure(theme, '--on-accent', c('--on-accent'), fill, [c(fill)], 4.5);
  measure(theme, '--paper-ink', c('--paper-ink'), '--paper', [c('--paper')], 4.5);
}
if (failures.length) {
  console.error(`Contrast is too low in ${failures.length} of ${pairs} pairs:\n${failures.join('\n')}`);
  process.exit(1);
}
console.log(`Contrast is high enough in all ${pairs} pairs.`);
