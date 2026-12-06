import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Building2,
  CheckCircle2,
  Database,
  Download,
  FileSpreadsheet,
  FileText,
  History,
  Loader2,
  Play,
  RotateCcw,
  ShieldCheck,
  Upload,
  XCircle,
} from 'lucide-react';
import { APP_ROOT_DOMAIN, TenantRecord } from '../../services/apiClient';
import {
  AUTOMOTIVE_BRAND_CATALOG,
  autoSuggestColumnMapping,
  commitAndSyncMigrationToTenantWorkspace,
  DuplicatePolicy,
  ERP_SCHEMA_BY_DOMAIN,
  MigrationDomain,
  MigrationHistoryRecord,
  parseMigrationSourceContent,
  rollbackAndSyncMigrationCheckpoint,
  SAMPLE_MIGRATION_DATA,
  SourceSystemType,
  TenantOnboardingProfile,
  ValidatedMigrationRow,
  validateMigrationRows,
} from '../../services/developerPortalStore';

interface DataMigrationCentreProps {
  tenants: TenantRecord[];
  onboardingProfiles: Record<string, TenantOnboardingProfile>;
  migrationHistory: MigrationHistoryRecord[];
  developerEmail: string;
  onAddMigrationRecord: (record: MigrationHistoryRecord) => void;
  onRollbackMigrationRecord: (migrationId: string, rolledBackBy: string) => void;
  onNotify: (type: 'success' | 'error', text: string) => void;
}

const STEPS = [
  { num: 1, title: 'Select Workshop' },
  { num: 2, title: 'Source System' },
  { num: 3, title: 'Upload & Map' },
  { num: 4, title: 'Validate Records' },
  { num: 5, title: 'Preview Migration' },
  { num: 6, title: 'Execute' },
  { num: 7, title: 'Migration Report' },
] as const;

const DOMAIN_OPTIONS: Array<{
  id: MigrationDomain;
  label: string;
  description: string;
  strictFinancial?: boolean;
}> = [
  {
    id: 'customers_vehicles',
    label: 'Customers & Vehicles',
    description: 'Owner directory, mobile numbers, PAN/VAT, Nepal registration plates & chassis VINs',
  },
  {
    id: 'inventory',
    label: 'Spare Parts Inventory',
    description: 'OEM SKUs, opening stock quantities, purchase/selling rates & rack locations',
  },
  {
    id: 'suppliers',
    label: 'Suppliers & Vendors',
    description: 'Vendor directory, 9-digit Nepal PAN/VAT numbers & opening payables',
    strictFinancial: true,
  },
  {
    id: 'service_history',
    label: 'Service History & Financial Ledger',
    description: 'Historical job cards, odometer logs, taxable totals & 13% VAT verification',
    strictFinancial: true,
  },
];

const SOURCE_SYSTEMS: Array<{
  id: SourceSystemType;
  label: string;
  formats: string;
  description: string;
}> = [
  {
    id: 'excel_csv',
    label: 'Excel / CSV Spreadsheet',
    formats: '.csv, .tsv, Excel CSV Export',
    description: 'Standard UTF-8 spreadsheets exported from Microsoft Excel or Google Sheets.',
  },
  {
    id: 'legacy_dms_autosoft',
    label: 'Legacy DMS (AutoSoft / DealerSocket)',
    formats: 'DMS CSV / JSON Export',
    description: 'Pre-tuned auto-mapping rules for automotive dealership management exports.',
  },
  {
    id: 'legacy_dms_tally',
    label: 'Accounting ERP (TallyPrime / Busy)',
    formats: 'Ledger / Stock CSV',
    description: 'Maps Tally party ledgers, HSN/SKU stock sheets, and opening vendor payables.',
  },
  {
    id: 'sql_database',
    label: 'SQL Database Dump',
    formats: '.sql (INSERT INTO statements)',
    description: 'Parses MySQL/PostgreSQL INSERT INTO dumps directly with schema auto-detection.',
  },
  {
    id: 'custom_json',
    label: 'Custom API / JSON Export',
    formats: '.json array',
    description: 'Ingests structured JSON payloads from custom workshop tools or scripts.',
  },
];

function downloadTextFile(filename: string, content: string, mime = 'text/csv'): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export const DataMigrationCentre: React.FC<DataMigrationCentreProps> = ({
  tenants,
  onboardingProfiles,
  migrationHistory,
  developerEmail,
  onAddMigrationRecord,
  onRollbackMigrationRecord,
  onNotify,
}) => {
  const [activeView, setActiveView] = useState<'wizard' | 'history'>('wizard');
  const [step, setStep] = useState<number>(1);

  // Step 1: Workshop, branch & brands
  const [selectedTenantSubdomain, setSelectedTenantSubdomain] = useState<string>(
    tenants[0]?.subdomain || ''
  );
  const [selectedBranch, setSelectedBranch] = useState<string>('Main Workshop Branch');
  const [selectedBrands, setSelectedBrands] = useState<string[]>(['Hyundai', 'Toyota', 'BYD']);

  // Step 2: Source system & domain
  const [sourceSystem, setSourceSystem] = useState<SourceSystemType>('excel_csv');
  const [domain, setDomain] = useState<MigrationDomain>('customers_vehicles');

  // Step 3: Upload & mapping
  const [sourceFileName, setSourceFileName] = useState<string>('');
  const [rawSourceText, setRawSourceText] = useState<string>('');
  const [parsedHeaders, setParsedHeaders] = useState<string[]>([]);
  const [parsedRows, setParsedRows] = useState<Array<Record<string, string>>>([]);
  const [columnMapping, setColumnMapping] = useState<Record<string, string>>({});
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Step 4 & 5: Validation & preview
  const [validatedRows, setValidatedRows] = useState<ValidatedMigrationRow[]>([]);
  const [previewFilter, setPreviewFilter] = useState<'all' | 'ready' | 'warning' | 'error'>('all');
  const [duplicatePolicy, setDuplicatePolicy] = useState<DuplicatePolicy>('skip');
  const [ackFinancialValidation, setAckFinancialValidation] = useState<boolean>(true);

  // Step 6 & 7: Execution & report
  const [isExecuting, setIsExecuting] = useState<boolean>(false);
  const [executionProgress, setExecutionProgress] = useState<number>(0);
  const [liveExecutionLogs, setLiveExecutionLogs] = useState<
    Array<{ time: string; level: 'info' | 'warn' | 'error' | 'success'; message: string }>
  >([]);
  const [latestReport, setLatestReport] = useState<MigrationHistoryRecord | null>(null);
  const [expandedHistoryId, setExpandedHistoryId] = useState<string | null>(null);

  const selectedTenant = useMemo(
    () => tenants.find((t) => t.subdomain === selectedTenantSubdomain) || tenants[0] || null,
    [tenants, selectedTenantSubdomain]
  );

  const availableBranches = useMemo(() => {
    if (!selectedTenant) return ['Main Workshop Branch'];
    const profile = onboardingProfiles[selectedTenant.subdomain];
    if (profile?.branches && profile.branches.length > 0) {
      return profile.branches.map((b) => `${b.name} (${b.city})`);
    }
    return [`${selectedTenant.companyName} — Main (${selectedTenant.city || 'Kathmandu'})`];
  }, [selectedTenant, onboardingProfiles]);

  const handleSelectTenant = (sub: string) => {
    setSelectedTenantSubdomain(sub);
    const prof = onboardingProfiles[sub];
    if (prof?.branches?.[0]) {
      setSelectedBranch(`${prof.branches[0].name} (${prof.branches[0].city})`);
    } else {
      const t = tenants.find((x) => x.subdomain === sub);
      setSelectedBranch(`${t?.companyName || sub} — Main`);
    }
    if (prof?.assignedBrands && prof.assignedBrands.length > 0) {
      setSelectedBrands(prof.assignedBrands);
    }
  };

  const toggleBrand = (brand: string) => {
    setSelectedBrands((prev) =>
      prev.includes(brand) ? prev.filter((b) => b !== brand) : [...prev, brand]
    );
  };

  const ingestRawData = (fileName: string, content: string, targetDomain: MigrationDomain = domain) => {
    const parsed = parseMigrationSourceContent(content);
    setSourceFileName(fileName);
    setRawSourceText(content);
    setParsedHeaders(parsed.headers);
    setParsedRows(parsed.rows);
    setColumnMapping(autoSuggestColumnMapping(parsed.headers, targetDomain));
    if (parsed.rows.length === 0) {
      onNotify('error', 'No valid rows detected. Provide CSV/TSV with a header row, JSON array, or SQL INSERT statements.');
    } else {
      onNotify('success', `Parsed ${parsed.rows.length} rows and ${parsed.headers.length} columns with auto-mapping suggestions.`);
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      ingestRawData(file.name, text);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleLoadSampleTemplate = () => {
    const sample = SAMPLE_MIGRATION_DATA[domain];
    ingestRawData(sample.fileName, sample.content, domain);
  };

  const runValidationEngine = () => {
    const results = validateMigrationRows(parsedRows, columnMapping, domain, selectedTenant);
    setValidatedRows(results);
    setPreviewFilter('all');
    setStep(4);
  };

  const validationStats = useMemo(() => {
    let ready = 0;
    let warning = 0;
    let error = 0;
    let duplicates = 0;
    validatedRows.forEach((r) => {
      if (r.status === 'ready') ready += 1;
      else if (r.status === 'warning') warning += 1;
      else error += 1;
      if (r.isDuplicate) duplicates += 1;
    });
    return { ready, warning, error, duplicates, total: validatedRows.length };
  }, [validatedRows]);

  const filteredPreviewRows = useMemo(() => {
    if (previewFilter === 'all') return validatedRows;
    return validatedRows.filter((r) => r.status === previewFilter);
  }, [validatedRows, previewFilter]);

  const handleExecuteMigration = () => {
    if (!selectedTenant) {
      onNotify('error', 'Select a target workshop before executing migration.');
      return;
    }
    setStep(6);
    setIsExecuting(true);
    setExecutionProgress(12);
    setLiveExecutionLogs([
      {
        time: new Date().toISOString(),
        level: 'info',
        message: `Initializing migration pipeline for ${selectedTenant.companyName} (${selectedBranch})...`,
      },
    ]);

    window.setTimeout(() => {
      setExecutionProgress(45);
      setLiveExecutionLogs((prev) => [
        ...prev,
        {
          time: new Date().toISOString(),
          level: 'info',
          message: `Capturing immutable pre-migration rollback checkpoint for ${selectedTenant.subdomain}...`,
        },
      ]);
    }, 350);

    window.setTimeout(() => {
      setExecutionProgress(78);
      setLiveExecutionLogs((prev) => [
        ...prev,
        {
          time: new Date().toISOString(),
          level: 'info',
          message: `Validating ${validatedRows.length} records (Duplicate Policy: ${duplicatePolicy.toUpperCase()})...`,
        },
      ]);
    }, 750);

    window.setTimeout(async () => {
      try {
        const report = await commitAndSyncMigrationToTenantWorkspace({
          tenant: selectedTenant,
          branchName: selectedBranch,
          assignedBrands: selectedBrands,
          sourceSystem,
          sourceFileName: sourceFileName || 'pasted_source_data.csv',
          domain,
          duplicatePolicy,
          validatedRows,
          executedBy: developerEmail,
        });
        setExecutionProgress(100);
        setLiveExecutionLogs(report.logs);
        setLatestReport(report);
        onAddMigrationRecord(report);
        setIsExecuting(false);
        setStep(7);
        onNotify(
          report.failedCount > 0 ? 'error' : 'success',
          `Migration ${report.id} completed & synced to ${selectedTenant.companyName}: ${report.succeededCount} imported, ${report.skippedCount} skipped, ${report.failedCount} failed.`
        );
      } catch (err) {
        setIsExecuting(false);
        onNotify(
          'error',
          err instanceof Error ? err.message : 'Data migration failed while syncing to tenant workspace.'
        );
      }
    }, 1050);
  };

  const handleRollback = async (record: MigrationHistoryRecord) => {
    if (record.status === 'Rolled Back') return;
    const matchedTenant = tenants.find((t) => t.subdomain === record.tenantSubdomain);
    if (record.preMigrationSnapshotJson) {
      await rollbackAndSyncMigrationCheckpoint(record, matchedTenant, developerEmail);
    }
    onRollbackMigrationRecord(record.id, developerEmail);
    if (latestReport?.id === record.id) {
      setLatestReport({
        ...record,
        status: 'Rolled Back',
        rolledBackAt: new Date().toISOString(),
        rolledBackBy: developerEmail,
      });
    }
    onNotify(
      'success',
      `Rolled back ${record.id} to checkpoint ${record.checkpointId} for ${record.tenantName}.`
    );
  };

  const handleDownloadReportCsv = (report: MigrationHistoryRecord) => {
    const lines = [
      'Migration ID,Checkpoint ID,Audit Hash,Tenant,Domain,Total,Succeeded,Skipped,Failed,Status,Executed At',
      `${report.id},${report.checkpointId},${report.auditHash},"${report.tenantName}",${report.domain},${report.totalRows},${report.succeededCount},${report.skippedCount},${report.failedCount},${report.status},${report.executedAt}`,
      '',
      'Failed Row Number,Identifier,Reason',
      ...report.failedRowsPreview.map((f) => `${f.rowNumber},"${f.identifier}","${f.reason.replace(/"/g, '""')}"`),
    ];
    downloadTextFile(`${report.id}-${report.tenantSubdomain}-report.csv`, lines.join('\n'), 'text/csv');
  };

  const schemaFields = ERP_SCHEMA_BY_DOMAIN[domain];
  const requiredFieldsMapped = schemaFields
    .filter((f) => f.required)
    .every((f) => Boolean(columnMapping[f.key]));

  const isStrictDomain = domain === 'service_history' || domain === 'suppliers';

  return (
    <div className="space-y-6">
      {/* Top Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center p-1 bg-[#E2E8F0]/70 rounded-lg">
          <button
            type="button"
            onClick={() => setActiveView('wizard')}
            className={`px-3.5 py-1.5 rounded-md text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
              activeView === 'wizard'
                ? 'bg-white text-[#0F172A] shadow-xs'
                : 'text-[#64748B] hover:text-[#0F172A]'
            }`}
          >
            7-Step Migration Workflow
          </button>
          <button
            type="button"
            onClick={() => setActiveView('history')}
            className={`px-3.5 py-1.5 rounded-md text-xs font-semibold transition cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5 ${
              activeView === 'history'
                ? 'bg-white text-[#0F172A] shadow-xs'
                : 'text-[#64748B] hover:text-[#0F172A]'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            <span>Rollback &amp; Migration History ({migrationHistory.length})</span>
          </button>
        </div>

        <div className="text-xs text-[#64748B]">
          Checkpoints enabled · Immutable audit trail · Nepal plate &amp; 13% VAT validation
        </div>
      </div>

      {/* =====================================================================
          VIEW A: 7-STEP MIGRATION WORKFLOW
          ===================================================================== */}
      {activeView === 'wizard' && (
        <div className="space-y-5">
          {/* 7-Step Horizontal Progress Stepper */}
          <div className="bg-white rounded-xl border border-[#E2E8F0] p-4 overflow-x-auto">
            <div className="flex items-center justify-between min-w-[780px] gap-2">
              {STEPS.map((s, idx) => {
                const isDone = step > s.num;
                const isCurrent = step === s.num;
                return (
                  <React.Fragment key={s.num}>
                    <button
                      type="button"
                      disabled={s.num > step && !(s.num <= 3 && parsedRows.length > 0)}
                      onClick={() => {
                        if (s.num <= step) setStep(s.num);
                      }}
                      className={`flex items-center gap-2 text-left transition whitespace-nowrap ${
                        s.num <= step ? 'cursor-pointer' : 'cursor-not-allowed opacity-55'
                      }`}
                    >
                      <span
                        className={`w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-bold font-mono shrink-0 ${
                          isDone
                            ? 'bg-[#16A34A] text-white'
                            : isCurrent
                              ? 'bg-[#2450e6] text-white'
                              : 'bg-[#F1F5F9] text-[#64748B] border border-[#CBD5E1]'
                        }`}
                      >
                        {isDone ? '✓' : s.num}
                      </span>
                      <span
                        className={`text-xs font-semibold ${
                          isCurrent ? 'text-[#2450e6]' : isDone ? 'text-[#0F172A]' : 'text-[#64748B]'
                        }`}
                      >
                        {s.title}
                      </span>
                    </button>
                    {idx < STEPS.length - 1 && (
                      <div
                        className={`h-px flex-1 min-w-[16px] ${
                          step > s.num ? 'bg-[#16A34A]' : 'bg-[#E2E8F0]'
                        }`}
                      />
                    )}
                  </React.Fragment>
                );
              })}
            </div>
          </div>

          {/* STEP 1: SELECT WORKSHOP, BRANCH & AUTOMOTIVE BRANDS */}
          {step === 1 && (
            <div className="bg-white rounded-xl border border-[#E2E8F0] p-6 space-y-6">
              <div>
                <h3 className="text-sm font-bold text-[#0F172A]">
                  1. Select Target Workshop, Branch &amp; Automotive Brands
                </h3>
                <p className="text-xs text-[#64748B] mt-1">
                  All imported records and pre-migration rollback checkpoints are strictly scoped to the selected tenant namespace.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                <div>
                  <label className="block font-semibold text-[#0F172A] mb-1.5">
                    Target Workshop Tenant *
                  </label>
                  <select
                    value={selectedTenant?.subdomain || ''}
                    onChange={(e) => handleSelectTenant(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#2450e6]"
                  >
                    {tenants.map((t) => (
                      <option key={t.subdomain} value={t.subdomain}>
                        {t.companyName} ({t.subdomain}.{APP_ROOT_DOMAIN})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-[#0F172A] mb-1.5">
                    Target Branch / Service Bay Location *
                  </label>
                  <select
                    value={selectedBranch}
                    onChange={(e) => setSelectedBranch(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#2450e6]"
                  >
                    {availableBranches.map((br) => (
                      <option key={br} value={br}>
                        {br}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[#0F172A]">
                    Assigned Automotive Brands ({selectedBrands.length} selected)
                  </span>
                  <span className="text-[11px] text-[#64748B]">
                    Used as fallback OEM metadata &amp; part compatibility tags
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2">
                  {AUTOMOTIVE_BRAND_CATALOG.map((brand) => {
                    const active = selectedBrands.includes(brand);
                    return (
                      <button
                        key={brand}
                        type="button"
                        onClick={() => toggleBrand(brand)}
                        className={`px-2.5 py-2 rounded-lg border text-xs font-medium text-left transition cursor-pointer truncate ${
                          active
                            ? 'bg-[#2450e6] text-white border-[#2450e6]'
                            : 'bg-[#F8FAFC] text-[#475569] border-[#E2E8F0] hover:bg-white'
                        }`}
                      >
                        {brand}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="pt-4 border-t border-[#E2E8F0] flex justify-end">
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  disabled={!selectedTenant}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#2450e6] hover:bg-[#1d42c4] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  <span>Continue to Source System</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* STEP 2: SELECT SOURCE SYSTEM & DATA DOMAIN */}
          {step === 2 && (
            <div className="bg-white rounded-xl border border-[#E2E8F0] p-6 space-y-6">
              <div>
                <h3 className="text-sm font-bold text-[#0F172A]">
                  2. Select Source System &amp; Migration Dataset
                </h3>
                <p className="text-xs text-[#64748B] mt-1">
                  Target: <strong className="text-[#0F172A]">{selectedTenant?.companyName}</strong> · {selectedBranch}
                </p>
              </div>

              <div className="space-y-2.5">
                <p className="text-xs font-semibold text-[#0F172A]">A. Legacy Source Format</p>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {SOURCE_SYSTEMS.map((src) => {
                    const active = sourceSystem === src.id;
                    return (
                      <button
                        key={src.id}
                        type="button"
                        onClick={() => setSourceSystem(src.id)}
                        className={`p-4 rounded-xl border text-left transition cursor-pointer ${
                          active
                            ? 'border-[#0EA5E9] bg-sky-50/50'
                            : 'border-[#E2E8F0] bg-[#F8FAFC] hover:bg-white'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-[#0F172A]">{src.label}</span>
                          <FileSpreadsheet className="w-4 h-4 text-[#0284C7] shrink-0" />
                        </div>
                        <p className="text-[11px] font-mono text-[#0284C7] mt-1">{src.formats}</p>
                        <p className="text-[11px] text-[#64748B] mt-1.5 leading-relaxed">
                          {src.description}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2.5">
                <p className="text-xs font-semibold text-[#0F172A]">B. ERP Target Entity Domain</p>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {DOMAIN_OPTIONS.map((dom) => {
                    const active = domain === dom.id;
                    return (
                      <button
                        key={dom.id}
                        type="button"
                        onClick={() => {
                          setDomain(dom.id);
                          if (parsedHeaders.length > 0) {
                            setColumnMapping(autoSuggestColumnMapping(parsedHeaders, dom.id));
                          }
                        }}
                        className={`p-4 rounded-xl border text-left transition cursor-pointer ${
                          active
                            ? 'border-[#2450e6] bg-[#2450e6]/[0.04]'
                            : 'border-[#E2E8F0] bg-white hover:bg-[#F8FAFC]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-[#0F172A]">{dom.label}</span>
                          {dom.strictFinancial && (
                            <span className="text-[11px] font-medium text-[#D97706]">
                              Strict Financial Audit
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-[#64748B] mt-1 leading-relaxed">
                          {dom.description}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="pt-4 border-t border-[#E2E8F0] flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#E2E8F0] text-xs font-semibold text-[#475569] hover:text-[#0F172A] cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Back</span>
                </button>
                <button
                  type="button"
                  onClick={() => setStep(3)}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#2450e6] hover:bg-[#1d42c4] text-white text-xs font-semibold cursor-pointer"
                >
                  <span>Continue to Upload &amp; Mapping</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* STEP 3: UPLOAD & MAP DATA */}
          {step === 3 && (
            <div className="bg-white rounded-xl border border-[#E2E8F0] p-6 space-y-6">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-[#0F172A]">
                    3. Upload Source File &amp; Map Columns to AutoCraft ERP
                  </h3>
                  <p className="text-xs text-[#64748B] mt-1">
                    Upload CSV, TSV, JSON, or SQL dump — or load a realistic legacy DMS dataset to test auto-mapping immediately.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleLoadSampleTemplate}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-xs font-semibold text-[#2450e6] cursor-pointer whitespace-nowrap"
                  >
                    <Database className="w-3.5 h-3.5 text-[#0284C7]" />
                    <span>Load Sample Legacy Export</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#2450e6] hover:bg-[#1d42c4] text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                  >
                    <Upload className="w-3.5 h-3.5 text-[#0EA5E9]" />
                    <span>Upload File</span>
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".csv,.tsv,.txt,.json,.sql"
                    onChange={handleFileUpload}
                    className="hidden"
                  />
                </div>
              </div>

              {/* Paste / Inspect Raw Input */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <label className="font-semibold text-[#0F172A]">
                    Source Data Payload {sourceFileName ? `(${sourceFileName})` : ''}
                  </label>
                  <span className="text-[11px] font-mono text-[#64748B] tabular-nums">
                    {parsedRows.length} rows · {parsedHeaders.length} columns detected
                  </span>
                </div>
                <textarea
                  rows={5}
                  value={rawSourceText}
                  onChange={(e) => {
                    const val = e.target.value;
                    setRawSourceText(val);
                    const p = parseMigrationSourceContent(val);
                    setParsedHeaders(p.headers);
                    setParsedRows(p.rows);
                    if (p.headers.length > 0) {
                      setColumnMapping(autoSuggestColumnMapping(p.headers, domain));
                    }
                  }}
                  placeholder="Upload a CSV/SQL/JSON file above, paste tabular data here, or click 'Load Sample Legacy Export'..."
                  className="w-full px-3 py-2.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] focus:bg-white font-mono text-[11px] focus:outline-none focus:ring-2 focus:ring-[#2450e6]"
                />
              </div>

              {/* Auto-Suggested Column Mapping Grid */}
              {parsedHeaders.length > 0 && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-bold text-[#0F172A]">
                      Field Mapping Table (Auto-Mapped Suggestions Applied)
                    </h4>
                    <button
                      type="button"
                      onClick={() => setColumnMapping(autoSuggestColumnMapping(parsedHeaders, domain))}
                      className="text-xs font-semibold text-[#0284C7] hover:underline cursor-pointer"
                    >
                      Re-run Auto-Mapping
                    </button>
                  </div>

                  <div className="overflow-x-auto border border-[#E2E8F0] rounded-lg">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[11px] font-semibold text-[#64748B]">
                          <th className="py-2.5 px-3">AutoCraft ERP Field</th>
                          <th className="py-2.5 px-3">Mapped Source Column</th>
                          <th className="py-2.5 px-3">Sample Value (Row 1)</th>
                          <th className="py-2.5 px-3">Format Guidance</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E2E8F0]">
                        {schemaFields.map((field) => {
                          const mappedCol = columnMapping[field.key] || '';
                          const sampleVal = mappedCol && parsedRows[0] ? parsedRows[0][mappedCol] : '—';
                          return (
                            <tr key={field.key} className="hover:bg-[#F8FAFC]">
                              <td className="py-2.5 px-3 font-semibold text-[#0F172A] whitespace-nowrap">
                                {field.label}
                                {field.required && <span className="text-[#DC2626] ml-1">*</span>}
                              </td>
                              <td className="py-2.5 px-3">
                                <select
                                  value={mappedCol}
                                  onChange={(e) =>
                                    setColumnMapping((prev) => ({
                                      ...prev,
                                      [field.key]: e.target.value,
                                    }))
                                  }
                                  className={`w-full max-w-[220px] px-2.5 py-1.5 rounded-md border text-xs font-mono focus:outline-none focus:ring-2 focus:ring-[#2450e6] ${
                                    field.required && !mappedCol
                                      ? 'border-[#DC2626] bg-red-50/40'
                                      : 'border-[#CBD5E1] bg-white'
                                  }`}
                                >
                                  <option value="">-- Unmapped --</option>
                                  {parsedHeaders.map((h) => (
                                    <option key={h} value={h}>
                                      {h}
                                    </option>
                                  ))}
                                </select>
                              </td>
                              <td className="py-2.5 px-3 font-mono text-[11px] text-[#475569] max-w-[200px] truncate">
                                {sampleVal || '—'}
                              </td>
                              <td className="py-2.5 px-3 text-[11px] text-[#64748B]">
                                {field.hint}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              <div className="pt-4 border-t border-[#E2E8F0] flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#E2E8F0] text-xs font-semibold text-[#475569] hover:text-[#0F172A] cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Back</span>
                </button>
                <button
                  type="button"
                  onClick={runValidationEngine}
                  disabled={parsedRows.length === 0 || !requiredFieldsMapped}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#2450e6] hover:bg-[#1d42c4] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  <span>Run Pre-Import Validation</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* STEP 4: VALIDATE RECORDS */}
          {step === 4 && (
            <div className="bg-white rounded-xl border border-[#E2E8F0] p-6 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-[#0F172A]">
                    4. Pre-Import Validation &amp; Duplicate Detection
                  </h3>
                  <p className="text-xs text-[#64748B] mt-1">
                    Checked {validationStats.total} records against target workshop database, Nepal registration formats, and financial rules.
                  </p>
                </div>
                <div className="text-xs text-[#64748B] font-mono tabular-nums">
                  {validationStats.ready} clean · {validationStats.warning} warnings · {validationStats.error} errors · {validationStats.duplicates} duplicates
                </div>
              </div>

              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <div className="p-4 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC]">
                  <p className="text-xs text-[#64748B]">Ready to Import</p>
                  <p className="text-xl font-bold font-mono tabular-nums text-[#16A34A] mt-1">
                    {validationStats.ready}
                  </p>
                </div>
                <div className="p-4 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC]">
                  <p className="text-xs text-[#64748B]">Records with Warnings</p>
                  <p className="text-xl font-bold font-mono tabular-nums text-[#D97706] mt-1">
                    {validationStats.warning}
                  </p>
                </div>
                <div className="p-4 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC]">
                  <p className="text-xs text-[#64748B]">Blocking Errors</p>
                  <p className="text-xl font-bold font-mono tabular-nums text-[#DC2626] mt-1">
                    {validationStats.error}
                  </p>
                </div>
                <div className="p-4 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC]">
                  <p className="text-xs text-[#64748B]">Duplicates Detected</p>
                  <p className="text-xl font-bold font-mono tabular-nums text-[#2450e6] mt-1">
                    {validationStats.duplicates}
                  </p>
                </div>
              </div>

              {/* Duplicate Resolution Policy */}
              <div className="p-4 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] space-y-2.5 text-xs">
                <p className="font-bold text-[#0F172A]">Duplicate Resolution Policy</p>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                  {(
                    [
                      { id: 'skip', label: 'Skip Duplicates (Recommended)', desc: 'Preserve existing workshop records untouched.' },
                      { id: 'merge', label: 'Merge & Update Existing', desc: 'Append new vehicles/stock and update contact info.' },
                      { id: 'import_new', label: 'Import as Separate Entries', desc: 'Create independent records for manual reconciliation.' },
                    ] as const
                  ).map((opt) => (
                    <label
                      key={opt.id}
                      className={`p-3 rounded-lg border cursor-pointer flex items-start gap-2.5 ${
                        duplicatePolicy === opt.id
                          ? 'bg-white border-[#0EA5E9]'
                          : 'bg-transparent border-[#E2E8F0]'
                      }`}
                    >
                      <input
                        type="radio"
                        name="dupPolicy"
                        checked={duplicatePolicy === opt.id}
                        onChange={() => setDuplicatePolicy(opt.id)}
                        className="mt-0.5"
                      />
                      <div>
                        <p className="font-semibold text-[#0F172A]">{opt.label}</p>
                        <p className="text-[11px] text-[#64748B] mt-0.5">{opt.desc}</p>
                      </div>
                    </label>
                  ))}
                </div>
              </div>

              {isStrictDomain && (
                <label className="p-4 rounded-xl border border-amber-200 bg-amber-50/50 flex items-start gap-3 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={ackFinancialValidation}
                    onChange={(e) => setAckFinancialValidation(e.target.checked)}
                    className="mt-0.5"
                  />
                  <div>
                    <p className="font-bold text-[#0F172A]">
                      Additional Financial &amp; Historical Service Record Verification
                    </p>
                    <p className="text-[11px] text-[#475569] mt-0.5">
                      Confirmed Nepal 13% VAT math checks, PAN/VAT 9-digit formatting, and chronological ledger locking before committing historical entries.
                    </p>
                  </div>
                </label>
              )}

              <div className="pt-4 border-t border-[#E2E8F0] flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setStep(3)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#E2E8F0] text-xs font-semibold text-[#475569] hover:text-[#0F172A] cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Adjust Mapping</span>
                </button>
                <button
                  type="button"
                  onClick={() => setStep(5)}
                  disabled={isStrictDomain && !ackFinancialValidation}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#2450e6] hover:bg-[#1d42c4] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  <span>Preview Migration Batch</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* STEP 5: PREVIEW MIGRATION */}
          {step === 5 && (
            <div className="bg-white rounded-xl border border-[#E2E8F0] p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-[#0F172A]">
                    5. Preview Records Before Execution
                  </h3>
                  <p className="text-xs text-[#64748B] mt-0.5">
                    Rows with blocking errors will be rejected cleanly and included in the downloadable failure report. A rollback checkpoint will be created automatically.
                  </p>
                </div>

                <div className="flex items-center p-1 bg-[#F1F5F9] rounded-lg">
                  {(
                    [
                      { id: 'all', label: `All (${validationStats.total})` },
                      { id: 'ready', label: `Ready (${validationStats.ready})` },
                      { id: 'warning', label: `Warnings (${validationStats.warning})` },
                      { id: 'error', label: `Errors (${validationStats.error})` },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setPreviewFilter(f.id)}
                      className={`px-2.5 py-1 rounded-md text-xs font-medium transition cursor-pointer whitespace-nowrap ${
                        previewFilter === f.id
                          ? 'bg-white text-[#0F172A] shadow-xs'
                          : 'text-[#64748B] hover:text-[#0F172A]'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="overflow-x-auto border border-[#E2E8F0] rounded-lg max-h-[360px] overflow-y-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="sticky top-0 bg-[#F8FAFC] border-b border-[#E2E8F0] text-[11px] font-semibold text-[#64748B]">
                    <tr>
                      <th className="py-2.5 px-3">Row</th>
                      <th className="py-2.5 px-3">Status</th>
                      <th className="py-2.5 px-3">Primary Identifier</th>
                      <th className="py-2.5 px-3">Key Mapped Fields</th>
                      <th className="py-2.5 px-3">Validation Findings</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0]">
                    {filteredPreviewRows.map((row) => (
                      <tr key={row.rowNumber} className="hover:bg-[#F8FAFC]">
                        <td className="py-2.5 px-3 font-mono text-[#64748B] tabular-nums">
                          #{row.rowNumber}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap font-semibold">
                          {row.status === 'ready' && (
                            <span className="inline-flex items-center gap-1 text-[#16A34A]">
                              <CheckCircle2 className="w-3.5 h-3.5" /> Ready
                            </span>
                          )}
                          {row.status === 'warning' && (
                            <span className="inline-flex items-center gap-1 text-[#D97706]">
                              <AlertTriangle className="w-3.5 h-3.5" /> Warning
                            </span>
                          )}
                          {row.status === 'error' && (
                            <span className="inline-flex items-center gap-1 text-[#DC2626]">
                              <XCircle className="w-3.5 h-3.5" /> Error
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 font-mono font-semibold text-[#0F172A]">
                          {row.identifier}
                        </td>
                        <td className="py-2.5 px-3 text-[11px] text-[#475569] max-w-[260px] truncate">
                          {Object.entries(row.mapped)
                            .filter(([, v]) => Boolean(v))
                            .slice(0, 3)
                            .map(([k, v]) => `${k}: ${v}`)
                            .join(' · ')}
                        </td>
                        <td className="py-2.5 px-3 text-[11px]">
                          {row.errors.length > 0 ? (
                            <span className="text-[#DC2626]">{row.errors.join(' · ')}</span>
                          ) : row.warnings.length > 0 ? (
                            <span className="text-[#D97706]">{row.warnings.join(' · ')}</span>
                          ) : (
                            <span className="text-[#16A34A]">All schema &amp; compliance checks passed</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="pt-4 border-t border-[#E2E8F0] flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setStep(4)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#E2E8F0] text-xs font-semibold text-[#475569] hover:text-[#0F172A] cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Back</span>
                </button>
                <button
                  type="button"
                  onClick={handleExecuteMigration}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#2450e6] hover:bg-[#1d42c4] text-white text-xs font-semibold cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5 text-[#0EA5E9]" />
                  <span>Create Checkpoint &amp; Execute Migration</span>
                </button>
              </div>
            </div>
          )}

          {/* STEP 6: EXECUTE MIGRATION */}
          {step === 6 && (
            <div className="bg-white rounded-xl border border-[#E2E8F0] p-6 space-y-5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <Loader2 className={`w-4 h-4 text-[#0284C7] ${isExecuting ? 'animate-spin' : ''}`} />
                  <h3 className="text-sm font-bold text-[#0F172A]">
                    6. Executing Migration Pipeline...
                  </h3>
                </div>
                <span className="text-sm font-bold font-mono tabular-nums text-[#2450e6]">
                  {executionProgress}%
                </span>
              </div>

              <div className="w-full h-2 bg-[#F1F5F9] rounded-full overflow-hidden">
                <div
                  className="h-full bg-[#0EA5E9] transition-all duration-300"
                  style={{ width: `${executionProgress}%` }}
                />
              </div>

              <div className="bg-[#0F172A] text-slate-200 rounded-xl p-4 font-mono text-[11px] space-y-1.5 max-h-[260px] overflow-y-auto">
                {liveExecutionLogs.map((log, i) => (
                  <div key={i} className="flex items-start gap-2.5">
                    <span className="text-slate-500 shrink-0">{log.time.slice(11, 19)}</span>
                    <span
                      className={
                        log.level === 'error'
                          ? 'text-red-400'
                          : log.level === 'warn'
                            ? 'text-amber-300'
                            : log.level === 'success'
                              ? 'text-emerald-400'
                              : 'text-sky-300'
                      }
                    >
                      [{log.level.toUpperCase()}]
                    </span>
                    <span>{log.message}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* STEP 7: MIGRATION REPORT */}
          {step === 7 && latestReport && (
            <div className="bg-white rounded-xl border border-[#E2E8F0] p-6 space-y-6">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="w-5 h-5 text-[#16A34A]" />
                    <h3 className="text-sm font-bold text-[#0F172A]">
                      7. Migration Report — {latestReport.id}
                    </h3>
                  </div>
                  <p className="text-xs text-[#64748B] mt-1 font-mono">
                    Checkpoint: {latestReport.checkpointId} · Audit Hash: {latestReport.auditHash}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleDownloadReportCsv(latestReport)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-xs font-semibold text-[#0F172A] cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-[#0284C7]" />
                    <span>Download CSV Report</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      downloadTextFile(
                        `${latestReport.id}-audit.json`,
                        JSON.stringify(
                          { ...latestReport, preMigrationSnapshotJson: undefined },
                          null,
                          2
                        ),
                        'application/json'
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-xs font-semibold text-[#0F172A] cursor-pointer"
                  >
                    <FileText className="w-3.5 h-3.5 text-[#0284C7]" />
                    <span>Export Audit JSON</span>
                  </button>
                  {latestReport.status !== 'Rolled Back' && (
                    <button
                      type="button"
                      onClick={() => handleRollback(latestReport)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-xs font-semibold text-[#DC2626] cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Rollback to Checkpoint</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <div className="p-4 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC]">
                  <p className="text-xs text-[#64748B]">Successful Records</p>
                  <p className="text-2xl font-bold font-mono tabular-nums text-[#16A34A] mt-1">
                    {latestReport.succeededCount}
                  </p>
                </div>
                <div className="p-4 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC]">
                  <p className="text-xs text-[#64748B]">Skipped (Duplicates)</p>
                  <p className="text-2xl font-bold font-mono tabular-nums text-[#D97706] mt-1">
                    {latestReport.skippedCount}
                  </p>
                </div>
                <div className="p-4 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC]">
                  <p className="text-xs text-[#64748B]">Failed Records</p>
                  <p className="text-2xl font-bold font-mono tabular-nums text-[#DC2626] mt-1">
                    {latestReport.failedCount}
                  </p>
                </div>
                <div className="p-4 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC]">
                  <p className="text-xs text-[#64748B]">Final Status</p>
                  <p className="text-sm font-bold text-[#0F172A] mt-2">{latestReport.status}</p>
                </div>
              </div>

              {latestReport.failedRowsPreview.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-bold text-[#DC2626]">
                    Rejected Rows Requiring Cleanup ({latestReport.failedRowsPreview.length})
                  </p>
                  <div className="border border-[#E2E8F0] rounded-lg overflow-hidden">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[11px] text-[#64748B]">
                        <tr>
                          <th className="py-2 px-3">Row</th>
                          <th className="py-2 px-3">Identifier</th>
                          <th className="py-2 px-3">Failure Reason</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E2E8F0]">
                        {latestReport.failedRowsPreview.map((f) => (
                          <tr key={f.rowNumber}>
                            <td className="py-2 px-3 font-mono">#{f.rowNumber}</td>
                            <td className="py-2 px-3 font-mono font-semibold">{f.identifier}</td>
                            <td className="py-2 px-3 text-[#DC2626]">{f.reason}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              <div className="pt-4 border-t border-[#E2E8F0] flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setActiveView('history')}
                  className="text-xs font-semibold text-[#0284C7] hover:underline cursor-pointer"
                >
                  View All Checkpoints &amp; Rollback History
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setStep(1);
                    setRawSourceText('');
                    setParsedHeaders([]);
                    setParsedRows([]);
                    setValidatedRows([]);
                    setSourceFileName('');
                  }}
                  className="px-4 py-2 rounded-lg bg-[#2450e6] hover:bg-[#1d42c4] text-white text-xs font-semibold cursor-pointer"
                >
                  Start Another Migration
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* =====================================================================
          VIEW B: ROLLBACK CHECKPOINTS & MIGRATION HISTORY
          ===================================================================== */}
      {activeView === 'history' && (
        <div className="bg-white rounded-xl border border-[#E2E8F0] overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E2E8F0] flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-[#0F172A]">
                Migration Checkpoints &amp; Immutable Audit Trail ({migrationHistory.length})
              </h3>
              <p className="text-xs text-[#64748B] mt-0.5">
                Every migration run stores a checkpoint ID, SHA-256 audit hash, failure log, and one-click rollback snapshot.
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[11px] font-semibold text-[#64748B]">
                  <th className="py-3 px-4">Migration &amp; Checkpoint</th>
                  <th className="py-3 px-4">Workshop &amp; Domain</th>
                  <th className="py-3 px-4 text-right">Imported / Skipped / Failed</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {migrationHistory.map((item) => (
                  <React.Fragment key={item.id}>
                    <tr className="hover:bg-[#F8FAFC]">
                      <td className="py-3.5 px-4">
                        <div className="font-mono font-bold text-[#0F172A]">{item.id}</div>
                        <div className="text-[11px] font-mono text-[#64748B] mt-0.5">
                          {item.checkpointId} · {item.executedAt.slice(0, 16).replace('T', ' ')}
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="font-semibold text-[#0F172A] flex items-center gap-1.5">
                          <Building2 className="w-3.5 h-3.5 text-[#0284C7]" />
                          <span>{item.tenantName}</span>
                        </div>
                        <div className="text-[11px] text-[#64748B] mt-0.5">
                          {item.domain.replace('_', ' ')} · {item.sourceFileName}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                        <span className="text-[#16A34A] font-semibold">{item.succeededCount}</span>
                        <span className="text-[#94A3B8]"> / </span>
                        <span className="text-[#D97706]">{item.skippedCount}</span>
                        <span className="text-[#94A3B8]"> / </span>
                        <span className="text-[#DC2626]">{item.failedCount}</span>
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap font-semibold">
                        <span
                          className={
                            item.status === 'Completed'
                              ? 'text-[#16A34A]'
                              : item.status === 'Rolled Back'
                                ? 'text-[#64748B]'
                                : item.status === 'Failed'
                                  ? 'text-[#DC2626]'
                                  : 'text-[#D97706]'
                          }
                        >
                          {item.status}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedHistoryId((prev) => (prev === item.id ? null : item.id))
                            }
                            className="px-2.5 py-1.5 rounded-lg border border-[#E2E8F0] hover:bg-[#F1F5F9] text-[11px] font-semibold text-[#0F172A] cursor-pointer"
                          >
                            {expandedHistoryId === item.id ? 'Hide Logs' : 'Audit Logs'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDownloadReportCsv(item)}
                            className="p-1.5 rounded-lg border border-[#E2E8F0] hover:bg-sky-50 text-[#0284C7] cursor-pointer"
                            title="Download CSV Report"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </button>
                          {item.status !== 'Rolled Back' && (
                            <button
                              type="button"
                              onClick={() => handleRollback(item)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-red-200 hover:bg-red-50 text-[11px] font-semibold text-[#DC2626] cursor-pointer"
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>Rollback</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                    {expandedHistoryId === item.id && (
                      <tr className="bg-[#F8FAFC]">
                        <td colSpan={5} className="p-4">
                          <div className="space-y-2 text-[11px]">
                            <div className="font-mono text-[#475569]">
                              Immutable Audit Hash: <strong>{item.auditHash}</strong> · Executed By:{' '}
                              {item.executedBy}
                              {item.rolledBackAt && ` · Rolled Back At: ${item.rolledBackAt}`}
                            </div>
                            <div className="bg-[#0F172A] text-slate-200 rounded-lg p-3 font-mono space-y-1">
                              {item.logs.map((l, idx) => (
                                <div key={idx}>
                                  <span className="text-slate-500">{l.time.slice(11, 19)}</span>{' '}
                                  <span className="text-sky-300">[{l.level.toUpperCase()}]</span>{' '}
                                  {l.message}
                                </div>
                              ))}
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
