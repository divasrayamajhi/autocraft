import React, { useEffect, useMemo, useState } from 'react';
import {
  Building2,
  Plus,
  Download,
  CheckCircle2,
  X,
  Trash2,
  Edit3,
  FileSpreadsheet,
  Calculator,
  Landmark,
  AlertCircle,
} from 'lucide-react';
import type {
  FinancialAccount,
  FixedAsset,
  FixedAssetBookDepMethod,
  FixedAssetOrigin,
  FixedAssetStatus,
  FixedAssetTaxPool,
  FixedAssetTaxPoolOpening,
  PostedDepreciationRun,
  PurchaseBillPaymentMethod,
  WorkshopProfile,
} from '../../types';
import {
  FIXED_ASSET_TAX_POOLS,
  NEPAL_FISCAL_YEARS,
  TAX_POOL_ORDER,
  bsStringToAd,
  computeAnnex5TaxDepreciation,
  computeBookDepreciationForYear,
  downloadFixedAssetsYearEndExcelPack,
  formatNepaliDecimal,
  getFiscalYearBounds,
  getNepalFiscalYearFromBsString,
  getPreviousFiscalYear,
  normalizeFiscalYear3,
} from '../../utils/fixedAssetsEngine';
import { adToBs, getTodayAd } from '../../utils/nepaliDate';
import { generateUniqueId, round2 } from '../../utils/accountingEngine';
import { useEscapeKey } from '../../hooks/useKeyboardShortcuts';

export type FixedAssetsSubTab = 'register' | 'depreciation' | 'tax_depreciation';

interface FixedAssetsModuleProps {
  assets: FixedAsset[];
  taxPoolOpenings: FixedAssetTaxPoolOpening[];
  postedDepreciationRuns: PostedDepreciationRun[];
  financialAccounts: FinancialAccount[];
  profile: WorkshopProfile;
  currentUserName: string;
  externalSubTab?: string;
  onSubTabChange?: (subTab: FixedAssetsSubTab) => void;
  onAddAsset: (asset: FixedAsset) => void;
  onDisposeAsset: (
    assetId: string,
    disposal: {
      status: 'sold' | 'scrapped';
      disposalDateBs: string;
      disposalDateAd: string;
      saleProceeds: number;
      disposalNote?: string;
    }
  ) => void;
  onSetTaxPoolOpening: (fiscalYear: string, pool: FixedAssetTaxPool, openingWdv: number) => void;
  onResetTaxPoolOpening?: (fiscalYear: string, pool: FixedAssetTaxPool) => void;
  onDeleteAsset?: (assetId: string) => void;
  onPostDepreciation: (fiscalYear: string) => { success: boolean; message: string };
  onUndoDepreciation?: (fiscalYear: string) => { success: boolean; message: string };
}

const VALID_SUBTABS: FixedAssetsSubTab[] = ['register', 'depreciation', 'tax_depreciation'];

const PURCHASE_PAYMENT_OPTIONS: Array<PurchaseBillPaymentMethod | 'Hire Purchase / Loan'> = [
  'Bank Transfer',
  'Cash',
  'Cheque',
  'eSewa',
  'Khalti',
  'connectIPS',
  'Credit (Not Paid)',
  'Hire Purchase / Loan',
];

export const FixedAssetsModule: React.FC<FixedAssetsModuleProps> = ({
  assets,
  taxPoolOpenings,
  postedDepreciationRuns,
  financialAccounts,
  profile,
  currentUserName,
  externalSubTab,
  onSubTabChange,
  onAddAsset,
  onDisposeAsset,
  onSetTaxPoolOpening,
  onResetTaxPoolOpening,
  onDeleteAsset,
  onPostDepreciation,
  onUndoDepreciation,
}) => {
  const [activeSubTab, setActiveSubTab] = useState<FixedAssetsSubTab>(() =>
    externalSubTab && VALID_SUBTABS.includes(externalSubTab as FixedAssetsSubTab)
      ? (externalSubTab as FixedAssetsSubTab)
      : 'register'
  );

  useEffect(() => {
    if (externalSubTab && VALID_SUBTABS.includes(externalSubTab as FixedAssetsSubTab)) {
      setActiveSubTab(externalSubTab as FixedAssetsSubTab);
    }
  }, [externalSubTab]);

  const handleTabSelect = (tab: FixedAssetsSubTab) => {
    setActiveSubTab(tab);
    onSubTabChange?.(tab);
  };

  const defaultTodayBs = useMemo(() => adToBs(getTodayAd()).formatted, []);
  const defaultCurrentFy = useMemo(() => {
    const raw = profile?.fiscalYear || getNepalFiscalYearFromBsString(defaultTodayBs);
    const normalized = normalizeFiscalYear3(raw);
    return NEPAL_FISCAL_YEARS.includes(normalized) ? normalized : '2083/084';
  }, [profile?.fiscalYear, defaultTodayBs]);
  const defaultTakeoverBs = useMemo(() => {
    const prevFy = getPreviousFiscalYear(defaultCurrentFy);
    return getFiscalYearBounds(prevFy).endBs;
  }, [defaultCurrentFy]);

  // Shared Fiscal Year selector (defaults to active workshop FY / current BS FY)
  const [selectedFy, setSelectedFy] = useState<string>(defaultCurrentFy);

  // Register status filter dropdown: In use / Sold or scrapped / All
  const [registerFilter, setRegisterFilter] = useState<'in_use' | 'disposed' | 'all'>('in_use');

  // Add Fixed Asset Modal State
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [assetName, setAssetName] = useState('');
  const [taxPool, setTaxPool] = useState<FixedAssetTaxPool>('B');
  const [origin, setOrigin] = useState<FixedAssetOrigin>('owned_before_app');
  const [datePutToUseBs, setDatePutToUseBs] = useState(defaultTodayBs);
  const [costWithoutVat, setCostWithoutVat] = useState('');
  const [takeoverDateBs, setTakeoverDateBs] = useState(defaultTakeoverBs);
  const [priorDepreciation, setPriorDepreciation] = useState('0');
  const [purchasePaidBy, setPurchasePaidBy] = useState<PurchaseBillPaymentMethod | 'Hire Purchase / Loan'>('Bank Transfer');
  const [purchaseAccountId, setPurchaseAccountId] = useState('');
  const [bookDepMethod, setBookDepMethod] = useState<FixedAssetBookDepMethod>('wdv');
  const [bookDepRatePct, setBookDepRatePct] = useState('25');
  const [assetNote, setAssetNote] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  // Dispose (Sell / Scrap) Modal State
  const [disposeTarget, setDisposeTarget] = useState<FixedAsset | null>(null);
  const [disposeStatus, setDisposeStatus] = useState<'sold' | 'scrapped'>('sold');
  const [disposeDateBs, setDisposeDateBs] = useState(() => adToBs(getTodayAd()).formatted);
  const [disposeProceeds, setDisposeProceeds] = useState('0');
  const [disposeNote, setDisposeNote] = useState('');

  // Inline "set from return" Tax Pool Opening WDV Editor
  const [editingPoolOpening, setEditingPoolOpening] = useState<{
    pool: FixedAssetTaxPool;
    value: string;
  } | null>(null);

  // Status banner for depreciation posting
  const [banner, setBanner] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  useEscapeKey(isAddModalOpen, () => setIsAddModalOpen(false));
  useEscapeKey(Boolean(disposeTarget), () => setDisposeTarget(null));
  useEscapeKey(Boolean(editingPoolOpening), () => setEditingPoolOpening(null));

  const activeFinancialAccounts = useMemo(
    () => (financialAccounts || []).filter((fa) => fa.isActive),
    [financialAccounts]
  );

  // Derived AD preview dates for the Add Fixed Asset form
  const datePutToUseAdPreview = useMemo(
    () => bsStringToAd(datePutToUseBs) || 'Invalid BS date',
    [datePutToUseBs]
  );
  const takeoverDateAdPreview = useMemo(
    () => bsStringToAd(takeoverDateBs) || 'Invalid BS date',
    [takeoverDateBs]
  );
  const disposeDateAdPreview = useMemo(
    () => bsStringToAd(disposeDateBs) || 'Invalid BS date',
    [disposeDateBs]
  );

  // Filtered Register rows
  const filteredAssets = useMemo(() => {
    return (assets || []).filter((a) => {
      if (registerFilter === 'in_use') return a.status === 'in_use';
      if (registerFilter === 'disposed') return a.status === 'sold' || a.status === 'scrapped';
      return true;
    });
  }, [assets, registerFilter]);

  // Book Depreciation Schedule for Selected FY
  const bookSchedule = useMemo(
    () => computeBookDepreciationForYear(assets || [], selectedFy),
    [assets, selectedFy]
  );

  const postedRunForFy = useMemo(
    () =>
      (postedDepreciationRuns || []).find(
        (r) => normalizeFiscalYear3(r.fiscalYear) === normalizeFiscalYear3(selectedFy)
      ),
    [postedDepreciationRuns, selectedFy]
  );

  // Tax Depreciation (Annex 5) Schedule for Selected FY
  const annex5Schedule = useMemo(
    () => computeAnnex5TaxDepreciation(assets || [], taxPoolOpenings || [], selectedFy),
    [assets, taxPoolOpenings, selectedFy]
  );

  const openAddAssetModal = () => {
    const todayBs = adToBs(getTodayAd()).formatted;
    setAssetName('');
    setTaxPool('B');
    setOrigin('owned_before_app');
    setDatePutToUseBs(todayBs);
    setCostWithoutVat('');
    setTakeoverDateBs(defaultTakeoverBs);
    setPriorDepreciation('0');
    setPurchasePaidBy('Bank Transfer');
    setPurchaseAccountId(activeFinancialAccounts[0]?.id || '');
    setBookDepMethod('wdv');
    setBookDepRatePct('25');
    setAssetNote('');
    setFormError(null);
    setIsAddModalOpen(true);
  };

  const handlePoolChange = (nextPool: FixedAssetTaxPool) => {
    setTaxPool(nextPool);
    setBookDepRatePct(String(FIXED_ASSET_TAX_POOLS[nextPool].ratePct));
  };

  const handleSaveAsset = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const trimmedName = assetName.trim();
    if (!trimmedName) {
      setFormError('Please enter the fixed asset name.');
      return;
    }

    const parsedCost = round2(Number(costWithoutVat) || 0);
    if (parsedCost <= 0) {
      setFormError('Cost (Rs, without VAT) must be greater than zero.');
      return;
    }

    const putAd = bsStringToAd(datePutToUseBs);
    if (!putAd) {
      setFormError('Enter a valid BS date for Date put to use (format YYYY-MM-DD, e.g. 2083-08-29).');
      return;
    }

    let takeoverAd: string | undefined;
    if (origin === 'owned_before_app') {
      const tkAd = bsStringToAd(takeoverDateBs);
      if (!tkAd) {
        setFormError('Enter a valid BS date for Book value taken over on (e.g. 2083-03-32).');
        return;
      }
      takeoverAd = tkAd;
    }

    const parsedPriorDep =
      origin === 'owned_before_app'
        ? round2(Math.min(parsedCost, Math.max(0, Number(priorDepreciation) || 0)))
        : 0;
    const parsedRate = Math.max(0, Math.min(100, Number(bookDepRatePct) || 0));

    const assetCode = `FA-${String((assets || []).length + 1).padStart(4, '0')}`;
    const newAsset: FixedAsset = {
      id: generateUniqueId('FA'),
      assetCode,
      name: trimmedName,
      taxPool,
      origin,
      datePutToUseBs: datePutToUseBs.trim(),
      datePutToUseAd: putAd,
      costWithoutVat: parsedCost,
      takeoverDateBs: origin === 'owned_before_app' ? takeoverDateBs.trim() : undefined,
      takeoverDateAd: takeoverAd,
      priorDepreciation: parsedPriorDep,
      purchasePaidBy: origin === 'bought_in_app' ? purchasePaidBy : undefined,
      purchaseFinancialAccountId:
        origin === 'bought_in_app' &&
        purchasePaidBy !== 'Credit (Not Paid)' &&
        purchasePaidBy !== 'Hire Purchase / Loan'
          ? purchaseAccountId || undefined
          : undefined,
      bookDepMethod,
      bookDepRatePct: parsedRate,
      note: assetNote.trim() || undefined,
      status: 'in_use' as FixedAssetStatus,
      createdBy: currentUserName,
      createdAt: new Date().toISOString(),
    };

    onAddAsset(newAsset);
    setIsAddModalOpen(false);
    setBanner({
      tone: 'success',
      text: `Saved "${newAsset.name}" (${newAsset.assetCode}, Pool ${newAsset.taxPool}) and posted opening ledger entry.`,
    });
  };

  const handleConfirmDispose = (e: React.FormEvent) => {
    e.preventDefault();
    if (!disposeTarget) return;
    const dispAd = bsStringToAd(disposeDateBs);
    if (!dispAd) return;
    onDisposeAsset(disposeTarget.id, {
      status: disposeStatus,
      disposalDateBs: disposeDateBs.trim(),
      disposalDateAd: dispAd,
      saleProceeds: disposeStatus === 'sold' ? round2(Math.max(0, Number(disposeProceeds) || 0)) : 0,
      disposalNote: disposeNote.trim() || undefined,
    });
    setDisposeTarget(null);
    setBanner({
      tone: 'success',
      text: `Marked "${disposeTarget.name}" as ${disposeStatus === 'sold' ? 'Sold' : 'Scrapped'}.`,
    });
  };

  const handlePostDepreciationClick = () => {
    const res = onPostDepreciation(selectedFy);
    setBanner({ tone: res.success ? 'success' : 'error', text: res.message });
  };

  const handleSavePoolOpening = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPoolOpening) return;
    const val = round2(Math.max(0, Number(editingPoolOpening.value) || 0));
    onSetTaxPoolOpening(selectedFy, editingPoolOpening.pool, val);
    setEditingPoolOpening(null);
    setBanner({
      tone: 'success',
      text: `Updated Pool ${editingPoolOpening.pool} opening WDV for FY ${selectedFy} to Rs. ${formatNepaliDecimal(val)} from return.`,
    });
  };

  const registerSummary = useMemo(() => {
    const inUse = (assets || []).filter((a) => a.status === 'in_use');
    const totalCost = round2(inUse.reduce((s, a) => s + (Number(a.costWithoutVat) || 0), 0));
    const currentNbv = round2(
      inUse.reduce((s, a) => {
        const match = bookSchedule.rows.find((r) => r.asset.id === a.id);
        return s + (match ? match.bookValueAtEnd : Math.max(0, a.costWithoutVat - a.priorDepreciation));
      }, 0)
    );
    return {
      inUseCount: inUse.length,
      disposedCount: (assets || []).length - inUse.length,
      totalCost,
      currentNbv,
    };
  }, [assets, bookSchedule.rows]);

  return (
    <div className="space-y-5">
      {/* Module Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#EEF2FF] border border-[#C7D2FE] flex items-center justify-center text-[#2450e6] shrink-0">
              <Building2 className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-lg sm:text-xl font-bold text-[#111827] tracking-tight">
                Fixed assets
              </h2>
              <p className="text-xs sm:text-[13px] text-[#6B7280] leading-snug">
                Furniture, computers, vehicles, machinery and buildings, with their depreciation
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={openAddAssetModal}
            className="w-full sm:w-auto min-h-[42px] sm:min-h-[38px] inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-[#2450e6] hover:bg-[#1d42c4] text-white transition whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Add asset</span>
          </button>
        </div>
      </div>

      {/* Inline Sub-Tab Switcher (mirrors Sidebar sub-tabs for fast mobile & desktop switching) */}
      <div className="flex items-center gap-1 border-b border-[#E8EBF0] overflow-x-auto no-scrollbar -mx-3 px-3 sm:mx-0 sm:px-0">
        {(
          [
            { id: 'register', label: 'Register' },
            { id: 'depreciation', label: 'Depreciation' },
            { id: 'tax_depreciation', label: 'Tax Depreciation (Annex 5)' },
          ] as Array<{ id: FixedAssetsSubTab; label: string }>
        ).map((tab) => {
          const isActive = activeSubTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => handleTabSelect(tab.id)}
              className={`min-h-[42px] px-3.5 py-2.5 text-xs sm:text-[13px] font-semibold border-b-2 transition whitespace-nowrap shrink-0 cursor-pointer ${
                isActive
                  ? 'border-[#2450e6] text-[#2450e6]'
                  : 'border-transparent text-[#6B7280] hover:text-[#111827]'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Feedback Banner */}
      {banner && (
        <div
          className={`px-4 py-3 rounded-xl border text-xs flex items-center justify-between gap-3 ${
            banner.tone === 'success'
              ? 'bg-[#ECFDF3] border-[#D1FADF] text-[#15803D]'
              : 'bg-[#FEF2F2] border-[#FECACA] text-[#B91C1C]'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            {banner.tone === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span className="font-medium">{banner.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="p-1 rounded hover:bg-black/5 shrink-0 cursor-pointer"
            aria-label="Dismiss notice"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* ==================================================================== */}
      {/* SUB-TAB 1: REGISTER                                                  */}
      {/* ==================================================================== */}
      {activeSubTab === 'register' && (
        <div className="space-y-4">
          {/* Compact KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-white border border-[#E8EBF0] rounded-xl p-3.5">
              <p className="text-[11px] font-medium text-[#6B7280]">Assets In Use</p>
              <p className="text-lg font-bold text-[#111827] font-mono tabular-nums mt-1">
                {registerSummary.inUseCount}
              </p>
              <p className="text-[11px] text-[#6B7280] mt-0.5">
                {registerSummary.disposedCount} sold or scrapped
              </p>
            </div>
            <div className="bg-white border border-[#E8EBF0] rounded-xl p-3.5">
              <p className="text-[11px] font-medium text-[#6B7280]">Original Cost (Excl. VAT)</p>
              <p className="text-lg font-bold text-[#111827] font-mono tabular-nums mt-1">
                Rs. {formatNepaliDecimal(registerSummary.totalCost)}
              </p>
              <p className="text-[11px] text-[#6B7280] mt-0.5">Active asset register</p>
            </div>
            <div className="bg-white border border-[#E8EBF0] rounded-xl p-3.5">
              <p className="text-[11px] font-medium text-[#6B7280]">Net Book Value ({selectedFy})</p>
              <p className="text-lg font-bold text-[#2450e6] font-mono tabular-nums mt-1">
                Rs. {formatNepaliDecimal(registerSummary.currentNbv)}
              </p>
              <p className="text-[11px] text-[#6B7280] mt-0.5">After book depreciation</p>
            </div>
            <div className="bg-white border border-[#E8EBF0] rounded-xl p-3.5">
              <p className="text-[11px] font-medium text-[#6B7280]">Tax Depreciation ({selectedFy})</p>
              <p className="text-lg font-bold text-[#111827] font-mono tabular-nums mt-1">
                Rs. {formatNepaliDecimal(annex5Schedule.totalDepreciation)}
              </p>
              <p className="text-[11px] text-[#6B7280] mt-0.5">Schedule 2 · Annex 5</p>
            </div>
          </div>

          {/* Filter Toolbar */}
          <div className="bg-white border border-[#E8EBF0] rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-[#E8EBF0] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <label htmlFor="fa-status-filter" className="text-xs font-medium text-[#6B7280] whitespace-nowrap">
                  Show
                </label>
                <select
                  id="fa-status-filter"
                  value={registerFilter}
                  onChange={(e) => setRegisterFilter(e.target.value as 'in_use' | 'disposed' | 'all')}
                  className="h-9 min-w-[175px] px-3 rounded-lg bg-white border border-[#D0D5DD] text-xs font-medium text-[#111827] focus:outline-none focus:border-[#2450e6]"
                >
                  <option value="in_use">In use</option>
                  <option value="disposed">Sold or scrapped</option>
                  <option value="all">All</option>
                </select>
                <span className="text-xs text-[#6B7280] font-mono tabular-nums">
                  {filteredAssets.length} item{filteredAssets.length === 1 ? '' : 's'}
                </span>
              </div>

              <button
                type="button"
                onClick={openAddAssetModal}
                className="w-full sm:w-auto min-h-[40px] sm:min-h-[36px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-[#2450e6] hover:bg-[#1d42c4] text-white transition whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add asset</span>
              </button>
            </div>

            {filteredAssets.length === 0 ? (
              <div className="px-6 py-12 text-center space-y-3">
                <div className="w-11 h-11 rounded-xl bg-[#F8F9FB] border border-[#E8EBF0] flex items-center justify-center mx-auto text-[#6B7280]">
                  <Building2 className="w-5 h-5" />
                </div>
                <div className="space-y-1 max-w-md mx-auto">
                  <h3 className="text-sm font-semibold text-[#111827]">
                    {assets.length === 0 ? 'No fixed assets recorded yet' : 'No assets match this filter'}
                  </h3>
                  <p className="text-xs text-[#6B7280] leading-relaxed">
                    Add computers, workshop lifts, furniture, vehicles or buildings to calculate book depreciation and Income Tax Act Schedule 2 (Annex 5) pools automatically.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={openAddAssetModal}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-[#2450e6] hover:bg-[#1d42c4] text-white transition cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add fixed asset</span>
                </button>
              </div>
            ) : (
              <>
                {/* Desktop Table */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-[#E8EBF0]">
                        <th className="px-4 py-3">Asset</th>
                        <th className="px-4 py-3">Tax Pool</th>
                        <th className="px-4 py-3">Put to Use (BS)</th>
                        <th className="px-4 py-3 text-right">Cost (Rs)</th>
                        <th className="px-4 py-3">Book Method</th>
                        <th className="px-4 py-3 text-right">Book Value (Rs)</th>
                        <th className="px-4 py-3">Status</th>
                        <th className="px-4 py-3 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F1F3F7] text-xs">
                      {filteredAssets.map((a) => {
                        const row = bookSchedule.rows.find((r) => r.asset.id === a.id);
                        const nbv = row
                          ? row.bookValueAtEnd
                          : round2(Math.max(0, a.costWithoutVat - (a.priorDepreciation || 0)));
                        return (
                          <tr key={a.id}>
                            <td className="px-4 py-3">
                              <div className="font-semibold text-[#111827]">{a.name}</div>
                              <div className="text-[11px] text-[#6B7280] mt-0.5">
                                <span className="font-mono">{a.assetCode}</span>
                                {' · '}
                                {a.origin === 'owned_before_app'
                                  ? 'Owned before app'
                                  : `Bought (${a.purchasePaidBy || 'Bank'})`}
                                {a.note ? ` · ${a.note}` : ''}
                              </div>
                            </td>
                            <td className="px-4 py-3 text-[#374151]">
                              <span className="font-semibold text-[#111827]">Pool {a.taxPool}</span>
                              <span className="text-[#6B7280]"> · {FIXED_ASSET_TAX_POOLS[a.taxPool].ratePct}%</span>
                            </td>
                            <td className="px-4 py-3 font-mono tabular-nums text-[#374151]">
                              <div>{a.datePutToUseBs}</div>
                              <div className="text-[10.5px] text-[#6B7280]">AD {a.datePutToUseAd}</div>
                            </td>
                            <td className="px-4 py-3 text-right font-mono tabular-nums font-medium text-[#111827]">
                              {formatNepaliDecimal(a.costWithoutVat)}
                            </td>
                            <td className="px-4 py-3 text-[#374151] font-mono tabular-nums">
                              {a.bookDepRatePct}% {a.bookDepMethod === 'wdv' ? 'WDV' : 'SLM'}
                            </td>
                            <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-[#111827]">
                              {formatNepaliDecimal(nbv)}
                            </td>
                            <td className="px-4 py-3">
                              {a.status === 'in_use' ? (
                                <span className="text-[#15803D] font-semibold">In use</span>
                              ) : (
                                <div>
                                  <span className="text-[#B91C1C] font-semibold">
                                    {a.status === 'sold' ? 'Sold' : 'Scrapped'}
                                  </span>
                                  {a.disposalDateBs && (
                                    <div className="text-[10.5px] text-[#6B7280] font-mono">
                                      {a.disposalDateBs}
                                      {a.status === 'sold' && a.saleProceeds
                                        ? ` · Rs. ${formatNepaliDecimal(a.saleProceeds)}`
                                        : ''}
                                    </div>
                                  )}
                                </div>
                              )}
                            </td>
                            <td className="px-4 py-3 text-right">
                              {a.status === 'in_use' ? (
                                <div className="inline-flex items-center justify-end gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setDisposeTarget(a);
                                      setDisposeStatus('sold');
                                      setDisposeDateBs(adToBs(getTodayAd()).formatted);
                                      setDisposeProceeds('0');
                                      setDisposeNote('');
                                    }}
                                    className="px-2.5 py-1.5 rounded-lg border border-[#E5E7EB] bg-white hover:bg-[#FEF2F2] hover:border-[#FECACA] hover:text-[#B91C1C] text-[11px] font-semibold text-[#4B5563] transition cursor-pointer whitespace-nowrap"
                                  >
                                    Sell / Scrap
                                  </button>
                                  {onDeleteAsset && (postedDepreciationRuns || []).length === 0 && (
                                    <button
                                      type="button"
                                      title="Remove asset"
                                      onClick={() => {
                                        onDeleteAsset(a.id);
                                        setBanner({
                                          tone: 'success',
                                          text: `Removed "${a.name}" (${a.assetCode}) from fixed asset register.`,
                                        });
                                      }}
                                      className="p-1.5 rounded-lg border border-[#E5E7EB] bg-white hover:bg-[#FEF2F2] hover:border-[#FECACA] text-[#6B7280] hover:text-[#B91C1C] transition cursor-pointer"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                </div>
                              ) : (
                                <span className="text-[11px] text-[#9CA3AF]">Disposed</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Mobile Cards */}
                <div className="md:hidden divide-y divide-[#F1F3F7]">
                  {filteredAssets.map((a) => {
                    const row = bookSchedule.rows.find((r) => r.asset.id === a.id);
                    const nbv = row
                      ? row.bookValueAtEnd
                      : round2(Math.max(0, a.costWithoutVat - (a.priorDepreciation || 0)));
                    return (
                      <div key={a.id} className="p-4 space-y-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-[#111827] truncate">{a.name}</div>
                            <div className="text-[11px] text-[#6B7280] mt-0.5">
                              <span className="font-mono">{a.assetCode}</span> · Pool {a.taxPool} (
                              {FIXED_ASSET_TAX_POOLS[a.taxPool].ratePct}%) · {a.bookDepRatePct}%{' '}
                              {a.bookDepMethod === 'wdv' ? 'WDV' : 'SLM'}
                            </div>
                          </div>
                          <span
                            className={`text-[11px] font-semibold shrink-0 ${
                              a.status === 'in_use' ? 'text-[#15803D]' : 'text-[#B91C1C]'
                            }`}
                          >
                            {a.status === 'in_use' ? 'In use' : a.status === 'sold' ? 'Sold' : 'Scrapped'}
                          </span>
                        </div>

                        <div className="grid grid-cols-2 gap-2 pt-1 text-xs">
                          <div className="bg-[#F8F9FB] rounded-lg px-3 py-2">
                            <div className="text-[10.5px] text-[#6B7280]">Cost (Excl. VAT)</div>
                            <div className="font-mono tabular-nums font-semibold text-[#111827]">
                              Rs. {formatNepaliDecimal(a.costWithoutVat)}
                            </div>
                          </div>
                          <div className="bg-[#F8F9FB] rounded-lg px-3 py-2">
                            <div className="text-[10.5px] text-[#6B7280]">Book Value</div>
                            <div className="font-mono tabular-nums font-semibold text-[#2450e6]">
                              Rs. {formatNepaliDecimal(nbv)}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center justify-between pt-1 text-[11px] text-[#6B7280]">
                          <span className="font-mono tabular-nums">
                            Put to use: {a.datePutToUseBs} BS
                          </span>
                          {a.status === 'in_use' && (
                            <button
                              type="button"
                              onClick={() => {
                                setDisposeTarget(a);
                                setDisposeStatus('sold');
                                setDisposeDateBs(adToBs(getTodayAd()).formatted);
                                setDisposeProceeds('0');
                                setDisposeNote('');
                              }}
                              className="min-h-[36px] px-3 rounded-lg border border-[#E5E7EB] bg-white text-[#4B5563] font-semibold cursor-pointer"
                            >
                              Sell / Scrap
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* SUB-TAB 2: DEPRECIATION IN THE BOOKS                                 */}
      {/* ==================================================================== */}
      {activeSubTab === 'depreciation' && (
        <div className="space-y-4">
          <div className="bg-white border border-[#E8EBF0] rounded-xl overflow-hidden">
            {/* Toolbar: Fiscal Year + Post depreciation for FY */}
            <div className="px-4 py-3.5 border-b border-[#E8EBF0] flex flex-col sm:flex-row sm:items-end justify-between gap-3">
              <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3">
                <div className="space-y-1">
                  <label
                    htmlFor="fa-book-fy"
                    className="block text-[11px] font-semibold uppercase tracking-wider text-[#6B7280]"
                  >
                    Fiscal year
                  </label>
                  <select
                    id="fa-book-fy"
                    value={selectedFy}
                    onChange={(e) => setSelectedFy(e.target.value)}
                    className="h-10 sm:h-9 min-w-[140px] px-3 rounded-lg bg-white border border-[#D0D5DD] text-xs font-semibold text-[#111827] font-mono tabular-nums focus:outline-none focus:border-[#2450e6]"
                  >
                    {NEPAL_FISCAL_YEARS.map((fy) => (
                      <option key={fy} value={fy}>
                        {fy}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="text-[11px] text-[#6B7280] font-mono tabular-nums sm:pt-4">
                  {bookSchedule.bounds.startBs} BS – {bookSchedule.bounds.endBs} BS
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {postedRunForFy ? (
                  <>
                    <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#ECFDF3] border border-[#D1FADF] text-xs font-semibold text-[#15803D]">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>
                        Posted for {selectedFy} ({postedRunForFy.journalEntryNumber})
                      </span>
                    </div>
                    {onUndoDepreciation && (
                      <button
                        type="button"
                        onClick={() => {
                          const res = onUndoDepreciation(selectedFy);
                          setBanner({ tone: res.success ? 'success' : 'error', text: res.message });
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-rose-300 bg-white hover:bg-rose-50 text-xs font-semibold text-rose-700 cursor-pointer"
                      >
                        <span>Undo Run</span>
                      </button>
                    )}
                  </>
                ) : (
                  <button
                    type="button"
                    disabled={bookSchedule.totalDepreciation <= 0}
                    onClick={handlePostDepreciationClick}
                    className="w-full sm:w-auto min-h-[42px] sm:min-h-[38px] inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-[#2450e6] hover:bg-[#1d42c4] text-white transition whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                  >
                    <Calculator className="w-3.5 h-3.5" />
                    <span>Post depreciation for {selectedFy}</span>
                  </button>
                )}
              </div>
            </div>

            {bookSchedule.rows.length === 0 ? (
              <div className="px-6 py-12 text-center text-xs text-[#6B7280]">
                No fixed assets are active for fiscal year <span className="font-mono font-semibold">{selectedFy}</span>. Add fixed assets in the Register tab to compute book depreciation.
              </div>
            ) : (
              <>
                {/* Desktop Table */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-[#E8EBF0]">
                        <th className="px-4 py-3">Asset</th>
                        <th className="px-4 py-3">Method</th>
                        <th className="px-4 py-3 text-right">Book value at start</th>
                        <th className="px-4 py-3 text-right">Depreciation</th>
                        <th className="px-4 py-3 text-right">Book value at end</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F1F3F7] text-[13px]">
                      {bookSchedule.rows.map((row) => (
                        <tr key={row.asset.id}>
                          <td className="px-4 py-3 font-medium text-[#111827]">
                            <span>
                              {row.asset.name} ({row.asset.taxPool})
                            </span>
                            {row.isProRated && (
                              <span className="ml-2 text-[11px] text-[#6B7280] font-mono">
                                ({row.daysInUse}/{row.totalFyDays} days)
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-[#4B5563] font-mono tabular-nums text-xs">
                            {row.methodLabel}
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums text-[#111827]">
                            {formatNepaliDecimal(row.bookValueAtStart)}
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums font-medium text-[#111827]">
                            {formatNepaliDecimal(row.depreciation)}
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-[#111827]">
                            {formatNepaliDecimal(row.bookValueAtEnd)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="border-t border-[#E8EBF0] bg-[#F8F9FB] font-bold text-[13px] text-[#111827]">
                        <td className="px-4 py-3" colSpan={2}>
                          Total
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums">
                          {formatNepaliDecimal(bookSchedule.totalBookValueAtStart)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-[#2450e6]">
                          {formatNepaliDecimal(bookSchedule.totalDepreciation)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums">
                          {formatNepaliDecimal(bookSchedule.totalBookValueAtEnd)}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>

                {/* Mobile Cards */}
                <div className="md:hidden divide-y divide-[#F1F3F7]">
                  {bookSchedule.rows.map((row) => (
                    <div key={row.asset.id} className="p-4 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-[#111827]">
                          {row.asset.name} ({row.asset.taxPool})
                        </span>
                        <span className="text-xs font-mono text-[#6B7280]">{row.methodLabel}</span>
                      </div>
                      <div className="grid grid-cols-3 gap-2 text-xs">
                        <div className="bg-[#F8F9FB] rounded-lg p-2.5">
                          <div className="text-[10px] text-[#6B7280]">Start BV</div>
                          <div className="font-mono tabular-nums font-semibold text-[#111827] mt-0.5">
                            {formatNepaliDecimal(row.bookValueAtStart)}
                          </div>
                        </div>
                        <div className="bg-[#EEF2FF] rounded-lg p-2.5">
                          <div className="text-[10px] text-[#2450e6]">Depreciation</div>
                          <div className="font-mono tabular-nums font-bold text-[#2450e6] mt-0.5">
                            {formatNepaliDecimal(row.depreciation)}
                          </div>
                        </div>
                        <div className="bg-[#F8F9FB] rounded-lg p-2.5">
                          <div className="text-[10px] text-[#6B7280]">End BV</div>
                          <div className="font-mono tabular-nums font-semibold text-[#111827] mt-0.5">
                            {formatNepaliDecimal(row.bookValueAtEnd)}
                          </div>
                        </div>
                      </div>
                    </div>
                  ))}
                  <div className="p-4 bg-[#F8F9FB] flex items-center justify-between text-xs font-bold text-[#111827]">
                    <span>Total Depreciation ({selectedFy})</span>
                    <span className="font-mono tabular-nums text-[#2450e6] text-sm">
                      Rs. {formatNepaliDecimal(bookSchedule.totalDepreciation)}
                    </span>
                  </div>
                </div>
              </>
            )}

            {/* Exact Accounting Footnote */}
            <div className="px-4 py-3 border-t border-[#E8EBF0] bg-[#FAFBFD] text-xs text-[#6B7280] leading-relaxed">
              Posting records one journal entry dated the last day of the year (Dr Depreciation Expense, Cr Accumulated Depreciation). Assets bought during the year are charged for the days they were in use.
            </div>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* SUB-TAB 3: TAX DEPRECIATION (ANNEX 5)                                */}
      {/* ==================================================================== */}
      {activeSubTab === 'tax_depreciation' && (
        <div className="space-y-4">
          <div className="bg-white border border-[#E8EBF0] rounded-xl overflow-hidden">
            {/* Toolbar: Fiscal Year + Year-end pack Excel download */}
            <div className="px-4 py-3.5 border-b border-[#E8EBF0] flex flex-col sm:flex-row sm:items-end justify-between gap-3">
              <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3">
                <div className="space-y-1">
                  <label
                    htmlFor="fa-tax-fy"
                    className="block text-[11px] font-semibold uppercase tracking-wider text-[#6B7280]"
                  >
                    Fiscal year
                  </label>
                  <select
                    id="fa-tax-fy"
                    value={selectedFy}
                    onChange={(e) => setSelectedFy(e.target.value)}
                    className="h-10 sm:h-9 min-w-[140px] px-3 rounded-lg bg-white border border-[#D0D5DD] text-xs font-semibold text-[#111827] font-mono tabular-nums focus:outline-none focus:border-[#2450e6]"
                  >
                    {NEPAL_FISCAL_YEARS.map((fy) => (
                      <option key={fy} value={fy}>
                        {fy}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="text-[11px] text-[#6B7280] font-mono tabular-nums sm:pt-4">
                  Income Tax Act 2058 · Schedule 2 (Annex 5)
                </div>
              </div>

              <button
                type="button"
                onClick={() =>
                  downloadFixedAssetsYearEndExcelPack(profile, assets || [], bookSchedule, annex5Schedule)
                }
                className="w-full sm:w-auto min-h-[42px] sm:min-h-[38px] inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-[#2450e6] hover:bg-[#1d42c4] text-white transition whitespace-nowrap shrink-0 cursor-pointer"
              >
                <FileSpreadsheet className="w-4 h-4" />
                <span>Year-end pack (Excel, includes Annex 5)</span>
                <Download className="w-3.5 h-3.5 ml-0.5" />
              </button>
            </div>

            {/* Desktop Table */}
            <div className="hidden lg:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E8EBF0]">
                    <th className="px-4 py-3">Pool</th>
                    <th className="px-4 py-3 text-right">Opening WDV</th>
                    <th className="px-4 py-3 text-right">Additions</th>
                    <th className="px-4 py-3 text-right">Counted this year</th>
                    <th className="px-4 py-3 text-right">Sale proceeds</th>
                    <th className="px-4 py-3 text-right">Base</th>
                    <th className="px-4 py-3 text-right">Depreciation</th>
                    <th className="px-4 py-3 text-right">Closing WDV</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F3F7] text-[13px]">
                  {annex5Schedule.rows.map((row) => (
                    <tr key={row.pool}>
                      <td className="px-4 py-3 font-medium text-[#111827] max-w-[270px]">
                        <div>{row.meta.label}</div>
                        {row.taxableGain > 0 && (
                          <div className="text-[11px] text-[#EA580C] font-medium mt-0.5">
                            Taxable disposal gain: Rs. {formatNepaliDecimal(row.taxableGain)}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">
                        <div className="font-medium text-[#111827]">
                          {formatNepaliDecimal(row.openingWdv)}
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setEditingPoolOpening({
                              pool: row.pool,
                              value: String(row.openingWdv),
                            })
                          }
                          className="inline-flex items-center gap-1 text-[11px] font-sans font-medium text-[#2450e6] hover:underline mt-0.5 cursor-pointer"
                        >
                          <Edit3 className="w-2.5 h-2.5" />
                          <span>set from return</span>
                        </button>
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-[#374151]">
                        {formatNepaliDecimal(row.additions)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-[#374151]">
                        {formatNepaliDecimal(row.countedThisYear)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-[#374151]">
                        {formatNepaliDecimal(row.saleProceeds)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-[#111827]">
                        {formatNepaliDecimal(row.base)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-[#2450e6]">
                        {formatNepaliDecimal(row.depreciation)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-[#111827]">
                        {formatNepaliDecimal(row.closingWdv)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t border-[#E8EBF0] bg-[#F8F9FB] font-bold text-[13px] text-[#111827]">
                    <td className="px-4 py-3" colSpan={6}>
                      Tax depreciation for {selectedFy}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-[#2450e6]">
                      {formatNepaliDecimal(annex5Schedule.totalDepreciation)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">
                      {formatNepaliDecimal(annex5Schedule.totalClosingWdv)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>

            {/* Mobile & Tablet Pool Cards */}
            <div className="lg:hidden divide-y divide-[#F1F3F7]">
              {annex5Schedule.rows.map((row) => (
                <div key={row.pool} className="p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="text-xs sm:text-[13px] font-semibold text-[#111827]">
                      {row.meta.label}
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setEditingPoolOpening({
                          pool: row.pool,
                          value: String(row.openingWdv),
                        })
                      }
                      className="text-[11px] font-semibold text-[#2450e6] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      set from return
                    </button>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                    <div className="bg-[#F8F9FB] rounded-lg p-2.5">
                      <div className="text-[10px] text-[#6B7280]">Opening WDV</div>
                      <div className="font-mono tabular-nums font-semibold text-[#111827] mt-0.5">
                        {formatNepaliDecimal(row.openingWdv)}
                      </div>
                    </div>
                    <div className="bg-[#F8F9FB] rounded-lg p-2.5">
                      <div className="text-[10px] text-[#6B7280]">Additions / Counted</div>
                      <div className="font-mono tabular-nums font-medium text-[#111827] mt-0.5">
                        {formatNepaliDecimal(row.countedThisYear)}
                      </div>
                    </div>
                    <div className="bg-[#EEF2FF] rounded-lg p-2.5">
                      <div className="text-[10px] text-[#2450e6]">Depreciation</div>
                      <div className="font-mono tabular-nums font-bold text-[#2450e6] mt-0.5">
                        {formatNepaliDecimal(row.depreciation)}
                      </div>
                    </div>
                    <div className="bg-[#F8F9FB] rounded-lg p-2.5">
                      <div className="text-[10px] text-[#6B7280]">Closing WDV</div>
                      <div className="font-mono tabular-nums font-semibold text-[#111827] mt-0.5">
                        {formatNepaliDecimal(row.closingWdv)}
                      </div>
                    </div>
                  </div>
                </div>
              ))}
              <div className="p-4 bg-[#F8F9FB] flex items-center justify-between text-xs font-bold text-[#111827]">
                <span>Tax depreciation for {selectedFy}</span>
                <span className="font-mono tabular-nums text-[#2450e6] text-sm">
                  Rs. {formatNepaliDecimal(annex5Schedule.totalDepreciation)}
                </span>
              </div>
            </div>

            {/* Exact Statutory Schedule 2 Note */}
            <div className="px-4 py-3.5 border-t border-[#E8EBF0] bg-[#FAFBFD] text-xs text-[#4B5563] leading-relaxed">
              Income Tax Act 2058, Schedule 2. Each pool is written down at its rate on the reducing balance. Additions count in full from Shrawan to Poush, two thirds from Magh to Chaitra and one third from Baisakh to Ashadh; the rest joins the pool next year. Sale proceeds reduce the pool, and any amount below zero is a taxable gain. If you filed returns before using the app, set each pool&apos;s opening value from your last return. Please confirm the figures with your auditor.
            </div>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* ADD FIXED ASSET MODAL                                                */}
      {/* ==================================================================== */}
      {isAddModalOpen && (
        <div className="fixed inset-0 z-50 bg-[#111827]/45 backdrop-blur-[1px] flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto">
          <div className="bg-white w-full sm:max-w-xl rounded-t-2xl sm:rounded-2xl border border-[#E8EBF0] max-h-[92vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E8EBF0] flex items-center justify-between shrink-0">
              <h3 className="text-base font-bold text-[#111827]">Add fixed asset</h3>
              <button
                type="button"
                onClick={() => setIsAddModalOpen(false)}
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-[#6B7280] hover:text-[#111827] hover:bg-[#F3F4F6] cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveAsset} className="flex-1 overflow-y-auto p-5 space-y-4">
              {formError && (
                <div className="px-3.5 py-2.5 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#B91C1C]">
                  {formError}
                </div>
              )}

              {/* Name * */}
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[#111827]">
                  Name <span className="text-[#EF4444]">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={assetName}
                  onChange={(e) => setAssetName(e.target.value)}
                  placeholder="e.g. Dell laptop, Office table, Bolero pickup"
                  className="w-full h-11 sm:h-10 px-3 rounded-lg border border-[#D0D5DD] text-sm sm:text-xs text-[#111827] placeholder:text-[#9CA3AF] focus:outline-none focus:border-[#2450e6]"
                />
              </div>

              {/* Tax pool (Income Tax Act Schedule 2) */}
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[#111827]">
                  Tax pool (Income Tax Act Schedule 2)
                </label>
                <select
                  value={taxPool}
                  onChange={(e) => handlePoolChange(e.target.value as FixedAssetTaxPool)}
                  className="w-full h-11 sm:h-10 px-3 rounded-lg bg-white border border-[#D0D5DD] text-sm sm:text-xs text-[#111827] focus:outline-none focus:border-[#2450e6]"
                >
                  {TAX_POOL_ORDER.map((code) => (
                    <option key={code} value={code}>
                      {FIXED_ASSET_TAX_POOLS[code].optionLabel}
                    </option>
                  ))}
                </select>
              </div>

              {/* Where it came from */}
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[#111827]">
                  Where it came from
                </label>
                <select
                  value={origin}
                  onChange={(e) => setOrigin(e.target.value as FixedAssetOrigin)}
                  className="w-full h-11 sm:h-10 px-3 rounded-lg bg-white border border-[#D0D5DD] text-sm sm:text-xs text-[#111827] focus:outline-none focus:border-[#2450e6]"
                >
                  <option value="owned_before_app">Owned before using the app</option>
                  <option value="bought_in_app">Bought while using the app</option>
                </select>
              </div>

              {/* Date put to use (BS) * & Cost (Rs, without VAT) * */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-[#111827]">
                    Date put to use (BS) <span className="text-[#EF4444]">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={datePutToUseBs}
                    onChange={(e) => setDatePutToUseBs(e.target.value)}
                    placeholder="2083-08-29"
                    className="w-full h-11 sm:h-10 px-3 rounded-lg border border-[#D0D5DD] font-mono tabular-nums text-sm sm:text-xs text-[#111827] focus:outline-none focus:border-[#2450e6]"
                  />
                  <p className="text-[11px] font-mono tabular-nums text-[#6B7280]">
                    AD {datePutToUseAdPreview}
                  </p>
                </div>

                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-[#111827]">
                    Cost (Rs, without VAT) <span className="text-[#EF4444]">*</span>
                  </label>
                  <input
                    type="number"
                    required
                    min="1"
                    step="0.01"
                    value={costWithoutVat}
                    onChange={(e) => setCostWithoutVat(e.target.value)}
                    placeholder="0.00"
                    className="w-full h-11 sm:h-10 px-3 rounded-lg border border-[#D0D5DD] font-mono tabular-nums text-sm sm:text-xs text-[#111827] focus:outline-none focus:border-[#2450e6]"
                  />
                </div>
              </div>

              {/* Conditional: Owned before using the app */}
              {origin === 'owned_before_app' ? (
                <div className="rounded-xl bg-[#F8F9FB] border border-[#E8EBF0] p-3.5 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div className="space-y-1">
                      <label className="block text-xs font-semibold text-[#111827]">
                        Book value taken over on (BS) <span className="text-[#EF4444]">*</span>
                      </label>
                      <input
                        type="text"
                        required
                        value={takeoverDateBs}
                        onChange={(e) => setTakeoverDateBs(e.target.value)}
                        placeholder="2083-03-32"
                        className="w-full h-11 sm:h-10 px-3 rounded-lg bg-white border border-[#D0D5DD] font-mono tabular-nums text-sm sm:text-xs text-[#111827] focus:outline-none focus:border-[#2450e6]"
                      />
                      <p className="text-[11px] font-mono tabular-nums text-[#6B7280]">
                        AD {takeoverDateAdPreview}
                      </p>
                    </div>

                    <div className="space-y-1">
                      <label className="block text-xs font-semibold text-[#111827]">
                        Depreciation charged until then (Rs)
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={priorDepreciation}
                        onChange={(e) => setPriorDepreciation(e.target.value)}
                        placeholder="0"
                        className="w-full h-11 sm:h-10 px-3 rounded-lg bg-white border border-[#D0D5DD] font-mono tabular-nums text-sm sm:text-xs text-[#111827] focus:outline-none focus:border-[#2450e6]"
                      />
                    </div>
                  </div>
                  <p className="text-[11.5px] text-[#6B7280] leading-relaxed">
                    Usually the last day of the fiscal year before you started using the app. The book value is added to the owner&apos;s capital.
                  </p>
                </div>
              ) : (
                <div className="rounded-xl bg-[#F8F9FB] border border-[#E8EBF0] p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div className="space-y-1">
                    <label className="block text-xs font-semibold text-[#111827]">Paid by</label>
                    <select
                      value={purchasePaidBy}
                      onChange={(e) =>
                        setPurchasePaidBy(e.target.value as PurchaseBillPaymentMethod | 'Hire Purchase / Loan')
                      }
                      className="w-full h-11 sm:h-10 px-3 rounded-lg bg-white border border-[#D0D5DD] text-sm sm:text-xs text-[#111827] focus:outline-none focus:border-[#2450e6]"
                    >
                      {PURCHASE_PAYMENT_OPTIONS.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  </div>

                  {purchasePaidBy !== 'Credit (Not Paid)' && purchasePaidBy !== 'Hire Purchase / Loan' && (
                    <div className="space-y-1">
                      <label className="block text-xs font-semibold text-[#111827]">Paid from account</label>
                      <select
                        value={purchaseAccountId}
                        onChange={(e) => setPurchaseAccountId(e.target.value)}
                        className="w-full h-11 sm:h-10 px-3 rounded-lg bg-white border border-[#D0D5DD] text-sm sm:text-xs text-[#111827] focus:outline-none focus:border-[#2450e6]"
                      >
                        {activeFinancialAccounts.length === 0 ? (
                          <option value="">Default Bank / Cash Account</option>
                        ) : (
                          activeFinancialAccounts.map((acc) => (
                            <option key={acc.id} value={acc.id}>
                              {acc.displayName} ({acc.glAccountCode})
                            </option>
                          ))
                        )}
                      </select>
                    </div>
                  )}
                </div>
              )}

              {/* Depreciation in the books */}
              <div className="space-y-2 pt-1">
                <div className="text-xs font-semibold text-[#111827]">Depreciation in the books</div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-2">
                    <select
                      value={bookDepMethod}
                      onChange={(e) => setBookDepMethod(e.target.value as FixedAssetBookDepMethod)}
                      className="w-full h-11 sm:h-10 px-3 rounded-lg bg-white border border-[#D0D5DD] text-sm sm:text-xs text-[#111827] focus:outline-none focus:border-[#2450e6]"
                    >
                      <option value="wdv">Written-down value (reducing balance)</option>
                      <option value="straight_line">Straight-line</option>
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="block text-[11px] font-medium text-[#6B7280]">
                      Rate (% a year)
                    </label>
                    <input
                      type="number"
                      min="0"
                      max="100"
                      step="0.5"
                      value={bookDepRatePct}
                      onChange={(e) => setBookDepRatePct(e.target.value)}
                      className="w-full h-11 sm:h-10 px-3 rounded-lg border border-[#D0D5DD] font-mono tabular-nums text-sm sm:text-xs text-[#111827] focus:outline-none focus:border-[#2450e6]"
                    />
                  </div>
                </div>
              </div>

              {/* Note */}
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[#111827]">Note</label>
                <input
                  type="text"
                  value={assetNote}
                  onChange={(e) => setAssetNote(e.target.value)}
                  placeholder="Serial number, location…"
                  className="w-full h-11 sm:h-10 px-3 rounded-lg border border-[#D0D5DD] text-sm sm:text-xs text-[#111827] placeholder:text-[#9CA3AF] focus:outline-none focus:border-[#2450e6]"
                />
              </div>

              {/* Footer Actions */}
              <div className="pt-3 border-t border-[#E8EBF0] flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setIsAddModalOpen(false)}
                  className="min-h-[42px] sm:min-h-[38px] px-4 py-2 rounded-lg border border-[#D0D5DD] bg-white hover:bg-[#F8F9FB] text-xs font-semibold text-[#374151] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="min-h-[42px] sm:min-h-[38px] px-5 py-2 rounded-lg bg-[#2450e6] hover:bg-[#1d42c4] text-xs font-semibold text-white cursor-pointer"
                >
                  Save
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* SELL / SCRAP DISPOSAL MODAL                                          */}
      {/* ==================================================================== */}
      {disposeTarget && (
        <div className="fixed inset-0 z-50 bg-[#111827]/45 backdrop-blur-[1px] flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl border border-[#E8EBF0] overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E8EBF0] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Trash2 className="w-4 h-4 text-[#EF4444]" />
                <h3 className="text-sm font-bold text-[#111827]">Sell or scrap asset</h3>
              </div>
              <button
                type="button"
                onClick={() => setDisposeTarget(null)}
                className="p-1.5 rounded-lg text-[#6B7280] hover:bg-[#F3F4F6] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleConfirmDispose} className="p-5 space-y-4">
              <div className="text-xs text-[#4B5563]">
                Asset: <strong className="text-[#111827]">{disposeTarget.name}</strong> ({disposeTarget.assetCode} · Pool {disposeTarget.taxPool})
              </div>
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[#111827]">Disposal type</label>
                <select
                  value={disposeStatus}
                  onChange={(e) => setDisposeStatus(e.target.value as 'sold' | 'scrapped')}
                  className="w-full h-11 sm:h-10 px-3 rounded-lg bg-white border border-[#D0D5DD] text-xs text-[#111827]"
                >
                  <option value="sold">Sold</option>
                  <option value="scrapped">Scrapped / Written off</option>
                </select>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-[#111827]">Disposal date (BS)</label>
                  <input
                    type="text"
                    required
                    value={disposeDateBs}
                    onChange={(e) => setDisposeDateBs(e.target.value)}
                    className="w-full h-11 sm:h-10 px-3 rounded-lg border border-[#D0D5DD] font-mono text-xs"
                  />
                  <p className="text-[11px] font-mono text-[#6B7280]">AD {disposeDateAdPreview}</p>
                </div>
                {disposeStatus === 'sold' && (
                  <div className="space-y-1">
                    <label className="block text-xs font-semibold text-[#111827]">Sale proceeds (Rs)</label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={disposeProceeds}
                      onChange={(e) => setDisposeProceeds(e.target.value)}
                      className="w-full h-11 sm:h-10 px-3 rounded-lg border border-[#D0D5DD] font-mono text-xs"
                    />
                  </div>
                )}
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-semibold text-[#111827]">Note</label>
                <input
                  type="text"
                  value={disposeNote}
                  onChange={(e) => setDisposeNote(e.target.value)}
                  placeholder="Buyer name or disposal remark…"
                  className="w-full h-11 sm:h-10 px-3 rounded-lg border border-[#D0D5DD] text-xs"
                />
              </div>
              <div className="pt-2 border-t border-[#E8EBF0] flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setDisposeTarget(null)}
                  className="min-h-[40px] px-4 rounded-lg border border-[#D0D5DD] bg-white text-xs font-semibold text-[#374151] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="min-h-[40px] px-4 rounded-lg bg-[#2450e6] hover:bg-[#1d42c4] text-xs font-semibold text-white cursor-pointer"
                >
                  Confirm disposal
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* SET POOL OPENING WDV FROM LAST RETURN MODAL                          */}
      {/* ==================================================================== */}
      {editingPoolOpening && (
        <div className="fixed inset-0 z-50 bg-[#111827]/45 backdrop-blur-[1px] flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl border border-[#E8EBF0] overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E8EBF0] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Landmark className="w-4 h-4 text-[#2450e6]" />
                <h3 className="text-sm font-bold text-[#111827]">
                  Set opening WDV from tax return
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setEditingPoolOpening(null)}
                className="p-1.5 rounded-lg text-[#6B7280] hover:bg-[#F3F4F6] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSavePoolOpening} className="p-5 space-y-4">
              <div className="text-xs text-[#4B5563]">
                <div className="font-semibold text-[#111827]">
                  {FIXED_ASSET_TAX_POOLS[editingPoolOpening.pool].label}
                </div>
                <div className="mt-0.5">Fiscal year: <span className="font-mono font-semibold">{selectedFy}</span></div>
              </div>
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[#111827]">
                  Opening WDV from last filed income tax return (Rs)
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  required
                  autoFocus
                  value={editingPoolOpening.value}
                  onChange={(e) =>
                    setEditingPoolOpening({ ...editingPoolOpening, value: e.target.value })
                  }
                  className="w-full h-11 sm:h-10 px-3 rounded-lg border border-[#D0D5DD] font-mono tabular-nums text-sm sm:text-xs text-[#111827] focus:outline-none focus:border-[#2450e6]"
                />
              </div>
              <div className="pt-2 border-t border-[#E8EBF0] flex items-center justify-between gap-2">
                {onResetTaxPoolOpening ? (
                  <button
                    type="button"
                    onClick={() => {
                      onResetTaxPoolOpening(selectedFy, editingPoolOpening.pool);
                      setEditingPoolOpening(null);
                      setBanner({
                        tone: 'success',
                        text: `Reset Pool ${editingPoolOpening.pool} opening WDV for FY ${selectedFy} to automatic carry-forward.`,
                      });
                    }}
                    className="text-xs font-semibold text-[#6B7280] hover:text-[#111827] hover:underline cursor-pointer"
                  >
                    Reset to auto
                  </button>
                ) : (
                  <span />
                )}
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setEditingPoolOpening(null)}
                    className="min-h-[40px] px-4 rounded-lg border border-[#D0D5DD] bg-white text-xs font-semibold text-[#374151] cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="min-h-[40px] px-4 rounded-lg bg-[#2450e6] hover:bg-[#1d42c4] text-xs font-semibold text-white cursor-pointer"
                  >
                    Save opening WDV
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
