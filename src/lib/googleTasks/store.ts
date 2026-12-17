/**
 * What the sync remembers on this device, per Tasks-Tracker account.
 *
 * Kept in localStorage instead of Firestore, so no Firestore rules change is
 * needed. Each link pairs one Tasks-Tracker task with one Google task and
 * records what both looked like after the last sync, so the next sync can
 * tell which side changed.
 */

export interface SyncLink {
  localId: string;
  remoteId: string;
  listId: string;
  localFp: string; // fingerprint of the Tasks-Tracker task at last sync
  remoteFp: string; // fingerprint of the Google task at last sync
  remoteUpdated?: string;
}

export interface SyncState {
  connected: boolean;
  email?: string;
  defaultListId?: string; // where new Tasks-Tracker tasks go
  links: Record<string, SyncLink>; // keyed by localId
  localEdits: Record<string, string>; // localId -> ISO time of last edit made in the app
  lastSyncAt?: string;
  lastError?: string;
}

const key = (uid: string) => `gtasks-sync:v1:${uid}`;

export function emptyState(): SyncState {
  return { connected: false, links: {}, localEdits: {} };
}

export function loadState(uid: string): SyncState {
  try {
    const raw = localStorage.getItem(key(uid));
    if (!raw) return emptyState();
    const parsed = JSON.parse(raw);
    return {
      ...emptyState(),
      ...parsed,
      links: parsed.links || {},
      localEdits: parsed.localEdits || {},
    };
  } catch {
    return emptyState();
  }
}

export function saveState(uid: string, state: SyncState): void {
  try {
    localStorage.setItem(key(uid), JSON.stringify(state));
  } catch (err) {
    console.warn('Could not save Google Tasks sync state', err);
  }
  window.dispatchEvent(new CustomEvent('gtasks-sync-state', { detail: { uid } }));
}

export function updateState(uid: string, fn: (s: SyncState) => SyncState | void): SyncState {
  const current = loadState(uid);
  const next = fn(current) || current;
  saveState(uid, next);
  return next;
}

/** Called when the person edits a task in the app, so conflicts can go to the newest edit. */
export function markLocalEdit(uid: string, taskId: string): void {
  const state = loadState(uid);
  if (!state.connected) return;
  state.localEdits[taskId] = new Date().toISOString();
  saveState(uid, state);
}
