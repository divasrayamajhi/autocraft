-- ============================================================================
-- AutoCraft Pro Migration 002:
-- Tenant Modules, Shared Accounting Architecture, IRD Billing Configuration,
-- Encrypted Backup Vault, Restore Audit Trail & Zero-Loss Migration History
--
-- Non-destructive, idempotent SQL migration compatible with PostgreSQL 14+
-- (and structured for clean MS SQL Server equivalence).
-- Preserves all existing tenant rows, invoices, ledgers, and RLS policies.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Non-breaking source discriminator on invoices table so manual vs IRD
--    invoices are always distinguishable without altering historical records.
ALTER TABLE invoices
  ADD COLUMN IF NOT EXISTS document_source VARCHAR(30) NOT NULL DEFAULT 'ird_invoice';

ALTER TABLE invoices
  ADD COLUMN IF NOT EXISTS physical_invoice_number VARCHAR(80);

CREATE INDEX IF NOT EXISTS idx_invoices_tenant_source
  ON invoices(tenant_id, document_source);

-- 2. Tenant Billing & Module Entitlement Configuration (Non-IRD vs IRD-Integrated)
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

CREATE INDEX IF NOT EXISTS idx_tenant_billing_config_tenant_id
  ON tenant_billing_config(tenant_id);

-- 3. Encrypted Isolated Tenant Backups (Stored Encrypted + SHA-256 Verified)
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

CREATE INDEX IF NOT EXISTS idx_tenant_backups_tenant_created
  ON tenant_backups(tenant_id, created_at DESC);

-- 4. Tenant Backup & Restore Audit Logs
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

CREATE INDEX IF NOT EXISTS idx_tenant_backup_logs_tenant_created
  ON tenant_backup_logs(tenant_id, created_at DESC);

-- 5. Tenant Module Entitlement Change History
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

CREATE INDEX IF NOT EXISTS idx_tenant_module_history_tenant_created
  ON tenant_module_history(tenant_id, created_at DESC);

-- 6. Tenant Billing & IRD Migration History (With Rollback Tracking)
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

CREATE INDEX IF NOT EXISTS idx_tenant_migrations_tenant_date
  ON tenant_migrations(tenant_id, migrated_at DESC);

-- 7. Tenant Security, Voucher & Compliance Audit Logs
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

CREATE INDEX IF NOT EXISTS idx_tenant_audit_logs_tenant_created
  ON tenant_audit_logs(tenant_id, created_at DESC);

-- ============================================================================
-- 8. ROW-LEVEL SECURITY (RLS) ENFORCEMENT ON ALL NEW TENANT TABLES
-- ============================================================================
ALTER TABLE tenant_billing_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_backups ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_backup_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_module_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_migrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_audit_logs ENABLE ROW LEVEL SECURITY;

ALTER TABLE tenant_billing_config FORCE ROW LEVEL SECURITY;
ALTER TABLE tenant_backups FORCE ROW LEVEL SECURITY;
ALTER TABLE tenant_backup_logs FORCE ROW LEVEL SECURITY;
ALTER TABLE tenant_module_history FORCE ROW LEVEL SECURITY;
ALTER TABLE tenant_migrations FORCE ROW LEVEL SECURITY;
ALTER TABLE tenant_audit_logs FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_policy ON tenant_billing_config;
CREATE POLICY tenant_isolation_policy ON tenant_billing_config
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

DROP POLICY IF EXISTS tenant_isolation_policy ON tenant_backups;
CREATE POLICY tenant_isolation_policy ON tenant_backups
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

DROP POLICY IF EXISTS tenant_isolation_policy ON tenant_backup_logs;
CREATE POLICY tenant_isolation_policy ON tenant_backup_logs
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

DROP POLICY IF EXISTS tenant_isolation_policy ON tenant_module_history;
CREATE POLICY tenant_isolation_policy ON tenant_module_history
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

DROP POLICY IF EXISTS tenant_isolation_policy ON tenant_migrations;
CREATE POLICY tenant_isolation_policy ON tenant_migrations
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

DROP POLICY IF EXISTS tenant_isolation_policy ON tenant_audit_logs;
CREATE POLICY tenant_isolation_policy ON tenant_audit_logs
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);
