/**
 * Nepal VAT Ordinance of 23 Mangsir 2083 B.S. — 180-Day Unpaid Supplier Input VAT Rule
 *
 * Statutory Rules Implemented:
 * 1. If a VAT-registered buyer does not pay the supplier within 180 days of the supplier's
 *    tax invoice date, the Input Tax Credit (13% Input VAT) on the unpaid portion cannot be deducted.
 * 2. If the Input VAT was already deducted in an earlier tax period, it must be added back
 *    in the VAT return for the exact tax period in which the 180-day limit expires.
 * 3. Written Advance Agreement Exception: If a written agreement was executed IN ADVANCE
 *    (on or before the tax invoice date) specifying a payment period longer than 180 days,
 *    Input VAT remains deductible provided payment is settled within that agreed period.
 */

import type {
  GLJournalEntry,
  PaymentAllocation,
  PurchaseOrder,
  PurchaseReturnRecord,
  SupplierPaymentRecord,
} from '../types.ts';
import {
  generateUniqueId,
  isPurchaseOrderItcEligible,
  round2,
} from './accountingEngine.ts';
import { adToBs, bsToAd, getTodayAd } from './nepaliDate.ts';

export const VAT_ORDINANCE_2083_BS_DATE = '2083-08-23';
export const VAT_ORDINANCE_2083_BS_LABEL = '23 Mangsir 2083 B.S.';
export const VAT_ORDINANCE_2083_AD_DATE = bsToAd(2083, 8, 23); // 2026-12-08 A.D.
export const STANDARD_PAYMENT_LIMIT_DAYS = 180;
export const EXPIRING_SOON_THRESHOLD_DAYS = 30;

export type VatOrdinance180Status =
  | 'Not Applicable'
  | 'Paid Within Limit'
  | 'Within 180-Day Window'
  | 'Expiring Soon'
  | 'Protected by Written Agreement'
  | 'Disallowed - Add-Back Required';

export interface PurchaseBillVatOrdinanceAssessment {
  poId: string;
  poNumber: string;
  billNumber: string;
  supplierName: string;
  supplierPanVat: string;
  invoiceDateAd: string;
  invoiceDateBs: string;
  standardDeadlineAd: string;
  standardDeadlineBs: string;
  hasValidAdvanceAgreement: boolean;
  agreementInvalidReason?: string;
  effectiveLimitDays: number;
  effectiveDeadlineAd: string;
  effectiveDeadlineBs: string;
  addBackPeriodAd: string; // YYYY-MM when the deadline falls
  addBackPeriodBs: string; // YYYY-MM B.S. when the deadline falls
  addBackPeriodBsLabel: string; // e.g. "Mangsir 2083 B.S."
  daysElapsed: number;
  daysRemaining: number; // negative when past deadline
  grossBillAmount: number;
  returnAdjustedGross: number;
  paidWithinDeadline: number;
  totalPaidToDate: number;
  unpaidAmount: number;
  unpaidAtDeadline: number;
  paidRatio: number;
  originalInputVat: number;
  returnAdjustedInputVat: number;
  eligibleInputVat: number;
  disallowedInputVat: number;
  isReversalPosted: boolean;
  status: VatOrdinance180Status;
  explanation: string;
}

export interface VatOrdinancePortfolioSummary {
  assessments: PurchaseBillVatOrdinanceAssessment[];
  byPoId: Record<string, PurchaseBillVatOrdinanceAssessment>;
  totalReceivedVatBills: number;
  paidWithinLimitCount: number;
  withinWindowCount: number;
  expiringSoonCount: number;
  protectedByAgreementCount: number;
  disallowedCount: number;
  totalOriginalInputVat: number;
  totalEligibleInputVat: number;
  totalDisallowedInputVat: number;
  totalUnpostedAddBackVat: number;
  totalAtRiskInputVat: number;
}

const MS_PER_DAY = 86400000;

function parseUtcDate(dateStr?: string): number {
  const clean = (dateStr || getTodayAd()).slice(0, 10);
  const parts = clean.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) {
    const today = getTodayAd().split('-').map(Number);
    return Date.UTC(today[0], today[1] - 1, today[2]);
  }
  return Date.UTC(parts[0], parts[1] - 1, parts[2]);
}

export function addCalendarDays(dateStr: string, days: number): string {
  const utc = parseUtcDate(dateStr) + Math.round(days) * MS_PER_DAY;
  const d = new Date(utc);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function diffCalendarDays(fromDateStr: string, toDateStr: string): number {
  return Math.floor((parseUtcDate(toDateStr) - parseUtcDate(fromDateStr)) / MS_PER_DAY);
}

/**
 * Evaluates a single Purchase Order / Supplier Tax Invoice against the
 * Nepal VAT Ordinance of 23 Mangsir 2083 B.S. (180-Day Payment & Advance Agreement Rule).
 */
export function evaluatePurchaseBillVatOrdinance(
  po: PurchaseOrder,
  paymentAllocations: PaymentAllocation[] = [],
  supplierPayments: SupplierPaymentRecord[] = [],
  purchaseReturns: PurchaseReturnRecord[] = [],
  asOfDate: string = getTodayAd()
): PurchaseBillVatOrdinanceAssessment {
  const invoiceDateAd = (po.supplierInvoiceDate || po.date || asOfDate).slice(0, 10);
  const invoiceBs = adToBs(invoiceDateAd);
  const standardDeadlineAd = addCalendarDays(invoiceDateAd, STANDARD_PAYMENT_LIMIT_DAYS);
  const standardDeadlineBs = adToBs(standardDeadlineAd);

  // Validate Written Advance Payment Agreement Exception
  const agreedDays = Number(po.agreedPaymentTermDays || 0);
  const agreementDate = (po.agreementDate || '').trim().slice(0, 10);
  let hasValidAdvanceAgreement = false;
  let agreementInvalidReason: string | undefined;

  if (po.writtenPaymentAgreement) {
    if (agreedDays <= STANDARD_PAYMENT_LIMIT_DAYS) {
      agreementInvalidReason = 'Agreed payment period must exceed 180 days to extend the statutory limit.';
    } else if (agreementDate && agreementDate > invoiceDateAd) {
      agreementInvalidReason = `Agreement dated ${agreementDate} is after invoice date ${invoiceDateAd}; Ordinance requires a written agreement made in advance.`;
    } else {
      hasValidAdvanceAgreement = true;
    }
  }

  const effectiveLimitDays = hasValidAdvanceAgreement ? agreedDays : STANDARD_PAYMENT_LIMIT_DAYS;
  const effectiveDeadlineAd = addCalendarDays(invoiceDateAd, effectiveLimitDays);
  const effectiveDeadlineBs = adToBs(effectiveDeadlineAd);
  const addBackPeriodAd = effectiveDeadlineAd.slice(0, 7);
  const addBackPeriodBs = `${effectiveDeadlineBs.year}-${String(effectiveDeadlineBs.month).padStart(2, '0')}`;
  const addBackPeriodBsLabel = `${effectiveDeadlineBs.monthName} ${effectiveDeadlineBs.year} B.S.`;

  const daysElapsed = Math.max(0, diffCalendarDays(invoiceDateAd, asOfDate));
  const daysRemaining = diffCalendarDays(asOfDate, effectiveDeadlineAd);

  const originalInputVat = round2(Number(po.vatTotal || 0));
  const grossBillAmount = round2(
    Number(po.totalAmount ?? round2(Number(po.taxableAmount ?? po.subtotal ?? 0) + originalInputVat))
  );

  // Deduct linked Purchase Returns / Debit Notes for this PO so we never disallow VAT already reversed by Debit Note
  const linkedReturns = purchaseReturns.filter(
    (r) =>
      r.originalPoNumber &&
      (r.originalPoNumber.toUpperCase() === (po.poNumber || '').toUpperCase() ||
        (po.billNumber && r.originalPoNumber.toUpperCase() === po.billNumber.toUpperCase()))
  );
  const returnedGross = round2(linkedReturns.reduce((s, r) => s + Number(r.totalAmount || 0), 0));
  const returnedVat = round2(linkedReturns.reduce((s, r) => s + Number(r.vatAmount || 0), 0));

  const returnAdjustedGross = round2(Math.max(0, grossBillAmount - returnedGross));
  const returnAdjustedInputVat = round2(Math.max(0, originalInputVat - returnedVat));

  if (!isPurchaseOrderItcEligible(po) || returnAdjustedInputVat <= 0) {
    return {
      poId: po.id,
      poNumber: po.poNumber,
      billNumber: po.billNumber || po.poNumber,
      supplierName: po.supplierName,
      supplierPanVat: po.supplierPanVat || '—',
      invoiceDateAd,
      invoiceDateBs: invoiceBs.formatted,
      standardDeadlineAd,
      standardDeadlineBs: standardDeadlineBs.formatted,
      hasValidAdvanceAgreement,
      agreementInvalidReason,
      effectiveLimitDays,
      effectiveDeadlineAd,
      effectiveDeadlineBs: effectiveDeadlineBs.formatted,
      addBackPeriodAd,
      addBackPeriodBs,
      addBackPeriodBsLabel,
      daysElapsed,
      daysRemaining,
      grossBillAmount,
      returnAdjustedGross,
      paidWithinDeadline: 0,
      totalPaidToDate: 0,
      unpaidAmount: returnAdjustedGross,
      unpaidAtDeadline: returnAdjustedGross,
      paidRatio: 0,
      originalInputVat,
      returnAdjustedInputVat,
      eligibleInputVat: 0,
      disallowedInputVat: 0,
      isReversalPosted: Boolean(po.vatReversalPosted),
      status: 'Not Applicable',
      explanation: !isPurchaseOrderItcEligible(po)
        ? `PO status is "${po.status}" — Input VAT is not yet claimable until goods/bill are received.`
        : 'Zero net Input VAT after supplier returns.',
    };
  }

  // Derive supplier payments allocated to this bill, tracking payment date against effectiveDeadlineAd
  const paymentById = new Map<string, SupplierPaymentRecord>();
  supplierPayments.forEach((sp) => paymentById.set(sp.id, sp));

  const activeAllocs = paymentAllocations.filter(
    (a) =>
      !a.reversedAt &&
      a.direction === 'supplier' &&
      a.targetDocType === 'purchase_bill' &&
      (a.targetDocId === po.id || a.targetDocNumber === po.poNumber)
  );

  let totalPaidToDate = 0;
  let paidWithinDeadline = 0;

  if (activeAllocs.length > 0) {
    activeAllocs.forEach((alloc) => {
      const amt = round2(Number(alloc.allocatedAmount || 0));
      const sp = paymentById.get(alloc.paymentId);
      const payDate = (sp?.date || alloc.allocatedAt || asOfDate).slice(0, 10);
      totalPaidToDate = round2(totalPaidToDate + amt);
      if (payDate <= effectiveDeadlineAd) {
        paidWithinDeadline = round2(paidWithinDeadline + amt);
      }
    });
  } else {
    // Fallback to PO-level paidAmount / paymentStatus for legacy/seed bills without allocation records
    const poPaid =
      po.paymentStatus === 'Paid'
        ? returnAdjustedGross
        : round2(Number(po.paidAmount || 0));
    totalPaidToDate = Math.min(returnAdjustedGross, poPaid);
    // For legacy marked-Paid bills with no payment date, assume paid before deadline unless already marked reversed
    paidWithinDeadline = po.vatReversalPosted ? 0 : totalPaidToDate;
  }

  totalPaidToDate = round2(Math.min(returnAdjustedGross, totalPaidToDate));
  paidWithinDeadline = round2(Math.min(returnAdjustedGross, paidWithinDeadline));

  const unpaidAmount = round2(Math.max(0, returnAdjustedGross - totalPaidToDate));
  const unpaidAtDeadline = round2(Math.max(0, returnAdjustedGross - paidWithinDeadline));
  const paidRatio =
    returnAdjustedGross > 0 ? Math.min(1, Math.max(0, paidWithinDeadline / returnAdjustedGross)) : 1;

  const isPastDeadline = asOfDate > effectiveDeadlineAd;

  // Case 1: Fully paid on or before effective deadline
  if (unpaidAtDeadline <= 0.01) {
    return {
      poId: po.id,
      poNumber: po.poNumber,
      billNumber: po.billNumber || po.poNumber,
      supplierName: po.supplierName,
      supplierPanVat: po.supplierPanVat || '—',
      invoiceDateAd,
      invoiceDateBs: invoiceBs.formatted,
      standardDeadlineAd,
      standardDeadlineBs: standardDeadlineBs.formatted,
      hasValidAdvanceAgreement,
      agreementInvalidReason,
      effectiveLimitDays,
      effectiveDeadlineAd,
      effectiveDeadlineBs: effectiveDeadlineBs.formatted,
      addBackPeriodAd,
      addBackPeriodBs,
      addBackPeriodBsLabel,
      daysElapsed,
      daysRemaining,
      grossBillAmount,
      returnAdjustedGross,
      paidWithinDeadline,
      totalPaidToDate,
      unpaidAmount,
      unpaidAtDeadline: 0,
      paidRatio: 1,
      originalInputVat,
      returnAdjustedInputVat,
      eligibleInputVat: returnAdjustedInputVat,
      disallowedInputVat: 0,
      isReversalPosted: Boolean(po.vatReversalPosted),
      status: 'Paid Within Limit',
      explanation: hasValidAdvanceAgreement
        ? `Paid within advance written agreement limit (${effectiveLimitDays} days; Ref: ${po.agreementReference || 'On File'}). Full 13% ITC allowed.`
        : `Paid within the 180-day statutory window (deadline ${effectiveDeadlineAd} / ${effectiveDeadlineBs.formatted} B.S.). Full 13% ITC allowed.`,
    };
  }

  // Case 2: Past effective deadline AND unpaid balance existed at deadline -> Disallowed / Add-Back Required!
  if (isPastDeadline) {
    const disallowedInputVat = round2(returnAdjustedInputVat * (1 - paidRatio));
    const eligibleInputVat = round2(Math.max(0, returnAdjustedInputVat - disallowedInputVat));
    return {
      poId: po.id,
      poNumber: po.poNumber,
      billNumber: po.billNumber || po.poNumber,
      supplierName: po.supplierName,
      supplierPanVat: po.supplierPanVat || '—',
      invoiceDateAd,
      invoiceDateBs: invoiceBs.formatted,
      standardDeadlineAd,
      standardDeadlineBs: standardDeadlineBs.formatted,
      hasValidAdvanceAgreement,
      agreementInvalidReason,
      effectiveLimitDays,
      effectiveDeadlineAd,
      effectiveDeadlineBs: effectiveDeadlineBs.formatted,
      addBackPeriodAd,
      addBackPeriodBs,
      addBackPeriodBsLabel,
      daysElapsed,
      daysRemaining,
      grossBillAmount,
      returnAdjustedGross,
      paidWithinDeadline,
      totalPaidToDate,
      unpaidAmount,
      unpaidAtDeadline,
      paidRatio,
      originalInputVat,
      returnAdjustedInputVat,
      eligibleInputVat,
      disallowedInputVat,
      isReversalPosted: Boolean(po.vatReversalPosted),
      status: 'Disallowed - Add-Back Required',
      explanation: `Unpaid after ${effectiveLimitDays}-day limit (${effectiveDeadlineAd} / ${effectiveDeadlineBs.formatted} B.S.). Per Ordinance of ${VAT_ORDINANCE_2083_BS_LABEL}, Input VAT on the unpaid portion cannot be deducted and must be added back in ${addBackPeriodBsLabel} (${addBackPeriodAd}) VAT return.`,
    };
  }

  // Case 3: Past standard 180 days, unpaid, BUT protected by valid Written Agreement made in advance!
  if (daysElapsed > STANDARD_PAYMENT_LIMIT_DAYS && hasValidAdvanceAgreement) {
    return {
      poId: po.id,
      poNumber: po.poNumber,
      billNumber: po.billNumber || po.poNumber,
      supplierName: po.supplierName,
      supplierPanVat: po.supplierPanVat || '—',
      invoiceDateAd,
      invoiceDateBs: invoiceBs.formatted,
      standardDeadlineAd,
      standardDeadlineBs: standardDeadlineBs.formatted,
      hasValidAdvanceAgreement: true,
      effectiveLimitDays,
      effectiveDeadlineAd,
      effectiveDeadlineBs: effectiveDeadlineBs.formatted,
      addBackPeriodAd,
      addBackPeriodBs,
      addBackPeriodBsLabel,
      daysElapsed,
      daysRemaining,
      grossBillAmount,
      returnAdjustedGross,
      paidWithinDeadline,
      totalPaidToDate,
      unpaidAmount,
      unpaidAtDeadline,
      paidRatio,
      originalInputVat,
      returnAdjustedInputVat,
      eligibleInputVat: returnAdjustedInputVat,
      disallowedInputVat: 0,
      isReversalPosted: Boolean(po.vatReversalPosted),
      status: 'Protected by Written Agreement',
      explanation: `Past 180 days (${daysElapsed}d elapsed), but protected under written advance agreement (${effectiveLimitDays} days, Ref: ${po.agreementReference || 'On File'}). Must settle by ${effectiveDeadlineAd} (${daysRemaining}d left) to retain ITC.`,
    };
  }

  // Case 4: Within window, but expiring within 30 days
  if (daysRemaining <= EXPIRING_SOON_THRESHOLD_DAYS) {
    return {
      poId: po.id,
      poNumber: po.poNumber,
      billNumber: po.billNumber || po.poNumber,
      supplierName: po.supplierName,
      supplierPanVat: po.supplierPanVat || '—',
      invoiceDateAd,
      invoiceDateBs: invoiceBs.formatted,
      standardDeadlineAd,
      standardDeadlineBs: standardDeadlineBs.formatted,
      hasValidAdvanceAgreement,
      agreementInvalidReason,
      effectiveLimitDays,
      effectiveDeadlineAd,
      effectiveDeadlineBs: effectiveDeadlineBs.formatted,
      addBackPeriodAd,
      addBackPeriodBs,
      addBackPeriodBsLabel,
      daysElapsed,
      daysRemaining,
      grossBillAmount,
      returnAdjustedGross,
      paidWithinDeadline,
      totalPaidToDate,
      unpaidAmount,
      unpaidAtDeadline,
      paidRatio,
      originalInputVat,
      returnAdjustedInputVat,
      eligibleInputVat: returnAdjustedInputVat,
      disallowedInputVat: 0,
      isReversalPosted: Boolean(po.vatReversalPosted),
      status: 'Expiring Soon',
      explanation: `Only ${daysRemaining} day(s) remaining before the ${effectiveLimitDays}-day limit (${effectiveDeadlineAd} / ${effectiveDeadlineBs.formatted} B.S.). Pay supplier before deadline to avoid Input VAT add-back.`,
    };
  }

  // Case 5: Healthy within 180-day window
  return {
    poId: po.id,
    poNumber: po.poNumber,
    billNumber: po.billNumber || po.poNumber,
    supplierName: po.supplierName,
    supplierPanVat: po.supplierPanVat || '—',
    invoiceDateAd,
    invoiceDateBs: invoiceBs.formatted,
    standardDeadlineAd,
    standardDeadlineBs: standardDeadlineBs.formatted,
    hasValidAdvanceAgreement,
    agreementInvalidReason,
    effectiveLimitDays,
    effectiveDeadlineAd,
    effectiveDeadlineBs: effectiveDeadlineBs.formatted,
    addBackPeriodAd,
    addBackPeriodBs,
    addBackPeriodBsLabel,
    daysElapsed,
    daysRemaining,
    grossBillAmount,
    returnAdjustedGross,
    paidWithinDeadline,
    totalPaidToDate,
    unpaidAmount,
    unpaidAtDeadline,
    paidRatio,
    originalInputVat,
    returnAdjustedInputVat,
    eligibleInputVat: returnAdjustedInputVat,
    disallowedInputVat: 0,
    isReversalPosted: Boolean(po.vatReversalPosted),
    status: 'Within 180-Day Window',
    explanation: `${daysRemaining} days left in ${effectiveLimitDays}-day statutory payment window (due by ${effectiveDeadlineAd} / ${effectiveDeadlineBs.formatted} B.S.).`,
  };
}

/**
 * Evaluates all received supplier bills and builds portfolio totals for
 * the VAT Purchase Register, 180-Day Ordinance Dashboard, and Form VAT-01 Return.
 */
export function summarizeVatOrdinancePortfolio(
  purchaseOrders: PurchaseOrder[] = [],
  paymentAllocations: PaymentAllocation[] = [],
  supplierPayments: SupplierPaymentRecord[] = [],
  purchaseReturns: PurchaseReturnRecord[] = [],
  asOfDate: string = getTodayAd()
): VatOrdinancePortfolioSummary {
  const assessments = purchaseOrders
    .filter(isPurchaseOrderItcEligible)
    .map((po) =>
      evaluatePurchaseBillVatOrdinance(po, paymentAllocations, supplierPayments, purchaseReturns, asOfDate)
    );

  const byPoId: Record<string, PurchaseBillVatOrdinanceAssessment> = {};
  let paidWithinLimitCount = 0;
  let withinWindowCount = 0;
  let expiringSoonCount = 0;
  let protectedByAgreementCount = 0;
  let disallowedCount = 0;
  let totalOriginalInputVat = 0;
  let totalEligibleInputVat = 0;
  let totalDisallowedInputVat = 0;
  let totalUnpostedAddBackVat = 0;
  let totalAtRiskInputVat = 0;

  assessments.forEach((a) => {
    byPoId[a.poId] = a;
    totalOriginalInputVat = round2(totalOriginalInputVat + a.returnAdjustedInputVat);
    totalEligibleInputVat = round2(totalEligibleInputVat + a.eligibleInputVat);
    totalDisallowedInputVat = round2(totalDisallowedInputVat + a.disallowedInputVat);

    if (a.status === 'Paid Within Limit') paidWithinLimitCount++;
    else if (a.status === 'Within 180-Day Window') withinWindowCount++;
    else if (a.status === 'Expiring Soon') {
      expiringSoonCount++;
      totalAtRiskInputVat = round2(totalAtRiskInputVat + a.eligibleInputVat);
    } else if (a.status === 'Protected by Written Agreement') {
      protectedByAgreementCount++;
    } else if (a.status === 'Disallowed - Add-Back Required') {
      disallowedCount++;
      if (!a.isReversalPosted) {
        totalUnpostedAddBackVat = round2(totalUnpostedAddBackVat + a.disallowedInputVat);
      }
    }
  });

  return {
    assessments,
    byPoId,
    totalReceivedVatBills: assessments.length,
    paidWithinLimitCount,
    withinWindowCount,
    expiringSoonCount,
    protectedByAgreementCount,
    disallowedCount,
    totalOriginalInputVat,
    totalEligibleInputVat,
    totalDisallowedInputVat,
    totalUnpostedAddBackVat,
    totalAtRiskInputVat,
  };
}

/**
 * Builds a balanced Double-Entry GL Journal Entry to reverse disallowed Input VAT (180-day add-back):
 *   Dr 6095 — Disallowed Input VAT Expense (Ord. 23 Mangsir 2083)
 *   Cr 1250 — Nepal IRD VAT Input Tax Credit (13%)
 */
export function buildInputVatAddBackJournalEntry(
  assessment: PurchaseBillVatOrdinanceAssessment,
  createdBy: string,
  postingDate: string = getTodayAd()
): GLJournalEntry {
  const amount = round2(assessment.disallowedInputVat);
  const entryId = generateUniqueId('JV-VAT180');
  const entryNumber = `JV-VAT180-${assessment.poNumber.replace(/[^A-Z0-9]/gi, '').slice(-6)}-${Date.now().toString().slice(-3)}`;

  return {
    id: entryId,
    entryNumber,
    date: postingDate,
    narration: `Input VAT Add-Back (Ord. ${VAT_ORDINANCE_2083_BS_LABEL}): ${assessment.billNumber} (${assessment.supplierName}) unpaid past ${assessment.effectiveLimitDays}-day limit (${assessment.effectiveDeadlineAd}). Return period: ${assessment.addBackPeriodBsLabel}.`,
    sourceDocument: assessment.billNumber,
    postingKey: `VAT180-ADDBACK-${assessment.poId}`,
    voucherType: 'Reversal',
    totalAmount: amount,
    createdBy,
    lines: [
      {
        accountCode: '6095',
        accountName: 'Disallowed Input VAT Expense (Ord. 23 Mangsir 2083)',
        debit: amount,
        credit: 0,
      },
      {
        accountCode: '1250',
        accountName: 'Nepal IRD VAT Input Tax Credit (13%)',
        debit: 0,
        credit: amount,
      },
    ],
  };
}
