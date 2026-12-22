import type { Doc, DocSource } from '../../domain/types';
import { formatDay, formatMB, plural } from '../../domain/words';

export const SOURCE_WORDS: Record<DocSource, string> = { upload: 'Uploaded', chat: 'From chat' };
/** "96 pages, 19 MB, added yesterday". The pages are left out until they are counted. */
export function docMeta(d: Doc) {
  const day = formatDay(d.addedAt);
  return `${d.pageCount ? `${plural(d.pageCount, 'page')}, ` : ''}${formatMB(d.sizeMB)}, ${d.madeByYou ? 'made by you' : 'added'} ${/^\d/.test(day) ? day : day.toLowerCase()}`;
}
/** How far a file is, from 0 to 1. Undefined when there is nothing to wait for. */
export function partDone(d: Doc): number | undefined {
  if (d.status === 'reading' && d.pageCount && d.pagesRead !== undefined) return d.pagesRead / d.pageCount;
  if (d.status === 'indexing') return d.indexed ?? 0;
}
