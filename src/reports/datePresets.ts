import { adToBs, bsToAd, getTodayAd } from '../utils/nepaliDate.ts';
import type { DatePresetKey } from './types.ts';

export const MAX_REPORT_RANGE_DAYS = 735; // ~2 years guard against unbounded queries

export interface ResolvedDateRange {
  from: string; // YYYY-MM-DD
  to: string; // YYYY-MM-DD
  fromBs: string;
  toBs: string;
}

const pad2 = (n: number): string => String(n).padStart(2, '0');

const toIsoDate = (dt: Date): string =>
  `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;

const parseIsoUtc = (iso: string): Date => {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(y || 2026, (m || 1) - 1, d || 1));
};

export const DATE_PRESET_OPTIONS: Array<{ value: DatePresetKey; label: string }> = [
  { value: 'today', label: 'Today' },
  { value: 'yesterday', label: 'Yesterday' },
  { value: 'this_week', label: 'This Week' },
  { value: 'this_month', label: 'This Month' },
  { value: 'last_month', label: 'Last Month' },
  { value: 'this_quarter', label: 'This Quarter' },
  { value: 'this_fiscal_year', label: 'This Fiscal Year (Shrawan–Ashadh)' },
  { value: 'last_fiscal_year', label: 'Last Fiscal Year' },
  { value: 'custom', label: 'Custom Range' },
];

/**
 * Resolves a date preset using Nepal BS Fiscal Year boundaries (Shrawan 1 to Ashadh End)
 * via `adToBs` / `bsToAd` from `src/utils/nepaliDate.ts`.
 */
export function resolveDatePreset(
  preset: DatePresetKey,
  referenceAdDate?: string,
  customFrom?: string,
  customTo?: string
): ResolvedDateRange {
  const todayStr = (referenceAdDate || getTodayAd()).slice(0, 10);
  const today = parseIsoUtc(todayStr);

  let from = todayStr;
  let to = todayStr;

  if (preset === 'custom') {
    from = (customFrom || todayStr).slice(0, 10);
    to = (customTo || todayStr).slice(0, 10);
  } else if (preset === 'today') {
    from = todayStr;
    to = todayStr;
  } else if (preset === 'yesterday') {
    const yest = new Date(today.getTime() - 86400000);
    from = toIsoDate(yest);
    to = from;
  } else if (preset === 'this_week') {
    const day = today.getUTCDay(); // 0 = Sun (Nepal week starts Sunday)
    const start = new Date(today.getTime() - day * 86400000);
    from = toIsoDate(start);
    to = todayStr;
  } else if (preset === 'this_month') {
    const start = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
    from = toIsoDate(start);
    to = todayStr;
  } else if (preset === 'last_month') {
    const start = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 1, 1));
    const end = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 0));
    from = toIsoDate(start);
    to = toIsoDate(end);
  } else if (preset === 'this_quarter') {
    const qStartMonth = Math.floor(today.getUTCMonth() / 3) * 3;
    const start = new Date(Date.UTC(today.getUTCFullYear(), qStartMonth, 1));
    from = toIsoDate(start);
    to = todayStr;
  } else if (preset === 'this_fiscal_year') {
    const bs = adToBs(todayStr);
    const fyStartYear = bs.month >= 4 ? bs.year : bs.year - 1;
    from = bsToAd(fyStartYear, 4, 1); // Shrawan 1
    const fyEndAd = bsToAd(fyStartYear + 1, 3, 32); // Clamped to Ashadh end
    to = todayStr < fyEndAd ? todayStr : fyEndAd;
  } else if (preset === 'last_fiscal_year') {
    const bs = adToBs(todayStr);
    const currentFyStart = bs.month >= 4 ? bs.year : bs.year - 1;
    const prevFyStart = currentFyStart - 1;
    from = bsToAd(prevFyStart, 4, 1);
    to = bsToAd(prevFyStart + 1, 3, 32);
  }

  return {
    from,
    to,
    fromBs: adToBs(from).formatted,
    toBs: adToBs(to).formatted,
  };
}

export function validateDateRangeBounds(
  from?: string,
  to?: string,
  maxDays = MAX_REPORT_RANGE_DAYS
): { valid: boolean; error?: string; days?: number } {
  const isoRegex = /^\d{4}-\d{2}-\d{2}$/;
  if (!from || !to || !isoRegex.test(from) || !isoRegex.test(to)) {
    return { valid: false, error: 'Valid From Date and To Date (YYYY-MM-DD) are required.' };
  }
  const f = parseIsoUtc(from);
  const t = parseIsoUtc(to);
  if (f.getTime() > t.getTime()) {
    return { valid: false, error: 'From Date cannot be later than To Date.' };
  }
  const days = Math.round((t.getTime() - f.getTime()) / 86400000) + 1;
  if (days > maxDays) {
    return {
      valid: false,
      error: `Date range (${days} days) exceeds the maximum allowed window of ${maxDays} days.`,
    };
  }
  return { valid: true, days };
}

export function daysBetweenIso(earlierIso: string, laterIso: string): number {
  const a = parseIsoUtc(earlierIso.slice(0, 10));
  const b = parseIsoUtc(laterIso.slice(0, 10));
  return Math.floor((b.getTime() - a.getTime()) / 86400000);
}
