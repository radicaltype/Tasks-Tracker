/**
 * Archiving a task.
 *
 * The app's Firestore rules only allow a fixed set of task fields to change,
 * and "archived" isn't one of them. So an archived task is marked with a
 * hidden tag (tags are an allowed field). This works on every device signed in
 * to the same account, with no rules change.
 *
 * When tasks are read, the hidden tag is taken out of `tags` and turned into
 * `task.archived`, so the rest of the app never sees it. When tags are saved,
 * `withArchiveTag` puts it back if the task is archived.
 */
import type { Task } from '../types';

export const ARCHIVE_TAG = '__archived';

const isArchiveTag = (tag: unknown) =>
  typeof tag === 'string' && tag.trim().replace(/^#+/, '').toLowerCase() === ARCHIVE_TAG;

/** True if a task's stored tags carry the archive mark. */
export function hasArchiveTag(tags: unknown): boolean {
  return Array.isArray(tags) && tags.some(isArchiveTag);
}

/** The tags people see: everything except the archive mark. */
export function visibleTags(tags: unknown): string[] {
  return Array.isArray(tags) ? tags.filter((t) => typeof t === 'string' && !isArchiveTag(t)) : [];
}

/** Tags to store: the visible tags, plus the archive mark when archived. Max 20 in total (Firestore rules). */
export function withArchiveTag(tags: unknown, archived: boolean): string[] {
  const visible = visibleTags(tags);
  return archived ? [ARCHIVE_TAG, ...visible.slice(0, 19)] : visible.slice(0, 20);
}

/** Turns a stored task into the shape the app uses (hidden tag -> `archived`). */
export function fromStored(task: Task): Task {
  return { ...task, tags: visibleTags(task.tags), archived: hasArchiveTag(task.tags) };
}
