import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);

export const GOOGLE_DRIVE_SCOPES = ['https://www.googleapis.com/auth/drive.file'];
export const DEFAULT_DRIVE_SYNC_EMAIL = 'karanlifecare369@gmail.com';
const DRIVE_TOKEN_STORAGE_KEY = 'karan_drive_oauth_session_v1';

interface StoredTokenSession {
  token: string;
  expiresAt: number;
  email: string;
}

interface GisTokenResponse {
  access_token?: string;
  expires_in?: number | string;
  error?: string;
}

interface GisTokenClient {
  requestAccessToken: (overrideConfig?: { prompt?: string; hint?: string }) => void;
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        oauth2?: {
          initTokenClient: (config: {
            client_id: string;
            scope: string;
            hint?: string;
            prompt?: string;
            callback: (response: GisTokenResponse) => void;
            error_callback?: (err: { type?: string; message?: string }) => void;
          }) => GisTokenClient;
        };
      };
    };
  }
}

function createProvider(promptMode: 'select_account' | 'none' = 'select_account'): GoogleAuthProvider {
  const p = new GoogleAuthProvider();
  for (const scope of GOOGLE_DRIVE_SCOPES) {
    p.addScope(scope);
  }
  p.setCustomParameters({
    prompt: promptMode,
    login_hint: DEFAULT_DRIVE_SYNC_EMAIL,
  });
  return p;
}

export function isAllowedDriveUser(user: User | null): boolean {
  return Boolean(user?.email && user.email.trim().toLowerCase() === DEFAULT_DRIVE_SYNC_EMAIL.toLowerCase());
}

let isSigningIn = false;
let cachedAccessToken: string | null = null;
let cachedExpiresAt = 0;

function persistTokenSession(token: string, expiresInSec = 3300): void {
  const expiresAt = Date.now() + Math.max(300, expiresInSec - 120) * 1000;
  cachedAccessToken = token;
  cachedExpiresAt = expiresAt;
  try {
    const payload: StoredTokenSession = {
      token,
      expiresAt,
      email: DEFAULT_DRIVE_SYNC_EMAIL,
    };
    localStorage.setItem(DRIVE_TOKEN_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota issues
  }
}

function restoreTokenSession(): string | null {
  if (cachedAccessToken && Date.now() < cachedExpiresAt) {
    return cachedAccessToken;
  }
  try {
    const raw = localStorage.getItem(DRIVE_TOKEN_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredTokenSession;
    if (
      parsed?.token &&
      parsed?.email?.toLowerCase() === DEFAULT_DRIVE_SYNC_EMAIL.toLowerCase() &&
      typeof parsed.expiresAt === 'number' &&
      Date.now() < parsed.expiresAt
    ) {
      cachedAccessToken = parsed.token;
      cachedExpiresAt = parsed.expiresAt;
      return parsed.token;
    }
  } catch {
    // Ignore malformed stored session
  }
  return null;
}

export function clearAccessToken(): void {
  cachedAccessToken = null;
  cachedExpiresAt = 0;
  try {
    localStorage.removeItem(DRIVE_TOKEN_STORAGE_KEY);
  } catch {
    // Ignore storage issues
  }
}

async function trySilentGisRefresh(): Promise<string | null> {
  const clientId = firebaseConfig.oAuthClientId;
  const oauth2 = window.google?.accounts?.oauth2;
  if (!clientId || !oauth2?.initTokenClient) {
    return null;
  }

  return new Promise<string | null>((resolve) => {
    let settled = false;
    const finish = (token: string | null) => {
      if (settled) return;
      settled = true;
      resolve(token);
    };

    const timer = window.setTimeout(() => finish(null), 6000);

    try {
      const tokenClient = oauth2.initTokenClient({
        client_id: clientId,
        scope: GOOGLE_DRIVE_SCOPES.join(' '),
        hint: DEFAULT_DRIVE_SYNC_EMAIL,
        prompt: '',
        callback: (resp) => {
          window.clearTimeout(timer);
          if (resp?.access_token && !resp.error) {
            const exp = Number(resp.expires_in) || 3500;
            persistTokenSession(resp.access_token, exp);
            finish(resp.access_token);
          } else {
            finish(null);
          }
        },
        error_callback: () => {
          window.clearTimeout(timer);
          finish(null);
        },
      });
      tokenClient.requestAccessToken({ prompt: '', hint: DEFAULT_DRIVE_SYNC_EMAIL });
    } catch {
      window.clearTimeout(timer);
      finish(null);
    }
  });
}

export const initAuth = (
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: (user: User | null) => void
) => {
  return onAuthStateChanged(auth, async (user: User | null) => {
    if (user) {
      if (!isAllowedDriveUser(user)) {
        // Strict lock: never keep any account other than karanlifecare369@gmail.com signed in for Drive
        clearAccessToken();
        try {
          await auth.signOut();
        } catch {
          // Ignore sign-out errors
        }
        if (onAuthFailure) onAuthFailure(null);
        return;
      }

      const validToken = restoreTokenSession();
      if (validToken) {
        if (onAuthSuccess) onAuthSuccess(user, validToken);
      } else if (!isSigningIn) {
        // Single-time sign-in: keep authorized user in Sync-ready state across reloads
        // and silently obtain/refresh token in background or on Sync click.
        if (onAuthSuccess) onAuthSuccess(user, '');
        void trySilentGisRefresh().then((freshToken) => {
          if (freshToken && auth.currentUser && isAllowedDriveUser(auth.currentUser)) {
            if (onAuthSuccess) onAuthSuccess(auth.currentUser, freshToken);
          }
        });
      }
    } else {
      clearAccessToken();
      if (onAuthFailure) onAuthFailure(null);
    }
  });
};

export const googleSignIn = async (options?: {
  preferExistingAccount?: boolean;
}): Promise<{ user: User; accessToken: string }> => {
  try {
    isSigningIn = true;
    const provider = createProvider(options?.preferExistingAccount ? 'none' : 'select_account');
    let result;
    try {
      result = await signInWithPopup(auth, provider);
    } catch (err) {
      if (options?.preferExistingAccount) {
        result = await signInWithPopup(auth, createProvider('select_account'));
      } else {
        throw err;
      }
    }

    if (!isAllowedDriveUser(result.user)) {
      clearAccessToken();
      await auth.signOut();
      throw new Error(
        `Access restricted: Only ${DEFAULT_DRIVE_SYNC_EMAIL} is allowed for Google Drive sync. You signed in with ${
          result.user.email || 'another account'
        }.`
      );
    }

    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Failed to obtain Google Drive access token from sign-in.');
    }

    persistTokenSession(credential.accessToken, 3500);
    return { user: result.user, accessToken: credential.accessToken };
  } finally {
    isSigningIn = false;
  }
};

export const getAccessToken = async (forceRefresh = false): Promise<string | null> => {
  if (auth.currentUser && !isAllowedDriveUser(auth.currentUser)) {
    clearAccessToken();
    await auth.signOut();
    return null;
  }

  if (!forceRefresh) {
    const existing = restoreTokenSession();
    if (existing) return existing;
  } else {
    clearAccessToken();
  }

  // First try silent background refresh via Google Identity Services
  const silentToken = await trySilentGisRefresh();
  if (silentToken) {
    return silentToken;
  }

  // Fallback: if single-time sign-in user is already karanlifecare369@gmail.com, renew via popup once
  if (auth.currentUser && isAllowedDriveUser(auth.currentUser)) {
    try {
      const renewed = await googleSignIn({ preferExistingAccount: true });
      return renewed.accessToken;
    } catch {
      return null;
    }
  }

  return null;
};

export const logout = async () => {
  clearAccessToken();
  await auth.signOut();
};
