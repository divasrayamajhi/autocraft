import type { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import type {
  TenantAuditLogRow,
  TenantBackupRow,
  TenantBillingConfigRow,
  TenantCustomerRow,
  TenantIntegrationDto,
  TenantInventoryRow,
  TenantInvoiceRow,
  TenantMigrationRow,
  TenantRow,
  TenantUserRow,
} from '../db.ts';

// ============================================================================
// 1. STRICT INGRESS SCHEMAS (.strict() rejects mass-assignment / unexpected keys)
// ============================================================================

const SUBDOMAIN_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const RESERVED_SUBDOMAINS = new Set(['www', 'api', 'admin', 'app', 'auth', 'mail', 'static']);

export const uuidParamSchema = z.string().uuid('Invalid UUID format.');
export const providerParamSchema = z
  .string()
  .regex(/^[a-z0-9_-]{2,64}$/i, 'Invalid integration provider name.');

export const registerTenantSchema = z
  .object({
    subdomain: z
      .string()
      .trim()
      .toLowerCase()
      .min(2, 'Subdomain must be at least 2 characters.')
      .max(63, 'Subdomain must be at most 63 characters.')
      .regex(SUBDOMAIN_PATTERN, 'Subdomain must use lowercase letters, digits, or internal hyphens.')
      .refine((v) => !RESERVED_SUBDOMAINS.has(v), 'This subdomain is reserved.'),
    companyName: z
      .string()
      .trim()
      .min(2, 'Company name must be at least 2 characters.')
      .max(255, 'Company name must be at most 255 characters.'),
    email: z.string().trim().email('Valid email required.').max(254).optional(),
  })
  .strict();

const vehicleDetailItemSchema = z
  .object({
    registrationNumber: z.string().trim().min(1).max(60).optional(),
    make: z.string().trim().max(100).optional(),
    model: z.string().trim().max(100).optional(),
    year: z.number().int().min(1950).max(2100).optional(),
    vin: z.string().trim().max(64).optional(),
  })
  .strict();

export const createCustomerSchema = z
  .object({
    fullName: z.string().trim().min(1, 'Customer full name is required.').max(255),
    phone: z.string().trim().max(50).optional(),
    email: z.string().trim().email('Invalid email address.').max(255).optional().or(z.literal('')),
    panVatNumber: z.string().trim().max(40).optional(),
    vehicleDetails: z.array(vehicleDetailItemSchema).max(25).optional().default([]),
  })
  .strict();

export const updateCustomerSchema = createCustomerSchema;

export const upsertInventorySchema = z
  .object({
    sku: z.string().trim().min(1, 'SKU is required.').max(100),
    itemName: z.string().trim().min(1, 'Item name is required.').max(255),
    stockQty: z.coerce.number().int().min(0).max(1_000_000),
    unitPrice: z.coerce.number().min(0).max(100_000_000),
    supplierName: z.string().trim().max(255).optional(),
  })
  .strict();

export const upsertIntegrationSchema = z
  .object({
    credentials: z.union([
      z.string().min(1).max(8192),
      z.record(z.string().max(100), z.union([z.string().max(2048), z.number(), z.boolean()])),
    ]),
    isActive: z.boolean().optional().default(true),
  })
  .strict();

export const createInvoiceSchema = z
  .object({
    invoiceNumber: z.string().trim().min(1).max(80),
    customerName: z.string().trim().min(1).max(255),
    fiscalYear: z.string().trim().min(4).max(30).optional().default('2081/82'),
    documentSource: z.enum(['manual_invoice', 'ird_invoice']).optional().default('ird_invoice'),
    physicalInvoiceNumber: z.string().trim().max(80).optional(),
    subtotal: z.coerce.number().min(0).max(100_000_000),
    discountAmount: z.coerce.number().min(0).max(100_000_000).optional().default(0),
    vatAmount: z.coerce.number().min(0).max(100_000_000),
    grandTotal: z.coerce.number().min(0).max(100_000_000),
    balanceDue: z.coerce.number().min(0).max(100_000_000),
    paymentMethod: z.string().trim().max(60).optional(),
    status: z.enum(['Unpaid', 'Partially Paid', 'Paid', 'Finalized']).optional().default('Unpaid'),
    isFinalized: z.boolean().optional().default(false),
    irdSynced: z.boolean().optional().default(false),
  })
  .strict();

export const updateInvoiceSchema = z
  .object({
    status: z.enum(['Unpaid', 'Partially Paid', 'Paid', 'Finalized', 'Voided']).optional(),
    discountAmount: z.coerce.number().min(0).max(100_000_000).optional(),
    vatAmount: z.coerce.number().min(0).max(100_000_000).optional(),
    grandTotal: z.coerce.number().min(0).max(100_000_000).optional(),
    balanceDue: z.coerce.number().min(0).max(100_000_000).optional(),
    paymentMethod: z.string().trim().max(60).optional(),
    isFinalized: z.boolean().optional(),
    irdSynced: z.boolean().optional(),
  })
  .strict();

export const seedTenantSchema = z
  .object({
    customers: z.array(createCustomerSchema).max(200).optional().default([]),
    inventory: z.array(upsertInventorySchema).max(200).optional().default([]),
  })
  .strict();

export const paginationQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).max(10_000).optional().default(1),
    limit: z.coerce.number().int().min(1).max(100).optional().default(25),
    search: z.string().trim().max(120).optional().default(''),
  })
  .strict();

export const paymentWebhookPayloadSchema = z
  .object({
    transactionId: z.string().trim().min(3).max(128),
    tenantSubdomain: z
      .string()
      .trim()
      .toLowerCase()
      .min(2)
      .max(63)
      .regex(SUBDOMAIN_PATTERN),
    invoiceNumber: z.string().trim().min(1).max(80).optional(),
    amountNpr: z.coerce.number().positive().max(100_000_000),
    status: z.enum(['COMPLETE', 'COMPLETED', 'SUCCESS', 'FAILED', 'PENDING']),
    timestamp: z.union([z.string().max(64), z.number()]).optional(),
  })
  .strict();

const VALID_MODULE_KEY = z.enum([
  'jobcards',
  'customers',
  'inventory',
  'warranty',
  'sales_billing',
  'accounting',
  'security_audit_vat',
  'trade_reports',
  'analytics',
  'billing',
]);

export const updateBillingConfigSchema = z
  .object({
    enabledModules: z.array(VALID_MODULE_KEY).min(1).max(10).optional(),
    irdPanNumber: z.string().trim().max(40).nullable().optional(),
    irdInvoicePrefix: z.string().trim().min(1).max(30).optional(),
    irdStartingSequence: z.coerce.number().int().min(1).max(10_000_000).optional(),
    financialPeriod: z.string().trim().min(4).max(30).optional(),
    autoBackupEnabled: z.boolean().optional(),
    scheduledBackupFrequency: z.enum(['hourly', 'daily', 'weekly']).optional(),
    backupRetentionDays: z.coerce.number().int().min(7).max(3650).optional(),
    reason: z.string().trim().max(300).optional(),
  })
  .strict();

export const createBackupSchema = z
  .object({
    backupType: z
      .enum(['automatic_pre_migration', 'automatic_module_change', 'scheduled', 'manual'])
      .optional()
      .default('manual'),
    notes: z.string().trim().max(500).optional(),
  })
  .strict();

export const restoreBackupSchema = z
  .object({
    confirmPhrase: z.literal('RESTORE'),
  })
  .strict();

export const upgradeToIrdSchema = z
  .object({
    irdPanNumber: z
      .string()
      .trim()
      .regex(/^\d{9}$/, 'Nepal PAN/VAT number must be exactly 9 digits.'),
    irdInvoicePrefix: z.string().trim().min(1).max(30).optional().default('IRD-INV'),
    irdStartingSequence: z.coerce.number().int().min(1).max(10_000_000).optional().default(1),
    financialPeriod: z.string().trim().min(4).max(30).optional().default('2081/82'),
    simulateFailureAfterBackup: z.boolean().optional().default(false),
  })
  .strict();

export const deactivateIrdSchema = z
  .object({
    reason: z.string().trim().max(400).optional(),
  })
  .strict();

// ============================================================================
// 2. EXPRESS STRICT VALIDATION MIDDLEWARE
// ============================================================================

export function validateStrictBody<T extends z.ZodTypeAny>(schema: T) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      const issues = parsed.error.issues.map((issue) => ({
        path: issue.path.join('.') || 'body',
        code: issue.code,
        message: issue.message,
      }));
      res.status(400).json({
        error: 'Validation failed: request payload rejected by strict schema firewall.',
        issues,
      });
      return;
    }
    req.body = parsed.data;
    next();
  };
}

// ============================================================================
// 3. EXPLICIT OUTBOUND DTO SERIALIZERS (Egress Field Stripping)
// Prevents accidental leakage of internal DB columns, secrets, or audit fields
// ============================================================================

export function toTenantDto(row: TenantRow) {
  return {
    id: row.id,
    subdomain: row.subdomain,
    companyName: row.company_name,
    createdAt: row.created_at,
  };
}

export function toUserDto(row: TenantUserRow) {
  return {
    id: row.id,
    email: row.email,
    role: row.role,
  };
}

export function toCustomerDto(row: TenantCustomerRow) {
  return {
    id: row.id,
    fullName: row.full_name,
    phone: row.phone,
    email: row.email,
    vehicleDetails: row.vehicle_details,
    createdAt: row.created_at,
  };
}

export function toInventoryDto(row: TenantInventoryRow) {
  return {
    id: row.id,
    sku: row.sku,
    itemName: row.item_name,
    stockQty: row.stock_qty,
    unitPrice: Number(row.unit_price),
    createdAt: row.created_at,
  };
}

export function toIntegrationDto(row: TenantIntegrationDto) {
  return {
    id: row.id,
    provider: row.provider,
    isActive: row.isActive,
    hasCredentials: row.hasCredentials,
    createdAt: row.createdAt,
  };
}

export function toInvoiceDto(row: TenantInvoiceRow) {
  return {
    id: row.id,
    invoiceNumber: row.invoice_number,
    customerName: row.customer_name,
    fiscalYear: row.fiscal_year,
    documentSource: row.document_source || 'ird_invoice',
    physicalInvoiceNumber: row.physical_invoice_number ?? null,
    status: row.status,
    subtotal: Number(row.subtotal),
    discountAmount: Number(row.discount_amount),
    vatAmount: Number(row.vat_amount),
    grandTotal: Number(row.grand_total),
    balanceDue: Number(row.balance_due),
    paymentMethod: row.payment_method,
    isFinalized: row.is_finalized,
    isLocked: row.is_locked,
    irdSynced: row.ird_synced,
    createdAt: row.created_at,
  };
}

export function toBillingConfigDto(row: TenantBillingConfigRow) {
  return {
    id: row.id,
    billingMode: row.billing_mode,
    enabledModules: row.enabled_modules,
    irdCbmsEnabled: row.ird_cbms_enabled,
    irdPanNumber: row.ird_pan_number,
    irdInvoicePrefix: row.ird_invoice_prefix,
    irdStartingSequence: row.ird_starting_sequence,
    financialPeriod: row.financial_period,
    autoBackupEnabled: row.auto_backup_enabled,
    scheduledBackupFrequency: row.scheduled_backup_frequency,
    backupRetentionDays: row.backup_retention_days,
    updatedBy: row.updated_by,
    updatedAt: row.updated_at,
  };
}

/** Strips encrypted_payload so raw ciphertext is never exposed on list/status DTOs. */
export function toBackupDto(row: TenantBackupRow) {
  return {
    id: row.id,
    backupCode: row.backup_code,
    backupType: row.backup_type,
    encryptionAlgorithm: row.encryption_algorithm,
    checksumSha256: row.checksum_sha256,
    sizeBytes: Number(row.size_bytes),
    recordCounts: row.record_counts,
    status: row.status,
    verificationStatus: row.verification_status,
    restoreAvailable: row.restore_available,
    retentionUntil: row.retention_until,
    createdBy: row.created_by,
    notes: row.notes,
    createdAt: row.created_at,
  };
}

export function toMigrationDto(row: TenantMigrationRow) {
  return {
    id: row.id,
    migrationCode: row.migration_code,
    previousConfig: row.previous_config,
    newConfig: row.new_config,
    previousModules: row.previous_modules,
    newModules: row.new_modules,
    backupId: row.backup_id,
    backupCode: row.backup_code,
    status: row.status,
    performedBy: row.performed_by,
    errorLogs: row.error_logs,
    rollbackStatus: row.rollback_status,
    migratedAt: row.migrated_at,
  };
}

export function toAuditLogDto(row: TenantAuditLogRow) {
  return {
    id: row.id,
    category: row.category,
    action: row.action,
    entityType: row.entity_type,
    entityId: row.entity_id,
    actorEmail: row.actor_email,
    metadata: row.metadata,
    createdAt: row.created_at,
  };
}
