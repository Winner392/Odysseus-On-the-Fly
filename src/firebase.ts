import { initializeApp } from 'firebase/app';
import {
  browserLocalPersistence,
  getAuth,
  GoogleAuthProvider,
  setPersistence,
  signInWithCredential,
  signOut,
  type User,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  getDocFromServer,
  getFirestore,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';
import {
  CloudSyncedSettingsPayload,
  DEFAULT_ENDPOINTS,
  InstanceProfile,
} from './types/odysseus';

const ALLOWED_OWNER_EMAIL = 'tarfbloxxer@gmail.com';
const GIS_SCRIPT_SRC = 'https://accounts.google.com/gsi/client';

interface GoogleCredentialResponse {
  credential?: string;
  select_by?: string;
}

interface GooglePromptNotification {
  isNotDisplayed?: () => boolean;
  isSkippedMoment?: () => boolean;
  isDismissedMoment?: () => boolean;
  getNotDisplayedReason?: () => string;
  getSkippedReason?: () => string;
}

interface GoogleAccountsIdApi {
  initialize: (config: {
    client_id: string;
    callback: (response: GoogleCredentialResponse) => void;
    auto_select?: boolean;
    cancel_on_tap_outside?: boolean;
    use_fedcm_for_prompt?: boolean;
    itp_support?: boolean;
  }) => void;
  prompt: (listener?: (notification: GooglePromptNotification) => void) => void;
  cancel: () => void;
  disableAutoSelect: () => void;
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: GoogleAccountsIdApi;
      };
    };
  }
}

const app = initializeApp(firebaseConfig);

export const auth = getAuth(app);
void setPersistence(auth, browserLocalPersistence).catch(() => {
  // Fallback to default persistence if browser storage is restricted
});

export const db = firebaseConfig.firestoreDatabaseId
  ? getFirestore(app, firebaseConfig.firestoreDatabaseId)
  : getFirestore(app);

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();

export function isAuthorizedOwnerUser(user: User | null): boolean {
  if (!user || !user.email || !user.emailVerified) return false;
  return user.email.trim().toLowerCase() === ALLOWED_OWNER_EMAIL;
}

export async function signOutOwner(): Promise<void> {
  try {
    window.google?.accounts?.id?.disableAutoSelect();
    window.google?.accounts?.id?.cancel();
  } catch {
    // Ignore if GIS is not loaded
  }
  await signOut(auth);
}

let gisLoadPromise: Promise<GoogleAccountsIdApi | null> | null = null;

function loadGoogleIdentityServices(): Promise<GoogleAccountsIdApi | null> {
  if (typeof window === 'undefined' || !navigator.onLine) {
    return Promise.resolve(null);
  }
  if (window.google?.accounts?.id) {
    return Promise.resolve(window.google.accounts.id);
  }
  if (gisLoadPromise) return gisLoadPromise;

  gisLoadPromise = new Promise((resolve) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${GIS_SCRIPT_SRC}"]`);
    if (existing) {
      existing.addEventListener('load', () => resolve(window.google?.accounts?.id || null), {
        once: true,
      });
      existing.addEventListener('error', () => resolve(null), { once: true });
      return;
    }

    const script = document.createElement('script');
    script.src = GIS_SCRIPT_SRC;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve(window.google?.accounts?.id || null);
    script.onerror = () => resolve(null);
    document.head.appendChild(script);
  });

  return gisLoadPromise;
}

function canUseFedCmAutoSignIn(): boolean {
  if (typeof window === 'undefined' || !navigator.onLine) return false;
  try {
    if (window.self !== window.top) return false;
  } catch {
    return false;
  }
  const doc = document as Document & {
    permissionsPolicy?: { allowsFeature?: (feature: string) => boolean };
    featurePolicy?: { allowsFeature?: (feature: string) => boolean };
  };
  const policy = doc.permissionsPolicy || doc.featurePolicy;
  if (policy?.allowsFeature) {
    try {
      if (!policy.allowsFeature('identity-credentials-get')) return false;
    } catch {
      // Ignore browsers that throw on unknown policy feature names
    }
  }
  return true;
}

/**
 * Attempts silent automatic authentication with the browser's active Google account
 * via Google Identity Services (FedCM / One Tap with auto_select) and exchanges the
 * credential into a Firebase Auth session. Returns a cleanup function.
 */
export function startAutomaticGoogleSignIn(callbacks: {
  onSuccess: (user: User) => void;
  onUnavailable: () => void;
  onError: (err: unknown) => void;
}): () => void {
  const clientId =
    typeof firebaseConfig.oAuthClientId === 'string' ? firebaseConfig.oAuthClientId.trim() : '';
  if (!clientId || !canUseFedCmAutoSignIn()) {
    callbacks.onUnavailable();
    return () => {};
  }

  let cancelled = false;

  void loadGoogleIdentityServices().then((gis) => {
    if (cancelled) return;
    if (!gis) {
      callbacks.onUnavailable();
      return;
    }

    try {
      gis.initialize({
        client_id: clientId,
        auto_select: true,
        cancel_on_tap_outside: false,
        use_fedcm_for_prompt: true,
        itp_support: true,
        callback: (response) => {
          if (cancelled || !response?.credential) return;
          const credential = GoogleAuthProvider.credential(response.credential);
          void signInWithCredential(auth, credential)
            .then((result) => {
              if (!cancelled) callbacks.onSuccess(result.user);
            })
            .catch((err) => {
              if (!cancelled) callbacks.onError(err);
            });
        },
      });

      gis.prompt((notification) => {
        if (cancelled) return;
        if (
          notification.isNotDisplayed?.() ||
          notification.isSkippedMoment?.() ||
          notification.isDismissedMoment?.()
        ) {
          callbacks.onUnavailable();
        }
      });
    } catch {
      callbacks.onUnavailable();
    }
  });

  return () => {
    cancelled = true;
    try {
      window.google?.accounts?.id?.cancel();
    } catch {
      // Ignore
    }
  };
}

export async function getOwnerIdToken(forceRefresh = false): Promise<string | null> {
  const user = auth.currentUser;
  if (!isAuthorizedOwnerUser(user) || !user) return null;
  try {
    return await user.getIdToken(forceRefresh);
  } catch {
    return null;
  }
}

/**
 * Records the authorized owner's sign-in metadata in Firestore (/ownerProfiles/{uid}).
 * Protected by strict owner-only Firestore security rules.
 */
export async function syncOwnerProfileRecord(user: User): Promise<void> {
  if (!isAuthorizedOwnerUser(user) || !user.email) return;
  const profilePath = `ownerProfiles/${user.uid}`;
  const ref = doc(db, 'ownerProfiles', user.uid);
  const safeDisplayName = (user.displayName || '').trim().slice(0, 120);

  let exists = false;
  try {
    const snap = await getDoc(ref);
    exists = snap.exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, profilePath);
  }

  if (!exists) {
    try {
      await setDoc(ref, {
        uid: user.uid,
        email: user.email,
        displayName: safeDisplayName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, profilePath);
    }
  } else {
    try {
      await updateDoc(ref, {
        displayName: safeDisplayName,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, profilePath);
    }
  }
}

function sanitizeProfileForCloud(p: InstanceProfile): Record<string, unknown> {
  return {
    id: String(p.id || 'pc').slice(0, 64),
    name: String(p.name || 'Odysseus PC').slice(0, 80),
    baseUrl: String(p.baseUrl || '').slice(0, 300),
    transport: p.transport === 'relay' || p.transport === 'sandbox' ? p.transport : 'direct',
    authMode: p.authMode === 'cookie' || p.authMode === 'none' ? p.authMode : 'token',
    fallbackTunnelUrl: p.fallbackTunnelUrl ? String(p.fallbackTunnelUrl).trim().slice(0, 300) : '',
    autoFailover: Boolean(p.autoFailover),
    useServerDefault: Boolean(p.useServerDefault),
    syncIntervalSec:
      typeof p.syncIntervalSec === 'number' && !Number.isNaN(p.syncIntervalSec)
        ? Math.max(0, Math.min(3600, Math.round(p.syncIntervalSec)))
        : 30,
    endpoints: { ...DEFAULT_ENDPOINTS, ...(p.endpoints || {}) },
  };
}

/**
 * Loads non-secret owner workspace settings from Firestore (/ownerSettings/{uid}).
 */
export async function loadOwnerSettings(): Promise<CloudSyncedSettingsPayload | null> {
  const user = auth.currentUser;
  if (!isAuthorizedOwnerUser(user) || !user) return null;
  const settingsPath = `ownerSettings/${user.uid}`;
  const ref = doc(db, 'ownerSettings', user.uid);

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) return null;
    const data = snap.data() as Record<string, unknown>;
    const updatedRaw = data.updatedAt;
    const updatedAtIso =
      updatedRaw instanceof Timestamp
        ? updatedRaw.toDate().toISOString()
        : typeof updatedRaw === 'string'
          ? updatedRaw
          : null;

    const rawProfiles = Array.isArray(data.profiles) ? data.profiles : [];
    const profiles: InstanceProfile[] = rawProfiles
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .slice(0, 10)
      .map((item) => ({
        id: String(item.id || `pc-${Math.random().toString(36).slice(2, 6)}`),
        name: String(item.name || 'Odysseus PC'),
        baseUrl: String(item.baseUrl || ''),
        transport:
          item.transport === 'relay' || item.transport === 'sandbox' ? item.transport : 'direct',
        authMode:
          item.authMode === 'cookie' || item.authMode === 'none' ? item.authMode : 'token',
        fallbackTunnelUrl:
          typeof item.fallbackTunnelUrl === 'string' && item.fallbackTunnelUrl.trim()
            ? item.fallbackTunnelUrl.trim()
            : undefined,
        autoFailover: Boolean(item.autoFailover),
        useServerDefault: Boolean(item.useServerDefault),
        syncIntervalSec: typeof item.syncIntervalSec === 'number' ? item.syncIntervalSec : 30,
        endpoints: {
          ...DEFAULT_ENDPOINTS,
          ...(item.endpoints && typeof item.endpoints === 'object'
            ? (item.endpoints as Partial<typeof DEFAULT_ENDPOINTS>)
            : {}),
        },
      }));

    if (profiles.length === 0) return null;

    const appearance = data.appearance as CloudSyncedSettingsPayload['appearance'];
    const modelRefreshPrefs =
      data.modelRefreshPrefs as CloudSyncedSettingsPayload['modelRefreshPrefs'];
    const bridgePrefs = data.bridgePrefs as CloudSyncedSettingsPayload['bridgePrefs'];

    return {
      activeProfileId: String(data.activeProfileId || profiles[0].id),
      profiles,
      appearance,
      modelRefreshPrefs,
      bridgePrefs,
      updatedAtIso,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, settingsPath);
  }
}

/**
 * Persists non-secret workspace settings (profiles without tokens, appearance, schedules)
 * to Firestore (/ownerSettings/{uid}) under strict owner-only rules.
 */
export async function saveOwnerSettings(
  payload: Omit<CloudSyncedSettingsPayload, 'updatedAtIso'>
): Promise<string | null> {
  const user = auth.currentUser;
  if (!isAuthorizedOwnerUser(user) || !user) return null;
  const settingsPath = `ownerSettings/${user.uid}`;
  const ref = doc(db, 'ownerSettings', user.uid);

  const sanitizedProfiles = payload.profiles.slice(0, 10).map(sanitizeProfileForCloud);
  const safeAppearance = {
    mode: payload.appearance.mode === 'local_override' ? 'local_override' : 'mirror_pc',
    override: payload.appearance.override || {},
  };
  const safeModelRefreshPrefs = {
    enabled: Boolean(payload.modelRefreshPrefs.enabled),
    autoApplyDefaults: Boolean(payload.modelRefreshPrefs.autoApplyDefaults),
    intervalHours: Math.max(
      0,
      Math.min(720, Math.round(Number(payload.modelRefreshPrefs.intervalHours) || 0))
    ),
  };
  const safeBridgePrefs = {
    deviceName: String(payload.bridgePrefs.deviceName || 'Android Phone').slice(0, 64),
    mcpEnabled: Boolean(payload.bridgePrefs.mcpEnabled),
    commandTimeoutSec: Math.max(
      5,
      Math.min(60, Math.round(Number(payload.bridgePrefs.commandTimeoutSec) || 35))
    ),
    defaultPolicyOnGrant:
      payload.bridgePrefs.defaultPolicyOnGrant === 'ask' ||
      payload.bridgePrefs.defaultPolicyOnGrant === 'allow'
        ? payload.bridgePrefs.defaultPolicyOnGrant
        : 'deny',
  };

  let exists = false;
  try {
    const snap = await getDoc(ref);
    exists = snap.exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, settingsPath);
  }

  if (!exists) {
    try {
      await setDoc(ref, {
        uid: user.uid,
        activeProfileId: String(payload.activeProfileId || sanitizedProfiles[0]?.id || 'local-pc').slice(
          0,
          128
        ),
        profiles: sanitizedProfiles,
        appearance: safeAppearance,
        modelRefreshPrefs: safeModelRefreshPrefs,
        bridgePrefs: safeBridgePrefs,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, settingsPath);
    }
  } else {
    try {
      await updateDoc(ref, {
        activeProfileId: String(payload.activeProfileId || sanitizedProfiles[0]?.id || 'local-pc').slice(
          0,
          128
        ),
        profiles: sanitizedProfiles,
        appearance: safeAppearance,
        modelRefreshPrefs: safeModelRefreshPrefs,
        bridgePrefs: safeBridgePrefs,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, settingsPath);
    }
  }

  return new Date().toISOString();
}

