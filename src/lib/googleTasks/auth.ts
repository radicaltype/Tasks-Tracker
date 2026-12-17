/**
 * Google Tasks access tokens.
 *
 * Android (the APK): a small native plugin (GoogleTasksAuthPlugin.java) asks
 * Google for the Tasks permission. After the first approval, tokens are
 * fetched silently, so sync can run on its own.
 *
 * Web browser: Google Identity Services gives a one-hour token. It needs a
 * click to renew, so automatic sync pauses when it runs out.
 */
import { Capacitor, registerPlugin } from '@capacitor/core';

export const GOOGLE_TASKS_SCOPE = 'https://www.googleapis.com/auth/tasks';

/**
 * Web OAuth client ID (the Firebase project's auto-created "Web client").
 * Only used in a web browser; the Android app uses its package name and
 * signing key instead. Not a secret.
 */
export const GOOGLE_WEB_CLIENT_ID =
  '203549493374-4oaq8lp3hsp9lu79oi33crbbuafl5b81.apps.googleusercontent.com';

interface NativeAuthorizeResult {
  accessToken: string;
  email?: string;
}

interface GoogleTasksAuthPlugin {
  authorize(options: { interactive: boolean; email?: string }): Promise<NativeAuthorizeResult>;
  clearCachedToken(options: { token: string }): Promise<void>;
}

const NativeGoogleTasksAuth = registerPlugin<GoogleTasksAuthPlugin>('GoogleTasksAuth');

export class NeedsConsentError extends Error {
  constructor(message = 'Google Tasks needs you to connect again.') {
    super(message);
    this.name = 'NeedsConsentError';
  }
}

export interface TokenResult {
  accessToken: string;
  email?: string;
}

// ---------- Web (Google Identity Services) ----------

declare global {
  interface Window {
    google?: any;
  }
}

let gisLoading: Promise<void> | null = null;
let webToken: { token: string; expiresAt: number } | null = null;

function loadGis(): Promise<void> {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  if (gisLoading) return gisLoading;
  gisLoading = new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      gisLoading = null;
      reject(new Error('Could not load Google sign-in.'));
    };
    document.head.appendChild(script);
  });
  return gisLoading;
}

async function getWebToken(interactive: boolean, email?: string): Promise<TokenResult> {
  if (webToken && webToken.expiresAt - Date.now() > 60_000) {
    return { accessToken: webToken.token, email };
  }
  if (!interactive) throw new NeedsConsentError();
  await loadGis();
  return new Promise<TokenResult>((resolve, reject) => {
    const client = window.google.accounts.oauth2.initTokenClient({
      client_id: GOOGLE_WEB_CLIENT_ID,
      scope: GOOGLE_TASKS_SCOPE,
      hint: email,
      callback: (resp: any) => {
        if (resp?.error || !resp?.access_token) {
          reject(new Error(resp?.error_description || resp?.error || 'Google Tasks access was not granted.'));
          return;
        }
        webToken = {
          token: resp.access_token,
          expiresAt: Date.now() + (Number(resp.expires_in) || 3600) * 1000,
        };
        resolve({ accessToken: resp.access_token, email });
      },
      error_callback: (err: any) => reject(new Error(err?.message || 'Google sign-in window was closed.')),
    });
    client.requestAccessToken({ prompt: email ? '' : 'consent' });
  });
}

// ---------- Public API ----------

/**
 * Gets a Tasks access token.
 * interactive=false never shows any screen; it throws NeedsConsentError
 * if the person has to approve access first.
 */
export async function getGoogleTasksToken(interactive: boolean, email?: string): Promise<TokenResult> {
  if (Capacitor.isNativePlatform()) {
    try {
      const res = await NativeGoogleTasksAuth.authorize({ interactive, email });
      return { accessToken: res.accessToken, email: res.email || email };
    } catch (err: any) {
      if (err?.code === 'NEEDS_CONSENT') throw new NeedsConsentError();
      if (err?.code === 'CANCELED') throw new Error('Google Tasks access was not approved.');
      throw new Error(err?.message || 'Could not get Google Tasks access.');
    }
  }
  return getWebToken(interactive, email);
}

/** Forgets a token that Google rejected, so the next request gets a new one. */
export async function discardGoogleTasksToken(token: string): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    try {
      await NativeGoogleTasksAuth.clearCachedToken({ token });
    } catch {
      // ignore
    }
    return;
  }
  if (webToken?.token === token) webToken = null;
}

/** Revokes the app's Google Tasks access (used by "Disconnect"). */
export async function revokeGoogleTasksAccess(token?: string): Promise<void> {
  if (!token) return;
  try {
    await fetch('https://oauth2.googleapis.com/revoke', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `token=${encodeURIComponent(token)}`,
    });
  } catch {
    // Best effort.
  }
  await discardGoogleTasksToken(token);
}
