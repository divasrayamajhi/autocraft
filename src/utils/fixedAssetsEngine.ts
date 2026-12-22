import type {
  FinancialAccount,
  FixedAsset,
  FixedAssetTaxPool,
  FixedAssetTaxPoolOpening,
  GLJournalEntry,
  WorkshopProfile,
} from '../types';
import { adToBs, bsToAd, getBsMonthDays } from './nepaliDate';
import { generateUniqueId, makePostingKey, resolveFinancialAccountLedger, round2 } from './accountingEngine';

export interface TaxPoolMeta {
  pool: FixedAssetTaxPool;
  shortLabel: string;
  label: string;
  optionLabel: string;
  ratePct: number;
}

export const FIXED_ASSET_TAX_POOLS: Record<FixedAssetTaxPool, TaxPoolMeta> = {
  A: {
    pool: 'A',
    shortLabel: 'A: Buildings and structures',
    label: 'A: Buildings and structures 5%',
    optionLabel: 'A: Buildings and structures (5%)',
    ratePct: 5,
  },
  B: {
    pool: 'B',
    shortLabel: 'B: Computers, furniture and office equipment',
    label: 'B: Computers, furniture and office equipment 25%',
    optionLabel: 'B: Computers, furniture and office equipment (25%)',
    ratePct: 25,
  },
  C: {
    pool: 'C',
    shortLabel: 'C: Vehicles',
    label: 'C: Vehicles 20%',
    optionLabel: 'C: Vehicles (20%)',
    ratePct: 20,
  },
  D: {
    pool: 'D',
    shortLabel: 'D: Plant, machinery and other assets',
    label: 'D: Plant, machinery and other assets 15%',
    optionLabel: 'D: Plant, machinery and other assets (15%)',
    ratePct: 15,
  },
  E: {
    pool: 'E',
    shortLabel: 'E: Intangible assets (patents, software, licenses)',
    label: 'E: Intangible assets (Straight-line over useful life)',
    optionLabel: 'E: Intangible assets (Straight-line over useful life)',
    ratePct: 20,
  },
};

export const TAX_POOL_ORDER: FixedAssetTaxPool[] = ['A', 'B', 'C', 'D', 'E'];

export const NEPAL_FISCAL_YEARS: string[] = [
  '2080/081',
  '2081/082',
  '2082/083',
  '2083/084',
  '2084/085',
];

export const formatNepaliDecimal = (value: number): string => {
  const num = Number(value) || 0;
  const abs = Math.abs(num);
  const formatted = abs.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return num < 0 ? `-${formatted}` : formatted;
};

/**
 * Normalizes fiscal year strings like "2082/83" or "2082/083" -> "2082/083".
 */
export const normalizeFiscalYear3 = (fy?: string): string => {
  if (!fy) return '2082/083';
  const match = String(fy).trim().match(/^(\d{4})\s*[/\-]\s*(\d{2,4})$/);
  if (!match) return '2082/083';
  const startYear = parseInt(match[1], 10);
  const nextTail = String((startYear + 1) % 1000).padStart(3, '0');
  return `${startYear}/${nextTail}`;
};

export const parseBsDateParts = (
  bsDateStr?: string
): { year: number; month: number; day: number } | null => {
  if (!bsDateStr) return null;
  const match = String(bsDateStr).trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (!match) return null;
  const year = parseInt(match[1], 10);
  const month = parseInt(match[2], 10);
  const day = parseInt(match[3], 10);
  if (isNaN(year) || isNaN(month) || isNaN(day) || month < 1 || month > 12) return null;
  const maxDay = getBsMonthDays(year, month);
  return { year, month, day: Math.max(1, Math.min(maxDay, day)) };
};

export const bsStringToAd = (bsDateStr?: string): string | null => {
  const parts = parseBsDateParts(bsDateStr);
  if (!parts) return null;
  return bsToAd(parts.year, parts.month, parts.day);
};

export const getNepalFiscalYearFromBsString = (bsDateStr?: string): string => {
  const parts = parseBsDateParts(bsDateStr);
  if (!parts) return '2083/084';
  const startYear = parts.month >= 4 ? parts.year : parts.year - 1;
  return `${startYear}/${String((startYear + 1) % 1000).padStart(3, '0')}`;
};

export interface FiscalYearBounds {
  fiscalYear: string;
  startBsYear: number;
  endBsYear: number;
  startBs: string; // e.g. 2082-04-01
  endBs: string; // e.g. 2083-03-32
  startAd: string; // YYYY-MM-DD
  endAd: string; // YYYY-MM-DD
  totalDays: number;
}

const daysBetweenInclusive = (startAd: string, endAd: string): number => {
  const [sy, sm, sd] = startAd.slice(0, 10).split('-').map(Number);
  const [ey, em, ed] = endAd.slice(0, 10).split('-').map(Number);
  if (!sy || !ey) return 365;
  const s = Date.UTC(sy, sm - 1, sd);
  const e = Date.UTC(ey, em - 1, ed);
  return Math.max(0, Math.floor((e - s) / 86400000) + 1);
};

export const getFiscalYearBounds = (fyInput: string): FiscalYearBounds => {
  const fiscalYear = normalizeFiscalYear3(fyInput);
  const startBsYear = parseInt(fiscalYear.slice(0, 4), 10) || 2082;
  const endBsYear = startBsYear + 1;
  const endDay = getBsMonthDays(endBsYear, 3);
  const startBs = `${startBsYear}-04-01`;
  const endBs = `${endBsYear}-03-${String(endDay).padStart(2, '0')}`;
  const startAd = bsToAd(startBsYear, 4, 1);
  const endAd = bsToAd(endBsYear, 3, endDay);
  const totalDays = Math.max(365, daysBetweenInclusive(startAd, endAd));
  return {
    fiscalYear,
    startBsYear,
    endBsYear,
    startBs,
    endBs,
    startAd,
    endAd,
    totalDays,
  };
};

export const getPreviousFiscalYear = (fyInput: string): string => {
  const { startBsYear } = getFiscalYearBounds(fyInput);
  const prevStart = startBsYear - 1;
  return `${prevStart}/${String((prevStart + 1) % 1000).padStart(3, '0')}`;
};

/**
 * Nepal Income Tax Act 2058 Schedule 2 addition absorption fraction by BS month:
 * - Shrawan (04) to Poush (09): 100% (1)
 * - Magh (10) to Chaitra (12): 2/3
 * - Baisakh (01) to Ashadh (03): 1/3
 */
export const getTaxAdditionAbsorptionFraction = (bsDateStr?: string): number => {
  const parts = parseBsDateParts(bsDateStr);
  if (!parts) return 1;
  if (parts.month >= 4 && parts.month <= 9) return 1;
  if (parts.month >= 10 && parts.month <= 12) return 2 / 3;
  return 1 / 3;
};

export interface BookDepreciationRow {
  asset: FixedAsset;
  methodLabel: string;
  bookValueAtStart: number;
  depreciation: number;
  bookValueAtEnd: number;
  daysInUse: number;
  totalFyDays: number;
  isProRated: boolean;
}

export interface BookDepreciationSchedule {
  fiscalYear: string;
  bounds: FiscalYearBounds;
  rows: BookDepreciationRow[];
  totalBookValueAtStart: number;
  totalDepreciation: number;
  totalBookValueAtEnd: number;
}

/**
 * Computes Book Depreciation for every asset active in the selected Nepal Fiscal Year.
 * Supports Written-Down Value (reducing balance) and Straight-Line methods,
 * with exact days-in-use pro-ration for mid-year purchases and disposals.
 */
export const computeBookDepreciationForYear = (
  assets: FixedAsset[],
  fyInput: string
): BookDepreciationSchedule => {
  const bounds = getFiscalYearBounds(fyInput);
  const rows: BookDepreciationRow[] = [];

  for (const asset of assets) {
    const cost = Math.max(0, Number(asset.costWithoutVat) || 0);
    const priorDep = Math.max(0, Number(asset.priorDepreciation) || 0);
    const ratePct = Math.max(0, Number(asset.bookDepRatePct) || 0);
    const putToUseAd = asset.datePutToUseAd || bsStringToAd(asset.datePutToUseBs) || bounds.startAd;
    const disposalAd =
      asset.status !== 'in_use'
        ? asset.disposalDateAd || bsStringToAd(asset.disposalDateBs) || undefined
        : undefined;

    // Exclude assets put to use AFTER this FY ends (unless owned_before_app with explicit takeover on/before end of FY)
    const takeoverAd =
      asset.origin === 'owned_before_app'
        ? asset.takeoverDateAd || bsStringToAd(asset.takeoverDateBs) || undefined
        : undefined;

    // Determine effective start year for rolling calculation
    let anchorStartBsYear: number;
    let anchorBookValue: number;
    let anchorStartAd: string;

    if (asset.origin === 'owned_before_app') {
      const takeoverNbv = round2(Math.max(0, cost - priorDep));
      // If takeover date is the end of a prior FY (e.g. 2082-03-32), next FY is 2082/083.
      // If takeover date is the end of the selected FY (e.g. 2083-03-32) and user views 2082/083,
      // treat the asset as opening at the start of 2082/083 if put-to-use is on/before end of 2082/083,
      // OR if takeover is on Ashadh end of selected FY we show it cleanly in the next FY and also allow viewing its base year if put to use earlier.
      if (takeoverAd && takeoverAd < bounds.startAd) {
        const tkBs = adToBs(takeoverAd);
        // Takeover in Ashadh (month 3) means opening balance for the FY starting Shrawan 1 of that same BS year
        anchorStartBsYear = tkBs.month <= 3 ? tkBs.year : tkBs.year + 1;
        anchorBookValue = takeoverNbv;
        anchorStartAd = getFiscalYearBounds(`${anchorStartBsYear}/${String((anchorStartBsYear + 1) % 1000).padStart(3, '0')}`).startAd;
      } else {
        // Owned before app and taken over at end of this FY or later — still show for the FY if datePutToUseAd <= bounds.endAd
        // (so newly migrated opening assets immediately display in 2082/083 & 2083/084 without disappearing)
        if (putToUseAd > bounds.endAd && (!takeoverAd || takeoverAd > bounds.endAd)) {
          continue;
        }
        anchorStartBsYear = bounds.startBsYear;
        anchorBookValue = takeoverNbv;
        anchorStartAd = bounds.startAd;
      }
    } else {
      if (putToUseAd > bounds.endAd) continue;
      const putFy = getNepalFiscalYearFromBsString(asset.datePutToUseBs || adToBs(putToUseAd).formatted);
      anchorStartBsYear = parseInt(putFy.slice(0, 4), 10) || bounds.startBsYear;
      anchorBookValue = cost;
      anchorStartAd = putToUseAd;
    }

    // If disposed strictly before this FY starts, exclude
    if (disposalAd && disposalAd < bounds.startAd) {
      continue;
    }

    if (bounds.startBsYear < anchorStartBsYear) {
      continue;
    }

    // Roll forward from anchorStartBsYear up to bounds.startBsYear
    let currentBv = anchorBookValue;
    let targetStartBv = currentBv;
    let targetDep = 0;
    let targetEndBv = currentBv;
    let targetDaysInUse = bounds.totalDays;
    let targetTotalDays = bounds.totalDays;
    let targetProRated = false;

    for (let y = anchorStartBsYear; y <= bounds.startBsYear; y++) {
      const fyStr = `${y}/${String((y + 1) % 1000).padStart(3, '0')}`;
      const yBounds = getFiscalYearBounds(fyStr);

      const effectiveStart = y === anchorStartBsYear && anchorStartAd > yBounds.startAd ? anchorStartAd : yBounds.startAd;
      const effectiveEnd = disposalAd && disposalAd < yBounds.endAd ? disposalAd : yBounds.endAd;
      const daysInUse =
        effectiveStart <= effectiveEnd ? daysBetweenInclusive(effectiveStart, effectiveEnd) : 0;
      const fraction = yBounds.totalDays > 0 ? Math.min(1, daysInUse / yBounds.totalDays) : 1;

      const annualBase =
        asset.bookDepMethod === 'straight_line'
          ? round2(cost * (ratePct / 100))
          : round2(currentBv * (ratePct / 100));
      const dep = round2(Math.min(currentBv, annualBase * fraction));
      const endBv = round2(Math.max(0, currentBv - dep));

      if (y === bounds.startBsYear) {
        targetStartBv = currentBv;
        targetDep = dep;
        targetEndBv = endBv;
        targetDaysInUse = daysInUse;
        targetTotalDays = yBounds.totalDays;
        targetProRated = daysInUse < yBounds.totalDays;
      }

      currentBv = endBv;
    }

    const methodTag = asset.bookDepMethod === 'straight_line' ? 'SLM' : 'WDV';
    rows.push({
      asset,
      methodLabel: `${ratePct}% ${methodTag}`,
      bookValueAtStart: targetStartBv,
      depreciation: targetDep,
      bookValueAtEnd: targetEndBv,
      daysInUse: targetDaysInUse,
      totalFyDays: targetTotalDays,
      isProRated: targetProRated,
    });
  }

  return {
    fiscalYear: bounds.fiscalYear,
    bounds,
    rows,
    totalBookValueAtStart: round2(rows.reduce((s, r) => s + r.bookValueAtStart, 0)),
    totalDepreciation: round2(rows.reduce((s, r) => s + r.depreciation, 0)),
    totalBookValueAtEnd: round2(rows.reduce((s, r) => s + r.bookValueAtEnd, 0)),
  };
};

export interface Annex5PoolRow {
  pool: FixedAssetTaxPool;
  meta: TaxPoolMeta;
  openingWdv: number;
  isSetFromReturn: boolean;
  additions: number;
  countedThisYear: number;
  uncountedNextYear: number;
  saleProceeds: number;
  base: number;
  taxableGain: number;
  depreciation: number;
  closingWdv: number;
}

export interface Annex5Schedule {
  fiscalYear: string;
  bounds: FiscalYearBounds;
  rows: Annex5PoolRow[];
  totalOpeningWdv: number;
  totalAdditions: number;
  totalCountedThisYear: number;
  totalSaleProceeds: number;
  totalBase: number;
  totalDepreciation: number;
  totalClosingWdv: number;
  totalTaxableGain: number;
}

/**
 * Computes Income Tax Act 2058, Schedule 2 (Annex 5) Pool-Based Tax Depreciation
 * for Pools A (5%), B (25%), C (20%), and D (15%).
 */
export const computeAnnex5TaxDepreciation = (
  assets: FixedAsset[],
  poolOpenings: FixedAssetTaxPoolOpening[],
  fyInput: string,
  depth = 0
): Annex5Schedule => {
  const bounds = getFiscalYearBounds(fyInput);
  const openingMap = new Map<string, FixedAssetTaxPoolOpening>();
  (poolOpenings || []).forEach((o) => {
    openingMap.set(`${normalizeFiscalYear3(o.fiscalYear)}::${o.pool}`, o);
  });

  // Compute prior year's schedule recursively (up to 3 prior years) for automatic carry-forward
  let prevSchedule: Annex5Schedule | null = null;
  if (depth < 3 && bounds.startBsYear > 2079) {
    const prevFy = getPreviousFiscalYear(bounds.fiscalYear);
    const hasAnyPriorData =
      (poolOpenings || []).some((o) => normalizeFiscalYear3(o.fiscalYear) === prevFy) ||
      assets.some((a) => {
        const ad = a.datePutToUseAd || bsStringToAd(a.datePutToUseBs) || '';
        return ad && ad < bounds.startAd;
      });
    if (hasAnyPriorData) {
      prevSchedule = computeAnnex5TaxDepreciation(assets, poolOpenings, prevFy, depth + 1);
    }
  }

  const rows: Annex5PoolRow[] = TAX_POOL_ORDER.map((pool) => {
    const meta = FIXED_ASSET_TAX_POOLS[pool];
    const poolAssets = assets.filter((a) => a.taxPool === pool);
    const override = openingMap.get(`${bounds.fiscalYear}::${pool}`);

    let openingWdv = 0;
    let isSetFromReturn = false;

    if (override) {
      openingWdv = round2(Math.max(0, Number(override.openingWdv) || 0));
      isSetFromReturn = Boolean(override.setFromReturn);
    } else if (prevSchedule) {
      const prevRow = prevSchedule.rows.find((r) => r.pool === pool);
      // Uncounted portion of prior-year additions joins the pool in the following year
      const carried = prevRow ? round2(prevRow.closingWdv + prevRow.uncountedNextYear) : 0;
      // Plus any owned_before_app assets whose takeover was right before this FY (not yet in prevSchedule)
      const takeoverAdditions = poolAssets
        .filter((a) => {
          if (a.origin !== 'owned_before_app') return false;
          const tkAd = a.takeoverDateAd || bsStringToAd(a.takeoverDateBs) || '';
          return tkAd >= prevSchedule!.bounds.startAd && tkAd < bounds.startAd;
        })
        .reduce((s, a) => s + Math.max(0, (a.costWithoutVat || 0) - (a.priorDepreciation || 0)), 0);
      openingWdv = round2(carried > 0 ? carried : takeoverAdditions);
    } else {
      // Base year: sum book values of owned_before_app assets taken over on/before this FY
      openingWdv = round2(
        poolAssets
          .filter((a) => {
            if (a.origin !== 'owned_before_app') return false;
            const putAd = a.datePutToUseAd || bsStringToAd(a.datePutToUseBs) || '';
            const tkAd = a.takeoverDateAd || bsStringToAd(a.takeoverDateBs) || '';
            return (tkAd && tkAd <= bounds.endAd) || (putAd && putAd < bounds.startAd);
          })
          .reduce((s, a) => s + Math.max(0, (a.costWithoutVat || 0) - (a.priorDepreciation || 0)), 0)
      );
    }

    // Additions bought while using the app and put to use within this FY
    let additions = 0;
    let countedThisYear = 0;
    let uncountedNextYear = 0;

    poolAssets.forEach((a) => {
      if (a.origin === 'owned_before_app') return;
      const putAd = a.datePutToUseAd || bsStringToAd(a.datePutToUseBs) || '';
      if (putAd >= bounds.startAd && putAd <= bounds.endAd) {
        const cost = Math.max(0, Number(a.costWithoutVat) || 0);
        const bsStr = a.datePutToUseBs || adToBs(putAd).formatted;
        const fraction = getTaxAdditionAbsorptionFraction(bsStr);
        const counted = round2(cost * fraction);
        additions = round2(additions + cost);
        countedThisYear = round2(countedThisYear + counted);
        uncountedNextYear = round2(uncountedNextYear + (cost - counted));
      }
    });

    // Sale proceeds of disposed assets in this pool during this FY
    const saleProceeds = round2(
      poolAssets
        .filter((a) => {
          if (a.status === 'in_use') return false;
          const dispAd = a.disposalDateAd || bsStringToAd(a.disposalDateBs) || '';
          return dispAd >= bounds.startAd && dispAd <= bounds.endAd;
        })
        .reduce((s, a) => s + Math.max(0, Number(a.saleProceeds) || 0), 0)
    );

    const rawBase = round2(openingWdv + countedThisYear - saleProceeds);
    const taxableGain = rawBase < 0 ? round2(Math.abs(rawBase)) : 0;
    const base = rawBase > 0 ? rawBase : 0;
    let depreciation = 0;
    if (pool === 'E') {
      // Nepal Income Tax Act Schedule 2 Pool E: Intangibles amortized straight-line over rounded-down useful life
      const perAssetSlm = poolAssets
        .filter((a) => a.status === 'in_use')
        .reduce((sum, a) => {
          const lifeYears = Math.max(1, Math.floor(Number(a.usefulLifeYears) || (a.bookDepRatePct > 0 ? 100 / a.bookDepRatePct : 5)));
          const annualSlm = round2((Number(a.costWithoutVat) || 0) / lifeYears);
          return sum + annualSlm;
        }, 0);
      depreciation = round2(Math.min(base, perAssetSlm > 0 ? perAssetSlm : base * (meta.ratePct / 100)));
    } else {
      depreciation = round2(base * (meta.ratePct / 100));
    }
    const closingWdv = round2(Math.max(0, base - depreciation));

    return {
      pool,
      meta,
      openingWdv,
      isSetFromReturn,
      additions,
      countedThisYear,
      uncountedNextYear,
      saleProceeds,
      base,
      taxableGain,
      depreciation,
      closingWdv,
    };
  });

  return {
    fiscalYear: bounds.fiscalYear,
    bounds,
    rows,
    totalOpeningWdv: round2(rows.reduce((s, r) => s + r.openingWdv, 0)),
    totalAdditions: round2(rows.reduce((s, r) => s + r.additions, 0)),
    totalCountedThisYear: round2(rows.reduce((s, r) => s + r.countedThisYear, 0)),
    totalSaleProceeds: round2(rows.reduce((s, r) => s + r.saleProceeds, 0)),
    totalBase: round2(rows.reduce((s, r) => s + r.base, 0)),
    totalDepreciation: round2(rows.reduce((s, r) => s + r.depreciation, 0)),
    totalClosingWdv: round2(rows.reduce((s, r) => s + r.closingWdv, 0)),
    totalTaxableGain: round2(rows.reduce((s, r) => s + r.taxableGain, 0)),
  };
};

// ============================================================================
// FIXED ASSETS DOUBLE-ENTRY GL JOURNAL BUILDERS
// ============================================================================

export const buildFixedAssetRecognitionJournalEntry = (
  asset: FixedAsset,
  existingEntriesCount: number,
  financialAccounts: FinancialAccount[],
  createdBy: string
): GLJournalEntry | null => {
  const cost = round2(Math.max(0, Number(asset.costWithoutVat) || 0));
  if (cost <= 0) return null;

  const seq = String(existingEntriesCount + 1).padStart(5, '0');

  if (asset.origin === 'owned_before_app') {
    const priorDep = round2(Math.min(cost, Math.max(0, Number(asset.priorDepreciation) || 0)));
    const netBookValue = round2(cost - priorDep);
    const entryDate = (asset.takeoverDateAd || asset.datePutToUseAd || new Date().toISOString().slice(0, 10)).slice(0, 10);
    const lines = [
      { accountCode: '1500', accountName: 'Fixed Assets (Property, Plant & Equipment)', debit: cost, credit: 0 },
    ];
    if (priorDep > 0) {
      lines.push({ accountCode: '1510', accountName: 'Accumulated Depreciation - Fixed Assets', debit: 0, credit: priorDep });
    }
    if (netBookValue > 0) {
      lines.push({ accountCode: '3010', accountName: "Owner's Capital / Equity", debit: 0, credit: netBookValue });
    }
    return {
      id: generateUniqueId('JV-FA'),
      entryNumber: `FA-${entryDate.slice(0, 4)}-${seq}`,
      date: entryDate,
      sourceDocument: asset.assetCode,
      documentSource: 'manual_journal',
      postingKey: makePostingKey('manual_journal', `FA-TAKEOVER-${asset.id}`),
      voucherType: 'Journal',
      narration: `Opening fixed asset takeover: ${asset.name} (Pool ${asset.taxPool}) — NBV Rs. ${formatNepaliDecimal(netBookValue)} added to Owner's Capital`,
      createdBy,
      totalAmount: cost,
      lines,
    };
  }

  // Bought while using the app
  const entryDate = (asset.datePutToUseAd || new Date().toISOString().slice(0, 10)).slice(0, 10);
  const paidBy = asset.purchasePaidBy || 'Bank Transfer';
  const isCredit = paidBy === 'Credit (Not Paid)' || paidBy === 'Hire Purchase / Loan';

  let creditCode = '2010';
  let creditName = 'Accounts Payable - Parts Vendors';
  let financialAccountId: string | undefined;

  if (!isCredit) {
    const ledger = resolveFinancialAccountLedger(
      asset.purchaseFinancialAccountId,
      financialAccounts,
      paidBy === 'Cash' ? 'Cash' : 'Bank'
    );
    creditCode = ledger.accountCode;
    creditName = ledger.accountName;
    financialAccountId = ledger.financialAccountId;
  } else if (paidBy === 'Hire Purchase / Loan') {
    creditCode = '2510';
    creditName = 'Long-Term Borrowings & Term Loans';
  }

  return {
    id: generateUniqueId('JV-FA'),
    entryNumber: `FA-${entryDate.slice(0, 4)}-${seq}`,
    date: entryDate,
    sourceDocument: asset.assetCode,
    documentSource: 'manual_journal',
    postingKey: makePostingKey('manual_journal', `FA-BUY-${asset.id}`),
    voucherType: isCredit ? 'Journal' : paidBy === 'Cash' ? 'Cash Payment' : 'Bank Payment',
    financialAccountId,
    narration: `Fixed asset addition: ${asset.name} (Pool ${asset.taxPool}, ${paidBy})`,
    createdBy,
    totalAmount: cost,
    lines: [
      { accountCode: '1500', accountName: 'Fixed Assets (Property, Plant & Equipment)', debit: cost, credit: 0 },
      { accountCode: creditCode, accountName: creditName, debit: 0, credit: cost },
    ],
  };
};

/**
 * Posts ONE annual depreciation journal entry dated the last day of the Nepal Fiscal Year:
 * Dr 6070 Depreciation Expense
 *   Cr 1510 Accumulated Depreciation - Fixed Assets
 */
export const buildAnnualDepreciationJournalEntry = (
  schedule: BookDepreciationSchedule,
  existingEntriesCount: number,
  createdBy: string
): GLJournalEntry | null => {
  const amt = round2(schedule.totalDepreciation);
  if (amt <= 0) return null;
  const seq = String(existingEntriesCount + 1).padStart(5, '0');
  const fyShort = schedule.fiscalYear.replace('/', '-');
  return {
    id: generateUniqueId('JV-DEP'),
    entryNumber: `DEP-${fyShort}-${seq}`,
    date: schedule.bounds.endAd,
    sourceDocument: `DEP-FY-${schedule.fiscalYear}`,
    documentSource: 'manual_journal',
    postingKey: makePostingKey('manual_journal', `FA-ANNUAL-DEP-${schedule.fiscalYear}`),
    voucherType: 'Journal',
    narration: `Annual book depreciation for FY ${schedule.fiscalYear} (${schedule.bounds.endBs} BS) across ${schedule.rows.length} fixed asset(s)`,
    createdBy,
    totalAmount: amt,
    lines: [
      { accountCode: '6070', accountName: 'Depreciation Expense - Fixed Assets', debit: amt, credit: 0 },
      { accountCode: '1510', accountName: 'Accumulated Depreciation - Fixed Assets', debit: 0, credit: amt },
    ],
  };
};

/**
 * 1-click Undo of a posted annual depreciation run via audit-safe reversing journal entry:
 * Dr 1510 Accumulated Depreciation - Fixed Assets
 *   Cr 6070 Depreciation Expense - Fixed Assets
 */
export const buildUndoDepreciationJournalEntry = (
  fiscalYear: string,
  amount: number,
  endAd: string,
  existingEntriesCount: number,
  createdBy: string,
  reason = 'Undo annual book depreciation run'
): GLJournalEntry | null => {
  const amt = round2(Math.max(0, Number(amount) || 0));
  if (amt <= 0) return null;
  const seq = String(existingEntriesCount + 1).padStart(5, '0');
  const fyShort = fiscalYear.replace('/', '-');
  return {
    id: generateUniqueId('JV-DEP-REV'),
    entryNumber: `DEPREV-${fyShort}-${seq}`,
    date: endAd.slice(0, 10),
    sourceDocument: `DEP-UNDO-${fiscalYear}`,
    documentSource: 'manual_journal',
    postingKey: makePostingKey('manual_journal', `FA-DEP-UNDO-${fiscalYear}-${Date.now()}`),
    voucherType: 'Journal',
    narration: `Reversal of annual book depreciation for FY ${fiscalYear} — ${reason}`,
    createdBy,
    totalAmount: amt,
    lines: [
      { accountCode: '1510', accountName: 'Accumulated Depreciation - Fixed Assets', debit: amt, credit: 0 },
      { accountCode: '6070', accountName: 'Depreciation Expense - Fixed Assets', debit: 0, credit: amt },
    ],
  };
};

/**
 * Posts automatic Disposal Gain or Loss GL entry when an asset is Sold or Scrapped:
 * Dr Cash/Bank (if sale proceeds > 0)
 * Dr 1510 Accumulated Depreciation (cost - book value at disposal)
 * Dr 6075 Loss on Disposal of Fixed Assets (if proceeds < NBV)
 *   Cr 1500 Fixed Assets (original cost)
 *   Cr 4090 Gain on Disposal of Fixed Assets (if proceeds > NBV)
 */
export const buildAssetDisposalGainLossJournalEntry = (
  asset: FixedAsset,
  disposalDateAd: string,
  saleProceeds: number,
  bookValueAtDisposal: number,
  financialAccountId: string | undefined,
  financialAccounts: FinancialAccount[],
  existingEntriesCount: number,
  createdBy: string
): { journalEntry: GLJournalEntry | null; gainOrLoss: number } => {
  const cost = round2(Math.max(0, Number(asset.costWithoutVat) || 0));
  if (cost <= 0) return { journalEntry: null, gainOrLoss: 0 };

  const nbv = round2(Math.max(0, Math.min(cost, bookValueAtDisposal)));
  const accumDep = round2(Math.max(0, cost - nbv));
  const proceeds = round2(Math.max(0, Number(saleProceeds) || 0));
  const gainOrLoss = round2(proceeds - nbv); // positive = gain, negative = loss

  const lines: GLJournalEntry['lines'] = [];
  let resolvedFinId: string | undefined;

  if (proceeds > 0) {
    const ledger = resolveFinancialAccountLedger(financialAccountId, financialAccounts, 'Bank');
    resolvedFinId = ledger.financialAccountId;
    lines.push({
      accountCode: ledger.accountCode,
      accountName: ledger.accountName,
      debit: proceeds,
      credit: 0,
    });
  }
  if (accumDep > 0) {
    lines.push({
      accountCode: '1510',
      accountName: 'Accumulated Depreciation - Fixed Assets',
      debit: accumDep,
      credit: 0,
    });
  }
  if (gainOrLoss < 0) {
    lines.push({
      accountCode: '6075',
      accountName: 'Loss on Disposal of Fixed Assets',
      debit: round2(Math.abs(gainOrLoss)),
      credit: 0,
    });
  }

  lines.push({
    accountCode: '1500',
    accountName: 'Fixed Assets (Property, Plant & Equipment)',
    debit: 0,
    credit: cost,
  });

  if (gainOrLoss > 0) {
    lines.push({
      accountCode: '4090',
      accountName: 'Gain on Disposal of Fixed Assets',
      debit: 0,
      credit: gainOrLoss,
    });
  }

  const totalDebit = round2(lines.reduce((s, l) => s + l.debit, 0));
  const seq = String(existingEntriesCount + 1).padStart(5, '0');
  const entryDate = (disposalDateAd || new Date().toISOString().slice(0, 10)).slice(0, 10);

  return {
    gainOrLoss,
    journalEntry: {
      id: generateUniqueId('JV-FADISP'),
      entryNumber: `FADISP-${entryDate.slice(0, 4)}-${seq}`,
      date: entryDate,
      sourceDocument: asset.assetCode,
      documentSource: 'manual_journal',
      postingKey: makePostingKey('manual_journal', `FA-DISPOSAL-${asset.id}`),
      voucherType: proceeds > 0 ? 'Bank Receipt' : 'Journal',
      financialAccountId: resolvedFinId,
      narration: `Fixed asset ${asset.status === 'sold' ? 'sale' : 'scrap'}: ${asset.name} (Cost Rs. ${formatNepaliDecimal(cost)}, Proceeds Rs. ${formatNepaliDecimal(proceeds)}, ${gainOrLoss >= 0 ? 'Gain' : 'Loss'} Rs. ${formatNepaliDecimal(Math.abs(gainOrLoss))})`,
      createdBy,
      totalAmount: totalDebit,
      lines,
    },
  };
};

// ============================================================================
// MULTI-SHEET EXCEL YEAR-END PACK EXPORT (.xls SpreadsheetML — INCLUDES ANNEX 5)
// ============================================================================

const escapeXml = (val: string | number | undefined): string =>
  String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const xmlCell = (val: string | number, type: 'String' | 'Number' = 'String', styleId?: string) =>
  `<Cell${styleId ? ` ss:StyleID="${styleId}"` : ''}><Data ss:Type="${type}">${escapeXml(val)}</Data></Cell>`;

export const downloadFixedAssetsYearEndExcelPack = (
  profile: WorkshopProfile,
  assets: FixedAsset[],
  bookSchedule: BookDepreciationSchedule,
  annex5: Annex5Schedule
): void => {
  const annex5RowsXml = annex5.rows
    .map(
      (r) => `<Row>
        ${xmlCell(r.meta.label, 'String')}
        ${xmlCell(r.openingWdv, 'Number', 'num')}
        ${xmlCell(r.additions, 'Number', 'num')}
        ${xmlCell(r.countedThisYear, 'Number', 'num')}
        ${xmlCell(r.saleProceeds, 'Number', 'num')}
        ${xmlCell(r.base, 'Number', 'num')}
        ${xmlCell(r.depreciation, 'Number', 'num')}
        ${xmlCell(r.closingWdv, 'Number', 'num')}
      </Row>`
    )
    .join('');

  const bookRowsXml = bookSchedule.rows
    .map(
      (r) => `<Row>
        ${xmlCell(`${r.asset.name} (${r.asset.taxPool})`, 'String')}
        ${xmlCell(r.methodLabel, 'String')}
        ${xmlCell(r.bookValueAtStart, 'Number', 'num')}
        ${xmlCell(r.depreciation, 'Number', 'num')}
        ${xmlCell(r.bookValueAtEnd, 'Number', 'num')}
      </Row>`
    )
    .join('');

  const registerRowsXml = assets
    .map(
      (a) => `<Row>
        ${xmlCell(a.assetCode, 'String')}
        ${xmlCell(a.name, 'String')}
        ${xmlCell(FIXED_ASSET_TAX_POOLS[a.taxPool].optionLabel, 'String')}
        ${xmlCell(a.origin === 'owned_before_app' ? 'Owned before using the app' : 'Bought while using the app', 'String')}
        ${xmlCell(a.datePutToUseBs, 'String')}
        ${xmlCell(a.datePutToUseAd, 'String')}
        ${xmlCell(a.costWithoutVat, 'Number', 'num')}
        ${xmlCell(a.priorDepreciation, 'Number', 'num')}
        ${xmlCell(`${a.bookDepRatePct}% ${a.bookDepMethod === 'wdv' ? 'WDV' : 'SLM'}`, 'String')}
        ${xmlCell(a.status === 'in_use' ? 'In use' : a.status === 'sold' ? 'Sold' : 'Scrapped', 'String')}
        ${xmlCell(a.note || '', 'String')}
      </Row>`
    )
    .join('');

  const workbookXml = `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
  xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
  <Styles>
    <Style ss:ID="title"><Font ss:Bold="1" ss:Size="13"/></Style>
    <Style ss:ID="hdr"><Font ss:Bold="1" ss:Color="#FFFFFF"/><Interior ss:Color="#2450E6" ss:Pattern="Solid"/></Style>
    <Style ss:ID="total"><Font ss:Bold="1"/><Interior ss:Color="#EEF2FF" ss:Pattern="Solid"/><NumberFormat ss:Format="#,##0.00"/></Style>
    <Style ss:ID="num"><NumberFormat ss:Format="#,##0.00"/></Style>
  </Styles>
  <Worksheet ss:Name="Annex 5 Tax Depreciation">
    <Table>
      <Row>${xmlCell(`${profile.name} — Income Tax Act 2058 Schedule 2 (Annex 5) — FY ${annex5.fiscalYear}`, 'String', 'title')}</Row>
      <Row>${xmlCell(`PAN/VAT: ${profile.panVatNumber || 'N/A'} | Period: ${annex5.bounds.startBs} BS to ${annex5.bounds.endBs} BS`, 'String')}</Row>
      <Row/>
      <Row>
        ${xmlCell('Pool', 'String', 'hdr')}
        ${xmlCell('Opening WDV', 'String', 'hdr')}
        ${xmlCell('Additions', 'String', 'hdr')}
        ${xmlCell('Counted this year', 'String', 'hdr')}
        ${xmlCell('Sale proceeds', 'String', 'hdr')}
        ${xmlCell('Base', 'String', 'hdr')}
        ${xmlCell('Depreciation', 'String', 'hdr')}
        ${xmlCell('Closing WDV', 'String', 'hdr')}
      </Row>
      ${annex5RowsXml}
      <Row>
        ${xmlCell(`Tax depreciation for ${annex5.fiscalYear}`, 'String', 'total')}
        ${xmlCell(annex5.totalOpeningWdv, 'Number', 'total')}
        ${xmlCell(annex5.totalAdditions, 'Number', 'total')}
        ${xmlCell(annex5.totalCountedThisYear, 'Number', 'total')}
        ${xmlCell(annex5.totalSaleProceeds, 'Number', 'total')}
        ${xmlCell(annex5.totalBase, 'Number', 'total')}
        ${xmlCell(annex5.totalDepreciation, 'Number', 'total')}
        ${xmlCell(annex5.totalClosingWdv, 'Number', 'total')}
      </Row>
    </Table>
  </Worksheet>
  <Worksheet ss:Name="Book Depreciation">
    <Table>
      <Row>${xmlCell(`${profile.name} — Book Depreciation Schedule — FY ${bookSchedule.fiscalYear}`, 'String', 'title')}</Row>
      <Row/>
      <Row>
        ${xmlCell('Asset', 'String', 'hdr')}
        ${xmlCell('Method', 'String', 'hdr')}
        ${xmlCell('Book value at start', 'String', 'hdr')}
        ${xmlCell('Depreciation', 'String', 'hdr')}
        ${xmlCell('Book value at end', 'String', 'hdr')}
      </Row>
      ${bookRowsXml}
      <Row>
        ${xmlCell('Total', 'String', 'total')}
        ${xmlCell('', 'String', 'total')}
        ${xmlCell(bookSchedule.totalBookValueAtStart, 'Number', 'total')}
        ${xmlCell(bookSchedule.totalDepreciation, 'Number', 'total')}
        ${xmlCell(bookSchedule.totalBookValueAtEnd, 'Number', 'total')}
      </Row>
    </Table>
  </Worksheet>
  <Worksheet ss:Name="Fixed Asset Register">
    <Table>
      <Row>${xmlCell(`${profile.name} — Fixed Asset Register`, 'String', 'title')}</Row>
      <Row/>
      <Row>
        ${xmlCell('Asset Code', 'String', 'hdr')}
        ${xmlCell('Name', 'String', 'hdr')}
        ${xmlCell('Tax Pool', 'String', 'hdr')}
        ${xmlCell('Origin', 'String', 'hdr')}
        ${xmlCell('Date Put to Use (BS)', 'String', 'hdr')}
        ${xmlCell('Date Put to Use (AD)', 'String', 'hdr')}
        ${xmlCell('Cost (Rs)', 'String', 'hdr')}
        ${xmlCell('Prior Depreciation (Rs)', 'String', 'hdr')}
        ${xmlCell('Book Method', 'String', 'hdr')}
        ${xmlCell('Status', 'String', 'hdr')}
        ${xmlCell('Note', 'String', 'hdr')}
      </Row>
      ${registerRowsXml}
    </Table>
  </Worksheet>
</Workbook>`;

  const blob = new Blob([workbookXml], { type: 'application/vnd.ms-excel;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const safeFy = annex5.fiscalYear.replace(/[^0-9]/g, '_');
  link.href = url;
  link.download = `Year_End_Pack_Annex5_${safeFy}.xls`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
};
