import { create } from 'zustand';
import { refreshAll } from '../api/hooks';
import { messageOf, type OrchestratorApi } from '../api/OrchestratorApi';
import type { Doc, DocProgress, DocSource } from '../domain/types';
import { showToast } from './ui';

/** The newest progress of files being read. It goes on while other screens are open. */
export const useReading = create<{ docs: Record<string, Doc> }>(() => ({ docs: {} }));

const IN_PROGRESS: Doc['status'][] = ['queued', 'reading', 'indexing'];
export const isReading = (d: Doc) => IN_PROGRESS.includes(d.status);

async function follow(events: AsyncIterable<DocProgress>, onDoc?: (doc: Doc) => void) {
  const seen = new Set<string>();
  try {
    for await (const { doc } of events) {
      useReading.setState((s) => ({ docs: { ...s.docs, [doc.id]: doc } }));
      onDoc?.(doc);
      // The lists learn about a file when it first appears and when it is finished.
      if (!seen.has(doc.id) || !isReading(doc)) refreshAll();
      seen.add(doc.id);
    }
  } finally {
    useReading.setState((s) => ({ docs: Object.fromEntries(Object.entries(s.docs).filter(([id]) => !seen.has(id))) }));
    refreshAll();
  }
}
export const addFiles = (api: OrchestratorApi, files: File[], source: DocSource, onDoc?: (doc: Doc) => void) => follow(api.addDocuments(files, { source }), onDoc);
export const readAgain = (api: OrchestratorApi, id: string) => follow(api.readAgain(id));
/** Removes a document and offers to put it back. `then` hears whether it is in Documents now. */
export async function removeWithUndo(api: OrchestratorApi, doc: { id: string; name: string }, then: (kept: boolean) => void = () => {}) {
  await api.removeDocument(doc.id);
  refreshAll();
  then(false);
  showToast(`${doc.name} is removed from Documents.`, () => {
    api.restoreDocument(doc.id).then(
      () => { refreshAll(); then(true); showToast(`${doc.name} is back in Documents.`); },
      (e: unknown) => showToast(messageOf(e)),
    );
  });
}
export const resetReading = () => useReading.setState({ docs: {} });
