import React, { useState } from 'react';
import {
  AlertTriangle,
  Lock,
  RefreshCw,
  ShieldAlert,
  UserCheck,
  X,
} from 'lucide-react';
import { ConcurrencyConflict, RecordEditLock } from '../../types';

export interface RecordLockBannerProps {
  isLockedByOther: boolean;
  lockHolder: RecordEditLock | null;
  canTakeOver?: boolean;
  onTakeOver?: () => Promise<boolean> | void;
  isStaleVersion?: boolean;
  staleModifiedBy?: string;
  staleModifiedByRole?: string;
  onReloadLatest?: () => void;
  className?: string;
}

/**
 * Displays real-time soft-lock presence ("Currently being edited by ...") and
 * live stale-version warnings inside shared edit modals using the Vantus/NexaERP
 * light SaaS visual language.
 */
export const RecordLockBanner: React.FC<RecordLockBannerProps> = ({
  isLockedByOther,
  lockHolder,
  canTakeOver = false,
  onTakeOver,
  isStaleVersion = false,
  staleModifiedBy,
  staleModifiedByRole,
  onReloadLatest,
  className = '',
}) => {
  const [takingOver, setTakingOver] = useState(false);

  if (!isLockedByOther && !isStaleVersion) return null;

  const handleTakeOver = async () => {
    if (!onTakeOver || takingOver) return;
    setTakingOver(true);
    try {
      await onTakeOver();
    } finally {
      setTakingOver(false);
    }
  };

  return (
    <div className={`space-y-2.5 ${className}`}>
      {isLockedByOther && lockHolder && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-amber-950">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-100 text-amber-700">
              <Lock className="h-4 w-4" />
            </div>
            <div className="text-xs leading-relaxed">
              <p className="font-semibold text-amber-950">
                Currently being edited by {lockHolder.lockedByName} ({lockHolder.lockedByRole})
              </p>
              <p className="text-amber-800">
                Read-only protection is active to prevent conflicting ledger updates. Wait for them to finish
                {canTakeOver ? ' or take over the edit lock if urgent.' : '.'}
              </p>
            </div>
          </div>

          {canTakeOver && onTakeOver && (
            <button
              type="button"
              onClick={handleTakeOver}
              disabled={takingOver}
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-amber-900 shadow-xs transition hover:bg-amber-100 disabled:opacity-60"
            >
              <UserCheck className="h-3.5 w-3.5" />
              {takingOver ? 'Taking Over...' : 'Take Over Lock'}
            </button>
          )}
        </div>
      )}

      {isStaleVersion && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-red-950">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-red-100 text-red-700">
              <AlertTriangle className="h-4 w-4" />
            </div>
            <div className="text-xs leading-relaxed">
              <p className="font-semibold text-red-950">
                Record updated while this form was open
                {staleModifiedBy ? ` by ${staleModifiedBy}` : ''}
                {staleModifiedByRole ? ` (${staleModifiedByRole})` : ''}
              </p>
              <p className="text-red-800">
                Reload the latest data before saving so you do not overwrite recent changes.
              </p>
            </div>
          </div>

          {onReloadLatest && (
            <button
              type="button"
              onClick={onReloadLatest}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#6347F5] px-3 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-[#5236E0]"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Reload Latest
            </button>
          )}
        </div>
      )}
    </div>
  );
};

export interface ConcurrencyConflictModalProps {
  conflicts: ConcurrencyConflict[];
  onReloadLatest: () => void;
  onDismiss: () => void;
}

/**
 * Shown whenever an atomic optimistic-concurrency write detects that another user
 * saved a newer version of the same record. Prevents silent data overwrites.
 */
export const ConcurrencyConflictModal: React.FC<ConcurrencyConflictModalProps> = ({
  conflicts,
  onReloadLatest,
  onDismiss,
}) => {
  if (!conflicts || conflicts.length === 0) return null;

  return (
    <div className="fixed inset-0 z-[95] flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-[2px]">
      <div className="w-full max-w-xl overflow-hidden rounded-2xl border border-[#E8EBF0] bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#E8EBF0] bg-red-50/70 px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-red-100 text-red-600">
              <ShieldAlert className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-[#14171F]">
                Concurrent Edit Conflict Prevented
              </h3>
              <p className="text-xs text-[#6B7280]">
                Another user saved newer changes while you were editing. Your stale write was safely blocked.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onDismiss}
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-white hover:text-slate-700"
            aria-label="Close conflict dialog"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="max-h-[55vh] space-y-3 overflow-y-auto px-6 py-5">
          {conflicts.map((conflict) => (
            <div
              key={conflict.id}
              className="rounded-xl border border-[#E8EBF0] bg-[#F8F9FB] p-4"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold text-[#14171F]">
                    {conflict.recordLabel}
                  </p>
                  <p className="mt-0.5 text-xs text-[#6B7280]">
                    Collection: <span className="font-medium text-slate-700">{conflict.collectionName}</span>
                  </p>
                </div>
                <span className="rounded-md border border-red-200 bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-red-700">
                  v{conflict.localVersion} → v{conflict.serverVersion}
                </span>
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-[#E8EBF0] pt-2.5 text-xs text-slate-600">
                <span>
                  Latest saved by:{' '}
                  <strong className="text-slate-900">
                    {conflict.serverModifiedBy || 'Another staff member'}
                  </strong>
                  {conflict.serverModifiedByRole ? ` (${conflict.serverModifiedByRole})` : ''}
                </span>
                <span className="text-slate-400">•</span>
                <span>{new Date(conflict.detectedAt).toLocaleTimeString()}</span>
              </div>
            </div>
          ))}

          <p className="text-xs leading-relaxed text-[#6B7280]">
            All posted ledger entries remain append-only and intact. Click{' '}
            <strong className="text-slate-800">Load Latest State</strong> to refresh your workspace with the
            server&apos;s authoritative version before re-applying any needed changes.
          </p>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2.5 border-t border-[#E8EBF0] bg-[#F8F9FB] px-6 py-4">
          <button
            type="button"
            onClick={onDismiss}
            className="rounded-xl border border-[#E8EBF0] bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
          >
            Dismiss
          </button>
          <button
            type="button"
            onClick={onReloadLatest}
            className="inline-flex items-center gap-2 rounded-xl bg-[#6347F5] px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-[#5236E0]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Load Latest State
          </button>
        </div>
      </div>
    </div>
  );
};
