import type { AccessRule, AllowedProgram, KeepAwake, Permission, ProgramPolicy, ProgramRules, QuickKeys, Sensitivity, Settings } from './types';
import { PERMISSIONS } from './words';

/** How Orchestrator is set up, without anything that belongs to a person. A file someone may read and change by hand. */
export interface Config {
  suggestions?: boolean;
  documents?: { saveFromChat?: boolean; keepRemovedDays?: number };
  /** The backup model by name, because every computer numbers its own models. */
  fallback?: { on: boolean; model?: string };
  keepAwake?: KeepAwake;
  limits?: { agents?: number; words?: number };
  quickEntry?: { on: boolean; keys: QuickKeys };
  folders?: { folder: string; sensitivity: Sensitivity; can: Permission[] }[];
  apps?: { app: string; use: string; allowed: boolean }[];
  programs?: { policy: ProgramPolicy; list: Pick<AllowedProgram, 'name' | 'folder'>[] };
}

const FORMAT = 'orchestrator-config';
const VERSION = 1;
export const KEEP_DAYS = [7, 30, 90];
export const MAX_AGENTS = 20;
export const MIN_WORDS = 20;
export const MAX_WORDS = 10_000;
/** 0 means there is no limit. */
export const isAgentLimit = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 0 && (n as number) <= MAX_AGENTS;
export const isWordLimit = (n: unknown): n is number => n === 0 || (Number.isInteger(n) && (n as number) >= MIN_WORDS && (n as number) <= MAX_WORDS);
export const KEEP_AWAKE: KeepAwake[] = ['never', 'working', 'always'];
export const QUICK_KEYS: QuickKeys[] = ['Ctrl+Shift+Space', 'Ctrl+Space', 'Alt+Q'];

export function writeConfig(s: Omit<Settings, 'people'>, access: AccessRule[], programs: ProgramRules): string {
  const config: Config = {
    suggestions: s.suggestions,
    documents: s.documents,
    fallback: { on: s.fallback.on, model: s.models.find((m) => m.id === s.fallback.modelId)?.name },
    keepAwake: s.keepAwake,
    limits: s.limits,
    quickEntry: s.quickEntry,
    folders: access.flatMap((r) => (r.kind === 'folder' ? [{ folder: r.folder, sensitivity: r.sensitivity, can: r.can }] : [])),
    apps: access.flatMap((r) => (r.kind === 'app' ? [{ app: r.app, use: r.use, allowed: r.allowed }] : [])),
    programs: { policy: programs.policy, list: programs.list.map(({ name, folder }) => ({ name, folder })) },
  };
  return JSON.stringify({ format: FORMAT, version: VERSION, ...config }, null, 2);
}

/** What is wrong with a file, in plain words. */
export class ConfigProblem extends Error {}

/** Reads a file and checks every value, so nothing unexpected ever reaches the settings. */
export function readConfig(text: string): Config {
  let data: unknown;
  try {
    data = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    throw new ConfigProblem('This file can’t be read. Choose a configuration file that was saved from Settings.');
  }
  const record = (value: unknown, name: string): Record<string, unknown> => {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) throw wrong(name);
    return value as Record<string, unknown>;
  };
  const wrong = (name: string) => new ConfigProblem(`The value of “${name}” in this file isn’t one that Orchestrator knows. Nothing was changed.`);
  /** Undefined when it is left out, and refused when it is there but wrong. */
  const take = <T>(from: Record<string, unknown>, key: string, ok: (v: unknown) => boolean, name = key): T | undefined => {
    if (from[key] === undefined) return undefined;
    if (!ok(from[key])) throw wrong(name);
    return from[key] as T;
  };
  const need = <T>(from: Record<string, unknown>, key: string, ok: (v: unknown) => boolean, name = key): T => {
    const value = take<T>(from, key, ok, name);
    if (value === undefined) throw wrong(name);
    return value;
  };
  const list = <T>(from: Record<string, unknown>, key: string, name: string, read: (item: Record<string, unknown>) => T): T[] | undefined =>
    take<unknown[]>(from, key, Array.isArray, name)?.map((item) => read(record(item, name)));
  const bool = (v: unknown) => typeof v === 'boolean';
  const word = (v: unknown) => typeof v === 'string' && v.trim() !== '' && v.length <= 200;
  const oneOf = (values: readonly unknown[]) => (v: unknown) => values.includes(v);

  const file = typeof data === 'object' && data !== null ? (data as Record<string, unknown>) : {};
  if (file.format !== FORMAT) throw new ConfigProblem('This isn’t a configuration file. Choose one that was saved from Settings.');
  if (file.version !== VERSION) throw new ConfigProblem('This file was made by another version of Orchestrator, so it can’t be used here.');
  const part = (key: string) => (file[key] === undefined ? undefined : record(file[key], key));
  const [documents, fallback, limits, quickEntry, programs] = ['documents', 'fallback', 'limits', 'quickEntry', 'programs'].map(part);
  return {
    suggestions: take(file, 'suggestions', bool),
    documents: documents && { saveFromChat: take(documents, 'saveFromChat', bool), keepRemovedDays: take(documents, 'keepRemovedDays', oneOf(KEEP_DAYS)) },
    fallback: fallback && { on: need(fallback, 'on', bool, 'fallback'), model: take(fallback, 'model', word, 'fallback') },
    keepAwake: take(file, 'keepAwake', oneOf(KEEP_AWAKE)),
    limits: limits && { agents: take(limits, 'agents', isAgentLimit, 'limits'), words: take(limits, 'words', isWordLimit, 'limits') },
    quickEntry: quickEntry && { on: need(quickEntry, 'on', bool, 'quickEntry'), keys: need(quickEntry, 'keys', oneOf(QUICK_KEYS), 'quickEntry') },
    folders: list(file, 'folders', 'folders', (f) => ({
      folder: need<string>(f, 'folder', word, 'folders').trim(),
      sensitivity: need<Sensitivity>(f, 'sensitivity', oneOf(['Normal', 'Confidential']), 'folders'),
      can: [...new Set(need<Permission[]>(f, 'can', (v) => Array.isArray(v) && v.every(oneOf(PERMISSIONS)), 'folders'))],
    })),
    apps: list(file, 'apps', 'apps', (a) => ({
      app: need<string>(a, 'app', word, 'apps').trim(), use: need<string>(a, 'use', (v) => typeof v === 'string' && v.length <= 200, 'apps'), allowed: need<boolean>(a, 'allowed', bool, 'apps'),
    })),
    programs: programs && {
      policy: need(programs, 'policy', oneOf(['ask', 'list', 'never']), 'programs'),
      list: list(programs, 'list', 'programs', (p) => ({ name: need<string>(p, 'name', word, 'programs').trim(), folder: need<string>(p, 'folder', word, 'programs').trim() })) ?? [],
    },
  };
}
