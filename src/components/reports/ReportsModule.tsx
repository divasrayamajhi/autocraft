import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Boxes,
  Clock,
  ExternalLink,
  FileBarChart2,
  Lock,
  Search,
  ShoppingBag,
  ShoppingCart,
  Star,
  Wrench,
  ChevronDown,
  ChevronRight,
} from 'lucide-react';
import {
  canExportReport,
  canViewReport,
  resolveReportPermissions,
} from '../../reports/permissions.ts';
import {
  REPORT_BY_KEY,
  REPORT_CATEGORIES,
  REPORT_REGISTRY,
  getReportByKeyOrRoute,
} from '../../reports/registry.ts';
import type {
  ReportCategory,
  ReportDataSource,
  ReportDefinition,
  ReportDrillDownTarget,
  ReportFilterValues,
  ReportRow,
} from '../../reports/types.ts';
import type { UserAccount, UserRole } from '../../types.ts';
import { GenericReportRunner } from './GenericReportRunner.tsx';
import { CustomerIndividualLedgerView } from './CustomerIndividualLedgerView.tsx';

interface ReportsModuleProps {
  dataSource: ReportDataSource;
  currentUser?: UserAccount | null;
  userRole: UserRole;
  enabledCategories?: ReportCategory[];
  activeCategory?: ReportCategory;
  onCategoryChange?: (category: ReportCategory) => void;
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

const CATEGORY_ICON_MAP: Record<ReportCategory, React.FC<{ className?: string }>> = {
  finance: BookOpen,
  sales: ShoppingBag,
  purchase: ShoppingCart,
  inventory: Boxes,
  service: Wrench,
};

function parseFiltersFromSearch(search: string): ReportFilterValues {
  const params = new URLSearchParams(search);
  const out: ReportFilterValues = {};
  for (const [key, val] of params.entries()) {
    if (!val) continue;
    if (val === 'true') out[key] = true;
    else if (val === 'false') out[key] = false;
    else if (val.includes(',') && !key.includes('date')) out[key] = val.split(',').filter(Boolean);
    else out[key] = val;
  }
  return out;
}

function serializeFiltersToQuery(filters: ReportFilterValues): string {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(filters)) {
    if (v === undefined || v === null || v === '') continue;
    if (Array.isArray(v)) {
      if (v.length > 0) params.set(k, v.join(','));
    } else if (typeof v === 'object') {
      const obj = v as { min?: string; max?: string };
      if (obj.min) params.set(`${k}_min`, String(obj.min));
      if (obj.max) params.set(`${k}_max`, String(obj.max));
    } else {
      params.set(k, String(v));
    }
  }
  const qs = params.toString();
  return qs ? `?${qs}` : '';
}

function parseReportFromWindowUrl(): {
  report: ReportDefinition | null;
  category: ReportCategory | null;
  filters: ReportFilterValues;
} {
  if (typeof window === 'undefined') return { report: null, category: null, filters: {} };
  const match = window.location.pathname.match(/^\/reports\/(finance|sales|purchase|inventory|service)(?:\/([a-z0-9-]+))?\/?$/i);
  if (!match) return { report: null, category: null, filters: {} };
  const category = match[1].toLowerCase() as ReportCategory;
  const slug = match[2]?.toLowerCase();
  const report = slug ? getReportByKeyOrRoute(category, slug) || null : null;
  const filters = parseFiltersFromSearch(window.location.search);
  return { report: report && report.coverageStatus !== 'blocked' ? report : null, category, filters };
}

export const ReportsModule: React.FC<ReportsModuleProps> = ({
  dataSource,
  currentUser,
  userRole,
  enabledCategories,
  activeCategory,
  onCategoryChange,
  onDrillDown,
  onOpenLegacyModule,
  onAuditEvent,
}) => {
  const userId = currentUser?.id || userRole;
  const isAdmin = (currentUser?.role || userRole) === 'Admin';
  const permissions = useMemo(
    () => resolveReportPermissions({ user: currentUser, role: userRole }),
    [currentUser, userRole]
  );

  const enabledCategorySet = useMemo(
    () => (Array.isArray(enabledCategories) ? new Set<ReportCategory>(enabledCategories) : null),
    [enabledCategories]
  );

  // Permitted active reports (intersected with tenant-enabled module categories)
  const activeReports = useMemo(
    () =>
      REPORT_REGISTRY.filter(
        (r) =>
          r.coverageStatus !== 'blocked' &&
          (!enabledCategorySet || enabledCategorySet.has(r.category)) &&
          canViewReport(permissions, r)
      ),
    [permissions, enabledCategorySet]
  );

  const blockedReports = useMemo(
    () =>
      REPORT_REGISTRY.filter(
        (r) =>
          r.coverageStatus === 'blocked' &&
          (!enabledCategorySet || enabledCategorySet.has(r.category))
      ),
    [enabledCategorySet]
  );

  const visibleCategories = useMemo(
    () =>
      REPORT_CATEGORIES.filter((cat) =>
        activeReports.some((r) => r.category === cat.id)
      ),
    [activeReports]
  );

  const initialUrlState = useMemo(() => parseReportFromWindowUrl(), []);
  const [selectedReportKey, setSelectedReportKey] = useState<string | null>(() => {
    if (
      initialUrlState.report &&
      (!enabledCategorySet || enabledCategorySet.has(initialUrlState.report.category)) &&
      canViewReport(permissions, initialUrlState.report)
    ) {
      return initialUrlState.report.key;
    }
    return null;
  });
  const [urlInitialFilters, setUrlInitialFilters] = useState<ReportFilterValues>(
    initialUrlState.filters
  );
  const [selectedCategory, setSelectedCategory] = useState<ReportCategory>(() => {
    const preferred = activeCategory || initialUrlState.category;
    if (preferred && (!enabledCategorySet || enabledCategorySet.has(preferred))) {
      return preferred;
    }
    return visibleCategories[0]?.id || 'service';
  });
  const [globalQuery, setGlobalQuery] = useState('');
  const [showBlocked, setShowBlocked] = useState(false);
  const [activeCustomerLedger, setActiveCustomerLedger] = useState<{
    customerId: string;
    customerName: string;
    sourceReportKey: string;
    sourceReportName: string;
  } | null>(null);

  // Keep selectedCategory & selectedReportKey valid if tenant module entitlements change
  useEffect(() => {
    if (
      visibleCategories.length > 0 &&
      !visibleCategories.some((cat) => cat.id === selectedCategory)
    ) {
      const fallback = visibleCategories[0].id;
      setSelectedCategory(fallback);
      setSelectedReportKey(null);
      onCategoryChange?.(fallback);
    }
  }, [visibleCategories, selectedCategory, onCategoryChange]);

  // Sync sidebar sub-tab change with module category & exit active report if user clicked a different sidebar category
  useEffect(() => {
    if (
      activeCategory &&
      activeCategory !== selectedCategory &&
      (!enabledCategorySet || enabledCategorySet.has(activeCategory))
    ) {
      setSelectedCategory(activeCategory);
      setSelectedReportKey(null);
      setActiveCustomerLedger(null);
      if (typeof window !== 'undefined') {
        window.history.replaceState(null, '', `/reports/${activeCategory}`);
      }
    }
  }, [activeCategory, enabledCategorySet]);

  // Listen to browser Back / Forward for shareable URLs
  useEffect(() => {
    const onPopState = () => {
      const parsed = parseReportFromWindowUrl();
      if (parsed.category && (!enabledCategorySet || enabledCategorySet.has(parsed.category))) {
        setSelectedCategory(parsed.category);
      }
      if (
        parsed.report &&
        (!enabledCategorySet || enabledCategorySet.has(parsed.report.category)) &&
        canViewReport(permissions, parsed.report)
      ) {
        setUrlInitialFilters(parsed.filters);
        setSelectedReportKey(parsed.report.key);
      } else {
        setSelectedReportKey(null);
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [permissions, enabledCategorySet]);

  // Favorites & Recently Run (per-tenant per-user)
  const favStorageKey = `acp_report_favorites_${dataSource.tenantId}_${userId}`;
  const recentStorageKey = `acp_report_recent_${dataSource.tenantId}_${userId}`;

  const [favorites, setFavorites] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(favStorageKey);
      return raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      return [];
    }
  });

  const [recentlyRun, setRecentlyRun] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(recentStorageKey);
      return raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      return [];
    }
  });

  const toggleFavorite = (reportKey: string) => {
    setFavorites((prev) => {
      const next = prev.includes(reportKey)
        ? prev.filter((k) => k !== reportKey)
        : [reportKey, ...prev];
      try {
        localStorage.setItem(favStorageKey, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const openReport = (report: ReportDefinition, initialFilters?: ReportFilterValues) => {
    if (!canViewReport(permissions, report) || report.coverageStatus === 'blocked') return;
    setUrlInitialFilters(initialFilters || {});
    setSelectedReportKey(report.key);
    setSelectedCategory(report.category);
    onCategoryChange?.(report.category);

    // Record recently run
    setRecentlyRun((prev) => {
      const next = [report.key, ...prev.filter((k) => k !== report.key)].slice(0, 8);
      try {
        localStorage.setItem(recentStorageKey, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });

    if (typeof window !== 'undefined') {
      const qs = initialFilters ? serializeFiltersToQuery(initialFilters) : '';
      window.history.pushState(null, '', `/reports/${report.category}/${report.slug}${qs}`);
    }
  };

  const handleBackToLanding = () => {
    setActiveCustomerLedger(null);
    setSelectedReportKey(null);
    if (typeof window !== 'undefined') {
      window.history.pushState(null, '', `/reports/${selectedCategory}`);
    }
  };

  const handleFiltersUrlSync = (filters: ReportFilterValues) => {
    const activeRep = selectedReportKey ? REPORT_BY_KEY.get(selectedReportKey) : null;
    if (!activeRep || typeof window === 'undefined') return;
    const qs = serializeFiltersToQuery(filters);
    window.history.replaceState(null, '', `/reports/${activeRep.category}/${activeRep.slug}${qs}`);
  };

  const selectedReport = selectedReportKey ? REPORT_BY_KEY.get(selectedReportKey) || null : null;

  // Render Individual Customer Ledger when opened from Customer Payment List or Customer Finance Report
  if (
    activeCustomerLedger &&
    selectedReport &&
    canViewReport(permissions, selectedReport)
  ) {
    return (
      <CustomerIndividualLedgerView
        dataSource={dataSource}
        customerId={activeCustomerLedger.customerId}
        customerName={activeCustomerLedger.customerName}
        sourceReportName={activeCustomerLedger.sourceReportName}
        canExport={canExportReport(permissions, selectedReport)}
        currentUserId={userId}
        onBack={() => setActiveCustomerLedger(null)}
        onSelectCustomer={(nextId, nextName) =>
          setActiveCustomerLedger((prev) =>
            prev
              ? {
                  ...prev,
                  customerId: nextId,
                  customerName: nextName,
                }
              : null
          )
        }
      />
    );
  }

  // Render Generic Report Runner when a report is open
  if (selectedReport && canViewReport(permissions, selectedReport)) {
    const handleReportDrillDown = (target: ReportDrillDownTarget, row: ReportRow) => {
      if (
        (selectedReport.key === 'finance.customer_payment_list' ||
          selectedReport.key === 'finance.customer_finance_report') &&
        target.type === 'customer'
      ) {
        const custId = String(row[target.idField] || row.customerId || '');
        const custName = String(row.customerName || 'Customer');
        setActiveCustomerLedger({
          customerId: custId,
          customerName: custName,
          sourceReportKey: selectedReport.key,
          sourceReportName: selectedReport.name,
        });
        return;
      }
      onDrillDown(target, row);
    };

    return (
      <GenericReportRunner
        report={selectedReport}
        dataSource={dataSource}
        permissions={permissions}
        currentUserId={userId}
        initialFilters={urlInitialFilters}
        isFavorite={favorites.includes(selectedReport.key)}
        onToggleFavorite={toggleFavorite}
        onFiltersChange={handleFiltersUrlSync}
        onBack={handleBackToLanding}
        onDrillDown={handleReportDrillDown}
        onOpenLegacyModule={onOpenLegacyModule}
        onAuditEvent={onAuditEvent}
      />
    );
  }

  // Landing Page Filtering
  const trimmedQ = globalQuery.trim().toLowerCase();
  const searchedReports = trimmedQ
    ? activeReports.filter(
        (r) =>
          r.name.toLowerCase().includes(trimmedQ) ||
          r.code.toLowerCase().includes(trimmedQ) ||
          r.description.toLowerCase().includes(trimmedQ) ||
          r.category.toLowerCase().includes(trimmedQ)
      )
    : activeReports.filter((r) => r.category === selectedCategory);

  const favoriteReports = favorites
    .map((k) => REPORT_BY_KEY.get(k))
    .filter((r): r is ReportDefinition => Boolean(r && canViewReport(permissions, r)));

  const recentReports = recentlyRun
    .map((k) => REPORT_BY_KEY.get(k))
    .filter((r): r is ReportDefinition => Boolean(r && canViewReport(permissions, r)));

  return (
    <div className="space-y-5">
      {/* Top Search & Overview Bar */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[260px] max-w-xl">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
            <input
              type="text"
              value={globalQuery}
              onChange={(e) => setGlobalQuery(e.target.value)}
              placeholder="Find any report by name, code (e.g. F4, S7, I7, V14), or keyword..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 pl-10 pr-4 py-2.5 text-sm text-slate-800 focus:bg-white focus:outline-none focus:border-indigo-500 transition-colors"
            />
          </div>
          <div className="flex items-center gap-3 text-xs text-slate-500">
            <span className="px-2.5 py-1 rounded-lg bg-indigo-50 border border-indigo-100 text-indigo-700 font-semibold">
              {activeReports.length} Active Reports
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 font-medium">
              {dataSource.isIrdMode ? 'IRD CBMS Tenant' : 'Standard Non-IRD Tenant'}
            </span>
          </div>
        </div>

        {/* Category Pills */}
        <div className="flex flex-wrap items-center gap-2 mt-4 pt-3 border-t border-slate-100">
          {visibleCategories.map((cat) => {
            const Icon = CATEGORY_ICON_MAP[cat.id];
            const count = activeReports.filter((r) => r.category === cat.id).length;
            const isActive = !trimmedQ && selectedCategory === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => {
                  setGlobalQuery('');
                  setSelectedCategory(cat.id);
                  onCategoryChange?.(cat.id);
                  if (typeof window !== 'undefined') {
                    window.history.replaceState(null, '', `/reports/${cat.id}`);
                  }
                }}
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold transition-all border ${
                  isActive
                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{cat.label}</span>
                <span
                  className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold ${
                    isActive ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-500'
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Favorites & Recently Run */}
      {!trimmedQ && (favoriteReports.length > 0 || recentReports.length > 0) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {favoriteReports.length > 0 && (
            <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-600 mb-3">
                <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-400" />
                Favorites
              </div>
              <div className="flex flex-wrap gap-2">
                {favoriteReports.map((rep) => (
                  <button
                    key={rep.key}
                    type="button"
                    onClick={() => openReport(rep)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-50/70 hover:bg-amber-100 border border-amber-200 text-xs font-semibold text-amber-900 transition-colors"
                  >
                    <span className="text-[10px] font-bold text-amber-700">{rep.code}</span>
                    <span>{rep.name}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {recentReports.length > 0 && (
            <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-600 mb-3">
                <Clock className="w-3.5 h-3.5 text-indigo-500" />
                Recently Run
              </div>
              <div className="flex flex-wrap gap-2">
                {recentReports.map((rep) => (
                  <button
                    key={rep.key}
                    type="button"
                    onClick={() => openReport(rep)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-50 hover:bg-indigo-50 border border-slate-200 hover:border-indigo-200 text-xs font-medium text-slate-700 hover:text-indigo-800 transition-colors"
                  >
                    <span className="text-[10px] font-bold text-slate-500">{rep.code}</span>
                    <span>{rep.name}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Report Cards Grid */}
      <div>
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-bold text-slate-800">
            {trimmedQ
              ? `Search Results for "${globalQuery}" (${searchedReports.length})`
              : REPORT_CATEGORIES.find((c) => c.id === selectedCategory)?.label}
          </h3>
          {!trimmedQ && (
            <span className="text-xs text-slate-400">
              {REPORT_CATEGORIES.find((c) => c.id === selectedCategory)?.description}
            </span>
          )}
        </div>

        {searchedReports.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-sm text-slate-400">
            No permitted reports match your search.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
            {searchedReports.map((rep) => {
              const isFav = favorites.includes(rep.key);
              return (
                <div
                  key={rep.key}
                  onClick={() => openReport(rep)}
                  className="group bg-white rounded-2xl border border-slate-200 hover:border-indigo-300 hover:shadow-md p-4 cursor-pointer transition-all flex flex-col justify-between gap-3"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="px-2 py-0.5 rounded-md bg-indigo-50 border border-indigo-100 text-indigo-700 text-[11px] font-bold shrink-0">
                          {rep.code}
                        </span>
                        <h4 className="text-sm font-bold text-slate-900 group-hover:text-indigo-700 transition-colors truncate">
                          {rep.name}
                        </h4>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleFavorite(rep.key);
                        }}
                        className={`p-1 rounded-lg transition-colors shrink-0 ${
                          isFav
                            ? 'text-amber-500 hover:bg-amber-50'
                            : 'text-slate-300 hover:text-slate-600 hover:bg-slate-100'
                        }`}
                        title={isFav ? 'Remove Favorite' : 'Star Favorite'}
                      >
                        <Star className={`w-3.5 h-3.5 ${isFav ? 'fill-amber-400' : ''}`} />
                      </button>
                    </div>
                    <p className="text-xs text-slate-500 mt-1.5 line-clamp-2">{rep.description}</p>
                  </div>

                  <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-[11px]">
                    <div className="flex items-center gap-1.5">
                      {rep.isStatutory && (
                        <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 font-semibold border border-emerald-200">
                          Statutory
                        </span>
                      )}
                      {rep.reusesExistingTarget && (
                        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-medium">
                          <ExternalLink className="w-2.5 h-2.5" />
                          Linked
                        </span>
                      )}
                      {rep.supportsChart && (
                        <span className="px-1.5 py-0.5 rounded bg-indigo-50/70 text-indigo-600 font-medium">
                          Chart
                        </span>
                      )}
                    </div>
                    <span className="inline-flex items-center gap-1 font-semibold text-indigo-600 group-hover:translate-x-0.5 transition-transform">
                      Open
                      <ChevronRight className="w-3.5 h-3.5" />
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Admin-only Collapsible Blocked / Unavailable Data Coverage Notice */}
      {isAdmin && blockedReports.length > 0 && (
        <div className="bg-slate-50 rounded-2xl border border-slate-200 overflow-hidden">
          <button
            type="button"
            onClick={() => setShowBlocked((v) => !v)}
            className="w-full px-4 py-3 flex items-center justify-between text-xs font-semibold text-slate-600 hover:bg-slate-100/80 transition-colors"
          >
            <span className="inline-flex items-center gap-2">
              <Lock className="w-3.5 h-3.5 text-slate-400" />
              Unavailable Reports Requiring Additional Modules or Specifications ({blockedReports.length})
            </span>
            <ChevronDown
              className={`w-4 h-4 text-slate-400 transition-transform ${showBlocked ? 'rotate-180' : ''}`}
            />
          </button>
          {showBlocked && (
            <div className="p-4 pt-0 grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {blockedReports.map((rep) => (
                <div
                  key={rep.key}
                  className="rounded-xl border border-slate-200 bg-white p-3 text-xs"
                >
                  <div className="flex items-center gap-2">
                    <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-bold text-[10px]">
                      {rep.code}
                    </span>
                    <span className="font-semibold text-slate-800">{rep.name}</span>
                    <span className="ml-auto text-[10px] uppercase font-bold text-slate-400">
                      {rep.category}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1">{rep.blockedReason}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export const ReportsEmptyPlaceholderIcon = FileBarChart2;
