import { round2, toNepalBsDate } from '../../utils/accountingEngine.ts';
import { computePaymentAllocatedTotal, computePaymentUnallocated } from '../../utils/allocationEngine.ts';
import type {
  ReportChartPoint,
  ReportDataSource,
  ReportFilterValues,
  ReportRow,
  ReportSummaryCard,
} from '../types.ts';
import {
  asArray,
  computeGlAccountBalanceAsOf,
  daysPastReference,
  formatDrCr,
  getAgeBucketLabel,
  getDateWindow,
  getUnifiedCustomerInvoices,
  inNumberRange,
  inRangeDate,
  matchCustomerFilter,
  matchSupplierFilter,
  norm,
} from './helpers.ts';

export interface HandlerOutput {
  rows: ReportRow[];
  summaryCards?: ReportSummaryCard[];
  chartData?: { primaryLabel: string; secondaryLabel?: string; points: ReportChartPoint[] };
  reconciliationNote?: {
    label: string;
    reportAmount: number;
    controlAccountCode: string;
    controlAccountName: string;
    controlAmount: number;
    difference: number;
    isMatched: boolean;
  };
}

const isNaturalCredit = (category?: string): boolean =>
  category === 'Liability' || category === 'Equity' || category === 'Revenue';

// F1: Detailed Ledger Balance (T1)
function runDetailedLedgerBalance(ds: ReportDataSource, filters: ReportFilterValues): HandlerOutput {
  const { from, to } = getDateWindow(filters);
  const selectedCodes = asArray(filters.account_code);
  const voucherTypes = asArray(filters.voucher_type).map(norm);
  const narrationQ = norm(filters.narration);
  const drCrFilter = String(filters.dr_cr || '');
  const showReversed = filters.show_reversed !== false;

  const accounts = (ds.glAccounts || []).filter((a) => selectedCodes.includes(a.accountCode));
  const sortedEntries = [...(ds.journalEntries || [])].sort((a, b) =>
    (a.date || '').localeCompare(b.date || '')
  );

  const rows: ReportRow[] = [];
  let totalPeriodDr = 0;
  let totalPeriodCr = 0;

  for (const acc of accounts) {
    const natSide: 'Dr' | 'Cr' = isNaturalCredit(acc.category) ? 'Cr' : 'Dr';
    let opening = 0;

    for (const je of sortedEntries) {
      if (!showReversed && (je.isReversed || je.voucherType === 'Reversal')) continue;
      const d = (je.date || '').slice(0, 10);
      if (d >= from) continue;
      for (const line of je.lines || []) {
        if (line.accountCode === acc.accountCode) {
          opening += natSide === 'Dr' ? (line.debit || 0) - (line.credit || 0) : (line.credit || 0) - (line.debit || 0);
        }
      }
    }
    opening = round2(opening);

    rows.push({
      _rowId: `open-${acc.accountCode}`,
      _rowType: 'opening',
      date: from,
      bsDate: toNepalBsDate(from),
      accountCode: acc.accountCode,
      voucherType: 'Opening',
      docNo: 'OPENING',
      particulars: `Opening Balance — ${acc.accountCode} ${acc.accountName}`,
      debit: 0,
      credit: 0,
      runningBalance: formatDrCr(opening, natSide),
    });

    let running = opening;
    for (const je of sortedEntries) {
      if (!showReversed && (je.isReversed || je.voucherType === 'Reversal')) continue;
      if (!inRangeDate(je.date, from, to)) continue;
      if (voucherTypes.length > 0 && !voucherTypes.includes(norm(je.voucherType || 'Journal'))) continue;
      if (
        narrationQ &&
        !norm(je.narration).includes(narrationQ) &&
        !norm(je.sourceDocument).includes(narrationQ) &&
        !norm(je.entryNumber).includes(narrationQ)
      ) {
        continue;
      }
      for (let idx = 0; idx < (je.lines || []).length; idx++) {
        const line = je.lines[idx];
        if (line.accountCode !== acc.accountCode) continue;
        const dr = round2(line.debit || 0);
        const cr = round2(line.credit || 0);
        if (drCrFilter === 'Dr' && dr <= 0) continue;
        if (drCrFilter === 'Cr' && cr <= 0) continue;
        const txnAmt = Math.max(dr, cr);
        if (!inNumberRange(txnAmt, filters.amount_range)) continue;

        running = round2(running + (natSide === 'Dr' ? dr - cr : cr - dr));
        totalPeriodDr = round2(totalPeriodDr + dr);
        totalPeriodCr = round2(totalPeriodCr + cr);

        rows.push({
          _rowId: `${je.id}-${acc.accountCode}-${idx}`,
          _rowType: 'data',
          date: (je.date || '').slice(0, 10),
          bsDate: toNepalBsDate(je.date),
          accountCode: acc.accountCode,
          voucherType: je.voucherType || 'Journal',
          docNo: je.sourceDocument || je.entryNumber,
          particulars: `${je.narration}${je.isReversed ? ' [REVERSED]' : ''}`,
          debit: dr,
          credit: cr,
          runningBalance: formatDrCr(running, natSide),
        });
      }
    }

    rows.push({
      _rowId: `close-${acc.accountCode}`,
      _rowType: 'closing',
      date: to,
      bsDate: toNepalBsDate(to),
      accountCode: acc.accountCode,
      voucherType: 'Closing',
      docNo: 'CLOSING',
      particulars: `Closing Balance — ${acc.accountCode} ${acc.accountName}`,
      debit: 0,
      credit: 0,
      runningBalance: formatDrCr(running, natSide),
    });
  }

  return {
    rows,
    summaryCards: [
      { label: 'Accounts Selected', value: accounts.length, tone: 'primary' },
      { label: 'Period Debits', value: totalPeriodDr, tone: 'neutral' },
      { label: 'Period Credits', value: totalPeriodCr, tone: 'neutral' },
    ],
  };
}

// F2: Customer Payment List (T7)
function runCustomerPaymentList(ds: ReportDataSource, filters: ReportFilterValues): HandlerOutput {
  const { from, to } = getDateWindow(filters);
  const accountIds = asArray(filters.financial_account_id);
  const methods = asArray(filters.payment_method).map(norm);
  const allocStatusFilter = String(filters.allocation_status || '');
  const refQ = norm(filters.reference_no);
  const createdByQ = norm(filters.created_by);
  const allocations = ds.paymentAllocations || [];
  const finMap = new Map((ds.financialAccounts || []).map((a) => [a.id, a]));

  const rows: ReportRow[] = [];

  for (const p of ds.manualSalesPayments || []) {
    if (p.isRefund) continue;
    if (!inRangeDate(p.date, from, to)) continue;
    if (!matchCustomerFilter(p.customerId, p.customerName, filters.customer_id, ds)) continue;
    if (accountIds.length > 0 && !accountIds.includes(p.financialAccountId || '')) continue;
    if (methods.length > 0 && !methods.some((m) => norm(p.method).includes(m))) continue;
    if (refQ && !norm(p.referenceNumber).includes(refQ) && !norm(p.receiptNumber).includes(refQ)) continue;
    if (createdByQ && !norm(p.recordedBy).includes(createdByQ)) continue;
    if (!inNumberRange(p.amount, filters.amount_range)) continue;

    const allocFromTable = computePaymentAllocatedTotal(allocations, p.id);
    const allocated = allocFromTable > 0 ? allocFromTable : p.isAdvance ? 0 : round2(p.amount);
    const unallocated = round2(Math.max(0, round2(p.amount) - allocated));
    const status =
      unallocated <= 0.01 ? 'Full' : allocated <= 0.01 ? 'Unallocated' : 'Partial';
    if (allocStatusFilter && status !== allocStatusFilter) continue;

    const acc = p.financialAccountId ? finMap.get(p.financialAccountId) : undefined;
    rows.push({
      _rowId: p.id,
      _rowType: 'data',
      date: (p.date || '').slice(0, 10),
      receiptNumber: p.receiptNumber,
      customerId: p.customerId || '',
      customerName: p.customerName,
      accountName: acc ? `${acc.displayName} (${acc.code})` : p.method,
      method: p.method,
      referenceNumber: p.referenceNumber || '—',
      amount: round2(p.amount),
      allocated,
      unallocated,
      allocationStatus: status,
      recordedBy: p.recordedBy || 'System',
    });
  }

  // Also include direct payments recorded on IRD invoices if not already in manualSalesPayments
  const seenIds = new Set(rows.map((r) => String(r._rowId)));
  for (const inv of ds.invoices || []) {
    for (const pay of inv.payments || []) {
      if (pay.amount <= 0 || seenIds.has(pay.id)) continue;
      const d = (pay.date || inv.date || '').slice(0, 10);
      if (!inRangeDate(d, from, to)) continue;
      if (!matchCustomerFilter(inv.customerId, inv.customerName, filters.customer_id, ds)) continue;
      if (methods.length > 0 && !methods.some((m) => norm(pay.method).includes(m))) continue;
      if (refQ && !norm(pay.referenceNumber).includes(refQ) && !norm(inv.invoiceNumber).includes(refQ)) continue;
      if (!inNumberRange(pay.amount, filters.amount_range)) continue;
      const status = 'Full';
      if (allocStatusFilter && status !== allocStatusFilter) continue;

      rows.push({
        _rowId: pay.id,
        _rowType: 'data',
        date: d,
        receiptNumber: pay.referenceNumber || `RCPT-${inv.invoiceNumber}`,
        customerId: inv.customerId || '',
        customerName: inv.companyName || inv.customerName,
        accountName: String(pay.method || 'Cash'),
        method: String(pay.method || 'Cash'),
        referenceNumber: pay.gatewayTransactionId || pay.referenceNumber || inv.invoiceNumber,
        amount: round2(pay.amount),
        allocated: round2(pay.amount),
        unallocated: 0,
        allocationStatus: status,
        recordedBy: inv.lockedBy || 'Cashier',
      });
    }
  }

  return { rows };
}

// F3: Account Schedule (T2, hierarchical)
function runAccountSchedule(ds: ReportDataSource, filters: ReportFilterValues): HandlerOutput {
  const { from, to } = getDateWindow(filters);
  const selectedGroups = asArray(filters.account_group);
  const depth = Number(filters.hierarchy_depth || 3);
  const showZero = Boolean(filters.show_zero);

  const periodDays = Math.max(1, daysPastReference(from, to) + 1);
  const prevToDate = new Date(Date.parse(`${from}T00:00:00Z`) - 86400000);
  const prevFromDate = new Date(prevToDate.getTime() - (periodDays - 1) * 86400000);
  const prevTo = prevToDate.toISOString().slice(0, 10);
  const prevFrom = prevFromDate.toISOString().slice(0, 10);

  const accounts = (ds.glAccounts || []).filter(
    (a) => selectedGroups.length === 0 || selectedGroups.includes(a.category)
  );

  const calcAcc = (code: string, category: string) => {
    const natSide: 'Dr' | 'Cr' = isNaturalCredit(category) ? 'Cr' : 'Dr';
    let open = 0;
    let pDr = 0;
    let pCr = 0;
    let prevClose = 0;
    for (const je of ds.journalEntries || []) {
      const d = (je.date || '').slice(0, 10);
      for (const line of je.lines || []) {
        if (line.accountCode !== code) continue;
        const delta = natSide === 'Dr' ? (line.debit || 0) - (line.credit || 0) : (line.credit || 0) - (line.debit || 0);
        if (d < from) open += delta;
        else if (d >= from && d <= to) {
          pDr += line.debit || 0;
          pCr += line.credit || 0;
        }
        if (d <= prevTo && d >= prevFrom) {
          prevClose += delta;
        }
      }
    }
    const closing = round2(open + (natSide === 'Dr' ? pDr - pCr : pCr - pDr));
    return { natSide, open: round2(open), pDr: round2(pDr), pCr: round2(pCr), closing, prevClose: round2(prevClose) };
  };

  const categories = ['Asset', 'Liability', 'Equity', 'Revenue', 'Expense'].filter(
    (c) => selectedGroups.length === 0 || selectedGroups.includes(c)
  );

  const rows: ReportRow[] = [];
  for (const cat of categories) {
    const catAccounts = accounts.filter((a) => a.category === cat);
    const natSide: 'Dr' | 'Cr' = isNaturalCredit(cat) ? 'Cr' : 'Dr';
    const subGroups = new Map<string, typeof catAccounts>();
    for (const a of catAccounts) {
      const sg = a.subCategory || 'General';
      const arr = subGroups.get(sg) || [];
      arr.push(a);
      subGroups.set(sg, arr);
    }

    let catOpen = 0;
    let catDr = 0;
    let catCr = 0;
    let catClose = 0;
    let catPrev = 0;
    const catChildRows: ReportRow[] = [];

    for (const [subCat, list] of subGroups.entries()) {
      let subOpen = 0;
      let subDr = 0;
      let subCr = 0;
      let subClose = 0;
      let subPrev = 0;
      const leafRows: ReportRow[] = [];

      for (const acc of list) {
        const m = calcAcc(acc.accountCode, acc.category);
        if (!showZero && Math.abs(m.open) < 0.01 && m.pDr < 0.01 && m.pCr < 0.01 && Math.abs(m.closing) < 0.01) {
          continue;
        }
        subOpen = round2(subOpen + m.open);
        subDr = round2(subDr + m.pDr);
        subCr = round2(subCr + m.pCr);
        subClose = round2(subClose + m.closing);
        subPrev = round2(subPrev + m.prevClose);
        if (depth >= 3) {
          leafRows.push({
            _rowId: `sch-${acc.accountCode}`,
            _rowType: 'data',
            _indentLevel: 2,
            accountCode: acc.accountCode,
            accountName: acc.accountName,
            category: cat,
            openingBalance: formatDrCr(m.open, m.natSide),
            periodDebit: m.pDr,
            periodCredit: m.pCr,
            closingBalance: formatDrCr(m.closing, m.natSide),
            previousClosing: formatDrCr(m.prevClose, m.natSide),
          });
        }
      }

      if (!showZero && Math.abs(subOpen) < 0.01 && subDr < 0.01 && subCr < 0.01 && Math.abs(subClose) < 0.01) {
        continue;
      }

      catOpen = round2(catOpen + subOpen);
      catDr = round2(catDr + subDr);
      catCr = round2(catCr + subCr);
      catClose = round2(catClose + subClose);
      catPrev = round2(catPrev + subPrev);

      if (depth >= 2) {
        catChildRows.push({
          _rowId: `sub-${cat}-${subCat}`,
          _rowType: depth === 2 ? 'data' : 'subtotal',
          _indentLevel: 1,
          accountCode: '',
          accountName: subCat,
          category: cat,
          openingBalance: formatDrCr(subOpen, natSide),
          periodDebit: subDr,
          periodCredit: subCr,
          closingBalance: formatDrCr(subClose, natSide),
          previousClosing: formatDrCr(subPrev, natSide),
        });
      }
      catChildRows.push(...leafRows);
    }

    rows.push({
      _rowId: `cat-${cat}`,
      _rowType: depth === 1 ? 'data' : 'group_header',
      _indentLevel: 0,
      accountCode: cat.toUpperCase(),
      accountName: `${cat} Schedule (${cat === 'Revenue' || cat === 'Expense' ? 'P&L' : 'Balance Sheet'})`,
      category: cat,
      openingBalance: formatDrCr(catOpen, natSide),
      periodDebit: catDr,
      periodCredit: catCr,
      closingBalance: formatDrCr(catClose, natSide),
      previousClosing: formatDrCr(catPrev, natSide),
    });
    if (depth >= 2) rows.push(...catChildRows);
  }

  return { rows };
}

// F4: Trial Balance Plus All (T2)
function runTrialBalancePlusAll(ds: ReportDataSource, filters: ReportFilterValues): HandlerOutput {
  const { from, to } = getDateWindow(filters);
  const selectedGroups = asArray(filters.account_group);
  const includeZero = Boolean(filters.include_zero);
  const includeSubledger = filters.include_subledger !== false;

  const accounts = (ds.glAccounts || []).filter(
    (a) => selectedGroups.length === 0 || selectedGroups.includes(a.category)
  );

  const rows: ReportRow[] = [];
  let sumClosingDr = 0;
  let sumClosingCr = 0;

  for (const acc of accounts) {
    let openDrRaw = 0;
    let openCrRaw = 0;
    let pDr = 0;
    let pCr = 0;

    for (const je of ds.journalEntries || []) {
      const d = (je.date || '').slice(0, 10);
      for (const line of je.lines || []) {
        if (line.accountCode !== acc.accountCode) continue;
        if (d < from) {
          openDrRaw += line.debit || 0;
          openCrRaw += line.credit || 0;
        } else if (d >= from && d <= to) {
          pDr += line.debit || 0;
          pCr += line.credit || 0;
        }
      }
    }

    const openNet = round2(openDrRaw - openCrRaw);
    const openingDr = openNet > 0 ? openNet : 0;
    const openingCr = openNet < 0 ? round2(Math.abs(openNet)) : 0;
    const periodDebit = round2(pDr);
    const periodCredit = round2(pCr);
    const closeNet = round2(openNet + periodDebit - periodCredit);
    const closingDr = closeNet > 0 ? closeNet : 0;
    const closingCr = closeNet < 0 ? round2(Math.abs(closeNet)) : 0;

    if (!includeZero && openingDr < 0.01 && openingCr < 0.01 && periodDebit < 0.01 && periodCredit < 0.01 && closingDr < 0.01 && closingCr < 0.01) {
      continue;
    }

    sumClosingDr = round2(sumClosingDr + closingDr);
    sumClosingCr = round2(sumClosingCr + closingCr);

    // Optional expandable sub-ledger breakdown for AR (1100), AP (2010), Bank (1020)
    const expandRows: ReportRow[] = [];
    if (includeSubledger && acc.accountCode === '1100') {
      const docs = getUnifiedCustomerInvoices(ds).filter((d) => d.date <= to);
      const byCust = new Map<string, number>();
      for (const d of docs) {
        if (!d.isCreditNote) {
          byCust.set(d.customerName, round2((byCust.get(d.customerName) || 0) + d.outstanding));
        }
      }
      for (const [name, bal] of byCust.entries()) {
        if (bal > 0.01) {
          expandRows.push({
            _rowId: `tb-ar-${name}`,
            _rowType: 'data',
            accountCode: 'AR-SUB',
            accountName: `Customer: ${name}`,
            category: 'Sub-Ledger',
            openingDr: 0,
            openingCr: 0,
            periodDebit: 0,
            periodCredit: 0,
            closingDr: bal,
            closingCr: 0,
          });
        }
      }
    } else if (includeSubledger && acc.accountCode === '2010') {
      const bySup = new Map<string, number>();
      for (const po of ds.purchaseOrders || []) {
        if ((po.date || '').slice(0, 10) > to) continue;
        const due = round2(Math.max(0, po.balanceDue ?? po.totalAmount - (po.paidAmount || 0)));
        if (due > 0.01) {
          bySup.set(po.supplierName, round2((bySup.get(po.supplierName) || 0) + due));
        }
      }
      for (const [name, bal] of bySup.entries()) {
        expandRows.push({
          _rowId: `tb-ap-${name}`,
          _rowType: 'data',
          accountCode: 'AP-SUB',
          accountName: `Supplier: ${name}`,
          category: 'Sub-Ledger',
          openingDr: 0,
          openingCr: 0,
          periodDebit: 0,
          periodCredit: 0,
          closingDr: 0,
          closingCr: bal,
        });
      }
    }

    rows.push({
      _rowId: `tb-${acc.accountCode}`,
      _rowType: 'data',
      accountCode: acc.accountCode,
      accountName: acc.accountName,
      category: acc.category,
      openingDr,
      openingCr,
      periodDebit,
      periodCredit,
      closingDr,
      closingCr,
      ...(expandRows.length > 0 ? { _expandRows: expandRows } : {}),
    });
  }

  const diff = round2(sumClosingDr - sumClosingCr);
  return {
    rows,
    summaryCards: [
      { label: 'Closing Debits', value: sumClosingDr, tone: 'primary' },
      { label: 'Closing Credits', value: sumClosingCr, tone: 'primary' },
      {
        label: 'Trial Balance Check',
        value: Math.abs(diff) <= 0.01 ? 'Balanced (Dr = Cr)' : `Out of Balance (Rs. ${diff.toFixed(2)})`,
        tone: Math.abs(diff) <= 0.01 ? 'success' : 'danger',
      },
    ],
  };
}

// F5: Bank Acc. - Detail Ledger Bal. (T1)
function runBankDetailLedger(ds: ReportDataSource, filters: ReportFilterValues): HandlerOutput {
  const { from, to } = getDateWindow(filters);
  const selectedIds = asArray(filters.bank_account_id);
  const voucherTypes = asArray(filters.voucher_type).map(norm);
  const refQ = norm(filters.reference_no);
  const partyQ = norm(filters.party);
  const clearedFilter = String(filters.cleared_status || '');

  const bankAccounts = (ds.financialAccounts || []).filter(
    (a) => a.accountType === 'bank' && (selectedIds.length === 0 || selectedIds.includes(a.id))
  );
  const reconByJe = new Map((ds.bankReconciliations || []).map((r) => [r.journalEntryId || r.referenceNumber, r]));
  const sortedEntries = [...(ds.journalEntries || [])].sort((a, b) => (a.date || '').localeCompare(b.date || ''));

  const rows: ReportRow[] = [];
  let closingTotal = 0;

  for (const bank of bankAccounts) {
    let opening = 0;
    for (const je of sortedEntries) {
      const d = (je.date || '').slice(0, 10);
      if (d >= from) continue;
      for (const line of je.lines || []) {
        if (line.accountCode === bank.glAccountCode) {
          opening += (line.debit || 0) - (line.credit || 0);
        }
      }
    }
    opening = round2(opening);

    rows.push({
      _rowId: `bank-open-${bank.id}`,
      _rowType: 'opening',
      date: from,
      bsDate: toNepalBsDate(from),
      bankAccount: `${bank.displayName} (${bank.code})`,
      voucherType: 'Opening',
      docNo: 'OPENING',
      particulars: `Opening Balance — ${bank.displayName} (GL ${bank.glAccountCode})`,
      debit: 0,
      credit: 0,
      runningBalance: formatDrCr(opening, 'Dr'),
      clearedStatus: '—',
    });

    let running = opening;
    for (const je of sortedEntries) {
      if (!inRangeDate(je.date, from, to)) continue;
      if (voucherTypes.length > 0 && !voucherTypes.includes(norm(je.voucherType || 'Journal'))) continue;
      if (refQ && !norm(je.sourceDocument).includes(refQ) && !norm(je.entryNumber).includes(refQ)) continue;
      if (partyQ && !norm(je.narration).includes(partyQ)) continue;

      for (let idx = 0; idx < (je.lines || []).length; idx++) {
        const line = je.lines[idx];
        if (line.accountCode !== bank.glAccountCode) continue;
        const recon = reconByJe.get(je.id) || reconByJe.get(je.sourceDocument);
        const cleared = recon?.reconciled ? 'Reconciled' : 'Uncleared';
        if (clearedFilter && cleared !== clearedFilter) continue;

        const dr = round2(line.debit || 0);
        const cr = round2(line.credit || 0);
        running = round2(running + dr - cr);
        rows.push({
          _rowId: `${bank.id}-${je.id}-${idx}`,
          _rowType: 'data',
          date: (je.date || '').slice(0, 10),
          bsDate: toNepalBsDate(je.date),
          bankAccount: `${bank.displayName} (${bank.code})`,
          voucherType: je.voucherType || 'Bank',
          docNo: je.sourceDocument || je.entryNumber,
          particulars: je.narration,
          debit: dr,
          credit: cr,
          runningBalance: formatDrCr(running, 'Dr'),
          clearedStatus: cleared,
        });
      }
    }

    closingTotal = round2(closingTotal + running);
    rows.push({
      _rowId: `bank-close-${bank.id}`,
      _rowType: 'closing',
      date: to,
      bsDate: toNepalBsDate(to),
      bankAccount: `${bank.displayName} (${bank.code})`,
      voucherType: 'Closing',
      docNo: 'CLOSING',
      particulars: `Closing Balance — ${bank.displayName} (GL ${bank.glAccountCode})`,
      debit: 0,
      credit: 0,
      runningBalance: formatDrCr(running, 'Dr'),
      clearedStatus: '—',
    });
  }

  const glTotal = round2(
    bankAccounts.reduce((s, b) => s + computeGlAccountBalanceAsOf(ds, b.glAccountCode, to, 'Dr'), 0)
  );
  return {
    rows,
    reconciliationNote:
      bankAccounts.length > 0
        ? {
            label: 'Bank Detail Ledger vs Linked GL Bank Account(s)',
            reportAmount: closingTotal,
            controlAccountCode: bankAccounts.map((b) => b.glAccountCode).join(', '),
            controlAccountName: bankAccounts.map((b) => b.glAccountName).join(', '),
            controlAmount: glTotal,
            difference: round2(closingTotal - glTotal),
            isMatched: Math.abs(closingTotal - glTotal) <= 0.01,
          }
        : undefined,
  };
}

// F6: Bank Acc. - Ledger Summary (T2)
function runBankLedgerSummary(ds: ReportDataSource, filters: ReportFilterValues): HandlerOutput {
  const { from, to } = getDateWindow(filters);
  const selectedIds = asArray(filters.bank_account_id);
  const bankQ = norm(filters.bank_name);
  const includeInactive = Boolean(filters.include_inactive);

  const bankAccounts = (ds.financialAccounts || []).filter((a) => {
    if (a.accountType !== 'bank') return false;
    if (!includeInactive && !a.isActive) return false;
    if (selectedIds.length > 0 && !selectedIds.includes(a.id)) return false;
    if (bankQ && !norm(a.bankName).includes(bankQ) && !norm(a.displayName).includes(bankQ)) return false;
    return true;
  });

  const rows: ReportRow[] = bankAccounts.map((bank) => {
    let open = 0;
    let dep = 0;
    let wdr = 0;
    for (const je of ds.journalEntries || []) {
      const d = (je.date || '').slice(0, 10);
      for (const line of je.lines || []) {
        if (line.accountCode !== bank.glAccountCode) continue;
        if (d < from) open += (line.debit || 0) - (line.credit || 0);
        else if (d >= from && d <= to) {
          dep += line.debit || 0;
          wdr += line.credit || 0;
        }
      }
    }
    const closing = round2(open + dep - wdr);
    return {
      _rowId: bank.id,
      _rowType: 'data',
      code: bank.code,
      displayName: bank.displayName,
      bankName: bank.bankName || '—',
      glAccountCode: bank.glAccountCode,
      currencyCode: bank.currencyCode || 'NPR',
      openingBalance: formatDrCr(open, 'Dr'),
      totalDeposits: round2(dep),
      totalWithdrawals: round2(wdr),
      closingBalance: formatDrCr(closing, 'Dr'),
      status: bank.isActive ? 'Active' : 'Inactive',
    };
  });

  return { rows };
}

// F7: Customer - Finance Report (T8)
function runCustomerFinanceReport(ds: ReportDataSource, filters: ReportFilterValues): HandlerOutput {
  const { asOf } = getDateWindow(filters);
  const groups = asArray(filters.customer_group);
  const overdueOnly = Boolean(filters.overdue_only);

  const docs = getUnifiedCustomerInvoices(ds).filter((d) => d.date <= asOf);
  const payments = (ds.manualSalesPayments || []).filter((p) => (p.date || '').slice(0, 10) <= asOf && !p.isRefund);
  const returns = (ds.manualSalesReturns || []).filter((r) => (r.date || '').slice(0, 10) <= asOf);
  const allocations = ds.paymentAllocations || [];

  const rows: ReportRow[] = [];
  for (const cust of ds.customers || []) {
    if (!matchCustomerFilter(cust.id, cust.name, filters.customer_id, ds)) continue;
    if (groups.length > 0 && !groups.includes(cust.customerType)) continue;

    const cDocs = docs.filter(
      (d) => (d.customerId && d.customerId === cust.id) || norm(d.customerName) === norm(cust.name)
    );
    const billed = round2(cDocs.filter((d) => !d.isCreditNote).reduce((s, d) => s + d.netTotal, 0));
    const cnFromIrd = round2(cDocs.filter((d) => d.isCreditNote).reduce((s, d) => s + Math.abs(d.netTotal), 0));
    const cnFromManual = round2(
      returns.filter((r) => norm(r.customerName) === norm(cust.name)).reduce((s, r) => s + r.totalAdjustment, 0)
    );
    const creditNotes = round2(cnFromIrd + cnFromManual);

    const cPays = payments.filter(
      (p) => (p.customerId && p.customerId === cust.id) || norm(p.customerName) === norm(cust.name)
    );
    const directIrdPaid = round2(cDocs.filter((d) => d.source === 'ird_invoice' && !d.isCreditNote).reduce((s, d) => s + d.paidAmount, 0));
    const manualPaid = round2(cPays.reduce((s, p) => s + p.amount, 0));
    const totalPayments = round2(Math.max(directIrdPaid, manualPaid));
    const advance = round2(
      cPays.reduce((s, p) => s + computePaymentUnallocated(p.amount, allocations, p.id), 0)
    );
    const outstanding = round2(cDocs.filter((d) => !d.isCreditNote).reduce((s, d) => s + d.outstanding, 0));
    const overdue = round2(
      cDocs
        .filter((d) => !d.isCreditNote && d.outstanding > 0.01 && d.dueDate < asOf)
        .reduce((s, d) => s + d.outstanding, 0)
    );
    const lastPayDate =
      cPays
        .map((p) => (p.date || '').slice(0, 10))
        .sort()
        .slice(-1)[0] || '—';

    if (overdueOnly && overdue <= 0.01) continue;
    if (!inNumberRange(outstanding, filters.min_outstanding)) continue;

    rows.push({
      _rowId: cust.id,
      _rowType: 'data',
      customerId: cust.id,
      customerName: cust.name,
      customerType: cust.customerType,
      billed,
      creditNotes,
      payments: totalPayments,
      advance,
      outstanding,
      overdue,
      lastPaymentDate: lastPayDate,
    });
  }

  return {
    rows,
    chartData: {
      primaryLabel: 'Total Billed (NPR)',
      secondaryLabel: 'Outstanding (NPR)',
      points: [...rows]
        .sort((a, b) => Number(b.billed) - Number(a.billed))
        .slice(0, 8)
        .map((r) => ({
          name: String(r.customerName).slice(0, 18),
          primary: Number(r.billed) || 0,
          secondary: Number(r.outstanding) || 0,
        })),
    },
  };
}

// F8: Cash Book (T1) — reuses Cash FinancialAccounts + posted GL lines + CashierDayClose
function runCashBook(ds: ReportDataSource, filters: ReportFilterValues): HandlerOutput {
  const { from, to } = getDateWindow(filters);
  const selectedIds = asArray(filters.cash_account_id);
  const voucherTypes = asArray(filters.voucher_type).map(norm);
  const partyQ = norm(filters.party);
  const dayCloseFilter = String(filters.day_close_status || '');

  const cashAccounts = (ds.financialAccounts || []).filter(
    (a) => a.accountType === 'cash' && (selectedIds.length === 0 || selectedIds.includes(a.id))
  );
  // Fallback to standard GL 1010 if tenant has no explicit financialAccounts seeded yet
  const targetCashAccounts =
    cashAccounts.length > 0
      ? cashAccounts
      : [
          {
            id: 'DEFAULT-CASH-1010',
            displayName: 'Main Cash Counter',
            code: 'CASH-MAIN',
            glAccountCode: '1010',
            glAccountName: 'Cash in Hand (Cashier Drawer)',
          },
        ];

  const closeMap = new Map(
    (ds.cashierDayCloses || []).map((c) => [`${c.businessDate}::${c.financialAccountId}`, c.status])
  );
  const sortedEntries = [...(ds.journalEntries || [])].sort((a, b) => (a.date || '').localeCompare(b.date || ''));

  const rows: ReportRow[] = [];
  let closingTotal = 0;

  for (const cash of targetCashAccounts) {
    let opening = 0;
    for (const je of sortedEntries) {
      const d = (je.date || '').slice(0, 10);
      if (d >= from) continue;
      for (const line of je.lines || []) {
        if (line.accountCode === cash.glAccountCode) {
          opening += (line.debit || 0) - (line.credit || 0);
        }
      }
    }
    opening = round2(opening);

    rows.push({
      _rowId: `cash-open-${cash.id}`,
      _rowType: 'opening',
      date: from,
      bsDate: toNepalBsDate(from),
      cashAccount: `${cash.displayName} (${cash.code})`,
      voucherType: 'Opening',
      docNo: 'OPENING',
      particulars: `Opening Balance — ${cash.displayName} (GL ${cash.glAccountCode})`,
      debit: 0,
      credit: 0,
      runningBalance: formatDrCr(opening, 'Dr'),
      dayCloseStatus: '—',
    });

    let running = opening;
    for (const je of sortedEntries) {
      if (!inRangeDate(je.date, from, to)) continue;
      if (voucherTypes.length > 0 && !voucherTypes.includes(norm(je.voucherType || 'Cash'))) continue;
      if (partyQ && !norm(je.narration).includes(partyQ) && !norm(je.sourceDocument).includes(partyQ)) continue;

      const d = (je.date || '').slice(0, 10);
      const closeStatus = closeMap.get(`${d}::${cash.id}`) || 'Open';
      if (dayCloseFilter) {
        const isClosed = closeStatus === 'Closed' || closeStatus === 'Locked';
        if (dayCloseFilter === 'Closed' && !isClosed) continue;
        if (dayCloseFilter === 'Open' && isClosed) continue;
      }

      for (let idx = 0; idx < (je.lines || []).length; idx++) {
        const line = je.lines[idx];
        if (line.accountCode !== cash.glAccountCode) continue;
        const dr = round2(line.debit || 0);
        const cr = round2(line.credit || 0);
        if (!inNumberRange(Math.max(dr, cr), filters.amount_range)) continue;

        running = round2(running + dr - cr);
        rows.push({
          _rowId: `${cash.id}-${je.id}-${idx}`,
          _rowType: 'data',
          date: d,
          bsDate: toNepalBsDate(d),
          cashAccount: `${cash.displayName} (${cash.code})`,
          voucherType: je.voucherType || 'Cash',
          docNo: je.sourceDocument || je.entryNumber,
          particulars: je.narration,
          debit: dr,
          credit: cr,
          runningBalance: formatDrCr(running, 'Dr'),
          dayCloseStatus: closeStatus,
        });
      }
    }

    closingTotal = round2(closingTotal + running);
    rows.push({
      _rowId: `cash-close-${cash.id}`,
      _rowType: 'closing',
      date: to,
      bsDate: toNepalBsDate(to),
      cashAccount: `${cash.displayName} (${cash.code})`,
      voucherType: 'Closing',
      docNo: 'CLOSING',
      particulars: `Closing Balance — ${cash.displayName} (GL ${cash.glAccountCode})`,
      debit: 0,
      credit: 0,
      runningBalance: formatDrCr(running, 'Dr'),
      dayCloseStatus: '—',
    });
  }

  let glSum = 0;
  for (const c of targetCashAccounts) {
    glSum += computeGlAccountBalanceAsOf(ds, c.glAccountCode, to, 'Dr');
  }
  const glTotal = round2(glSum);
  return {
    rows,
    reconciliationNote: {
      label: 'Cash Book Closing vs Linked Cash GL Ledger',
      reportAmount: closingTotal,
      controlAccountCode: targetCashAccounts.map((c) => c.glAccountCode).join(', '),
      controlAccountName: targetCashAccounts.map((c) => c.glAccountName).join(', '),
      controlAmount: glTotal,
      difference: round2(closingTotal - glTotal),
      isMatched: Math.abs(closingTotal - glTotal) <= 0.01,
    },
  };
}

// F9: Customer Advance Report (T7)
function runCustomerAdvanceReport(ds: ReportDataSource, filters: ReportFilterValues): HandlerOutput {
  const { from, to } = getDateWindow(filters);
  const accountIds = asArray(filters.financial_account_id);
  const bucketFilter = String(filters.age_bucket || '');
  const allocations = ds.paymentAllocations || [];
  const finMap = new Map((ds.financialAccounts || []).map((a) => [a.id, a]));

  const rows: ReportRow[] = [];
  for (const p of ds.manualSalesPayments || []) {
    if (p.isRefund) continue;
    if (!inRangeDate(p.date, from, to)) continue;
    if (!matchCustomerFilter(p.customerId, p.customerName, filters.customer_id, ds)) continue;
    if (accountIds.length > 0 && !accountIds.includes(p.financialAccountId || '')) continue;

    const allocated = computePaymentAllocatedTotal(allocations, p.id);
    const remaining = p.isAdvance || allocated > 0
      ? computePaymentUnallocated(p.amount, allocations, p.id)
      : 0;
    if (remaining <= 0.01) continue;
    if (!inNumberRange(remaining, filters.amount_range)) continue;

    const ageDays = Math.max(0, daysPastReference(p.date, to));
    const ageBucket = getAgeBucketLabel(ageDays);
    if (bucketFilter && ageBucket !== bucketFilter) continue;

    const acc = p.financialAccountId ? finMap.get(p.financialAccountId) : undefined;
    rows.push({
      _rowId: `cadv-${p.id}`,
      _rowType: 'data',
      customerName: p.customerName,
      receiptNumber: p.receiptNumber,
      date: (p.date || '').slice(0, 10),
      accountName: acc ? `${acc.displayName} (${acc.code})` : p.method,
      amount: round2(p.amount),
      allocated,
      remainingAdvance: remaining,
      ageDays,
      ageBucket,
    });
  }

  return { rows };
}

// F11: Vendor Advance Report (T7)
function runVendorAdvanceReport(ds: ReportDataSource, filters: ReportFilterValues): HandlerOutput {
  const { from, to } = getDateWindow(filters);
  const accountIds = asArray(filters.financial_account_id);
  const bucketFilter = String(filters.age_bucket || '');
  const allocations = ds.paymentAllocations || [];
  const finMap = new Map((ds.financialAccounts || []).map((a) => [a.id, a]));

  const rows: ReportRow[] = [];
  for (const p of ds.supplierPayments || []) {
    if (p.isRefund) continue;
    if (!inRangeDate(p.date, from, to)) continue;
    if (!matchSupplierFilter(p.supplierId, p.supplierName, filters.supplier_id, ds)) continue;
    if (accountIds.length > 0 && !accountIds.includes(p.financialAccountId || '')) continue;

    const allocated = computePaymentAllocatedTotal(allocations, p.id);
    const remaining = computePaymentUnallocated(p.amount, allocations, p.id);
    if (remaining <= 0.01) continue;
    if (!inNumberRange(remaining, filters.amount_range)) continue;

    const ageDays = Math.max(0, daysPastReference(p.date, to));
    const ageBucket = getAgeBucketLabel(ageDays);
    if (bucketFilter && ageBucket !== bucketFilter) continue;

    const acc = p.financialAccountId ? finMap.get(p.financialAccountId) : undefined;
    rows.push({
      _rowId: `vadv-${p.id}`,
      _rowType: 'data',
      supplierName: p.supplierName,
      paymentNumber: p.paymentNumber,
      date: (p.date || '').slice(0, 10),
      accountName: acc ? `${acc.displayName} (${acc.code})` : p.paymentMethod,
      amount: round2(p.amount),
      allocated,
      remainingAdvance: remaining,
      ageDays,
      ageBucket,
    });
  }

  return { rows };
}

// F12: LC Detail Ledger Balance (T1)
function runLcDetailLedger(ds: ReportDataSource, filters: ReportFilterValues): HandlerOutput {
  const { from, to } = getDateWindow(filters);
  const selectedLcs = asArray(filters.lc_number).map(norm);
  const bankQ = norm(filters.issuing_bank);
  const supQ = norm(filters.supplier_name);
  const statusFilter = String(filters.lc_status || '');
  const currFilter = String(filters.currency || '');

  const lcs = (ds.lettersOfCredit || []).filter((lc) => {
    if (selectedLcs.length > 0 && !selectedLcs.includes(norm(lc.lcNumber)) && !selectedLcs.includes(norm(lc.id))) return false;
    if (bankQ && !norm(lc.issuingBank).includes(bankQ)) return false;
    if (supQ && !norm(lc.supplierName).includes(supQ)) return false;
    if (currFilter && lc.currency !== currFilter) return false;
    if (statusFilter) {
      const isSettled = lc.status === 'Cleared' || lc.status === 'Closed';
      if (statusFilter === 'Open' && isSettled) return false;
      if (statusFilter === 'Settled' && !isSettled) return false;
    }
    return true;
  });

  const rows: ReportRow[] = [];
  for (const lc of lcs) {
    const events: Array<{ date: string; eventType: string; docNo: string; particulars: string; debit: number; credit: number }> = [
      {
        date: (lc.openDate || from).slice(0, 10),
        eventType: 'LC Opening',
        docNo: lc.lcNumber,
        particulars: `LC Opened (${lc.currency} ${Number(lc.foreignAmount || 0).toLocaleString()} @ ${Number(lc.exchangeRate || 1)}) — ${lc.issuingBank} / ${lc.supplierName}`,
        debit: round2(Number(lc.nprEquivalent || 0)),
        credit: 0,
      },
    ];

    for (const ic of (ds.importCostings || []).filter((c) => norm(c.lcNumber) === norm(lc.lcNumber))) {
      const charges = round2(
        (ic.freightAndInsuranceNpr || 0) +
          (ic.customsDutyNpr || 0) +
          (ic.exciseAndHandlingNpr || 0) +
          (ic.clearingChargesNpr || 0) +
          (ic.vatAtCustomsNpr || 0)
      );
      events.push({
        date: (ic.date || lc.openDate).slice(0, 10),
        eventType: 'Import Costing / Charges',
        docNo: ic.referenceNumber,
        particulars: `Freight, Customs, Clearing & VAT on ${lc.lcNumber} (${ic.totalQuantity} units)`,
        debit: charges,
        credit: 0,
      });
    }

    for (const je of ds.journalEntries || []) {
      if (norm(je.sourceDocument).includes(norm(lc.lcNumber)) || norm(je.narration).includes(norm(lc.lcNumber))) {
        events.push({
          date: (je.date || '').slice(0, 10),
          eventType: je.voucherType || 'GL Settlement',
          docNo: je.entryNumber,
          particulars: je.narration,
          debit: 0,
          credit: round2(je.totalAmount),
        });
      }
    }

    events.sort((a, b) => a.date.localeCompare(b.date));
    let open = 0;
    for (const ev of events) {
      if (ev.date < from) open = round2(open + ev.debit - ev.credit);
    }

    rows.push({
      _rowId: `lc-open-${lc.id}`,
      _rowType: 'opening',
      date: from,
      lcNumber: lc.lcNumber,
      eventType: 'Opening',
      docNo: 'OPENING',
      particulars: `Opening LC Balance — ${lc.lcNumber} (${lc.supplierName})`,
      debit: 0,
      credit: 0,
      runningBalance: formatDrCr(open, 'Dr'),
    });

    let running = open;
    events.forEach((ev, idx) => {
      if (!inRangeDate(ev.date, from, to)) return;
      running = round2(running + ev.debit - ev.credit);
      rows.push({
        _rowId: `lc-${lc.id}-${idx}`,
        _rowType: 'data',
        date: ev.date,
        lcNumber: lc.lcNumber,
        eventType: ev.eventType,
        docNo: ev.docNo,
        particulars: ev.particulars,
        debit: ev.debit,
        credit: ev.credit,
        runningBalance: formatDrCr(running, 'Dr'),
      });
    });

    rows.push({
      _rowId: `lc-close-${lc.id}`,
      _rowType: 'closing',
      date: to,
      lcNumber: lc.lcNumber,
      eventType: 'Closing',
      docNo: 'CLOSING',
      particulars: `Closing LC Balance — ${lc.lcNumber} (${lc.status})`,
      debit: 0,
      credit: 0,
      runningBalance: formatDrCr(running, 'Dr'),
    });
  }

  return { rows };
}

// F13: LC Trial Balance (T2)
function runLcTrialBalance(ds: ReportDataSource, filters: ReportFilterValues): HandlerOutput {
  const { from, to } = getDateWindow(filters);
  const selectedLcs = asArray(filters.lc_number).map(norm);
  const bankQ = norm(filters.issuing_bank);
  const supQ = norm(filters.supplier_name);
  const statusFilter = String(filters.lc_status || '');
  const nonZeroOnly = Boolean(filters.non_zero_only);

  const rows: ReportRow[] = [];
  for (const lc of ds.lettersOfCredit || []) {
    if (selectedLcs.length > 0 && !selectedLcs.includes(norm(lc.lcNumber)) && !selectedLcs.includes(norm(lc.id))) continue;
    if (bankQ && !norm(lc.issuingBank).includes(bankQ)) continue;
    if (supQ && !norm(lc.supplierName).includes(supQ)) continue;
    const isSettled = lc.status === 'Cleared' || lc.status === 'Closed';
    if (statusFilter === 'Open' && isSettled) continue;
    if (statusFilter === 'Settled' && !isSettled) continue;

    const openDate = (lc.openDate || '').slice(0, 10);
    let opening = openDate < from ? round2(lc.nprEquivalent) : 0;
    let pDr = inRangeDate(openDate, from, to) ? round2(lc.nprEquivalent) : 0;
    let pCr = 0;

    for (const ic of (ds.importCostings || []).filter((c) => norm(c.lcNumber) === norm(lc.lcNumber))) {
      const charges = round2(
        (ic.freightAndInsuranceNpr || 0) +
          (ic.customsDutyNpr || 0) +
          (ic.exciseAndHandlingNpr || 0) +
          (ic.clearingChargesNpr || 0) +
          (ic.vatAtCustomsNpr || 0)
      );
      if ((ic.date || '').slice(0, 10) < from) opening = round2(opening + charges);
      else if (inRangeDate(ic.date, from, to)) pDr = round2(pDr + charges);
    }

    for (const je of ds.journalEntries || []) {
      if (norm(je.sourceDocument).includes(norm(lc.lcNumber)) || norm(je.narration).includes(norm(lc.lcNumber))) {
        if ((je.date || '').slice(0, 10) < from) opening = round2(opening - je.totalAmount);
        else if (inRangeDate(je.date, from, to)) pCr = round2(pCr + je.totalAmount);
      }
    }

    const closing = round2(opening + pDr - pCr);
    if (nonZeroOnly && Math.abs(closing) < 0.01) continue;

    rows.push({
      _rowId: lc.id,
      _rowType: 'data',
      lcNumber: lc.lcNumber,
      supplierName: lc.supplierName,
      issuingBank: lc.issuingBank,
      currency: lc.currency,
      status: lc.status,
      openingBalance: opening,
      periodDebit: pDr,
      periodCredit: pCr,
      closingBalance: formatDrCr(closing, 'Dr'),
    });
  }

  return { rows };
}

export const FINANCE_HANDLERS: Record<string, (ds: ReportDataSource, filters: ReportFilterValues) => HandlerOutput> = {
  'finance.detailed_ledger_balance': runDetailedLedgerBalance,
  'finance.customer_payment_list': runCustomerPaymentList,
  'finance.account_schedule': runAccountSchedule,
  'finance.trial_balance_plus_all': runTrialBalancePlusAll,
  'finance.bank_detail_ledger': runBankDetailLedger,
  'finance.bank_ledger_summary': runBankLedgerSummary,
  'finance.customer_finance_report': runCustomerFinanceReport,
  'finance.cash_book': runCashBook,
  'finance.customer_advance_report': runCustomerAdvanceReport,
  'finance.vendor_advance_report': runVendorAdvanceReport,
  'finance.lc_detail_ledger': runLcDetailLedger,
  'finance.lc_trial_balance': runLcTrialBalance,
};
