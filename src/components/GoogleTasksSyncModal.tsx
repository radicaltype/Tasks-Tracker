import { useEffect, useState } from 'react';
import { X, RefreshCw, Link2, Unlink, CheckCircle2, AlertCircle, ListChecks, RotateCcw } from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import { cn } from '../lib/utils';
import type { GoogleTasksSyncController } from '../hooks/useGoogleTasksSync';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  sync: GoogleTasksSyncController;
}

export default function GoogleTasksSyncModal({ isOpen, onClose, sync }: Props) {
  const [busy, setBusy] = useState<null | 'connect' | 'sync' | 'disconnect'>(null);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);

  useEffect(() => {
    if (isOpen && sync.connected) sync.loadLists();
    if (!isOpen) setConfirmDisconnect(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, sync.connected]);

  if (!isOpen) return null;

  const run = async (kind: 'connect' | 'sync' | 'disconnect', fn: () => Promise<void>) => {
    setBusy(kind);
    try {
      await fn();
    } finally {
      setBusy(null);
    }
  };

  const s = sync.lastSummary;
  const changes = s
    ? [
        s.pulledNew && `${s.pulledNew} added from Google`,
        s.pushedNew && `${s.pushedNew} added to Google`,
        s.pulledUpdates && `${s.pulledUpdates} updated from Google`,
        s.pushedUpdates && `${s.pushedUpdates} updated in Google`,
        s.deletedLocal && `${s.deletedLocal} removed here`,
        s.deletedRemote && `${s.deletedRemote} removed from Google`,
        s.linkedExisting && `${s.linkedExisting} matched by title`,
      ].filter(Boolean)
    : [];

  return (
    <div className="fixed inset-0 z-50 safe-overlay flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
      <div className="bg-white w-full max-w-md rounded-3xl shadow-2xl border border-neutral-200 overflow-hidden flex flex-col max-h-[90vh]">
        <div className="flex items-center justify-between p-5 border-b border-neutral-100">
          <div className="flex items-center gap-2">
            <ListChecks size={20} className="text-blue-600" />
            <h2 className="text-lg font-black text-neutral-900 tracking-tight">Google Tasks Sync</h2>
          </div>
          <button onClick={onClose} className="p-2 rounded-full hover:bg-neutral-100 text-neutral-400" title="Close">
            <X size={18} />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4 text-sm text-neutral-700">
          {!sync.connected ? (
            <>
              <p>
                Connect your Google account to keep Tasks-Tracker and Google Tasks in step. New tasks, edits,
                ticked-off tasks and deletions go both ways.
              </p>
              <ul className="text-xs text-neutral-500 list-disc pl-5 space-y-1">
                <li>Synced: title, description (Google "details"), due date, and done.</li>
                <li>Google only keeps the date, so due times stay in Tasks-Tracker.</li>
                <li>On the first sync, only tasks that aren't done yet are copied across.</li>
                <li>Archived tasks are removed from Google Tasks and come back if you unarchive them.</li>
              </ul>
              <button
                disabled={busy !== null}
                onClick={() => run('connect', sync.connect)}
                className="w-full flex items-center justify-center gap-2 bg-neutral-900 text-white font-bold rounded-2xl py-3 disabled:opacity-60"
              >
                {busy === 'connect' ? <RefreshCw size={16} className="animate-spin" /> : <Link2 size={16} />}
                Connect Google Tasks
              </button>
            </>
          ) : (
            <>
              <div className="flex items-start gap-3 bg-neutral-50 rounded-2xl p-4">
                {sync.status === 'error' || sync.status === 'needs_reconnect' ? (
                  <AlertCircle size={18} className="text-amber-600 mt-0.5 shrink-0" />
                ) : (
                  <CheckCircle2 size={18} className="text-emerald-600 mt-0.5 shrink-0" />
                )}
                <div className="min-w-0">
                  <div className="font-bold text-neutral-900 truncate">
                    Connected{sync.email ? ` as ${sync.email}` : ''}
                  </div>
                  <div className="text-xs text-neutral-500">
                    {sync.status === 'syncing'
                      ? 'Syncing now…'
                      : sync.lastSyncAt
                        ? `Last synced ${formatDistanceToNow(new Date(sync.lastSyncAt), { addSuffix: true })}`
                        : 'Not synced yet'}
                    {' · '}
                    {sync.linkedCount} linked task{sync.linkedCount === 1 ? '' : 's'}
                  </div>
                  {changes.length > 0 && sync.status !== 'syncing' && (
                    <div className="text-xs text-neutral-500 mt-1">Last sync: {changes.join(', ')}</div>
                  )}
                </div>
              </div>

              {sync.errorMessage && (
                <div className="text-xs bg-amber-50 text-amber-800 border border-amber-200 rounded-xl p-3 break-words">
                  {sync.errorMessage}
                </div>
              )}

              {sync.status === 'needs_reconnect' ? (
                <button
                  disabled={busy !== null}
                  onClick={() => run('connect', sync.connect)}
                  className="w-full flex items-center justify-center gap-2 bg-neutral-900 text-white font-bold rounded-2xl py-3 disabled:opacity-60"
                >
                  <Link2 size={16} /> Reconnect Google Tasks
                </button>
              ) : (
                <button
                  disabled={busy !== null || sync.status === 'syncing'}
                  onClick={() => run('sync', sync.syncNow)}
                  className="w-full flex items-center justify-center gap-2 bg-neutral-900 text-white font-bold rounded-2xl py-3 disabled:opacity-60"
                >
                  <RefreshCw size={16} className={cn((busy === 'sync' || sync.status === 'syncing') && 'animate-spin')} />
                  Sync now
                </button>
              )}

              {sync.lists.length > 0 && (
                <label className="block">
                  <span className="text-xs font-bold text-neutral-500 uppercase tracking-wider">New tasks go to</span>
                  <select
                    value={sync.defaultListId || ''}
                    onChange={(e) => sync.setDefaultList(e.target.value)}
                    className="mt-1 w-full border border-neutral-200 rounded-xl p-2.5 bg-white text-neutral-900"
                  >
                    {sync.lists.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.title}
                      </option>
                    ))}
                  </select>
                  <span className="text-[11px] text-neutral-400">
                    If a Google list has the same name as a task's category (like "Work"), the task goes there instead.
                  </span>
                </label>
              )}

              <p className="text-xs text-neutral-500">
                Syncs when the app opens, every 5 minutes while it's open, and a few seconds after you change a task.
              </p>

              <div className="flex gap-2">
                <button
                  disabled={busy !== null}
                  onClick={() => sync.resetLinks()}
                  className="flex-1 flex items-center justify-center gap-1.5 text-xs font-bold text-neutral-600 border border-neutral-200 rounded-xl py-2.5 hover:bg-neutral-50 disabled:opacity-60"
                  title="Forget which tasks are paired; the next sync matches them again by title"
                >
                  <RotateCcw size={14} /> Reset sync links
                </button>
                {confirmDisconnect ? (
                  <button
                    disabled={busy !== null}
                    onClick={() => run('disconnect', sync.disconnect)}
                    className="flex-1 flex items-center justify-center gap-1.5 text-xs font-bold text-white bg-red-600 rounded-xl py-2.5 disabled:opacity-60"
                  >
                    <Unlink size={14} /> Yes, disconnect
                  </button>
                ) : (
                  <button
                    disabled={busy !== null}
                    onClick={() => setConfirmDisconnect(true)}
                    className="flex-1 flex items-center justify-center gap-1.5 text-xs font-bold text-red-600 border border-red-200 rounded-xl py-2.5 hover:bg-red-50 disabled:opacity-60"
                  >
                    <Unlink size={14} /> Disconnect
                  </button>
                )}
              </div>
              {confirmDisconnect && (
                <p className="text-[11px] text-neutral-500">
                  Disconnecting stops syncing. Tasks already copied stay in both apps.
                </p>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
