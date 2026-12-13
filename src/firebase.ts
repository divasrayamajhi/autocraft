import { getApps, initializeApp } from 'firebase/app';
import {
  Auth,
  getAuth,
  GoogleAuthProvider,
  inMemoryPersistence,
  setPersistence,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseAppletConfig from '../firebase-applet-config.json';

export const BOOTSTRAPPED_ADMIN_EMAIL = 'divasrayamajhi2@gmail.com';

const envMeta = (import.meta as unknown as { env?: Record<string, string | undefined> }).env || {};

const resolvedFirebaseConfig = {
  ...firebaseAppletConfig,
  apiKey: envMeta.VITE_FIREBASE_API_KEY || firebaseAppletConfig.apiKey,
  authDomain: envMeta.VITE_FIREBASE_AUTH_DOMAIN || firebaseAppletConfig.authDomain,
  projectId: envMeta.VITE_FIREBASE_PROJECT_ID || firebaseAppletConfig.projectId,
};

const isCustomProjectOverride =
  Boolean(envMeta.VITE_FIREBASE_PROJECT_ID) &&
  envMeta.VITE_FIREBASE_PROJECT_ID !== firebaseAppletConfig.projectId;

const resolvedDatabaseId = isCustomProjectOverride
  ? envMeta.VITE_FIREBASE_DATABASE_ID || undefined
  : firebaseAppletConfig.firestoreDatabaseId;

const app = initializeApp(resolvedFirebaseConfig);

// CRITICAL: Pass firebaseAppletConfig.firestoreDatabaseId when targeting the provisioned database
export const db = resolvedDatabaseId ? getFirestore(app, resolvedDatabaseId) : getFirestore(app);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

let provisioningAuthInstance: Auth | null = null;

/**
 * Isolated secondary Firebase Auth instance (in-memory persistence only).
 * Allows a signed-in Platform Developer to create Tenant Admin or Developer Auth
 * accounts and dispatch email verification without signing out their active session.
 */
export async function getProvisioningAuth(): Promise<Auth> {
  if (!provisioningAuthInstance) {
    const existing = getApps().find((a) => a.name === 'autocraft-provisioner');
    const secondaryApp = existing || initializeApp(resolvedFirebaseConfig, 'autocraft-provisioner');
    provisioningAuthInstance = getAuth(secondaryApp);
    try {
      await setPersistence(provisioningAuthInstance, inMemoryPersistence);
    } catch {
      // Fallback gracefully if persistence override is restricted
    }
  }
  return provisioningAuthInstance;
}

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
      userId: auth.currentUser?.uid ?? null,
      email: auth.currentUser?.email ?? null,
      emailVerified: auth.currentUser?.emailVerified ?? null,
      isAnonymous: auth.currentUser?.isAnonymous ?? null,
      tenantId: auth.currentUser?.tenantId ?? null,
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

export function getFirebaseUpgradeLink(): string {
  return `https://console.firebase.google.com/project/${resolvedFirebaseConfig.projectId}/firestore/databases/${firebaseAppletConfig.firestoreDatabaseId}/data?openUpgradeDialog=true`;
}

export function isFirestoreQuotaError(error: unknown): boolean {
  if (!error) return false;
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '').toLowerCase()
      : '';
  const rawMessage = error instanceof Error ? error.message : String(error);
  const msg = rawMessage.toLowerCase();
  return (
    code.includes('resource-exhausted') ||
    msg.includes('quota limit exceeded') ||
    msg.includes('quota exceeded') ||
    msg.includes('free daily read units') ||
    msg.includes('free daily write units') ||
    msg.includes('resource-exhausted')
  );
}

export function formatFirestoreUserError(
  error: unknown,
  fallback = 'Unable to complete the cloud database request.'
): string {
  if (isFirestoreQuotaError(error)) {
    return `Cloud database free daily read quota has been reached. Quota resets at midnight Pacific Time, or you can upgrade the database in Firebase Console: ${getFirebaseUpgradeLink()}`;
  }
  const raw = error instanceof Error ? error.message : String(error || '');
  if (!raw) return fallback;
  // Unwrap JSON-serialized FirestoreErrorInfo so raw technical JSON never renders in UI banners
  if (raw.startsWith('{') && raw.includes('"operationType"')) {
    try {
      const parsed = JSON.parse(raw) as { error?: string; path?: string | null };
      if (parsed.error) {
        if (isFirestoreQuotaError(parsed.error)) {
          return `Cloud database free daily read quota has been reached. Quota resets at midnight Pacific Time, or upgrade in Firebase Console: ${getFirebaseUpgradeLink()}`;
        }
        return parsed.path ? `${parsed.error} (${parsed.path})` : parsed.error;
      }
    } catch {
      // Fall through to raw message
    }
  }
  return raw;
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
