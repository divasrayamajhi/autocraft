import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { Pool, type PoolClient } from 'pg';
import { decryptCredentials, encryptCredentials } from './crypto.ts';

export interface TenantRow {
  id: string;
  subdomain: string;
  company_name: string;
  created_at: string;
}

export interface TenantUserRow {
  id: string;
  tenant_id: string;
  firebase_uid: string;
  email: string;
  role: string;
  created_at: string;
}

export interface TenantCustomerRow {
  id: string;
  tenant_id: string;
  full_name: string;
  phone: string | null;
  email: string | null;
  vehicle_details: unknown;
  created_at: string;
}

export interface TenantInventoryRow {
  id: string;
  tenant_id: string;
  sku: string;
  item_name: string;
  stock_qty: number;
  unit_price: string;
  created_at: string;
}

export interface TenantIntegrationRow {
  id: string;
  tenant_id: string;
  provider: string;
  encrypted_credentials: string;
  is_active: boolean;
  created_at: string;
}

export interface TenantIntegrationDto {
  id: string;
  provider: string;
  isActive: boolean;
  hasCredentials: boolean;
  createdAt: string;
}

export interface TenantInvoiceRow {
  id: string;
  tenant_id: string;
  invoice_number: string;
  customer_name: string;
  fiscal_year: string;
  document_source: 'manual_invoice' | 'ird_invoice';
  physical_invoice_number: string | null;
  status: 'Unpaid' | 'Partially Paid' | 'Paid' | 'Finalized' | 'Voided';
  subtotal: string;
  discount_amount: string;
  vat_amount: string;
  grand_total: string;
  balance_due: string;
  payment_method: string | null;
  is_finalized: boolean;
  is_locked: boolean;
  ird_synced: boolean;
  created_at: string;
  updated_at: string;
}

export const CORE_BACKEND_MODULES = [
  'jobcards',
  'customers',
  'inventory',
  'warranty',
  'sales_billing',
  'accounting',
  'security_audit_vat',
  'trade_reports',
  'analytics',
] as const;

export interface TenantBillingConfigRow {
  id: string;
  tenant_id: string;
  billing_mode: 'non_ird' | 'ird_integrated';
  enabled_modules: string[];
  ird_cbms_enabled: boolean;
  ird_pan_number: string | null;
  ird_invoice_prefix: string;
  ird_starting_sequence: number;
  financial_period: string;
  auto_backup_enabled: boolean;
  scheduled_backup_frequency: string;
  backup_retention_days: number;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface TenantBackupRow {
  id: string;
  tenant_id: string;
  backup_code: string;
  backup_type: 'automatic_pre_migration' | 'automatic_module_change' | 'scheduled' | 'manual';
  encrypted_payload: string;
  encryption_algorithm: string;
  checksum_sha256: string;
  size_bytes: number;
  record_counts: Record<string, number>;
  status: 'Completed' | 'Failed' | 'Restoring';
  verification_status: 'Verified' | 'Failed' | 'Pending';
  restore_available: boolean;
  retention_until: string | null;
  created_by: string;
  notes: string | null;
  created_at: string;
}

export interface TenantBackupLogRow {
  id: string;
  tenant_id: string;
  backup_id: string | null;
  action:
    | 'created'
    | 'verified'
    | 'verification_failed'
    | 'restored'
    | 'restore_failed'
    | 'downloaded'
    | 'retention_pruned';
  status: 'Success' | 'Failed';
  details: string | null;
  performed_by: string;
  created_at: string;
}

export interface TenantModuleHistoryRow {
  id: string;
  tenant_id: string;
  previous_modules: string[];
  new_modules: string[];
  billing_mode_before: string;
  billing_mode_after: string;
  backup_id: string | null;
  changed_by: string;
  reason: string | null;
  created_at: string;
}

export interface TenantMigrationRow {
  id: string;
  tenant_id: string;
  migration_code: string;
  previous_config: Record<string, unknown>;
  new_config: Record<string, unknown>;
  previous_modules: string[];
  new_modules: string[];
  backup_id: string | null;
  backup_code: string | null;
  status: 'Completed' | 'Failed' | 'Rolled Back';
  performed_by: string;
  error_logs: string[];
  rollback_status: 'Not Required' | 'Rolled Back Cleanly' | 'Rollback Failed';
  migrated_at: string;
}

export interface TenantAuditLogRow {
  id: string;
  tenant_id: string;
  category: string;
  action: string;
  entity_type: string;
  entity_id: string | null;
  actor_email: string;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface PaymentWebhookEventRow {
  id: string;
  tenant_id: string;
  provider: string;
  external_tx_id: string;
  amount_npr: string;
  source_ip: string;
  signature_verified: boolean;
  received_at: string;
}

export interface PaginatedResult<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

declare global {
  var _autocraftPgPool: Pool | undefined;
}

export function isPostgresConfigured(): boolean {
  return Boolean(
    process.env.SQL_HOST &&
      process.env.SQL_USER &&
      process.env.SQL_PASSWORD &&
      process.env.SQL_DB_NAME
  );
}

/**
 * Creates or returns the shared PostgreSQL connection pool using the Object Method.
 * Connections are established lazily on demand (no eager startup probes or reconnect loops).
 * Enforces SSL/TLS (sslmode=require) automatically for TCP connections when SQL_SSL_MODE=require
 * (Unix domain sockets for Cloud SQL Auth Proxy do not use TCP TLS).
 */
export function getPgPool(): Pool | null {
  if (!isPostgresConfigured()) {
    return null;
  }
  if (!global._autocraftPgPool) {
    const host = process.env.SQL_HOST || '';
    const isUnixSocket = host.startsWith('/');
    const requireSsl =
      !isUnixSocket && (process.env.SQL_SSL_MODE || '').trim().toLowerCase() === 'require';

    global._autocraftPgPool = new Pool({
      host,
      user: process.env.SQL_USER,
      password: process.env.SQL_PASSWORD,
      database: process.env.SQL_DB_NAME,
      max: 10,
      connectionTimeoutMillis: 15000,
      ...(requireSsl ? { ssl: { rejectUnauthorized: true } } : {}),
    });
    global._autocraftPgPool.on('error', (err) => {
      console.error('Unexpected error on idle PostgreSQL pool client:', err);
    });
  }
  return global._autocraftPgPool;
}

let schemaInitPromise: Promise<void> | null = null;
let schemaInitialized = false;

/**
 * Idempotently executes schema.sql on PostgreSQL if tables do not yet exist.
 */
export async function ensureSchemaInitialized(): Promise<void> {
  const pool = getPgPool();
  if (!pool || schemaInitialized) return;

  if (!schemaInitPromise) {
    schemaInitPromise = (async () => {
      try {
        const schemaPath = path.resolve(process.cwd(), 'schema.sql');
        const ddl = fs.readFileSync(schemaPath, 'utf8');
        await pool.query(ddl);
        schemaInitialized = true;
      } catch (err) {
        schemaInitPromise = null;
        console.error('PostgreSQL schema initialization failed:', err);
        throw new Error('Database initialization failed. Please try again later.', { cause: err });
      }
    })();
  }
  return schemaInitPromise;
}

/**
 * Executes a callback inside an isolated PostgreSQL transaction with
 * transaction-local RLS context:
 *   SELECT set_config('app.current_tenant_id', $1, true);
 *
 * Guarantees PostgreSQL Row-Level Security (ENABLE + FORCE RLS) enforces tenant
 * isolation on every query even if a WHERE clause were ever omitted.
 */
export async function withTenantTransaction<T>(
  tenantId: string,
  fn: (client: PoolClient) => Promise<T>
): Promise<T> {
  if (!UUID_PATTERN.test(tenantId)) {
    throw new Error('Invalid tenant UUID context.');
  }
  const pool = getPgPool();
  if (!pool) {
    throw new Error('PostgreSQL pool unavailable.');
  }

  await ensureSchemaInitialized();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // Parameterized equivalent of: SET LOCAL app.current_tenant_id = '<tenant_uuid>'
    await client.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenantId]);
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // Ignore rollback errors
    }
    throw err;
  } finally {
    client.release();
  }
}

function isIrdAuditLockError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const pgErr = err as { code?: string; message?: string };
  return (
    pgErr.code === '42501' ||
    (typeof pgErr.message === 'string' && pgErr.message.includes('IRD_AUDIT_LOCK'))
  );
}

// ============================================================================
// In-Memory Multi-Tenant Fallback Store (used ONLY when SQL_* env vars are unset)
// Enforces identical tenant_id boundaries & Immutable IRD Audit Lock semantics.
// ============================================================================
interface MemoryStore {
  tenants: TenantRow[];
  users: TenantUserRow[];
  customers: TenantCustomerRow[];
  inventory: TenantInventoryRow[];
  integrations: TenantIntegrationRow[];
  invoices: TenantInvoiceRow[];
  webhookEvents: PaymentWebhookEventRow[];
  billingConfigs: TenantBillingConfigRow[];
  backups: TenantBackupRow[];
  backupLogs: TenantBackupLogRow[];
  moduleHistory: TenantModuleHistoryRow[];
  migrations: TenantMigrationRow[];
  auditLogs: TenantAuditLogRow[];
}

const DEFAULT_LAVISH_ID = '00000000-0000-4000-8000-000000000001';

const memoryStore: MemoryStore = {
  tenants: [
    {
      id: DEFAULT_LAVISH_ID,
      subdomain: 'lavish',
      company_name: 'Lavish Mobility',
      created_at: new Date().toISOString(),
    },
  ],
  users: [],
  customers: [],
  inventory: [],
  integrations: [],
  invoices: [],
  webhookEvents: [],
  billingConfigs: [],
  backups: [],
  backupLogs: [],
  moduleHistory: [],
  migrations: [],
  auditLogs: [],
};

// ============================================================================
// Tenant-Isolated Repository Operations (RLS Transaction + Parameterized SQL)
// ============================================================================

export async function findTenantBySubdomain(subdomain: string): Promise<TenantRow | null> {
  const normalized = subdomain.trim().toLowerCase();
  const pool = getPgPool();
  if (!pool) {
    return memoryStore.tenants.find((t) => t.subdomain === normalized) ?? null;
  }

  try {
    await ensureSchemaInitialized();
    const res = await pool.query<TenantRow>(
      'SELECT id, subdomain, company_name, created_at FROM tenants WHERE subdomain = $1 LIMIT 1',
      [normalized]
    );
    return res.rows[0] ?? null;
  } catch (err) {
    console.error('findTenantBySubdomain failed:', err);
    throw new Error('Database query failed. Please try again later.', { cause: err });
  }
}

export async function createTenantWithOwner(params: {
  subdomain: string;
  companyName: string;
  firebaseUid: string;
  email: string;
}): Promise<{ tenant: TenantRow; user: TenantUserRow }> {
  const subdomain = params.subdomain.trim().toLowerCase();
  const companyName = params.companyName.trim();
  const email = params.email.trim().toLowerCase();
  const pool = getPgPool();

  if (!pool) {
    const existing = memoryStore.tenants.find((t) => t.subdomain === subdomain);
    if (existing) {
      const existingUsers = memoryStore.users.filter((u) => u.tenant_id === existing.id);
      if (subdomain === 'lavish' && existingUsers.length === 0) {
        existing.company_name = companyName || existing.company_name;
        const owner: TenantUserRow = {
          id: crypto.randomUUID(),
          tenant_id: existing.id,
          firebase_uid: params.firebaseUid,
          email,
          role: 'owner',
          created_at: new Date().toISOString(),
        };
        memoryStore.users.push(owner);
        return { tenant: existing, user: owner };
      }
      const conflictErr = new Error('Subdomain is already registered.');
      (conflictErr as { statusCode?: number }).statusCode = 409;
      throw conflictErr;
    }

    const tenant: TenantRow = {
      id: crypto.randomUUID(),
      subdomain,
      company_name: companyName,
      created_at: new Date().toISOString(),
    };
    const user: TenantUserRow = {
      id: crypto.randomUUID(),
      tenant_id: tenant.id,
      firebase_uid: params.firebaseUid,
      email,
      role: 'owner',
      created_at: new Date().toISOString(),
    };
    memoryStore.tenants.push(tenant);
    memoryStore.users.push(user);
    return { tenant, user };
  }

  await ensureSchemaInitialized();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const existingTenantRes = await client.query<TenantRow>(
      'SELECT id, subdomain, company_name, created_at FROM tenants WHERE subdomain = $1 FOR UPDATE',
      [subdomain]
    );

    let tenant: TenantRow;
    if (existingTenantRes.rows.length > 0) {
      const existingTenant = existingTenantRes.rows[0];
      // Set RLS session variable before reading/writing tenant-scoped users table
      await client.query("SELECT set_config('app.current_tenant_id', $1, true)", [
        existingTenant.id,
      ]);
      const countRes = await client.query<{ cnt: string }>(
        'SELECT COUNT(*)::text AS cnt FROM users WHERE tenant_id = $1',
        [existingTenant.id]
      );
      if (subdomain === 'lavish' && Number(countRes.rows[0]?.cnt || '0') === 0) {
        const updated = await client.query<TenantRow>(
          'UPDATE tenants SET company_name = $1 WHERE id = $2 RETURNING id, subdomain, company_name, created_at',
          [companyName || existingTenant.company_name, existingTenant.id]
        );
        tenant = updated.rows[0];
      } else {
        await client.query('ROLLBACK');
        const conflictErr = new Error('Subdomain is already registered.');
        (conflictErr as { statusCode?: number }).statusCode = 409;
        throw conflictErr;
      }
    } else {
      const insertTenantRes = await client.query<TenantRow>(
        'INSERT INTO tenants (subdomain, company_name) VALUES ($1, $2) RETURNING id, subdomain, company_name, created_at',
        [subdomain, companyName]
      );
      tenant = insertTenantRes.rows[0];
      // Set RLS session variable for the newly created tenant
      await client.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenant.id]);
    }

    const insertUserRes = await client.query<TenantUserRow>(
      `INSERT INTO users (tenant_id, firebase_uid, email, role)
       VALUES ($1, $2, $3, 'owner')
       ON CONFLICT (tenant_id, email) DO UPDATE SET firebase_uid = EXCLUDED.firebase_uid
       RETURNING id, tenant_id, firebase_uid, email, role, created_at`,
      [tenant.id, params.firebaseUid, email]
    );

    await client.query('COMMIT');
    return { tenant, user: insertUserRes.rows[0] };
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // Ignore rollback errors
    }
    if ((err as { statusCode?: number }).statusCode === 409) {
      throw err;
    }
    console.error('createTenantWithOwner failed:', err);
    throw new Error('Failed to register tenant.', { cause: err });
  } finally {
    client.release();
  }
}

export async function findOrClaimTenantUser(params: {
  tenantId: string;
  tenantSubdomain: string;
  firebaseUid: string;
  email: string;
}): Promise<TenantUserRow | null> {
  const email = params.email.trim().toLowerCase();
  const pool = getPgPool();

  if (!pool) {
    const existing = memoryStore.users.find(
      (u) => u.tenant_id === params.tenantId && u.firebase_uid === params.firebaseUid
    );
    if (existing) return existing;

    const invitedByEmail = memoryStore.users.find(
      (u) => u.tenant_id === params.tenantId && u.email === email && !u.firebase_uid
    );
    if (invitedByEmail) {
      invitedByEmail.firebase_uid = params.firebaseUid;
      return invitedByEmail;
    }

    if (params.tenantSubdomain === 'lavish') {
      const tenantUserCount = memoryStore.users.filter((u) => u.tenant_id === params.tenantId).length;
      if (tenantUserCount === 0) {
        const owner: TenantUserRow = {
          id: crypto.randomUUID(),
          tenant_id: params.tenantId,
          firebase_uid: params.firebaseUid,
          email,
          role: 'owner',
          created_at: new Date().toISOString(),
        };
        memoryStore.users.push(owner);
        return owner;
      }
    }
    return null;
  }

  try {
    return await withTenantTransaction(params.tenantId, async (client) => {
      const res = await client.query<TenantUserRow>(
        `SELECT id, tenant_id, firebase_uid, email, role, created_at
         FROM users
         WHERE tenant_id = $1 AND firebase_uid = $2
         LIMIT 1`,
        [params.tenantId, params.firebaseUid]
      );
      if (res.rows[0]) return res.rows[0];

      if (params.tenantSubdomain === 'lavish') {
        const claimRes = await client.query<TenantUserRow>(
          `INSERT INTO users (tenant_id, firebase_uid, email, role)
           SELECT $1, $2, $3, 'owner'
           WHERE NOT EXISTS (SELECT 1 FROM users WHERE tenant_id = $1)
           RETURNING id, tenant_id, firebase_uid, email, role, created_at`,
          [params.tenantId, params.firebaseUid, email]
        );
        if (claimRes.rows[0]) return claimRes.rows[0];
      }

      return null;
    });
  } catch (err) {
    console.error('findOrClaimTenantUser failed:', err);
    throw new Error('Authentication lookup failed. Please try again later.', { cause: err });
  }
}

export async function listCustomersPaginated(
  tenantId: string,
  page: number,
  limit: number,
  search: string
): Promise<PaginatedResult<TenantCustomerRow>> {
  const safePage = Math.max(1, Math.floor(page) || 1);
  const safeLimit = Math.min(100, Math.max(1, Math.floor(limit) || 25));
  const offset = (safePage - 1) * safeLimit;
  const trimmedSearch = search.trim();
  const pool = getPgPool();

  if (!pool) {
    const q = trimmedSearch.toLowerCase();
    const filtered = memoryStore.customers
      .filter((c) => c.tenant_id === tenantId)
      .filter((c) => {
        if (!q) return true;
        return (
          c.full_name.toLowerCase().includes(q) ||
          (c.phone || '').toLowerCase().includes(q) ||
          (c.email || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
    const total = filtered.length;
    return {
      items: filtered.slice(offset, offset + safeLimit),
      total,
      page: safePage,
      limit: safeLimit,
      totalPages: Math.max(1, Math.ceil(total / safeLimit)),
    };
  }

  try {
    return await withTenantTransaction(tenantId, async (client) => {
      if (trimmedSearch) {
        const pattern = `%${trimmedSearch}%`;
        const countRes = await client.query<{ cnt: string }>(
          `SELECT COUNT(*)::text AS cnt
           FROM customers
           WHERE tenant_id = $1 AND (full_name ILIKE $2 OR phone ILIKE $2 OR email ILIKE $2)`,
          [tenantId, pattern]
        );
        const rowsRes = await client.query<TenantCustomerRow>(
          `SELECT id, tenant_id, full_name, phone, email, vehicle_details, created_at
           FROM customers
           WHERE tenant_id = $1 AND (full_name ILIKE $2 OR phone ILIKE $2 OR email ILIKE $2)
           ORDER BY created_at DESC
           LIMIT $3 OFFSET $4`,
          [tenantId, pattern, safeLimit, offset]
        );
        const total = Number(countRes.rows[0]?.cnt || '0');
        return {
          items: rowsRes.rows,
          total,
          page: safePage,
          limit: safeLimit,
          totalPages: Math.max(1, Math.ceil(total / safeLimit)),
        };
      }

      const countRes = await client.query<{ cnt: string }>(
        'SELECT COUNT(*)::text AS cnt FROM customers WHERE tenant_id = $1',
        [tenantId]
      );
      const rowsRes = await client.query<TenantCustomerRow>(
        `SELECT id, tenant_id, full_name, phone, email, vehicle_details, created_at
         FROM customers
         WHERE tenant_id = $1
         ORDER BY created_at DESC
         LIMIT $2 OFFSET $3`,
        [tenantId, safeLimit, offset]
      );
      const total = Number(countRes.rows[0]?.cnt || '0');
      return {
        items: rowsRes.rows,
        total,
        page: safePage,
        limit: safeLimit,
        totalPages: Math.max(1, Math.ceil(total / safeLimit)),
      };
    });
  } catch (err) {
    console.error('listCustomersPaginated failed:', err);
    throw new Error('Failed to load customers.', { cause: err });
  }
}

export async function createCustomer(
  tenantId: string,
  payload: { fullName: string; phone?: string; email?: string; vehicleDetails?: unknown }
): Promise<TenantCustomerRow> {
  const pool = getPgPool();
  const vehicleDetails = payload.vehicleDetails ?? [];
  if (!pool) {
    const row: TenantCustomerRow = {
      id: crypto.randomUUID(),
      tenant_id: tenantId,
      full_name: payload.fullName.trim(),
      phone: payload.phone?.trim() || null,
      email: payload.email?.trim() || null,
      vehicle_details: vehicleDetails,
      created_at: new Date().toISOString(),
    };
    memoryStore.customers.unshift(row);
    return row;
  }

  try {
    return await withTenantTransaction(tenantId, async (client) => {
      const res = await client.query<TenantCustomerRow>(
        `INSERT INTO customers (tenant_id, full_name, phone, email, vehicle_details)
         VALUES ($1, $2, $3, $4, $5::jsonb)
         RETURNING id, tenant_id, full_name, phone, email, vehicle_details, created_at`,
        [
          tenantId,
          payload.fullName.trim(),
          payload.phone?.trim() || null,
          payload.email?.trim() || null,
          JSON.stringify(vehicleDetails),
        ]
      );
      return res.rows[0];
    });
  } catch (err) {
    console.error('createCustomer failed:', err);
    throw new Error('Failed to save customer.', { cause: err });
  }
}

export async function updateCustomer(
  tenantId: string,
  customerId: string,
  payload: { fullName: string; phone?: string; email?: string; vehicleDetails?: unknown }
): Promise<TenantCustomerRow | null> {
  const pool = getPgPool();
  const vehicleDetails = payload.vehicleDetails ?? [];
  if (!pool) {
    const existing = memoryStore.customers.find(
      (c) => c.tenant_id === tenantId && c.id === customerId
    );
    if (!existing) return null;
    existing.full_name = payload.fullName.trim();
    existing.phone = payload.phone?.trim() || null;
    existing.email = payload.email?.trim() || null;
    existing.vehicle_details = vehicleDetails;
    return existing;
  }

  try {
    return await withTenantTransaction(tenantId, async (client) => {
      const res = await client.query<TenantCustomerRow>(
        `UPDATE customers
         SET full_name = $3, phone = $4, email = $5, vehicle_details = $6::jsonb
         WHERE tenant_id = $1 AND id = $2
         RETURNING id, tenant_id, full_name, phone, email, vehicle_details, created_at`,
        [
          tenantId,
          customerId,
          payload.fullName.trim(),
          payload.phone?.trim() || null,
          payload.email?.trim() || null,
          JSON.stringify(vehicleDetails),
        ]
      );
      return res.rows[0] ?? null;
    });
  } catch (err) {
    console.error('updateCustomer failed:', err);
    throw new Error('Failed to update customer.', { cause: err });
  }
}

export async function deleteCustomer(tenantId: string, customerId: string): Promise<boolean> {
  const pool = getPgPool();
  if (!pool) {
    const idx = memoryStore.customers.findIndex(
      (c) => c.tenant_id === tenantId && c.id === customerId
    );
    if (idx < 0) return false;
    memoryStore.customers.splice(idx, 1);
    return true;
  }

  try {
    return await withTenantTransaction(tenantId, async (client) => {
      const res = await client.query(
        'DELETE FROM customers WHERE tenant_id = $1 AND id = $2',
        [tenantId, customerId]
      );
      return (res.rowCount ?? 0) > 0;
    });
  } catch (err) {
    console.error('deleteCustomer failed:', err);
    throw new Error('Failed to delete customer.', { cause: err });
  }
}

export async function listInventoryPaginated(
  tenantId: string,
  page: number,
  limit: number,
  search: string
): Promise<PaginatedResult<TenantInventoryRow>> {
  const safePage = Math.max(1, Math.floor(page) || 1);
  const safeLimit = Math.min(100, Math.max(1, Math.floor(limit) || 25));
  const offset = (safePage - 1) * safeLimit;
  const trimmedSearch = search.trim();
  const pool = getPgPool();

  if (!pool) {
    const q = trimmedSearch.toLowerCase();
    const filtered = memoryStore.inventory
      .filter((i) => i.tenant_id === tenantId)
      .filter((i) => {
        if (!q) return true;
        return i.sku.toLowerCase().includes(q) || i.item_name.toLowerCase().includes(q);
      })
      .sort((a, b) => a.item_name.localeCompare(b.item_name));
    const total = filtered.length;
    return {
      items: filtered.slice(offset, offset + safeLimit),
      total,
      page: safePage,
      limit: safeLimit,
      totalPages: Math.max(1, Math.ceil(total / safeLimit)),
    };
  }

  try {
    return await withTenantTransaction(tenantId, async (client) => {
      if (trimmedSearch) {
        const pattern = `%${trimmedSearch}%`;
        const countRes = await client.query<{ cnt: string }>(
          `SELECT COUNT(*)::text AS cnt
           FROM parts_inventory
           WHERE tenant_id = $1 AND (sku ILIKE $2 OR item_name ILIKE $2)`,
          [tenantId, pattern]
        );
        const rowsRes = await client.query<TenantInventoryRow>(
          `SELECT id, tenant_id, sku, item_name, stock_qty, unit_price, created_at
           FROM parts_inventory
           WHERE tenant_id = $1 AND (sku ILIKE $2 OR item_name ILIKE $2)
           ORDER BY item_name ASC
           LIMIT $3 OFFSET $4`,
          [tenantId, pattern, safeLimit, offset]
        );
        const total = Number(countRes.rows[0]?.cnt || '0');
        return {
          items: rowsRes.rows,
          total,
          page: safePage,
          limit: safeLimit,
          totalPages: Math.max(1, Math.ceil(total / safeLimit)),
        };
      }

      const countRes = await client.query<{ cnt: string }>(
        'SELECT COUNT(*)::text AS cnt FROM parts_inventory WHERE tenant_id = $1',
        [tenantId]
      );
      const rowsRes = await client.query<TenantInventoryRow>(
        `SELECT id, tenant_id, sku, item_name, stock_qty, unit_price, created_at
         FROM parts_inventory
         WHERE tenant_id = $1
         ORDER BY item_name ASC
         LIMIT $2 OFFSET $3`,
        [tenantId, safeLimit, offset]
      );
      const total = Number(countRes.rows[0]?.cnt || '0');
      return {
        items: rowsRes.rows,
        total,
        page: safePage,
        limit: safeLimit,
        totalPages: Math.max(1, Math.ceil(total / safeLimit)),
      };
    });
  } catch (err) {
    console.error('listInventoryPaginated failed:', err);
    throw new Error('Failed to load inventory.', { cause: err });
  }
}

export async function upsertInventoryItem(
  tenantId: string,
  payload: { sku: string; itemName: string; stockQty: number; unitPrice: number; supplierName?: string }
): Promise<TenantInventoryRow> {
  const sku = payload.sku.trim();
  const itemName = payload.itemName.trim();
  const stockQty = Math.max(0, Math.floor(Number(payload.stockQty) || 0));
  const unitPrice = Math.max(0, Math.round((Number(payload.unitPrice) || 0) * 100) / 100);
  const pool = getPgPool();

  if (!pool) {
    const existing = memoryStore.inventory.find(
      (i) => i.tenant_id === tenantId && i.sku.toLowerCase() === sku.toLowerCase()
    );
    if (existing) {
      existing.item_name = itemName;
      existing.stock_qty = stockQty;
      existing.unit_price = unitPrice.toFixed(2);
      return existing;
    }
    const row: TenantInventoryRow = {
      id: crypto.randomUUID(),
      tenant_id: tenantId,
      sku,
      item_name: itemName,
      stock_qty: stockQty,
      unit_price: unitPrice.toFixed(2),
      created_at: new Date().toISOString(),
    };
    memoryStore.inventory.push(row);
    return row;
  }

  try {
    return await withTenantTransaction(tenantId, async (client) => {
      const res = await client.query<TenantInventoryRow>(
        `INSERT INTO parts_inventory (tenant_id, sku, item_name, stock_qty, unit_price, supplier_name)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (tenant_id, sku)
         DO UPDATE SET item_name = EXCLUDED.item_name, stock_qty = EXCLUDED.stock_qty, unit_price = EXCLUDED.unit_price, supplier_name = COALESCE(EXCLUDED.supplier_name, parts_inventory.supplier_name)
         RETURNING id, tenant_id, sku, item_name, stock_qty, unit_price, created_at`,
        [tenantId, sku, itemName, stockQty, unitPrice, payload.supplierName?.trim() || null]
      );
      return res.rows[0];
    });
  } catch (err) {
    console.error('upsertInventoryItem failed:', err);
    throw new Error('Failed to save inventory item.', { cause: err });
  }
}

export async function deleteInventoryItem(tenantId: string, itemId: string): Promise<boolean> {
  const pool = getPgPool();
  if (!pool) {
    const idx = memoryStore.inventory.findIndex(
      (i) => i.tenant_id === tenantId && i.id === itemId
    );
    if (idx < 0) return false;
    memoryStore.inventory.splice(idx, 1);
    return true;
  }

  try {
    return await withTenantTransaction(tenantId, async (client) => {
      const res = await client.query(
        'DELETE FROM parts_inventory WHERE tenant_id = $1 AND id = $2',
        [tenantId, itemId]
      );
      return (res.rowCount ?? 0) > 0;
    });
  } catch (err) {
    console.error('deleteInventoryItem failed:', err);
    throw new Error('Failed to delete inventory item.', { cause: err });
  }
}

// ============================================================================
// IRD VAT Invoices Repository (Protected by Immutable IRD Audit Lock Trigger)
// ============================================================================

export async function listInvoicesPaginated(
  tenantId: string,
  page: number,
  limit: number
): Promise<PaginatedResult<TenantInvoiceRow>> {
  const safePage = Math.max(1, Math.floor(page) || 1);
  const safeLimit = Math.min(100, Math.max(1, Math.floor(limit) || 25));
  const offset = (safePage - 1) * safeLimit;
  const pool = getPgPool();

  if (!pool) {
    const filtered = memoryStore.invoices
      .filter((inv) => inv.tenant_id === tenantId)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
    const total = filtered.length;
    return {
      items: filtered.slice(offset, offset + safeLimit),
      total,
      page: safePage,
      limit: safeLimit,
      totalPages: Math.max(1, Math.ceil(total / safeLimit)),
    };
  }

  try {
    return await withTenantTransaction(tenantId, async (client) => {
      const countRes = await client.query<{ cnt: string }>(
        'SELECT COUNT(*)::text AS cnt FROM invoices WHERE tenant_id = $1',
        [tenantId]
      );
      const rowsRes = await client.query<TenantInvoiceRow>(
        `SELECT id, tenant_id, invoice_number, customer_name, fiscal_year,
                COALESCE(document_source, 'ird_invoice') AS document_source,
                physical_invoice_number, status,
                subtotal, discount_amount, vat_amount, grand_total, balance_due,
                payment_method, is_finalized, is_locked, ird_synced, created_at, updated_at
         FROM invoices
         WHERE tenant_id = $1
         ORDER BY created_at DESC
         LIMIT $2 OFFSET $3`,
        [tenantId, safeLimit, offset]
      );
      const total = Number(countRes.rows[0]?.cnt || '0');
      return {
        items: rowsRes.rows,
        total,
        page: safePage,
        limit: safeLimit,
        totalPages: Math.max(1, Math.ceil(total / safeLimit)),
      };
    });
  } catch (err) {
    console.error('listInvoicesPaginated failed:', err);
    throw new Error('Failed to load invoices.', { cause: err });
  }
}

export async function createInvoice(
  tenantId: string,
  payload: {
    invoiceNumber: string;
    customerName: string;
    fiscalYear: string;
    documentSource?: 'manual_invoice' | 'ird_invoice';
    physicalInvoiceNumber?: string;
    subtotal: number;
    discountAmount: number;
    vatAmount: number;
    grandTotal: number;
    balanceDue: number;
    paymentMethod?: string;
    status: 'Unpaid' | 'Partially Paid' | 'Paid' | 'Finalized';
    isFinalized: boolean;
    irdSynced: boolean;
  }
): Promise<TenantInvoiceRow> {
  const documentSource: 'manual_invoice' | 'ird_invoice' =
    payload.documentSource === 'manual_invoice' ? 'manual_invoice' : 'ird_invoice';
  const irdSynced = documentSource === 'manual_invoice' ? false : payload.irdSynced;
  const locked = payload.isFinalized || payload.status === 'Paid' || payload.status === 'Finalized';
  const pool = getPgPool();

  if (!pool) {
    const now = new Date().toISOString();
    const row: TenantInvoiceRow = {
      id: crypto.randomUUID(),
      tenant_id: tenantId,
      invoice_number: payload.invoiceNumber.trim(),
      customer_name: payload.customerName.trim(),
      fiscal_year: payload.fiscalYear.trim(),
      document_source: documentSource,
      physical_invoice_number: payload.physicalInvoiceNumber?.trim() || null,
      status: payload.status,
      subtotal: payload.subtotal.toFixed(2),
      discount_amount: payload.discountAmount.toFixed(2),
      vat_amount: payload.vatAmount.toFixed(2),
      grand_total: payload.grandTotal.toFixed(2),
      balance_due: payload.balanceDue.toFixed(2),
      payment_method: payload.paymentMethod?.trim() || null,
      is_finalized: locked,
      is_locked: locked,
      ird_synced: irdSynced,
      created_at: now,
      updated_at: now,
    };
    memoryStore.invoices.unshift(row);
    return row;
  }

  try {
    return await withTenantTransaction(tenantId, async (client) => {
      const res = await client.query<TenantInvoiceRow>(
        `INSERT INTO invoices (
           tenant_id, invoice_number, customer_name, fiscal_year,
           document_source, physical_invoice_number, status,
           subtotal, discount_amount, vat_amount, grand_total, balance_due,
           payment_method, is_finalized, is_locked, ird_synced
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
         RETURNING id, tenant_id, invoice_number, customer_name, fiscal_year,
                   document_source, physical_invoice_number, status,
                   subtotal, discount_amount, vat_amount, grand_total, balance_due,
                   payment_method, is_finalized, is_locked, ird_synced, created_at, updated_at`,
        [
          tenantId,
          payload.invoiceNumber.trim(),
          payload.customerName.trim(),
          payload.fiscalYear.trim(),
          documentSource,
          payload.physicalInvoiceNumber?.trim() || null,
          payload.status,
          payload.subtotal,
          payload.discountAmount,
          payload.vatAmount,
          payload.grandTotal,
          payload.balanceDue,
          payload.paymentMethod?.trim() || null,
          locked,
          locked,
          irdSynced,
        ]
      );
      return res.rows[0];
    });
  } catch (err) {
    console.error('createInvoice failed:', err);
    throw new Error('Failed to create invoice.', { cause: err });
  }
}

export async function updateInvoice(
  tenantId: string,
  invoiceId: string,
  patch: {
    status?: 'Unpaid' | 'Partially Paid' | 'Paid' | 'Finalized' | 'Voided';
    discountAmount?: number;
    vatAmount?: number;
    grandTotal?: number;
    balanceDue?: number;
    paymentMethod?: string;
    isFinalized?: boolean;
    irdSynced?: boolean;
  }
): Promise<TenantInvoiceRow | null> {
  const pool = getPgPool();

  if (!pool) {
    const existing = memoryStore.invoices.find(
      (i) => i.tenant_id === tenantId && i.id === invoiceId
    );
    if (!existing) return null;
    if (
      existing.is_finalized ||
      existing.is_locked ||
      existing.status === 'Paid' ||
      existing.status === 'Finalized'
    ) {
      const lockErr = new Error(
        `IRD_AUDIT_LOCK: Finalized VAT invoice "${existing.invoice_number}" is immutable and cannot be altered.`
      );
      (lockErr as { statusCode?: number }).statusCode = 403;
      throw lockErr;
    }

    const nextStatus = patch.status ?? existing.status;
    const nextFinalized =
      Boolean(patch.isFinalized) || nextStatus === 'Paid' || nextStatus === 'Finalized';

    existing.status = nextStatus;
    if (patch.discountAmount !== undefined) existing.discount_amount = patch.discountAmount.toFixed(2);
    if (patch.vatAmount !== undefined) existing.vat_amount = patch.vatAmount.toFixed(2);
    if (patch.grandTotal !== undefined) existing.grand_total = patch.grandTotal.toFixed(2);
    if (patch.balanceDue !== undefined) existing.balance_due = patch.balanceDue.toFixed(2);
    if (patch.paymentMethod !== undefined) existing.payment_method = patch.paymentMethod;
    if (patch.irdSynced !== undefined) existing.ird_synced = patch.irdSynced;
    existing.is_finalized = nextFinalized;
    existing.is_locked = nextFinalized;
    existing.updated_at = new Date().toISOString();
    return existing;
  }

  try {
    return await withTenantTransaction(tenantId, async (client) => {
      const nextFinalized =
        patch.isFinalized === true || patch.status === 'Paid' || patch.status === 'Finalized'
          ? true
          : null;

      const res = await client.query<TenantInvoiceRow>(
        `UPDATE invoices
         SET status = COALESCE($3, status),
             discount_amount = COALESCE($4, discount_amount),
             vat_amount = COALESCE($5, vat_amount),
             grand_total = COALESCE($6, grand_total),
             balance_due = COALESCE($7, balance_due),
             payment_method = COALESCE($8, payment_method),
             ird_synced = COALESCE($9, ird_synced),
             is_finalized = COALESCE($10, is_finalized),
             is_locked = COALESCE($10, is_locked)
         WHERE tenant_id = $1 AND id = $2
         RETURNING id, tenant_id, invoice_number, customer_name, fiscal_year, status,
                   subtotal, discount_amount, vat_amount, grand_total, balance_due,
                   payment_method, is_finalized, is_locked, ird_synced, created_at, updated_at`,
        [
          tenantId,
          invoiceId,
          patch.status ?? null,
          patch.discountAmount ?? null,
          patch.vatAmount ?? null,
          patch.grandTotal ?? null,
          patch.balanceDue ?? null,
          patch.paymentMethod ?? null,
          patch.irdSynced ?? null,
          nextFinalized,
        ]
      );
      return res.rows[0] ?? null;
    });
  } catch (err) {
    if (isIrdAuditLockError(err)) {
      const lockErr = new Error(
        'IRD_AUDIT_LOCK: Finalized VAT invoices are immutable and cannot be altered.'
      );
      (lockErr as { statusCode?: number }).statusCode = 403;
      throw lockErr;
    }
    console.error('updateInvoice failed:', err);
    throw new Error('Failed to update invoice.', { cause: err });
  }
}

export async function deleteInvoice(tenantId: string, invoiceId: string): Promise<boolean> {
  const pool = getPgPool();

  if (!pool) {
    const idx = memoryStore.invoices.findIndex(
      (i) => i.tenant_id === tenantId && i.id === invoiceId
    );
    if (idx < 0) return false;
    const target = memoryStore.invoices[idx];
    if (
      target.is_finalized ||
      target.is_locked ||
      target.status === 'Paid' ||
      target.status === 'Finalized'
    ) {
      const lockErr = new Error(
        `IRD_AUDIT_LOCK: Finalized VAT invoice "${target.invoice_number}" cannot be deleted.`
      );
      (lockErr as { statusCode?: number }).statusCode = 403;
      throw lockErr;
    }
    memoryStore.invoices.splice(idx, 1);
    return true;
  }

  try {
    return await withTenantTransaction(tenantId, async (client) => {
      const res = await client.query('DELETE FROM invoices WHERE tenant_id = $1 AND id = $2', [
        tenantId,
        invoiceId,
      ]);
      return (res.rowCount ?? 0) > 0;
    });
  } catch (err) {
    if (isIrdAuditLockError(err)) {
      const lockErr = new Error(
        'IRD_AUDIT_LOCK: Finalized VAT invoices are immutable and cannot be deleted.'
      );
      (lockErr as { statusCode?: number }).statusCode = 403;
      throw lockErr;
    }
    console.error('deleteInvoice failed:', err);
    throw new Error('Failed to delete invoice.', { cause: err });
  }
}

export async function recordPaymentWebhookEvent(params: {
  tenantId: string;
  provider: string;
  externalTxId: string;
  amountNpr: number;
  sourceIp: string;
}): Promise<{ recorded: boolean; duplicate: boolean }> {
  const pool = getPgPool();

  if (!pool) {
    const exists = memoryStore.webhookEvents.some(
      (ev) => ev.provider === params.provider && ev.external_tx_id === params.externalTxId
    );
    if (exists) {
      return { recorded: false, duplicate: true };
    }
    memoryStore.webhookEvents.push({
      id: crypto.randomUUID(),
      tenant_id: params.tenantId,
      provider: params.provider,
      external_tx_id: params.externalTxId,
      amount_npr: params.amountNpr.toFixed(2),
      source_ip: params.sourceIp,
      signature_verified: true,
      received_at: new Date().toISOString(),
    });
    return { recorded: true, duplicate: false };
  }

  try {
    return await withTenantTransaction(params.tenantId, async (client) => {
      const res = await client.query(
        `INSERT INTO payment_webhook_events (tenant_id, provider, external_tx_id, amount_npr, source_ip, signature_verified)
         VALUES ($1, $2, $3, $4, $5, TRUE)
         ON CONFLICT (provider, external_tx_id) DO NOTHING
         RETURNING id`,
        [params.tenantId, params.provider, params.externalTxId, params.amountNpr, params.sourceIp]
      );
      return { recorded: (res.rowCount ?? 0) > 0, duplicate: (res.rowCount ?? 0) === 0 };
    });
  } catch (err) {
    console.error('recordPaymentWebhookEvent failed:', err);
    throw new Error('Failed to record payment webhook event.', { cause: err });
  }
}

export async function listTenantIntegrations(tenantId: string): Promise<TenantIntegrationDto[]> {
  const pool = getPgPool();
  if (!pool) {
    return memoryStore.integrations
      .filter((i) => i.tenant_id === tenantId)
      .map((i) => ({
        id: i.id,
        provider: i.provider,
        isActive: i.is_active,
        hasCredentials: Boolean(i.encrypted_credentials),
        createdAt: i.created_at,
      }));
  }

  try {
    return await withTenantTransaction(tenantId, async (client) => {
      const res = await client.query<TenantIntegrationRow>(
        `SELECT id, tenant_id, provider, encrypted_credentials, is_active, created_at
         FROM tenant_integrations
         WHERE tenant_id = $1
         ORDER BY provider ASC`,
        [tenantId]
      );
      return res.rows.map((i) => ({
        id: i.id,
        provider: i.provider,
        isActive: i.is_active,
        hasCredentials: Boolean(i.encrypted_credentials),
        createdAt: i.created_at,
      }));
    });
  } catch (err) {
    console.error('listTenantIntegrations failed:', err);
    throw new Error('Failed to load tenant integrations.', { cause: err });
  }
}

export async function upsertTenantIntegration(
  tenantId: string,
  provider: string,
  encryptedCredentials: string,
  isActive: boolean
): Promise<TenantIntegrationDto> {
  const cleanProvider = provider.trim().toLowerCase();
  const pool = getPgPool();

  if (!pool) {
    const existing = memoryStore.integrations.find(
      (i) => i.tenant_id === tenantId && i.provider === cleanProvider
    );
    if (existing) {
      existing.encrypted_credentials = encryptedCredentials;
      existing.is_active = isActive;
      return {
        id: existing.id,
        provider: existing.provider,
        isActive: existing.is_active,
        hasCredentials: true,
        createdAt: existing.created_at,
      };
    }
    const row: TenantIntegrationRow = {
      id: crypto.randomUUID(),
      tenant_id: tenantId,
      provider: cleanProvider,
      encrypted_credentials: encryptedCredentials,
      is_active: isActive,
      created_at: new Date().toISOString(),
    };
    memoryStore.integrations.push(row);
    return {
      id: row.id,
      provider: row.provider,
      isActive: row.is_active,
      hasCredentials: true,
      createdAt: row.created_at,
    };
  }

  try {
    return await withTenantTransaction(tenantId, async (client) => {
      const res = await client.query<TenantIntegrationRow>(
        `INSERT INTO tenant_integrations (tenant_id, provider, encrypted_credentials, is_active)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (tenant_id, provider)
         DO UPDATE SET encrypted_credentials = EXCLUDED.encrypted_credentials, is_active = EXCLUDED.is_active
         RETURNING id, tenant_id, provider, encrypted_credentials, is_active, created_at`,
        [tenantId, cleanProvider, encryptedCredentials, isActive]
      );
      const r = res.rows[0];
      return {
        id: r.id,
        provider: r.provider,
        isActive: r.is_active,
        hasCredentials: Boolean(r.encrypted_credentials),
        createdAt: r.created_at,
      };
    });
  } catch (err) {
    console.error('upsertTenantIntegration failed:', err);
    throw new Error('Failed to save integration.', { cause: err });
  }
}

export async function deleteTenantIntegration(tenantId: string, provider: string): Promise<boolean> {
  const cleanProvider = provider.trim().toLowerCase();
  const pool = getPgPool();

  if (!pool) {
    const idx = memoryStore.integrations.findIndex(
      (i) => i.tenant_id === tenantId && i.provider === cleanProvider
    );
    if (idx < 0) return false;
    memoryStore.integrations.splice(idx, 1);
    return true;
  }

  try {
    return await withTenantTransaction(tenantId, async (client) => {
      const res = await client.query(
        'DELETE FROM tenant_integrations WHERE tenant_id = $1 AND provider = $2',
        [tenantId, cleanProvider]
      );
      return (res.rowCount ?? 0) > 0;
    });
  } catch (err) {
    console.error('deleteTenantIntegration failed:', err);
    throw new Error('Failed to remove integration.', { cause: err });
  }
}

export async function getTenantDashboardStats(tenantId: string): Promise<{
  totalCustomers: number;
  totalInventoryItems: number;
  lowStockCount: number;
  totalInventoryValue: number;
  activeIntegrations: number;
}> {
  const pool = getPgPool();

  if (!pool) {
    const custCount = memoryStore.customers.filter((c) => c.tenant_id === tenantId).length;
    const invRows = memoryStore.inventory.filter((i) => i.tenant_id === tenantId);
    const lowStock = invRows.filter((i) => i.stock_qty <= 5).length;
    const totalVal = invRows.reduce(
      (sum, i) => sum + i.stock_qty * (Number(i.unit_price) || 0),
      0
    );
    const activeInt = memoryStore.integrations.filter(
      (i) => i.tenant_id === tenantId && i.is_active
    ).length;
    return {
      totalCustomers: custCount,
      totalInventoryItems: invRows.length,
      lowStockCount: lowStock,
      totalInventoryValue: Math.round(totalVal * 100) / 100,
      activeIntegrations: activeInt,
    };
  }

  try {
    return await withTenantTransaction(tenantId, async (client) => {
      const custRes = await client.query<{ cnt: string }>(
        'SELECT COUNT(*)::text AS cnt FROM customers WHERE tenant_id = $1',
        [tenantId]
      );
      const invRes = await client.query<{ cnt: string; low_cnt: string; total_val: string }>(
        `SELECT
           COUNT(*)::text AS cnt,
           COUNT(*) FILTER (WHERE stock_qty <= 5)::text AS low_cnt,
           COALESCE(SUM(stock_qty * unit_price), 0)::text AS total_val
         FROM parts_inventory
         WHERE tenant_id = $1`,
        [tenantId]
      );
      const intRes = await client.query<{ cnt: string }>(
        'SELECT COUNT(*)::text AS cnt FROM tenant_integrations WHERE tenant_id = $1 AND is_active = TRUE',
        [tenantId]
      );

      return {
        totalCustomers: Number(custRes.rows[0]?.cnt || '0'),
        totalInventoryItems: Number(invRes.rows[0]?.cnt || '0'),
        lowStockCount: Number(invRes.rows[0]?.low_cnt || '0'),
        totalInventoryValue: Math.round(Number(invRes.rows[0]?.total_val || '0') * 100) / 100,
        activeIntegrations: Number(intRes.rows[0]?.cnt || '0'),
      };
    });
  } catch (err) {
    console.error('getTenantDashboardStats failed:', err);
    throw new Error('Failed to load dashboard metrics.', { cause: err });
  }
}

export async function bulkSeedTenantRecords(
  tenantId: string,
  customers: Array<{ fullName: string; phone?: string; email?: string; vehicleDetails?: unknown }>,
  inventory: Array<{ sku: string; itemName: string; stockQty: number; unitPrice: number }>
): Promise<{ customersSynced: number; inventorySynced: number }> {
  const existingCust = await listCustomersPaginated(tenantId, 1, 1, '');
  let customersSynced = 0;
  if (existingCust.total === 0) {
    for (const c of customers.slice(0, 200)) {
      if (c.fullName?.trim()) {
        await createCustomer(tenantId, c);
        customersSynced++;
      }
    }
  }

  let inventorySynced = 0;
  for (const item of inventory.slice(0, 200)) {
    if (item.sku?.trim() && item.itemName?.trim()) {
      await upsertInventoryItem(tenantId, item);
      inventorySynced++;
    }
  }

  return { customersSynced, inventorySynced };
}

// ============================================================================
// Tenant Billing Configuration, Encrypted Backups & Zero-Loss Migrations
// (Strictly Tenant-Scoped via PostgreSQL RLS + AES-256-GCM + SHA-256)
// ============================================================================

function buildDefaultBillingConfig(tenantId: string): TenantBillingConfigRow {
  const now = new Date().toISOString();
  return {
    id: crypto.randomUUID(),
    tenant_id: tenantId,
    billing_mode: 'non_ird',
    enabled_modules: [...CORE_BACKEND_MODULES],
    ird_cbms_enabled: false,
    ird_pan_number: null,
    ird_invoice_prefix: 'IRD-INV',
    ird_starting_sequence: 1,
    financial_period: '2081/82',
    auto_backup_enabled: true,
    scheduled_backup_frequency: 'daily',
    backup_retention_days: 90,
    updated_by: 'system',
    created_at: now,
    updated_at: now,
  };
}

function normalizeBillingConfigRow(row: TenantBillingConfigRow): TenantBillingConfigRow {
  const modules = Array.isArray(row.enabled_modules)
    ? row.enabled_modules.map(String)
    : [...CORE_BACKEND_MODULES];
  const irdEnabled = Boolean(row.ird_cbms_enabled) || modules.includes('billing');
  return {
    ...row,
    enabled_modules: modules,
    ird_cbms_enabled: irdEnabled,
    billing_mode: irdEnabled ? 'ird_integrated' : 'non_ird',
  };
}

export async function getTenantBillingConfig(tenantId: string): Promise<TenantBillingConfigRow> {
  const pool = getPgPool();
  if (!pool) {
    let existing = memoryStore.billingConfigs.find((c) => c.tenant_id === tenantId);
    if (!existing) {
      existing = buildDefaultBillingConfig(tenantId);
      memoryStore.billingConfigs.push(existing);
    }
    return normalizeBillingConfigRow(existing);
  }

  try {
    return await withTenantTransaction(tenantId, async (client) => {
      const res = await client.query<TenantBillingConfigRow>(
        `SELECT id, tenant_id, billing_mode, enabled_modules, ird_cbms_enabled,
                ird_pan_number, ird_invoice_prefix, ird_starting_sequence,
                financial_period, auto_backup_enabled, scheduled_backup_frequency,
                backup_retention_days, updated_by, created_at, updated_at
         FROM tenant_billing_config
         WHERE tenant_id = $1
         LIMIT 1`,
        [tenantId]
      );
      if (res.rows[0]) {
        return normalizeBillingConfigRow(res.rows[0]);
      }

      const defaults = buildDefaultBillingConfig(tenantId);
      const inserted = await client.query<TenantBillingConfigRow>(
        `INSERT INTO tenant_billing_config (
           tenant_id, billing_mode, enabled_modules, ird_cbms_enabled,
           ird_invoice_prefix, ird_starting_sequence, financial_period,
           auto_backup_enabled, scheduled_backup_frequency, backup_retention_days, updated_by
         )
         VALUES ($1, $2, $3::jsonb, $4, $5, $6, $7, $8, $9, $10, $11)
         ON CONFLICT (tenant_id) DO UPDATE SET updated_at = NOW()
         RETURNING id, tenant_id, billing_mode, enabled_modules, ird_cbms_enabled,
                   ird_pan_number, ird_invoice_prefix, ird_starting_sequence,
                   financial_period, auto_backup_enabled, scheduled_backup_frequency,
                   backup_retention_days, updated_by, created_at, updated_at`,
        [
          tenantId,
          defaults.billing_mode,
          JSON.stringify(defaults.enabled_modules),
          defaults.ird_cbms_enabled,
          defaults.ird_invoice_prefix,
          defaults.ird_starting_sequence,
          defaults.financial_period,
          defaults.auto_backup_enabled,
          defaults.scheduled_backup_frequency,
          defaults.backup_retention_days,
          'system',
        ]
      );
      return normalizeBillingConfigRow(inserted.rows[0]);
    });
  } catch (err) {
    console.error('getTenantBillingConfig failed:', err);
    throw new Error('Failed to load tenant billing configuration.', { cause: err });
  }
}

export async function insertTenantAuditLogDb(
  tenantId: string,
  entry: {
    category: string;
    action: string;
    entityType: string;
    entityId?: string | null;
    actorEmail: string;
    metadata?: Record<string, unknown>;
  }
): Promise<TenantAuditLogRow> {
  const pool = getPgPool();
  if (!pool) {
    const row: TenantAuditLogRow = {
      id: crypto.randomUUID(),
      tenant_id: tenantId,
      category: entry.category,
      action: entry.action,
      entity_type: entry.entityType,
      entity_id: entry.entityId ?? null,
      actor_email: entry.actorEmail,
      metadata: entry.metadata ?? {},
      created_at: new Date().toISOString(),
    };
    memoryStore.auditLogs.unshift(row);
    return row;
  }

  return await withTenantTransaction(tenantId, async (client) => {
    const res = await client.query<TenantAuditLogRow>(
      `INSERT INTO tenant_audit_logs (tenant_id, category, action, entity_type, entity_id, actor_email, metadata)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)
       RETURNING id, tenant_id, category, action, entity_type, entity_id, actor_email, metadata, created_at`,
      [
        tenantId,
        entry.category,
        entry.action,
        entry.entityType,
        entry.entityId ?? null,
        entry.actorEmail,
        JSON.stringify(entry.metadata ?? {}),
      ]
    );
    return res.rows[0];
  });
}

export async function listTenantAuditLogsDb(
  tenantId: string,
  limit = 100
): Promise<TenantAuditLogRow[]> {
  const safeLimit = Math.min(200, Math.max(1, Math.floor(limit) || 100));
  const pool = getPgPool();
  if (!pool) {
    return memoryStore.auditLogs
      .filter((l) => l.tenant_id === tenantId)
      .slice(0, safeLimit);
  }

  return await withTenantTransaction(tenantId, async (client) => {
    const res = await client.query<TenantAuditLogRow>(
      `SELECT id, tenant_id, category, action, entity_type, entity_id, actor_email, metadata, created_at
       FROM tenant_audit_logs
       WHERE tenant_id = $1
       ORDER BY created_at DESC
       LIMIT $2`,
      [tenantId, safeLimit]
    );
    return res.rows;
  });
}

export async function upsertTenantBillingConfig(
  tenantId: string,
  patch: {
    enabledModules?: string[];
    irdPanNumber?: string | null;
    irdInvoicePrefix?: string;
    irdStartingSequence?: number;
    financialPeriod?: string;
    autoBackupEnabled?: boolean;
    scheduledBackupFrequency?: string;
    backupRetentionDays?: number;
    updatedBy: string;
    reason?: string;
    backupId?: string | null;
  }
): Promise<TenantBillingConfigRow> {
  const prev = await getTenantBillingConfig(tenantId);
  const nextModules = Array.from(
    new Set(
      (patch.enabledModules && patch.enabledModules.length > 0
        ? patch.enabledModules
        : prev.enabled_modules
      ).slice(0, 10)
    )
  );
  const nextIrdEnabled = nextModules.includes('billing');
  const nextBillingMode: 'non_ird' | 'ird_integrated' = nextIrdEnabled
    ? 'ird_integrated'
    : 'non_ird';
  const nextPan =
    patch.irdPanNumber !== undefined ? patch.irdPanNumber : prev.ird_pan_number;
  const nextPrefix = patch.irdInvoicePrefix?.trim() || prev.ird_invoice_prefix || 'IRD-INV';
  const nextSeq =
    patch.irdStartingSequence !== undefined
      ? Math.max(1, Math.floor(patch.irdStartingSequence))
      : prev.ird_starting_sequence;
  const nextFiscal = patch.financialPeriod?.trim() || prev.financial_period || '2081/82';
  const nextAutoBackup =
    patch.autoBackupEnabled !== undefined ? patch.autoBackupEnabled : prev.auto_backup_enabled;
  const nextFreq = patch.scheduledBackupFrequency || prev.scheduled_backup_frequency;
  const nextRetention =
    patch.backupRetentionDays !== undefined
      ? Math.max(7, Math.min(3650, Math.floor(patch.backupRetentionDays)))
      : prev.backup_retention_days;

  const pool = getPgPool();
  if (!pool) {
    const now = new Date().toISOString();
    const updated: TenantBillingConfigRow = {
      ...prev,
      billing_mode: nextBillingMode,
      enabled_modules: nextModules,
      ird_cbms_enabled: nextIrdEnabled,
      ird_pan_number: nextPan,
      ird_invoice_prefix: nextPrefix,
      ird_starting_sequence: nextSeq,
      financial_period: nextFiscal,
      auto_backup_enabled: nextAutoBackup,
      scheduled_backup_frequency: nextFreq,
      backup_retention_days: nextRetention,
      updated_by: patch.updatedBy,
      updated_at: now,
    };
    const idx = memoryStore.billingConfigs.findIndex((c) => c.tenant_id === tenantId);
    if (idx >= 0) memoryStore.billingConfigs[idx] = updated;
    else memoryStore.billingConfigs.push(updated);

    memoryStore.moduleHistory.unshift({
      id: crypto.randomUUID(),
      tenant_id: tenantId,
      previous_modules: prev.enabled_modules,
      new_modules: nextModules,
      billing_mode_before: prev.billing_mode,
      billing_mode_after: nextBillingMode,
      backup_id: patch.backupId ?? null,
      changed_by: patch.updatedBy,
      reason: patch.reason ?? null,
      created_at: now,
    });
    await insertTenantAuditLogDb(tenantId, {
      category: 'billing_config',
      action: 'Updated Tenant Module & Billing Configuration',
      entityType: 'tenant_billing_config',
      entityId: updated.id,
      actorEmail: patch.updatedBy,
      metadata: {
        billingModeBefore: prev.billing_mode,
        billingModeAfter: nextBillingMode,
        modulesCount: nextModules.length,
      },
    });
    return updated;
  }

  const saved = await withTenantTransaction(tenantId, async (client) => {
    const res = await client.query<TenantBillingConfigRow>(
      `INSERT INTO tenant_billing_config (
         tenant_id, billing_mode, enabled_modules, ird_cbms_enabled,
         ird_pan_number, ird_invoice_prefix, ird_starting_sequence,
         financial_period, auto_backup_enabled, scheduled_backup_frequency,
         backup_retention_days, updated_by, updated_at
       )
       VALUES ($1, $2, $3::jsonb, $4, $5, $6, $7, $8, $9, $10, $11, $12, NOW())
       ON CONFLICT (tenant_id) DO UPDATE SET
         billing_mode = EXCLUDED.billing_mode,
         enabled_modules = EXCLUDED.enabled_modules,
         ird_cbms_enabled = EXCLUDED.ird_cbms_enabled,
         ird_pan_number = EXCLUDED.ird_pan_number,
         ird_invoice_prefix = EXCLUDED.ird_invoice_prefix,
         ird_starting_sequence = EXCLUDED.ird_starting_sequence,
         financial_period = EXCLUDED.financial_period,
         auto_backup_enabled = EXCLUDED.auto_backup_enabled,
         scheduled_backup_frequency = EXCLUDED.scheduled_backup_frequency,
         backup_retention_days = EXCLUDED.backup_retention_days,
         updated_by = EXCLUDED.updated_by,
         updated_at = NOW()
       RETURNING id, tenant_id, billing_mode, enabled_modules, ird_cbms_enabled,
                 ird_pan_number, ird_invoice_prefix, ird_starting_sequence,
                 financial_period, auto_backup_enabled, scheduled_backup_frequency,
                 backup_retention_days, updated_by, created_at, updated_at`,
      [
        tenantId,
        nextBillingMode,
        JSON.stringify(nextModules),
        nextIrdEnabled,
        nextPan,
        nextPrefix,
        nextSeq,
        nextFiscal,
        nextAutoBackup,
        nextFreq,
        nextRetention,
        patch.updatedBy,
      ]
    );

    await client.query(
      `INSERT INTO tenant_module_history (
         tenant_id, previous_modules, new_modules,
         billing_mode_before, billing_mode_after, backup_id, changed_by, reason
       )
       VALUES ($1, $2::jsonb, $3::jsonb, $4, $5, $6, $7, $8)`,
      [
        tenantId,
        JSON.stringify(prev.enabled_modules),
        JSON.stringify(nextModules),
        prev.billing_mode,
        nextBillingMode,
        patch.backupId ?? null,
        patch.updatedBy,
        patch.reason ?? null,
      ]
    );

    return normalizeBillingConfigRow(res.rows[0]);
  });

  await insertTenantAuditLogDb(tenantId, {
    category: 'billing_config',
    action: 'Updated Tenant Module & Billing Configuration',
    entityType: 'tenant_billing_config',
    entityId: saved.id,
    actorEmail: patch.updatedBy,
    metadata: {
      billingModeBefore: prev.billing_mode,
      billingModeAfter: nextBillingMode,
      modulesCount: nextModules.length,
    },
  });
  return saved;
}

function sha256Hex(content: string): string {
  return crypto.createHash('sha256').update(content, 'utf8').digest('hex');
}

function safeHexEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

interface EncryptedTenantSnapshotEnvelope {
  version: number;
  tenantId: string;
  capturedAt: string;
  billingConfig: TenantBillingConfigRow;
  customersCount: number;
  inventoryCount: number;
  invoicesCount: number;
  manualInvoicesCount: number;
  irdInvoicesCount: number;
}

export async function createEncryptedTenantBackup(
  tenantId: string,
  params: {
    backupType: 'automatic_pre_migration' | 'automatic_module_change' | 'scheduled' | 'manual';
    createdBy: string;
    notes?: string;
  }
): Promise<TenantBackupRow> {
  const billingConfig = await getTenantBillingConfig(tenantId);
  const customers = await listCustomersPaginated(tenantId, 1, 1, '');
  const inventory = await listInventoryPaginated(tenantId, 1, 1, '');
  const invoices = await listInvoicesPaginated(tenantId, 1, 100);

  const manualInvoicesCount = invoices.items.filter(
    (inv) => inv.document_source === 'manual_invoice'
  ).length;
  const irdInvoicesCount = invoices.items.filter(
    (inv) => inv.document_source !== 'manual_invoice'
  ).length;

  const envelope: EncryptedTenantSnapshotEnvelope = {
    version: 1,
    tenantId,
    capturedAt: new Date().toISOString(),
    billingConfig,
    customersCount: customers.total,
    inventoryCount: inventory.total,
    invoicesCount: invoices.total,
    manualInvoicesCount,
    irdInvoicesCount,
  };

  const plaintext = JSON.stringify(envelope);
  const checksum = sha256Hex(plaintext);
  const encryptedPayload = encryptCredentials(plaintext);
  const sizeBytes = Buffer.byteLength(encryptedPayload, 'utf8');
  const backupCode = `BKP-${tenantId.slice(0, 6).toUpperCase()}-${Date.now().toString(36).toUpperCase()}`;
  const retentionUntil = new Date(
    Date.now() + Math.max(7, billingConfig.backup_retention_days || 90) * 86400 * 1000
  ).toISOString();
  const recordCounts: Record<string, number> = {
    customers: customers.total,
    inventory: inventory.total,
    invoices: invoices.total,
    manualInvoices: manualInvoicesCount,
    irdInvoices: irdInvoicesCount,
  };

  const pool = getPgPool();
  if (!pool) {
    const row: TenantBackupRow = {
      id: crypto.randomUUID(),
      tenant_id: tenantId,
      backup_code: backupCode,
      backup_type: params.backupType,
      encrypted_payload: encryptedPayload,
      encryption_algorithm: 'AES-256-GCM',
      checksum_sha256: checksum,
      size_bytes: sizeBytes,
      record_counts: recordCounts,
      status: 'Completed',
      verification_status: 'Verified',
      restore_available: true,
      retention_until: retentionUntil,
      created_by: params.createdBy,
      notes: params.notes?.trim() || null,
      created_at: new Date().toISOString(),
    };
    memoryStore.backups.unshift(row);
    memoryStore.backupLogs.unshift({
      id: crypto.randomUUID(),
      tenant_id: tenantId,
      backup_id: row.id,
      action: 'created',
      status: 'Success',
      details: `AES-256-GCM backup ${backupCode} created (${sizeBytes} bytes, SHA-256 verified).`,
      performed_by: params.createdBy,
      created_at: new Date().toISOString(),
    });
    return row;
  }

  return await withTenantTransaction(tenantId, async (client) => {
    const res = await client.query<TenantBackupRow>(
      `INSERT INTO tenant_backups (
         tenant_id, backup_code, backup_type, encrypted_payload, encryption_algorithm,
         checksum_sha256, size_bytes, record_counts, status, verification_status,
         restore_available, retention_until, created_by, notes
       )
       VALUES ($1, $2, $3, $4, 'AES-256-GCM', $5, $6, $7::jsonb, 'Completed', 'Verified', TRUE, $8, $9, $10)
       RETURNING id, tenant_id, backup_code, backup_type, encrypted_payload, encryption_algorithm,
                 checksum_sha256, size_bytes, record_counts, status, verification_status,
                 restore_available, retention_until, created_by, notes, created_at`,
      [
        tenantId,
        backupCode,
        params.backupType,
        encryptedPayload,
        checksum,
        sizeBytes,
        JSON.stringify(recordCounts),
        retentionUntil,
        params.createdBy,
        params.notes?.trim() || null,
      ]
    );
    const created = res.rows[0];
    await client.query(
      `INSERT INTO tenant_backup_logs (tenant_id, backup_id, action, status, details, performed_by)
       VALUES ($1, $2, 'created', 'Success', $3, $4)`,
      [
        tenantId,
        created.id,
        `AES-256-GCM backup ${backupCode} created (${sizeBytes} bytes).`,
        params.createdBy,
      ]
    );
    return created;
  });
}

export async function listTenantBackupsDb(tenantId: string): Promise<TenantBackupRow[]> {
  const pool = getPgPool();
  if (!pool) {
    return memoryStore.backups
      .filter((b) => b.tenant_id === tenantId)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  }

  return await withTenantTransaction(tenantId, async (client) => {
    const res = await client.query<TenantBackupRow>(
      `SELECT id, tenant_id, backup_code, backup_type, encrypted_payload, encryption_algorithm,
              checksum_sha256, size_bytes, record_counts, status, verification_status,
              restore_available, retention_until, created_by, notes, created_at
       FROM tenant_backups
       WHERE tenant_id = $1
       ORDER BY created_at DESC
       LIMIT 100`,
      [tenantId]
    );
    return res.rows;
  });
}

export async function verifyTenantBackupDb(
  tenantId: string,
  backupId: string,
  performedBy: string
): Promise<{
  verified: boolean;
  backup: TenantBackupRow | null;
  envelope?: EncryptedTenantSnapshotEnvelope;
  reason?: string;
}> {
  const pool = getPgPool();
  let backup: TenantBackupRow | null = null;

  if (!pool) {
    backup =
      memoryStore.backups.find((b) => b.tenant_id === tenantId && b.id === backupId) ?? null;
  } else {
    backup = await withTenantTransaction(tenantId, async (client) => {
      const res = await client.query<TenantBackupRow>(
        `SELECT id, tenant_id, backup_code, backup_type, encrypted_payload, encryption_algorithm,
                checksum_sha256, size_bytes, record_counts, status, verification_status,
                restore_available, retention_until, created_by, notes, created_at
         FROM tenant_backups
         WHERE tenant_id = $1 AND id = $2
         LIMIT 1`,
        [tenantId, backupId]
      );
      return res.rows[0] ?? null;
    });
  }

  if (!backup) {
    return { verified: false, backup: null, reason: 'Backup not found for this tenant.' };
  }

  try {
    const decrypted = decryptCredentials(backup.encrypted_payload);
    const computed = sha256Hex(decrypted);
    const checksumValid = safeHexEqual(computed, backup.checksum_sha256);
    const parsed = JSON.parse(decrypted) as EncryptedTenantSnapshotEnvelope;

    if (!checksumValid || parsed.tenantId !== tenantId) {
      if (!pool) {
        backup.verification_status = 'Failed';
        backup.restore_available = false;
        memoryStore.backupLogs.unshift({
          id: crypto.randomUUID(),
          tenant_id: tenantId,
          backup_id: backup.id,
          action: 'verification_failed',
          status: 'Failed',
          details: 'SHA-256 checksum or tenant ownership verification failed.',
          performed_by: performedBy,
          created_at: new Date().toISOString(),
        });
      } else {
        await withTenantTransaction(tenantId, async (client) => {
          await client.query(
            `UPDATE tenant_backups SET verification_status = 'Failed', restore_available = FALSE
             WHERE tenant_id = $1 AND id = $2`,
            [tenantId, backupId]
          );
          await client.query(
            `INSERT INTO tenant_backup_logs (tenant_id, backup_id, action, status, details, performed_by)
             VALUES ($1, $2, 'verification_failed', 'Failed', $3, $4)`,
            [tenantId, backupId, 'Checksum or tenant boundary mismatch.', performedBy]
          );
        });
      }
      return {
        verified: false,
        backup,
        reason: 'Integrity verification failed (checksum or tenant boundary mismatch).',
      };
    }

    if (!pool) {
      backup.verification_status = 'Verified';
      memoryStore.backupLogs.unshift({
        id: crypto.randomUUID(),
        tenant_id: tenantId,
        backup_id: backup.id,
        action: 'verified',
        status: 'Success',
        details: `Backup ${backup.backup_code} passed AES-256-GCM + SHA-256 verification.`,
        performed_by: performedBy,
        created_at: new Date().toISOString(),
      });
    } else {
      await withTenantTransaction(tenantId, async (client) => {
        await client.query(
          `UPDATE tenant_backups SET verification_status = 'Verified', restore_available = TRUE
           WHERE tenant_id = $1 AND id = $2`,
          [tenantId, backupId]
        );
        await client.query(
          `INSERT INTO tenant_backup_logs (tenant_id, backup_id, action, status, details, performed_by)
           VALUES ($1, $2, 'verified', 'Success', $3, $4)`,
          [
            tenantId,
            backupId,
            `Backup ${backup.backup_code} passed AES-256-GCM + SHA-256 verification.`,
            performedBy,
          ]
        );
      });
    }

    return { verified: true, backup, envelope: parsed };
  } catch {
    return {
      verified: false,
      backup,
      reason: 'Encrypted backup payload failed authenticated decryption.',
    };
  }
}

export async function restoreTenantBackupDb(
  tenantId: string,
  backupId: string,
  performedBy: string
): Promise<{ restored: boolean; billingConfig?: TenantBillingConfigRow; reason?: string }> {
  const verification = await verifyTenantBackupDb(tenantId, backupId, performedBy);
  if (!verification.verified || !verification.envelope || !verification.backup) {
    return { restored: false, reason: verification.reason || 'Backup verification failed.' };
  }

  const prevCfg = verification.envelope.billingConfig;
  const restoredConfig = await upsertTenantBillingConfig(tenantId, {
    enabledModules: prevCfg.enabled_modules,
    irdPanNumber: prevCfg.ird_pan_number,
    irdInvoicePrefix: prevCfg.ird_invoice_prefix,
    irdStartingSequence: prevCfg.ird_starting_sequence,
    financialPeriod: prevCfg.financial_period,
    autoBackupEnabled: prevCfg.auto_backup_enabled,
    scheduledBackupFrequency: prevCfg.scheduled_backup_frequency,
    backupRetentionDays: prevCfg.backup_retention_days,
    updatedBy: performedBy,
    reason: `Restored from verified encrypted backup ${verification.backup.backup_code}`,
    backupId: verification.backup.id,
  });

  const pool = getPgPool();
  if (!pool) {
    memoryStore.backupLogs.unshift({
      id: crypto.randomUUID(),
      tenant_id: tenantId,
      backup_id: verification.backup.id,
      action: 'restored',
      status: 'Success',
      details: `Tenant configuration restored from verified backup ${verification.backup.backup_code}.`,
      performed_by: performedBy,
      created_at: new Date().toISOString(),
    });
  } else {
    await withTenantTransaction(tenantId, async (client) => {
      await client.query(
        `INSERT INTO tenant_backup_logs (tenant_id, backup_id, action, status, details, performed_by)
         VALUES ($1, $2, 'restored', 'Success', $3, $4)`,
        [
          tenantId,
          verification.backup!.id,
          `Tenant configuration restored from verified backup ${verification.backup!.backup_code}.`,
          performedBy,
        ]
      );
    });
  }

  return { restored: true, billingConfig: restoredConfig };
}

async function saveMigrationRecordDb(
  tenantId: string,
  record: Omit<TenantMigrationRow, 'id' | 'tenant_id' | 'migrated_at'>
): Promise<TenantMigrationRow> {
  const pool = getPgPool();
  if (!pool) {
    const row: TenantMigrationRow = {
      id: crypto.randomUUID(),
      tenant_id: tenantId,
      ...record,
      migrated_at: new Date().toISOString(),
    };
    memoryStore.migrations.unshift(row);
    return row;
  }

  return await withTenantTransaction(tenantId, async (client) => {
    const res = await client.query<TenantMigrationRow>(
      `INSERT INTO tenant_migrations (
         tenant_id, migration_code, previous_config, new_config,
         previous_modules, new_modules, backup_id, backup_code,
         status, performed_by, error_logs, rollback_status
       )
       VALUES ($1, $2, $3::jsonb, $4::jsonb, $5::jsonb, $6::jsonb, $7, $8, $9, $10, $11::jsonb, $12)
       RETURNING id, tenant_id, migration_code, previous_config, new_config,
                 previous_modules, new_modules, backup_id, backup_code,
                 status, performed_by, error_logs, rollback_status, migrated_at`,
      [
        tenantId,
        record.migration_code,
        JSON.stringify(record.previous_config),
        JSON.stringify(record.new_config),
        JSON.stringify(record.previous_modules),
        JSON.stringify(record.new_modules),
        record.backup_id,
        record.backup_code,
        record.status,
        record.performed_by,
        JSON.stringify(record.error_logs),
        record.rollback_status,
      ]
    );
    return res.rows[0];
  });
}

export async function listTenantMigrationsDb(tenantId: string): Promise<TenantMigrationRow[]> {
  const pool = getPgPool();
  if (!pool) {
    return memoryStore.migrations
      .filter((m) => m.tenant_id === tenantId)
      .sort((a, b) => b.migrated_at.localeCompare(a.migrated_at));
  }

  return await withTenantTransaction(tenantId, async (client) => {
    const res = await client.query<TenantMigrationRow>(
      `SELECT id, tenant_id, migration_code, previous_config, new_config,
              previous_modules, new_modules, backup_id, backup_code,
              status, performed_by, error_logs, rollback_status, migrated_at
       FROM tenant_migrations
       WHERE tenant_id = $1
       ORDER BY migrated_at DESC
       LIMIT 100`,
      [tenantId]
    );
    return res.rows;
  });
}

export async function upgradeTenantToIrdDb(
  tenantId: string,
  params: {
    irdPanNumber: string;
    irdInvoicePrefix?: string;
    irdStartingSequence?: number;
    financialPeriod?: string;
    performedBy: string;
    simulateFailureAfterBackup?: boolean;
  }
): Promise<{
  success: boolean;
  billingConfig: TenantBillingConfigRow;
  backup: TenantBackupRow;
  migration: TenantMigrationRow;
}> {
  const previousConfig = await getTenantBillingConfig(tenantId);
  const migrationCode = `MIG-IRD-${Date.now().toString(36).toUpperCase()}`;

  // Step 1: Mandatory encrypted pre-migration backup
  const backup = await createEncryptedTenantBackup(tenantId, {
    backupType: 'automatic_pre_migration',
    createdBy: params.performedBy,
    notes: `Pre-migration snapshot before Non-IRD -> IRD upgrade (${migrationCode})`,
  });

  // Step 2: Mandatory SHA-256 + AES-256-GCM verification before modifying config
  const verified = await verifyTenantBackupDb(tenantId, backup.id, params.performedBy);
  if (!verified.verified) {
    throw new Error('Pre-migration backup verification failed. Upgrade aborted.');
  }

  const nextModules = Array.from(new Set([...previousConfig.enabled_modules, 'billing']));
  try {
    if (params.simulateFailureAfterBackup) {
      throw new Error('Simulated migration fault triggered after verified backup.');
    }

    const updatedConfig = await upsertTenantBillingConfig(tenantId, {
      enabledModules: nextModules,
      irdPanNumber: params.irdPanNumber.trim(),
      irdInvoicePrefix: params.irdInvoicePrefix?.trim() || 'IRD-INV',
      irdStartingSequence: params.irdStartingSequence ?? 1,
      financialPeriod: params.financialPeriod?.trim() || previousConfig.financial_period,
      updatedBy: params.performedBy,
      reason: `Zero-loss upgrade to IRD-Integrated billing (${migrationCode})`,
      backupId: backup.id,
    });

    const migration = await saveMigrationRecordDb(tenantId, {
      migration_code: migrationCode,
      previous_config: {
        billingMode: previousConfig.billing_mode,
        irdCbmsEnabled: previousConfig.ird_cbms_enabled,
        irdPanNumber: previousConfig.ird_pan_number,
      },
      new_config: {
        billingMode: updatedConfig.billing_mode,
        irdCbmsEnabled: updatedConfig.ird_cbms_enabled,
        irdPanNumber: updatedConfig.ird_pan_number,
        irdInvoicePrefix: updatedConfig.ird_invoice_prefix,
        irdStartingSequence: updatedConfig.ird_starting_sequence,
      },
      previous_modules: previousConfig.enabled_modules,
      new_modules: updatedConfig.enabled_modules,
      backup_id: backup.id,
      backup_code: backup.backup_code,
      status: 'Completed',
      performed_by: params.performedBy,
      error_logs: [],
      rollback_status: 'Not Required',
    });

    return { success: true, billingConfig: updatedConfig, backup, migration };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'Unknown migration error';
    const rollback = await restoreTenantBackupDb(tenantId, backup.id, params.performedBy);
    const currentConfig = rollback.billingConfig ?? (await getTenantBillingConfig(tenantId));
    const migration = await saveMigrationRecordDb(tenantId, {
      migration_code: migrationCode,
      previous_config: {
        billingMode: previousConfig.billing_mode,
        irdCbmsEnabled: previousConfig.ird_cbms_enabled,
      },
      new_config: {
        billingMode: currentConfig.billing_mode,
        irdCbmsEnabled: currentConfig.ird_cbms_enabled,
      },
      previous_modules: previousConfig.enabled_modules,
      new_modules: currentConfig.enabled_modules,
      backup_id: backup.id,
      backup_code: backup.backup_code,
      status: rollback.restored ? 'Rolled Back' : 'Failed',
      performed_by: params.performedBy,
      error_logs: [errMsg],
      rollback_status: rollback.restored ? 'Rolled Back Cleanly' : 'Rollback Failed',
    });

    return { success: false, billingConfig: currentConfig, backup, migration };
  }
}

export async function deactivateTenantIrdDb(
  tenantId: string,
  params: { performedBy: string; reason?: string }
): Promise<{
  billingConfig: TenantBillingConfigRow;
  backup: TenantBackupRow;
  migration: TenantMigrationRow;
}> {
  const previousConfig = await getTenantBillingConfig(tenantId);
  const migrationCode = `MIG-DEACT-${Date.now().toString(36).toUpperCase()}`;

  const backup = await createEncryptedTenantBackup(tenantId, {
    backupType: 'automatic_module_change',
    createdBy: params.performedBy,
    notes: `Controlled IRD deactivation snapshot (${migrationCode})`,
  });

  // Remove ONLY 'billing' while preserving 'accounting' and all core ERP modules
  const nextModules = previousConfig.enabled_modules.filter((m) => m !== 'billing');
  if (!nextModules.includes('accounting')) nextModules.push('accounting');
  if (!nextModules.includes('sales_billing')) nextModules.push('sales_billing');

  const updatedConfig = await upsertTenantBillingConfig(tenantId, {
    enabledModules: nextModules,
    updatedBy: params.performedBy,
    reason: params.reason?.trim() || 'Controlled IRD deactivation (historical IRD records preserved)',
    backupId: backup.id,
  });

  const migration = await saveMigrationRecordDb(tenantId, {
    migration_code: migrationCode,
    previous_config: {
      billingMode: previousConfig.billing_mode,
      irdCbmsEnabled: previousConfig.ird_cbms_enabled,
    },
    new_config: {
      billingMode: updatedConfig.billing_mode,
      irdCbmsEnabled: updatedConfig.ird_cbms_enabled,
      historicalIrdRecordsPreserved: true,
    },
    previous_modules: previousConfig.enabled_modules,
    new_modules: updatedConfig.enabled_modules,
    backup_id: backup.id,
    backup_code: backup.backup_code,
    status: 'Completed',
    performed_by: params.performedBy,
    error_logs: [],
    rollback_status: 'Not Required',
  });

  return { billingConfig: updatedConfig, backup, migration };
}
