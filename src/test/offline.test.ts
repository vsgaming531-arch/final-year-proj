import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = join(process.cwd(), 'src');
const files = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
  .map((f) => f.replaceAll('\\', '/'))
  .filter((f) => /\.(tsx?|css)$/.test(f) && !f.startsWith('test/') && !f.endsWith('.test.ts') && !f.endsWith('.test.tsx'));
const read = (f: string) => readFileSync(join(SRC, f), 'utf8');

/** `npm run build` runs this file first, so a match here fails the build. */
describe('the app stays offline', () => {
  const NETWORK = /\bfetch\b|XMLHttpRequest|WebSocket|EventSource|sendBeacon|RTCPeerConnection|importScripts|(https?|wss?):\/\/|url\(\s*['"]?\/\//;
  it('has files to check', () => expect(files.length).toBeGreaterThan(20));
  it.each(files)('%s makes no network request', (f) => {
    const hits = read(f).split('\n').filter((line) => NETWORK.test(line));
    expect(hits).toEqual([]);
  });
});

describe('screens use only the API interface', () => {
  const outside = files.filter((f) => /^(screens|ui|state|domain)\//.test(f) && !f.startsWith('screens/dev/'));
  it.each(outside)('%s does not import the mock', (f) => {
    expect(read(f)).not.toMatch(/from '[^']*(api\/mock|\/api|api\/index)'/);
  });
  it.each(files)('%s uses no Node modules', (f) => {
    expect(read(f)).not.toMatch(/from '(node:|fs|path|os|child_process)/);
  });
});
