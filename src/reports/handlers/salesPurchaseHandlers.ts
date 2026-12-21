import { isPurchaseOrderItcEligible, round2, toNepalBsDate } from '../../utils/accountingEngine.ts';
import { computePaymentUnallocated } from '../../utils/allocationEngine.ts';
import type { ReportDataSource, ReportFilterValues, ReportRow } from '../types.ts';
import type { HandlerOutput } from './financeHandlers.ts';
import {
  asArray,
  bucketizeOverdueAmount,
  computeGlAccountBalanceAsOf,
  computeGlAccountPeriodMovement,
  daysPastReference,
  formatDrCr,
  getDateWindow,
  getUnifiedCustomerInvoices,
  inNumberRange,
  inRangeDate,
  matchCustomerFilter,
  matchSupplierFilter,
  norm,
} from './helpers.ts';

// S1: Spare Parts Daily Sales (T7, grouped by day)
function runSparePartsDailySales(ds: ReportDataSource, filters: ReportFilterValues): HandlerOutput {
  const { from, to } = getDateWindow(filters);
  const itemIds = asArray(filters.item_id);
  const catQ = norm(filters.part_category);
  const salesTypeFilter = String(filters.sales_type || '');
  const payStatuses = asArray(filters.payment_status);
  const invQ = norm(filters.invoice_no);
  const partByName = new Map((ds.parts || []).map((p) => [norm(p.name), p]));
  const partById = new Map((ds.parts || []).map((p) => [p.id, p]));

  const rows: ReportRow[] = [];
  for (const doc of getUnifiedCustomerInvoices(ds)) {
    if (doc.isCreditNote) continue;
    if (!inRangeDate(doc.date, from, to)) continue;
    if (!matchCustomerFilter(doc.customerId, doc.customerName, filters.customer_id, ds)) continue;
    if (payStatuses.length > 0 && !payStatuses.includes(doc.paymentStatus)) continue;
    if (invQ && !norm(doc.billNo).includes(invQ)) continue;

    const isCounter =
      doc.billNo.startsWith('OTC-') ||
      Boolean(doc.rawIrd?.salesOrderId) ||
      doc.rawManual?.sourceType === 'OTC Parts Sale';
    const salesType = isCounter ? 'Counter' : 'Workshop';
    if (salesTypeFilter && salesType !== salesTypeFilter) continue;

    for (let idx = 0; idx < doc.items.length; idx++) {
      const it = doc.items[idx];
      if (it.itemType !== 'Part') continue;
      const matchedPart =
        partByName.get(norm(it.description)) ||
        (ds.parts || []).find((p) => norm(it.description).includes(norm(p.partNumber)) || norm(it.description).includes(norm(p.name)));
      if (itemIds.length > 0 && (!matchedPart || !itemIds.includes(matchedPart.id))) continue;
      const category = matchedPart?.category || 'Spare Parts';
      if (catQ && !norm(category).includes(catQ)) continue;

      rows.push({
        _rowId: `sp-sale-${doc.docId}-${idx}`,
        _rowType: 'data',
        date: doc.date,
        invoiceNumber: doc.billNo,
        customerName: doc.customerName,
        salesType,
        partNumber: matchedPart?.partNumber || matchedPart?.sku || 'PART',
        description: it.description,
        category,
        quantity: Number(it.quantity) || 1,
        rate: round2(it.unitPrice),
        discount: 0,
        vatAmount: round2(it.vatAmount),
        totalAmount: round2(it.totalAmount),
      });
    }
  }

  // Also include un-invoiced dispatched OTC PartsSalesOrders so counter sales are complete
  const invoicedOrderIds = new Set((ds.invoices || []).map((i) => i.salesOrderId).filter(Boolean));
  for (const so of ds.partsSalesOrders || []) {
    if (so.invoiceId || invoicedOrderIds.has(so.id)) continue;
    if (!inRangeDate(so.date, from, to)) continue;
    if (salesTypeFilter && salesTypeFilter !== 'Counter') continue;
    if (!matchCustomerFilter(so.customerId, so.customerName, filters.customer_id, ds)) continue;
    if (invQ && !norm(so.orderNumber).includes(invQ)) continue;
    const pStatus = so.paymentStatus || 'Unpaid';
    if (payStatuses.length > 0 && !payStatuses.includes(pStatus)) continue;

    for (let idx = 0; idx < (so.items || []).length; idx++) {
      const it = so.items[idx];
      const matchedPart = partById.get(it.partId);
      if (itemIds.length > 0 && !itemIds.includes(it.partId)) continue;
      const category = matchedPart?.category || 'Spare Parts';
      if (catQ && !norm(category).includes(catQ)) continue;

      const taxable = round2(it.quantity * it.unitPrice - (it.discount || 0));
      const vat = round2(taxable * ((it.vatRate || 13) / 100));
      rows.push({
        _rowId: `sp-so-${so.id}-${idx}`,
        _rowType: 'data',
        date: (so.date || '').slice(0, 10),
        invoiceNumber: so.orderNumber,
        customerName: so.customerName,
        salesType: 'Counter',
        partNumber: it.sku || matchedPart?.partNumber || 'PART',
        description: it.partName,
        category,
        quantity: it.quantity,
        rate: round2(it.unitPrice),
        discount: round2(it.discount || 0),
        vatAmount: vat,
        totalAmount: round2(taxable + vat),
      });
    }
  }

  rows.sort((a, b) => String(a.date).localeCompare(String(b.date)));
  return { rows };
}

// S2: Vehicle Contact Details (T7) — Contact columns permission-gated via reports.view_contact_details
function runVehicleContactDetails(ds: ReportDataSource, filters: ReportFilterValues): HandlerOutput {
  const { from, to } = getDateWindow(filters);
  const ownerQ = norm(filters.owner_query);
  const vinQ = norm(filters.vin_or_reg);
  const modelQ = norm(filters.model);
  const distQ = norm(filters.district);

  const rows: ReportRow[] = [];
  for (const cust of ds.customers || []) {
    const visitDate = (cust.lastVisit || cust.createdAt || '').slice(0, 10);
    if (visitDate && !inRangeDate(visitDate, from, to)) continue;
    if (ownerQ && !norm(cust.name).includes(ownerQ) && !norm(cust.phone).includes(ownerQ)) continue;
    if (distQ && !norm(cust.district).includes(distQ) && !norm(cust.address).includes(distQ)) continue;

    for (const v of cust.vehicles || []) {
      const vin = v.vinNumber || v.chassisNumber || '—';
      if (vinQ && !norm(vin).includes(vinQ) && !norm(v.registrationNumber).includes(vinQ)) continue;
      if (modelQ && !norm(v.model).includes(modelQ) && !norm(v.make || v.brand).includes(modelQ)) continue;

      rows.push({
        _rowId: `${cust.id}-${v.id}`,
        _rowType: 'data',
        customerId: cust.id,
        ownerName: cust.name,
        phone: cust.phone || '—',
        email: cust.email || '—',
        address: cust.address || '—',
        district: cust.district || '—',
        vin,
        registrationNumber: v.registrationNumber,
        make: v.make || v.brand || '—',
        model: v.model,
        variant: v.variant || '—',
        color: v.color || '—',
        lastVisit: visitDate || '—',
      });
    }
  }

  return { rows };
}

// S3: Customer - Detail Ledger Bal. (T1)
function runCustomerDetailLedger(ds: ReportDataSource, filters: ReportFilterValues): HandlerOutput {
  const { from, to } = getDateWindow(filters);
  const docTypeFilter = asArray(filters.doc_type);
  const refQ = norm(filters.reference_no);
  const selectedIds = asArray(filters.customer_id);
  const targetCustomers = (ds.customers || []).filter((c) => selectedIds.includes(c.id));
  const allDocs = getUnifiedCustomerInvoices(ds);

  const rows: ReportRow[] = [];
  for (const cust of targetCustomers) {
    type LedgerEvent = {
      date: string;
      docType: string;
      docNo: string;
      particulars: string;
      debit: number;
      credit: number;
      cbmsStatus: string;
    };
    const events: LedgerEvent[] = [];

    for (const d of allDocs) {
      if (!((d.customerId && d.customerId === cust.id) || norm(d.customerName) === norm(cust.name))) continue;
      if (d.isCreditNote) {
        events.push({
          date: d.date,
          docType: 'Credit Note',
          docNo: d.billNo,
          particulars: `Credit Note vs ${d.rawIrd?.originalInvoiceNumber || 'Invoice'}`,
          debit: 0,
          credit: round2(Math.abs(d.netTotal)),
          cbmsStatus: d.cbmsStatus,
        });
      } else {
        events.push({
          date: d.date,
          docType: 'Invoice',
          docNo: d.billNo,
          particulars: `${d.docType} (${d.vehicleReg || 'Sales'})`,
          debit: round2(d.netTotal),
          credit: 0,
          cbmsStatus: d.cbmsStatus,
        });
        for (const p of d.rawIrd?.payments || []) {
          if (p.amount > 0) {
            events.push({
              date: (p.date || d.date).slice(0, 10),
              docType: 'Payment',
              docNo: p.referenceNumber || `RCPT-${d.billNo}`,
              particulars: `Payment via ${p.method}`,
              debit: 0,
              credit: round2(p.amount),
              cbmsStatus: 'Not Applicable',
            });
          }
        }
      }
    }

    for (const ret of ds.manualSalesReturns || []) {
      if (norm(ret.customerName) !== norm(cust.name)) continue;
      events.push({
        date: (ret.date || '').slice(0, 10),
        docType: 'Credit Note',
        docNo: ret.creditNoteNumber || ret.returnNumber,
        particulars: `Sales Return: ${ret.reason}`,
        debit: 0,
        credit: round2(ret.totalAdjustment),
        cbmsStatus: 'Not Applicable',
      });
    }

    for (const p of ds.manualSalesPayments || []) {
      if (!((p.customerId && p.customerId === cust.id) || norm(p.customerName) === norm(cust.name))) continue;
      events.push({
        date: (p.date || '').slice(0, 10),
        docType: 'Payment',
        docNo: p.receiptNumber,
        particulars: p.isRefund ? `Customer Refund (${p.method})` : `Receipt via ${p.method}`,
        debit: p.isRefund ? round2(p.amount) : 0,
        credit: p.isRefund ? 0 : round2(p.amount),
        cbmsStatus: 'Not Applicable',
      });
    }

    events.sort((a, b) => a.date.localeCompare(b.date));
    let opening = 0;
    for (const ev of events) {
      if (ev.date < from) opening = round2(opening + ev.debit - ev.credit);
    }

    rows.push({
      _rowId: `cust-open-${cust.id}`,
      _rowType: 'opening',
      date: from,
      bsDate: toNepalBsDate(from),
      customerName: cust.name,
      docType: 'Opening',
      docNo: 'OPENING',
      particulars: `Opening Balance — ${cust.name}`,
      debit: 0,
      credit: 0,
      runningBalance: formatDrCr(opening, 'Dr'),
      cbmsStatus: 'Not Applicable',
    });

    let running = opening;
    events.forEach((ev, idx) => {
      if (!inRangeDate(ev.date, from, to)) return;
      if (docTypeFilter.length > 0 && !docTypeFilter.includes(ev.docType)) return;
      if (refQ && !norm(ev.docNo).includes(refQ) && !norm(ev.particulars).includes(refQ)) return;
      running = round2(running + ev.debit - ev.credit);
      rows.push({
        _rowId: `cust-${cust.id}-${idx}`,
        _rowType: 'data',
        date: ev.date,
        bsDate: toNepalBsDate(ev.date),
        customerName: cust.name,
        docType: ev.docType,
        docNo: ev.docNo,
        particulars: ev.particulars,
        debit: ev.debit,
        credit: ev.credit,
        runningBalance: formatDrCr(running, 'Dr'),
        cbmsStatus: ev.cbmsStatus,
      });
    });

    rows.push({
      _rowId: `cust-close-${cust.id}`,
      _rowType: 'closing',
      date: to,
      bsDate: toNepalBsDate(to),
      customerName: cust.name,
      docType: 'Closing',
      docNo: 'CLOSING',
      particulars: `Closing Balance — ${cust.name}`,
      debit: 0,
      credit: 0,
      runningBalance: formatDrCr(running, 'Dr'),
      cbmsStatus: 'Not Applicable',
    });
  }

  return { rows };
}

// S4: Aged Accounts Receivable (T3)
function runAgedReceivable(ds: ReportDataSource, filters: ReportFilterValues): HandlerOutput {
  const { asOf } = getDateWindow(filters);
  const ageBasis = String(filters.age_basis || 'due_date');
  const bucketSetup = String(filters.bucket_setup || 'standard');
  const overdueOnly = Boolean(filters.overdue_only);
  const includeAdvances = filters.include_advances !== false;

  const docs = getUnifiedCustomerInvoices(ds).filter((d) => !d.isCreditNote && d.date <= asOf && d.outstanding > 0.01);
  const allocations = ds.paymentAllocations || [];
  const byCustomer = new Map<
    string,
    {
      customerName: string;
      currentBucket: number;
      b1: number;
      b2: number;
      b3: number;
      b4: number;
      b5: number;
      unallocatedAdvance: number;
    }
  >();

  for (const d of docs) {
    if (!matchCustomerFilter(d.customerId, d.customerName, filters.customer_id, ds)) continue;
    const refDate = ageBasis === 'doc_date' ? d.date : d.dueDate;
    const daysPast = daysPastReference(refDate, asOf);
    if (overdueOnly && daysPast <= 0) continue;

    const b = bucketizeOverdueAmount(daysPast, d.outstanding, bucketSetup);
    const key = norm(d.customerName);
    const existing = byCustomer.get(key) || {
      customerName: d.customerName,
      currentBucket: 0,
      b1: 0,
      b2: 0,
      b3: 0,
      b4: 0,
      b5: 0,
      unallocatedAdvance: 0,
    };
    existing.currentBucket = round2(existing.currentBucket + b.currentBucket);
    existing.b1 = round2(existing.b1 + b.b1);
    existing.b2 = round2(existing.b2 + b.b2);
    existing.b3 = round2(existing.b3 + b.b3);
    existing.b4 = round2(existing.b4 + b.b4);
    existing.b5 = round2(existing.b5 + b.b5);
    byCustomer.set(key, existing);
  }

  if (includeAdvances) {
    for (const p of ds.manualSalesPayments || []) {
      if (p.isRefund || (p.date || '').slice(0, 10) > asOf) continue;
      if (!matchCustomerFilter(p.customerId, p.customerName, filters.customer_id, ds)) continue;
      const unalloc = p.isAdvance ? computePaymentUnallocated(p.amount, allocations, p.id) : 0;
      if (unalloc <= 0.01) continue;
      const key = norm(p.customerName);
      const existing = byCustomer.get(key) || {
        customerName: p.customerName,
        currentBucket: 0,
        b1: 0,
        b2: 0,
        b3: 0,
        b4: 0,
        b5: 0,
        unallocatedAdvance: 0,
      };
      existing.unallocatedAdvance = round2(existing.unallocatedAdvance + unalloc);
      byCustomer.set(key, existing);
    }
  }

  const rows: ReportRow[] = [];
  let grandReceivable = 0;
  for (const [k, v] of byCustomer.entries()) {
    const grossAr = round2(v.currentBucket + v.b1 + v.b2 + v.b3 + v.b4 + v.b5);
    const netAr = round2(grossAr - v.unallocatedAdvance);
    grandReceivable = round2(grandReceivable + netAr);
    rows.push({
      _rowId: `ar-${k}`,
      _rowType: 'data',
      ...v,
      totalOutstanding: netAr,
    });
  }

  const arControl = computeGlAccountBalanceAsOf(ds, '1100', asOf, 'Dr');
  return {
    rows,
    reconciliationNote: {
      label: 'Aged Accounts Receivable vs GL 1100 Control Account',
      reportAmount: grandReceivable,
      controlAccountCode: '1100',
      controlAccountName: 'Accounts Receivable - Trade Debtors',
      controlAmount: arControl,
      difference: round2(grandReceivable - arControl),
      isMatched: Math.abs(grandReceivable - arControl) <= 0.05,
    },
  };
}

// S5: Customer Ledger Summary (T2)
function runCustomerLedgerSummary(ds: ReportDataSource, filters: ReportFilterValues): HandlerOutput {
  const { from, to } = getDateWindow(filters);
  const groups = asArray(filters.customer_group);
  const nonZeroOnly = Boolean(filters.non_zero_only);
  const balanceSign = String(filters.balance_sign || '');
  const allDocs = getUnifiedCustomerInvoices(ds);

  const rows: ReportRow[] = [];
  let sumClosingNet = 0;

  for (const cust of ds.customers || []) {
    if (!matchCustomerFilter(cust.id, cust.name, filters.customer_id, ds)) continue;
    if (groups.length > 0 && !groups.includes(cust.customerType)) continue;

    let open = 0;
    let sales = 0;
    let creditNotes = 0;
    let receipts = 0;

    const receiptInvIds = new Set(
      (ds.manualSalesPayments || [])
        .filter((p) => (p.customerId && p.customerId === cust.id) || norm(p.customerName) === norm(cust.name))
        .flatMap((p) => [p.invoiceId, p.manualInvoiceId].filter(Boolean) as string[])
    );

    for (const d of allDocs) {
      if (!((d.customerId && d.customerId === cust.id) || norm(d.customerName) === norm(cust.name))) continue;
      if (d.date > to) continue;
      if (d.isCreditNote) {
        const amt = round2(Math.abs(d.netTotal));
        if (d.date < from) open = round2(open - amt);
        else creditNotes = round2(creditNotes + amt);
      } else {
        if (d.date < from) open = round2(open + d.netTotal);
        else sales = round2(sales + d.netTotal);
        if (d.source === 'ird_invoice' && !receiptInvIds.has(d.docId)) {
          const embedded = d.rawIrd?.payments || [];
          if (embedded.length > 0) {
            for (const ep of embedded) {
              const epDate = (ep.date || d.date).slice(0, 10);
              if (epDate > to) continue;
              if (epDate < from) open = round2(open - ep.amount);
              else receipts = round2(receipts + ep.amount);
            }
          } else if (d.paidAmount > 0) {
            if (d.date < from) open = round2(open - d.paidAmount);
            else receipts = round2(receipts + d.paidAmount);
          }
        }
      }
    }

    for (const ret of ds.manualSalesReturns || []) {
      if (norm(ret.customerName) !== norm(cust.name)) continue;
      const d = (ret.date || '').slice(0, 10);
      if (d > to) continue;
      if (d < from) open = round2(open - ret.totalAdjustment);
      else creditNotes = round2(creditNotes + ret.totalAdjustment);
    }

    for (const p of ds.manualSalesPayments || []) {
      if (!((p.customerId && p.customerId === cust.id) || norm(p.customerName) === norm(cust.name))) continue;
      const d = (p.date || '').slice(0, 10);
      if (d > to) continue;
      const amt = p.isRefund ? -p.amount : p.amount;
      if (d < from) open = round2(open - amt);
      else receipts = round2(receipts + amt);
    }

    const closing = round2(open + sales - creditNotes - receipts);
    if (nonZeroOnly && Math.abs(closing) < 0.01) continue;
    if (balanceSign === 'Dr' && closing <= 0.01) continue;
    if (balanceSign === 'Cr' && closing >= -0.01) continue;

    sumClosingNet = round2(sumClosingNet + closing);
    rows.push({
      _rowId: `cls-${cust.id}`,
      _rowType: 'data',
      customerName: cust.name,
      customerType: cust.customerType,
      openingBalance: formatDrCr(open, 'Dr'),
      sales,
      creditNotes,
      receipts,
      closingBalance: formatDrCr(closing, 'Dr'),
    });
  }

  const arControl = computeGlAccountBalanceAsOf(ds, '1100', to, 'Dr');
  return {
    rows,
    reconciliationNote: {
      label: 'Customer Ledger Summary Closing vs GL 1100 Control Account',
      reportAmount: sumClosingNet,
      controlAccountCode: '1100',
      controlAccountName: 'Accounts Receivable - Trade Debtors',
      controlAmount: arControl,
      difference: round2(sumClosingNet - arControl),
      isMatched: Math.abs(sumClosingNet - arControl) <= 0.05,
    },
  };
}

// S7: Sales VAT Book (T4) — Statutory Nepal IRD Schedule 13
function runSalesVatBook(ds: ReportDataSource, filters: ReportFilterValues): HandlerOutput {
  const { from, to } = getDateWindow(filters);
  const panQ = norm(filters.buyer_pan);
  const invQ = norm(filters.invoice_no);
  const vatCat = String(filters.vat_category || '');
  const includeCn = filters.include_credit_notes !== false;
  const cbmsStatuses = asArray(filters.cbms_status);

  const rows: ReportRow[] = [];
  let totalVat = 0;

  for (const d of getUnifiedCustomerInvoices(ds)) {
    if (!inRangeDate(d.date, from, to)) continue;
    if (!includeCn && d.isCreditNote) continue;
    if (!matchCustomerFilter(d.customerId, d.customerName, filters.customer_id, ds)) continue;
    if (panQ && !norm(d.customerPan).includes(panQ)) continue;
    if (invQ && !norm(d.billNo).includes(invQ)) continue;
    if (ds.isIrdMode && cbmsStatuses.length > 0 && !cbmsStatuses.includes(d.cbmsStatus)) continue;

    if (vatCat === 'taxable' && Math.abs(d.taxableAmount) < 0.01) continue;
    if (vatCat === 'non_taxable' && Math.abs(d.nonTaxable) < 0.01) continue;
    if (vatCat === 'export') continue; // No export sales flag in workshop DMS

    totalVat = round2(totalVat + d.vatAmount);
    rows.push({
      _rowId: `svat-${d.docId}`,
      _rowType: 'data',
      bsDate: toNepalBsDate(d.date),
      date: d.date,
      invoiceNumber: d.billNo,
      buyerName: d.customerName,
      buyerPan: d.customerPan || 'Consumer',
      description: d.items.map((i) => i.description).slice(0, 2).join('; ') || d.docType,
      totalSales: round2(d.netTotal),
      nonTaxable: round2(d.nonTaxable),
      exportSales: 0,
      taxableAmount: round2(d.taxableAmount),
      vatAmount: round2(d.vatAmount),
      cbmsStatus: d.cbmsStatus,
    });
  }

  if (includeCn) {
    for (const ret of ds.manualSalesReturns || []) {
      const d = (ret.date || '').slice(0, 10);
      if (!inRangeDate(d, from, to)) continue;
      if (!matchCustomerFilter(undefined, ret.customerName, filters.customer_id, ds)) continue;
      if (invQ && !norm(ret.creditNoteNumber).includes(invQ)) continue;
      const vat = -round2(ret.vatAdjustment);
      totalVat = round2(totalVat + vat);
      rows.push({
        _rowId: `svat-mret-${ret.id}`,
        _rowType: 'data',
        bsDate: toNepalBsDate(d),
        date: d,
        invoiceNumber: ret.creditNoteNumber || ret.returnNumber,
        buyerName: ret.customerName,
        buyerPan: 'Consumer',
        description: `Sales Return: ${ret.reason}`,
        totalSales: -round2(ret.totalAdjustment),
        nonTaxable: 0,
        exportSales: 0,
        taxableAmount: -round2(ret.subtotalAdjustment),
        vatAmount: vat,
        cbmsStatus: 'Not Applicable',
      });
    }
  }

  rows.sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const glVatOutput = computeGlAccountPeriodMovement(ds, '2020', from, to, 'Cr');
  return {
    rows,
    reconciliationNote: {
      label: 'Sales VAT Book vs GL 2020 Output VAT Period Movement',
      reportAmount: totalVat,
      controlAccountCode: '2020',
      controlAccountName: 'Nepal IRD VAT Output Payable (13%)',
      controlAmount: glVatOutput,
      difference: round2(totalVat - glVatOutput),
      isMatched: Math.abs(totalVat - glVatOutput) <= 0.05,
    },
  };
}

// S8: Materialized View (T7, wide flattened sales lines)
function runMaterializedView(ds: ReportDataSource, filters: ReportFilterValues): HandlerOutput {
  const { from, to } = getDateWindow(filters);
  const itemQ = norm(filters.item_text);
  const salesTypeFilter = String(filters.sales_type || '');
  const payStatuses = asArray(filters.payment_status);
  const cbmsStatuses = asArray(filters.cbms_status);

  const rows: ReportRow[] = [];
  for (const d of getUnifiedCustomerInvoices(ds)) {
    if (!inRangeDate(d.date, from, to)) continue;
    if (!matchCustomerFilter(d.customerId, d.customerName, filters.customer_id, ds)) continue;
    if (payStatuses.length > 0 && !payStatuses.includes(d.paymentStatus)) continue;
    if (ds.isIrdMode && cbmsStatuses.length > 0 && !cbmsStatuses.includes(d.cbmsStatus)) continue;

    const sType = d.isCreditNote
      ? 'Credit Note'
      : d.source === 'manual_invoice'
        ? 'Manual'
        : d.billNo.startsWith('OTC-') || d.rawIrd?.salesOrderId
          ? 'Counter'
          : 'Workshop';
    if (salesTypeFilter && sType !== salesTypeFilter) continue;

    const items = d.items.length > 0 ? d.items : [
      {
        id: `${d.docId}-0`,
        itemType: 'Service' as const,
        description: d.docType,
        quantity: 1,
        unitPrice: d.taxableAmount,
        taxableAmount: d.taxableAmount,
        vatRate: 13,
        vatAmount: d.vatAmount,
        totalAmount: d.netTotal,
      },
    ];

    items.forEach((it, idx) => {
      if (itemQ && !norm(it.description).includes(itemQ)) return;
      const rawIrd = d.rawIrd;
      const printCount = Math.max(0, Number(rawIrd?.printCount || 0));
      const isPrinted = Boolean(rawIrd?.isPrinted || printCount > 0);
      const isActive = !(rawIrd?.isCancelled || rawIrd?.status === 'Voided' || rawIrd?.documentStatus === 'Voided');
      const synced = d.cbmsStatus === 'Synced';
      rows.push({
        _rowId: `mv-${d.docId}-${idx}`,
        _rowType: 'data',
        fiscalYear: rawIrd?.fiscalYear || ds.profile.fiscalYear || '2083/84',
        date: d.date,
        bsDate: rawIrd?.bsDate || toNepalBsDate(d.date),
        invoiceNumber: d.billNo,
        salesType: sType,
        customerName: d.customerName,
        customerPan: d.customerPan || 'Consumer',
        vehicleReg: d.vehicleReg || '—',
        itemType: it.itemType || 'Service',
        itemDescription: it.description,
        quantity: Number(it.quantity) || 1,
        unitPrice: round2(it.unitPrice),
        discount: idx === 0 ? round2(d.discount) : 0,
        taxableAmount: round2(it.taxableAmount),
        vatAmount: round2(it.vatAmount),
        lineTotal: round2(it.totalAmount),
        syncWithIrd: ds.isIrdMode ? (synced ? 'Yes' : 'No') : 'N/A',
        isPrinted: isPrinted ? 'Yes' : 'No',
        printCount,
        isActive: isActive ? 'Yes' : 'No',
        printedTime: rawIrd?.printedTime ? rawIrd.printedTime.replace('T', ' ').slice(0, 19) : '—',
        enteredBy: rawIrd?.enteredBy || rawIrd?.lockedBy || 'Billing Desk',
        printedBy: rawIrd?.printedBy || '—',
        isRealtime: ds.isIrdMode ? (rawIrd?.isRealtimeSynced === false ? 'No' : synced ? 'Yes' : 'Queued') : 'N/A',
        paymentStatus: d.paymentStatus,
        cbmsStatus: d.cbmsStatus,
      });
    });
  }

  return { rows };
}

// S9: Bill Summary (T7)
function runBillSummary(ds: ReportDataSource, filters: ReportFilterValues): HandlerOutput {
  const { from, to } = getDateWindow(filters);
  const billQ = norm(filters.bill_no);
  const payStatuses = asArray(filters.payment_status);
  const cbmsStatuses = asArray(filters.cbms_status);
  const salesTypeFilter = String(filters.sales_type || '');

  const rows: ReportRow[] = [];
  for (const d of getUnifiedCustomerInvoices(ds)) {
    if (!inRangeDate(d.date, from, to)) continue;
    if (!matchCustomerFilter(d.customerId, d.customerName, filters.customer_id, ds)) continue;
    if (billQ && !norm(d.billNo).includes(billQ)) continue;
    if (payStatuses.length > 0 && !payStatuses.includes(d.paymentStatus)) continue;
    if (ds.isIrdMode && cbmsStatuses.length > 0 && !cbmsStatuses.includes(d.cbmsStatus)) continue;
    if (salesTypeFilter && d.docType !== salesTypeFilter) continue;
    if (!inNumberRange(d.netTotal, filters.amount_range)) continue;

    rows.push({
      _rowId: `bs-${d.docId}`,
      _rowType: 'data',
      docId: d.docId,
      date: d.date,
      bsDate: toNepalBsDate(d.date),
      billNo: d.billNo,
      salesType: d.docType,
      customerName: d.customerName,
      grossAmount: round2(d.grossAmount),
      discount: round2(d.discount),
      taxableAmount: round2(d.taxableAmount),
      vatAmount: round2(d.vatAmount),
      netTotal: round2(d.netTotal),
      paidAmount: round2(d.paidAmount),
      outstanding: round2(d.outstanding),
      paymentStatus: d.paymentStatus,
      cbmsStatus: d.cbmsStatus,
    });
  }

  return { rows };
}

// S13: Sales Report (T8) — grouped analysis net of credit notes, reconciled to Sales Revenue GL
function runSalesReport(ds: ReportDataSource, filters: ReportFilterValues): HandlerOutput {
  const { from, to } = getDateWindow(filters);
  const groupBy = String(filters.group_by || 'customer');
  const includeCn = filters.include_credit_notes !== false;
  const cbmsStatuses = asArray(filters.cbms_status);
  const partByName = new Map((ds.parts || []).map((p) => [norm(p.name), p]));

  type Bucket = {
    groupLabel: string;
    docIds: Set<string>;
    quantity: number;
    netSales: number;
    discount: number;
    vatAmount: number;
    totalAmount: number;
    costAmount: number;
  };
  const buckets = new Map<string, Bucket>();
  const addTo = (label: string, docId: string, qty: number, net: number, disc: number, vat: number, tot: number, cost: number) => {
    const b = buckets.get(label) || {
      groupLabel: label,
      docIds: new Set<string>(),
      quantity: 0,
      netSales: 0,
      discount: 0,
      vatAmount: 0,
      totalAmount: 0,
      costAmount: 0,
    };
    b.docIds.add(docId);
    b.quantity = round2(b.quantity + qty);
    b.netSales = round2(b.netSales + net);
    b.discount = round2(b.discount + disc);
    b.vatAmount = round2(b.vatAmount + vat);
    b.totalAmount = round2(b.totalAmount + tot);
    b.costAmount = round2(b.costAmount + cost);
    buckets.set(label, b);
  };

  let totalNetSales = 0;

  for (const d of getUnifiedCustomerInvoices(ds)) {
    if (!inRangeDate(d.date, from, to)) continue;
    if (!includeCn && d.isCreditNote) continue;
    if (!matchCustomerFilter(d.customerId, d.customerName, filters.customer_id, ds)) continue;
    if (ds.isIrdMode && cbmsStatuses.length > 0 && !cbmsStatuses.includes(d.cbmsStatus)) continue;

    // Estimate COGS for parts lines from SparePart.costPrice
    let estCost = 0;
    let totalQty = 0;
    for (const it of d.items) {
      totalQty += Number(it.quantity) || 1;
      if (it.itemType === 'Part') {
        const part =
          partByName.get(norm(it.description)) ||
          (ds.parts || []).find((p) => norm(it.description).includes(norm(p.partNumber)) || norm(it.description).includes(norm(p.name)));
        if (part) {
          estCost += (Number(it.quantity) || 1) * (part.costPrice || 0) * (d.isCreditNote ? -1 : 1);
        }
      }
    }
    if (totalQty === 0) totalQty = 1;
    estCost = round2(estCost);

    const keyLabel =
      groupBy === 'month'
        ? d.date.slice(0, 7)
        : groupBy === 'salesType'
          ? d.docType
          : groupBy === 'category'
            ? d.items[0]?.itemType || 'Service'
            : d.customerName;

    totalNetSales = round2(totalNetSales + d.taxableAmount);
    addTo(keyLabel, d.docId, totalQty, d.taxableAmount, d.discount, d.vatAmount, d.netTotal, estCost);
  }

  if (includeCn) {
    for (const ret of ds.manualSalesReturns || []) {
      const d = (ret.date || '').slice(0, 10);
      if (!inRangeDate(d, from, to)) continue;
      if (!matchCustomerFilter(undefined, ret.customerName, filters.customer_id, ds)) continue;
      const keyLabel =
        groupBy === 'month' ? d.slice(0, 7) : groupBy === 'salesType' ? 'Credit Note' : groupBy === 'category' ? ret.sourceType : ret.customerName;
      totalNetSales = round2(totalNetSales - ret.subtotalAdjustment);
      addTo(keyLabel, ret.id, -1, -ret.subtotalAdjustment, 0, -ret.vatAdjustment, -ret.totalAdjustment, 0);
    }
  }

  const rows: ReportRow[] = Array.from(buckets.values()).map((b) => {
    const margin = round2(b.netSales - b.costAmount);
    const marginPct = b.netSales > 0.01 ? round2((margin / b.netSales) * 100) : 0;
    return {
      _rowId: `sr-${b.groupLabel}`,
      _rowType: 'data',
      groupLabel: b.groupLabel,
      docCount: b.docIds.size,
      quantity: b.quantity,
      netSales: b.netSales,
      discount: b.discount,
      vatAmount: b.vatAmount,
      totalAmount: b.totalAmount,
      costAmount: b.costAmount,
      marginAmount: margin,
      marginPct,
    };
  });

  // Reconcile net sales to Revenue GL accounts (4010 Labor + 4020 Parts - 4030 Sales Returns)
  const revLabor = computeGlAccountPeriodMovement(ds, '4010', from, to, 'Cr');
  const revParts = computeGlAccountPeriodMovement(ds, '4020', from, to, 'Cr');
  const revReturns = computeGlAccountPeriodMovement(ds, '4030', from, to, 'Dr');
  const glNetRevenue = round2(revLabor + revParts - revReturns);

  return {
    rows,
    chartData: {
      primaryLabel: 'Net Sales (NPR)',
      secondaryLabel: 'VAT (NPR)',
      points: [...rows]
        .sort((a, b) => Number(b.netSales) - Number(a.netSales))
        .slice(0, 8)
        .map((r) => ({
          name: String(r.groupLabel).slice(0, 18),
          primary: Number(r.netSales) || 0,
          secondary: Number(r.vatAmount) || 0,
        })),
    },
    reconciliationNote: {
      label: 'Net Sales Report vs GL Sales Revenue (4010 + 4020 − 4030)',
      reportAmount: totalNetSales,
      controlAccountCode: '4010/4020/4030',
      controlAccountName: 'Operating Sales Revenue (Net of Returns)',
      controlAmount: glNetRevenue,
      difference: round2(totalNetSales - glNetRevenue),
      isMatched: Math.abs(totalNetSales - glNetRevenue) <= 0.05,
    },
  };
}

// =========================================================================
// PURCHASE HANDLERS (P1, P2, P3, P4, P7)
// =========================================================================

// P1: Vendor - Detail Ledger Balance (T1)
function runVendorDetailLedger(ds: ReportDataSource, filters: ReportFilterValues): HandlerOutput {
  const { from, to } = getDateWindow(filters);
  const selectedIds = asArray(filters.supplier_id);
  const docTypeFilter = asArray(filters.doc_type);
  const refQ = norm(filters.reference_no);

  const suppliers = (ds.suppliers || []).filter((s) => selectedIds.includes(s.id));
  const rows: ReportRow[] = [];

  for (const sup of suppliers) {
    type Ev = { date: string; docType: string; docNo: string; particulars: string; debit: number; credit: number };
    const events: Ev[] = [];

    for (const po of ds.purchaseOrders || []) {
      if (!isPurchaseOrderItcEligible(po)) continue;
      if (!((po.supplierId && po.supplierId === sup.id) || norm(po.supplierName) === norm(sup.name))) continue;
      events.push({
        date: (po.date || '').slice(0, 10),
        docType: 'Purchase Bill',
        docNo: po.billNumber || po.poNumber,
        particulars: `Purchase Bill (${po.poNumber}) — ${po.items.length} item(s)`,
        debit: 0,
        credit: round2(po.totalAmount),
      });
    }

    for (const exp of ds.expenses || []) {
      if (exp.paymentMode !== 'Credit') continue;
      if (!((exp.supplierId && exp.supplierId === sup.id) || norm(exp.supplierName) === norm(sup.name))) continue;
      events.push({
        date: (exp.date || '').slice(0, 10),
        docType: 'Credit Expense',
        docNo: exp.expenseNumber,
        particulars: `${exp.category}: ${exp.description}`,
        debit: 0,
        credit: round2(exp.totalAmount),
      });
    }

    for (const dn of ds.purchaseReturns || []) {
      if (norm(dn.supplierName) !== norm(sup.name)) continue;
      events.push({
        date: (dn.date || '').slice(0, 10),
        docType: 'Debit Note',
        docNo: dn.debitNoteNumber,
        particulars: `Purchase Return vs ${dn.originalPoNumber}: ${dn.reason}`,
        debit: round2(dn.totalAmount),
        credit: 0,
      });
    }

    for (const pay of ds.supplierPayments || []) {
      if (!((pay.supplierId && pay.supplierId === sup.id) || norm(pay.supplierName) === norm(sup.name))) continue;
      events.push({
        date: (pay.date || '').slice(0, 10),
        docType: 'Payment',
        docNo: pay.paymentNumber,
        particulars: pay.isRefund ? `Supplier Refund (${pay.paymentMethod})` : `Payment via ${pay.paymentMethod}`,
        debit: pay.isRefund ? 0 : round2(pay.amount),
        credit: pay.isRefund ? round2(pay.amount) : 0,
      });
    }

    events.sort((a, b) => a.date.localeCompare(b.date));
    let opening = round2(sup.openingBalance || 0);
    for (const ev of events) {
      if (ev.date < from) opening = round2(opening + ev.credit - ev.debit);
    }

    rows.push({
      _rowId: `v-open-${sup.id}`,
      _rowType: 'opening',
      date: from,
      bsDate: toNepalBsDate(from),
      supplierName: sup.name,
      docType: 'Opening',
      docNo: 'OPENING',
      particulars: `Opening Balance — ${sup.name}`,
      debit: 0,
      credit: 0,
      runningBalance: formatDrCr(opening, 'Cr'),
    });

    let running = opening;
    events.forEach((ev, idx) => {
      if (!inRangeDate(ev.date, from, to)) return;
      if (docTypeFilter.length > 0 && !docTypeFilter.includes(ev.docType)) return;
      if (refQ && !norm(ev.docNo).includes(refQ) && !norm(ev.particulars).includes(refQ)) return;
      running = round2(running + ev.credit - ev.debit);
      rows.push({
        _rowId: `v-${sup.id}-${idx}`,
        _rowType: 'data',
        date: ev.date,
        bsDate: toNepalBsDate(ev.date),
        supplierName: sup.name,
        docType: ev.docType,
        docNo: ev.docNo,
        particulars: ev.particulars,
        debit: ev.debit,
        credit: ev.credit,
        runningBalance: formatDrCr(running, 'Cr'),
      });
    });

    rows.push({
      _rowId: `v-close-${sup.id}`,
      _rowType: 'closing',
      date: to,
      bsDate: toNepalBsDate(to),
      supplierName: sup.name,
      docType: 'Closing',
      docNo: 'CLOSING',
      particulars: `Closing Balance — ${sup.name}`,
      debit: 0,
      credit: 0,
      runningBalance: formatDrCr(running, 'Cr'),
    });
  }

  return { rows };
}

// P2: Aged Accounts Payable (T3)
function runAgedPayable(ds: ReportDataSource, filters: ReportFilterValues): HandlerOutput {
  const { asOf } = getDateWindow(filters);
  const ageBasis = String(filters.age_basis || 'due_date');
  const bucketSetup = String(filters.bucket_setup || 'standard');
  const overdueOnly = Boolean(filters.overdue_only);
  const includeAdvances = filters.include_advances !== false;
  const allocations = ds.paymentAllocations || [];

  const bySup = new Map<
    string,
    {
      supplierName: string;
      currentBucket: number;
      b1: number;
      b2: number;
      b3: number;
      b4: number;
      b5: number;
      unallocatedAdvance: number;
    }
  >();

  const addDue = (supName: string, docDate: string, dueDate: string, dueAmt: number) => {
    const refDate = ageBasis === 'doc_date' ? docDate : dueDate || docDate;
    const daysPast = daysPastReference(refDate, asOf);
    if (overdueOnly && daysPast <= 0) return;
    const b = bucketizeOverdueAmount(daysPast, dueAmt, bucketSetup);
    const key = norm(supName);
    const cur = bySup.get(key) || {
      supplierName: supName,
      currentBucket: 0,
      b1: 0,
      b2: 0,
      b3: 0,
      b4: 0,
      b5: 0,
      unallocatedAdvance: 0,
    };
    cur.currentBucket = round2(cur.currentBucket + b.currentBucket);
    cur.b1 = round2(cur.b1 + b.b1);
    cur.b2 = round2(cur.b2 + b.b2);
    cur.b3 = round2(cur.b3 + b.b3);
    cur.b4 = round2(cur.b4 + b.b4);
    cur.b5 = round2(cur.b5 + b.b5);
    bySup.set(key, cur);
  };

  for (const po of ds.purchaseOrders || []) {
    if (!isPurchaseOrderItcEligible(po)) continue;
    const d = (po.date || '').slice(0, 10);
    if (d > asOf) continue;
    if (!matchSupplierFilter(po.supplierId, po.supplierName, filters.supplier_id, ds)) continue;
    const due = round2(Math.max(0, po.balanceDue ?? po.totalAmount - (po.paidAmount || 0)));
    if (due > 0.01) addDue(po.supplierName, d, (po.dueDate || d).slice(0, 10), due);
  }

  for (const exp of ds.expenses || []) {
    if (exp.paymentMode !== 'Credit') continue;
    const d = (exp.date || '').slice(0, 10);
    if (d > asOf) continue;
    if (!matchSupplierFilter(exp.supplierId, exp.supplierName, filters.supplier_id, ds)) continue;
    if (exp.balanceDue > 0.01) addDue(exp.supplierName || 'Vendor', d, (exp.dueDate || d).slice(0, 10), exp.balanceDue);
  }

  if (includeAdvances) {
    for (const p of ds.supplierPayments || []) {
      if (p.isRefund || (p.date || '').slice(0, 10) > asOf) continue;
      if (!matchSupplierFilter(p.supplierId, p.supplierName, filters.supplier_id, ds)) continue;
      const unalloc = computePaymentUnallocated(p.amount, allocations, p.id);
      if (unalloc <= 0.01) continue;
      const key = norm(p.supplierName);
      const cur = bySup.get(key) || {
        supplierName: p.supplierName,
        currentBucket: 0,
        b1: 0,
        b2: 0,
        b3: 0,
        b4: 0,
        b5: 0,
        unallocatedAdvance: 0,
      };
      cur.unallocatedAdvance = round2(cur.unallocatedAdvance + unalloc);
      bySup.set(key, cur);
    }
  }

  const rows: ReportRow[] = [];
  let grandPayable = 0;
  for (const [k, v] of bySup.entries()) {
    const grossAp = round2(v.currentBucket + v.b1 + v.b2 + v.b3 + v.b4 + v.b5);
    const netAp = round2(grossAp - v.unallocatedAdvance);
    grandPayable = round2(grandPayable + netAp);
    rows.push({
      _rowId: `ap-${k}`,
      _rowType: 'data',
      ...v,
      totalPayable: netAp,
    });
  }

  const apControl = computeGlAccountBalanceAsOf(ds, '2010', asOf, 'Cr');
  return {
    rows,
    reconciliationNote: {
      label: 'Aged Accounts Payable vs GL 2010 Control Account',
      reportAmount: grandPayable,
      controlAccountCode: '2010',
      controlAccountName: 'Accounts Payable - Parts Vendors',
      controlAmount: apControl,
      difference: round2(grandPayable - apControl),
      isMatched: Math.abs(grandPayable - apControl) <= 0.05,
    },
  };
}

// P3: Vendor Ledger Summary (T2)
function runVendorLedgerSummary(ds: ReportDataSource, filters: ReportFilterValues): HandlerOutput {
  const { from, to } = getDateWindow(filters);
  const nonZeroOnly = Boolean(filters.non_zero_only);
  const balanceSign = String(filters.balance_sign || '');

  const rows: ReportRow[] = [];
  let grandClosing = 0;

  for (const sup of ds.suppliers || []) {
    if (!matchSupplierFilter(sup.id, sup.name, filters.supplier_id, ds)) continue;
    let open = round2(sup.openingBalance || 0);
    let purchases = 0;
    let debitNotes = 0;
    let payments = 0;

    for (const po of ds.purchaseOrders || []) {
      if (!isPurchaseOrderItcEligible(po)) continue;
      if (!((po.supplierId && po.supplierId === sup.id) || norm(po.supplierName) === norm(sup.name))) continue;
      const d = (po.date || '').slice(0, 10);
      if (d > to) continue;
      if (d < from) open = round2(open + po.totalAmount);
      else purchases = round2(purchases + po.totalAmount);
    }

    for (const exp of ds.expenses || []) {
      if (exp.paymentMode !== 'Credit') continue;
      if (!((exp.supplierId && exp.supplierId === sup.id) || norm(exp.supplierName) === norm(sup.name))) continue;
      const d = (exp.date || '').slice(0, 10);
      if (d > to) continue;
      if (d < from) open = round2(open + exp.totalAmount);
      else purchases = round2(purchases + exp.totalAmount);
    }

    for (const dn of ds.purchaseReturns || []) {
      if (norm(dn.supplierName) !== norm(sup.name)) continue;
      const d = (dn.date || '').slice(0, 10);
      if (d > to) continue;
      if (d < from) open = round2(open - dn.totalAmount);
      else debitNotes = round2(debitNotes + dn.totalAmount);
    }

    for (const p of ds.supplierPayments || []) {
      if (!((p.supplierId && p.supplierId === sup.id) || norm(p.supplierName) === norm(sup.name))) continue;
      const d = (p.date || '').slice(0, 10);
      if (d > to) continue;
      const amt = p.isRefund ? -p.amount : p.amount;
      if (d < from) open = round2(open - amt);
      else payments = round2(payments + amt);
    }

    const closing = round2(open + purchases - debitNotes - payments);
    if (nonZeroOnly && Math.abs(closing) < 0.01) continue;
    if (balanceSign === 'Cr' && closing <= 0.01) continue;
    if (balanceSign === 'Dr' && closing >= -0.01) continue;

    grandClosing = round2(grandClosing + closing);
    rows.push({
      _rowId: `vls-${sup.id}`,
      _rowType: 'data',
      supplierName: sup.name,
      panVatNumber: sup.panVatNumber || '—',
      openingBalance: formatDrCr(open, 'Cr'),
      purchases,
      debitNotes,
      payments,
      closingBalance: formatDrCr(closing, 'Cr'),
    });
  }

  const apControl = computeGlAccountBalanceAsOf(ds, '2010', to, 'Cr');
  return {
    rows,
    reconciliationNote: {
      label: 'Vendor Ledger Summary Closing vs GL 2010 Control Account',
      reportAmount: grandClosing,
      controlAccountCode: '2010',
      controlAccountName: 'Accounts Payable - Parts Vendors',
      controlAmount: apControl,
      difference: round2(grandClosing - apControl),
      isMatched: Math.abs(grandClosing - apControl) <= 0.05,
    },
  };
}

// P4: Purchase VAT Book (T4) — Statutory Nepal IRD Schedule 13
function runPurchaseVatBook(ds: ReportDataSource, filters: ReportFilterValues): HandlerOutput {
  const { from, to } = getDateWindow(filters);
  const panQ = norm(filters.supplier_pan);
  const billQ = norm(filters.bill_no);
  const taxType = String(filters.purchase_tax_type || '');
  const includeDn = filters.include_debit_notes !== false;

  const rows: ReportRow[] = [];
  let totalInputVat = 0;

  if (!taxType || taxType === 'taxable' || taxType === 'non_taxable') {
    for (const po of ds.purchaseOrders || []) {
      if (!isPurchaseOrderItcEligible(po)) continue;
      const d = (po.date || '').slice(0, 10);
      if (!inRangeDate(d, from, to)) continue;
      if (!matchSupplierFilter(po.supplierId, po.supplierName, filters.supplier_id, ds)) continue;
      if (panQ && !norm(po.supplierPanVat).includes(panQ)) continue;
      const bNo = po.billNumber || po.poNumber;
      if (billQ && !norm(bNo).includes(billQ)) continue;

      const taxable = round2(po.taxableAmount ?? po.subtotal ?? 0);
      const vat = round2(po.vatTotal ?? 0);
      const nonTaxable = vat <= 0.01 ? round2(po.totalAmount) : 0;
      if (taxType === 'taxable' && vat <= 0.01) continue;
      if (taxType === 'non_taxable' && nonTaxable <= 0.01) continue;

      totalInputVat = round2(totalInputVat + vat);
      rows.push({
        _rowId: `pvat-po-${po.id}`,
        _rowType: 'data',
        bsDate: toNepalBsDate(d),
        date: d,
        billNumber: bNo,
        supplierName: po.supplierName,
        supplierPan: po.supplierPanVat || '—',
        description: po.items.map((i) => i.partName).slice(0, 2).join('; ') || 'Spare Parts Purchase',
        totalPurchase: round2(po.totalAmount),
        nonTaxable,
        importTaxable: 0,
        taxableAmount: vat > 0.01 ? taxable : 0,
        vatAmount: vat,
      });
    }

    for (const exp of ds.expenses || []) {
      const d = (exp.date || '').slice(0, 10);
      if (!inRangeDate(d, from, to)) continue;
      if (!matchSupplierFilter(exp.supplierId, exp.supplierName, filters.supplier_id, ds)) continue;
      if (billQ && !norm(exp.expenseNumber).includes(billQ)) continue;
      const vat = round2(exp.vatAmount || 0);
      const nonTaxable = vat <= 0.01 ? round2(exp.totalAmount) : 0;
      if (taxType === 'taxable' && vat <= 0.01) continue;
      if (taxType === 'non_taxable' && nonTaxable <= 0.01) continue;

      totalInputVat = round2(totalInputVat + vat);
      rows.push({
        _rowId: `pvat-exp-${exp.id}`,
        _rowType: 'data',
        bsDate: toNepalBsDate(d),
        date: d,
        billNumber: exp.expenseNumber,
        supplierName: exp.supplierName || 'Operating Expense',
        supplierPan: '—',
        description: `${exp.category}: ${exp.description}`,
        totalPurchase: round2(exp.totalAmount),
        nonTaxable,
        importTaxable: 0,
        taxableAmount: vat > 0.01 ? round2(exp.subtotal) : 0,
        vatAmount: vat,
      });
    }
  }

  // Imports (Pragyapan Patra / Import Costings shown separately)
  if (!taxType || taxType === 'import') {
    for (const imp of ds.importCostings || []) {
      const d = (imp.date || '').slice(0, 10);
      if (!inRangeDate(d, from, to)) continue;
      if (!matchSupplierFilter(undefined, imp.supplierName, filters.supplier_id, ds)) continue;
      if (billQ && !norm(imp.referenceNumber).includes(billQ)) continue;
      const importTaxable = round2(imp.totalLandedCostNpr - (imp.vatAtCustomsNpr || 0));
      const vat = round2(imp.vatAtCustomsNpr || 0);
      totalInputVat = round2(totalInputVat + vat);
      rows.push({
        _rowId: `pvat-imp-${imp.id}`,
        _rowType: 'data',
        bsDate: toNepalBsDate(d),
        date: d,
        billNumber: imp.referenceNumber,
        supplierName: imp.supplierName,
        supplierPan: imp.lcNumber ? `LC:${imp.lcNumber}` : 'IMPORT',
        description: `Import Customs Clearance (${imp.totalQuantity} units)`,
        totalPurchase: round2(imp.totalLandedCostNpr),
        nonTaxable: 0,
        importTaxable,
        taxableAmount: 0,
        vatAmount: vat,
      });
    }
  }

  if (includeDn && (!taxType || taxType === 'taxable')) {
    for (const dn of ds.purchaseReturns || []) {
      const d = (dn.date || '').slice(0, 10);
      if (!inRangeDate(d, from, to)) continue;
      if (!matchSupplierFilter(undefined, dn.supplierName, filters.supplier_id, ds)) continue;
      if (panQ && !norm(dn.supplierPanVat).includes(panQ)) continue;
      if (billQ && !norm(dn.debitNoteNumber).includes(billQ)) continue;
      const vat = -round2(dn.vatAmount);
      totalInputVat = round2(totalInputVat + vat);
      rows.push({
        _rowId: `pvat-dn-${dn.id}`,
        _rowType: 'data',
        bsDate: toNepalBsDate(d),
        date: d,
        billNumber: dn.debitNoteNumber,
        supplierName: dn.supplierName,
        supplierPan: dn.supplierPanVat || '—',
        description: `Purchase Return / Debit Note vs ${dn.originalPoNumber}`,
        totalPurchase: -round2(dn.totalAmount),
        nonTaxable: 0,
        importTaxable: 0,
        taxableAmount: -round2(dn.subtotal),
        vatAmount: vat,
      });
    }
  }

  rows.sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const glInputVat = computeGlAccountPeriodMovement(ds, '1250', from, to, 'Dr');
  return {
    rows,
    reconciliationNote: {
      label: 'Purchase VAT Book vs GL 1250 Input VAT Period Movement',
      reportAmount: totalInputVat,
      controlAccountCode: '1250',
      controlAccountName: 'Nepal IRD VAT Input Tax Credit (13%)',
      controlAmount: glInputVat,
      difference: round2(totalInputVat - glInputVat),
      isMatched: Math.abs(totalInputVat - glInputVat) <= 0.05,
    },
  };
}

// P7: Spare Parts Daily Purchase (T7, grouped by day)
function runSparePartsDailyPurchase(ds: ReportDataSource, filters: ReportFilterValues): HandlerOutput {
  const { from, to } = getDateWindow(filters);
  const itemIds = asArray(filters.item_id);
  const catQ = norm(filters.part_category);
  const billQ = norm(filters.bill_no);
  const partById = new Map((ds.parts || []).map((p) => [p.id, p]));
  const partByNum = new Map((ds.parts || []).map((p) => [norm(p.partNumber), p]));

  const rows: ReportRow[] = [];
  for (const po of ds.purchaseOrders || []) {
    if (!isPurchaseOrderItcEligible(po)) continue;
    const d = (po.date || '').slice(0, 10);
    if (!inRangeDate(d, from, to)) continue;
    if (!matchSupplierFilter(po.supplierId, po.supplierName, filters.supplier_id, ds)) continue;
    const bNo = po.billNumber || po.poNumber;
    if (billQ && !norm(bNo).includes(billQ) && !norm(po.poNumber).includes(billQ)) continue;

    (po.items || []).forEach((it, idx) => {
      const part = partById.get(it.partId) || partByNum.get(norm(it.partNumber));
      if (itemIds.length > 0 && (!part || !itemIds.includes(part.id))) return;
      const category = part?.category || 'Spare Parts';
      if (catQ && !norm(category).includes(catQ)) return;
      const qty = Number(it.receivedQuantity ?? it.orderedQuantity ?? it.quantity ?? 0);
      const rate = round2(it.unitCost ?? it.unitPrice ?? 0);
      const disc = round2(it.discountAmount ?? 0);
      const vat = round2(it.vatAmount ?? round2((qty * rate - disc) * ((it.vatRate ?? 13) / 100)));
      const tot = round2(it.lineTotal ?? qty * rate - disc + vat);

      rows.push({
        _rowId: `sp-po-${po.id}-${idx}`,
        _rowType: 'data',
        date: d,
        billNumber: bNo,
        supplierName: po.supplierName,
        partNumber: it.partNumber || part?.partNumber || 'PART',
        description: it.partName,
        category,
        quantity: qty,
        rate,
        discount: disc,
        vatAmount: vat,
        totalAmount: tot,
      });
    });
  }

  rows.sort((a, b) => String(a.date).localeCompare(String(b.date)));
  return { rows };
}

export const SALES_PURCHASE_HANDLERS: Record<
  string,
  (ds: ReportDataSource, filters: ReportFilterValues) => HandlerOutput
> = {
  'sales.spare_parts_daily_sales': runSparePartsDailySales,
  'sales.vehicle_contact_details': runVehicleContactDetails,
  'sales.customer_detail_ledger': runCustomerDetailLedger,
  'sales.aged_receivable': runAgedReceivable,
  'sales.customer_ledger_summary': runCustomerLedgerSummary,
  'sales.sales_vat_book': runSalesVatBook,
  'sales.materialized_view': runMaterializedView,
  'sales.bill_summary': runBillSummary,
  'sales.sales_report': runSalesReport,
  'purchase.vendor_detail_ledger': runVendorDetailLedger,
  'purchase.aged_payable': runAgedPayable,
  'purchase.vendor_ledger_summary': runVendorLedgerSummary,
  'purchase.purchase_vat_book': runPurchaseVatBook,
  'purchase.spare_parts_daily_purchase': runSparePartsDailyPurchase,
};
