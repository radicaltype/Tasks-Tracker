import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import type { Task } from '../types';
import { getGoogleTasksToken, NeedsConsentError, revokeGoogleTasksAccess } from '../lib/googleTasks/auth';
import { loadState, saveState, updateState, emptyState, type SyncState } from '../lib/googleTasks/store';
import { syncGoogleTasks, localFp, fetchTaskLists, type SyncSummary } from '../lib/googleTasks/sync';
import type { GTaskList } from '../lib/googleTasks/api';

const AUTO_SYNC_EVERY_MS = 5 * 60 * 1000; // every 5 minutes while the app is open
const AFTER_EDIT_DELAY_MS = 4000; // shortly after a change in the app

export type SyncStatus = 'disconnected' | 'idle' | 'syncing' | 'error' | 'needs_reconnect';

interface Options {
  user: User | null;
  tasks: Task[];
  onRemoteCompleted?: (task: Task) => Promise<void>;
}

export function useGoogleTasksSync({ user, tasks, onRemoteCompleted }: Options) {
  const uid = user?.uid;
  const [state, setState] = useState<SyncState>(() => (uid ? loadState(uid) : emptyState()));
  const [status, setStatus] = useState<SyncStatus>('disconnected');
  const [lastSummary, setLastSummary] = useState<SyncSummary | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [lists, setLists] = useState<GTaskList[]>([]);
  const lastEditSyncAt = useRef<number>(0);
  const onRemoteCompletedRef = useRef(onRemoteCompleted);
  onRemoteCompletedRef.current = onRemoteCompleted;

  // Reload saved state when the account changes or another part of the app saves it.
  useEffect(() => {
    if (!uid) {
      setState(emptyState());
      setStatus('disconnected');
      return;
    }
    const refresh = () => setState(loadState(uid));
    refresh();
    const handler = (e: Event) => {
      if ((e as CustomEvent).detail?.uid === uid) refresh();
    };
    window.addEventListener('gtasks-sync-state', handler);
    return () => window.removeEventListener('gtasks-sync-state', handler);
  }, [uid]);

  useEffect(() => {
    if (!state.connected) setStatus('disconnected');
    else setStatus((s) => (s === 'disconnected' ? 'idle' : s));
  }, [state.connected]);

  // True when a task was added, edited or deleted in the app since the last sync.
  const hasLocalChanges = useMemo(() => {
    if (!state.connected) return false;
    const links = state.links;
    const linkCount = Object.keys(links).length;
    if (tasks.length === 0 && linkCount > 0) return false; // tasks not loaded yet
    const ids = new Set<string>();
    for (const t of tasks) {
      ids.add(t.id);
      const link = links[t.id];
      if (t.archived) {
        if (link) return true; // needs taking out of Google Tasks
        continue;
      }
      if (!link) {
        if (!t.completed) return true;
      } else if (localFp(t) !== link.localFp) {
        return true;
      }
    }
    for (const id of Object.keys(links)) if (!ids.has(id)) return true;
    return false;
  }, [tasks, state.links, state.connected]);

  const runSync = useCallback(
    async (interactive: boolean) => {
      if (!uid) return;
      if (!loadState(uid).connected) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      setStatus('syncing');
      setErrorMessage(null);
      try {
        const summary = await syncGoogleTasks({
          uid,
          interactive,
          onRemoteCompleted: (t) => onRemoteCompletedRef.current?.(t) ?? Promise.resolve(),
        });
        setLastSummary(summary);
        if (summary.errors.length) {
          setStatus('error');
          setErrorMessage(summary.errors[0]);
        } else {
          setStatus('idle');
        }
      } catch (err: any) {
        if (err instanceof NeedsConsentError) {
          setStatus('needs_reconnect');
          setErrorMessage('Tap Connect to approve Google Tasks access again.');
        } else {
          setStatus('error');
          setErrorMessage(err?.message || String(err));
          updateState(uid, (s) => ({ ...s, lastError: err?.message || String(err) }));
        }
      }
    },
    [uid]
  );

  // Connect: ask Google for Tasks access, then sync right away.
  const connect = useCallback(async () => {
    if (!uid) return;
    setErrorMessage(null);
    try {
      const current = loadState(uid);
      const token = await getGoogleTasksToken(true, current.email);
      saveState(uid, { ...current, connected: true, email: token.email || current.email });
      setStatus('idle');
      await runSync(true);
      try {
        setLists(await fetchTaskLists(uid, false));
      } catch {
        // list picker is optional
      }
    } catch (err: any) {
      setStatus(loadState(uid).connected ? 'error' : 'disconnected');
      setErrorMessage(err?.message || String(err));
    }
  }, [uid, runSync]);

  // Disconnect: stop syncing and forget links. Tasks on both sides stay as they are.
  const disconnect = useCallback(async () => {
    if (!uid) return;
    const current = loadState(uid);
    try {
      const token = await getGoogleTasksToken(false, current.email);
      await revokeGoogleTasksAccess(token.accessToken);
    } catch {
      // Already not authorized; nothing to revoke.
    }
    saveState(uid, emptyState());
    setLists([]);
    setLastSummary(null);
    setErrorMessage(null);
    setStatus('disconnected');
  }, [uid]);

  /** Forget which tasks are paired (next sync re-links by title). */
  const resetLinks = useCallback(() => {
    if (!uid) return;
    updateState(uid, (s) => ({ ...s, links: {}, localEdits: {}, lastError: undefined }));
  }, [uid]);

  const setDefaultList = useCallback(
    (listId: string) => {
      if (!uid) return;
      updateState(uid, (s) => ({ ...s, defaultListId: listId }));
    },
    [uid]
  );

  const loadLists = useCallback(async () => {
    if (!uid || !loadState(uid).connected) return;
    try {
      setLists(await fetchTaskLists(uid, false));
    } catch (err: any) {
      if (err instanceof NeedsConsentError) setStatus('needs_reconnect');
    }
  }, [uid]);

  // Automatic sync: on open, every few minutes, when the app comes back to the
  // front, and shortly after tasks change in the app.
  useEffect(() => {
    if (!uid || !state.connected) return;
    runSync(false);
    const timer = window.setInterval(() => runSync(false), AUTO_SYNC_EVERY_MS);
    const onVisible = () => {
      if (document.visibilityState === 'visible') runSync(false);
    };
    const onOnline = () => runSync(false);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', onOnline);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onOnline);
    };
  }, [uid, state.connected, runSync]);

  useEffect(() => {
    if (!uid || !state.connected || !hasLocalChanges) return;
    // Wait a few seconds so quick edits go together, and never more often than
    // every 15 seconds (so a change Google keeps refusing doesn't loop).
    const sinceLast = Date.now() - lastEditSyncAt.current;
    const delay = Math.max(AFTER_EDIT_DELAY_MS, 15000 - sinceLast);
    const t = window.setTimeout(() => {
      lastEditSyncAt.current = Date.now();
      runSync(false);
    }, delay);
    return () => window.clearTimeout(t);
  }, [hasLocalChanges, tasks, uid, state.connected, runSync]);

  return {
    connected: state.connected,
    email: state.email,
    lastSyncAt: state.lastSyncAt,
    defaultListId: state.defaultListId,
    linkedCount: Object.keys(state.links).length,
    status,
    errorMessage,
    lastSummary,
    lists,
    connect,
    disconnect,
    syncNow: () => runSync(true),
    resetLinks,
    setDefaultList,
    loadLists,
  };
}

export type GoogleTasksSyncController = ReturnType<typeof useGoogleTasksSync>;
