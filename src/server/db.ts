import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { Pool, type PoolClient } from 'pg';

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
        `SELECT id, tenant_id, invoice_number, customer_name, fiscal_year, status,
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
      status: payload.status,
      subtotal: payload.subtotal.toFixed(2),
      discount_amount: payload.discountAmount.toFixed(2),
      vat_amount: payload.vatAmount.toFixed(2),
      grand_total: payload.grandTotal.toFixed(2),
      balance_due: payload.balanceDue.toFixed(2),
      payment_method: payload.paymentMethod?.trim() || null,
      is_finalized: locked,
      is_locked: locked,
      ird_synced: payload.irdSynced,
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
           tenant_id, invoice_number, customer_name, fiscal_year, status,
           subtotal, discount_amount, vat_amount, grand_total, balance_due,
           payment_method, is_finalized, is_locked, ird_synced
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
         RETURNING id, tenant_id, invoice_number, customer_name, fiscal_year, status,
                   subtotal, discount_amount, vat_amount, grand_total, balance_due,
                   payment_method, is_finalized, is_locked, ird_synced, created_at, updated_at`,
        [
          tenantId,
          payload.invoiceNumber.trim(),
          payload.customerName.trim(),
          payload.fiscalYear.trim(),
          payload.status,
          payload.subtotal,
          payload.discountAmount,
          payload.vatAmount,
          payload.grandTotal,
          payload.balanceDue,
          payload.paymentMethod?.trim() || null,
          locked,
          locked,
          payload.irdSynced,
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
