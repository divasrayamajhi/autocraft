import { TenantAuditLogEntry } from '../types';

export interface AuditActor {
  id?: string;
  name: string;
  role: string;
}

export interface RecordDiffResult {
  changedFields: string[];
  beforeSnapshot: Record<string, unknown>;
  afterSnapshot: Record<string, unknown>;
  summary: string;
}

const SKIP_DIFF_KEYS = new Set<string>([
  'password',
  'attachmentDataUrl',
  'dataUrl',
  'photoUrl',
  'avatarUrl',
  'cryptographicSignature',
  'updatedAt',
  'lastModifiedAt',
  'lastModifiedBy',
  'lastModifiedByRole',
  'version',
]);

const MAX_STRING_LEN = 120;

const sanitizeSnapshotValue = (value: unknown): unknown => {
  if (value === undefined) return null;
  if (value === null || typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'string') {
    if (value.startsWith('data:')) return '[binary attachment]';
    return value.length > MAX_STRING_LEN ? `${value.slice(0, MAX_STRING_LEN)}…` : value;
  }
  if (Array.isArray(value)) {
    return value.length <= 5
      ? value.map((item) =>
          typeof item === 'object' && item !== null ? '[item]' : sanitizeSnapshotValue(item)
        )
      : `[${value.length} items]`;
  }
  if (typeof value === 'object') {
    const keys = Object.keys(value as Record<string, unknown>);
    return `{${keys.slice(0, 4).join(', ')}${keys.length > 4 ? ', …' : ''}}`;
  }
  return String(value);
};

const stableCompare = (a: unknown, b: unknown): boolean => {
  if (a === b) return true;
  if (a == null && b == null) return true;
  if (typeof a !== typeof b) return false;
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return false;
  }
};

export const formatDiffValue = (value: unknown): string => {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'number') {
    return Number.isInteger(value) ? value.toLocaleString('en-IN') : value.toFixed(2);
  }
  if (Array.isArray(value)) return value.join(', ');
  return String(value);
};

/**
 * Computes a compact, safe Before -> After diff between two versions of a record,
 * omitting sensitive or oversized binary fields.
 */
export const computeRecordDiff = (
  before?: Record<string, unknown> | null,
  after?: Record<string, unknown> | null
): RecordDiffResult => {
  const beforeObj = before || {};
  const afterObj = after || {};
  const allKeys = Array.from(new Set([...Object.keys(beforeObj), ...Object.keys(afterObj)]));

  const changedFields: string[] = [];
  const beforeSnapshot: Record<string, unknown> = {};
  const afterSnapshot: Record<string, unknown> = {};

  for (const key of allKeys) {
    if (SKIP_DIFF_KEYS.has(key)) continue;
    const prevVal = beforeObj[key];
    const nextVal = afterObj[key];
    if (!stableCompare(prevVal, nextVal)) {
      changedFields.push(key);
      beforeSnapshot[key] = sanitizeSnapshotValue(prevVal);
      afterSnapshot[key] = sanitizeSnapshotValue(nextVal);
    }
  }

  const summary =
    changedFields.length === 0
      ? 'No field changes detected'
      : changedFields
          .slice(0, 4)
          .map(
            (field) =>
              `${field}: ${formatDiffValue(beforeSnapshot[field])} → ${formatDiffValue(afterSnapshot[field])}`
          )
          .join(' | ') + (changedFields.length > 4 ? ` (+${changedFields.length - 4} more)` : '');

  return {
    changedFields,
    beforeSnapshot,
    afterSnapshot,
    summary,
  };
};

export interface BuildAuditDiffEntryParams {
  actor: AuditActor;
  module: string;
  action: string;
  entityType: string;
  entityRef: string;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
  details?: string;
  severity?: 'Info' | 'Warning' | 'Critical';
  conflictDetected?: boolean;
}

export const buildAuditDiffEntry = (params: BuildAuditDiffEntryParams): TenantAuditLogEntry => {
  const hasBeforeAndAfter = Boolean(params.before || params.after);
  const diff = hasBeforeAndAfter ? computeRecordDiff(params.before, params.after) : null;
  const baseDetails = params.details || (diff ? diff.summary : params.action);
  const detailsWithDiff =
    params.details && diff && diff.changedFields.length > 0 && !params.details.includes('→')
      ? `${params.details} (${diff.summary})`
      : baseDetails;

  return {
    id: `AUD-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: new Date().toISOString(),
    actorId: params.actor.id,
    actorName: params.actor.name,
    actorRole: params.actor.role,
    module: params.module,
    action: params.action,
    entityType: params.entityType,
    entityRef: params.entityRef,
    details: detailsWithDiff,
    severity: params.severity || (params.conflictDetected ? 'Warning' : 'Info'),
    ...(diff && diff.changedFields.length > 0
      ? {
          beforeSnapshot: diff.beforeSnapshot,
          afterSnapshot: diff.afterSnapshot,
          changedFields: diff.changedFields,
        }
      : {}),
    ...(params.conflictDetected ? { conflictDetected: true } : {}),
  };
};

/**
 * Stamps monotonic optimistic concurrency metadata onto any mutable record.
 */
export const stampVersionedMutation = <
  T extends {
    version?: number;
    lastModifiedBy?: string;
    lastModifiedByRole?: string;
    lastModifiedAt?: string;
  }
>(
  record: T,
  actor?: AuditActor | null
): T => {
  const nextVersion = typeof record.version === 'number' && record.version >= 1 ? record.version + 1 : 1;
  return {
    ...record,
    version: nextVersion,
    lastModifiedBy: actor?.name || 'System',
    lastModifiedByRole: actor?.role || 'Staff',
    lastModifiedAt: new Date().toISOString(),
  };
};
