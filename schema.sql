-- ============================================================================
-- AutoCraft Pro — Multi-Tenant SaaS PostgreSQL Schema (Google Cloud SQL)
-- Defense-in-Depth Database Firewall:
--   1. Strict tenant_id isolation & composite indexes on every tenant table
--   2. PostgreSQL Row-Level Security (ENABLE + FORCE ROW LEVEL SECURITY)
--   3. Session-based isolation policies via current_setting('app.current_tenant_id', true)
--   4. Immutable IRD Audit Lock trigger blocking UPDATE/DELETE on finalized VAT invoices
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ============================================================================
-- 1. GLOBAL TENANT REGISTRY (Subdomain -> Tenant UUID)
-- ============================================================================
CREATE TABLE IF NOT EXISTS tenants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  subdomain VARCHAR(63) UNIQUE NOT NULL,
  company_name VARCHAR(255) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT tenants_subdomain_format_chk CHECK (subdomain ~ '^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$')
);

CREATE INDEX IF NOT EXISTS idx_tenants_subdomain ON tenants (subdomain);

-- ============================================================================
-- 2. TENANT-SCOPED TABLES
-- ============================================================================

-- 2.1 Users (Tenant-scoped Staff & Owners linked to verified Firebase Auth UID)
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  firebase_uid VARCHAR(128) NOT NULL,
  email VARCHAR(255) NOT NULL,
  role VARCHAR(50) NOT NULL DEFAULT 'admin',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT users_tenant_email_unique UNIQUE (tenant_id, email)
);

CREATE INDEX IF NOT EXISTS idx_users_tenant_id ON users (tenant_id);
CREATE INDEX IF NOT EXISTS idx_users_tenant_firebase_uid ON users (tenant_id, firebase_uid);

-- 2.2 Customers (Indexed for 5,000+ records per tenant)
CREATE TABLE IF NOT EXISTS customers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  full_name VARCHAR(255) NOT NULL,
  phone VARCHAR(50),
  email VARCHAR(255),
  pan_vat_number VARCHAR(40),
  vehicle_details JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_customers_tenant_id ON customers (tenant_id);
CREATE INDEX IF NOT EXISTS idx_customers_tenant_phone ON customers (tenant_id, phone);
CREATE INDEX IF NOT EXISTS idx_customers_tenant_created_at ON customers (tenant_id, created_at DESC);

-- 2.3 Vehicles (Dedicated tenant-scoped vehicle registry)
CREATE TABLE IF NOT EXISTS vehicles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  customer_id UUID REFERENCES customers(id) ON DELETE SET NULL,
  registration_number VARCHAR(60) NOT NULL,
  make VARCHAR(100) NOT NULL,
  model VARCHAR(100) NOT NULL,
  vin VARCHAR(64),
  odometer_km INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT vehicles_tenant_reg_unique UNIQUE (tenant_id, registration_number)
);

CREATE INDEX IF NOT EXISTS idx_vehicles_tenant_id ON vehicles (tenant_id);
CREATE INDEX IF NOT EXISTS idx_vehicles_tenant_customer ON vehicles (tenant_id, customer_id);

-- 2.4 Job Cards (Service Floor Workflow)
CREATE TABLE IF NOT EXISTS job_cards (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  job_card_number VARCHAR(80) NOT NULL,
  customer_id UUID REFERENCES customers(id) ON DELETE SET NULL,
  vehicle_id UUID REFERENCES vehicles(id) ON DELETE SET NULL,
  status VARCHAR(60) NOT NULL DEFAULT 'Intake',
  is_closed BOOLEAN NOT NULL DEFAULT FALSE,
  grand_total NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT job_cards_tenant_number_unique UNIQUE (tenant_id, job_card_number)
);

CREATE INDEX IF NOT EXISTS idx_job_cards_tenant_id ON job_cards (tenant_id);
CREATE INDEX IF NOT EXISTS idx_job_cards_tenant_status ON job_cards (tenant_id, status);

-- 2.5 Invoices (Nepal IRD 13% VAT Invoices — protected by Immutable IRD Audit Lock Trigger)
CREATE TABLE IF NOT EXISTS invoices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  invoice_number VARCHAR(80) NOT NULL,
  job_card_id UUID REFERENCES job_cards(id) ON DELETE SET NULL,
  customer_id UUID REFERENCES customers(id) ON DELETE SET NULL,
  customer_name VARCHAR(255) NOT NULL,
  fiscal_year VARCHAR(30) NOT NULL DEFAULT '2081/82',
  status VARCHAR(40) NOT NULL DEFAULT 'Unpaid',
  subtotal NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
  discount_amount NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
  vat_amount NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
  grand_total NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
  balance_due NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
  payment_method VARCHAR(60),
  is_finalized BOOLEAN NOT NULL DEFAULT FALSE,
  is_locked BOOLEAN NOT NULL DEFAULT FALSE,
  ird_synced BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT invoices_tenant_number_unique UNIQUE (tenant_id, invoice_number),
  CONSTRAINT invoices_status_chk CHECK (status IN ('Unpaid', 'Partially Paid', 'Paid', 'Finalized', 'Voided'))
);

CREATE INDEX IF NOT EXISTS idx_invoices_tenant_id ON invoices (tenant_id);
CREATE INDEX IF NOT EXISTS idx_invoices_tenant_status ON invoices (tenant_id, status);

-- 2.6 Parts Inventory (Spare Parts Master per tenant)
CREATE TABLE IF NOT EXISTS parts_inventory (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  sku VARCHAR(100) NOT NULL,
  item_name VARCHAR(255) NOT NULL,
  stock_qty INT NOT NULL DEFAULT 0,
  unit_price NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
  supplier_name VARCHAR(255),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT parts_inventory_tenant_sku_unique UNIQUE (tenant_id, sku)
);

CREATE INDEX IF NOT EXISTS idx_parts_inventory_tenant_id ON parts_inventory (tenant_id);
CREATE INDEX IF NOT EXISTS idx_parts_inventory_tenant_item_name ON parts_inventory (tenant_id, item_name);

-- 2.7 Legacy-compatible Inventory table (kept in sync with parts_inventory & RLS-locked)
CREATE TABLE IF NOT EXISTS inventory (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  sku VARCHAR(100) NOT NULL,
  item_name VARCHAR(255) NOT NULL,
  stock_qty INT NOT NULL DEFAULT 0,
  unit_price NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT inventory_tenant_sku_unique UNIQUE (tenant_id, sku)
);

CREATE INDEX IF NOT EXISTS idx_inventory_tenant_id ON inventory (tenant_id);
CREATE INDEX IF NOT EXISTS idx_inventory_tenant_item_name ON inventory (tenant_id, item_name);

-- 2.8 Tenant Integrations (AES-256-GCM Encrypted per-tenant API credentials)
CREATE TABLE IF NOT EXISTS tenant_integrations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  provider VARCHAR(100) NOT NULL,
  encrypted_credentials TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT tenant_integrations_tenant_provider_unique UNIQUE (tenant_id, provider)
);

CREATE INDEX IF NOT EXISTS idx_tenant_integrations_tenant_id ON tenant_integrations (tenant_id);

-- 2.9 Payment Gateway Webhook Audit & Idempotency Log
CREATE TABLE IF NOT EXISTS payment_webhook_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  provider VARCHAR(40) NOT NULL,
  external_tx_id VARCHAR(128) NOT NULL,
  amount_npr NUMERIC(12, 2) NOT NULL,
  source_ip VARCHAR(64) NOT NULL,
  signature_verified BOOLEAN NOT NULL DEFAULT TRUE,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT payment_webhook_provider_tx_unique UNIQUE (provider, external_tx_id)
);

CREATE INDEX IF NOT EXISTS idx_payment_webhooks_tenant_id ON payment_webhook_events (tenant_id);

-- ============================================================================
-- 3. DATABASE-LEVEL FIREWALL: POSTGRESQL ROW-LEVEL SECURITY (RLS) + FORCE RLS
-- Every query MUST execute inside a transaction after:
--   SELECT set_config('app.current_tenant_id', '<tenant_uuid>', true);
-- If app.current_tenant_id is unset or empty, NULLIF(..., '') returns NULL
-- so (tenant_id = NULL) evaluates to FALSE (fail-closed zero-leakage guarantee).
-- ============================================================================

ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE users FORCE ROW LEVEL SECURITY;

ALTER TABLE customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE customers FORCE ROW LEVEL SECURITY;

ALTER TABLE vehicles ENABLE ROW LEVEL SECURITY;
ALTER TABLE vehicles FORCE ROW LEVEL SECURITY;

ALTER TABLE job_cards ENABLE ROW LEVEL SECURITY;
ALTER TABLE job_cards FORCE ROW LEVEL SECURITY;

ALTER TABLE invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoices FORCE ROW LEVEL SECURITY;

ALTER TABLE parts_inventory ENABLE ROW LEVEL SECURITY;
ALTER TABLE parts_inventory FORCE ROW LEVEL SECURITY;

ALTER TABLE inventory ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory FORCE ROW LEVEL SECURITY;

ALTER TABLE tenant_integrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_integrations FORCE ROW LEVEL SECURITY;

ALTER TABLE payment_webhook_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_webhook_events FORCE ROW LEVEL SECURITY;

DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'users',
    'customers',
    'vehicles',
    'job_cards',
    'invoices',
    'parts_inventory',
    'inventory',
    'tenant_integrations',
    'payment_webhook_events'
  ]
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_policy ON %I;', tbl);
    EXECUTE format(
      'CREATE POLICY tenant_isolation_policy ON %I
         USING (tenant_id = NULLIF(current_setting(''app.current_tenant_id'', true), '''')::uuid)
         WITH CHECK (tenant_id = NULLIF(current_setting(''app.current_tenant_id'', true), '''')::uuid);',
      tbl
    );
  END LOOP;
END
$$;

-- ============================================================================
-- 4. IMMUTABLE IRD AUDIT LOCK (DATABASE TRIGGER ON invoices)
-- Statutory Nepal IRD compliance: blocks ANY UPDATE or DELETE once a VAT
-- invoice is finalized or paid — even for database admins / table owners.
-- ============================================================================

CREATE OR REPLACE FUNCTION enforce_immutable_ird_invoice()
RETURNS TRIGGER AS $$
BEGIN
  IF OLD.is_finalized = TRUE OR OLD.is_locked = TRUE OR OLD.status IN ('Paid', 'Finalized') THEN
    RAISE EXCEPTION 'IRD_AUDIT_LOCK: Finalized VAT invoice "%" is immutable and cannot be altered or deleted.', OLD.invoice_number
      USING ERRCODE = '42501';
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;

  -- Prevent tampering with immutable identity & creation columns on draft/unpaid invoices
  IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id OR NEW.invoice_number IS DISTINCT FROM OLD.invoice_number THEN
    RAISE EXCEPTION 'IRD_AUDIT_LOCK: Invoice tenant_id and invoice_number are immutable once issued.'
      USING ERRCODE = '42501';
  END IF;

  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_invoices_immutable_ird_lock ON invoices;
CREATE TRIGGER trg_invoices_immutable_ird_lock
  BEFORE UPDATE OR DELETE ON invoices
  FOR EACH ROW
  EXECUTE FUNCTION enforce_immutable_ird_invoice();

-- ============================================================================
-- 5. TENANT BILLING CONFIG, ENCRYPTED BACKUPS, MODULE HISTORY & MIGRATIONS
-- ============================================================================

ALTER TABLE invoices
  ADD COLUMN IF NOT EXISTS document_source VARCHAR(30) NOT NULL DEFAULT 'ird_invoice';

ALTER TABLE invoices
  ADD COLUMN IF NOT EXISTS physical_invoice_number VARCHAR(80);

CREATE TABLE IF NOT EXISTS tenant_billing_config (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL UNIQUE REFERENCES tenants(id) ON DELETE CASCADE,
  billing_mode VARCHAR(30) NOT NULL DEFAULT 'non_ird'
    CHECK (billing_mode IN ('non_ird', 'ird_integrated')),
  enabled_modules JSONB NOT NULL DEFAULT '["jobcards","customers","inventory","warranty","sales_billing","accounting","security_audit_vat","trade_reports","analytics"]'::jsonb,
  ird_cbms_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  ird_pan_number VARCHAR(40),
  ird_invoice_prefix VARCHAR(30) DEFAULT 'IRD-INV',
  ird_starting_sequence INTEGER NOT NULL DEFAULT 1,
  financial_period VARCHAR(30) NOT NULL DEFAULT '2081/82',
  auto_backup_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  scheduled_backup_frequency VARCHAR(20) NOT NULL DEFAULT 'daily',
  backup_retention_days INTEGER NOT NULL DEFAULT 90,
  updated_by VARCHAR(255),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS tenant_backups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  backup_code VARCHAR(80) NOT NULL,
  backup_type VARCHAR(40) NOT NULL
    CHECK (backup_type IN ('automatic_pre_migration', 'automatic_module_change', 'scheduled', 'manual')),
  encrypted_payload TEXT NOT NULL,
  encryption_algorithm VARCHAR(40) NOT NULL DEFAULT 'AES-256-GCM',
  checksum_sha256 VARCHAR(64) NOT NULL,
  size_bytes BIGINT NOT NULL DEFAULT 0,
  record_counts JSONB NOT NULL DEFAULT '{}'::jsonb,
  status VARCHAR(20) NOT NULL DEFAULT 'Completed'
    CHECK (status IN ('Completed', 'Failed', 'Restoring')),
  verification_status VARCHAR(20) NOT NULL DEFAULT 'Verified'
    CHECK (verification_status IN ('Verified', 'Failed', 'Pending')),
  restore_available BOOLEAN NOT NULL DEFAULT TRUE,
  retention_until TIMESTAMPTZ,
  created_by VARCHAR(255) NOT NULL DEFAULT 'system',
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, backup_code)
);

CREATE TABLE IF NOT EXISTS tenant_backup_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  backup_id UUID REFERENCES tenant_backups(id) ON DELETE SET NULL,
  action VARCHAR(40) NOT NULL
    CHECK (action IN ('created', 'verified', 'verification_failed', 'restored', 'restore_failed', 'downloaded', 'retention_pruned')),
  status VARCHAR(20) NOT NULL DEFAULT 'Success'
    CHECK (status IN ('Success', 'Failed')),
  details TEXT,
  performed_by VARCHAR(255) NOT NULL DEFAULT 'system',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS tenant_module_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  previous_modules JSONB NOT NULL DEFAULT '[]'::jsonb,
  new_modules JSONB NOT NULL DEFAULT '[]'::jsonb,
  billing_mode_before VARCHAR(30) NOT NULL DEFAULT 'non_ird',
  billing_mode_after VARCHAR(30) NOT NULL DEFAULT 'non_ird',
  backup_id UUID REFERENCES tenant_backups(id) ON DELETE SET NULL,
  changed_by VARCHAR(255) NOT NULL DEFAULT 'system',
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS tenant_migrations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  migration_code VARCHAR(80) NOT NULL,
  previous_config JSONB NOT NULL DEFAULT '{}'::jsonb,
  new_config JSONB NOT NULL DEFAULT '{}'::jsonb,
  previous_modules JSONB NOT NULL DEFAULT '[]'::jsonb,
  new_modules JSONB NOT NULL DEFAULT '[]'::jsonb,
  backup_id UUID REFERENCES tenant_backups(id) ON DELETE SET NULL,
  backup_code VARCHAR(80),
  status VARCHAR(30) NOT NULL DEFAULT 'Completed'
    CHECK (status IN ('Completed', 'Failed', 'Rolled Back')),
  performed_by VARCHAR(255) NOT NULL DEFAULT 'system',
  error_logs JSONB NOT NULL DEFAULT '[]'::jsonb,
  rollback_status VARCHAR(40) NOT NULL DEFAULT 'Not Required'
    CHECK (rollback_status IN ('Not Required', 'Rolled Back Cleanly', 'Rollback Failed')),
  migrated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, migration_code)
);

CREATE TABLE IF NOT EXISTS tenant_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  category VARCHAR(40) NOT NULL DEFAULT 'system',
  action VARCHAR(120) NOT NULL,
  entity_type VARCHAR(60) NOT NULL,
  entity_id VARCHAR(120),
  actor_email VARCHAR(255) NOT NULL DEFAULT 'system',
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'tenant_billing_config',
    'tenant_backups',
    'tenant_backup_logs',
    'tenant_module_history',
    'tenant_migrations',
    'tenant_audit_logs'
  ]
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_policy ON %I;', tbl);
    EXECUTE format(
      'CREATE POLICY tenant_isolation_policy ON %I
         USING (tenant_id = NULLIF(current_setting(''app.current_tenant_id'', true), '''')::uuid)
         WITH CHECK (tenant_id = NULLIF(current_setting(''app.current_tenant_id'', true), '''')::uuid);',
      tbl
    );
  END LOOP;
END
$$;

-- ============================================================================
-- 6. SEED DEFAULT TENANT ('lavish' -> 'Lavish Mobility') IF EMPTY
-- ============================================================================
INSERT INTO tenants (subdomain, company_name)
SELECT 'lavish', 'Lavish Mobility'
WHERE NOT EXISTS (SELECT 1 FROM tenants);
