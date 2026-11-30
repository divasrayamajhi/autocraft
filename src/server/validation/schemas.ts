import type { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import type {
  TenantCustomerRow,
  TenantIntegrationDto,
  TenantInventoryRow,
  TenantInvoiceRow,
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
