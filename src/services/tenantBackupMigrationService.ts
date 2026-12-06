import {
  BackupTriggerType,
  TenantBackupLog,
  TenantBackupPolicy,
  TenantBackupRecord,
  TenantBillingMigrationRecord,
  TenantBillingMode,
  TenantModuleHistoryRecord,
} from '../types';
import {
  enforceModuleDependencies,
  getTenantBillingMode,
  loadDemoTenantWorkspaceSnapshot,
  saveDemoTenantWorkspaceSnapshot,
  TenantModuleKey,
  TenantRecord,
} from './apiClient';
import { AppDatabase, storage } from './storageService';
import { generateUniqueId, recomputeGlBalancesFromJournal } from '../utils/accountingEngine';

const BACKUP_VAULT_META_KEY = 'AUTOCRAFT_ENCRYPTED_BACKUP_VAULT_META_V1';
const BACKUP_VAULT_PAYLOAD_PREFIX = 'AUTOCRAFT_ENCRYPTED_BACKUP_BLOB_';
const BACKUP_LOGS_KEY = 'AUTOCRAFT_BACKUP_AUDIT_LOGS_V1';
const MODULE_HISTORY_KEY = 'AUTOCRAFT_TENANT_MODULE_HISTORY_V1';
const MIGRATION_HISTORY_KEY = 'AUTOCRAFT_TENANT_MIGRATION_HISTORY_V1';
const BACKUP_POLICY_KEY = 'AUTOCRAFT_TENANT_BACKUP_POLICY_V1';

// In-memory fallback vault for headless/Node automated test runs when localStorage is unavailable
const memoryVaultStore = new Map<string, string>();

const safeGetItem = (key: string): string | null => {
  if (typeof localStorage !== 'undefined') {
    try {
      return localStorage.getItem(key);
    } catch {
      // Fallback to in-memory vault
    }
  }
  return memoryVaultStore.get(key) ?? null;
};

const safeSetItem = (key: string, value: string): void => {
  memoryVaultStore.set(key, value);
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(key, value);
    } catch {
      // Keep in-memory copy when browser localStorage quota is tight
    }
  }
};

export interface EncryptedBackupEnvelope {
  version: 1;
  algorithm: 'AES-256-GCM';
  tenantId: string;
  tenantSubdomain: string;
  ivBase64: string;
  saltBase64: string;
  ciphertextBase64: string;
  checksumSha256: string;
}

export interface BackupSnapshotPayload {
  tenantId: string;
  tenantSubdomain: string;
  tenantName: string;
  billingMode: TenantBillingMode;
  enabledModules: TenantModuleKey[];
  capturedAt: string;
  database: AppDatabase;
}

const getSubtleCrypto = (): SubtleCrypto => {
  const c = typeof globalThis !== 'undefined' ? (globalThis as any).crypto : undefined;
  if (!c || !c.subtle) {
    throw new Error('WebCrypto SubtleCrypto is unavailable in this runtime.');
  }
  return c.subtle as SubtleCrypto;
};

const getRandomBytes = (length: number): Uint8Array => {
  const buf = new Uint8Array(length);
  (globalThis as any).crypto.getRandomValues(buf);
  return buf;
};

const bytesToBase64 = (bytes: Uint8Array): string => {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
};

const base64ToBytes = (b64: string): Uint8Array => {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
};

const bytesToHex = (bytes: Uint8Array): string =>
  Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

export async function computeSha256Hex(plaintext: string): Promise<string> {
  const subtle = getSubtleCrypto();
  const data = new TextEncoder().encode(plaintext);
  const digest = await subtle.digest('SHA-256', data);
  return bytesToHex(new Uint8Array(digest));
}

async function deriveTenantAesKey(tenantId: string, tenantSubdomain: string, salt: Uint8Array): Promise<CryptoKey> {
  const subtle = getSubtleCrypto();
  // Per-tenant key derivation scoped strictly to tenantId + subdomain + random salt.
  // Production server backups additionally wrap keys with server-side KMS/BACKUP_ENCRYPTION_KEY.
  const keyMaterial = await subtle.importKey(
    'raw',
    new TextEncoder().encode(`AUTOCRAFTPRO::VAULT::${tenantId}::${tenantSubdomain.toLowerCase()}`),
    { name: 'PBKDF2' },
    false,
    ['deriveKey']
  );

  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt as unknown as BufferSource,
      iterations: 100_000,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function encryptTenantBackupPayload(
  tenantId: string,
  tenantSubdomain: string,
  plaintextJson: string
): Promise<EncryptedBackupEnvelope> {
  const subtle = getSubtleCrypto();
  const salt = getRandomBytes(16);
  const iv = getRandomBytes(12);
  const key = await deriveTenantAesKey(tenantId, tenantSubdomain, salt);
  const checksumSha256 = await computeSha256Hex(plaintextJson);

  const encryptedBuf = await subtle.encrypt(
    { name: 'AES-GCM', iv: iv as unknown as BufferSource },
    key,
    new TextEncoder().encode(plaintextJson)
  );

  return {
    version: 1,
    algorithm: 'AES-256-GCM',
    tenantId,
    tenantSubdomain: tenantSubdomain.toLowerCase(),
    ivBase64: bytesToBase64(iv),
    saltBase64: bytesToBase64(salt),
    ciphertextBase64: bytesToBase64(new Uint8Array(encryptedBuf)),
    checksumSha256,
  };
}

export async function decryptTenantBackupPayload(
  requestTenantId: string,
  requestTenantSubdomain: string,
  envelope: EncryptedBackupEnvelope
): Promise<{ plaintextJson: string; checksumValid: boolean }> {
  assertTenantScope(requestTenantId, envelope.tenantId, requestTenantSubdomain, envelope.tenantSubdomain);

  const subtle = getSubtleCrypto();
  const salt = base64ToBytes(envelope.saltBase64);
  const iv = base64ToBytes(envelope.ivBase64);
  const ciphertext = base64ToBytes(envelope.ciphertextBase64);
  const key = await deriveTenantAesKey(requestTenantId, requestTenantSubdomain, salt);

  const decryptedBuf = await subtle.decrypt(
    { name: 'AES-GCM', iv: iv as unknown as BufferSource },
    key,
    ciphertext as unknown as BufferSource
  );

  const plaintextJson = new TextDecoder().decode(decryptedBuf);
  const recomputed = await computeSha256Hex(plaintextJson);
  return {
    plaintextJson,
    checksumValid: recomputed === envelope.checksumSha256,
  };
}

/**
 * Strict Cross-Tenant Isolation Guard.
 * Prevents Tenant A from ever reading, verifying, or restoring Tenant B's backup or ledger snapshot.
 */
export function assertTenantScope(
  requestTenantId: string,
  targetTenantId: string,
  requestSubdomain?: string,
  targetSubdomain?: string
): void {
  const normReqId = String(requestTenantId || '').trim();
  const normTargetId = String(targetTenantId || '').trim();
  if (!normReqId || !normTargetId || normReqId !== normTargetId) {
    throw new Error(
      `Cross-tenant access denied: tenant scope "${normReqId}" cannot access resource owned by "${normTargetId}".`
    );
  }
  if (requestSubdomain && targetSubdomain) {
    if (requestSubdomain.trim().toLowerCase() !== targetSubdomain.trim().toLowerCase()) {
      throw new Error(
        `Cross-tenant subdomain mismatch: "${requestSubdomain}" cannot access "${targetSubdomain}".`
      );
    }
  }
}

export const DEFAULT_BACKUP_POLICY: TenantBackupPolicy = {
  autoBackupBeforeMigration: true,
  autoBackupBeforeModuleChange: true,
  scheduledFrequency: 'Daily',
  retentionDays: 90,
};

export function loadBackupPolicy(): TenantBackupPolicy {
  const raw = safeGetItem(BACKUP_POLICY_KEY);
  if (!raw) return { ...DEFAULT_BACKUP_POLICY };
  try {
    return { ...DEFAULT_BACKUP_POLICY, ...JSON.parse(raw) };
  } catch {
    return { ...DEFAULT_BACKUP_POLICY };
  }
}

export function saveBackupPolicy(policy: TenantBackupPolicy): TenantBackupPolicy {
  safeSetItem(BACKUP_POLICY_KEY, JSON.stringify(policy));
  return policy;
}

export function listTenantBackups(tenantId?: string): TenantBackupRecord[] {
  const raw = safeGetItem(BACKUP_VAULT_META_KEY);
  let records: TenantBackupRecord[] = [];
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) records = parsed;
    } catch {
      records = [];
    }
  }
  if (tenantId) {
    return records.filter((r) => r.tenantId === tenantId);
  }
  return records;
}

function saveBackupRecords(records: TenantBackupRecord[]): void {
  safeSetItem(BACKUP_VAULT_META_KEY, JSON.stringify(records));
}

export function listBackupLogs(tenantId?: string): TenantBackupLog[] {
  const raw = safeGetItem(BACKUP_LOGS_KEY);
  let logs: TenantBackupLog[] = [];
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) logs = parsed;
    } catch {
      logs = [];
    }
  }
  return tenantId ? logs.filter((l) => l.tenantId === tenantId) : logs;
}

function appendBackupLog(log: Omit<TenantBackupLog, 'id' | 'timestamp'>): TenantBackupLog {
  const entry: TenantBackupLog = {
    ...log,
    id: generateUniqueId('BKLOG'),
    timestamp: new Date().toISOString(),
  };
  const next = [entry, ...listBackupLogs()].slice(0, 500);
  safeSetItem(BACKUP_LOGS_KEY, JSON.stringify(next));
  return entry;
}

export function listModuleHistory(tenantId?: string): TenantModuleHistoryRecord[] {
  const raw = safeGetItem(MODULE_HISTORY_KEY);
  let records: TenantModuleHistoryRecord[] = [];
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) records = parsed;
    } catch {
      records = [];
    }
  }
  return tenantId ? records.filter((r) => r.tenantId === tenantId) : records;
}

export function recordModuleHistory(
  entry: Omit<TenantModuleHistoryRecord, 'id' | 'performedAt'>
): TenantModuleHistoryRecord {
  const record: TenantModuleHistoryRecord = {
    ...entry,
    id: generateUniqueId('MODHIST'),
    performedAt: new Date().toISOString(),
  };
  const next = [record, ...listModuleHistory()].slice(0, 300);
  safeSetItem(MODULE_HISTORY_KEY, JSON.stringify(next));
  return record;
}

export function listBillingMigrations(tenantId?: string): TenantBillingMigrationRecord[] {
  const raw = safeGetItem(MIGRATION_HISTORY_KEY);
  let records: TenantBillingMigrationRecord[] = [];
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) records = parsed;
    } catch {
      records = [];
    }
  }
  return tenantId ? records.filter((r) => r.tenantId === tenantId) : records;
}

function saveBillingMigrationRecord(record: TenantBillingMigrationRecord): void {
  const existing = listBillingMigrations();
  const idx = existing.findIndex((r) => r.id === record.id);
  const next =
    idx >= 0
      ? existing.map((r) => (r.id === record.id ? record : r))
      : [record, ...existing];
  safeSetItem(MIGRATION_HISTORY_KEY, JSON.stringify(next.slice(0, 300)));
}

/**
 * Captures a complete, AES-256-GCM encrypted, SHA-256 checksum-verified backup for a single tenant.
 * Stored outside the live tenant database under an isolated per-tenant vault key.
 */
export async function createTenantBackup(params: {
  tenant: Pick<TenantRecord, 'id' | 'subdomain' | 'companyName' | 'enabledModules'>;
  databaseSnapshot?: AppDatabase;
  backupType: BackupTriggerType;
  createdBy: string;
  notes?: string;
}): Promise<TenantBackupRecord> {
  const { tenant, backupType, createdBy, notes } = params;
  const policy = loadBackupPolicy();

  const dbSnapshot =
    params.databaseSnapshot ||
    loadDemoTenantWorkspaceSnapshot(tenant as TenantRecord) ||
    storage.getDatabase();

  const billingMode = getTenantBillingMode(tenant);
  const enabledModules = enforceModuleDependencies(tenant.enabledModules);
  const capturedAt = new Date().toISOString();

  const payload: BackupSnapshotPayload = {
    tenantId: tenant.id,
    tenantSubdomain: tenant.subdomain.toLowerCase(),
    tenantName: tenant.companyName,
    billingMode,
    enabledModules,
    capturedAt,
    database: dbSnapshot,
  };

  const plaintextJson = JSON.stringify(payload);
  const envelope = await encryptTenantBackupPayload(tenant.id, tenant.subdomain, plaintextJson);
  const serializedEnvelope = JSON.stringify(envelope);

  const backupId = generateUniqueId('BKP');
  const retentionMs = Math.max(7, policy.retentionDays || 90) * 24 * 60 * 60 * 1000;

  // Store encrypted payload in isolated vault key scoped strictly to tenantId + backupId
  safeSetItem(`${BACKUP_VAULT_PAYLOAD_PREFIX}${tenant.id}::${backupId}`, serializedEnvelope);

  const record: TenantBackupRecord = {
    id: backupId,
    tenantId: tenant.id,
    tenantSubdomain: tenant.subdomain.toLowerCase(),
    tenantName: tenant.companyName,
    backupType,
    status: 'Completed',
    verificationStatus: 'Pending',
    encryptionAlgorithm: 'AES-256-GCM',
    checksumSha256: envelope.checksumSha256,
    sizeBytes: serializedEnvelope.length,
    createdBy,
    createdAt: capturedAt,
    retentionUntil: new Date(Date.now() + retentionMs).toISOString(),
    restoreAvailable: true,
    billingModeAtBackup: billingMode,
    enabledModulesAtBackup: enabledModules,
    recordCounts: {
      customers: (dbSnapshot.customers || []).length,
      jobCards: (dbSnapshot.jobCards || []).length,
      parts: (dbSnapshot.parts || []).length,
      manualInvoices: (dbSnapshot.manualInvoices || []).length,
      irdInvoices: (dbSnapshot.invoices || []).length,
      journalEntries: (dbSnapshot.journalEntries || []).length,
      purchaseOrders: (dbSnapshot.purchaseOrders || []).length,
    },
    notes,
  };

  saveBackupRecords([record, ...listTenantBackups()]);
  appendBackupLog({
    tenantId: tenant.id,
    tenantSubdomain: tenant.subdomain.toLowerCase(),
    backupId,
    action: 'CREATED',
    status: 'Success',
    actorEmail: createdBy,
    details: `Encrypted ${backupType} backup (${serializedEnvelope.length} bytes, AES-256-GCM) captured for ${tenant.companyName}.`,
  });

  // Automatically verify integrity right after creation
  const verified = await verifyTenantBackup(tenant.id, tenant.subdomain, backupId, createdBy);
  return verified.record || record;
}

/**
 * Verifies a tenant's encrypted backup by decrypting with tenant-scoped key, checking SHA-256 integrity,
 * and validating structural consistency of the snapshot payload.
 */
export async function verifyTenantBackup(
  requestTenantId: string,
  requestTenantSubdomain: string,
  backupId: string,
  actorEmail = 'system@autocraftpro.net'
): Promise<{
  valid: boolean;
  error?: string;
  record?: TenantBackupRecord;
  payload?: BackupSnapshotPayload;
}> {
  const allRecords = listTenantBackups();
  const targetRecord = allRecords.find((r) => r.id === backupId);
  if (!targetRecord) {
    return { valid: false, error: `Backup ${backupId} not found.` };
  }

  // Enforce strict tenant isolation before touching encrypted blob
  assertTenantScope(requestTenantId, targetRecord.tenantId, requestTenantSubdomain, targetRecord.tenantSubdomain);

  const rawBlob = safeGetItem(`${BACKUP_VAULT_PAYLOAD_PREFIX}${targetRecord.tenantId}::${backupId}`);
  if (!rawBlob) {
    const failedRecord: TenantBackupRecord = {
      ...targetRecord,
      verificationStatus: 'Corrupted',
      restoreAvailable: false,
    };
    saveBackupRecords(allRecords.map((r) => (r.id === backupId ? failedRecord : r)));
    appendBackupLog({
      tenantId: targetRecord.tenantId,
      tenantSubdomain: targetRecord.tenantSubdomain,
      backupId,
      action: 'VERIFY_FAILED',
      status: 'Failed',
      actorEmail,
      details: 'Encrypted payload blob missing from backup vault.',
    });
    return { valid: false, error: 'Encrypted payload missing from vault.', record: failedRecord };
  }

  try {
    const envelope: EncryptedBackupEnvelope = JSON.parse(rawBlob);
    const { plaintextJson, checksumValid } = await decryptTenantBackupPayload(
      requestTenantId,
      requestTenantSubdomain,
      envelope
    );
    const parsed: BackupSnapshotPayload = JSON.parse(plaintextJson);

    const structurallyValid =
      checksumValid &&
      parsed.tenantId === targetRecord.tenantId &&
      Boolean(parsed.database && parsed.database.profile && Array.isArray(parsed.database.journalEntries));

    const updatedRecord: TenantBackupRecord = {
      ...targetRecord,
      verificationStatus: structurallyValid ? 'Verified' : 'Corrupted',
      restoreAvailable: structurallyValid,
    };
    saveBackupRecords(allRecords.map((r) => (r.id === backupId ? updatedRecord : r)));

    appendBackupLog({
      tenantId: targetRecord.tenantId,
      tenantSubdomain: targetRecord.tenantSubdomain,
      backupId,
      action: structurallyValid ? 'VERIFIED' : 'VERIFY_FAILED',
      status: structurallyValid ? 'Success' : 'Failed',
      actorEmail,
      details: structurallyValid
        ? `SHA-256 verified (${envelope.checksumSha256.slice(0, 16)}...) & AES-256-GCM decryption passed.`
        : 'SHA-256 checksum or structural integrity check failed.',
    });

    return {
      valid: structurallyValid,
      error: structurallyValid ? undefined : 'Backup integrity verification failed.',
      record: updatedRecord,
      payload: structurallyValid ? parsed : undefined,
    };
  } catch (err: any) {
    const failedRecord: TenantBackupRecord = {
      ...targetRecord,
      verificationStatus: 'Corrupted',
      restoreAvailable: false,
    };
    saveBackupRecords(allRecords.map((r) => (r.id === backupId ? failedRecord : r)));
    appendBackupLog({
      tenantId: targetRecord.tenantId,
      tenantSubdomain: targetRecord.tenantSubdomain,
      backupId,
      action: 'VERIFY_FAILED',
      status: 'Failed',
      actorEmail,
      details: `Decryption/verification error: ${err?.message || 'Unknown error'}`,
    });
    return { valid: false, error: err?.message || 'Verification failed', record: failedRecord };
  }
}

/**
 * Restores a tenant's workspace cleanly from a SHA-256 verified encrypted backup.
 * Strictly enforces tenant scope and refuses corrupted/unverified backups.
 */
export async function restoreTenantFromVerifiedBackup(params: {
  requestTenantId: string;
  requestTenantSubdomain: string;
  backupId: string;
  actorEmail: string;
  persistSnapshot?: (subdomain: string, db: AppDatabase) => void;
}): Promise<{
  success: boolean;
  error?: string;
  restoredDatabase?: AppDatabase;
  restoredModules?: TenantModuleKey[];
  restoredBillingMode?: TenantBillingMode;
}> {
  const { requestTenantId, requestTenantSubdomain, backupId, actorEmail, persistSnapshot } = params;

  appendBackupLog({
    tenantId: requestTenantId,
    tenantSubdomain: requestTenantSubdomain.toLowerCase(),
    backupId,
    action: 'RESTORE_STARTED',
    status: 'Success',
    actorEmail,
    details: `Initiated verified restore from backup ${backupId}.`,
  });

  const verification = await verifyTenantBackup(requestTenantId, requestTenantSubdomain, backupId, actorEmail);
  if (!verification.valid || !verification.payload || !verification.record) {
    appendBackupLog({
      tenantId: requestTenantId,
      tenantSubdomain: requestTenantSubdomain.toLowerCase(),
      backupId,
      action: 'RESTORE_FAILED',
      status: 'Failed',
      actorEmail,
      details: verification.error || 'Restore aborted because backup failed integrity verification.',
    });
    return { success: false, error: verification.error || 'Backup verification failed.' };
  }

  const snapshot = verification.payload;
  // Rebalance GL accounts strictly from restored journal entries to guarantee Trial Balance consistency
  const restoredDb: AppDatabase = {
    ...snapshot.database,
    glAccounts: recomputeGlBalancesFromJournal(
      snapshot.database.glAccounts || [],
      snapshot.database.journalEntries || []
    ),
  };

  if (persistSnapshot) {
    persistSnapshot(snapshot.tenantSubdomain, restoredDb);
  } else {
    saveDemoTenantWorkspaceSnapshot(snapshot.tenantSubdomain, restoredDb);
  }

  const allRecords = listTenantBackups();
  saveBackupRecords(
    allRecords.map((r) => (r.id === backupId ? { ...r, status: 'Restored' } : r))
  );

  appendBackupLog({
    tenantId: requestTenantId,
    tenantSubdomain: snapshot.tenantSubdomain,
    backupId,
    action: 'RESTORE_COMPLETED',
    status: 'Success',
    actorEmail,
    details: `Restored ${restoredDb.manualInvoices.length} manual invoices, ${restoredDb.invoices.length} IRD invoices, and ${restoredDb.journalEntries.length} journal entries cleanly.`,
  });

  return {
    success: true,
    restoredDatabase: restoredDb,
    restoredModules: snapshot.enabledModules,
    restoredBillingMode: snapshot.billingMode,
  };
}

/**
 * ZERO-LOSS NON-IRD -> IRD UPGRADE WORKFLOW
 * 1. Captures & SHA-256 verifies an encrypted pre-migration backup.
 * 2. Validates IRD PAN/VAT & invoice numbering configuration.
 * 3. Activates `billing` (Invoicing & IRD Tax) while keeping ALL historical manual invoices untouched
 *    (never regenerating them as IRD invoices) and preserving all GL balances & journal entries without duplicates.
 * 4. If any step fails (or `simulateFailureAfterBackup` is enabled for recovery testing),
 *    automatically restores from the verified backup and records `Rolled Back` status.
 */
export async function upgradeTenantNonIrdToIrd(params: {
  tenant: TenantRecord;
  databaseSnapshot: AppDatabase;
  irdConfig: {
    panVatNumber: string;
    invoicePrefix?: string;
    startingSequence?: number;
    cbmsApiUrl?: string;
    cbmsUsername?: string;
  };
  performedBy: string;
  simulateFailureAfterBackup?: boolean;
  persistSnapshot?: (subdomain: string, db: AppDatabase) => void;
}): Promise<{
  success: boolean;
  error?: string;
  migration: TenantBillingMigrationRecord;
  backup: TenantBackupRecord;
  updatedModules: TenantModuleKey[];
  updatedDatabase: AppDatabase;
}> {
  const { tenant, databaseSnapshot, irdConfig, performedBy, simulateFailureAfterBackup, persistSnapshot } = params;
  const previousModules = enforceModuleDependencies(tenant.enabledModules);
  const previousConfig = getTenantBillingMode(tenant);

  // Step 1: Mandatory encrypted pre-migration backup + SHA-256 verification
  const backup = await createTenantBackup({
    tenant,
    databaseSnapshot,
    backupType: 'automatic_pre_migration',
    createdBy: performedBy,
    notes: 'Automatic pre-migration backup before Non-IRD -> IRD-Integrated upgrade',
  });

  const migrationId = generateUniqueId('MIG');
  const nextModules = enforceModuleDependencies([...previousModules, 'billing', 'accounting', 'sales_billing']);

  const buildMigrationBase = (
    status: 'Completed' | 'Failed' | 'Rolled Back',
    errorLogs: string[],
    rollbackStatus: 'Not Required' | 'Rolled Back Cleanly' | 'Rollback Failed',
    finalModules: TenantModuleKey[],
    finalConfig: TenantBillingMode
  ): TenantBillingMigrationRecord => ({
    id: migrationId,
    tenantId: tenant.id,
    tenantSubdomain: tenant.subdomain.toLowerCase(),
    tenantName: tenant.companyName,
    previousConfig,
    newConfig: finalConfig,
    previousModules,
    newModules: finalModules,
    migrationDate: new Date().toISOString(),
    backupId: backup.id,
    status,
    performedBy,
    irdPanNumber: irdConfig.panVatNumber,
    irdInvoicePrefix: irdConfig.invoicePrefix || 'TAX',
    irdStartingSequence: irdConfig.startingSequence || 1,
    preservedManualInvoicesCount: (databaseSnapshot.manualInvoices || []).length,
    preservedJournalEntriesCount: (databaseSnapshot.journalEntries || []).length,
    errorLogs,
    rollbackStatus,
  });

  if (backup.verificationStatus !== 'Verified') {
    const failedMigration = buildMigrationBase(
      'Failed',
      ['Pre-migration backup verification failed; upgrade aborted safely before modifying tenant state.'],
      'Not Required',
      previousModules,
      previousConfig
    );
    saveBillingMigrationRecord(failedMigration);
    return {
      success: false,
      error: 'Pre-migration backup verification failed.',
      migration: failedMigration,
      backup,
      updatedModules: previousModules,
      updatedDatabase: databaseSnapshot,
    };
  }

  try {
    // Step 2: Validate IRD configuration
    const cleanPan = String(irdConfig.panVatNumber || '').trim();
    if (!/^\d{9}$/.test(cleanPan)) {
      throw new Error('Invalid IRD PAN/VAT number: must be exactly 9 digits.');
    }

    // Step 3: Optional failure injection (used by Scenario 5 automated recovery test & DR drills)
    if (simulateFailureAfterBackup) {
      throw new Error('Simulated CBMS schema activation failure mid-migration (DR rollback test).');
    }

    // Step 4: Activate IRD profile settings WITHOUT altering or regenerating any historical manual invoices or duplicating GL entries!
    const preservedManualInvoices = (databaseSnapshot.manualInvoices || []).map((m) => ({
      ...m,
      billingMethod: 'Manual' as const,
    }));

    const updatedDatabase: AppDatabase = {
      ...databaseSnapshot,
      profile: {
        ...databaseSnapshot.profile,
        panVatNumber: cleanPan,
        irdCbmsEnabled: true,
        irdApiUrl: irdConfig.cbmsApiUrl || databaseSnapshot.profile.irdApiUrl || 'https://cbms.ird.gov.np/api/v1/realtime-bill',
        irdUsername: irdConfig.cbmsUsername || databaseSnapshot.profile.irdUsername || `CBMS_${cleanPan}`,
      },
      manualInvoices: preservedManualInvoices,
      // Journal entries and GL accounts remain 100% preserved with ZERO re-posting or duplication
      journalEntries: [...(databaseSnapshot.journalEntries || [])],
      glAccounts: [...(databaseSnapshot.glAccounts || [])],
      tenantAuditLogs: [
        {
          id: generateUniqueId('AUD'),
          timestamp: new Date().toISOString(),
          actorName: performedBy,
          actorRole: 'Platform Developer',
          module: 'Billing & IRD Migration',
          action: 'UPGRADE_NON_IRD_TO_IRD',
          entityType: 'TenantBillingConfig',
          entityRef: migrationId,
          details: `Upgraded ${tenant.companyName} from Non-IRD to IRD-Integrated (PAN ${cleanPan}). Preserved ${preservedManualInvoices.length} historical manual invoices and ${(databaseSnapshot.journalEntries || []).length} GL journal entries with zero duplicates. Backup ID: ${backup.id}.`,
          severity: 'Info',
        },
        ...(databaseSnapshot.tenantAuditLogs || []),
      ],
    };

    if (persistSnapshot) {
      persistSnapshot(tenant.subdomain, updatedDatabase);
    } else {
      saveDemoTenantWorkspaceSnapshot(tenant.subdomain, updatedDatabase);
    }

    const completedMigration = buildMigrationBase(
      'Completed',
      [],
      'Not Required',
      nextModules,
      'ird_integrated'
    );
    saveBillingMigrationRecord(completedMigration);
    recordModuleHistory({
      tenantId: tenant.id,
      tenantSubdomain: tenant.subdomain.toLowerCase(),
      tenantName: tenant.companyName,
      previousBillingMode: previousConfig,
      newBillingMode: 'ird_integrated',
      previousModules,
      newModules: nextModules,
      backupId: backup.id,
      performedBy,
      reason: `Zero-loss upgrade to IRD-Integrated billing (PAN ${cleanPan})`,
    });

    return {
      success: true,
      migration: completedMigration,
      backup,
      updatedModules: nextModules,
      updatedDatabase,
    };
  } catch (err: any) {
    const errorMsg = err?.message || 'Unknown migration error';
    // Automatic rollback from verified encrypted backup
    const restoreResult = await restoreTenantFromVerifiedBackup({
      requestTenantId: tenant.id,
      requestTenantSubdomain: tenant.subdomain,
      backupId: backup.id,
      actorEmail: performedBy,
      persistSnapshot,
    });

    const rolledBackMigration = buildMigrationBase(
      restoreResult.success ? 'Rolled Back' : 'Failed',
      [errorMsg],
      restoreResult.success ? 'Rolled Back Cleanly' : 'Rollback Failed',
      previousModules,
      previousConfig
    );
    saveBillingMigrationRecord(rolledBackMigration);

    return {
      success: false,
      error: errorMsg,
      migration: rolledBackMigration,
      backup,
      updatedModules: previousModules,
      updatedDatabase: restoreResult.restoredDatabase || databaseSnapshot,
    };
  }
}

/**
 * CONTROLLED IRD DEACTIVATION (Scenario 8)
 * - Captures encrypted backup before disabling IRD module.
 * - Disables `billing` (Invoicing & IRD Tax) entitlement.
 * - Preserves ALL core modules (including `accounting`, `sales_billing`, `security_audit_vat`, `trade_reports`).
 * - NEVER deletes historical IRD invoices, credit notes, CBMS logs, or GL accounting entries.
 */
export async function deactivateTenantIrdControlled(params: {
  tenant: TenantRecord;
  databaseSnapshot: AppDatabase;
  performedBy: string;
  reason?: string;
  persistSnapshot?: (subdomain: string, db: AppDatabase) => void;
}): Promise<{
  success: boolean;
  backup: TenantBackupRecord;
  migration: TenantBillingMigrationRecord;
  updatedModules: TenantModuleKey[];
  updatedDatabase: AppDatabase;
}> {
  const { tenant, databaseSnapshot, performedBy, reason, persistSnapshot } = params;
  const previousModules = enforceModuleDependencies(tenant.enabledModules);
  const previousConfig = getTenantBillingMode(tenant);

  const backup = await createTenantBackup({
    tenant,
    databaseSnapshot,
    backupType: 'automatic_module_change',
    createdBy: performedBy,
    notes: 'Automatic pre-deactivation backup before disabling Invoicing & IRD Tax module',
  });

  // Remove ONLY `billing`; keep accounting, sales_billing, security_audit_vat, trade_reports active
  const updatedModules = enforceModuleDependencies(previousModules.filter((m) => m !== 'billing'));

  const updatedDatabase: AppDatabase = {
    ...databaseSnapshot,
    profile: {
      ...databaseSnapshot.profile,
      irdCbmsEnabled: false,
    },
    // Statutory preservation guarantee: historical IRD invoices, credit notes, CBMS logs & GL journals are NEVER deleted
    invoices: [...(databaseSnapshot.invoices || [])],
    journalEntries: [...(databaseSnapshot.journalEntries || [])],
    glAccounts: [...(databaseSnapshot.glAccounts || [])],
    tenantAuditLogs: [
      {
        id: generateUniqueId('AUD'),
        timestamp: new Date().toISOString(),
        actorName: performedBy,
        actorRole: 'Platform Developer',
        module: 'Billing & IRD Migration',
        action: 'DEACTIVATE_IRD_MODULE',
        entityType: 'TenantBillingConfig',
        entityRef: tenant.id,
        details: `Controlled IRD deactivation completed for ${tenant.companyName}. Preserved ${(databaseSnapshot.invoices || []).length} historical IRD invoices and ${(databaseSnapshot.journalEntries || []).length} GL entries untouched. Backup ID: ${backup.id}.`,
        severity: 'Warning',
      },
      ...(databaseSnapshot.tenantAuditLogs || []),
    ],
  };

  if (persistSnapshot) {
    persistSnapshot(tenant.subdomain, updatedDatabase);
  } else {
    saveDemoTenantWorkspaceSnapshot(tenant.subdomain, updatedDatabase);
  }

  const migration: TenantBillingMigrationRecord = {
    id: generateUniqueId('MIG'),
    tenantId: tenant.id,
    tenantSubdomain: tenant.subdomain.toLowerCase(),
    tenantName: tenant.companyName,
    previousConfig,
    newConfig: 'non_ird',
    previousModules,
    newModules: updatedModules,
    migrationDate: new Date().toISOString(),
    backupId: backup.id,
    status: 'Completed',
    performedBy,
    preservedManualInvoicesCount: (databaseSnapshot.manualInvoices || []).length,
    preservedJournalEntriesCount: (databaseSnapshot.journalEntries || []).length,
    errorLogs: [],
    rollbackStatus: 'Not Required',
  };
  saveBillingMigrationRecord(migration);

  recordModuleHistory({
    tenantId: tenant.id,
    tenantSubdomain: tenant.subdomain.toLowerCase(),
    tenantName: tenant.companyName,
    previousBillingMode: previousConfig,
    newBillingMode: 'non_ird',
    previousModules,
    newModules: updatedModules,
    backupId: backup.id,
    performedBy,
    reason: reason || 'Controlled IRD module deactivation — statutory historical records preserved',
  });

  return {
    success: true,
    backup,
    migration,
    updatedModules,
    updatedDatabase,
  };
}
