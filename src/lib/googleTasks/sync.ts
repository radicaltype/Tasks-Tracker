/**
 * Two-way sync between Tasks-Tracker (Firestore "tasks") and Google Tasks.
 *
 * What syncs: title, description (Google "notes"), due date, and done/not done.
 * New tasks, edits, completions and deletions go both ways.
 *
 * Rules:
 * - A linked pair: whichever side changed since the last sync is copied to the
 *   other. If both changed, the most recent edit wins (Tasks-Tracker wins if
 *   the app can't tell when it was edited).
 * - A task deleted on one side is deleted on the other.
 * - Unlinked tasks are copied across only if they're not done yet, so old
 *   finished tasks don't flood either app. Same-title open tasks on both sides
 *   are linked instead of duplicated.
 * - Google subtasks (indented tasks) are left alone for now.
 * - Archived tasks are taken out of Google Tasks and not synced while they're
 *   archived. They stay in Tasks-Tracker (Archived tab). Unarchiving an open
 *   task adds it back to Google Tasks on the next sync.
 * - Safety: if a sync would delete more than half of the linked tasks
 *   (and more than 5), deletions are skipped and an error is shown instead.
 */
import {
  collection,
  query,
  where,
  getDocsFromServer,
  addDoc,
  updateDoc,
  deleteDoc,
  doc,
} from 'firebase/firestore';
import { db } from '../firebase';
import type { Task, TaskCategory } from '../../types';
import { GoogleTasksApi, type GTask, type GTaskList, type GTaskWrite } from './api';
import { loadState, saveState, type SyncLink, type SyncState } from './store';
import { fromStored } from '../archive';

const TITLE_MAX = 200; // Firestore rules limit
const DESC_MAX = 2000; // Firestore rules limit

const CATEGORIES: TaskCategory[] = [
  'Work', 'Personal', 'Home', 'Errands', 'Pay It Forward', 'Friends', 'Family', 'Appointments', 'Projects',
];

export interface SyncSummary {
  pushedNew: number;
  pulledNew: number;
  pushedUpdates: number;
  pulledUpdates: number;
  deletedLocal: number;
  deletedRemote: number;
  linkedExisting: number;
  errors: string[];
}

export interface SyncOptions {
  uid: string;
  interactive: boolean;
  /** Called when a task with a repeat rule was ticked off in Google Tasks, so the app can create the next one. */
  onRemoteCompleted?: (task: Task) => Promise<void>;
}

// ---------- Field mapping ----------

const clean = (s: string | undefined | null) => (s || '').replace(/\r\n/g, '\n').trim();
const datePart = (s: string | undefined | null) => (s && /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : '');

function localFields(t: Task) {
  return {
    title: clean(t.title).slice(0, TITLE_MAX),
    notes: clean(t.description).slice(0, DESC_MAX),
    due: datePart(t.dueDate),
    done: !!t.completed,
  };
}

function remoteFields(r: GTask) {
  return {
    title: clean(r.title).slice(0, TITLE_MAX),
    notes: clean(r.notes).slice(0, DESC_MAX),
    due: datePart(r.due),
    done: r.status === 'completed',
  };
}

type Fields = ReturnType<typeof localFields>;
const fp = (f: Fields) => JSON.stringify([f.title, f.notes, f.due, f.done]);
export const localFp = (t: Task) => fp(localFields(t));
const remoteFp = (r: GTask) => fp(remoteFields(r));

function toRemoteWrite(t: Task): GTaskWrite {
  const f = localFields(t);
  const write: GTaskWrite = {
    title: f.title || 'Untitled Task',
    notes: f.notes || null,
    due: f.due ? `${f.due}T00:00:00.000Z` : null,
    status: f.done ? 'completed' : 'needsAction',
  };
  if (!f.done) write.completed = null;
  return write;
}

/** Keeps the app's time of day when Google's date is the same day. */
function mergeDue(localDue: string | undefined, remoteDate: string): string {
  if (!remoteDate) return '';
  if (localDue && datePart(localDue) === remoteDate) return localDue;
  return `${remoteDate}T00:00`;
}

function normTitle(s: string | undefined) {
  return clean(s).toLowerCase().replace(/\s+/g, ' ');
}

// ---------- Firestore helpers ----------

async function loadLocalTasks(uid: string): Promise<Task[]> {
  const snap = await getDocsFromServer(query(collection(db, 'tasks'), where('userId', '==', uid)));
  const out: Task[] = [];
  snap.forEach((d) => out.push(fromStored({ id: d.id, ...(d.data() as any) } as Task)));
  return out;
}

async function createLocalFromRemote(uid: string, r: GTask, list: GTaskList | undefined): Promise<Task> {
  const f = remoteFields(r);
  const listTitle = (list?.title || '').trim().toLowerCase();
  const category = CATEGORIES.find((c) => c.toLowerCase() === listTitle) || 'Personal';
  const payload: Record<string, any> = {
    title: f.title || 'Untitled Task',
    description: f.notes,
    dueDate: f.due ? `${f.due}T00:00` : '',
    location: '',
    priority: 'Medium',
    category,
    tags: [],
    completed: f.done,
    timerTotalSeconds: 0,
    subtasks: [],
    userId: uid,
    createdAt: new Date().toISOString(),
  };
  if (f.done) payload.completedAt = r.completed || new Date().toISOString();
  const ref = await addDoc(collection(db, 'tasks'), payload);
  return { id: ref.id, ...payload } as Task;
}

// ---------- The sync ----------

let running: Promise<SyncSummary> | null = null;

export function syncGoogleTasks(opts: SyncOptions): Promise<SyncSummary> {
  if (running) return running;
  running = doSync(opts).finally(() => {
    running = null;
  });
  return running;
}

export function isSyncRunning() {
  return running !== null;
}

async function doSync({ uid, interactive, onRemoteCompleted }: SyncOptions): Promise<SyncSummary> {
  const summary: SyncSummary = {
    pushedNew: 0, pulledNew: 0, pushedUpdates: 0, pulledUpdates: 0,
    deletedLocal: 0, deletedRemote: 0, linkedExisting: 0, errors: [],
  };

  const state: SyncState = loadState(uid);
  if (!state.connected) return summary;
  const syncStartedAt = new Date().toISOString();

  const api = new GoogleTasksApi(interactive, state.email);

  // 1. Read both sides in full. Any failure here stops the sync before
  //    anything is changed, so a half-read list can't cause deletions.
  const lists = await api.listTaskLists();
  if (state.email !== api.email && api.email) state.email = api.email;
  if (lists.length === 0) throw new Error('No Google Tasks lists found.');
  const listById = new Map(lists.map((l) => [l.id, l]));

  const remoteById = new Map<string, { task: GTask; listId: string }>();
  for (const list of lists) {
    const items = await api.listTasks(list.id);
    for (const t of items) {
      if (t.deleted) continue;
      // Google subtasks are kept here (so a linked task that gets indented
      // isn't treated as deleted) but are never imported as new tasks.
      remoteById.set(t.id, { task: t, listId: list.id });
    }
  }

  const locals = await loadLocalTasks(uid);
  const localById = new Map(locals.map((t) => [t.id, t]));

  if (!state.defaultListId || !listById.has(state.defaultListId)) {
    state.defaultListId = lists[0].id;
  }

  // 2. Safety check on deletions.
  const links = Object.values(state.links);
  const wouldDelete = links.filter((l) => !localById.has(l.localId) || !remoteById.has(l.remoteId)).length;
  const allowDeletes = !(wouldDelete > 5 && wouldDelete > links.length / 2);
  if (!allowDeletes) {
    summary.errors.push(
      `Skipped deleting ${wouldDelete} tasks because that's more than half of your synced tasks, in case something went wrong. If you meant to delete them, delete them in the other app too.`
    );
  }

  const newLinks: Record<string, SyncLink> = {};
  const usedLocal = new Set<string>();
  const usedRemote = new Set<string>();

  const step = async (label: string, fn: () => Promise<void>): Promise<boolean> => {
    try {
      await fn();
      return true;
    } catch (err: any) {
      console.error(`Google Tasks sync: ${label}`, err);
      summary.errors.push(`${label}: ${err?.message || err}`);
      return false;
    }
  };

  // 3. Linked pairs.
  for (const link of links) {
    const L = localById.get(link.localId);
    const Rw = remoteById.get(link.remoteId);
    if (L) usedLocal.add(L.id);
    if (Rw) usedRemote.add(Rw.task.id);

    if (!L && !Rw) continue; // gone on both sides

    // Archived in Tasks-Tracker: take it out of Google Tasks and stop syncing it.
    if (L?.archived) {
      if (!Rw) continue;
      const ok = await step(`Remove archived "${L.title}" from Google Tasks`, async () => {
        await api.deleteTask(Rw.listId, Rw.task.id);
        summary.deletedRemote++;
      });
      if (!ok) newLinks[link.localId] = link; // try again next time
      continue;
    }

    if (!L && Rw) {
      if (!allowDeletes) { newLinks[link.localId] = link; continue; }
      const ok = await step(`Delete "${Rw.task.title}" from Google Tasks`, async () => {
        await api.deleteTask(Rw.listId, Rw.task.id);
        summary.deletedRemote++;
      });
      if (!ok) newLinks[link.localId] = link; // try again next time
      continue;
    }

    if (L && !Rw) {
      if (!allowDeletes) { newLinks[link.localId] = link; continue; }
      const ok = await step(`Delete "${L.title}" from Tasks-Tracker`, async () => {
        await deleteDoc(doc(db, 'tasks', L.id));
        summary.deletedLocal++;
      });
      if (!ok) newLinks[link.localId] = link; // try again next time
      continue;
    }

    const R = Rw!.task;
    const lFp = localFp(L!);
    const rFp = remoteFp(R);
    const updated: SyncLink = { ...link, listId: Rw!.listId };

    if (lFp === rFp) {
      newLinks[L!.id] = { ...updated, localFp: lFp, remoteFp: rFp, remoteUpdated: R.updated };
      continue;
    }

    const localChanged = lFp !== link.localFp;
    const remoteChanged = rFp !== link.remoteFp;
    let direction: 'push' | 'pull' = 'push';
    if (remoteChanged && !localChanged) direction = 'pull';
    else if (remoteChanged && localChanged) {
      const localEdit = state.localEdits[L!.id];
      const remoteEdit = R.updated;
      if (localEdit && remoteEdit && Date.parse(remoteEdit) > Date.parse(localEdit)) direction = 'pull';
    }

    if (direction === 'push') {
      await step(`Update "${L!.title}" in Google Tasks`, async () => {
        const res = await api.patchTask(Rw!.listId, R.id, toRemoteWrite(L!));
        newLinks[L!.id] = { ...updated, localFp: lFp, remoteFp: remoteFp(res), remoteUpdated: res.updated };
        summary.pushedUpdates++;
      });
    } else {
      await step(`Update "${R.title}" in Tasks-Tracker`, async () => {
        const f = remoteFields(R);
        const updates: Record<string, any> = {
          title: f.title || 'Untitled Task',
          description: f.notes,
          dueDate: mergeDue(L!.dueDate, f.due),
          completed: f.done,
        };
        if (f.done && !L!.completed) updates.completedAt = R.completed || new Date().toISOString();
        await updateDoc(doc(db, 'tasks', L!.id), updates);
        const merged = { ...L!, ...updates } as Task;
        newLinks[L!.id] = { ...updated, localFp: localFp(merged), remoteFp: rFp, remoteUpdated: R.updated };
        summary.pulledUpdates++;
        if (f.done && !L!.completed && L!.recurrence && onRemoteCompleted) {
          await onRemoteCompleted(merged);
        }
      });
    }
    if (!newLinks[L!.id]) newLinks[L!.id] = link; // keep the old link if the step failed
  }

  // 4. Unlinked tasks.
  const freeLocal = locals.filter((t) => !usedLocal.has(t.id) && !t.completed && !t.archived);
  const freeRemote = [...remoteById.values()].filter(
    (r) => !usedRemote.has(r.task.id) && r.task.status !== 'completed' && !r.task.parent
  );

  // 4a. Same title on both sides: link instead of duplicating.
  const remoteByTitle = new Map<string, { task: GTask; listId: string }[]>();
  for (const r of freeRemote) {
    const k = normTitle(r.task.title);
    if (!k) continue;
    remoteByTitle.set(k, [...(remoteByTitle.get(k) || []), r]);
  }
  const stillFreeLocal: Task[] = [];
  for (const L of freeLocal) {
    const bucket = remoteByTitle.get(normTitle(L.title));
    const match = bucket?.shift();
    if (!match) { stillFreeLocal.push(L); continue; }
    usedRemote.add(match.task.id);
    const lFp = localFp(L);
    const rFp = remoteFp(match.task);
    if (lFp === rFp) {
      newLinks[L.id] = { localId: L.id, remoteId: match.task.id, listId: match.listId, localFp: lFp, remoteFp: rFp, remoteUpdated: match.task.updated };
      summary.linkedExisting++;
    } else {
      await step(`Link "${L.title}" with Google Tasks`, async () => {
        const res = await api.patchTask(match.listId, match.task.id, toRemoteWrite(L));
        newLinks[L.id] = { localId: L.id, remoteId: res.id, listId: match.listId, localFp: lFp, remoteFp: remoteFp(res), remoteUpdated: res.updated };
        summary.linkedExisting++;
      });
    }
  }

  // 4b. Open Tasks-Tracker tasks not in Google yet.
  for (const L of stillFreeLocal) {
    const catList = lists.find((l) => l.title.trim().toLowerCase() === (L.category || '').toLowerCase());
    const listId = catList?.id || state.defaultListId!;
    await step(`Add "${L.title}" to Google Tasks`, async () => {
      const res = await api.insertTask(listId, toRemoteWrite(L));
      usedRemote.add(res.id);
      newLinks[L.id] = { localId: L.id, remoteId: res.id, listId, localFp: localFp(L), remoteFp: remoteFp(res), remoteUpdated: res.updated };
      summary.pushedNew++;
    });
  }

  // 4c. Open Google tasks not in Tasks-Tracker yet.
  for (const r of freeRemote) {
    if (usedRemote.has(r.task.id)) continue;
    await step(`Add "${r.task.title}" to Tasks-Tracker`, async () => {
      const created = await createLocalFromRemote(uid, r.task, listById.get(r.listId));
      newLinks[created.id] = {
        localId: created.id, remoteId: r.task.id, listId: r.listId,
        localFp: localFp(created), remoteFp: remoteFp(r.task), remoteUpdated: r.task.updated,
      };
      summary.pulledNew++;
    });
  }

  // 5. Save. Re-read first so edits marked while syncing aren't lost.
  const latest = loadState(uid);
  if (!latest.connected) return summary; // disconnected mid-sync
  // Edits already handled by this sync are dropped; edits made while it ran are kept.
  const keptEdits: Record<string, string> = {};
  for (const [id, at] of Object.entries(latest.localEdits)) {
    if (at >= syncStartedAt) keptEdits[id] = at;
  }
  saveState(uid, {
    ...latest,
    email: state.email,
    defaultListId: latest.defaultListId && listById.has(latest.defaultListId) ? latest.defaultListId : state.defaultListId,
    links: newLinks,
    localEdits: keptEdits,
    lastSyncAt: new Date().toISOString(),
    lastError: summary.errors[0],
  });

  return summary;
}

/** Lists the person's Google task lists (for the "new tasks go to" picker). */
export async function fetchTaskLists(uid: string, interactive: boolean): Promise<GTaskList[]> {
  const state = loadState(uid);
  const api = new GoogleTasksApi(interactive, state.email);
  return api.listTaskLists();
}
