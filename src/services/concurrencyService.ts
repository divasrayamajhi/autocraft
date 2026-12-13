import { useCallback, useEffect, useRef, useState } from 'react';
import {
  deleteDoc,
  doc,
  onSnapshot,
  runTransaction,
  serverTimestamp,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { LockableRecordType, RecordEditLock, UserAccount } from '../types';

export const RECORD_LOCKS_COLLECTION = 'record_locks';
const LOCAL_LOCKS_STORAGE_KEY = 'autocraft_pro_record_locks_v1';
const LOCK_CHANNEL_NAME = 'autocraft_pro_record_locks_channel';
const LOCK_TTL_MS = 45_000;
const HEARTBEAT_INTERVAL_MS = 15_000;
const EXPIRY_SWEEP_INTERVAL_MS = 5_000;

// Unique per browser tab/session so the same user opening two tabs also gets collision visibility
const createSessionId = (): string => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `sess_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
  }
  return `sess_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
};

export const CURRENT_TAB_SESSION_ID = createSessionId();

export const buildRecordLockId = (
  recordType: LockableRecordType,
  recordId: string,
  ownerUid?: string | null
): string => {
  const safeRecord = String(recordId || 'unknown')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 64);
  const uidPrefix = ownerUid
    ? `u_${ownerUid.replace(/[^a-zA-Z0-9]/g, '').slice(0, 12)}_`
    : '';
  return `${uidPrefix}lock_${recordType}_${safeRecord}`.slice(0, 128);
};

const isLockExpired = (lock: Pick<RecordEditLock, 'expiresAt'> | null | undefined): boolean => {
  if (!lock || !lock.expiresAt) return true;
  const expiresMs = Date.parse(lock.expiresAt);
  if (!Number.isFinite(expiresMs)) return true;
  return expiresMs <= Date.now();
};

const clampLockString = (val: string, maxLen: number, fallback: string): string => {
  const trimmed = (val || '').trim();
  return (trimmed.length > 0 ? trimmed : fallback).slice(0, maxLen);
};

// ============================================================================
// LOCAL / DEMO MULTI-TAB LOCK STORE (localStorage + BroadcastChannel)
// ============================================================================

const readLocalLocks = (): Record<string, RecordEditLock> => {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(LOCAL_LOCKS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, RecordEditLock>;
    const active: Record<string, RecordEditLock> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (v && !isLockExpired(v)) {
        active[k] = v;
      }
    }
    return active;
  } catch {
    return {};
  }
};

const writeLocalLocks = (locks: Record<string, RecordEditLock>): void => {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(LOCAL_LOCKS_STORAGE_KEY, JSON.stringify(locks));
  } catch {
    // Ignore storage quota errors
  }
  if (typeof BroadcastChannel !== 'undefined') {
    try {
      const channel = new BroadcastChannel(LOCK_CHANNEL_NAME);
      channel.postMessage({ type: 'LOCKS_UPDATED', at: Date.now() });
      channel.close();
    } catch {
      // Ignore BroadcastChannel errors
    }
  }
};

const acquireLocalLock = (
  lockId: string,
  payload: Omit<RecordEditLock, 'id' | 'acquiredAt' | 'expiresAt'>,
  forceTakeover = false
): { acquired: boolean; holder: RecordEditLock | null } => {
  const locks = readLocalLocks();
  const existing = locks[lockId];
  const now = Date.now();

  if (existing && !isLockExpired(existing) && existing.sessionId !== payload.sessionId && !forceTakeover) {
    return { acquired: false, holder: existing };
  }

  const nextLock: RecordEditLock = {
    ...payload,
    id: lockId,
    acquiredAt:
      existing && existing.sessionId === payload.sessionId
        ? existing.acquiredAt
        : new Date(now).toISOString(),
    expiresAt: new Date(now + LOCK_TTL_MS).toISOString(),
  };

  locks[lockId] = nextLock;
  writeLocalLocks(locks);
  return { acquired: true, holder: nextLock };
};

const releaseLocalLock = (lockId: string, sessionId: string): void => {
  const locks = readLocalLocks();
  const existing = locks[lockId];
  if (existing && existing.sessionId === sessionId) {
    delete locks[lockId];
    writeLocalLocks(locks);
  }
};

// ============================================================================
// CLOUD FIRESTORE LOCK OPERATIONS (Atomic Transaction Lease)
// ============================================================================

const acquireCloudLock = async (
  ownerUid: string,
  lockId: string,
  payload: Omit<RecordEditLock, 'id' | 'acquiredAt' | 'expiresAt'>,
  forceTakeover = false
): Promise<{ acquired: boolean; holder: RecordEditLock | null }> => {
  const docRef = doc(db, RECORD_LOCKS_COLLECTION, lockId);

  try {
    const result = await runTransaction(db, async (tx) => {
      const snap = await tx.get(docRef);
      const now = Date.now();
      const nowIso = new Date(now).toISOString();
      const expiresIso = new Date(now + LOCK_TTL_MS).toISOString();

      if (snap.exists()) {
        const data = snap.data() as Record<string, unknown>;
        const existingLock: RecordEditLock = {
          id: String(data.id || lockId),
          recordType: (data.recordType as LockableRecordType) || payload.recordType,
          recordId: String(data.recordId || payload.recordId),
          recordLabel: String(data.recordLabel || payload.recordLabel),
          lockedById: String(data.lockedById || ''),
          lockedByName: String(data.lockedByName || 'Another Staff Member'),
          lockedByRole: String(data.lockedByRole || 'Staff'),
          sessionId: String(data.sessionId || ''),
          acquiredAt: String(data.acquiredAt || nowIso),
          expiresAt: String(data.expiresAt || ''),
        };

        if (
          !isLockExpired(existingLock) &&
          existingLock.sessionId !== payload.sessionId &&
          !forceTakeover
        ) {
          return { acquired: false, holder: existingLock };
        }

        const nextAcquiredAt =
          existingLock.sessionId === payload.sessionId ? existingLock.acquiredAt : nowIso;

        tx.update(docRef, {
          recordLabel: clampLockString(payload.recordLabel, 200, 'Record'),
          lockedById: clampLockString(payload.lockedById, 128, 'staff'),
          lockedByName: clampLockString(payload.lockedByName, 160, 'Staff'),
          lockedByRole: clampLockString(payload.lockedByRole, 80, 'Staff'),
          sessionId: clampLockString(payload.sessionId, 128, CURRENT_TAB_SESSION_ID),
          acquiredAt: nextAcquiredAt,
          expiresAt: expiresIso,
          updatedAt: serverTimestamp(),
        });

        return {
          acquired: true,
          holder: {
            ...payload,
            id: lockId,
            acquiredAt: nextAcquiredAt,
            expiresAt: expiresIso,
          },
        };
      }

      tx.set(docRef, {
        id: lockId,
        recordType: payload.recordType,
        recordId: clampLockString(payload.recordId, 128, 'record'),
        recordLabel: clampLockString(payload.recordLabel, 200, 'Record'),
        lockedById: clampLockString(payload.lockedById, 128, 'staff'),
        lockedByName: clampLockString(payload.lockedByName, 160, 'Staff'),
        lockedByRole: clampLockString(payload.lockedByRole, 80, 'Staff'),
        sessionId: clampLockString(payload.sessionId, 128, CURRENT_TAB_SESSION_ID),
        acquiredAt: nowIso,
        expiresAt: expiresIso,
        ownerUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      return {
        acquired: true,
        holder: {
          ...payload,
          id: lockId,
          acquiredAt: nowIso,
          expiresAt: expiresIso,
        },
      };
    });

    return result;
  } catch (error) {
    // Soft-lock failure must never crash the user's workspace; log and fall back to local lock
    try {
      console.warn('Cloud record lock acquisition deferred:', error);
    } catch {
      // ignore
    }
    return acquireLocalLock(lockId, payload, forceTakeover);
  }
};

const releaseCloudLock = async (lockId: string, sessionId: string): Promise<void> => {
  const docRef = doc(db, RECORD_LOCKS_COLLECTION, lockId);
  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(docRef);
      if (!snap.exists()) return;
      const data = snap.data() as Record<string, unknown>;
      if (String(data.sessionId || '') === sessionId) {
        tx.delete(docRef);
      }
    });
  } catch {
    // Best-effort cleanup; expired locks auto-clear after TTL
    try {
      const localLocks = readLocalLocks();
      if (localLocks[lockId]?.sessionId === sessionId) {
        await deleteDoc(docRef);
      }
    } catch {
      // ignore
    }
  }
};

// ============================================================================
// REACT HOOK: useRecordEditLock
// ============================================================================

export interface UseRecordEditLockParams {
  ownerUid?: string | null;
  isCloudEnabled?: boolean;
  recordType: LockableRecordType;
  recordId?: string | null;
  recordLabel: string;
  currentUser: Pick<UserAccount, 'id' | 'name' | 'role'> | null;
  enabled: boolean;
  onLockTakenOver?: (previousHolder: RecordEditLock) => void;
}

export interface UseRecordEditLockResult {
  lockId: string | null;
  isLockedByOther: boolean;
  isOwnedByMe: boolean;
  isAcquiring: boolean;
  lockHolder: RecordEditLock | null;
  takeOverLock: () => Promise<boolean>;
  releaseLock: () => Promise<void>;
}

export const useRecordEditLock = (params: UseRecordEditLockParams): UseRecordEditLockResult => {
  const {
    ownerUid,
    isCloudEnabled = false,
    recordType,
    recordId,
    recordLabel,
    currentUser,
    enabled,
    onLockTakenOver,
  } = params;

  const [lockHolder, setLockHolder] = useState<RecordEditLock | null>(null);
  const [isAcquiring, setIsAcquiring] = useState(false);
  const [, setExpiryTick] = useState(0);

  const activeLockIdRef = useRef<string | null>(null);
  const onTakeOverRef = useRef(onLockTakenOver);
  onTakeOverRef.current = onLockTakenOver;

  const useCloud = Boolean(isCloudEnabled && ownerUid);
  const lockId =
    enabled && recordId ? buildRecordLockId(recordType, recordId, useCloud ? ownerUid : null) : null;

  const buildPayload = useCallback((): Omit<RecordEditLock, 'id' | 'acquiredAt' | 'expiresAt'> | null => {
    if (!recordId || !currentUser) return null;
    return {
      recordType,
      recordId,
      recordLabel: recordLabel || recordId,
      lockedById: currentUser.id,
      lockedByName: currentUser.name,
      lockedByRole: currentUser.role,
      sessionId: CURRENT_TAB_SESSION_ID,
    };
  }, [recordId, recordType, recordLabel, currentUser]);

  // Periodic tick so expired remote locks clear out even without a snapshot event
  useEffect(() => {
    if (!lockId) return;
    const timer = setInterval(() => {
      setExpiryTick((t) => t + 1);
    }, EXPIRY_SWEEP_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [lockId]);

  // Subscribe & acquire lease while modal is open
  useEffect(() => {
    if (!enabled || !lockId || !currentUser || !recordId) {
      setLockHolder(null);
      setIsAcquiring(false);
      return;
    }

    const payload = buildPayload();
    if (!payload) return;

    activeLockIdRef.current = lockId;
    let isCancelled = false;
    let unsubCloud: (() => void) | null = null;
    let channel: BroadcastChannel | null = null;

    const runAcquire = async (force = false) => {
      if (isCancelled) return;
      const res = useCloud && ownerUid
        ? await acquireCloudLock(ownerUid, lockId, payload, force)
        : acquireLocalLock(lockId, payload, force);
      if (!isCancelled) {
        setLockHolder(res.holder);
        setIsAcquiring(false);
      }
    };

    setIsAcquiring(true);
    void runAcquire(false);

    if (useCloud && ownerUid) {
      const docRef = doc(db, RECORD_LOCKS_COLLECTION, lockId);
      unsubCloud = onSnapshot(
        docRef,
        (snap) => {
          if (isCancelled) return;
          if (!snap.exists()) {
            setLockHolder(null);
            return;
          }
          const data = snap.data() as Record<string, unknown>;
          const parsed: RecordEditLock = {
            id: String(data.id || lockId),
            recordType: (data.recordType as LockableRecordType) || recordType,
            recordId: String(data.recordId || recordId),
            recordLabel: String(data.recordLabel || recordLabel),
            lockedById: String(data.lockedById || ''),
            lockedByName: String(data.lockedByName || 'Another Staff Member'),
            lockedByRole: String(data.lockedByRole || 'Staff'),
            sessionId: String(data.sessionId || ''),
            acquiredAt: String(data.acquiredAt || ''),
            expiresAt: String(data.expiresAt || ''),
          };
          setLockHolder(isLockExpired(parsed) ? null : parsed);
        },
        (err) => {
          try {
            handleFirestoreError(err, OperationType.GET, `${RECORD_LOCKS_COLLECTION}/${lockId}`);
          } catch {
            // Soft lock listener errors fall back gracefully
          }
        }
      );
    } else {
      const syncFromLocal = () => {
        if (isCancelled) return;
        const locks = readLocalLocks();
        const found = locks[lockId] || null;
        setLockHolder(found && !isLockExpired(found) ? found : null);
      };

      const onStorage = (e: StorageEvent) => {
        if (e.key === LOCAL_LOCKS_STORAGE_KEY) syncFromLocal();
      };
      window.addEventListener('storage', onStorage);

      if (typeof BroadcastChannel !== 'undefined') {
        try {
          channel = new BroadcastChannel(LOCK_CHANNEL_NAME);
          channel.onmessage = () => syncFromLocal();
        } catch {
          channel = null;
        }
      }

      unsubCloud = () => {
        window.removeEventListener('storage', onStorage);
        if (channel) {
          try {
            channel.close();
          } catch {
            // ignore
          }
        }
      };
    }

    // Heartbeat renewal while this session holds the lock (or to auto-claim if previous holder expired)
    const heartbeat = setInterval(() => {
      void runAcquire(false);
    }, HEARTBEAT_INTERVAL_MS);

    const handleBeforeUnload = () => {
      releaseLocalLock(lockId, CURRENT_TAB_SESSION_ID);
      if (useCloud) {
        void releaseCloudLock(lockId, CURRENT_TAB_SESSION_ID);
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);

    return () => {
      isCancelled = true;
      clearInterval(heartbeat);
      window.removeEventListener('beforeunload', handleBeforeUnload);
      if (unsubCloud) unsubCloud();
      releaseLocalLock(lockId, CURRENT_TAB_SESSION_ID);
      if (useCloud) {
        void releaseCloudLock(lockId, CURRENT_TAB_SESSION_ID);
      }
      if (activeLockIdRef.current === lockId) {
        activeLockIdRef.current = null;
      }
    };
  }, [enabled, lockId, useCloud, ownerUid, recordType, recordId, recordLabel, currentUser, buildPayload]);

  const activeHolder = lockHolder && !isLockExpired(lockHolder) ? lockHolder : null;
  const isOwnedByMe = Boolean(activeHolder && activeHolder.sessionId === CURRENT_TAB_SESSION_ID);
  const isLockedByOther = Boolean(activeHolder && activeHolder.sessionId !== CURRENT_TAB_SESSION_ID);

  const takeOverLock = useCallback(async (): Promise<boolean> => {
    if (!lockId) return false;
    const payload = buildPayload();
    if (!payload) return false;
    const previousHolder = activeHolder;
    const res =
      useCloud && ownerUid
        ? await acquireCloudLock(ownerUid, lockId, payload, true)
        : acquireLocalLock(lockId, payload, true);
    if (res.acquired) {
      setLockHolder(res.holder);
      if (previousHolder && previousHolder.sessionId !== CURRENT_TAB_SESSION_ID) {
        onTakeOverRef.current?.(previousHolder);
      }
    }
    return res.acquired;
  }, [lockId, buildPayload, activeHolder, useCloud, ownerUid]);

  const releaseLock = useCallback(async (): Promise<void> => {
    if (!lockId) return;
    releaseLocalLock(lockId, CURRENT_TAB_SESSION_ID);
    if (useCloud) {
      await releaseCloudLock(lockId, CURRENT_TAB_SESSION_ID);
    }
    setLockHolder((prev) => (prev?.sessionId === CURRENT_TAB_SESSION_ID ? null : prev));
  }, [lockId, useCloud]);

  return {
    lockId,
    isLockedByOther,
    isOwnedByMe,
    isAcquiring,
    lockHolder: activeHolder,
    takeOverLock,
    releaseLock,
  };
};
