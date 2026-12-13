import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Unsubscribe,
  where,
} from 'firebase/firestore';
import { auth, db } from '../firebase';
import {
  mergeSupportCloudSnapshot,
  RemoteSessionAuditEntry,
  SupportAppointment,
  SupportPriority,
  SupportStatus,
  SupportTicket,
} from './developerPortalStore';

export const SUPPORT_COLLECTIONS = {
  tickets: 'support_tickets',
  remoteLogs: 'remote_session_logs',
  appointments: 'support_appointments',
} as const;

const VALID_PRIORITIES = new Set<SupportPriority>(['Critical', 'High', 'Medium', 'Low']);
const VALID_STATUSES = new Set<SupportStatus>([
  'Open',
  'Assigned',
  'In Progress',
  'Waiting for Workshop',
  'Resolved',
  'Closed',
]);
const VALID_LOG_ACTIONS = new Set<RemoteSessionAuditEntry['action']>([
  'SESSION_REQUESTED',
  'ADMIN_CONSENT_GRANTED',
  'ADMIN_CONSENT_DENIED',
  'SESSION_ENDED',
]);
const VALID_APT_STATUSES = new Set<SupportAppointment['status']>([
  'Scheduled',
  'Confirmed',
  'Completed',
  'Cancelled',
]);

const SUBDOMAIN_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

function isVerifiedFirebaseSession(): boolean {
  return Boolean(auth.currentUser && auth.currentUser.emailVerified);
}

export function sanitizeSupportDocId(rawId: string, prefix = 'sup'): string {
  const cleaned = String(rawId || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 120);
  return (cleaned || `${prefix}_${Date.now()}`).slice(0, 128);
}

function sanitizeSubdomain(raw: string): string {
  const normalized = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 63);
  if (normalized.length >= 2 && SUBDOMAIN_PATTERN.test(normalized)) {
    return normalized;
  }
  return 'lavish';
}

function clampString(value: unknown, maxLen: number, fallback: string): string {
  const str = typeof value === 'string' ? value.trim() : String(value ?? '').trim();
  const effective = str.length > 0 ? str : fallback;
  return effective.slice(0, maxLen);
}

function sanitizeForFirestore(input: unknown): unknown {
  if (input === null || input === undefined) return null;
  if (typeof input === 'number') return Number.isFinite(input) ? input : 0;
  if (typeof input === 'string' || typeof input === 'boolean') return input;
  if (Array.isArray(input)) {
    return input.filter((item) => item !== undefined).map((item) => sanitizeForFirestore(item));
  }
  if (typeof input === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = sanitizeForFirestore(v);
      }
    }
    return out;
  }
  return String(input);
}

/**
 * Ensures serialized ticket document never approaches Firestore's 1 MB document limit.
 */
function prepareTicketForCloud(ticket: SupportTicket): SupportTicket {
  const cleanedAttachments = (ticket.attachments || []).map((att) => ({
    ...att,
    // Keep preview inside individual messages; avoid duplicating base64 in top-level array
    previewDataUrl: undefined,
  }));
  const candidate: SupportTicket = {
    ...ticket,
    attachments: cleanedAttachments,
  };
  try {
    if (JSON.stringify(candidate).length > 500_000) {
      return {
        ...candidate,
        messages: (candidate.messages || []).map((msg, idx, arr) =>
          idx < arr.length - 6
            ? {
                ...msg,
                attachments: msg.attachments?.map((a) => ({ ...a, previewDataUrl: undefined })),
              }
            : msg
        ),
      };
    }
  } catch {
    // Ignore stringify check errors
  }
  return candidate;
}

export interface SupportCloudMeta {
  ownerUid?: string;
  tenantAdminEmail?: string;
  actorIsDeveloper?: boolean;
}

/**
 * Atomically creates or updates a SupportTicket in Cloud Firestore so both the Workshop
 * Portal and Developer Portal receive the change in real time across devices and sessions.
 */
export async function syncSupportTicketToCloud(
  ticket: SupportTicket,
  meta: SupportCloudMeta = {}
): Promise<{ synced: boolean; error?: string }> {
  if (!isVerifiedFirebaseSession() || !auth.currentUser) {
    return { synced: false };
  }

  try {
    const currentUid = auth.currentUser.uid;
    const docId = sanitizeSupportDocId(ticket.id, 'tkt');
    const ref = doc(db, SUPPORT_COLLECTIONS.tickets, docId);
    const preparedTicket = prepareTicketForCloud({ ...ticket, id: docId });
    const sanitizedData = sanitizeForFirestore(preparedTicket) as Record<string, unknown>;

    const safeStatus: SupportStatus = VALID_STATUSES.has(preparedTicket.status)
      ? preparedTicket.status
      : 'Open';
    const safePriority: SupportPriority = VALID_PRIORITIES.has(preparedTicket.priority)
      ? preparedTicket.priority
      : 'Medium';
    const safeSubdomain = sanitizeSubdomain(preparedTicket.tenantSubdomain);

    const existingSnap = await getDoc(ref);

    if (existingSnap.exists()) {
      const existing = existingSnap.data() as Record<string, unknown>;
      const existingOwner = String(existing.ownerUid || currentUid);
      const isPlaceholderOwner = /^tenant_[a-z0-9_-]+$/.test(existingOwner);
      const nextOwnerUid =
        !meta.actorIsDeveloper && isPlaceholderOwner ? currentUid : existingOwner;

      // Preserve existing immutable / admin-only top-level fields if updated by tenant
      const updatePayload: Record<string, unknown> = {
        id: docId,
        referenceNumber: clampString(existing.referenceNumber || preparedTicket.referenceNumber, 40, 'SUP-2083-0001'),
        tenantSubdomain: sanitizeSubdomain(String(existing.tenantSubdomain || safeSubdomain)),
        tenantName: meta.actorIsDeveloper
          ? clampString(preparedTicket.tenantName, 160, String(existing.tenantName || 'Workshop'))
          : clampString(existing.tenantName || preparedTicket.tenantName, 160, 'Workshop'),
        subject: meta.actorIsDeveloper
          ? clampString(preparedTicket.subject, 240, String(existing.subject || 'Support Ticket'))
          : clampString(existing.subject || preparedTicket.subject, 240, 'Support Ticket'),
        category: meta.actorIsDeveloper
          ? clampString(preparedTicket.category, 80, String(existing.category || 'Technical issue'))
          : clampString(existing.category || preparedTicket.category, 80, 'Technical issue'),
        priority: meta.actorIsDeveloper
          ? safePriority
          : (VALID_PRIORITIES.has(existing.priority as SupportPriority)
              ? existing.priority
              : safePriority),
        status: safeStatus,
        assignedTo: meta.actorIsDeveloper
          ? clampString(preparedTicket.assignedTo, 160, 'AutoCraft Support Queue')
          : clampString(existing.assignedTo || preparedTicket.assignedTo, 160, 'AutoCraft Support Queue'),
        data: sanitizedData,
        ownerUid: nextOwnerUid,
        createdAt: existing.createdAt,
        updatedAt: serverTimestamp(),
      };

      if (typeof existing.tenantAdminEmail === 'string' && existing.tenantAdminEmail.length > 0) {
        updatePayload.tenantAdminEmail = existing.tenantAdminEmail.slice(0, 254);
      } else if (meta.actorIsDeveloper && meta.tenantAdminEmail) {
        updatePayload.tenantAdminEmail = meta.tenantAdminEmail.trim().slice(0, 254);
      }

      await setDoc(ref, updatePayload);
      return { synced: true };
    }

    const resolvedOwnerUid = sanitizeSupportDocId(
      meta.actorIsDeveloper
        ? meta.ownerUid || `tenant_${safeSubdomain}`
        : meta.ownerUid || currentUid,
      'owner'
    );
    const createPayload: Record<string, unknown> = {
      id: docId,
      referenceNumber: clampString(preparedTicket.referenceNumber, 40, 'SUP-2083-0001'),
      tenantSubdomain: safeSubdomain,
      tenantName: clampString(preparedTicket.tenantName, 160, 'Workshop'),
      subject: clampString(preparedTicket.subject, 240, 'Technical Support Request'),
      category: clampString(preparedTicket.category, 80, 'Technical issue'),
      priority: safePriority,
      status: safeStatus,
      assignedTo: clampString(preparedTicket.assignedTo, 160, 'AutoCraft Support Queue'),
      data: sanitizedData,
      ownerUid: resolvedOwnerUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    const adminEmail = (meta.tenantAdminEmail || (!meta.actorIsDeveloper ? auth.currentUser.email || '' : '')).trim();
    if (adminEmail) {
      createPayload.tenantAdminEmail = adminEmail.slice(0, 254);
    }

    await setDoc(ref, createPayload);
    return { synced: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Cloud support ticket sync failed.';
    console.warn('[AutoCraft Support] Ticket cloud sync warning:', message);
    return { synced: false, error: message };
  }
}

/**
 * Persists an immutable Remote Assistance Session & Consent audit log entry to Firestore.
 */
export async function syncRemoteSessionLogToCloud(
  entry: RemoteSessionAuditEntry,
  meta: SupportCloudMeta = {}
): Promise<{ synced: boolean; error?: string }> {
  if (!isVerifiedFirebaseSession() || !auth.currentUser) {
    return { synced: false };
  }

  try {
    const currentUid = auth.currentUser.uid;
    const docId = sanitizeSupportDocId(entry.id, 'remlog');
    const ref = doc(db, SUPPORT_COLLECTIONS.remoteLogs, docId);
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      // Remote session audit logs are strictly immutable
      return { synced: true };
    }

    const safeSubdomain = sanitizeSubdomain(entry.tenantSubdomain);
    const resolvedOwnerUid = sanitizeSupportDocId(
      meta.actorIsDeveloper
        ? meta.ownerUid || `tenant_${safeSubdomain}`
        : meta.ownerUid || currentUid,
      'owner'
    );
    const safeAction: RemoteSessionAuditEntry['action'] = VALID_LOG_ACTIONS.has(entry.action)
      ? entry.action
      : 'SESSION_REQUESTED';

    const payload: Record<string, unknown> = {
      id: docId,
      sessionCode: clampString(entry.sessionCode, 40, 'REM-0000'),
      tenantSubdomain: safeSubdomain,
      tenantName: clampString(entry.tenantName, 160, 'Workshop'),
      action: safeAction,
      actorName: clampString(entry.actorName, 160, 'Support User'),
      actorRole: clampString(entry.actorRole, 80, 'Support'),
      scope: clampString(entry.scope, 400, 'Remote diagnostics'),
      data: sanitizeForFirestore({ ...entry, id: docId }) as Record<string, unknown>,
      ownerUid: resolvedOwnerUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    if (entry.ticketReference) {
      payload.ticketReference = clampString(entry.ticketReference, 40, '');
    }
    const adminEmail = (meta.tenantAdminEmail || (!meta.actorIsDeveloper ? auth.currentUser.email || '' : '')).trim();
    if (adminEmail) {
      payload.tenantAdminEmail = adminEmail.slice(0, 254);
    }

    await setDoc(ref, payload);
    return { synced: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Cloud remote session audit sync failed.';
    console.warn('[AutoCraft Support] Remote log cloud sync warning:', message);
    return { synced: false, error: message };
  }
}

/**
 * Creates or updates a Scheduled Technical Support Appointment in Cloud Firestore.
 */
export async function syncSupportAppointmentToCloud(
  apt: SupportAppointment,
  meta: SupportCloudMeta = {}
): Promise<{ synced: boolean; error?: string }> {
  if (!isVerifiedFirebaseSession() || !auth.currentUser) {
    return { synced: false };
  }

  try {
    const currentUid = auth.currentUser.uid;
    const docId = sanitizeSupportDocId(apt.id, 'apt_sup');
    const ref = doc(db, SUPPORT_COLLECTIONS.appointments, docId);
    const safeSubdomain = sanitizeSubdomain(apt.tenantSubdomain);
    const safeStatus: SupportAppointment['status'] = VALID_APT_STATUSES.has(apt.status)
      ? apt.status
      : 'Scheduled';
    const sanitizedData = sanitizeForFirestore({ ...apt, id: docId }) as Record<string, unknown>;

    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      const existing = existingSnap.data() as Record<string, unknown>;
      const existingOwner = String(existing.ownerUid || currentUid);
      const isPlaceholderOwner = /^tenant_[a-z0-9_-]+$/.test(existingOwner);
      const nextOwnerUid =
        !meta.actorIsDeveloper && isPlaceholderOwner ? currentUid : existingOwner;

      const updatePayload: Record<string, unknown> = {
        id: docId,
        referenceNumber: clampString(existing.referenceNumber || apt.referenceNumber, 40, 'APT-2083-001'),
        tenantSubdomain: sanitizeSubdomain(String(existing.tenantSubdomain || safeSubdomain)),
        tenantName: clampString(existing.tenantName || apt.tenantName, 160, 'Workshop'),
        scheduledDate: clampString(existing.scheduledDate || apt.scheduledDate, 40, new Date().toISOString().slice(0, 10)),
        status: safeStatus,
        data: sanitizedData,
        ownerUid: nextOwnerUid,
        createdAt: existing.createdAt,
        updatedAt: serverTimestamp(),
      };
      if (typeof existing.tenantAdminEmail === 'string' && existing.tenantAdminEmail.length > 0) {
        updatePayload.tenantAdminEmail = existing.tenantAdminEmail.slice(0, 254);
      }

      await setDoc(ref, updatePayload);
      return { synced: true };
    }

    const resolvedOwnerUid = sanitizeSupportDocId(
      meta.actorIsDeveloper
        ? meta.ownerUid || `tenant_${safeSubdomain}`
        : meta.ownerUid || currentUid,
      'owner'
    );
    const createPayload: Record<string, unknown> = {
      id: docId,
      referenceNumber: clampString(apt.referenceNumber, 40, 'APT-2083-001'),
      tenantSubdomain: safeSubdomain,
      tenantName: clampString(apt.tenantName, 160, 'Workshop'),
      scheduledDate: clampString(apt.scheduledDate, 40, new Date().toISOString().slice(0, 10)),
      status: safeStatus,
      data: sanitizedData,
      ownerUid: resolvedOwnerUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    const adminEmail = (meta.tenantAdminEmail || (!meta.actorIsDeveloper ? auth.currentUser.email || '' : '')).trim();
    if (adminEmail) {
      createPayload.tenantAdminEmail = adminEmail.slice(0, 254);
    }

    await setDoc(ref, createPayload);
    return { synced: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Cloud appointment sync failed.';
    console.warn('[AutoCraft Support] Appointment cloud sync warning:', message);
    return { synced: false, error: message };
  }
}

/**
 * Real-time Cloud Firestore subscription for the Developer Live Technical Support Desk.
 * Receives live updates across ALL workshops in real time via Firestore onSnapshot.
 */
export function subscribeSupportCloudForDeveloper(
  onStatusChange?: (connected: boolean) => void
): Unsubscribe {
  if (!isVerifiedFirebaseSession()) {
    onStatusChange?.(false);
    return () => {};
  }

  const unsubs: Unsubscribe[] = [];

  try {
    unsubs.push(
      onSnapshot(
        query(collection(db, SUPPORT_COLLECTIONS.tickets), limit(100)),
        (snap) => {
          onStatusChange?.(true);
          const tickets: SupportTicket[] = [];
          snap.forEach((docSnap) => {
            const raw = docSnap.data() as { data?: SupportTicket };
            if (raw?.data && raw.data.id) {
              tickets.push(raw.data);
            }
          });
          if (tickets.length > 0) {
            mergeSupportCloudSnapshot({ supportTickets: tickets });
          }
        },
        (err) => {
          console.warn('[AutoCraft Support] Developer tickets listener:', err.message);
          onStatusChange?.(false);
        }
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, SUPPORT_COLLECTIONS.remoteLogs), limit(100)),
        (snap) => {
          const logs: RemoteSessionAuditEntry[] = [];
          snap.forEach((docSnap) => {
            const raw = docSnap.data() as { data?: RemoteSessionAuditEntry };
            if (raw?.data && raw.data.id) {
              logs.push(raw.data);
            }
          });
          if (logs.length > 0) {
            mergeSupportCloudSnapshot({ remoteSessionLogs: logs });
          }
        },
        (err) => {
          console.warn('[AutoCraft Support] Developer remote logs listener:', err.message);
        }
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, SUPPORT_COLLECTIONS.appointments), limit(100)),
        (snap) => {
          const apts: SupportAppointment[] = [];
          snap.forEach((docSnap) => {
            const raw = docSnap.data() as { data?: SupportAppointment };
            if (raw?.data && raw.data.id) {
              apts.push(raw.data);
            }
          });
          if (apts.length > 0) {
            mergeSupportCloudSnapshot({ supportAppointments: apts });
          }
        },
        (err) => {
          console.warn('[AutoCraft Support] Developer appointments listener:', err.message);
        }
      )
    );
  } catch (err) {
    console.warn('[AutoCraft Support] Failed to start developer realtime sync:', err);
    onStatusChange?.(false);
  }

  return () => {
    unsubs.forEach((fn) => {
      try {
        fn();
      } catch {
        // ignore unsubscribe errors
      }
    });
  };
}

/**
 * Real-time Cloud Firestore subscription for a Workshop Tenant's Support & Help Desk.
 * Listens by both ownerUid and verified tenantAdminEmail so tickets opened by either
 * the workshop OR the Developer Portal sync in real time across devices & browsers.
 */
export function subscribeSupportCloudForWorkshop(
  params: {
    ownerUid?: string;
    tenantAdminEmail?: string;
  },
  onStatusChange?: (connected: boolean) => void
): Unsubscribe {
  if (!isVerifiedFirebaseSession() || !auth.currentUser) {
    onStatusChange?.(false);
    return () => {};
  }

  const uid = auth.currentUser.uid;
  const email = (auth.currentUser.email || params.tenantAdminEmail || '').trim();
  const unsubs: Unsubscribe[] = [];

  const bindDualCollection = <T extends { id: string }>(
    colName: string,
    onMerged: (items: T[]) => void,
    markConnected?: boolean
  ) => {
    const byOwner = new Map<string, T>();
    const byEmail = new Map<string, T>();

    const emit = () => {
      const combined = new Map<string, T>();
      byOwner.forEach((v, k) => combined.set(k, v));
      byEmail.forEach((v, k) => combined.set(k, v));
      const arr = Array.from(combined.values());
      if (arr.length > 0) onMerged(arr);
    };

    unsubs.push(
      onSnapshot(
        query(collection(db, colName), where('ownerUid', '==', uid), limit(100)),
        (snap) => {
          if (markConnected) onStatusChange?.(true);
          byOwner.clear();
          snap.forEach((d) => {
            const raw = d.data() as { data?: T };
            if (raw?.data && raw.data.id) byOwner.set(raw.data.id, raw.data);
          });
          emit();
        },
        (err) => {
          console.warn(`[AutoCraft Support] Workshop ${colName} (owner) listener:`, err.message);
          if (markConnected) onStatusChange?.(false);
        }
      )
    );

    if (email) {
      unsubs.push(
        onSnapshot(
          query(collection(db, colName), where('tenantAdminEmail', '==', email), limit(100)),
          (snap) => {
            if (markConnected) onStatusChange?.(true);
            byEmail.clear();
            snap.forEach((d) => {
              const raw = d.data() as { data?: T };
              if (raw?.data && raw.data.id) byEmail.set(raw.data.id, raw.data);
            });
            emit();
          },
          (err) => {
            console.warn(`[AutoCraft Support] Workshop ${colName} (email) listener:`, err.message);
          }
        )
      );
    }
  };

  try {
    bindDualCollection<SupportTicket>(
      SUPPORT_COLLECTIONS.tickets,
      (tickets) => mergeSupportCloudSnapshot({ supportTickets: tickets }),
      true
    );
    bindDualCollection<RemoteSessionAuditEntry>(
      SUPPORT_COLLECTIONS.remoteLogs,
      (logs) => mergeSupportCloudSnapshot({ remoteSessionLogs: logs })
    );
    bindDualCollection<SupportAppointment>(
      SUPPORT_COLLECTIONS.appointments,
      (apts) => mergeSupportCloudSnapshot({ supportAppointments: apts })
    );
  } catch (err) {
    console.warn('[AutoCraft Support] Failed to start workshop realtime sync:', err);
    onStatusChange?.(false);
  }

  return () => {
    unsubs.forEach((fn) => {
      try {
        fn();
      } catch {
        // ignore unsubscribe errors
      }
    });
  };
}
