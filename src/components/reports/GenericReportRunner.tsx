import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpDown,
  BarChart3,
  Bookmark,
  BookmarkCheck,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Columns3,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Filter,
  Play,
  Printer,
  RotateCcw,
  Search,
  ShieldCheck,
  Star,
  Trash2,
  AlertTriangle,
  X,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { DATE_PRESET_OPTIONS, resolveDatePreset } from '../../reports/datePresets.ts';
import {
  canExportReport,
  type EffectiveReportPermissions,
} from '../../reports/permissions.ts';
import {
  executeReport,
  getDefaultFiltersForReport,
  getEntitySearchOptions,
  shouldAuditReportRun,
  type EntitySearchOption,
} from '../../reports/reportEngine.ts';
import type {
  DatePresetKey,
  ReportColumnDef,
  ReportDataSource,
  ReportDefinition,
  ReportDrillDownTarget,
  ReportFilterDef,
  ReportFilterValues,
  ReportRow,
  SavedReportSearch,
} from '../../reports/types.ts';
import {
  exportTableToCsv,
  exportTableToExcel,
  exportTableToPrintPdf,
  type ExportTablePayload,
} from '../../utils/documentExport.ts';
import { adToBs } from '../../utils/nepaliDate.ts';

interface GenericReportRunnerProps {
  report: ReportDefinition;
  dataSource: ReportDataSource;
  permissions: EffectiveReportPermissions;
  currentUserId: string;
  initialFilters?: ReportFilterValues;
  isFavorite: boolean;
  onToggleFavorite: (reportKey: string) => void;
  onFiltersChange?: (filters: ReportFilterValues) => void;
  onBack: () => void;
  onDrillDown: (target: ReportDrillDownTarget, row: ReportRow) => void;
  onOpenLegacyModule?: (tab: string, subTab?: string) => void;
  onAuditEvent?: (event: {
    action: 'REPORT_RUN' | 'REPORT_EXPORT';
    reportKey: string;
    reportName: string;
    format?: string;
    rowCount: number;
    filters: ReportFilterValues;
  }) => void;
}

const formatCurrency = (val: unknown): string => {
  const num = Number(val);
  if (!Number.isFinite(num)) return '-';
  return `Rs. ${num.toLocaleString('en-NP', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
};

const formatNumber = (val: unknown): string => {
  const num = Number(val);
  if (!Number.isFinite(num)) return '-';
  return num.toLocaleString('en-NP', { maximumFractionDigits: 2 });
};

const getStatusBadgeClasses = (status: string): string => {
  const s = status.toLowerCase();
  if (
    s.includes('paid') && !s.includes('unpaid') && !s.includes('partial') ||
    s === 'synced' ||
    s === 'healthy' ||
    s === 'done' ||
    s === 'same day' ||
    s === 'delivered' ||
    s === 'a' ||
    s === 'settled'
  ) {
    return 'bg-emerald-50 text-emerald-700 border-emerald-200';
  }
  if (
    s.includes('partial') ||
    s === 'pending' ||
    s === 'low stock' ||
    s === 'due soon' ||
    s === 'in progress' ||
    s === 'b' ||
    s === 'open' ||
    s === 'scheduled'
  ) {
    return 'bg-amber-50 text-amber-700 border-amber-200';
  }
  if (
    s === 'unpaid' ||
    s === 'failed' ||
    s === 'overdue' ||
    s === 'out of stock' ||
    s === 'multi-day'
  ) {
    return 'bg-rose-50 text-rose-700 border-rose-200';
  }
  return 'bg-slate-100 text-slate-700 border-slate-200';
};

// Lightweight typeahead selector supporting single & multi-select
const EntitySearchPicker: React.FC<{
  filter: ReportFilterDef;
  options: EntitySearchOption[];
  value: unknown;
  onChange: (next: unknown) => void;
}> = ({ filter, options, value, onChange }) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);

  const selectedValues = useMemo<string[]>(() => {
    if (!value) return [];
    if (Array.isArray(value)) return value.map(String).filter(Boolean);
    return String(value).trim() ? [String(value)] : [];
  }, [value]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options.slice(0, 60);
    return options
      .filter(
        (o) =>
          o.label.toLowerCase().includes(q) ||
          (o.sublabel && o.sublabel.toLowerCase().includes(q)) ||
          o.value.toLowerCase().includes(q)
      )
      .slice(0, 60);
  }, [options, query]);

  const toggleSelect = (optValue: string) => {
    if (filter.multi) {
      const next = selectedValues.includes(optValue)
        ? selectedValues.filter((v) => v !== optValue)
        : [...selectedValues, optValue];
      onChange(next);
    } else {
      onChange(optValue === selectedValues[0] ? '' : optValue);
      setOpen(false);
    }
  };

  const labelByValue = useMemo(
    () => new Map(options.map((o) => [o.value, o.label])),
    [options]
  );

  return (
    <div ref={containerRef} className="relative">
      <div
        onClick={() => setOpen((o) => !o)}
        className="min-h-[38px] w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm flex flex-wrap items-center gap-1 cursor-pointer hover:border-indigo-400 transition-colors"
      >
        {selectedValues.length === 0 ? (
          <span className="text-slate-400 text-xs">
            {filter.placeholder || `Select ${filter.label}...`}
          </span>
        ) : (
          selectedValues.map((v) => (
            <span
              key={v}
              className="inline-flex items-center gap-1 rounded bg-indigo-50 border border-indigo-200 px-1.5 py-0.5 text-xs font-medium text-indigo-700 max-w-[190px]"
            >
              <span className="truncate">{labelByValue.get(v) || v}</span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  toggleSelect(v);
                }}
                className="hover:text-indigo-900"
              >
                <X className="w-3 h-3" />
              </button>
            </span>
          ))
        )}
        <ChevronDown className="w-3.5 h-3.5 text-slate-400 ml-auto shrink-0" />
      </div>

      {open && (
        <div className="absolute z-40 mt-1 w-full min-w-[260px] rounded-xl border border-slate-200 bg-white shadow-xl overflow-hidden">
          <div className="p-2 border-b border-slate-100 bg-slate-50">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={`Search ${filter.label.toLowerCase()}...`}
                className="w-full rounded-lg border border-slate-200 bg-white pl-8 pr-2.5 py-1.5 text-xs focus:outline-none focus:border-indigo-500"
                autoFocus
              />
            </div>
          </div>
          <div className="max-h-56 overflow-y-auto divide-y divide-slate-50">
            {filteredOptions.length === 0 ? (
              <div className="px-3 py-4 text-center text-xs text-slate-400">No matches found</div>
            ) : (
              filteredOptions.map((opt) => {
                const isSelected = selectedValues.includes(opt.value);
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => toggleSelect(opt.value)}
                    className={`w-full text-left px-3 py-2 text-xs flex items-center justify-between gap-2 hover:bg-indigo-50 transition-colors ${
                      isSelected ? 'bg-indigo-50/70 font-semibold text-indigo-800' : 'text-slate-700'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="truncate">{opt.label}</div>
                      {opt.sublabel && (
                        <div className="text-[11px] text-slate-400 truncate">{opt.sublabel}</div>
                      )}
                    </div>
                    {isSelected && <CheckCircle2 className="w-3.5 h-3.5 text-indigo-600 shrink-0" />}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export const GenericReportRunner: React.FC<GenericReportRunnerProps> = ({
  report,
  dataSource,
  permissions,
  currentUserId,
  initialFilters,
  isFavorite,
  onToggleFavorite,
  onFiltersChange,
  onBack,
  onDrillDown,
  onOpenLegacyModule,
  onAuditEvent,
}) => {
  const defaultFilters = useMemo(() => getDefaultFiltersForReport(report), [report]);
  const [draftFilters, setDraftFilters] = useState<ReportFilterValues>(() => ({
    ...defaultFilters,
    ...(initialFilters || {}),
  }));
  const [appliedFilters, setAppliedFilters] = useState<ReportFilterValues>(() => ({
    ...defaultFilters,
    ...(initialFilters || {}),
  }));

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [sortBy, setSortBy] = useState<string | undefined>(report.defaultSort?.column);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>(report.defaultSort?.direction || 'asc');
  const [expandedRowIds, setExpandedRowIds] = useState<Record<string, boolean>>({});
  const [showChart, setShowChart] = useState(true);
  const [showFilters, setShowFilters] = useState(true);
  const [showColPicker, setShowColPicker] = useState(false);
  const [showSaveModal, setShowSaveModal] = useState(false);
  const [saveSearchName, setSaveSearchName] = useState('');
  const [exportMessage, setExportMessage] = useState<string | null>(null);

  // Reset state whenever switching reports
  useEffect(() => {
    const nextDefaults = getDefaultFiltersForReport(report);
    const merged = { ...nextDefaults, ...(initialFilters || {}) };
    setDraftFilters(merged);
    setAppliedFilters(merged);
    setPage(1);
    setSortBy(report.defaultSort?.column);
    setSortDir(report.defaultSort?.direction || 'asc');
    setExpandedRowIds({});
  }, [report.key]);

  // Saved searches (per-tenant per-user localStorage)
  const savedSearchKey = `acp_report_saved_searches_${dataSource.tenantId}_${currentUserId}`;
  const [savedSearches, setSavedSearches] = useState<SavedReportSearch[]>(() => {
    try {
      const raw = localStorage.getItem(savedSearchKey);
      return raw ? (JSON.parse(raw) as SavedReportSearch[]) : [];
    } catch {
      return [];
    }
  });

  const reportSavedSearches = useMemo(
    () => savedSearches.filter((s) => s.reportKey === report.key),
    [savedSearches, report.key]
  );

  // Column visibility preference (per-tenant per-user per-report)
  const colPrefKey = `acp_report_cols_${dataSource.tenantId}_${currentUserId}_${report.key}`;
  const [hiddenColumnKeys, setHiddenColumnKeys] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(colPrefKey);
      if (raw) return JSON.parse(raw) as string[];
    } catch {
      // ignore storage errors
    }
    return report.columns.filter((c) => c.defaultVisible === false).map((c) => c.key);
  });

  useEffect(() => {
    try {
      const raw = localStorage.getItem(colPrefKey);
      if (raw) {
        setHiddenColumnKeys(JSON.parse(raw) as string[]);
      } else {
        setHiddenColumnKeys(report.columns.filter((c) => c.defaultVisible === false).map((c) => c.key));
      }
    } catch {
      setHiddenColumnKeys(report.columns.filter((c) => c.defaultVisible === false).map((c) => c.key));
    }
  }, [colPrefKey, report.columns]);

  const toggleColumnVisibility = (colKey: string) => {
    setHiddenColumnKeys((prev) => {
      const next = prev.includes(colKey) ? prev.filter((k) => k !== colKey) : [...prev, colKey];
      try {
        localStorage.setItem(colPrefKey, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  // Precompute entity options for filters used by this report
  const entityOptionsByType = useMemo(() => {
    const map: Record<string, EntitySearchOption[]> = {};
    for (const f of report.filters) {
      if (f.type === 'entity_search' && f.entity && !map[f.entity]) {
        map[f.entity] = getEntitySearchOptions(f.entity, dataSource);
      }
    }
    return map;
  }, [report.filters, dataSource]);

  // Execute read-only report
  const result = useMemo(() => {
    try {
      return executeReport(
        {
          reportKey: report.key,
          filters: appliedFilters,
          page,
          pageSize,
          sortBy,
          sortDir,
        },
        dataSource,
        permissions
      );
    } catch (err) {
      return {
        reportKey: report.key,
        reportName: report.name,
        category: report.category,
        template: report.template,
        generatedAt: new Date().toISOString(),
        isIrdMode: dataSource.isIrdMode,
        appliedFilters,
        columns: [],
        rows: [],
        totalRowCount: 0,
        page,
        pageSize,
        totals: {},
        validationError: err instanceof Error ? err.message : 'Unable to run report.',
      };
    }
  }, [report, appliedFilters, page, pageSize, sortBy, sortDir, dataSource, permissions]);

  // Audit sensitive report runs (Finance & Accounting + Contact-detail reports)
  const lastAuditedSigRef = useRef<string>('');
  useEffect(() => {
    if (!onAuditEvent || result.validationError || !shouldAuditReportRun(report)) return;
    const sig = `${report.key}::${JSON.stringify(appliedFilters)}`;
    if (sig === lastAuditedSigRef.current) return;
    lastAuditedSigRef.current = sig;
    onAuditEvent({
      action: 'REPORT_RUN',
      reportKey: report.key,
      reportName: report.name,
      rowCount: result.totalRowCount,
      filters: appliedFilters,
    });
  }, [report, appliedFilters, result.totalRowCount, result.validationError, onAuditEvent]);

  const visibleColumns = useMemo(
    () => result.columns.filter((c) => !hiddenColumnKeys.includes(c.key)),
    [result.columns, hiddenColumnKeys]
  );

  const canExport = useMemo(() => canExportReport(permissions, report), [permissions, report]);

  const handleApplyFilters = () => {
    setPage(1);
    setAppliedFilters({ ...draftFilters });
    onFiltersChange?.({ ...draftFilters });
  };

  const handleResetFilters = () => {
    const fresh = getDefaultFiltersForReport(report);
    setDraftFilters(fresh);
    setAppliedFilters(fresh);
    setPage(1);
    onFiltersChange?.(fresh);
  };

  const handleDatePresetChange = (preset: DatePresetKey) => {
    if (preset === 'custom') {
      setDraftFilters((prev) => ({ ...prev, date_preset: 'custom' }));
      return;
    }
    const resolved = resolveDatePreset(preset);
    setDraftFilters((prev) => ({
      ...prev,
      date_preset: preset,
      date_from: resolved.from,
      date_to: resolved.to,
    }));
  };

  const handleSaveSearch = () => {
    const trimmed = saveSearchName.trim();
    if (!trimmed) return;
    const entry: SavedReportSearch = {
      id: `srch-${Date.now()}`,
      tenantId: dataSource.tenantId,
      userId: currentUserId,
      reportKey: report.key,
      name: trimmed,
      filters: { ...draftFilters },
      createdAt: new Date().toISOString(),
    };
    const next = [entry, ...savedSearches];
    setSavedSearches(next);
    try {
      localStorage.setItem(savedSearchKey, JSON.stringify(next));
    } catch {
      // ignore
    }
    setSaveSearchName('');
    setShowSaveModal(false);
  };

  const handleDeleteSavedSearch = (id: string) => {
    const next = savedSearches.filter((s) => s.id !== id);
    setSavedSearches(next);
    try {
      localStorage.setItem(savedSearchKey, JSON.stringify(next));
    } catch {
      // ignore
    }
  };

  const handleApplySavedSearch = (s: SavedReportSearch) => {
    const next = { ...defaultFilters, ...s.filters };
    setDraftFilters(next);
    setAppliedFilters(next);
    setPage(1);
    onFiltersChange?.(next);
  };

  const handleSort = (colKey: string) => {
    if (sortBy === colKey) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(colKey);
      setSortDir('asc');
    }
  };

  const buildFilterSummaryText = (): string => {
    const parts: string[] = [];
    if (appliedFilters.date_from && appliedFilters.date_to) {
      const fromBs = adToBs(String(appliedFilters.date_from)).formatted;
      const toBs = adToBs(String(appliedFilters.date_to)).formatted;
      parts.push(`Period: ${appliedFilters.date_from} to ${appliedFilters.date_to} (BS ${fromBs} – ${toBs})`);
    } else if (appliedFilters.as_of_date) {
      const asOfBs = adToBs(String(appliedFilters.as_of_date)).formatted;
      parts.push(`As Of: ${appliedFilters.as_of_date} (BS ${asOfBs})`);
    }
    if (appliedFilters.quick_search) {
      parts.push(`Search: "${appliedFilters.quick_search}"`);
    }
    return parts.join(' | ');
  };

  const handleExport = (format: 'csv' | 'xlsx' | 'print') => {
    if (!canExport) return;
    const fullRun = executeReport(
      {
        reportKey: report.key,
        filters: appliedFilters,
        sortBy,
        sortDir,
        exportAll: true,
      },
      dataSource,
      permissions,
      { bypassCache: true }
    );
    if (fullRun.validationError) return;

    const exportCols = fullRun.columns.filter((c) => !hiddenColumnKeys.includes(c.key));
    const headers = exportCols.map((c) => c.label);
    const dataRows: Array<Array<string | number>> = fullRun.rows.map((row) =>
      exportCols.map((c) => {
        const val = row[c.key];
        if (val === undefined || val === null) return '';
        if (c.type === 'percent') return `${val}%`;
        if (typeof val === 'number') return val;
        if (typeof val === 'boolean') return val ? 'Yes' : 'No';
        return String(val);
      })
    );

    const totalsRow: Array<string | number> | undefined =
      Object.keys(fullRun.totals).length > 0
        ? exportCols.map((c, idx) =>
            idx === 0
              ? 'TOTAL'
              : fullRun.totals[c.key] !== undefined
                ? c.type === 'currency'
                  ? formatCurrency(fullRun.totals[c.key])
                  : formatNumber(fullRun.totals[c.key])
                : ''
          )
        : undefined;

    const allRows = totalsRow ? [...dataRows, totalsRow] : dataRows;
    const stamp = new Date().toISOString().slice(0, 10);
    const filterLine = buildFilterSummaryText();
    const payload: ExportTablePayload = {
      title: `${report.code} — ${report.name}`,
      subtitle: filterLine ? `${report.description} | ${filterLine}` : report.description,
      companyName: dataSource.profile.name,
      panVatNumber: dataSource.profile.panVatNumber,
      headers,
      rows: allRows,
      footerNote: `Generated on ${new Date().toLocaleString()} | User: ${currentUserId} | Rows: ${fullRun.rows.length}`,
    };

    if (format === 'print') {
      exportTableToPrintPdf(payload);
    } else if (format === 'xlsx') {
      exportTableToExcel(payload, `${report.slug}-${stamp}`);
    } else {
      exportTableToCsv(payload, `${report.slug}-${stamp}`);
    }

    onAuditEvent?.({
      action: 'REPORT_EXPORT',
      reportKey: report.key,
      reportName: report.name,
      format,
      rowCount: fullRun.rows.length,
      filters: appliedFilters,
    });

    setExportMessage(
      format === 'print'
        ? `Prepared print/PDF preview for ${fullRun.rows.length.toLocaleString()} rows.`
        : `Exported ${fullRun.rows.length.toLocaleString()} rows (${format.toUpperCase()}).`
    );
    setTimeout(() => setExportMessage(null), 3500);
  };

  const renderCellValue = (col: ReportColumnDef, row: ReportRow) => {
    const raw = row[col.key];
    if (raw === undefined || raw === null || raw === '') {
      return <span className="text-slate-300">—</span>;
    }

    const displayNode = (() => {
      switch (col.type) {
        case 'currency':
          return <span className="tabular-nums font-medium">{formatCurrency(raw)}</span>;
        case 'number':
          return <span className="tabular-nums">{formatNumber(raw)}</span>;
        case 'percent':
          return <span className="tabular-nums">{Number(raw).toFixed(2)}%</span>;
        case 'dr_cr_balance':
          return <span className="tabular-nums font-semibold text-slate-800">{String(raw)}</span>;
        case 'status':
        case 'cbms_status': {
          const text = String(raw);
          return (
            <span
              className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold border ${getStatusBadgeClasses(text)}`}
            >
              {text}
            </span>
          );
        }
        case 'boolean':
          return raw ? 'Yes' : 'No';
        default:
          return <span>{String(raw)}</span>;
      }
    })();

    if (col.drillDown && row._rowType === 'data') {
      const isCustomerLedgerLink =
        (report.key === 'finance.customer_payment_list' ||
          report.key === 'finance.customer_finance_report') &&
        col.drillDown.type === 'customer';
      return (
        <button
          type="button"
          onClick={() => onDrillDown(col.drillDown!, row)}
          title={isCustomerLedgerLink ? 'Open Individual Customer Ledger' : 'Open linked record'}
          className="text-[#6347F5] hover:text-[#5236E0] hover:underline font-semibold text-left inline-flex items-center gap-1 cursor-pointer"
        >
          {displayNode}
          <ExternalLink className="w-3 h-3 opacity-65 shrink-0" />
        </button>
      );
    }

    return displayNode;
  };

  const activeFilterDefs = useMemo(
    () => report.filters.filter((f) => !(f.irdOnly && !dataSource.isIrdMode)),
    [report.filters, dataSource.isIrdMode]
  );

  const totalPages = Math.max(1, Math.ceil(result.totalRowCount / pageSize));

  return (
    <div className="space-y-4">
      {/* Header Bar */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <button
              type="button"
              onClick={onBack}
              className="mt-0.5 p-2 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-slate-900 transition-colors shrink-0"
              title="Back to Reports Catalogue"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="px-2 py-0.5 rounded-md bg-indigo-50 border border-indigo-200 text-indigo-700 text-xs font-bold tracking-wide">
                  {report.code}
                </span>
                <h2 className="text-lg font-bold text-slate-900 truncate">{report.name}</h2>
                {report.isStatutory && (
                  <span className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-semibold">
                    IRD Statutory
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => onToggleFavorite(report.key)}
                  className={`p-1 rounded-lg transition-colors ${
                    isFavorite ? 'text-amber-500 hover:bg-amber-50' : 'text-slate-400 hover:bg-slate-100'
                  }`}
                  title={isFavorite ? 'Remove from Favorites' : 'Add to Favorites'}
                >
                  <Star className={`w-4 h-4 ${isFavorite ? 'fill-amber-400' : ''}`} />
                </button>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">{report.description}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {report.reusesExistingTarget && onOpenLegacyModule && (
              <button
                type="button"
                onClick={() =>
                  onOpenLegacyModule(report.reusesExistingTarget!.tab, report.reusesExistingTarget!.subTab)
                }
                className="h-9 inline-flex items-center gap-1.5 px-3 rounded-xl border border-[#E5E7EB] bg-[#F8F9FB] hover:bg-[#F3F4F6] text-xs font-medium text-[#374151] transition-colors cursor-pointer"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Open {report.reusesExistingTarget.label}
              </button>
            )}

            {canExport && (
              <>
                <button
                  type="button"
                  onClick={() => handleExport('csv')}
                  disabled={Boolean(result.validationError)}
                  className="h-9 inline-flex items-center gap-1.5 px-3 rounded-xl border border-[#E5E7EB] bg-white hover:bg-[#F8F9FB] text-xs font-semibold text-[#374151] disabled:opacity-40 transition-colors cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-[#16A34A]" />
                  CSV
                </button>
                <button
                  type="button"
                  onClick={() => handleExport('xlsx')}
                  disabled={Boolean(result.validationError)}
                  className="h-9 inline-flex items-center gap-1.5 px-3 rounded-xl border border-[#E5E7EB] bg-white hover:bg-[#F8F9FB] text-xs font-semibold text-[#374151] disabled:opacity-40 transition-colors cursor-pointer"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-[#6347F5]" />
                  Excel
                </button>
                <button
                  type="button"
                  onClick={() => handleExport('print')}
                  disabled={Boolean(result.validationError)}
                  className="h-9 inline-flex items-center gap-1.5 px-3.5 rounded-xl bg-[#6347F5] hover:bg-[#5236E0] text-xs font-semibold text-white disabled:opacity-40 transition-colors cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Print / PDF
                </button>
              </>
            )}
          </div>
        </div>

        {exportMessage && (
          <div className="mt-3 px-3 py-2 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            {exportMessage}
          </div>
        )}
      </div>

      {/* Filter Bar */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm">
        <div className="px-4 py-2.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setShowFilters((s) => !s)}
            className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-600 hover:text-slate-900"
          >
            <Filter className="w-3.5 h-3.5 text-indigo-600" />
            Filters & Parameters
            <ChevronDown
              className={`w-3.5 h-3.5 transition-transform ${showFilters ? 'rotate-180' : ''}`}
            />
          </button>

          {/* Saved Search Chips */}
          <div className="flex flex-wrap items-center gap-1.5">
            {reportSavedSearches.map((s) => (
              <div
                key={s.id}
                className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 border border-indigo-200 px-2 py-0.5 text-xs text-indigo-700"
              >
                <button
                  type="button"
                  onClick={() => handleApplySavedSearch(s)}
                  className="inline-flex items-center gap-1 font-medium hover:underline"
                >
                  <BookmarkCheck className="w-3 h-3" />
                  {s.name}
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteSavedSearch(s.id)}
                  className="text-indigo-400 hover:text-rose-600 ml-0.5"
                  title="Delete saved search"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            ))}
            <button
              type="button"
              onClick={() => setShowSaveModal((v) => !v)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-600"
            >
              <Bookmark className="w-3 h-3" />
              Save Search
            </button>
          </div>
        </div>

        {showSaveModal && (
          <div className="px-4 py-2.5 bg-indigo-50/50 border-b border-indigo-100 flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={saveSearchName}
              onChange={(e) => setSaveSearchName(e.target.value)}
              placeholder="Name this saved search (e.g. Q1 Overdue Corporate)..."
              className="flex-1 min-w-[220px] rounded-lg border border-indigo-200 bg-white px-3 py-1.5 text-xs focus:outline-none focus:border-indigo-500"
            />
            <button
              type="button"
              onClick={handleSaveSearch}
              className="px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-semibold hover:bg-indigo-700"
            >
              Save
            </button>
            <button
              type="button"
              onClick={() => setShowSaveModal(false)}
              className="px-2.5 py-1.5 rounded-lg text-xs text-slate-500 hover:text-slate-800"
            >
              Cancel
            </button>
          </div>
        )}

        {showFilters && (
          <div className="p-4 space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
              {activeFilterDefs.map((f) => {
                if (f.type === 'date_range') {
                  const fromStr = String(draftFilters.date_from || '');
                  const toStr = String(draftFilters.date_to || '');
                  const fromBs = fromStr ? adToBs(fromStr).formatted : '';
                  const toBs = toStr ? adToBs(toStr).formatted : '';
                  return (
                    <div key={f.key} className="md:col-span-2 grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          {f.label} Preset {f.required && <span className="text-rose-500">*</span>}
                        </label>
                        <select
                          value={String(draftFilters.date_preset || 'this_fiscal_year')}
                          onChange={(e) => handleDatePresetChange(e.target.value as DatePresetKey)}
                          className="w-full h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 focus:outline-none focus:border-indigo-500"
                        >
                          {DATE_PRESET_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          From (AD) {fromBs && <span className="text-indigo-600 font-normal">· BS {fromBs}</span>}
                        </label>
                        <input
                          type="date"
                          value={fromStr}
                          onChange={(e) =>
                            setDraftFilters((prev) => ({
                              ...prev,
                              date_preset: 'custom',
                              date_from: e.target.value,
                            }))
                          }
                          className="w-full h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-700 focus:outline-none focus:border-indigo-500"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          To (AD) {toBs && <span className="text-indigo-600 font-normal">· BS {toBs}</span>}
                        </label>
                        <input
                          type="date"
                          value={toStr}
                          onChange={(e) =>
                            setDraftFilters((prev) => ({
                              ...prev,
                              date_preset: 'custom',
                              date_to: e.target.value,
                            }))
                          }
                          className="w-full h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-700 focus:outline-none focus:border-indigo-500"
                        />
                      </div>
                    </div>
                  );
                }

                if (f.type === 'as_of_date') {
                  const val = String(draftFilters.as_of_date || '');
                  const bsVal = val ? adToBs(val).formatted : '';
                  return (
                    <div key={f.key}>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        {f.label} {f.required && <span className="text-rose-500">*</span>}
                        {bsVal && <span className="text-indigo-600 font-normal ml-1">· BS {bsVal}</span>}
                      </label>
                      <input
                        type="date"
                        value={val}
                        onChange={(e) =>
                          setDraftFilters((prev) => ({ ...prev, as_of_date: e.target.value }))
                        }
                        className="w-full h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-700 focus:outline-none focus:border-indigo-500"
                      />
                    </div>
                  );
                }

                if (f.type === 'entity_search') {
                  return (
                    <div key={f.key}>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        {f.label} {f.required && <span className="text-rose-500">*</span>}
                      </label>
                      <EntitySearchPicker
                        filter={f}
                        options={entityOptionsByType[f.entity || ''] || []}
                        value={draftFilters[f.key]}
                        onChange={(next) => setDraftFilters((prev) => ({ ...prev, [f.key]: next }))}
                      />
                    </div>
                  );
                }

                if (f.type === 'multi_select') {
                  const selected = Array.isArray(draftFilters[f.key])
                    ? (draftFilters[f.key] as string[])
                    : [];
                  return (
                    <div key={f.key}>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        {f.label}
                      </label>
                      <div className="flex flex-wrap gap-1 min-h-[38px] rounded-lg border border-slate-300 bg-white p-1.5">
                        {(f.options || []).map((opt) => {
                          const active = selected.includes(opt.value);
                          return (
                            <button
                              key={opt.value}
                              type="button"
                              onClick={() => {
                                const next = active
                                  ? selected.filter((v) => v !== opt.value)
                                  : [...selected, opt.value];
                                setDraftFilters((prev) => ({ ...prev, [f.key]: next }));
                              }}
                              className={`px-2 py-0.5 rounded text-[11px] font-medium transition-colors border ${
                                active
                                  ? 'bg-indigo-600 text-white border-indigo-600'
                                  : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                              }`}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                }

                if (f.type === 'enum') {
                  return (
                    <div key={f.key}>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        {f.label}
                      </label>
                      <select
                        value={String(draftFilters[f.key] ?? '')}
                        onChange={(e) =>
                          setDraftFilters((prev) => ({ ...prev, [f.key]: e.target.value }))
                        }
                        className="w-full h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-700 focus:outline-none focus:border-indigo-500"
                      >
                        <option value="">All</option>
                        {(f.options || []).map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  );
                }

                if (f.type === 'number_range') {
                  const cur = (draftFilters[f.key] as { min?: string; max?: string }) || {};
                  return (
                    <div key={f.key}>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        {f.label}
                      </label>
                      <div className="grid grid-cols-2 gap-1.5">
                        <input
                          type="number"
                          placeholder="Min"
                          value={cur.min ?? ''}
                          onChange={(e) =>
                            setDraftFilters((prev) => ({
                              ...prev,
                              [f.key]: { ...cur, min: e.target.value },
                            }))
                          }
                          className="w-full h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs focus:outline-none focus:border-indigo-500"
                        />
                        <input
                          type="number"
                          placeholder="Max"
                          value={cur.max ?? ''}
                          onChange={(e) =>
                            setDraftFilters((prev) => ({
                              ...prev,
                              [f.key]: { ...cur, max: e.target.value },
                            }))
                          }
                          className="w-full h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs focus:outline-none focus:border-indigo-500"
                        />
                      </div>
                    </div>
                  );
                }

                if (f.type === 'boolean') {
                  const checked = draftFilters[f.key] === true || draftFilters[f.key] === 'true';
                  return (
                    <div key={f.key} className="flex items-end pb-1.5">
                      <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            setDraftFilters((prev) => ({ ...prev, [f.key]: e.target.checked }))
                          }
                          className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 w-4 h-4"
                        />
                        <span className="text-xs font-medium text-slate-700">{f.label}</span>
                      </label>
                    </div>
                  );
                }

                return (
                  <div key={f.key}>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      {f.label} {f.required && <span className="text-rose-500">*</span>}
                    </label>
                    <input
                      type="text"
                      value={String(draftFilters[f.key] ?? '')}
                      onChange={(e) =>
                        setDraftFilters((prev) => ({ ...prev, [f.key]: e.target.value }))
                      }
                      placeholder={f.placeholder || ''}
                      className="w-full h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-700 focus:outline-none focus:border-indigo-500"
                    />
                  </div>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
              <div className="text-[11px] text-slate-400">
                Read-only query · Tenant isolated · {dataSource.isIrdMode ? 'IRD CBMS Mode' : 'Non-IRD Standard Mode'}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-600"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Reset
                </button>
                <button
                  type="button"
                  onClick={handleApplyFilters}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-xs font-semibold text-white shadow-sm"
                >
                  <Play className="w-3.5 h-3.5" />
                  Run Report
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Validation Prompt / Error */}
      {result.validationError && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
          <div>
            <div className="text-sm font-semibold text-amber-900">Filter Selection Required</div>
            <p className="text-xs text-amber-800 mt-0.5">{result.validationError}</p>
          </div>
        </div>
      )}

      {/* Reconciliation Verification Strip */}
      {!result.validationError && result.reconciliationNote && (
        <div
          className={`rounded-2xl border p-3.5 flex flex-wrap items-center justify-between gap-3 ${
            result.reconciliationNote.isMatched
              ? 'bg-emerald-50/70 border-emerald-200'
              : 'bg-amber-50/70 border-amber-200'
          }`}
        >
          <div className="flex items-center gap-2.5">
            <ShieldCheck
              className={`w-5 h-5 shrink-0 ${
                result.reconciliationNote.isMatched ? 'text-emerald-600' : 'text-amber-600'
              }`}
            />
            <div>
              <div className="text-xs font-bold text-slate-800">{result.reconciliationNote.label}</div>
              <div className="text-[11px] text-slate-600">
                GL {result.reconciliationNote.controlAccountCode} ({result.reconciliationNote.controlAccountName})
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-xs tabular-nums">
            <div>
              <span className="text-slate-500">Report Total: </span>
              <span className="font-bold text-slate-900">
                {formatCurrency(result.reconciliationNote.reportAmount)}
              </span>
            </div>
            <div>
              <span className="text-slate-500">GL Balance: </span>
              <span className="font-bold text-slate-900">
                {formatCurrency(result.reconciliationNote.controlAmount)}
              </span>
            </div>
            <span
              className={`px-2 py-0.5 rounded font-bold ${
                result.reconciliationNote.isMatched
                  ? 'bg-emerald-100 text-emerald-800'
                  : 'bg-amber-100 text-amber-800'
              }`}
            >
              {result.reconciliationNote.isMatched
                ? 'Reconciled (Diff: Rs. 0.00)'
                : `Variance: ${formatCurrency(result.reconciliationNote.difference)}`}
            </span>
          </div>
        </div>
      )}

      {/* Summary KPI Cards */}
      {!result.validationError && result.summaryCards && result.summaryCards.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {result.summaryCards.map((card, i) => (
            <div key={i} className="bg-white rounded-xl border border-slate-200 p-3.5 shadow-sm">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                {card.label}
              </div>
              <div
                className={`text-xl font-bold mt-1 tabular-nums ${
                  card.tone === 'success'
                    ? 'text-emerald-700'
                    : card.tone === 'warning'
                      ? 'text-amber-700'
                      : card.tone === 'danger'
                        ? 'text-rose-700'
                        : card.tone === 'primary'
                          ? 'text-indigo-700'
                          : 'text-slate-900'
                }`}
              >
                {typeof card.value === 'number' ? card.value.toLocaleString('en-NP') : card.value}
              </div>
              {card.subtext && <div className="text-[11px] text-slate-400 mt-0.5">{card.subtext}</div>}
            </div>
          ))}
        </div>
      )}

      {/* Optional Chart (T8 Analysis Reports) */}
      {!result.validationError &&
        report.supportsChart &&
        result.chartData &&
        result.chartData.points.length > 0 && (
          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-600">
                <BarChart3 className="w-4 h-4 text-indigo-600" />
                Visual Summary
              </div>
              <button
                type="button"
                onClick={() => setShowChart((v) => !v)}
                className="text-xs text-indigo-600 hover:underline font-medium"
              >
                {showChart ? 'Hide Chart' : 'Show Chart'}
              </button>
            </div>
            {showChart && (
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={result.chartData.points.slice(0, 12)}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#64748b' }} />
                    <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                    <Tooltip />
                    <Legend wrapperStyle={{ fontSize: '12px' }} />
                    <Bar
                      dataKey="primary"
                      name={result.chartData.primaryLabel}
                      fill="#4f46e5"
                      radius={[4, 4, 0, 0]}
                    />
                    {result.chartData.secondaryLabel && (
                      <Bar
                        dataKey="secondary"
                        name={result.chartData.secondaryLabel}
                        fill="#10b981"
                        radius={[4, 4, 0, 0]}
                      />
                    )}
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>
        )}

      {/* Results Table Card */}
      {!result.validationError && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          {/* Table Controls Bar */}
          <div className="px-4 py-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                <input
                  type="text"
                  value={String(appliedFilters.quick_search || '')}
                  onChange={(e) => {
                    const val = e.target.value;
                    setDraftFilters((prev) => ({ ...prev, quick_search: val }));
                    setAppliedFilters((prev) => ({ ...prev, quick_search: val }));
                    setPage(1);
                  }}
                  placeholder="Quick search results..."
                  className="rounded-lg border border-slate-200 bg-slate-50 pl-8 pr-3 py-1.5 text-xs focus:bg-white focus:outline-none focus:border-indigo-500 w-56"
                />
              </div>

              {report.groupByOptions && report.groupByOptions.length > 0 && (
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] font-semibold text-slate-500">Group By:</span>
                  <select
                    value={String(appliedFilters.group_by || report.defaultGroupBy || 'none')}
                    onChange={(e) => {
                      const val = e.target.value;
                      setDraftFilters((prev) => ({ ...prev, group_by: val }));
                      setAppliedFilters((prev) => ({ ...prev, group_by: val }));
                      setPage(1);
                    }}
                    className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-700 focus:outline-none focus:border-indigo-500"
                  >
                    {report.groupByOptions.map((g) => (
                      <option key={g.value} value={g.value}>
                        {g.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <div className="flex items-center gap-2">
              <span className="text-xs text-slate-500">
                {result.totalRowCount.toLocaleString('en-NP')} rows
              </span>

              {/* Column Chooser */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setShowColPicker((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700"
                >
                  <Columns3 className="w-3.5 h-3.5" />
                  Columns ({visibleColumns.length}/{result.columns.length})
                </button>
                {showColPicker && (
                  <div className="absolute right-0 mt-1 w-60 rounded-xl border border-slate-200 bg-white shadow-xl p-2 z-30 max-h-72 overflow-y-auto">
                    <div className="text-[11px] font-bold text-slate-500 uppercase px-2 py-1">
                      Visible Columns
                    </div>
                    {result.columns.map((col) => {
                      const isVis = !hiddenColumnKeys.includes(col.key);
                      return (
                        <label
                          key={col.key}
                          className="flex items-center gap-2 px-2 py-1.5 rounded hover:bg-slate-50 cursor-pointer text-xs text-slate-700"
                        >
                          <input
                            type="checkbox"
                            checked={isVis}
                            onChange={() => toggleColumnVisibility(col.key)}
                            className="rounded border-slate-300 text-indigo-600"
                          />
                          <span className="truncate">{col.label}</span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Data Table */}
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200">
                  {report.supportsExpand && <th className="w-8 px-2 py-2.5" />}
                  {visibleColumns.map((col) => (
                    <th
                      key={col.key}
                      className={`px-3 py-2.5 text-[11px] font-bold uppercase tracking-wider text-slate-600 whitespace-nowrap ${
                        col.align === 'right'
                          ? 'text-right'
                          : col.align === 'center'
                            ? 'text-center'
                            : 'text-left'
                      }`}
                    >
                      {col.sortable ? (
                        <button
                          type="button"
                          onClick={() => handleSort(col.key)}
                          className={`inline-flex items-center gap-1 hover:text-indigo-700 ${
                            col.align === 'right' ? 'flex-row-reverse' : ''
                          }`}
                        >
                          <span>{col.label}</span>
                          <ArrowUpDown
                            className={`w-3 h-3 ${
                              sortBy === col.key ? 'text-indigo-600' : 'text-slate-300'
                            }`}
                          />
                        </button>
                      ) : (
                        col.label
                      )}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {result.rows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={visibleColumns.length + (report.supportsExpand ? 1 : 0)}
                      className="px-4 py-12 text-center text-slate-400"
                    >
                      No records matched the selected filters.
                    </td>
                  </tr>
                ) : (
                  result.rows.map((row) => {
                    const isOpening = row._rowType === 'opening';
                    const isClosing = row._rowType === 'closing';
                    const isGroupHeader = row._rowType === 'group_header';
                    const isSubtotal = row._rowType === 'subtotal';
                    const hasExpand = Array.isArray(row._expandRows) && row._expandRows.length > 0;
                    const isExpanded = Boolean(expandedRowIds[row._rowId]);

                    const rowClass = isGroupHeader
                      ? 'bg-slate-100 font-bold text-slate-800'
                      : isOpening || isClosing
                        ? 'bg-indigo-50/60 font-semibold text-indigo-950'
                        : isSubtotal
                          ? 'bg-slate-50 font-bold text-slate-900'
                          : 'hover:bg-slate-50/80 text-slate-700';

                    return (
                      <React.Fragment key={row._rowId}>
                        <tr className={rowClass}>
                          {report.supportsExpand && (
                            <td className="px-2 py-2 text-center">
                              {hasExpand && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedRowIds((prev) => ({
                                      ...prev,
                                      [row._rowId]: !prev[row._rowId],
                                    }))
                                  }
                                  className="p-0.5 rounded hover:bg-slate-200 text-slate-500"
                                >
                                  <ChevronRight
                                    className={`w-3.5 h-3.5 transition-transform ${
                                      isExpanded ? 'rotate-90' : ''
                                    }`}
                                  />
                                </button>
                              )}
                            </td>
                          )}
                          {visibleColumns.map((col, colIdx) => (
                            <td
                              key={col.key}
                              className={`px-3 py-2 whitespace-nowrap ${
                                col.align === 'right'
                                  ? 'text-right'
                                  : col.align === 'center'
                                    ? 'text-center'
                                    : 'text-left'
                              } ${colIdx === 0 && row._indentLevel ? 'pl-8' : ''}`}
                            >
                              {isGroupHeader && colIdx > 0 ? '' : renderCellValue(col, row)}
                            </td>
                          ))}
                        </tr>
                        {isExpanded &&
                          hasExpand &&
                          row._expandRows!.map((child) => (
                            <tr key={child._rowId} className="bg-slate-50/70 text-[11px] text-slate-600">
                              {report.supportsExpand && <td className="px-2 py-1.5" />}
                              {visibleColumns.map((col, cIdx) => (
                                <td
                                  key={col.key}
                                  className={`px-3 py-1.5 whitespace-nowrap ${
                                    col.align === 'right'
                                      ? 'text-right'
                                      : col.align === 'center'
                                        ? 'text-center'
                                        : 'text-left'
                                  } ${cIdx === 0 ? 'pl-7 text-slate-500' : ''}`}
                                >
                                  {renderCellValue(col, child)}
                                </td>
                              ))}
                            </tr>
                          ))}
                      </React.Fragment>
                    );
                  })
                )}
              </tbody>

              {/* Full-Set Totals Footer (computed over all matching rows, not just current page) */}
              {Object.keys(result.totals).length > 0 && result.rows.length > 0 && (
                <tfoot>
                  <tr className="bg-slate-900 text-white text-xs font-bold">
                    {report.supportsExpand && <td className="px-2 py-2.5" />}
                    {visibleColumns.map((col, idx) => (
                      <td
                        key={col.key}
                        className={`px-3 py-2.5 whitespace-nowrap ${
                          col.align === 'right'
                            ? 'text-right'
                            : col.align === 'center'
                              ? 'text-center'
                              : 'text-left'
                        }`}
                      >
                        {idx === 0
                          ? `TOTAL (${result.totalRowCount.toLocaleString('en-NP')} rows)`
                          : result.totals[col.key] !== undefined
                            ? col.type === 'currency'
                              ? formatCurrency(result.totals[col.key])
                              : formatNumber(result.totals[col.key])
                            : ''}
                      </td>
                    ))}
                  </tr>
                </tfoot>
              )}
            </table>
          </div>

          {/* Pagination Footer */}
          <div className="px-4 py-2.5 border-t border-slate-100 bg-slate-50/50 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
            <div className="flex items-center gap-2">
              <span>Rows per page:</span>
              <select
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  setPage(1);
                }}
                className="rounded border border-slate-200 bg-white px-2 py-1 text-xs"
              >
                <option value={25}>25</option>
                <option value={50}>50</option>
                <option value={100}>100</option>
              </select>
            </div>
            <div className="flex items-center gap-2">
              <span>
                Page {page} of {totalPages}
              </span>
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="p-1 rounded border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="p-1 rounded border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
