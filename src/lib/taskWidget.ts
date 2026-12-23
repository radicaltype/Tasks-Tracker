/**
 * Home-screen widgets (Android app only).
 *
 * The widgets are drawn by Android, not by this web code, so the app hands them
 * a short list of active tasks (TaskWidgetPlugin.java) whenever tasks change.
 * Ticks made on a widget are queued on the phone; the app picks them up with
 * takeCompleted() and finishes them the normal way.
 */
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import type { Task } from '../types';

export interface WidgetTask {
  id: string;
  title: string;
  dueMillis: number;
  hasTime: boolean;
  priority: string;
  category: string;
  recurring: boolean;
}

export interface WidgetLaunch {
  action?: 'add' | 'task' | 'open';
  taskId?: string;
}

export interface WidgetCompletion {
  id: string;
  completedAt: string;
  /** true when the phone already saved "done" to the database */
  saved: boolean;
}

interface TaskWidgetPlugin {
  updateTasks(options: { uid: string; projectId: string; databaseId: string; tasks: WidgetTask[] }): Promise<void>;
  clear(): Promise<void>;
  takeCompleted(): Promise<{ items: WidgetCompletion[] }>;
  getLaunchAction(): Promise<WidgetLaunch>;
  addListener(event: 'widgetLaunch', fn: (data: WidgetLaunch) => void): Promise<PluginListenerHandle>;
  addListener(event: 'widgetCompleted', fn: () => void): Promise<PluginListenerHandle>;
}

const NativeTaskWidget = registerPlugin<TaskWidgetPlugin>('TaskWidget');

export const widgetsAvailable = () => Capacitor.getPlatform() === 'android';

const PRIORITY_RANK: Record<string, number> = { High: 0, Medium: 1, Low: 2 };
const MAX_WIDGET_TASKS = 50;

/** Due date as a moment in time; date-only values count as local midnight. */
function parseDue(dueDate: string | undefined): { millis: number; hasTime: boolean } {
  if (!dueDate) return { millis: 0, hasTime: false };
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.exec(dueDate);
  if (dateOnly) {
    const [y, m, d] = dueDate.split('-').map(Number);
    return { millis: new Date(y, m - 1, d).getTime(), hasTime: false };
  }
  const millis = new Date(dueDate).getTime();
  if (Number.isNaN(millis)) return { millis: 0, hasTime: false };
  // The add form saves "T00:00" when no time was picked
  const hasTime = !/T00:00(:00(\.000)?)?$/.test(dueDate);
  return { millis, hasTime };
}

/** Active tasks in widget order: dated ones soonest first, then the rest by priority. */
export function toWidgetTasks(tasks: Task[]): WidgetTask[] {
  return tasks
    .filter(t => !t.completed && !t.archived)
    .map(t => {
      const due = parseDue(t.dueDate);
      return {
        task: t,
        item: {
          id: t.id,
          title: t.title || 'Untitled Task',
          dueMillis: due.millis,
          hasTime: due.hasTime,
          priority: t.priority || '',
          category: t.category || '',
          recurring: !!t.recurrence,
        } as WidgetTask,
      };
    })
    .sort((a, b) => {
      const ad = a.item.dueMillis, bd = b.item.dueMillis;
      if (ad && bd && ad !== bd) return ad - bd;
      if (ad && !bd) return -1;
      if (!ad && bd) return 1;
      const ap = PRIORITY_RANK[a.item.priority] ?? 1, bp = PRIORITY_RANK[b.item.priority] ?? 1;
      if (ap !== bp) return ap - bp;
      return (b.task.createdAt || '').localeCompare(a.task.createdAt || '');
    })
    .slice(0, MAX_WIDGET_TASKS)
    .map(x => x.item);
}

export const TaskWidget = NativeTaskWidget;
