import { ApiError } from '../OrchestratorApi';
import type { MockState } from './state';

/** What a backup holds. The engine, the computer's details and the model files belong to one computer, so they stay there. */
export type BackupData = Omit<MockState, 'script' | 'system'> & { madeAt: string; counter: number };

const FORMAT = 'orchestrator-backup';
const VERSION = 1;
const ROUNDS = 600_000;

const toText = (bytes: Uint8Array) => {
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
};
const toBytes = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

async function keyFrom(password: string, salt: Uint8Array<ArrayBuffer>) {
  const typed = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ROUNDS }, typed, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

/** Locks everything with a password. The file holds nothing that can be read without it, apart from its format. */
export async function seal(data: BackupData, password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plain = new TextEncoder().encode(JSON.stringify(data, (_, value: unknown) => (value instanceof Map ? { $map: [...value] } : value)));
  const locked = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await keyFrom(password, salt), plain);
  return JSON.stringify({ format: FORMAT, version: VERSION, salt: toText(salt), iv: toText(iv), data: toText(new Uint8Array(locked)) });
}

/** Opens a backup. A file that was changed after it was made doesn't open either. */
export async function unseal(text: string, password: string): Promise<BackupData> {
  let file: { format?: unknown; version?: unknown; salt: string; iv: string; data: string };
  try {
    file = JSON.parse(text) as typeof file;
  } catch {
    throw new ApiError('not-found', 'This file can’t be read. Choose a backup that was made in Settings.');
  }
  if (file?.format !== FORMAT) throw new ApiError('not-found', 'This isn’t a backup. Choose a file that was made in Settings.');
  if (file.version !== VERSION) throw new ApiError('not-found', 'This backup was made by another version of Orchestrator, so it can’t be used here.');
  try {
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: toBytes(file.iv) }, await keyFrom(password, toBytes(file.salt)), toBytes(file.data));
    return JSON.parse(new TextDecoder().decode(plain), (_, value: unknown) => {
      const entries = (value as { $map?: [unknown, unknown][] } | null)?.$map;
      return entries ? new Map(entries) : value;
    }) as BackupData;
  } catch {
    throw new ApiError('password', 'That password doesn’t open this backup, or the file is damaged. Nothing was changed.');
  }
}
