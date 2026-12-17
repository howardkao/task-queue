import { useSyncExternalStore } from 'react';

/**
 * Completing a task is held for a few seconds so it can be undone. The row stays
 * where it is (shown as done) until the completion is committed, which also keeps
 * the list from shifting under a second tap.
 */
export const COMPLETE_UNDO_WINDOW_MS = 4500;

export interface PendingComplete {
  id: string;
  title: string;
}

interface Entry extends PendingComplete {
  timer: ReturnType<typeof setTimeout>;
  commit: () => Promise<unknown> | void;
  /** True once the undo window has closed and the completion is being saved. */
  committing: boolean;
}

const entries = new Map<string, Entry>();
const listeners = new Set<() => void>();
let snapshot: PendingComplete[] = [];
let undoableSnapshot: PendingComplete[] = [];

function emit() {
  const all = [...entries.values()];
  snapshot = all.map(({ id, title }) => ({ id, title }));
  undoableSnapshot = all.filter((entry) => !entry.committing).map(({ id, title }) => ({ id, title }));
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function commitEntry(id: string) {
  const entry = entries.get(id);
  if (!entry || entry.committing) return;
  clearTimeout(entry.timer);
  entry.committing = true;
  emit();
  // Keep the row shown as done until the save and refetch finish, so it never flashes back.
  Promise.resolve()
    .then(() => entry.commit())
    .catch(() => {})
    .finally(() => {
      entries.delete(id);
      emit();
    });
}

/** Mark a task done now and commit it after the undo window. Tapping again on a pending task undoes it. */
export function requestComplete(id: string, title: string, commit: () => Promise<unknown> | void) {
  if (entries.has(id)) {
    undoComplete(id);
    return;
  }
  const timer = setTimeout(() => commitEntry(id), COMPLETE_UNDO_WINDOW_MS);
  entries.set(id, { id, title, timer, commit, committing: false });
  emit();
}

export function undoComplete(id: string) {
  const entry = entries.get(id);
  if (!entry || entry.committing) return;
  clearTimeout(entry.timer);
  entries.delete(id);
  emit();
}

/** Commit everything immediately, e.g. when the page is being hidden or closed. */
export function flushPendingCompletes() {
  [...entries.keys()].forEach(commitEntry);
}

/** Every task currently shown as done (inside the undo window or being saved). */
export function usePendingCompletes(): PendingComplete[] {
  return useSyncExternalStore(subscribe, () => snapshot, () => snapshot);
}

/** Only the tasks that can still be undone. */
export function useUndoableCompletes(): PendingComplete[] {
  return useSyncExternalStore(subscribe, () => undoableSnapshot, () => undoableSnapshot);
}

export function useIsPendingComplete(id: string): boolean {
  return usePendingCompletes().some((entry) => entry.id === id);
}

/** Row styling for a task that is done but still inside its undo window. */
export const pendingCompleteRowStyle = {
  opacity: 0.45,
  textDecoration: 'line-through',
} as const;
