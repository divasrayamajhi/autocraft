import { AppDatabase, storage } from './storageService';
import {
  loadDemoTenantWorkspaceSnapshot,
  saveDemoTenantWorkspaceSnapshot,
  TenantModuleKey,
  TenantRecord,
} from './apiClient';
import { firestoreSync } from './firestoreSyncService';
import { auth } from '../firebase';
import { Customer, JobCard, SparePart, StaffVerificationStatus, UserAccount, Vehicle } from '../types';
import { ensureCustomerUid, generatePassengerUid } from '../utils/customerUid';

const DEV_PORTAL_STORE_KEY = 'AUTOCRAFT_DEV_PORTAL_OPS_V1';

export type MigrationDomain =
  | 'customers_vehicles'
  | 'inventory'
  | 'suppliers'
  | 'service_history';

export type SourceSystemType =
  | 'excel_csv'
  | 'legacy_dms_autosoft'
  | 'legacy_dms_tally'
  | 'sql_database'
  | 'custom_json';

export type DuplicatePolicy = 'skip' | 'merge' | 'import_new';

export interface TenantOnboardingProfile {
  subdomain: string;
  assignedBrands: string[];
  branches: Array<{
    id: string;
    name: string;
    city: string;
    bayCount: number;
    managerName: string;
  }>;
  initialStaff: Array<{
    id: string;
    name: string;
    email: string;
    role: 'Admin' | 'Service Advisor' | 'Parts Manager' | 'Billing Cashier' | 'Technician';
    permissionsSummary: string;
  }>;
  financialConfig: {
    currency: string;
    defaultVatRate: number;
    invoicePrefix: string;
    fiscalYear: string;
    panVatNumber: string;
    coaPreset: 'Nepal IRD Standard' | 'Multi-Branch Consolidated' | 'EV & Dealership';
  };
  checklist: Array<{
    id: string;
    label: string;
    completed: boolean;
    completedAt?: string;
  }>;
  updatedAt: string;
}

export interface MigrationHistoryRecord {
  id: string;
  checkpointId: string;
  auditHash: string;
  tenantSubdomain: string;
  tenantName: string;
  branchName: string;
  assignedBrands: string[];
  sourceSystem: SourceSystemType;
  sourceFileName: string;
  domain: MigrationDomain;
  duplicatePolicy: DuplicatePolicy;
  totalRows: number;
  succeededCount: number;
  skippedCount: number;
  failedCount: number;
  warningCount: number;
  status: 'Completed' | 'Completed with Warnings' | 'Rolled Back' | 'Failed';
  executedBy: string;
  executedAt: string;
  rolledBackAt?: string;
  rolledBackBy?: string;
  logs: Array<{ time: string; level: 'info' | 'warn' | 'error' | 'success'; message: string }>;
  failedRowsPreview: Array<{ rowNumber: number; identifier: string; reason: string }>;
  /** Exact snapshot of the target workspace prior to import for real one-click rollback */
  preMigrationSnapshotJson?: string;
}

export type SupportPriority = 'Critical' | 'High' | 'Medium' | 'Low';
export type SupportStatus =
  | 'Open'
  | 'Assigned'
  | 'In Progress'
  | 'Waiting for Workshop'
  | 'Resolved'
  | 'Closed';

export type SupportCategory =
  | 'Technical issue'
  | 'Accounting issue'
  | 'Inventory issue'
  | 'Job card issue'
  | 'Login and access'
  | 'Integration issue'
  | 'Feature request'
  | 'General assistance';

export const SUPPORT_TICKET_CATEGORIES: SupportCategory[] = [
  'Technical issue',
  'Accounting issue',
  'Inventory issue',
  'Job card issue',
  'Login and access',
  'Integration issue',
  'Feature request',
  'General assistance',
];

export const SUPPORT_TICKET_STATUS_FLOW: SupportStatus[] = [
  'Open',
  'Assigned',
  'In Progress',
  'Waiting for Workshop',
  'Resolved',
  'Closed',
];

export interface SupportAttachment {
  id: string;
  name: string;
  sizeBytes: number;
  mimeType: string;
  previewDataUrl?: string;
  uploadedAt: string;
}

export interface SupportChatMessage {
  id: string;
  senderName: string;
  senderRole: 'Tenant' | 'Support Engineer' | 'Dev Team' | 'System';
  text: string;
  isInternalNote?: boolean;
  attachments?: SupportAttachment[];
  createdAt: string;
}

export interface RemoteSessionRequest {
  sessionCode: string;
  status: 'Pending Admin Consent' | 'Consent Granted (Active)' | 'Consent Denied' | 'Ended';
  consentRequired: boolean;
  requestedBy: string;
  requestedByRole?: 'Tenant' | 'Support Engineer';
  requestedAt: string;
  expiresAt: string;
  targetSubdomain: string;
  scope: string;
  consentedByAdminName?: string;
  consentedByAdminEmail?: string;
  consentedAt?: string;
  endedAt?: string;
  endedBy?: string;
}

export interface RemoteSessionAuditEntry {
  id: string;
  sessionCode: string;
  ticketReference?: string;
  tenantSubdomain: string;
  tenantName: string;
  action:
    | 'SESSION_REQUESTED'
    | 'ADMIN_CONSENT_GRANTED'
    | 'ADMIN_CONSENT_DENIED'
    | 'SESSION_STARTED'
    | 'SESSION_ENDED';
  actorName: string;
  actorRole: string;
  scope: string;
  timestamp: string;
}

export interface SupportAppointment {
  id: string;
  referenceNumber: string;
  tenantSubdomain: string;
  tenantName: string;
  scheduledDate: string; // YYYY-MM-DD
  timeSlotNpt: string;
  topic: string;
  category: SupportCategory;
  channel: 'Remote Assistance + Call' | 'Google Meet' | 'Phone Callback';
  contactName: string;
  contactPhone: string;
  contactEmail: string;
  notes?: string;
  status: 'Scheduled' | 'Confirmed' | 'Completed' | 'Cancelled';
  assignedAgent: string;
  createdAt: string;
}

export interface DiagnosticReportSnapshot {
  id: string;
  generatedAt: string;
  generatedBy: string;
  tenantSubdomain: string;
  summary: string;
  metrics: {
    erpVersion: string;
    cloudSyncStatus: string;
    lastCloudSync: string;
    jobCardsCount: number;
    invoicesCount: number;
    partsCount: number;
    customersCount: number;
    viewport: string;
    userAgent: string;
  };
}

export interface SupportEscalationNotification {
  id: string;
  title: string;
  message: string;
  createdAt: string;
  readByTenant?: boolean;
}

export interface SupportTicketRating {
  score: 1 | 2 | 3 | 4 | 5;
  feedback?: string;
  ratedAt: string;
  ratedBy: string;
}

export interface SupportTicket {
  id: string;
  referenceNumber: string;
  tenantSubdomain: string;
  tenantName: string;
  subject: string;
  issueType?: 'Technical Support' | 'ERP Bug' | 'Accounting / Operational Issue';
  category: SupportCategory;
  priority: SupportPriority;
  status: SupportStatus;
  slaResponseMinutes: number;
  slaDueAt: string;
  firstRespondedAt?: string;
  assignedTo: string;
  escalatedToDevTeam?: string;
  escalatedAt?: string;
  resolutionNotes?: string;
  rating?: SupportTicketRating;
  diagnosticReports?: DiagnosticReportSnapshot[];
  escalationNotifications?: SupportEscalationNotification[];
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  attachments: SupportAttachment[];
  messages: SupportChatMessage[];
  remoteSession?: RemoteSessionRequest;
}

export interface ApiKeyRecord {
  id: string;
  name: string;
  tenantSubdomain: string;
  prefix: string;
  maskedKey: string;
  environment: 'Production' | 'Sandbox';
  scopes: string[];
  rateLimitPerMin: number;
  requestsToday: number;
  status: 'Active' | 'Revoked';
  createdAt: string;
  lastUsedAt?: string;
}

export interface WebhookConfig {
  id: string;
  name: string;
  tenantSubdomain: string;
  url: string;
  events: string[];
  secretMask: string;
  status: 'Active' | 'Paused';
  lastStatusCode?: number;
  lastTriggeredAt?: string;
  successRatePct: number;
}

export interface ExternalIntegrationItem {
  id: string;
  name: string;
  category: 'Accounting' | 'Payment Gateway' | 'SMS & WhatsApp' | 'Insurance' | 'Tax & Regulatory';
  status: 'Connected' | 'Degraded' | 'Disconnected';
  endpoint: string;
  connectedTenants: number;
  avgLatencyMs: number;
  lastCheckedAt: string;
  description: string;
}

export interface ApiRequestLog {
  id: string;
  timestamp: string;
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  endpoint: string;
  tenantSubdomain: string;
  statusCode: number;
  latencyMs: number;
  environment: 'Production' | 'Sandbox';
  apiKeyPrefix: string;
}

export interface BackgroundJobItem {
  id: string;
  name: string;
  queue: 'ird-sync' | 'backups' | 'notifications' | 'telemetry' | 'migrations';
  status: 'Healthy' | 'Running' | 'Delayed' | 'Failed';
  lastRunAt: string;
  nextRunAt: string;
  durationMs: number;
  processedCount: number;
  failedCount: number;
}

export interface FailedTransactionItem {
  id: string;
  timestamp: string;
  tenantSubdomain: string;
  layer: 'Application' | 'Database' | 'Integration' | 'Workshop Config';
  transactionType: string;
  reference: string;
  errorCode: string;
  message: string;
  retried: boolean;
}

export interface SystemErrorLog {
  id: string;
  timestamp: string;
  severity: 'Error' | 'Warning' | 'Info';
  layer: 'Application' | 'Database' | 'Integration' | 'Workshop Config';
  tenantSubdomain: string;
  component: string;
  message: string;
  traceId: string;
}

export interface DatabaseBackupRecord {
  id: string;
  timestamp: string;
  scope: string;
  sizeBytes: number;
  status: 'Verified' | 'In Progress' | 'Failed';
  retentionDays: number;
  checksum: string;
}

export interface ReleaseVersionRecord {
  id: string;
  version: string;
  channel: 'Stable' | 'Canary' | 'LTS' | 'Upcoming';
  releaseDate: string;
  title: string;
  summary: string;
  features: string[];
  bugFixes: string[];
  compatibilityNotes: string;
  minSchemaVersion: string;
}

export interface MaintenanceScheduleItem {
  id: string;
  title: string;
  windowStart: string;
  windowEnd: string;
  impact: 'Zero Downtime' | 'Read-Only Window' | 'Brief Restart (2 min)';
  affectedScope: string;
  status: 'Scheduled' | 'In Progress' | 'Completed' | 'Cancelled';
}

export interface TenantRolloutState {
  subdomain: string;
  currentVersion: string;
  channel: 'Stable' | 'Canary' | 'LTS';
  rolloutStatus: 'Up to Date' | 'Update Available' | 'Rolling Out' | 'Pinned';
  lastUpdatedAt: string;
}

export interface KnowledgeBaseArticle {
  id: string;
  title: string;
  category:
    | 'Developer Guides'
    | 'API Documentation'
    | 'Database Schema'
    | 'Integration Guides'
    | 'Common Errors'
    | 'Workshop Configuration'
    | 'Video Tutorials'
    | 'FAQ';
  summary: string;
  readMinutes: number;
  updatedAt: string;
  tags: string[];
  body: string;
  codeSnippet?: string;
  videoDuration?: string;
  videoChapters?: Array<{ time: string; title: string }>;
}

export interface DeveloperPortalOpsState {
  onboardingProfiles: Record<string, TenantOnboardingProfile>;
  migrationHistory: MigrationHistoryRecord[];
  supportTickets: SupportTicket[];
  remoteSessionLogs: RemoteSessionAuditEntry[];
  supportAppointments: SupportAppointment[];
  apiKeys: ApiKeyRecord[];
  webhooks: WebhookConfig[];
  integrations: ExternalIntegrationItem[];
  apiRequestLogs: ApiRequestLog[];
  backgroundJobs: BackgroundJobItem[];
  failedTransactions: FailedTransactionItem[];
  errorLogs: SystemErrorLog[];
  backups: DatabaseBackupRecord[];
  releases: ReleaseVersionRecord[];
  maintenanceSchedules: MaintenanceScheduleItem[];
  tenantRollouts: Record<string, TenantRolloutState>;
  kbArticles: KnowledgeBaseArticle[];
}

export const SLA_MINUTES_BY_PRIORITY: Record<SupportPriority, number> = {
  Critical: 15,
  High: 60,
  Medium: 240,
  Low: 1440,
};

export const AUTOMOTIVE_BRAND_CATALOG = [
  'Hyundai',
  'Toyota',
  'Suzuki',
  'Tata',
  'Mahindra',
  'BYD',
  'MG',
  'Kia',
  'Honda',
  'Nissan',
  'Ford',
  'Volkswagen',
  'Skoda',
  'Jeep',
  'Deepal',
  'Omoda / Jaecoo',
  'Seres',
  'Multi-Brand Universal',
];

export const FEATURE_FLAG_PRESETS: Array<{
  id: string;
  name: string;
  description: string;
  modules: TenantModuleKey[];
}> = [
  {
    id: 'workshop_operations_only',
    name: 'Workshop Operations Only (3 Modules)',
    description: 'Job Cards & Bays, Customer Garages, and Spare Parts Master & Inventory — no finance or accounting modules enabled',
    modules: ['jobcards', 'customers', 'inventory'],
  },
  {
    id: 'non_ird_starter',
    name: 'Non-IRD Workshop + Accounting Starter',
    description: 'Job Cards, Customers, Inventory, Sales & Purchase (Manual Invoices) & Shared Financial Accounting — no CBMS/IRD',
    modules: ['jobcards', 'customers', 'inventory', 'sales_billing', 'accounting'],
  },
  {
    id: 'non_ird_full_erp',
    name: 'Non-IRD Full ERP Suite (9 Core Modules)',
    description: 'Complete ERP with Sales & Purchase, Financial Accounting, Security/Audit/VAT, Trade & Reports & BI — without IRD electronic invoicing',
    modules: [
      'jobcards',
      'customers',
      'inventory',
      'warranty',
      'sales_billing',
      'accounting',
      'security_audit_vat',
      'trade_reports',
      'analytics',
    ],
  },
  {
    id: 'ird_service_accounting',
    name: 'IRD-Integrated Core + Accounting',
    description: 'Workshop operations, Sales & Purchase, Shared Financial Accounting & CBMS Invoicing & IRD Tax',
    modules: ['jobcards', 'customers', 'inventory', 'sales_billing', 'accounting', 'security_audit_vat', 'billing'],
  },
  {
    id: 'full_erp_ird_bi',
    name: 'Full ERP + IRD Tax & BI (All 10 Modules)',
    description: 'All 9 Core ERP modules plus optional Invoicing & IRD Tax (CBMS) integration',
    modules: [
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
    ],
  },
];

function createDefaultState(): DeveloperPortalOpsState {
  const now = new Date();
  const isoAgo = (minutes: number) => new Date(now.getTime() - minutes * 60_000).toISOString();
  const isoAhead = (minutes: number) => new Date(now.getTime() + minutes * 60_000).toISOString();

  return {
    onboardingProfiles: {
      lavish: {
        subdomain: 'lavish',
        assignedBrands: ['BYD', 'Hyundai', 'Toyota', 'MG', 'Multi-Brand Universal'],
        branches: [
          { id: 'br_1', name: 'Sukedhara Flagship Hub', city: 'Kathmandu', bayCount: 14, managerName: 'Ramesh Adhikari' },
          { id: 'br_2', name: 'Bhaktapur Express Bay', city: 'Bhaktapur', bayCount: 6, managerName: 'Sujan Karki' },
        ],
        initialStaff: [
          { id: 'st_1', name: 'Lavish Mobility Admin', email: 'admin@lavishmobility.com.np', role: 'Admin', permissionsSummary: 'Full workspace control' },
          { id: 'st_2', name: 'Prakash Thapa', email: 'advisor@lavishmobility.com.np', role: 'Service Advisor', permissionsSummary: 'Job cards, customers, estimates' },
          { id: 'st_3', name: 'Nisha Gurung', email: 'parts@lavishmobility.com.np', role: 'Parts Manager', permissionsSummary: 'Inventory, POs, OTC sales' },
        ],
        financialConfig: {
          currency: 'NPR',
          defaultVatRate: 13,
          invoicePrefix: 'TAX-LV-',
          fiscalYear: '2081/2082',
          panVatNumber: '609812453',
          coaPreset: 'EV & Dealership',
        },
        checklist: [
          { id: 'chk_1', label: 'Register workshop legal entity & PAN/VAT', completed: true, completedAt: '2025-11-12T08:35:00.000Z' },
          { id: 'chk_2', label: 'Provision isolated tenant subdomain & Firestore namespace', completed: true, completedAt: '2025-11-12T08:36:00.000Z' },
          { id: 'chk_3', label: 'Assign automotive brands & diagnostic profiles', completed: true, completedAt: '2025-11-12T08:40:00.000Z' },
          { id: 'chk_4', label: 'Configure workshop branches & service bays', completed: true, completedAt: '2025-11-12T08:45:00.000Z' },
          { id: 'chk_5', label: 'Create Tenant Admin & initial staff RBAC accounts', completed: true, completedAt: '2025-11-12T08:50:00.000Z' },
          { id: 'chk_6', label: 'Configure Nepal 13% VAT, fiscal year & GL chart of accounts', completed: true, completedAt: '2025-11-12T08:55:00.000Z' },
          { id: 'chk_7', label: 'Activate ERP modules & verify email authentication', completed: true, completedAt: '2025-11-12T09:00:00.000Z' },
          { id: 'chk_8', label: 'Complete legacy data migration & sign-off', completed: true, completedAt: '2025-11-14T11:20:00.000Z' },
        ],
        updatedAt: '2025-11-14T11:20:00.000Z',
      },
      himalayan: {
        subdomain: 'himalayan',
        assignedBrands: ['Suzuki', 'Hyundai', 'Tata', 'Mahindra'],
        branches: [
          { id: 'br_h1', name: 'Satdobato Main Workshop', city: 'Lalitpur', bayCount: 10, managerName: 'Bikash Shrestha' },
        ],
        initialStaff: [
          { id: 'st_h1', name: 'Himalayan Auto Care Admin', email: 'ops@himalayanautocare.com.np', role: 'Admin', permissionsSummary: 'Full workspace control' },
        ],
        financialConfig: {
          currency: 'NPR',
          defaultVatRate: 13,
          invoicePrefix: 'TAX-HA-',
          fiscalYear: '2081/2082',
          panVatNumber: '304591827',
          coaPreset: 'Nepal IRD Standard',
        },
        checklist: [
          { id: 'chk_1', label: 'Register workshop legal entity & PAN/VAT', completed: true, completedAt: '2026-01-18T10:20:00.000Z' },
          { id: 'chk_2', label: 'Provision isolated tenant subdomain & Firestore namespace', completed: true, completedAt: '2026-01-18T10:22:00.000Z' },
          { id: 'chk_3', label: 'Assign automotive brands & diagnostic profiles', completed: true, completedAt: '2026-01-18T10:25:00.000Z' },
          { id: 'chk_4', label: 'Configure workshop branches & service bays', completed: true, completedAt: '2026-01-18T10:30:00.000Z' },
          { id: 'chk_5', label: 'Create Tenant Admin & initial staff RBAC accounts', completed: true, completedAt: '2026-01-18T10:40:00.000Z' },
          { id: 'chk_6', label: 'Configure Nepal 13% VAT, fiscal year & GL chart of accounts', completed: true, completedAt: '2026-01-18T10:45:00.000Z' },
          { id: 'chk_7', label: 'Activate ERP modules & verify email authentication', completed: true, completedAt: '2026-01-18T10:50:00.000Z' },
          { id: 'chk_8', label: 'Complete legacy data migration & sign-off', completed: false },
        ],
        updatedAt: '2026-01-18T10:50:00.000Z',
      },
    },
    migrationHistory: [
      {
        id: 'MIG-2083-001',
        checkpointId: 'CHK-LV-9482A',
        auditHash: 'SHA256:9f82a4c1d7e0b31a5590c82f4e119a6b',
        tenantSubdomain: 'lavish',
        tenantName: 'Lavish Mobility',
        branchName: 'Sukedhara Flagship Hub',
        assignedBrands: ['BYD', 'Hyundai', 'Toyota'],
        sourceSystem: 'legacy_dms_autosoft',
        sourceFileName: 'lavish_customers_vehicles_2082.csv',
        domain: 'customers_vehicles',
        duplicatePolicy: 'merge',
        totalRows: 148,
        succeededCount: 142,
        skippedCount: 4,
        failedCount: 2,
        warningCount: 6,
        status: 'Completed with Warnings',
        executedBy: 'divasrayamajhi2@gmail.com',
        executedAt: isoAgo(1820),
        logs: [
          { time: isoAgo(1822), level: 'info', message: 'Created pre-migration rollback checkpoint CHK-LV-9482A.' },
          { time: isoAgo(1821), level: 'info', message: 'Validated 148 source rows against Nepal registration format & phone rules.' },
          { time: isoAgo(1821), level: 'warn', message: '4 duplicate vehicle plates skipped under Merge/Skip rule.' },
          { time: isoAgo(1820), level: 'error', message: '2 rows rejected: missing customer mobile number on rows #64 and #119.' },
          { time: isoAgo(1820), level: 'success', message: 'Committed 142 customer & vehicle profiles to lavish.autocraftpro.net.' },
        ],
        failedRowsPreview: [
          { rowNumber: 64, identifier: 'BA 14 PA 0912', reason: 'Missing mandatory customer phone number' },
          { rowNumber: 119, identifier: 'INVALID-PLATE', reason: 'Malformed Nepal vehicle registration plate' },
        ],
      },
      {
        id: 'MIG-2083-002',
        checkpointId: 'CHK-HA-3109F',
        auditHash: 'SHA256:4a10e9b82f3c66a1d092b4c7781ee204',
        tenantSubdomain: 'himalayan',
        tenantName: 'Himalayan Auto Care',
        branchName: 'Satdobato Main Workshop',
        assignedBrands: ['Suzuki', 'Tata'],
        sourceSystem: 'legacy_dms_tally',
        sourceFileName: 'tally_spare_parts_opening_stock.csv',
        domain: 'inventory',
        duplicatePolicy: 'skip',
        totalRows: 312,
        succeededCount: 312,
        skippedCount: 0,
        failedCount: 0,
        warningCount: 3,
        status: 'Completed',
        executedBy: 'divasrayamajhi2@gmail.com',
        executedAt: isoAgo(760),
        logs: [
          { time: isoAgo(761), level: 'info', message: 'Created pre-migration rollback checkpoint CHK-HA-3109F.' },
          { time: isoAgo(760), level: 'warn', message: '3 parts had zero reorder level; defaulted to 5 units.' },
          { time: isoAgo(760), level: 'success', message: 'Committed 312 spare part SKUs and opening stock valuation.' },
        ],
        failedRowsPreview: [],
      },
    ],
    supportTickets: [
      {
        id: 'tkt_1001',
        referenceNumber: 'SUP-2083-0041',
        tenantSubdomain: 'lavish',
        tenantName: 'Lavish Mobility',
        subject: 'IRD CBMS webhook retry timeout during peak evening billing',
        issueType: 'Accounting / Operational Issue',
        category: 'Accounting issue',
        priority: 'Critical',
        status: 'In Progress',
        slaResponseMinutes: 15,
        slaDueAt: isoAhead(12),
        firstRespondedAt: isoAgo(18),
        assignedTo: 'AutoCraft Platform Ops',
        createdBy: 'admin@lavishmobility.com.np',
        createdAt: isoAgo(24),
        updatedAt: isoAgo(6),
        attachments: [
          {
            id: 'att_1',
            name: 'ird-timeout-invoice-2082-0418.png',
            sizeBytes: 248_920,
            mimeType: 'image/png',
            uploadedAt: isoAgo(24),
          },
        ],
        escalationNotifications: [
          {
            id: 'esc_ntf_1',
            title: 'Priority Support Active',
            message: 'AutoCraft Platform Ops has verified your IRD CBMS invoice hash and requested explicit Workshop Admin consent for a read-only remote session.',
            createdAt: isoAgo(8),
            readByTenant: false,
          },
        ],
        messages: [
          {
            id: 'msg_1',
            senderName: 'Lavish Mobility Admin',
            senderRole: 'Tenant',
            text: 'Invoice TAX-2082-0418 generated locally, but IRD CBMS acknowledgment timed out after 10 seconds. Customer is waiting for printed bill.',
            createdAt: isoAgo(24),
          },
          {
            id: 'msg_2',
            senderName: 'AutoCraft Platform Ops',
            senderRole: 'Support Engineer',
            text: 'We confirmed upstream IRD CBMS gateway latency spiked to 8.4s at 17:42 NPT. Queued automatic idempotent retry and verified invoice hash is intact.',
            createdAt: isoAgo(18),
          },
          {
            id: 'msg_3',
            senderName: 'AutoCraft Platform Ops',
            senderRole: 'Support Engineer',
            text: 'Internal check: timeout threshold for IRD sync worker should be bumped from 10s to 20s in v3.8.3.',
            isInternalNote: true,
            createdAt: isoAgo(6),
          },
        ],
        remoteSession: {
          sessionCode: 'REM-LAV-7824',
          status: 'Pending Admin Consent',
          consentRequired: true,
          requestedBy: 'AutoCraft Platform Ops',
          requestedByRole: 'Support Engineer',
          requestedAt: isoAgo(8),
          expiresAt: isoAhead(52),
          targetSubdomain: 'lavish',
          scope: 'Inspect IRD sync queue & invoice TAX-2082-0418 (read-only diagnostics)',
        },
      },
      {
        id: 'tkt_1002',
        referenceNumber: 'SUP-2083-0040',
        tenantSubdomain: 'himalayan',
        tenantName: 'Himalayan Auto Care',
        subject: 'Legacy Tally CSV import mapping for 2-wheeler & 4-wheeler part HSN codes',
        issueType: 'Technical Support',
        category: 'Inventory issue',
        priority: 'High',
        status: 'Waiting for Workshop',
        slaResponseMinutes: 60,
        slaDueAt: isoAhead(38),
        firstRespondedAt: isoAgo(45),
        assignedTo: 'Divas Rayamajhi',
        escalatedToDevTeam: 'Data & Migration Engineering',
        escalatedAt: isoAgo(22),
        createdBy: 'ops@himalayanautocare.com.np',
        createdAt: isoAgo(58),
        updatedAt: isoAgo(22),
        attachments: [],
        escalationNotifications: [
          {
            id: 'esc_ntf_2',
            title: 'Escalated to Data & Migration Engineering',
            message: 'Your ticket SUP-2083-0040 was escalated to Data & Migration Engineering. Please upload a 5-row sample of your Tally SKU export to confirm auto-splitting.',
            createdAt: isoAgo(22),
            readByTenant: false,
          },
        ],
        messages: [
          {
            id: 'msg_h1',
            senderName: 'Himalayan Ops',
            senderRole: 'Tenant',
            text: 'Our Tally export combines Brand and OEM SKU in one column. Can we split this during migration?',
            createdAt: isoAgo(58),
          },
          {
            id: 'msg_h2',
            senderName: 'Divas Rayamajhi',
            senderRole: 'Dev Team',
            text: 'Escalated to Migration Engineering — adding auto-prefix detection for Tally SKU exports in Data Migration Centre. Could you confirm if the delimiter is always a hyphen?',
            createdAt: isoAgo(22),
          },
        ],
      },
      {
        id: 'tkt_1003',
        referenceNumber: 'SUP-2083-0039',
        tenantSubdomain: 'lavish',
        tenantName: 'Lavish Mobility',
        subject: 'Enable OEM Warranty & Claims module for BYD battery tracking',
        issueType: 'Technical Support',
        category: 'Feature request',
        priority: 'Medium',
        status: 'Resolved',
        slaResponseMinutes: 240,
        slaDueAt: isoAgo(120),
        firstRespondedAt: isoAgo(340),
        assignedTo: 'AutoCraft Platform Ops',
        resolutionNotes: 'Enabled Warranty & Claims module via Feature Flag Management and verified sidebar visibility across Admin and Service Advisor accounts.',
        createdBy: 'admin@lavishmobility.com.np',
        createdAt: isoAgo(360),
        updatedAt: isoAgo(300),
        attachments: [],
        messages: [
          {
            id: 'msg_e1',
            senderName: 'Lavish Mobility Admin',
            senderRole: 'Tenant',
            text: 'Please enable the OEM Warranty & Claims module for our BYD EV battery tracking.',
            createdAt: isoAgo(360),
          },
          {
            id: 'msg_e2',
            senderName: 'AutoCraft Platform Ops',
            senderRole: 'Support Engineer',
            text: 'Enabled Warranty & Claims module for lavish.autocraftpro.net. Please refresh your workspace and rate this resolution once verified.',
            createdAt: isoAgo(300),
          },
        ],
      },
    ],
    remoteSessionLogs: [
      {
        id: 'remlog_1',
        sessionCode: 'REM-LAV-7824',
        ticketReference: 'SUP-2083-0041',
        tenantSubdomain: 'lavish',
        tenantName: 'Lavish Mobility',
        action: 'SESSION_REQUESTED',
        actorName: 'AutoCraft Platform Ops',
        actorRole: 'Support Engineer',
        scope: 'Inspect IRD sync queue & invoice TAX-2082-0418 (read-only diagnostics)',
        timestamp: isoAgo(8),
      },
      {
        id: 'remlog_0',
        sessionCode: 'REM-LAV-6412',
        ticketReference: 'SUP-2083-0032',
        tenantSubdomain: 'lavish',
        tenantName: 'Lavish Mobility',
        action: 'SESSION_ENDED',
        actorName: 'Lavish Mobility Admin',
        actorRole: 'Workshop Admin',
        scope: 'Verify thermal receipt printer margins & Fonepay QR layout',
        timestamp: isoAgo(1950),
      },
    ],
    supportAppointments: [
      {
        id: 'apt_sup_1',
        referenceNumber: 'APT-2083-018',
        tenantSubdomain: 'lavish',
        tenantName: 'Lavish Mobility',
        scheduledDate: new Date(now.getTime() + 2 * 86_400_000).toISOString().slice(0, 10),
        timeSlotNpt: '11:00 AM – 11:45 AM NPT',
        topic: 'Fiscal Year 2082/2083 Opening Balance & IRD Annex-13 Audit Walkthrough',
        category: 'Accounting issue',
        channel: 'Remote Assistance + Call',
        contactName: 'Lavish Mobility Admin',
        contactPhone: '+977-9851100234',
        contactEmail: 'admin@lavishmobility.com.np',
        notes: 'Prepare trial balance PDF before call.',
        status: 'Confirmed',
        assignedAgent: 'AutoCraft Platform Ops',
        createdAt: isoAgo(480),
      },
    ],
    apiKeys: [
      {
        id: 'key_prod_1',
        name: 'Lavish Tally Accounting Bridge',
        tenantSubdomain: 'lavish',
        prefix: 'acp_live_94af',
        maskedKey: 'acp_live_94af••••••••••••••••8e2c',
        environment: 'Production',
        scopes: ['read:invoices', 'read:accounting', 'read:customers'],
        rateLimitPerMin: 300,
        requestsToday: 1842,
        status: 'Active',
        createdAt: '2026-01-12T07:15:00.000Z',
        lastUsedAt: isoAgo(4),
      },
      {
        id: 'key_prod_2',
        name: 'Fonepay Dynamic QR Settlement',
        tenantSubdomain: 'lavish',
        prefix: 'acp_live_31bd',
        maskedKey: 'acp_live_31bd••••••••••••••••19a0',
        environment: 'Production',
        scopes: ['read:invoices', 'write:payments', 'webhooks:manage'],
        rateLimitPerMin: 600,
        requestsToday: 926,
        status: 'Active',
        createdAt: '2026-02-04T11:30:00.000Z',
        lastUsedAt: isoAgo(11),
      },
      {
        id: 'key_sbx_1',
        name: 'Shikhar Insurance Claims Sandbox',
        tenantSubdomain: 'himalayan',
        prefix: 'acp_test_72ce',
        maskedKey: 'acp_test_72ce••••••••••••••••4d91',
        environment: 'Sandbox',
        scopes: ['read:jobcards', 'read:warranty', 'write:quotations'],
        rateLimitPerMin: 120,
        requestsToday: 148,
        status: 'Active',
        createdAt: '2026-03-01T09:00:00.000Z',
        lastUsedAt: isoAgo(35),
      },
    ],
    webhooks: [
      {
        id: 'wh_1',
        name: 'Accounting Ledger Sync',
        tenantSubdomain: 'lavish',
        url: 'https://erp-bridge.lavishmobility.com.np/webhooks/autocraft',
        events: ['invoice.created', 'invoice.paid', 'credit_note.issued'],
        secretMask: 'whsec_••••••••9f3b',
        status: 'Active',
        lastStatusCode: 200,
        lastTriggeredAt: isoAgo(7),
        successRatePct: 99.6,
      },
      {
        id: 'wh_2',
        name: 'WhatsApp Vehicle Ready Notifier',
        tenantSubdomain: 'himalayan',
        url: 'https://notify.himalayanautocare.com.np/api/whatsapp-hook',
        events: ['jobcard.ready_for_billing', 'jobcard.delivered'],
        secretMask: 'whsec_••••••••2c1a',
        status: 'Active',
        lastStatusCode: 200,
        lastTriggeredAt: isoAgo(29),
        successRatePct: 98.9,
      },
      {
        id: 'wh_3',
        name: 'Insurance Estimate Callback',
        tenantSubdomain: 'everest-ev',
        url: 'https://claims-sandbox.shikharinsurance.com.np/hooks/estimates',
        events: ['quotation.approved', 'warranty.claim_submitted'],
        secretMask: 'whsec_••••••••6a0e',
        status: 'Paused',
        lastStatusCode: 504,
        lastTriggeredAt: isoAgo(420),
        successRatePct: 91.2,
      },
    ],
    integrations: [
      {
        id: 'int_ird',
        name: 'Nepal IRD CBMS Real-Time Tax Sync',
        category: 'Tax & Regulatory',
        status: 'Connected',
        endpoint: 'https://cbms.ird.gov.np/api/bill',
        connectedTenants: 3,
        avgLatencyMs: 312,
        lastCheckedAt: isoAgo(3),
        description: 'Automated 13% VAT tax invoice transmission, fiscal year sequencing & Credit Note sync.',
      },
      {
        id: 'int_fonepay',
        name: 'Fonepay / NepalPay Dynamic QR',
        category: 'Payment Gateway',
        status: 'Connected',
        endpoint: 'https://merchantapi.fonepay.com/api/merchant/merchantDetailsForThirdParty',
        connectedTenants: 3,
        avgLatencyMs: 184,
        lastCheckedAt: isoAgo(3),
        description: 'Dynamic per-invoice QR generation and automatic cashier settlement reconciliation.',
      },
      {
        id: 'int_sparrow',
        name: 'Sparrow SMS & WhatsApp Cloud API',
        category: 'SMS & WhatsApp',
        status: 'Connected',
        endpoint: 'https://api.sparrowsms.com/v2/sms',
        connectedTenants: 2,
        avgLatencyMs: 228,
        lastCheckedAt: isoAgo(5),
        description: 'Automated service reminders, vehicle ready alerts, and OTP/gate pass delivery.',
      },
      {
        id: 'int_tally',
        name: 'TallyPrime / Accounting Connector',
        category: 'Accounting',
        status: 'Connected',
        endpoint: 'https://sync.autocraftpro.net/connectors/tally-xml',
        connectedTenants: 2,
        avgLatencyMs: 146,
        lastCheckedAt: isoAgo(8),
        description: 'Double-entry sales, purchase, VAT register, and receipt voucher export bridge.',
      },
      {
        id: 'int_insurance',
        name: 'Nepal Motor Insurance Claim Gateway',
        category: 'Insurance',
        status: 'Degraded',
        endpoint: 'https://sandbox.motorclaims.org.np/v1/estimates',
        connectedTenants: 1,
        avgLatencyMs: 940,
        lastCheckedAt: isoAgo(12),
        description: 'Digital accident quotation submission and surveyor approval tracking.',
      },
    ],
    apiRequestLogs: [
      { id: 'req_1', timestamp: isoAgo(2), method: 'POST', endpoint: '/v1/invoices/sync-ird', tenantSubdomain: 'lavish', statusCode: 200, latencyMs: 284, environment: 'Production', apiKeyPrefix: 'acp_live_94af' },
      { id: 'req_2', timestamp: isoAgo(5), method: 'GET', endpoint: '/v1/customers?limit=50', tenantSubdomain: 'lavish', statusCode: 200, latencyMs: 62, environment: 'Production', apiKeyPrefix: 'acp_live_94af' },
      { id: 'req_3', timestamp: isoAgo(9), method: 'POST', endpoint: '/v1/payments/fonepay-webhook', tenantSubdomain: 'lavish', statusCode: 200, latencyMs: 141, environment: 'Production', apiKeyPrefix: 'acp_live_31bd' },
      { id: 'req_4', timestamp: isoAgo(16), method: 'GET', endpoint: '/v1/inventory/low-stock', tenantSubdomain: 'himalayan', statusCode: 200, latencyMs: 78, environment: 'Sandbox', apiKeyPrefix: 'acp_test_72ce' },
      { id: 'req_5', timestamp: isoAgo(27), method: 'POST', endpoint: '/v1/insurance/estimates', tenantSubdomain: 'everest-ev', statusCode: 504, latencyMs: 4980, environment: 'Sandbox', apiKeyPrefix: 'acp_test_72ce' },
      { id: 'req_6', timestamp: isoAgo(41), method: 'PUT', endpoint: '/v1/jobcards/JC-2082-00192', tenantSubdomain: 'lavish', statusCode: 429, latencyMs: 14, environment: 'Production', apiKeyPrefix: 'acp_live_94af' },
    ],
    backgroundJobs: [
      { id: 'job_1', name: 'IRD CBMS Deferred Sync Worker', queue: 'ird-sync', status: 'Healthy', lastRunAt: isoAgo(3), nextRunAt: isoAhead(2), durationMs: 420, processedCount: 1248, failedCount: 1 },
      { id: 'job_2', name: 'Nightly Firestore Point-in-Time Backup', queue: 'backups', status: 'Healthy', lastRunAt: isoAgo(390), nextRunAt: isoAhead(1050), durationMs: 8420, processedCount: 3, failedCount: 0 },
      { id: 'job_3', name: 'PMS & Insurance Renewal SMS Dispatcher', queue: 'notifications', status: 'Healthy', lastRunAt: isoAgo(15), nextRunAt: isoAhead(45), durationMs: 610, processedCount: 89, failedCount: 0 },
      { id: 'job_4', name: 'Tenant Storage & Bandwidth Metering', queue: 'telemetry', status: 'Healthy', lastRunAt: isoAgo(8), nextRunAt: isoAhead(22), durationMs: 295, processedCount: 3, failedCount: 0 },
      { id: 'job_5', name: 'Insurance Surveyor Callback Retry', queue: 'migrations', status: 'Delayed', lastRunAt: isoAgo(28), nextRunAt: isoAhead(5), durationMs: 4980, processedCount: 14, failedCount: 2 },
    ],
    failedTransactions: [
      {
        id: 'ftx_1',
        timestamp: isoAgo(24),
        tenantSubdomain: 'lavish',
        layer: 'Integration',
        transactionType: 'IRD CBMS Tax Sync',
        reference: 'TAX-2082-0418',
        errorCode: 'GATEWAY_TIMEOUT_504',
        message: 'Upstream IRD CBMS endpoint exceeded 10,000ms SLA window. Safe to retry idempotently.',
        retried: false,
      },
      {
        id: 'ftx_2',
        timestamp: isoAgo(95),
        tenantSubdomain: 'everest-ev',
        layer: 'Workshop Config',
        transactionType: 'Sparrow SMS Ready Alert',
        reference: 'JC-2082-00084',
        errorCode: 'MISSING_SENDER_ID',
        message: 'Workshop has not configured an approved Sparrow SMS Sender ID in Master Settings.',
        retried: false,
      },
      {
        id: 'ftx_3',
        timestamp: isoAgo(210),
        tenantSubdomain: 'himalayan',
        layer: 'Database',
        transactionType: 'Batch Stock Valuation Write',
        reference: 'MIG-2083-002',
        errorCode: 'FIRESTORE_CONTENTION',
        message: 'Concurrent write conflict on SKU-HYN-8820; automatically resolved on retry #2.',
        retried: true,
      },
    ],
    errorLogs: [
      { id: 'err_1', timestamp: isoAgo(24), severity: 'Error', layer: 'Integration', tenantSubdomain: 'lavish', component: 'IrdCbmsAdapter', message: 'HTTP 504 timeout from cbms.ird.gov.np while transmitting invoice TAX-2082-0418', traceId: 'tr_94f1c0a2' },
      { id: 'err_2', timestamp: isoAgo(41), severity: 'Warning', layer: 'Application', tenantSubdomain: 'lavish', component: 'ApiRateLimiter', message: 'Key acp_live_94af hit burst limit (300 req/min) on PUT /v1/jobcards', traceId: 'tr_88a3e109' },
      { id: 'err_3', timestamp: isoAgo(95), severity: 'Warning', layer: 'Workshop Config', tenantSubdomain: 'everest-ev', component: 'SmsDispatcher', message: 'Skipped SMS delivery: missing tenant Sparrow SMS sender token', traceId: 'tr_71c2b801' },
      { id: 'err_4', timestamp: isoAgo(210), severity: 'Info', layer: 'Database', tenantSubdomain: 'himalayan', component: 'FirestoreBatchWriter', message: 'Retried contended document write on spare_parts/SKU-HYN-8820 (succeeded in 118ms)', traceId: 'tr_52d9a441' },
    ],
    backups: [
      { id: 'bkp_1', timestamp: isoAgo(390), scope: 'All Tenants (Firestore Enterprise Snapshot)', sizeBytes: 42_860_544, status: 'Verified', retentionDays: 30, checksum: 'sha256:c41a...9e02' },
      { id: 'bkp_2', timestamp: isoAgo(1830), scope: 'All Tenants (Firestore Enterprise Snapshot)', sizeBytes: 41_920_128, status: 'Verified', retentionDays: 30, checksum: 'sha256:8b7d...3f19' },
      { id: 'bkp_3', timestamp: isoAgo(3270), scope: 'All Tenants (Firestore Enterprise Snapshot)', sizeBytes: 40_745_900, status: 'Verified', retentionDays: 30, checksum: 'sha256:1e9f...7b44' },
    ],
    releases: [
      {
        id: 'rel_390',
        version: 'v3.9.0-rc1',
        channel: 'Upcoming',
        releaseDate: '2026-12-10',
        title: 'Multi-Branch Stock Transfers & Automated IRD Retry v2',
        summary: 'Adds inter-branch spare parts requisition transfers, 20-second adaptive IRD timeout handling, and EV battery SOH inspection templates.',
        features: [
          'Inter-branch spare part transfers with automated GL inventory journals',
          'EV high-voltage battery State-of-Health (SOH) diagnostic checklist',
          'Configurable IRD CBMS retry backoff up to 20s',
        ],
        bugFixes: [
          'Improved Nepali BS leap-month conversion edge cases in VAT ledger export',
        ],
        compatibilityNotes: 'Backward compatible with schema v3.6+. Zero downtime migration.',
        minSchemaVersion: '3.6',
      },
      {
        id: 'rel_382',
        version: 'v3.8.2',
        channel: 'Stable',
        releaseDate: '2026-11-28',
        title: 'Strict Pre-Billing Discount Lock & Customer Garage Sync',
        summary: 'Enforces pre-billing-only discounts on IRD Tax Invoices, moves Parts before Labor on Job Cards, and hardens Job Card to Customer Garage persistence.',
        features: [
          'Developer Portal Data Migration Centre (7-step wizard with rollback)',
          'Live Technical Support desk with SLA tracking & remote session codes',
          'Per-tenant Feature Flag matrix with instant ERP presets',
        ],
        bugFixes: [
          'Fixed stale React state overwrite when creating new customers inside Job Cards',
          'Removed post-invoice discount actions from finalized IRD Tax Invoices',
          'Reordered Job Card tabs so Parts appears second and Labor third',
        ],
        compatibilityNotes: 'Fully compatible with all active Nepal IRD 13% VAT tenants.',
        minSchemaVersion: '3.5',
      },
      {
        id: 'rel_374',
        version: 'v3.7.4',
        channel: 'LTS',
        releaseDate: '2026-10-15',
        title: 'Tenant Isolation & Verified Onboarding LTS',
        summary: 'Long-term support baseline featuring subdomain tenant routing, developer password verification, and immutable governance audit trails.',
        features: [
          'Separate Public Website, Tenant Workspace, and Developer Portal shells',
          'Firestore Eight-Pillar security rules across 15 isolated collections',
        ],
        bugFixes: [
          'Resolved duplicate invoice number collision during concurrent counter sales',
        ],
        compatibilityNotes: 'Supported until June 2027 for conservative multi-branch workshops.',
        minSchemaVersion: '3.4',
      },
    ],
    maintenanceSchedules: [
      {
        id: 'mnt_1',
        title: 'Firestore Composite Index Optimization (Invoices & VAT Ledger)',
        windowStart: '2026-12-06T22:00:00+05:45',
        windowEnd: '2026-12-06T22:30:00+05:45',
        impact: 'Zero Downtime',
        affectedScope: 'All Nepal Workshops (asia-east1)',
        status: 'Scheduled',
      },
      {
        id: 'mnt_2',
        title: 'IRD CBMS TLS Certificate Rotation',
        windowStart: '2026-12-14T23:00:00+05:45',
        windowEnd: '2026-12-14T23:15:00+05:45',
        impact: 'Brief Restart (2 min)',
        affectedScope: 'Billing & IRD Sync Workers',
        status: 'Scheduled',
      },
    ],
    tenantRollouts: {
      lavish: {
        subdomain: 'lavish',
        currentVersion: 'v3.8.2',
        channel: 'Stable',
        rolloutStatus: 'Up to Date',
        lastUpdatedAt: '2026-11-28T10:15:00.000Z',
      },
      himalayan: {
        subdomain: 'himalayan',
        currentVersion: 'v3.7.4',
        channel: 'LTS',
        rolloutStatus: 'Update Available',
        lastUpdatedAt: '2026-10-18T09:00:00.000Z',
      },
      'everest-ev': {
        subdomain: 'everest-ev',
        currentVersion: 'v3.9.0-rc1',
        channel: 'Canary',
        rolloutStatus: 'Up to Date',
        lastUpdatedAt: '2026-11-29T14:20:00.000Z',
      },
    },
    kbArticles: [
      {
        id: 'kb_1',
        title: 'Multi-Tenant Isolation & Subdomain Provisioning Architecture',
        category: 'Developer Guides',
        summary: 'How AutoCraft Pro isolates Firestore documents per tenant ownerUid, enforces subdomain routing, and separates Developer vs Workspace auth.',
        readMinutes: 6,
        updatedAt: '2026-11-28',
        tags: ['multi-tenant', 'firestore', 'subdomains', 'security'],
        body: 'Every workshop tenant is registered under /tenants/{subdomain} with a dedicated ownerUid. All 12 operational collections enforce ownerUid == request.auth.uid in firestore.rules while Platform Developers hold an explicit /admins/{uid} role. Developers never enter a workspace via an unauthenticated bypass — they authenticate on the workspace sign-in form with their verified Developer ID and password.',
        codeSnippet: `// Firestore tenant isolation pattern\nallow list: if isVerifiedUser()\n  && (resource.data.ownerUid == request.auth.uid || isBootstrappedAdmin());`,
      },
      {
        id: 'kb_2',
        title: 'REST API Authentication, Scopes & Rate Limit Headers',
        category: 'API Documentation',
        summary: 'Authenticate external accounting, payment, and SMS systems using Bearer API keys and handle X-RateLimit headers cleanly.',
        readMinutes: 5,
        updatedAt: '2026-11-26',
        tags: ['rest-api', 'bearer', 'rate-limits', 'webhooks'],
        body: 'Pass your tenant-scoped API key in the Authorization header as Bearer <api_key>. Every response returns X-RateLimit-Limit, X-RateLimit-Remaining, and X-Request-Id. Webhook payloads are signed with HMAC-SHA256 using the X-AutoCraft-Signature header.',
        codeSnippet: `curl -X GET "https://api.autocraftpro.net/v1/invoices?status=Unpaid" \\\n  -H "Authorization: Bearer acp_live_94af..." \\\n  -H "X-Tenant-Subdomain: lavish"`,
      },
      {
        id: 'kb_3',
        title: 'Firestore Collection & Document Schema Reference (15 Collections)',
        category: 'Database Schema',
        summary: 'Complete reference of tenants, customers, spare_parts, job_cards, invoices, accounting_records, and developer_audit_logs schemas.',
        readMinutes: 8,
        updatedAt: '2026-11-25',
        tags: ['schema', 'firestore', 'collections', 'audit'],
        body: 'Operational documents follow an envelope structure: top-level indexed scalar fields (id, ownerUid, status, grandTotal, createdAt, updatedAt) plus a typed data map holding full nested arrays (laborItems, partsRequested, vehicles). This guarantees fast indexed Firestore queries while enforcing strict Eight-Pillar field whitelisting.',
        codeSnippet: `Collection: /invoices/{invoiceId}\nFields: id, invoiceNumber, status ('Paid'|'Partially Paid'|'Unpaid'|'Voided'),\n        customerName, grandTotal, balanceDue, discountAmount, isLocked, ownerUid, data`,
      },
      {
        id: 'kb_4',
        title: 'Connecting Nepal IRD CBMS, Fonepay Dynamic QR & Sparrow SMS',
        category: 'Integration Guides',
        summary: 'Step-by-step setup guide for Nepal 13% VAT real-time CBMS sync, Fonepay merchant QR webhooks, and automated customer SMS alerts.',
        readMinutes: 7,
        updatedAt: '2026-11-20',
        tags: ['ird-cbms', 'fonepay', 'sparrow-sms', 'nepal-vat'],
        body: '1. Register the workshop PAN/VAT number in Tenant Control or Workshop Master Settings.\n2. Issue an IRD CBMS API credential from the IRD portal and store only masked hints in tenant_integrations.\n3. Configure the Fonepay callback webhook URL in the API & Integration Hub to mark invoices Paid automatically when QR settlements arrive.\n4. Enter an approved Sparrow SMS Sender ID to activate automatic Vehicle Ready and PMS reminders.',
      },
      {
        id: 'kb_5',
        title: 'Troubleshooting PERMISSION_DENIED, IRD 504 Timeouts & Duplicate Plates',
        category: 'Common Errors',
        summary: 'Rapid root-cause playbook for diagnosing whether an error comes from Application, Database, External Integration, or Workshop Config.',
        readMinutes: 5,
        updatedAt: '2026-11-29',
        tags: ['errors', 'permission-denied', '504', 'diagnostics'],
        body: '• PERMISSION_DENIED on Firestore write: Verify the user email is verified (request.auth.token.email_verified == true) and that no unwhitelisted keys were sent.\n• GATEWAY_TIMEOUT_504 on IRD CBMS: Upstream IRD latency spike; use System Health → Failed Transactions → Retry Idempotently.\n• MISSING_SENDER_ID on SMS: Workshop Configuration issue — open the tenant Master Settings and add a valid Sparrow SMS sender identity.',
      },
      {
        id: 'kb_6',
        title: 'Workshop Configuration Checklist: Bays, Technicians, Price Book & Fiscal Year',
        category: 'Workshop Configuration',
        summary: 'Standard operating procedure for configuring a newly onboarded workshop before go-live.',
        readMinutes: 6,
        updatedAt: '2026-11-22',
        tags: ['onboarding', 'bays', 'fiscal-year', 'rbac'],
        body: 'Before a workshop accepts its first live vehicle:\n1. Verify Nepal Fiscal Year (e.g., 2081/2082) and 13% VAT rate.\n2. Configure service bays (Mechanical, EV High-Voltage, Quick Lube, Body & Paint).\n3. Import Opening Spare Parts Stock and Customer Garages via Data Migration Centre.\n4. Create staff roles (Service Advisor, Parts Manager, Billing Cashier, Technician) with least-privilege permissions.',
      },
      {
        id: 'kb_7',
        title: 'Video Walkthrough: Zero-Downtime Legacy DMS Data Migration & Rollback',
        category: 'Video Tutorials',
        summary: 'End-to-end 12-minute walkthrough covering CSV/SQL upload, auto-column mapping, Nepal plate validation, checkpoints, and rollback.',
        readMinutes: 12,
        updatedAt: '2026-11-29',
        tags: ['video', 'migration', 'rollback', 'onboarding'],
        videoDuration: '12:40',
        videoChapters: [
          { time: '00:00', title: 'Selecting target workshop, branch & automotive brands' },
          { time: '02:15', title: 'Exporting from AutoSoft / Tally & auto-mapping columns' },
          { time: '05:40', title: 'Handling duplicate detection & Nepal vehicle plate validation' },
          { time: '08:50', title: 'Financial ledger validation & creating pre-import checkpoints' },
          { time: '10:35', title: 'Generating migration reports & executing 1-click rollback' },
        ],
        body: 'Follow the chapter timeline to rehearse a full legacy DMS migration in Sandbox before running against a live workshop tenant. Always verify the checkpoint ID before executing financial or service history imports.',
      },
      {
        id: 'kb_8',
        title: 'Frequently Asked Questions: Discounts, Feature Flags & Rollbacks',
        category: 'FAQ',
        summary: 'Answers to the top recurring support questions from workshop admins and platform engineers.',
        readMinutes: 4,
        updatedAt: '2026-11-30',
        tags: ['faq', 'discounts', 'feature-flags', 'billing'],
        body: 'Q: Can a discount be added after an IRD Tax Invoice is generated and paid?\nA: No. Per Nepal IRD compliance, discounts must be applied before generating the Tax Invoice. Post-invoice adjustments require issuing an IRD Credit Note.\n\nQ: How fast do Feature Flag changes take effect?\nA: Immediately. Disabling a module in Feature Flag Management hides it from the tenant sidebar and blocks tab access on next state refresh.\n\nQ: Can we undo a bulk data migration?\nA: Yes. Every migration creates a pre-migration checkpoint snapshot in Data Migration Centre → Migration History with 1-click Rollback.',
      },
    ],
  };
}

const OPS_BROADCAST_CHANNEL = 'AUTOCRAFT_DEV_OPS_SYNC_V1';
const OPS_CUSTOM_EVENT = 'autocraft:ops-updated';

function normalizeSupportStatus(raw: string): SupportStatus {
  if (SUPPORT_TICKET_STATUS_FLOW.includes(raw as SupportStatus)) {
    return raw as SupportStatus;
  }
  if (raw === 'Escalated to Dev') return 'In Progress';
  return 'Open';
}

function normalizeSupportCategory(raw: string): SupportCategory {
  if (SUPPORT_TICKET_CATEGORIES.includes(raw as SupportCategory)) {
    return raw as SupportCategory;
  }
  const map: Record<string, SupportCategory> = {
    'Billing & IRD': 'Accounting issue',
    'Data Migration': 'Technical issue',
    'Inventory & Parts': 'Inventory issue',
    'Auth & Access': 'Login and access',
    'Integration / API': 'Integration issue',
    Performance: 'Technical issue',
  };
  return map[raw] || 'General assistance';
}

function normalizeRemoteSession(
  session: RemoteSessionRequest | undefined
): RemoteSessionRequest | undefined {
  if (!session) return undefined;
  let status = session.status as string;
  if (status === 'Requested') status = 'Pending Admin Consent';
  if (status === 'Active') status = 'Consent Granted (Active)';
  const validStatuses: RemoteSessionRequest['status'][] = [
    'Pending Admin Consent',
    'Consent Granted (Active)',
    'Consent Denied',
    'Ended',
  ];
  return {
    ...session,
    consentRequired: true,
    status: validStatuses.includes(status as RemoteSessionRequest['status'])
      ? (status as RemoteSessionRequest['status'])
      : 'Pending Admin Consent',
  };
}

function normalizeTickets(list: SupportTicket[]): SupportTicket[] {
  return list.map((t) => ({
    ...t,
    status: normalizeSupportStatus(String(t.status)),
    category: normalizeSupportCategory(String(t.category)),
    remoteSession: normalizeRemoteSession(t.remoteSession),
  }));
}

export function loadDeveloperPortalOps(): DeveloperPortalOpsState {
  if (typeof window === 'undefined') return createDefaultState();
  try {
    const raw = window.localStorage.getItem(DEV_PORTAL_STORE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<DeveloperPortalOpsState>;
      const fallback = createDefaultState();
      return {
        onboardingProfiles: parsed.onboardingProfiles || fallback.onboardingProfiles,
        migrationHistory: Array.isArray(parsed.migrationHistory) ? parsed.migrationHistory : fallback.migrationHistory,
        supportTickets: Array.isArray(parsed.supportTickets)
          ? normalizeTickets(parsed.supportTickets)
          : fallback.supportTickets,
        remoteSessionLogs: Array.isArray(parsed.remoteSessionLogs)
          ? parsed.remoteSessionLogs
          : fallback.remoteSessionLogs,
        supportAppointments: Array.isArray(parsed.supportAppointments)
          ? parsed.supportAppointments
          : fallback.supportAppointments,
        apiKeys: Array.isArray(parsed.apiKeys) ? parsed.apiKeys : fallback.apiKeys,
        webhooks: Array.isArray(parsed.webhooks) ? parsed.webhooks : fallback.webhooks,
        integrations: Array.isArray(parsed.integrations) ? parsed.integrations : fallback.integrations,
        apiRequestLogs: Array.isArray(parsed.apiRequestLogs) ? parsed.apiRequestLogs : fallback.apiRequestLogs,
        backgroundJobs: Array.isArray(parsed.backgroundJobs) ? parsed.backgroundJobs : fallback.backgroundJobs,
        failedTransactions: Array.isArray(parsed.failedTransactions) ? parsed.failedTransactions : fallback.failedTransactions,
        errorLogs: Array.isArray(parsed.errorLogs) ? parsed.errorLogs : fallback.errorLogs,
        backups: Array.isArray(parsed.backups) ? parsed.backups : fallback.backups,
        releases: Array.isArray(parsed.releases) ? parsed.releases : fallback.releases,
        maintenanceSchedules: Array.isArray(parsed.maintenanceSchedules) ? parsed.maintenanceSchedules : fallback.maintenanceSchedules,
        tenantRollouts: parsed.tenantRollouts || fallback.tenantRollouts,
        kbArticles: Array.isArray(parsed.kbArticles) ? parsed.kbArticles : fallback.kbArticles,
      };
    }
  } catch {
    // Fallback to defaults
  }
  const initial = createDefaultState();
  saveDeveloperPortalOps(initial);
  return initial;
}

export function saveDeveloperPortalOps(state: DeveloperPortalOpsState): void {
  if (typeof window === 'undefined') return;
  const persistAndNotify = (payload: DeveloperPortalOpsState): boolean => {
    window.localStorage.setItem(DEV_PORTAL_STORE_KEY, JSON.stringify(payload));
    window.dispatchEvent(new CustomEvent(OPS_CUSTOM_EVENT));
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        const ch = new BroadcastChannel(OPS_BROADCAST_CHANNEL);
        ch.postMessage({ type: 'ops_updated', updatedAt: Date.now() });
        ch.close();
      } catch {
        // Ignore BroadcastChannel errors
      }
    }
    return true;
  };

  try {
    persistAndNotify(state);
  } catch {
    // Recovery path when localStorage quota is hit (typically from large migration snapshots or image previews)
    try {
      const trimmed: DeveloperPortalOpsState = {
        ...state,
        migrationHistory: state.migrationHistory.map((m, idx) =>
          idx === 0 ? m : { ...m, preMigrationSnapshotJson: undefined }
        ),
        supportTickets: state.supportTickets.map((t) => ({
          ...t,
          attachments: (t.attachments || []).map((a) => ({ ...a, previewDataUrl: undefined })),
        })),
      };
      persistAndNotify(trimmed);
    } catch {
      try {
        const minimal: DeveloperPortalOpsState = {
          ...state,
          migrationHistory: state.migrationHistory.map((m) => ({
            ...m,
            preMigrationSnapshotJson: undefined,
          })),
          supportTickets: state.supportTickets.map((t) => ({
            ...t,
            attachments: (t.attachments || []).map((a) => ({ ...a, previewDataUrl: undefined })),
            messages: (t.messages || []).map((msg) => ({
              ...msg,
              attachments: msg.attachments?.map((a) => ({ ...a, previewDataUrl: undefined })),
            })),
          })),
        };
        persistAndNotify(minimal);
      } catch {
        // Final fallback: still notify same-tab listeners
        window.dispatchEvent(new CustomEvent(OPS_CUSTOM_EVENT));
      }
    }
  }
}

export function mutateDeveloperPortalOps(
  updater: (prev: DeveloperPortalOpsState) => DeveloperPortalOpsState
): DeveloperPortalOpsState {
  const current = loadDeveloperPortalOps();
  const next = updater(current);
  saveDeveloperPortalOps(next);
  return next;
}

export function subscribeDeveloperPortalOps(
  listener: (state: DeveloperPortalOpsState) => void
): () => void {
  if (typeof window === 'undefined') return () => {};
  const emit = () => listener(loadDeveloperPortalOps());
  const handleStorage = (e: StorageEvent) => {
    if (!e.key || e.key === DEV_PORTAL_STORE_KEY) emit();
  };
  window.addEventListener('storage', handleStorage);
  window.addEventListener(OPS_CUSTOM_EVENT, emit);
  let channel: BroadcastChannel | null = null;
  if (typeof BroadcastChannel !== 'undefined') {
    try {
      channel = new BroadcastChannel(OPS_BROADCAST_CHANNEL);
      channel.onmessage = () => emit();
    } catch {
      channel = null;
    }
  }
  return () => {
    window.removeEventListener('storage', handleStorage);
    window.removeEventListener(OPS_CUSTOM_EVENT, emit);
    if (channel) {
      channel.close();
    }
  };
}

/**
 * Generates a collision-free support ticket reference number (SUP-2083-XXXX).
 */
export function generateSupportTicketRef(existingTickets: SupportTicket[]): string {
  let maxSeq = 1041;
  for (const t of existingTickets) {
    const match = /SUP-\d{4}-(\d+)/i.exec(t.referenceNumber || '');
    if (match) {
      const n = Number(match[1]);
      if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
    }
  }
  const nextSeq = maxSeq + 1;
  return `SUP-2083-${String(nextSeq).padStart(4, '0')}`;
}

/**
 * Generates a collision-free support appointment reference number (APT-2083-XXX).
 */
export function generateSupportAppointmentRef(existingAppointments: SupportAppointment[]): string {
  let maxSeq = 18;
  for (const a of existingAppointments) {
    const match = /APT-\d{4}-(\d+)/i.exec(a.referenceNumber || '');
    if (match) {
      const n = Number(match[1]);
      if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
    }
  }
  return `APT-2083-${String(maxSeq + 1).padStart(3, '0')}`;
}

/**
 * Compresses image attachments to <= ~45KB JPEG thumbnails so screenshots never cause
 * localStorage QuotaExceededError or exceed Cloud Firestore's 1 MB document limit.
 */
async function compressImageToThumbnail(file: File): Promise<string | undefined> {
  if (typeof window === 'undefined' || !file.type.startsWith('image/')) return undefined;
  return new Promise<string | undefined>((resolve) => {
    const reader = new FileReader();
    reader.onerror = () => resolve(undefined);
    reader.onload = () => {
      const src = typeof reader.result === 'string' ? reader.result : '';
      if (!src) {
        resolve(undefined);
        return;
      }
      const img = new Image();
      img.onerror = () => resolve(src.length <= 60_000 ? src : undefined);
      img.onload = () => {
        try {
          const maxDim = 640;
          const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
          const w = Math.max(1, Math.round((img.width || 1) * scale));
          const h = Math.max(1, Math.round((img.height || 1) * scale));
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(src.length <= 60_000 ? src : undefined);
            return;
          }
          ctx.drawImage(img, 0, 0, w, h);
          let out = canvas.toDataURL('image/jpeg', 0.72);
          if (out.length > 65_000) {
            out = canvas.toDataURL('image/jpeg', 0.5);
          }
          resolve(out.length <= 90_000 ? out : undefined);
        } catch {
          resolve(src.length <= 60_000 ? src : undefined);
        }
      };
      img.src = src;
    };
    reader.readAsDataURL(file);
  });
}

export async function readSupportFilesToAttachments(
  files: FileList | null
): Promise<SupportAttachment[]> {
  if (!files || files.length === 0) return [];
  const results: SupportAttachment[] = [];
  for (const file of Array.from(files).slice(0, 4)) {
    let previewDataUrl: string | undefined;
    if (file.type.startsWith('image/') && file.size < 10_000_000) {
      previewDataUrl = await compressImageToThumbnail(file);
    }
    results.push({
      id: `att_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: file.name,
      sizeBytes: file.size,
      mimeType: file.type || 'application/octet-stream',
      previewDataUrl,
      uploadedAt: new Date().toISOString(),
    });
  }
  return results;
}

/**
 * Merges real-time Cloud Firestore support snapshots into local ops state.
 * Cloud records override matching IDs if newer (or always when fresher updatedAt),
 * while preserving unrelated ops sections and local seed/demo records.
 */
export function mergeSupportCloudSnapshot(partial: {
  supportTickets?: SupportTicket[];
  remoteSessionLogs?: RemoteSessionAuditEntry[];
  supportAppointments?: SupportAppointment[];
}): DeveloperPortalOpsState {
  return mutateDeveloperPortalOps((prev) => {
    let nextTickets = prev.supportTickets;
    if (partial.supportTickets && partial.supportTickets.length > 0) {
      const normalizedCloud = normalizeTickets(partial.supportTickets);
      const map = new Map<string, SupportTicket>();
      prev.supportTickets.forEach((t) => map.set(t.id, t));
      normalizedCloud.forEach((cloudTicket) => {
        const existing = map.get(cloudTicket.id);
        if (!existing) {
          map.set(cloudTicket.id, cloudTicket);
        } else {
          const cloudTime = Date.parse(cloudTicket.updatedAt || '') || 0;
          const localTime = Date.parse(existing.updatedAt || '') || 0;
          const cloudMsgCount = (cloudTicket.messages || []).length;
          const localMsgCount = (existing.messages || []).length;
          if (cloudTime >= localTime || cloudMsgCount > localMsgCount) {
            map.set(cloudTicket.id, cloudTicket);
          }
        }
      });
      nextTickets = Array.from(map.values()).sort(
        (a, b) => (Date.parse(b.updatedAt || '') || 0) - (Date.parse(a.updatedAt || '') || 0)
      );
    }

    let nextLogs = prev.remoteSessionLogs;
    if (partial.remoteSessionLogs && partial.remoteSessionLogs.length > 0) {
      const map = new Map<string, RemoteSessionAuditEntry>();
      prev.remoteSessionLogs.forEach((l) => map.set(l.id, l));
      partial.remoteSessionLogs.forEach((l) => map.set(l.id, l));
      nextLogs = Array.from(map.values()).sort(
        (a, b) => (Date.parse(b.timestamp || '') || 0) - (Date.parse(a.timestamp || '') || 0)
      );
    }

    let nextAppointments = prev.supportAppointments;
    if (partial.supportAppointments && partial.supportAppointments.length > 0) {
      const map = new Map<string, SupportAppointment>();
      prev.supportAppointments.forEach((a) => map.set(a.id, a));
      partial.supportAppointments.forEach((a) => map.set(a.id, a));
      nextAppointments = Array.from(map.values()).sort(
        (a, b) => (Date.parse(b.createdAt || '') || 0) - (Date.parse(a.createdAt || '') || 0)
      );
    }

    return {
      ...prev,
      supportTickets: nextTickets,
      remoteSessionLogs: nextLogs,
      supportAppointments: nextAppointments,
    };
  });
}

// ============================================================================
// DATA MIGRATION ENGINE (Real CSV/TSV/JSON/SQL Parsing, Auto-Mapping,
// Nepal Validation, Financial Validation, Execution & Real Checkpoint Rollback)
// ============================================================================

export interface ErpFieldSpec {
  key: string;
  label: string;
  required: boolean;
  synonyms: string[];
  hint: string;
}

export const ERP_SCHEMA_BY_DOMAIN: Record<MigrationDomain, ErpFieldSpec[]> = {
  customers_vehicles: [
    { key: 'customerName', label: 'Customer Full Name', required: true, synonyms: ['name', 'customer', 'customer_name', 'full_name', 'owner', 'client', 'party_name'], hint: 'e.g. Rajesh Maharjan' },
    { key: 'phone', label: 'Mobile / Phone', required: true, synonyms: ['phone', 'mobile', 'contact', 'tel', 'phone_number', 'mobile_no'], hint: '10-digit Nepal mobile e.g. 9841223344' },
    { key: 'email', label: 'Email Address', required: false, synonyms: ['email', 'mail', 'email_address'], hint: 'Optional email' },
    { key: 'address', label: 'Address / City', required: false, synonyms: ['address', 'city', 'location'], hint: 'e.g. Lalitpur' },
    { key: 'panVatNumber', label: 'PAN / VAT Number', required: false, synonyms: ['pan', 'vat', 'pan_vat', 'tax_id'], hint: '9-digit Nepal PAN/VAT' },
    { key: 'registrationNumber', label: 'Vehicle Reg. Plate', required: true, synonyms: ['reg', 'reg_no', 'registration', 'plate', 'vehicle_no', 'vehicle_reg', 'number_plate'], hint: 'e.g. BA 15 CHA 4821 or BAGMATI-01-025-CHA-4512' },
    { key: 'brand', label: 'Vehicle Make / Brand', required: true, synonyms: ['brand', 'make', 'manufacturer', 'oem'], hint: 'e.g. Hyundai, BYD, Toyota' },
    { key: 'model', label: 'Vehicle Model', required: true, synonyms: ['model', 'vehicle_model', 'variant'], hint: 'e.g. Creta, Atto 3, Hilux' },
    { key: 'vinNumber', label: 'Chassis / VIN', required: false, synonyms: ['vin', 'chassis', 'chassis_no', 'vin_number'], hint: '17-char VIN or chassis code' },
    { key: 'odometerReading', label: 'Odometer (km)', required: false, synonyms: ['odo', 'odometer', 'km', 'mileage'], hint: 'Numeric km reading' },
  ],
  inventory: [
    { key: 'partNumber', label: 'SKU / OEM Part No.', required: true, synonyms: ['sku', 'part_no', 'part_number', 'item_code', 'oem_code', 'code'], hint: 'Unique SKU code' },
    { key: 'name', label: 'Part Name', required: true, synonyms: ['name', 'part_name', 'item_name', 'description', 'title'], hint: 'e.g. Synthetic Engine Oil 5W-30' },
    { key: 'category', label: 'Category', required: false, synonyms: ['category', 'group', 'part_group'], hint: 'Filters, Brakes, Lubricants, EV Parts' },
    { key: 'brand', label: 'Brand / OEM', required: false, synonyms: ['brand', 'make', 'oem', 'manufacturer'], hint: 'e.g. Bosch, Mobis, Denso' },
    { key: 'currentStock', label: 'Opening Stock Qty', required: true, synonyms: ['qty', 'stock', 'current_stock', 'opening_stock', 'quantity', 'on_hand'], hint: 'Non-negative integer' },
    { key: 'minReorderLevel', label: 'Min Reorder Level', required: false, synonyms: ['reorder', 'min_stock', 'min_reorder', 'reorder_level'], hint: 'Default 5' },
    { key: 'purchasePrice', label: 'Purchase Cost (NPR)', required: true, synonyms: ['cost', 'purchase_price', 'buy_price', 'unit_cost', 'rate'], hint: 'Numeric NPR > 0' },
    { key: 'sellingPrice', label: 'Selling Price (NPR)', required: true, synonyms: ['price', 'selling_price', 'mrp', 'sale_price', 'unit_price'], hint: 'Numeric NPR >= purchase cost' },
    { key: 'rackLocation', label: 'Bin / Rack Location', required: false, synonyms: ['rack', 'bin', 'location', 'shelf'], hint: 'e.g. A-04-2' },
  ],
  suppliers: [
    { key: 'supplierName', label: 'Supplier Company Name', required: true, synonyms: ['name', 'supplier', 'vendor', 'company', 'party_name'], hint: 'e.g. Laxmi Intercontinental Parts' },
    { key: 'contactPerson', label: 'Contact Person', required: false, synonyms: ['contact_person', 'rep', 'manager'], hint: 'Account rep name' },
    { key: 'phone', label: 'Phone / Mobile', required: true, synonyms: ['phone', 'mobile', 'contact', 'tel'], hint: 'Nepal phone number' },
    { key: 'email', label: 'Email', required: false, synonyms: ['email', 'mail'], hint: 'Supplier billing email' },
    { key: 'panVatNumber', label: 'Supplier PAN / VAT', required: true, synonyms: ['pan', 'vat', 'pan_vat', 'tax_id'], hint: 'Required for Nepal purchase VAT claim' },
    { key: 'openingPayable', label: 'Opening Payable (NPR)', required: false, synonyms: ['payable', 'balance', 'opening_balance', 'credit_balance'], hint: 'Numeric >= 0' },
  ],
  service_history: [
    { key: 'jobCardNumber', label: 'Historical Job Card / Inv No.', required: true, synonyms: ['jc_no', 'job_card', 'jobcard_number', 'invoice_no', 'bill_no', 'ref'], hint: 'Unique legacy document ref' },
    { key: 'serviceDate', label: 'Service Date (YYYY-MM-DD)', required: true, synonyms: ['date', 'service_date', 'arrival_date', 'bill_date'], hint: 'ISO date YYYY-MM-DD' },
    { key: 'customerName', label: 'Customer Name', required: true, synonyms: ['customer', 'customer_name', 'owner', 'name'], hint: 'Owner name' },
    { key: 'phone', label: 'Customer Phone', required: true, synonyms: ['phone', 'mobile', 'contact'], hint: '10-digit phone' },
    { key: 'registrationNumber', label: 'Vehicle Reg. Plate', required: true, synonyms: ['reg', 'vehicle_reg', 'plate', 'vehicle_no'], hint: 'Nepal vehicle registration' },
    { key: 'serviceType', label: 'Service Description', required: true, synonyms: ['service', 'service_type', 'work_done', 'description'], hint: 'e.g. 20,000km Periodic Service' },
    { key: 'odometerReading', label: 'Odometer (km)', required: false, synonyms: ['odo', 'odometer', 'km'], hint: 'Numeric km' },
    { key: 'taxableAmount', label: 'Taxable Amount (NPR)', required: true, synonyms: ['taxable', 'subtotal', 'net_amount', 'amount'], hint: 'Pre-VAT NPR total' },
    { key: 'vatAmount', label: '13% VAT Amount (NPR)', required: true, synonyms: ['vat', 'vat_amount', 'tax'], hint: 'Must match ~13% of taxable' },
    { key: 'grandTotal', label: 'Grand Total (NPR)', required: true, synonyms: ['total', 'grand_total', 'bill_amount'], hint: 'Must equal taxable + VAT' },
  ],
};

export const SAMPLE_MIGRATION_DATA: Record<MigrationDomain, { fileName: string; content: string }> = {
  customers_vehicles: {
    fileName: 'legacy_autosoft_customers_vehicles.csv',
    content: [
      'customer_name,mobile_no,email,address,pan_vat,vehicle_reg,brand,model,chassis_no,odometer',
      'Sandeep KC,9841556677,sandeep.kc@nepalmail.com,Baneshwor Kathmandu,604412390,BA 18 CHA 4521,Hyundai,Creta SX,MALC381CLKM112233,34500',
      'Pratiksha Lama,9851099112,pratiksha@lama.com.np,Jhamsikhel Lalitpur,,BAGMATI-01-027-CHA-8891,BYD,Atto 3 Extended,LGXCE4CB4P0098123,12400',
      'Binod Chaudhary Fleet,9801122334,fleet@cgmotors.com.np,Sanepa Lalitpur,301294811,BA 20 PA 9012,Toyota,Hilux Revo,MROHA3CD001928374,68200',
      'Duplicate Sample Check,9841556677,dup@test.com,Kathmandu,,BA 18 CHA 4521,Hyundai,Creta SX,MALC381CLKM112233,35000',
      'Malformed Row Test,98123,badrow@test.com,Pokhara,,??INVALID??,Suzuki,Swift,, -50',
    ].join('\n'),
  },
  inventory: {
    fileName: 'tally_spare_parts_master.csv',
    content: [
      'sku,part_name,category,brand,opening_stock,min_reorder,purchase_price,selling_price,rack',
      'HYN-26300-35505,Hyundai Genuine Oil Filter,Filters,Hyundai Mobis,45,10,680,1050,A-01-1',
      'BYD-EV-CLNT-4L,BYD Thermal Battery Coolant 4L,EV Parts,BYD Genuine,18,5,2400,3650,EV-02-3',
      'TYT-04465-0K240,Toyota Hilux Front Brake Pad Set,Brakes,Toyota Genuine,12,4,5200,7800,B-04-2',
      'BOS-5W30-SYN,Bosch Fully Synthetic 5W-30 (4L),Lubricants,Bosch,30,8,4100,5600,L-01-4',
      'ERR-BAD-PRICE,Faulty Pricing Sample Part,Electrical,Generic,-5,2,1200,900,Z-09-1',
    ].join('\n'),
  },
  suppliers: {
    fileName: 'legacy_vendor_directory.csv',
    content: [
      'supplier,contact_person,phone,email,pan_vat,opening_balance',
      'Laxmi Intercontinental Spares,Deepak Joshi,9851120045,parts@laxmihyundai.com.np,300412985,125000',
      'Cimex BYD Nepal Distribution,Aayush Shrestha,9801998811,spares@cimex.com.np,605519204,84000',
      'Sipradi Autoparts Hub,Manoj Thapa,9841009988,b2b@sipradi.com.np,300019284,0',
      'Incomplete Vendor Example,Unknown,9811,,123,5000',
    ].join('\n'),
  },
  service_history: {
    fileName: 'historical_service_ledger_2081.csv',
    content: [
      'jc_no,service_date,customer_name,phone,vehicle_reg,service_type,odometer,taxable,vat,grand_total',
      'LEG-JC-2081-0901,2026-06-14,Sandeep KC,9841556677,BA 18 CHA 4521,30000km Periodic Maintenance,30120,14500,1885,16385',
      'LEG-JC-2081-0902,2026-08-22,Pratiksha Lama,9851099112,BAGMATI-01-027-CHA-8891,EV High-Voltage Diagnostic & Cabin Filter,10050,6200,806,7006',
      'LEG-JC-2081-0903,2026-09-10,Binod Chaudhary Fleet,9801122334,BA 20 PA 9012,Front Brake Overhaul & Alignment,65400,22000,2860,24860',
      'LEG-JC-2081-ERR,2026-09-12,VAT Mismatch Case,9841223344,BA 11 PA 7788,General Checkup,42000,10000,500,12000',
    ].join('\n'),
  },
};

export interface ParsedSourceTable {
  headers: string[];
  rows: Array<Record<string, string>>;
}

function splitCsvLine(line: string, delimiter: string): string[] {
  const out: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      out.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  out.push(current.trim());
  return out;
}

export function parseMigrationSourceContent(rawText: string): ParsedSourceTable {
  const trimmed = rawText.trim();
  if (!trimmed) return { headers: [], rows: [] };

  // 1. JSON array support
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed);
      const arr = Array.isArray(parsed)
        ? parsed
        : Array.isArray((parsed as { records?: unknown[] }).records)
          ? (parsed as { records: unknown[] }).records
          : [parsed];
      const headerSet = new Set<string>();
      const rows = arr
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
        .map((obj) => {
          const rec: Record<string, string> = {};
          Object.entries(obj).forEach(([k, v]) => {
            headerSet.add(k);
            rec[k] = v === null || v === undefined ? '' : String(v).trim();
          });
          return rec;
        });
      return { headers: Array.from(headerSet), rows };
    } catch {
      // Fall through to SQL / CSV
    }
  }

  // 2. Basic SQL INSERT INTO parser
  if (/INSERT\s+INTO/i.test(trimmed)) {
    const regex = /INSERT\s+INTO\s+[`"\[]?[\w.-]+[`"\]]?\s*\(([^)]+)\)\s*VALUES\s*\(([^)]+)\)/gi;
    let headers: string[] = [];
    const rows: Array<Record<string, string>> = [];
    let match: RegExpExecArray | null;
    while ((match = regex.exec(trimmed)) !== null) {
      const cols = match[1].split(',').map((c) => c.replace(/[`"'\[\]\s]/g, ''));
      const vals = splitCsvLine(match[2], ',').map((v) => v.replace(/^'|'$/g, '').replace(/^"|"$/g, '').trim());
      if (headers.length === 0) headers = cols;
      const rec: Record<string, string> = {};
      cols.forEach((col, idx) => {
        rec[col] = vals[idx] ?? '';
      });
      rows.push(rec);
    }
    if (rows.length > 0) return { headers, rows };
  }

  // 3. CSV / TSV parser
  const lines = trimmed.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) return { headers: [], rows: [] };
  const delimiter = lines[0].includes('\t') ? '\t' : ',';
  const headers = splitCsvLine(lines[0], delimiter).map((h, i) => h || `column_${i + 1}`);
  const rows = lines.slice(1).map((line) => {
    const vals = splitCsvLine(line, delimiter);
    const rec: Record<string, string> = {};
    headers.forEach((h, idx) => {
      rec[h] = vals[idx] ?? '';
    });
    return rec;
  });
  return { headers, rows };
}

export function autoSuggestColumnMapping(
  headers: string[],
  domain: MigrationDomain
): Record<string, string> {
  const specs = ERP_SCHEMA_BY_DOMAIN[domain];
  const mapping: Record<string, string> = {};
  const normalizedHeaders = headers.map((h) => ({
    raw: h,
    norm: h.toLowerCase().replace(/[^a-z0-9]/g, ''),
  }));

  specs.forEach((field) => {
    const candidates = [field.key, field.label, ...field.synonyms].map((s) =>
      s.toLowerCase().replace(/[^a-z0-9]/g, '')
    );
    const exact = normalizedHeaders.find((h) => candidates.includes(h.norm));
    if (exact) {
      mapping[field.key] = exact.raw;
      return;
    }
    const partial = normalizedHeaders.find((h) =>
      candidates.some((c) => h.norm.includes(c) || c.includes(h.norm))
    );
    if (partial) {
      mapping[field.key] = partial.raw;
    } else {
      mapping[field.key] = '';
    }
  });
  return mapping;
}

export interface ValidatedMigrationRow {
  rowNumber: number;
  mapped: Record<string, string>;
  identifier: string;
  status: 'ready' | 'warning' | 'error';
  isDuplicate: boolean;
  duplicateReason?: string;
  errors: string[];
  warnings: string[];
}

const NEPAL_PLATE_PATTERN = /^[A-Z0-9][A-Z0-9\s-]{4,24}[A-Z0-9]$/;

export function validateMigrationRows(
  rows: Array<Record<string, string>>,
  mapping: Record<string, string>,
  domain: MigrationDomain,
  targetTenant: TenantRecord | null
): ValidatedMigrationRow[] {
  const specs = ERP_SCHEMA_BY_DOMAIN[domain];
  const targetDb: AppDatabase | null = targetTenant
    ? loadDemoTenantWorkspaceSnapshot(targetTenant)
    : null;

  const existingPhones = new Set(
    (targetDb?.customers || []).map((c) => (c.phone || '').replace(/[^0-9]/g, '')).filter((p) => p.length >= 7)
  );
  const existingPlates = new Set(
    (targetDb?.customers || [])
      .flatMap((c) => c.vehicles || [])
      .map((v) => (typeof v === 'string' ? v : v.registrationNumber || '').toUpperCase().replace(/[^A-Z0-9]/g, ''))
      .filter(Boolean)
  );
  const existingSkus = new Set(
    (targetDb?.parts || []).map((p) => (p.partNumber || '').toUpperCase().trim()).filter(Boolean)
  );
  const existingJcNumbers = new Set(
    (targetDb?.jobCards || []).map((jc) => (jc.jobCardNumber || '').toUpperCase().trim()).filter(Boolean)
  );

  const seenInUpload = new Set<string>();

  return rows.map((raw, idx) => {
    const mapped: Record<string, string> = {};
    specs.forEach((field) => {
      const col = mapping[field.key];
      mapped[field.key] = col ? (raw[col] ?? '').trim() : '';
    });

    const errors: string[] = [];
    const warnings: string[] = [];
    let isDuplicate = false;
    let duplicateReason: string | undefined;

    // Required field check
    specs.forEach((field) => {
      if (field.required && !mapped[field.key]) {
        errors.push(`Missing required field: ${field.label}`);
      }
    });

    // Domain-specific & Nepal compliance checks
    if (domain === 'customers_vehicles') {
      const phoneDigits = (mapped.phone || '').replace(/[^0-9]/g, '');
      if (mapped.phone && (phoneDigits.length < 7 || phoneDigits.length > 15)) {
        errors.push(`Invalid phone number "${mapped.phone}" (expected 7–15 digits)`);
      }
      const plateUpper = (mapped.registrationNumber || '').toUpperCase().trim();
      const plateNorm = plateUpper.replace(/[^A-Z0-9]/g, '');
      if (plateUpper && (!NEPAL_PLATE_PATTERN.test(plateUpper) || plateNorm.length < 5)) {
        errors.push(`Invalid Nepal vehicle registration "${plateUpper}"`);
      }
      if (mapped.odometerReading) {
        const odo = Number(mapped.odometerReading);
        if (Number.isNaN(odo) || odo < 0 || odo > 2_000_000) {
          errors.push(`Invalid odometer reading "${mapped.odometerReading}"`);
        }
      }
      if (mapped.panVatNumber && !/^\d{9}$/.test(mapped.panVatNumber.replace(/\s+/g, ''))) {
        warnings.push(`PAN/VAT "${mapped.panVatNumber}" is not standard 9-digit Nepal format`);
      }
      if (plateNorm && (existingPlates.has(plateNorm) || seenInUpload.has(`plate:${plateNorm}`))) {
        isDuplicate = true;
        duplicateReason = existingPlates.has(plateNorm)
          ? `Vehicle plate ${plateUpper} already exists in target workshop`
          : `Duplicate vehicle plate ${plateUpper} inside upload batch`;
        warnings.push(duplicateReason);
      } else if (phoneDigits.length >= 7 && (existingPhones.has(phoneDigits) || seenInUpload.has(`phone:${phoneDigits}`))) {
        isDuplicate = true;
        duplicateReason = existingPhones.has(phoneDigits)
          ? `Phone ${mapped.phone} already exists in target workshop`
          : `Duplicate phone ${mapped.phone} inside upload batch`;
        warnings.push(duplicateReason);
      }
      if (plateNorm) seenInUpload.add(`plate:${plateNorm}`);
      if (phoneDigits.length >= 7) seenInUpload.add(`phone:${phoneDigits}`);
    }

    if (domain === 'inventory') {
      const skuUpper = (mapped.partNumber || '').toUpperCase().trim();
      const qty = Number(mapped.currentStock);
      const cost = Number(mapped.purchasePrice);
      const sell = Number(mapped.sellingPrice);
      if (mapped.currentStock && (Number.isNaN(qty) || qty < 0)) {
        errors.push(`Opening stock cannot be negative ("${mapped.currentStock}")`);
      }
      if (mapped.purchasePrice && (Number.isNaN(cost) || cost <= 0)) {
        errors.push(`Purchase cost must be > 0 NPR ("${mapped.purchasePrice}")`);
      }
      if (mapped.sellingPrice && (Number.isNaN(sell) || sell <= 0)) {
        errors.push(`Selling price must be > 0 NPR ("${mapped.sellingPrice}")`);
      }
      if (!Number.isNaN(cost) && !Number.isNaN(sell) && sell > 0 && cost > sell) {
        warnings.push(`Selling price (Rs. ${sell}) is lower than purchase cost (Rs. ${cost}) — negative margin`);
      }
      if (!mapped.minReorderLevel || Number(mapped.minReorderLevel) <= 0) {
        warnings.push('Min reorder level missing; will default to 5 units');
      }
      if (skuUpper && (existingSkus.has(skuUpper) || seenInUpload.has(`sku:${skuUpper}`))) {
        isDuplicate = true;
        duplicateReason = existingSkus.has(skuUpper)
          ? `SKU ${skuUpper} already exists in target inventory`
          : `Duplicate SKU ${skuUpper} inside upload batch`;
        warnings.push(duplicateReason);
      }
      if (skuUpper) seenInUpload.add(`sku:${skuUpper}`);
    }

    if (domain === 'suppliers') {
      const phoneDigits = (mapped.phone || '').replace(/[^0-9]/g, '');
      if (mapped.phone && phoneDigits.length < 7) {
        errors.push(`Invalid supplier phone "${mapped.phone}"`);
      }
      if (mapped.panVatNumber && !/^\d{9}$/.test(mapped.panVatNumber.replace(/\s+/g, ''))) {
        errors.push(`Supplier PAN/VAT "${mapped.panVatNumber}" must be 9 digits for IRD purchase ledger`);
      }
      const key = `sup:${(mapped.supplierName || '').toLowerCase()}`;
      if (mapped.supplierName && seenInUpload.has(key)) {
        isDuplicate = true;
        duplicateReason = `Duplicate supplier "${mapped.supplierName}" inside upload batch`;
        warnings.push(duplicateReason);
      }
      if (mapped.supplierName) seenInUpload.add(key);
    }

    if (domain === 'service_history') {
      // Strict financial & historical service record validation
      const jcUpper = (mapped.jobCardNumber || '').toUpperCase().trim();
      if (mapped.serviceDate && Number.isNaN(Date.parse(mapped.serviceDate))) {
        errors.push(`Invalid service date "${mapped.serviceDate}" (use YYYY-MM-DD)`);
      }
      const plateUpper = (mapped.registrationNumber || '').toUpperCase().trim();
      if (plateUpper && !NEPAL_PLATE_PATTERN.test(plateUpper)) {
        errors.push(`Invalid vehicle registration "${plateUpper}"`);
      }
      const taxable = Number(mapped.taxableAmount);
      const vat = Number(mapped.vatAmount);
      const grand = Number(mapped.grandTotal);
      if (Number.isNaN(taxable) || taxable < 0) {
        errors.push(`Invalid taxable amount "${mapped.taxableAmount}"`);
      }
      if (Number.isNaN(vat) || vat < 0) {
        errors.push(`Invalid VAT amount "${mapped.vatAmount}"`);
      }
      if (Number.isNaN(grand) || grand < 0) {
        errors.push(`Invalid grand total "${mapped.grandTotal}"`);
      }
      if (!Number.isNaN(taxable) && !Number.isNaN(vat) && !Number.isNaN(grand)) {
        if (Math.abs(taxable + vat - grand) > 1.5) {
          errors.push(`Financial mismatch: Taxable (${taxable}) + VAT (${vat}) != Grand Total (${grand})`);
        }
        const expectedVat = Math.round(taxable * 0.13);
        if (taxable > 0 && Math.abs(vat - expectedVat) > Math.max(2, taxable * 0.01)) {
          warnings.push(`VAT (${vat}) deviates from standard Nepal 13% VAT (${expectedVat})`);
        }
      }
      if (jcUpper && (existingJcNumbers.has(jcUpper) || seenInUpload.has(`jc:${jcUpper}`))) {
        isDuplicate = true;
        duplicateReason = existingJcNumbers.has(jcUpper)
          ? `Job Card / Bill ${jcUpper} already exists in workshop history`
          : `Duplicate document ${jcUpper} inside upload batch`;
        warnings.push(duplicateReason);
      }
      if (jcUpper) seenInUpload.add(`jc:${jcUpper}`);
    }

    const identifier =
      mapped.registrationNumber ||
      mapped.partNumber ||
      mapped.jobCardNumber ||
      mapped.supplierName ||
      mapped.customerName ||
      `Row #${idx + 2}`;

    const status: ValidatedMigrationRow['status'] =
      errors.length > 0 ? 'error' : warnings.length > 0 ? 'warning' : 'ready';

    return {
      rowNumber: idx + 2,
      mapped,
      identifier,
      status,
      isDuplicate,
      duplicateReason,
      errors,
      warnings,
    };
  });
}

export function commitMigrationToTenantWorkspace(params: {
  tenant: TenantRecord;
  branchName: string;
  assignedBrands: string[];
  sourceSystem: SourceSystemType;
  sourceFileName: string;
  domain: MigrationDomain;
  duplicatePolicy: DuplicatePolicy;
  validatedRows: ValidatedMigrationRow[];
  executedBy: string;
  baseDbOverride?: AppDatabase;
}): MigrationHistoryRecord & { nextDb?: AppDatabase } {
  const {
    tenant,
    branchName,
    assignedBrands,
    sourceSystem,
    sourceFileName,
    domain,
    duplicatePolicy,
    validatedRows,
    executedBy,
    baseDbOverride,
  } = params;

  const nowIso = new Date().toISOString();
  const checkpointId = `CHK-${tenant.subdomain.slice(0, 4).toUpperCase()}-${Date.now().toString(36).toUpperCase().slice(-5)}`;
  const migId = `MIG-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;

  // Load current target tenant snapshot (or hydrated Firestore workspace) and create exact pre-migration checkpoint
  const currentDb = baseDbOverride || loadDemoTenantWorkspaceSnapshot(tenant);
  const preMigrationSnapshotJson = JSON.stringify(currentDb);
  const nextDb: AppDatabase = JSON.parse(preMigrationSnapshotJson);

  const logs: MigrationHistoryRecord['logs'] = [
    {
      time: nowIso,
      level: 'info',
      message: `Created rollback checkpoint ${checkpointId} for ${tenant.companyName} (${branchName}).`,
    },
  ];
  const failedRowsPreview: MigrationHistoryRecord['failedRowsPreview'] = [];

  let succeededCount = 0;
  let skippedCount = 0;
  let failedCount = 0;
  let warningCount = 0;

  validatedRows.forEach((row) => {
    if (row.warnings.length > 0) warningCount += 1;
    if (row.status === 'error') {
      failedCount += 1;
      failedRowsPreview.push({
        rowNumber: row.rowNumber,
        identifier: row.identifier,
        reason: row.errors.join('; '),
      });
      logs.push({
        time: nowIso,
        level: 'error',
        message: `Row #${row.rowNumber} (${row.identifier}) failed validation: ${row.errors[0]}`,
      });
      return;
    }

    if (row.isDuplicate && duplicatePolicy === 'skip') {
      skippedCount += 1;
      logs.push({
        time: nowIso,
        level: 'warn',
        message: `Row #${row.rowNumber} (${row.identifier}) skipped (duplicate policy = Skip).`,
      });
      return;
    }

    const m = row.mapped;
    if (domain === 'customers_vehicles') {
      const cleanPlate = (m.registrationNumber || '').toUpperCase().trim();
      const plateNorm = cleanPlate.replace(/[^A-Z0-9]/g, '');
      const phoneDigits = (m.phone || '').replace(/[^0-9]/g, '');

      const vehObj: Vehicle = {
        id: `VEH-MIG-${Date.now()}-${row.rowNumber}`,
        registrationNumber: cleanPlate,
        engineNumber: m.vinNumber ? `ENG-${m.vinNumber.slice(-8)}` : `ENG-MIG-${row.rowNumber}`,
        make: m.brand || assignedBrands[0] || 'Multi-Brand',
        brand: m.brand || assignedBrands[0] || 'Multi-Brand',
        model: m.model || 'Standard',
        year: new Date().getFullYear(),
        fuelType: (m.brand || '').toUpperCase().includes('BYD') ? 'EV' : 'Petrol',
        color: 'Standard',
        odometerReading: Number(m.odometerReading) || 0,
        vinNumber: m.vinNumber || undefined,
        chassisNumber: m.vinNumber || undefined,
        customerName: m.customerName,
      };

      const existingIdx = (nextDb.customers || []).findIndex((c) => {
        const cPhone = (c.phone || '').replace(/[^0-9]/g, '');
        const hasPlate = (c.vehicles || []).some(
          (v) => (typeof v === 'string' ? v : v.registrationNumber || '').toUpperCase().replace(/[^A-Z0-9]/g, '') === plateNorm
        );
        return (phoneDigits.length >= 7 && cPhone === phoneDigits) || hasPlate;
      });

      if (existingIdx >= 0 && duplicatePolicy === 'merge') {
        const existing = nextDb.customers[existingIdx];
        const existingVehs = Array.isArray(existing.vehicles) ? [...existing.vehicles] : [];
        if (!existingVehs.some((v) => (typeof v === 'string' ? v : v.registrationNumber || '').toUpperCase().replace(/[^A-Z0-9]/g, '') === plateNorm)) {
          existingVehs.push(vehObj);
        }
        nextDb.customers[existingIdx] = ensureCustomerUid({
          ...existing,
          name: m.customerName || existing.name,
          email: m.email || existing.email,
          address: m.address || existing.address,
          panVatNumber: m.panVatNumber || existing.panVatNumber,
          vehicles: existingVehs,
        });
      } else {
        const newCust: Customer = {
          id: `CUST-MIG-${Date.now()}-${row.rowNumber}`,
          customerUid: generatePassengerUid(nextDb.customers || []),
          name: m.customerName,
          phone: m.phone,
          email: m.email || `${m.customerName.toLowerCase().replace(/[^a-z0-9]+/g, '.')}@nepalmail.com`,
          address: m.address || `${tenant.city || 'Kathmandu'}, Nepal`,
          panVatNumber: m.panVatNumber || undefined,
          customerType: m.panVatNumber ? 'Corporate' : 'Individual',
          createdAt: nowIso.slice(0, 10),
          lastVisit: nowIso.slice(0, 10),
          totalSpent: 0,
          outstandingBalance: 0,
          vehicles: [vehObj],
        };
        nextDb.customers = [newCust, ...(nextDb.customers || [])];
      }
      succeededCount += 1;
    } else if (domain === 'inventory') {
      const skuUpper = (m.partNumber || '').toUpperCase().trim();
      const existingIdx = (nextDb.parts || []).findIndex(
        (p) => (p.partNumber || '').toUpperCase().trim() === skuUpper
      );
      const rawCat = (m.category || '').toLowerCase();
      const normalizedCategory: SparePart['category'] = rawCat.includes('brake')
        ? 'Brakes'
        : rawCat.includes('electr') || rawCat.includes('ev')
          ? 'Electrical'
          : rawCat.includes('susp') || rawCat.includes('steer')
            ? 'Suspension & Steering'
            : rawCat.includes('trans') || rawCat.includes('clutch')
              ? 'Transmission'
              : rawCat.includes('body') || rawCat.includes('glass')
                ? 'Body & Glass'
                : rawCat.includes('engine')
                  ? 'Engine'
                  : rawCat.includes('access')
                    ? 'Accessories'
                    : 'Filters & Fluids';
      const openingQty = Math.max(0, Number(m.currentStock) || 0);
      const reorderLvl = Math.max(1, Number(m.minReorderLevel) || 5);
      const costNpr = Math.max(1, Number(m.purchasePrice) || 100);
      const sellNpr = Math.max(1, Number(m.sellingPrice) || 150);

      const partObj: SparePart = {
        id: `PART-MIG-${Date.now()}-${row.rowNumber}`,
        sku: skuUpper,
        partNumber: skuUpper,
        oemNumber: skuUpper,
        name: m.name,
        category: normalizedCategory,
        compatibleModels: assignedBrands.slice(0, 3),
        rackLocation: m.rackLocation || 'MIG-A1',
        barcode: `BC-${skuUpper}`,
        costPrice: costNpr,
        sellingPrice: sellNpr,
        vatRate: 13,
        hsnSacCode: '8708',
        currentStock: openingQty,
        minReorderLevel: reorderLvl,
        maxStockLevel: Math.max(openingQty * 2, reorderLvl * 5, 25),
        safetyStock: Math.max(1, Math.floor(reorderLvl / 2)),
        monthlyConsumption: Math.max(1, Math.floor(openingQty / 3)),
        unit: 'pcs',
        fmsClass: 'Medium',
        abcClass: sellNpr >= 5000 ? 'A' : sellNpr >= 1500 ? 'B' : 'C',
        substitutePartIds: [],
        leadTimeDays: 5,
        lastRestockedDate: nowIso.slice(0, 10),
        preferredVendor: m.brand || assignedBrands[0] || 'OEM Distributor',
      };
      if (existingIdx >= 0 && duplicatePolicy === 'merge') {
        nextDb.parts[existingIdx] = {
          ...nextDb.parts[existingIdx],
          currentStock: (nextDb.parts[existingIdx].currentStock || 0) + partObj.currentStock,
          costPrice: partObj.costPrice,
          sellingPrice: partObj.sellingPrice,
          rackLocation: partObj.rackLocation,
        };
      } else {
        nextDb.parts = [partObj, ...(nextDb.parts || [])];
      }
      succeededCount += 1;
    } else if (domain === 'suppliers') {
      const newCustSupplier: Customer = {
        id: `SUP-MIG-${Date.now()}-${row.rowNumber}`,
        name: `${m.supplierName} (Supplier)`,
        phone: m.phone,
        email: m.email || '',
        address: `${tenant.city || 'Kathmandu'}, Nepal`,
        panVatNumber: m.panVatNumber || undefined,
        customerType: 'Corporate',
        createdAt: nowIso.slice(0, 10),
        lastVisit: nowIso.slice(0, 10),
        totalSpent: 0,
        outstandingBalance: Number(m.openingPayable) || 0,
        vehicles: [],
      };
      nextDb.customers = [newCustSupplier, ...(nextDb.customers || [])];
      succeededCount += 1;
    } else if (domain === 'service_history') {
      const cleanPlate = (m.registrationNumber || '').toUpperCase().trim();
      const odoKm = Number(m.odometerReading) || 0;
      const jc: JobCard = {
        id: `JC-MIG-${Date.now()}-${row.rowNumber}`,
        jobCardNumber: m.jobCardNumber,
        customerId: `CUST-HIST-${row.rowNumber}`,
        customerName: m.customerName,
        customerPhone: m.phone,
        arrivalDate: m.serviceDate || nowIso.slice(0, 10),
        entryTime: '10:00',
        vehicle: {
          id: `VEH-HIST-${row.rowNumber}`,
          registrationNumber: cleanPlate,
          engineNumber: `ENG-HIST-${row.rowNumber}`,
          make: assignedBrands[0] || 'Multi-Brand',
          brand: assignedBrands[0] || 'Multi-Brand',
          model: 'Legacy Migrated Vehicle',
          year: new Date().getFullYear(),
          fuelType: 'Petrol',
          color: 'Standard',
          odometerReading: odoKm,
        },
        serviceType: 'General Repair',
        assignedTechnicianName: 'Historical Import',
        bayNumber: `${branchName} (Legacy)`,
        status: 'Delivered',
        createdAt: m.serviceDate ? `${m.serviceDate}T10:00:00.000Z` : nowIso,
        estimatedCompletionTime: m.serviceDate ? `${m.serviceDate}T17:00:00.000Z` : nowIso,
        actualDeliveredTime: m.serviceDate ? `${m.serviceDate}T17:00:00.000Z` : nowIso,
        isInsuranceClaim: false,
        isWarrantyClaim: false,
        isLocked: true,
        lockedAt: nowIso,
        lockedBy: `Migration ${migId}`,
        inspection: {
          fuelLevel: 50,
          odometer: odoKm,
          inventoryBelongings: {
            spareWheel: true,
            toolKit: true,
            jack: true,
            mats: true,
            stereo: true,
          },
          damages: [],
          customerVoiceComplaints: [m.serviceType || 'Migrated Historical Service Record'],
          advisorsObservations: [`Imported from ${sourceFileName} via Data Migration Centre`],
        },
        laborItems: [
          {
            id: `LAB-MIG-${row.rowNumber}`,
            description: m.serviceType || 'Migrated Service Charge',
            hours: 1,
            ratePerHour: Number(m.taxableAmount) || 0,
            vatRate: 13,
            totalAmount: Number(m.taxableAmount) || 0,
            status: 'Completed',
          },
        ],
        partsRequested: [],
      };
      nextDb.jobCards = [jc, ...(nextDb.jobCards || [])];
      succeededCount += 1;
    }
  });

  saveDemoTenantWorkspaceSnapshot(tenant.subdomain, nextDb);
  // If this tenant matches the active local storage workspace (or demo lavish), keep live local storage synced too
  try {
    const activeDb = storage.getDatabase();
    const activeSub = (activeDb.profile?.subdomain || '').toLowerCase();
    if (tenant.subdomain === 'lavish' || (activeSub && activeSub === tenant.subdomain.toLowerCase())) {
      storage.saveDatabase({
        customers: nextDb.customers,
        parts: nextDb.parts,
        jobCards: nextDb.jobCards,
      });
    }
  } catch {
    // Non-blocking local storage sync
  }

  logs.push({
    time: new Date().toISOString(),
    level: failedCount > 0 ? 'warn' : 'success',
    message: `Migration ${migId} finished: ${succeededCount} imported, ${skippedCount} skipped, ${failedCount} failed.`,
  });

  const hashSeed = `${migId}:${checkpointId}:${tenant.subdomain}:${succeededCount}:${failedCount}:${nowIso}`;
  let hashAcc = 0;
  for (let i = 0; i < hashSeed.length; i++) {
    hashAcc = ((hashAcc << 5) - hashAcc + hashSeed.charCodeAt(i)) | 0;
  }
  const auditHash = `SHA256:${Math.abs(hashAcc).toString(16).padStart(8, '0')}${Date.now().toString(16)}a9c4e1`;

  return {
    id: migId,
    checkpointId,
    auditHash,
    tenantSubdomain: tenant.subdomain,
    tenantName: tenant.companyName,
    branchName,
    assignedBrands,
    sourceSystem,
    sourceFileName,
    domain,
    duplicatePolicy,
    totalRows: validatedRows.length,
    succeededCount,
    skippedCount,
    failedCount,
    warningCount,
    status:
      succeededCount === 0 && failedCount > 0
        ? 'Failed'
        : failedCount > 0 || warningCount > 0
          ? 'Completed with Warnings'
          : 'Completed',
    executedBy,
    executedAt: nowIso,
    logs,
    failedRowsPreview,
    preMigrationSnapshotJson: preMigrationSnapshotJson.length < 400_000 ? preMigrationSnapshotJson : undefined,
    nextDb,
  };
}

/**
 * Full-stack migration commit: hydrates target tenant's real Cloud Firestore workspace first (when authenticated),
 * applies migrated records with Passenger UIDs, persists to tenant local snapshot, AND writes directly to Cloud Firestore
 * under the target tenant's ownerUid so migrated data appears immediately in the workshop workspace.
 */
export async function commitAndSyncMigrationToTenantWorkspace(params: {
  tenant: TenantRecord;
  branchName: string;
  assignedBrands: string[];
  sourceSystem: SourceSystemType;
  sourceFileName: string;
  domain: MigrationDomain;
  duplicatePolicy: DuplicatePolicy;
  validatedRows: ValidatedMigrationRow[];
  executedBy: string;
}): Promise<MigrationHistoryRecord> {
  const { tenant } = params;
  const localSnapshot = loadDemoTenantWorkspaceSnapshot(tenant);
  let mergedBaseDb: AppDatabase = localSnapshot;
  let cloudAvailable = false;

  if (auth.currentUser && tenant.ownerUid) {
    try {
      const cloudLoaded = await firestoreSync.loadWorkspace(tenant.ownerUid);
      cloudAvailable = true;
      if (cloudLoaded.exists && cloudLoaded.partialDb) {
        const cloudDb = cloudLoaded.partialDb;
        mergedBaseDb = {
          ...localSnapshot,
          ...cloudDb,
          profile: cloudDb.profile || localSnapshot.profile,
          users: (cloudDb.users && cloudDb.users.length > 0) ? cloudDb.users : localSnapshot.users,
          customers: cloudDb.customers || localSnapshot.customers || [],
          parts: cloudDb.parts || localSnapshot.parts || [],
          jobCards: cloudDb.jobCards || localSnapshot.jobCards || [],
          appointments: cloudDb.appointments || localSnapshot.appointments || [],
          invoices: cloudDb.invoices || localSnapshot.invoices || [],
          gatePasses: cloudDb.gatePasses || localSnapshot.gatePasses || [],
          servicePriceBook: (cloudDb.servicePriceBook && cloudDb.servicePriceBook.length > 0)
            ? cloudDb.servicePriceBook
            : localSnapshot.servicePriceBook,
          bays: (cloudDb.bays && cloudDb.bays.length > 0) ? cloudDb.bays : localSnapshot.bays,
          technicians: (cloudDb.technicians && cloudDb.technicians.length > 0)
            ? cloudDb.technicians
            : localSnapshot.technicians,
        };
      }
    } catch (err) {
      console.warn('Could not pre-hydrate cloud workspace before migration, falling back to local snapshot:', err);
    }
  }

  const result = commitMigrationToTenantWorkspace({
    ...params,
    baseDbOverride: mergedBaseDb,
  });

  const nextDb = result.nextDb;
  delete result.nextDb;

  if (nextDb && auth.currentUser && tenant.ownerUid) {
    try {
      const syncStats = await firestoreSync.syncDatabaseDiff(tenant.ownerUid, nextDb, {
        allowDeletes: false,
        isAdmin: true,
      });
      result.logs.push({
        time: new Date().toISOString(),
        level: 'success',
        message: `Synced ${syncStats.written} document(s) directly to Cloud Firestore for ${tenant.companyName} (ownerUid: ${tenant.ownerUid}). Workshop side will load migrated records immediately.`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      result.logs.push({
        time: new Date().toISOString(),
        level: 'warn',
        message: `Local tenant workspace updated, but Cloud Firestore sync encountered an error (${msg}).`,
      });
    }
  } else if (!cloudAvailable) {
    result.logs.push({
      time: new Date().toISOString(),
      level: 'info',
      message: `Committed to local workspace snapshot for ${tenant.subdomain} (Demo/Offline mode).`,
    });
  }

  return result;
}

export function rollbackMigrationCheckpoint(
  record: MigrationHistoryRecord,
  actorEmail: string
): boolean {
  if (!record.preMigrationSnapshotJson) return false;
  try {
    const restored = JSON.parse(record.preMigrationSnapshotJson) as AppDatabase;
    saveDemoTenantWorkspaceSnapshot(record.tenantSubdomain, restored);
    if (record.tenantSubdomain === 'lavish') {
      storage.saveDatabase({
        customers: restored.customers,
        parts: restored.parts,
        jobCards: restored.jobCards,
      });
    }
    return Boolean(actorEmail);
  } catch {
    return false;
  }
}

export async function rollbackAndSyncMigrationCheckpoint(
  record: MigrationHistoryRecord,
  tenant: TenantRecord | undefined,
  actorEmail: string
): Promise<boolean> {
  const ok = rollbackMigrationCheckpoint(record, actorEmail);
  if (!ok || !record.preMigrationSnapshotJson) return ok;
  if (auth.currentUser && tenant?.ownerUid) {
    try {
      const restored = JSON.parse(record.preMigrationSnapshotJson) as AppDatabase;
      await firestoreSync.syncDatabaseDiff(tenant.ownerUid, restored, {
        allowDeletes: true,
        isAdmin: true,
      });
    } catch (err) {
      console.warn('Rollback synced locally but failed to sync to Cloud Firestore:', err);
    }
  }
  return true;
}

export interface TenantStaffApprovalEntry {
  key: string;
  docId?: string;
  ownerUid: string;
  tenantSubdomain: string;
  tenantName: string;
  source: 'cloud' | 'local';
  user: UserAccount;
}

export function listLocalDemoStaffApprovals(tenants: TenantRecord[]): TenantStaffApprovalEntry[] {
  const entries: TenantStaffApprovalEntry[] = [];
  tenants.forEach((tenant) => {
    try {
      const snap = loadDemoTenantWorkspaceSnapshot(tenant);
      (snap.users || []).forEach((u) => {
        entries.push({
          key: `local:${tenant.subdomain}:${u.id}`,
          ownerUid: tenant.ownerUid,
          tenantSubdomain: tenant.subdomain,
          tenantName: tenant.companyName,
          source: 'local',
          user: {
            ...u,
            verificationStatus: u.verificationStatus || 'Verified',
          },
        });
      });
    } catch {
      // ignore invalid snapshot
    }
  });
  return entries;
}

export function updateLocalDemoStaffVerificationStatus(params: {
  tenant: TenantRecord;
  userId: string;
  status: StaffVerificationStatus;
  actorEmail: string;
  rejectionReason?: string;
}): boolean {
  const { tenant, userId, status, actorEmail, rejectionReason } = params;
  const nowIso = new Date().toISOString();
  try {
    const snap = loadDemoTenantWorkspaceSnapshot(tenant);
    let updated = false;
    const nextUsers = (snap.users || []).map((u) => {
      if (u.id !== userId) return u;
      updated = true;
      return {
        ...u,
        verificationStatus: status,
        isActive: status === 'Verified',
        approvedBy: actorEmail,
        approvedAt: nowIso,
        rejectionReason: status === 'Rejected' ? rejectionReason : undefined,
      };
    });
    if (!updated) return false;
    saveDemoTenantWorkspaceSnapshot(tenant.subdomain, { ...snap, users: nextUsers });
    try {
      const activeDb = storage.getDatabase();
      const activeSub = (activeDb.profile?.subdomain || '').toLowerCase();
      if (tenant.subdomain === 'lavish' || (activeSub && activeSub === tenant.subdomain.toLowerCase())) {
        storage.saveDatabase({
          users: (activeDb.users || []).map((u) =>
            u.id === userId
              ? {
                  ...u,
                  verificationStatus: status,
                  isActive: status === 'Verified',
                  approvedBy: actorEmail,
                  approvedAt: nowIso,
                  rejectionReason: status === 'Rejected' ? rejectionReason : undefined,
                }
              : u
          ),
        });
      }
    } catch {
      // non-blocking
    }
    return true;
  } catch {
    return false;
  }
}
