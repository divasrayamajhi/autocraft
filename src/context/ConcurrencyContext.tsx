import React, { createContext, useContext } from 'react';
import { LockableRecordType, RecordEditLock, UserAccount } from '../types';
import { useRecordEditLock, UseRecordEditLockResult } from '../services/concurrencyService';

export interface ConcurrencyContextValue {
  ownerUid: string | null;
  isCloudLockEnabled: boolean;
  currentUser: UserAccount | null;
  canTakeOverLocks: boolean;
  onLockTakeoverAudit?: (
    recordType: LockableRecordType,
    recordLabel: string,
    previousHolder: RecordEditLock
  ) => void;
}

const ConcurrencyContext = createContext<ConcurrencyContextValue>({
  ownerUid: null,
  isCloudLockEnabled: false,
  currentUser: null,
  canTakeOverLocks: false,
});

export const ConcurrencyProvider: React.FC<{
  value: ConcurrencyContextValue;
  children: React.ReactNode;
}> = ({ value, children }) => (
  <ConcurrencyContext.Provider value={value}>{children}</ConcurrencyContext.Provider>
);

export const useConcurrencyContext = (): ConcurrencyContextValue => useContext(ConcurrencyContext);

/**
 * Convenience hook for any edit dialog inside the workspace. Automatically
 * picks up the active tenant's cloud lock status, current staff identity,
 * takeover permission, and LOCK_TAKEOVER audit logger.
 */
export const useWorkspaceRecordLock = (params: {
  recordType: LockableRecordType;
  recordId?: string | null;
  recordLabel: string;
  enabled: boolean;
}): UseRecordEditLockResult & { canTakeOver: boolean } => {
  const ctx = useConcurrencyContext();
  const lock = useRecordEditLock({
    ownerUid: ctx.ownerUid,
    isCloudEnabled: ctx.isCloudLockEnabled,
    recordType: params.recordType,
    recordId: params.recordId,
    recordLabel: params.recordLabel,
    currentUser: ctx.currentUser,
    enabled: params.enabled,
    onLockTakenOver: (prev) => {
      ctx.onLockTakeoverAudit?.(params.recordType, params.recordLabel, prev);
    },
  });

  return {
    ...lock,
    canTakeOver: ctx.canTakeOverLocks,
  };
};
