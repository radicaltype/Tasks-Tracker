/**
 * Small wrapper around the Google Tasks REST API (tasks.googleapis.com).
 */
import { discardGoogleTasksToken, getGoogleTasksToken } from './auth';

const BASE = 'https://tasks.googleapis.com/tasks/v1';

export interface GTaskList {
  id: string;
  title: string;
  updated?: string;
}

export interface GTask {
  id: string;
  title?: string;
  notes?: string;
  status?: 'needsAction' | 'completed';
  due?: string; // RFC 3339; Google only keeps the date part
  completed?: string;
  updated?: string;
  parent?: string;
  deleted?: boolean;
  hidden?: boolean;
}

export type GTaskWrite = {
  title?: string;
  notes?: string | null;
  status?: 'needsAction' | 'completed';
  due?: string | null;
  completed?: string | null;
};

export class GoogleTasksApi {
  private token: string | null = null;
  email?: string;

  constructor(private interactive: boolean, email?: string) {
    this.email = email;
  }

  private async ensureToken(): Promise<string> {
    if (!this.token) {
      const res = await getGoogleTasksToken(this.interactive, this.email);
      this.token = res.accessToken;
      if (res.email) this.email = res.email;
    }
    return this.token;
  }

  async request<T>(method: string, path: string, body?: unknown, retry = true): Promise<T> {
    const token = await this.ensureToken();
    const res = await fetch(`${BASE}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });

    if (res.status === 401 && retry) {
      // Token expired or was revoked: drop it and try once with a fresh one.
      await discardGoogleTasksToken(token);
      this.token = null;
      return this.request<T>(method, path, body, false);
    }
    if (res.status === 204) return undefined as T;
    if (!res.ok) {
      let detail = '';
      try {
        const j = await res.json();
        detail = j?.error?.message || '';
      } catch {
        // ignore
      }
      const err = new Error(`Google Tasks ${method} failed (${res.status})${detail ? `: ${detail}` : ''}`);
      (err as any).status = res.status;
      throw err;
    }
    return (await res.json()) as T;
  }

  async listTaskLists(): Promise<GTaskList[]> {
    const out: GTaskList[] = [];
    let pageToken: string | undefined;
    do {
      const q = new URLSearchParams({ maxResults: '100' });
      if (pageToken) q.set('pageToken', pageToken);
      const res = await this.request<{ items?: GTaskList[]; nextPageToken?: string }>('GET', `/users/@me/lists?${q}`);
      out.push(...(res.items || []));
      pageToken = res.nextPageToken;
    } while (pageToken);
    return out;
  }

  async listTasks(listId: string): Promise<GTask[]> {
    const out: GTask[] = [];
    let pageToken: string | undefined;
    do {
      const q = new URLSearchParams({
        maxResults: '100',
        showCompleted: 'true',
        showHidden: 'true',
        showDeleted: 'false',
      });
      if (pageToken) q.set('pageToken', pageToken);
      const res = await this.request<{ items?: GTask[]; nextPageToken?: string }>(
        'GET',
        `/lists/${encodeURIComponent(listId)}/tasks?${q}`
      );
      out.push(...(res.items || []));
      pageToken = res.nextPageToken;
    } while (pageToken);
    return out;
  }

  insertTask(listId: string, task: GTaskWrite): Promise<GTask> {
    return this.request<GTask>('POST', `/lists/${encodeURIComponent(listId)}/tasks`, task);
  }

  patchTask(listId: string, taskId: string, task: GTaskWrite): Promise<GTask> {
    return this.request<GTask>(
      'PATCH',
      `/lists/${encodeURIComponent(listId)}/tasks/${encodeURIComponent(taskId)}`,
      task
    );
  }

  async deleteTask(listId: string, taskId: string): Promise<void> {
    try {
      await this.request<void>(
        'DELETE',
        `/lists/${encodeURIComponent(listId)}/tasks/${encodeURIComponent(taskId)}`
      );
    } catch (err: any) {
      // Already gone is fine.
      if (err?.status === 404 || err?.status === 410) return;
      throw err;
    }
  }

  /** The last token used, so "Disconnect" can revoke it. */
  get currentToken(): string | null {
    return this.token;
  }
}
