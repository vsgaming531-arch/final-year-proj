import type { Model, RunResult } from './types';
import { plural } from './words';

const wordsIn = (text: string) => text.split(/\s+/).filter(Boolean);

/** Shortens an answer to a number of words, and says so in the answer. Files that were written are never cut. 0 means no limit. */
export function shortenAnswer(result: RunResult, limit: number): RunResult {
  if (result.kind !== 'answer' || !limit) return result;
  let left = limit;
  let cut = false;
  const take = (text: string) => {
    const words = wordsIn(text);
    if (words.length <= left) {
      left -= words.length;
      return text;
    }
    cut = true;
    const kept = words.slice(0, left).join(' ');
    left = 0;
    return kept && `${kept}...`;
  };
  const summary = take(result.summary);
  // What was found keeps its order, so the most important part is what stays.
  const findings = result.findings.flatMap((f) => {
    if (left === 0) {
      cut = true;
      return [];
    }
    const title = take(f.title);
    return [{ ...f, title, text: take(f.text) }];
  });
  return cut ? { ...result, summary, findings, shortened: { words: limit, leftOut: result.findings.length - findings.length } } : result;
}

/** "4.7 GB" as a number of GB. Undefined when the size isn't known. */
export function sizeInGB(size: string): number | undefined {
  const [, number, unit] = /^([\d.]+)\s*(GB|MB|KB)$/i.exec(size.trim()) ?? [];
  return number && unit ? Number(number) / { GB: 1, MB: 1000, KB: 1_000_000 }[unit.toUpperCase() as 'GB' | 'MB' | 'KB'] : undefined;
}
/** Windows and other programs need the rest. */
const MODEL_SHARE = 0.75;
/** Why a model can't work in this much memory. */
export function tooBig(model: Model, totalGB: number): string | undefined {
  const size = sizeInGB(model.size);
  if (size === undefined || size <= totalGB * MODEL_SHARE) return undefined;
  return `It needs ${model.size} of memory, and this computer has ${totalGB} GB in total.`;
}
export const agentLimitText = (n: number) => (n === 0 ? 'No limit' : plural(n, 'agent'));
