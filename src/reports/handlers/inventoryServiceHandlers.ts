import type { JobCard, JobCardPartItem, SparePart } from '../../types.ts';
import { isPurchaseOrderItcEligible, round2 } from '../../utils/accountingEngine.ts';
import type {
  ReportChartPoint,
  ReportDataSource,
  ReportFilterValues,
  ReportRow,
  ReportSummaryCard,
} from '../types.ts';
import type { HandlerOutput } from './financeHandlers.ts';
import {
  asArray,
  computeGlAccountBalanceAsOf,
  daysPastReference,
  getDateWindow,
  getUnifiedCustomerInvoices,
  inNumberRange,
  inRangeDate,
  matchCustomerFilter,
  norm,
} from './helpers.ts';

// ---------------------------------------------------------------------------
// Shared Stock Movement & Ledger Timeline Engine
// Guarantees §4 reconciliation:
//   Item Stock Ledger (I9) closing qty == Closing Stock (I6) qty
//   == Stock Summary (I1) closing qty == Available Inventory (I2) on-hand qty
// ---------------------------------------------------------------------------

interface StockLedgerEvent {
  date: string;
  docType:
    | 'Purchase Receipt'
    | 'Service Consumption'
    | 'OTC Sale'
    | 'Sales Return'
    | 'Purchase Return'
    | 'Adjustment';
  docNo: string;
  party: string;
  inQty: number;
  outQty: number;
  rate: number;
  value: number;
}

interface PartTimeline {
  baselineOpeningQty: number;
  events: StockLedgerEvent[];
  lastReceiptDate: string;
  lastSaleDate: string;
}

const getJobCardParts = (jc: JobCard): JobCardPartItem[] =>
  (jc.partsItems && jc.partsItems.length > 0 ? jc.partsItems : jc.partsRequested) || [];

const isPartMatch = (
  part: SparePart,
  candidatePartId?: string,
  candidateSkuOrPartNo?: string,
  candidateName?: string
): boolean => {
  if (candidatePartId && candidatePartId === part.id) return true;
  if (candidateSkuOrPartNo) {
    const c = norm(candidateSkuOrPartNo);
    if (c && (c === norm(part.sku) || c === norm(part.partNumber))) return true;
  }
  if (candidateName && norm(candidateName) === norm(part.name)) return true;
  return false;
};

function buildPartTimeline(ds: ReportDataSource, part: SparePart): PartTimeline {
  const events: StockLedgerEvent[] = [];
  const coveredRefs = new Set<string>();

  // 1. Purchase Orders received
  for (const po of ds.purchaseOrders || []) {
    if (!isPurchaseOrderItcEligible(po) && po.status !== 'Received' && po.status !== 'Fully Received' && po.status !== 'Partially Received') {
      continue;
    }
    const poDate = (po.date || po.createdAt || '').slice(0, 10);
    if (!poDate) continue;
    for (const item of po.items || []) {
      if (!isPartMatch(part, item.partId, item.partNumber, item.partName)) continue;
      const qty = Number(item.receivedQuantity ?? item.orderedQuantity ?? item.quantity ?? 0);
      if (qty <= 0) continue;
      const rate = Number(item.unitCost ?? item.unitPrice ?? part.costPrice ?? 0);
      const docNo = po.billNumber || po.poNumber;
      coveredRefs.add(norm(po.poNumber));
      coveredRefs.add(norm(docNo));
      events.push({
        date: poDate,
        docType: 'Purchase Receipt',
        docNo,
        party: po.supplierName || po.vendorName || 'Supplier',
        inQty: qty,
        outQty: 0,
        rate: round2(rate),
        value: round2(qty * rate),
      });
    }
  }

  // 2. OTC Counter Sales Orders (dispatched or invoiced)
  for (const so of ds.partsSalesOrders || []) {
    if (so.dispatchStatus === 'Pending' && so.invoiceStatus === 'Not Invoiced') continue;
    const soDate = (so.date || '').slice(0, 10);
    if (!soDate) continue;
    for (const item of so.items || []) {
      if (!isPartMatch(part, item.partId, item.sku, item.partName)) continue;
      const qty = Number(item.quantity || 0);
      if (qty <= 0) continue;
      const rate = round2(part.costPrice || Number(item.unitPrice || 0));
      coveredRefs.add(norm(so.orderNumber));
      if (so.invoiceNumber) coveredRefs.add(norm(so.invoiceNumber));
      events.push({
        date: soDate,
        docType: 'OTC Sale',
        docNo: so.invoiceNumber || so.orderNumber,
        party: so.customerName || 'Walk-in Customer',
        inQty: 0,
        outQty: qty,
        rate,
        value: round2(qty * rate),
      });
    }
  }

  // 3. Service Job Card consumption (billed/delivered/issued parts)
  for (const jc of ds.jobCards || []) {
    const jcDate = (jc.actualDeliveredTime || jc.lockedAt || jc.arrivalDate || jc.createdAt || '').slice(0, 10);
    if (!jcDate) continue;
    const jcConsumed =
      jc.status === 'Billed & Locked' ||
      jc.status === 'Delivered' ||
      jc.status === 'Ready for Billing' ||
      jc.status === 'Quality Check';
    for (const p of getJobCardParts(jc)) {
      if (!isPartMatch(part, p.partId, p.partNumber, p.name || p.partName)) continue;
      const isIssued = jcConsumed || norm(p.requisitionStatus) === 'issued' || norm(p.requisitionStatus) === 'fitted';
      if (!isIssued) continue;
      const qty = Number(p.quantity || 0);
      if (qty <= 0) continue;
      const rate = round2(part.costPrice || Number(p.unitPrice || 0));
      coveredRefs.add(norm(jc.jobCardNumber));
      events.push({
        date: jcDate,
        docType: 'Service Consumption',
        docNo: jc.jobCardNumber,
        party: `${jc.customerName} (${jc.vehicle?.registrationNumber || ''})`,
        inQty: 0,
        outQty: qty,
        rate,
        value: round2(qty * rate),
      });
    }
  }

  // 4. Parts Sales Returns (restocked IN)
  for (const sr of ds.partsSalesReturns || []) {
    if (sr.status !== 'Restocked' && sr.status !== 'Approved') continue;
    const srDate = (sr.date || '').slice(0, 10);
    if (!srDate) continue;
    for (const item of sr.items || []) {
      if (!isPartMatch(part, item.partId, undefined, item.partName)) continue;
      const qty = Number(item.quantity || 0);
      if (qty <= 0) continue;
      const rate = round2(part.costPrice || Number(item.unitPrice || 0));
      coveredRefs.add(norm(sr.returnNumber));
      events.push({
        date: srDate,
        docType: 'Sales Return',
        docNo: sr.returnNumber,
        party: sr.customerName || 'Customer',
        inQty: qty,
        outQty: 0,
        rate,
        value: round2(qty * rate),
      });
    }
  }

  // 5. Purchase Returns (deductStock OUT)
  for (const pr of ds.purchaseReturns || []) {
    if (!pr.deductStock) continue;
    const prDate = (pr.date || '').slice(0, 10);
    if (!prDate) continue;
    for (const item of pr.items || []) {
      if (!isPartMatch(part, item.partId, item.sku, item.description)) continue;
      const qty = Number(item.quantity || 0);
      if (qty <= 0) continue;
      const rate = round2(Number(item.unitCost || part.costPrice || 0));
      coveredRefs.add(norm(pr.debitNoteNumber));
      events.push({
        date: prDate,
        docType: 'Purchase Return',
        docNo: pr.debitNoteNumber,
        party: pr.supplierName || 'Supplier',
        inQty: 0,
        outQty: qty,
        rate,
        value: round2(qty * rate),
      });
    }
  }

  // 6. Runtime manual stockMovements attached on SparePart (if not already covered by PO/JC/OTC/Returns)
  const rawMovements = (part as unknown as {
    stockMovements?: Array<{
      id?: string;
      date?: string;
      type?: 'IN' | 'OUT';
      quantity?: number;
      reference?: string;
    }>;
  }).stockMovements;
  if (Array.isArray(rawMovements)) {
    for (const mv of rawMovements) {
      const ref = norm(mv.reference);
      if (ref && coveredRefs.has(ref)) continue;
      const mvDate = (mv.date || '').slice(0, 10);
      if (!mvDate) continue;
      const qty = Math.abs(Number(mv.quantity || 0));
      if (qty <= 0) continue;
      const rate = round2(part.costPrice || 0);
      events.push({
        date: mvDate,
        docType: 'Adjustment',
        docNo: mv.reference || mv.id || 'ADJ',
        party: 'Stock Adjustment',
        inQty: mv.type === 'IN' ? qty : 0,
        outQty: mv.type === 'OUT' ? qty : 0,
        rate,
        value: round2(qty * rate),
      });
    }
  }

  events.sort((a, b) => a.date.localeCompare(b.date) || a.docNo.localeCompare(b.docNo));

  const netAllEvents = events.reduce((s, e) => s + e.inQty - e.outQty, 0);
  const baselineOpeningQty = round2(Number(part.currentStock || 0) - netAllEvents);

  const receiptDates = [
    ...(part.purchaseHistory || []).map((h) => (h.date || '').slice(0, 10)).filter(Boolean),
    ...events.filter((e) => e.docType === 'Purchase Receipt').map((e) => e.date),
    (part.lastRestockedDate || '').slice(0, 10),
  ].filter(Boolean);
  receiptDates.sort();
  const lastReceiptDate = receiptDates[receiptDates.length - 1] || (part.lastRestockedDate || '').slice(0, 10) || '';

  const saleDates = events
    .filter((e) => e.docType === 'OTC Sale' || e.docType === 'Service Consumption')
    .map((e) => e.date);
  saleDates.sort();
  const lastSaleDate = saleDates[saleDates.length - 1] || '';

  return { baselineOpeningQty, events, lastReceiptDate, lastSaleDate };
}

function getClosingQtyAsOf(timeline: PartTimeline, asOfDate: string): number {
  let qty = timeline.baselineOpeningQty;
  for (const ev of timeline.events) {
    if (ev.date <= asOfDate) {
      qty += ev.inQty - ev.outQty;
    }
  }
  return round2(qty);
}

function getReservedQty(ds: ReportDataSource, part: SparePart): number {
  let reserved = 0;
  for (const jc of ds.jobCards || []) {
    if (jc.status === 'Billed & Locked' || jc.status === 'Delivered') continue;
    for (const p of getJobCardParts(jc)) {
      if (!isPartMatch(part, p.partId, p.partNumber, p.name || p.partName)) continue;
      if (norm(p.requisitionStatus) === 'issued') continue;
      reserved += Number(p.quantity || 0);
    }
  }
  for (const so of ds.partsSalesOrders || []) {
    if (so.dispatchStatus !== 'Pending') continue;
    for (const item of so.items || []) {
      if (isPartMatch(part, item.partId, item.sku, item.partName)) {
        reserved += Number(item.quantity || 0);
      }
    }
  }
  return round2(reserved);
}

function getOnOrderQty(ds: ReportDataSource, part: SparePart): number {
  let onOrder = 0;
  for (const po of ds.purchaseOrders || []) {
    if (po.status !== 'Ordered' && po.status !== 'Pending Approval' && po.status !== 'Partially Received') continue;
    for (const item of po.items || []) {
      if (!isPartMatch(part, item.partId, item.partNumber, item.partName)) continue;
      const ordered = Number(item.orderedQuantity ?? item.quantity ?? 0);
      const received = Number(item.receivedQuantity ?? 0);
      onOrder += Math.max(0, ordered - received);
    }
  }
  return round2(onOrder);
}

function filterParts(ds: ReportDataSource, filters: ReportFilterValues): SparePart[] {
  const itemIds = asArray(filters.item_id);
  const catQ = norm(filters.category);
  const rackQ = norm(filters.rack_location);
  const supQ = norm(filters.supplier_name);

  return (ds.parts || []).filter((p) => {
    if (itemIds.length > 0 && !itemIds.includes(p.id) && !itemIds.includes(p.sku)) return false;
    if (catQ && !norm(p.category).includes(catQ)) return false;
    if (rackQ && !norm(p.rackLocation).includes(rackQ)) return false;
    if (supQ && !norm(p.preferredVendor).includes(supQ)) return false;
    return true;
  });
}

// ============================================================================
// 7.4 INVENTORY / STOCK HANDLERS (I1 - I11; I12 Blocked)
// ============================================================================

// I1: Stock Summary and Details (T5, expandable rows)
function runStockSummaryDetails(ds: ReportDataSource, filters: ReportFilterValues): HandlerOutput {
  const { from, to } = getDateWindow(filters);
  const includeZero = filters.include_zero !== false && filters.include_zero !== 'false';
  const rows: ReportRow[] = [];

  for (const part of filterParts(ds, filters)) {
    const tl = buildPartTimeline(ds, part);
    let openingQty = tl.baselineOpeningQty;
    let inQty = 0;
    let outQty = 0;
    const expandRows: ReportRow[] = [];

    for (const ev of tl.events) {
      if (ev.date < from) {
        openingQty += ev.inQty - ev.outQty;
      } else if (ev.date <= to) {
        inQty += ev.inQty;
        outQty += ev.outQty;
        expandRows.push({
          _rowId: `i1-exp-${part.id}-${expandRows.length}`,
          _rowType: 'data',
          sku: ev.date,
          name: `${ev.docType}: ${ev.docNo} (${ev.party})`,
          category: ev.docType,
          rackLocation: part.rackLocation,
          unit: part.unit,
          openingQty: 0,
          inQty: ev.inQty,
          outQty: ev.outQty,
          closingQty: 0,
          closingValue: ev.value,
        });
      }
    }

    const closingQty = round2(openingQty + inQty - outQty);
    if (!includeZero && Math.abs(closingQty) < 0.001 && inQty === 0 && outQty === 0) continue;

    rows.push({
      _rowId: `i1-${part.id}`,
      _rowType: 'data',
      _expandRows: expandRows,
      partId: part.id,
      sku: part.sku || part.partNumber,
      name: part.name,
      category: part.category,
      rackLocation: part.rackLocation,
      unit: part.unit,
      openingQty: round2(openingQty),
      inQty: round2(inQty),
      outQty: round2(outQty),
      closingQty,
      closingValue: round2(closingQty * part.costPrice),
    });
  }

  return { rows };
}

// I2: Available Inventory (T5)
function runAvailableInventory(ds: ReportDataSource, filters: ReportFilterValues): HandlerOutput {
  const { asOf } = getDateWindow(filters);
  const availableOnly = filters.available_only === true || filters.available_only === 'true';
  const belowReorder = filters.below_reorder === true || filters.below_reorder === 'true';
  const rows: ReportRow[] = [];

  for (const part of filterParts(ds, filters)) {
    const tl = buildPartTimeline(ds, part);
    const onHandQty = getClosingQtyAsOf(tl, asOf);
    const reservedQty = getReservedQty(ds, part);
    const availableQty = round2(Math.max(0, onHandQty - reservedQty));
    const onOrderQty = getOnOrderQty(ds, part);

    if (availableOnly && availableQty <= 0) continue;
    if (belowReorder && availableQty > part.minReorderLevel) continue;

    const stockStatus =
      availableQty <= 0
        ? 'Out of Stock'
        : availableQty <= part.minReorderLevel
          ? 'Low Stock'
          : 'Healthy';

    rows.push({
      _rowId: `i2-${part.id}`,
      _rowType: 'data',
      partId: part.id,
      sku: part.sku || part.partNumber,
      name: part.name,
      category: part.category,
      rackLocation: part.rackLocation,
      unit: part.unit,
      onHandQty,
      reservedQty,
      availableQty,
      onOrderQty,
      minReorderLevel: part.minReorderLevel,
      stockStatus,
    });
  }

  return { rows };
}

function assignAgeBucket(ageDays: number): '0_30' | '31_60' | '61_90' | '91_180' | '181_365' | '365_plus' {
  if (ageDays <= 30) return '0_30';
  if (ageDays <= 60) return '31_60';
  if (ageDays <= 90) return '61_90';
  if (ageDays <= 180) return '91_180';
  if (ageDays <= 365) return '181_365';
  return '365_plus';
}

// I3: Item Age Composition - Value (T5)
function runItemAgeValue(ds: ReportDataSource, filters: ReportFilterValues): HandlerOutput {
  const { asOf } = getDateWindow(filters);
  const rows: ReportRow[] = [];

  for (const part of filterParts(ds, filters)) {
    const tl = buildPartTimeline(ds, part);
    const closingQty = getClosingQtyAsOf(tl, asOf);
    if (closingQty <= 0) continue;
    const totalValue = round2(closingQty * part.costPrice);
    const refDate = tl.lastReceiptDate || asOf;
    const ageDays = Math.max(0, daysPastReference(refDate, asOf));
    const bucket = assignAgeBucket(ageDays);

    rows.push({
      _rowId: `i3-${part.id}`,
      _rowType: 'data',
      sku: part.sku || part.partNumber,
      name: part.name,
      category: part.category,
      lastReceiptDate: refDate,
      ageDays,
      v_0_30: bucket === '0_30' ? totalValue : 0,
      v_31_60: bucket === '31_60' ? totalValue : 0,
      v_61_90: bucket === '61_90' ? totalValue : 0,
      v_91_180: bucket === '91_180' ? totalValue : 0,
      v_181_365: bucket === '181_365' ? totalValue : 0,
      v_365_plus: bucket === '365_plus' ? totalValue : 0,
      totalValue,
    });
  }

  return { rows };
}

// I4: Item Age Composition - Qty (T5)
function runItemAgeQty(ds: ReportDataSource, filters: ReportFilterValues): HandlerOutput {
  const { asOf } = getDateWindow(filters);
  const rows: ReportRow[] = [];

  for (const part of filterParts(ds, filters)) {
    const tl = buildPartTimeline(ds, part);
    const closingQty = getClosingQtyAsOf(tl, asOf);
    if (closingQty <= 0) continue;
    const refDate = tl.lastReceiptDate || asOf;
    const ageDays = Math.max(0, daysPastReference(refDate, asOf));
    const bucket = assignAgeBucket(ageDays);

    rows.push({
      _rowId: `i4-${part.id}`,
      _rowType: 'data',
      sku: part.sku || part.partNumber,
      name: part.name,
      category: part.category,
      lastReceiptDate: refDate,
      ageDays,
      q_0_30: bucket === '0_30' ? closingQty : 0,
      q_31_60: bucket === '31_60' ? closingQty : 0,
      q_61_90: bucket === '61_90' ? closingQty : 0,
      q_91_180: bucket === '91_180' ? closingQty : 0,
      q_181_365: bucket === '181_365' ? closingQty : 0,
      q_365_plus: bucket === '365_plus' ? closingQty : 0,
      totalQty: closingQty,
    });
  }

  return { rows };
}

// I5: ABC Analysis (T8)
function runAbcAnalysis(ds: ReportDataSource, filters: ReportFilterValues): HandlerOutput {
  const { from, to } = getDateWindow(filters);
  const basis = String(filters.basis || 'stock_value');
  const thresholds = String(filters.thresholds || '80_95');
  const cutA = thresholds === '70_90' ? 70 : 80;
  const cutB = thresholds === '70_90' ? 90 : 95;

  const scored = filterParts(ds, filters).map((part) => {
    const tl = buildPartTimeline(ds, part);
    let metric = 0;
    if (basis === 'quantity') {
      metric = Math.max(0, getClosingQtyAsOf(tl, to));
    } else if (basis === 'consumption_value') {
      metric = tl.events
        .filter((e) => e.date >= from && e.date <= to && e.docType === 'Service Consumption')
        .reduce((s, e) => s + e.outQty * part.costPrice, 0);
    } else if (basis === 'sales_value') {
      metric = tl.events
        .filter((e) => e.date >= from && e.date <= to && (e.docType === 'OTC Sale' || e.docType === 'Service Consumption'))
        .reduce((s, e) => s + e.outQty * part.sellingPrice, 0);
    } else {
      metric = Math.max(0, getClosingQtyAsOf(tl, to)) * part.costPrice;
    }
    return { part, metric: round2(metric) };
  });

  scored.sort((a, b) => b.metric - a.metric);
  const grandTotal = scored.reduce((s, x) => s + x.metric, 0);

  let cumulative = 0;
  const classCounts = { A: 0, B: 0, C: 0 };
  const classValues = { A: 0, B: 0, C: 0 };

  const rows: ReportRow[] = scored.map((entry, idx) => {
    const sharePct = grandTotal > 0 ? round2((entry.metric / grandTotal) * 100) : 0;
    cumulative = round2(cumulative + sharePct);
    const abcClass: 'A' | 'B' | 'C' =
      cumulative <= cutA || idx === 0 ? 'A' : cumulative <= cutB ? 'B' : 'C';
    classCounts[abcClass]++;
    classValues[abcClass] = round2(classValues[abcClass] + entry.metric);
    return {
      _rowId: `i5-${entry.part.id}`,
      _rowType: 'data',
      rank: idx + 1,
      abcClass,
      sku: entry.part.sku || entry.part.partNumber,
      name: entry.part.name,
      category: entry.part.category,
      metricValue: entry.metric,
      sharePct,
      cumulativePct: Math.min(100, cumulative),
    };
  });

  const summaryCards: ReportSummaryCard[] = [
    { label: 'Class A Items', value: classCounts.A, tone: 'primary', subtext: `Value: Rs. ${classValues.A.toLocaleString('en-NP')}` },
    { label: 'Class B Items', value: classCounts.B, tone: 'warning', subtext: `Value: Rs. ${classValues.B.toLocaleString('en-NP')}` },
    { label: 'Class C Items', value: classCounts.C, tone: 'neutral', subtext: `Value: Rs. ${classValues.C.toLocaleString('en-NP')}` },
  ];

  const chartData = {
    primaryLabel: 'Total Metric Value',
    points: [
      { name: `Class A (${classCounts.A})`, primary: classValues.A },
      { name: `Class B (${classCounts.B})`, primary: classValues.B },
      { name: `Class C (${classCounts.C})`, primary: classValues.C },
    ],
  };

  return { rows, summaryCards, chartData };
}

// I6: Inventory Closing Stock (T5)
function runInventoryClosingStock(ds: ReportDataSource, filters: ReportFilterValues): HandlerOutput {
  const { asOf } = getDateWindow(filters);
  const hideZero = filters.hide_zero === true || filters.hide_zero === 'true';
  const negativeOnly = filters.negative_only === true || filters.negative_only === 'true';
  const rows: ReportRow[] = [];

  for (const part of filterParts(ds, filters)) {
    const tl = buildPartTimeline(ds, part);
    const closingQty = getClosingQtyAsOf(tl, asOf);
    if (hideZero && Math.abs(closingQty) < 0.001) continue;
    if (negativeOnly && closingQty >= 0) continue;

    rows.push({
      _rowId: `i6-${part.id}`,
      _rowType: 'data',
      partId: part.id,
      sku: part.sku || part.partNumber,
      name: part.name,
      category: part.category,
      rackLocation: part.rackLocation,
      unit: part.unit,
      closingQty,
      unitCost: round2(part.costPrice),
      closingValue: round2(closingQty * part.costPrice),
    });
  }

  return { rows };
}

// I7: Inventory Valuation (T5) — reconciled to GL 1200 Inventory Asset
function runInventoryValuation(ds: ReportDataSource, filters: ReportFilterValues): HandlerOutput {
  const { asOf } = getDateWindow(filters);
  const showRecon = filters.show_gl_reconciliation !== false && filters.show_gl_reconciliation !== 'false';
  const rows: ReportRow[] = [];
  let totalValuation = 0;
  let totalRetail = 0;

  for (const part of filterParts(ds, filters)) {
    const tl = buildPartTimeline(ds, part);
    const qty = getClosingQtyAsOf(tl, asOf);
    const totalValue = round2(qty * part.costPrice);
    const retailValue = round2(qty * part.sellingPrice);
    totalValuation = round2(totalValuation + totalValue);
    totalRetail = round2(totalRetail + retailValue);

    rows.push({
      _rowId: `i7-${part.id}`,
      _rowType: 'data',
      partId: part.id,
      sku: part.sku || part.partNumber,
      name: part.name,
      category: part.category,
      rackLocation: part.rackLocation,
      qty,
      unitCost: round2(part.costPrice),
      totalValue,
      retailValue,
    });
  }

  const glInv = computeGlAccountBalanceAsOf(ds, '1200', asOf, 'Dr');
  const diff = round2(totalValuation - glInv);

  return {
    rows,
    reconciliationNote: showRecon
      ? {
          label: 'Inventory Valuation vs GL 1200 (Spare Parts Inventory)',
          reportAmount: totalValuation,
          controlAccountCode: '1200',
          controlAccountName: 'Spare Parts & Lubricants Inventory',
          controlAmount: glInv,
          difference: diff,
          isMatched: Math.abs(diff) < 1,
        }
      : undefined,
  };
}

// I8: Item Stock Movement (T6)
function runItemStockMovement(ds: ReportDataSource, filters: ReportFilterValues): HandlerOutput {
  const { from, to } = getDateWindow(filters);
  const rows: ReportRow[] = [];

  for (const part of filterParts(ds, filters)) {
    const tl = buildPartTimeline(ds, part);
    let purchaseReceipts = 0;
    let salesReturns = 0;
    let otcSales = 0;
    let serviceConsumption = 0;
    let purchaseReturns = 0;
    let adjustments = 0;

    for (const ev of tl.events) {
      if (ev.date < from || ev.date > to) continue;
      if (ev.docType === 'Purchase Receipt') purchaseReceipts += ev.inQty;
      else if (ev.docType === 'Sales Return') salesReturns += ev.inQty;
      else if (ev.docType === 'OTC Sale') otcSales += ev.outQty;
      else if (ev.docType === 'Service Consumption') serviceConsumption += ev.outQty;
      else if (ev.docType === 'Purchase Return') purchaseReturns += ev.outQty;
      else if (ev.docType === 'Adjustment') adjustments += ev.inQty - ev.outQty;
    }

    const netMovement = round2(
      purchaseReceipts + salesReturns - otcSales - serviceConsumption - purchaseReturns + adjustments
    );

    rows.push({
      _rowId: `i8-${part.id}`,
      _rowType: 'data',
      sku: part.sku || part.partNumber,
      name: part.name,
      category: part.category,
      purchaseReceipts: round2(purchaseReceipts),
      salesReturns: round2(salesReturns),
      otcSales: round2(otcSales),
      serviceConsumption: round2(serviceConsumption),
      purchaseReturns: round2(purchaseReturns),
      adjustments: round2(adjustments),
      netMovement,
    });
  }

  return { rows };
}

// I9: Item Stock Ledger (T6) — required item_id
function runItemStockLedger(ds: ReportDataSource, filters: ReportFilterValues): HandlerOutput {
  const { from, to } = getDateWindow(filters);
  const itemIds = asArray(filters.item_id);
  const docTypes = asArray(filters.doc_type);

  const part = (ds.parts || []).find(
    (p) => itemIds.includes(p.id) || itemIds.includes(p.sku) || itemIds.includes(p.partNumber)
  );
  if (!part) return { rows: [] };

  const tl = buildPartTimeline(ds, part);
  let openingQty = tl.baselineOpeningQty;
  for (const ev of tl.events) {
    if (ev.date < from) {
      openingQty += ev.inQty - ev.outQty;
    }
  }
  openingQty = round2(openingQty);
  const openingVal = round2(openingQty * part.costPrice);

  let runningQty = openingQty;
  let runningVal = openingVal;

  const rows: ReportRow[] = [
    {
      _rowId: `i9-open-${part.id}`,
      _rowType: 'opening',
      date: from,
      docType: 'Opening Stock',
      docNo: part.sku,
      party: `${part.name} — Opening Balance`,
      inQty: 0,
      outQty: 0,
      balanceQty: openingQty,
      rate: round2(part.costPrice),
      value: openingVal,
      runningValue: openingVal,
    },
  ];

  let idx = 0;
  for (const ev of tl.events) {
    if (ev.date < from || ev.date > to) continue;
    if (docTypes.length > 0 && !docTypes.includes(ev.docType)) continue;
    runningQty = round2(runningQty + ev.inQty - ev.outQty);
    runningVal = round2(runningQty * part.costPrice);
    rows.push({
      _rowId: `i9-${part.id}-${idx++}`,
      _rowType: 'data',
      date: ev.date,
      docType: ev.docType,
      docNo: ev.docNo,
      party: ev.party,
      inQty: ev.inQty,
      outQty: ev.outQty,
      balanceQty: runningQty,
      rate: ev.rate,
      value: ev.value,
      runningValue: runningVal,
    });
  }

  rows.push({
    _rowId: `i9-close-${part.id}`,
    _rowType: 'closing',
    date: to,
    docType: 'Closing Stock',
    docNo: part.sku,
    party: `${part.name} — Closing Balance`,
    inQty: 0,
    outQty: 0,
    balanceQty: runningQty,
    rate: round2(part.costPrice),
    value: runningVal,
    runningValue: runningVal,
  });

  return { rows };
}

// I10: Stock Report With Detail (T5)
function runStockReportDetail(ds: ReportDataSource, filters: ReportFilterValues): HandlerOutput {
  const { asOf } = getDateWindow(filters);
  const statusFilter = String(filters.stock_status || '');
  const rows: ReportRow[] = [];

  for (const part of filterParts(ds, filters)) {
    const tl = buildPartTimeline(ds, part);
    const currentStock = getClosingQtyAsOf(tl, asOf);
    const stockStatus =
      currentStock <= 0
        ? 'Out of Stock'
        : currentStock <= part.minReorderLevel
          ? 'Low Stock'
          : 'Healthy';

    if (statusFilter && stockStatus !== statusFilter) continue;

    rows.push({
      _rowId: `i10-${part.id}`,
      _rowType: 'data',
      sku: part.sku,
      partNumber: part.partNumber,
      name: part.name,
      unit: part.unit,
      category: part.category,
      rackLocation: part.rackLocation,
      currentStock,
      costPrice: round2(part.costPrice),
      sellingPrice: round2(part.sellingPrice),
      stockValue: round2(currentStock * part.costPrice),
      lastPurchaseDate: tl.lastReceiptDate,
      lastSaleDate: tl.lastSaleDate,
      minReorderLevel: part.minReorderLevel,
      preferredVendor: part.preferredVendor,
      stockStatus,
    });
  }

  return { rows };
}

// I11: Item Sales Price (T7)
function runItemSalesPrice(ds: ReportDataSource, filters: ReportFilterValues): HandlerOutput {
  const priceListFilter = String(filters.price_list || 'All');
  const rows: ReportRow[] = [];

  const tiers: Array<{ name: 'Retail' | 'Fleet' | 'Wholesale'; factor: number }> = [
    { name: 'Retail', factor: 1.0 },
    { name: 'Fleet', factor: 0.95 },
    { name: 'Wholesale', factor: 0.9 },
  ];

  for (const part of filterParts(ds, filters)) {
    const activeTiers = priceListFilter === 'All' ? tiers : tiers.filter((t) => t.name === priceListFilter);
    for (const tier of activeTiers) {
      const sellingPrice = round2(part.sellingPrice * tier.factor);
      if (!inNumberRange(sellingPrice, filters.price_range)) continue;
      const vatRate = Number(part.vatRate ?? 13);
      const vatInclusivePrice = round2(sellingPrice * (1 + vatRate / 100));
      rows.push({
        _rowId: `i11-${part.id}-${tier.name}`,
        _rowType: 'data',
        sku: part.sku || part.partNumber,
        name: part.name,
        category: part.category,
        priceList: tier.name,
        sellingPrice,
        vatRate,
        vatInclusivePrice,
        lastUpdated: (part.lastRestockedDate || '').slice(0, 10),
      });
    }
  }

  return { rows };
}

// ============================================================================
// 7.5 SERVICE / CUSTOMER HANDLERS (V1 - V10, V12 - V14; V11 Blocked)
// ============================================================================

const getJobCardDate = (jc: JobCard): string =>
  (jc.arrivalDate || jc.createdAt || '').slice(0, 10);

const getJobCardBillType = (jc: JobCard): 'Free' | 'Warranty' | 'Insurance' | 'Paid' => {
  if (jc.serviceBillingType === 'Free Service' || jc.couponNumber) return 'Free';
  if (jc.isWarrantyClaim) return 'Warranty';
  if (jc.isInsuranceClaim) return 'Insurance';
  return 'Paid';
};

const computeJobCardAmounts = (jc: JobCard, partMap: Map<string, SparePart>) => {
  let laborSales = 0;
  let partsSales = 0;
  let lubeSales = 0;
  let totalHours = 0;
  let estHours = 0;

  for (const l of jc.laborItems || []) {
    const hrs = Number(l.hours ?? l.hoursEstimated ?? 1);
    const est = Number(l.hoursEstimated ?? l.hours ?? 1);
    const amt = Number(l.totalAmount ?? round2(hrs * (l.ratePerHour || 0)));
    laborSales += amt;
    totalHours += hrs;
    estHours += est;
  }
  for (const p of getJobCardParts(jc)) {
    const qty = Number(p.quantity || 0);
    const amt = Number(p.totalAmount ?? round2(qty * (p.unitPrice || 0) - (p.discount || 0)));
    const matched = partMap.get(p.partId) || partMap.get(norm(p.partNumber));
    if (matched?.category === 'Filters & Fluids' || /oil|lube|coolant|fluid|grease/i.test(p.name || p.partName || '')) {
      lubeSales += amt;
    } else {
      partsSales += amt;
    }
  }
  const taxableTotal = round2(laborSales + partsSales + lubeSales);
  const vatAmount = round2(taxableTotal * 0.13);
  const grandTotal = round2(taxableTotal + vatAmount);
  return {
    laborSales: round2(laborSales),
    partsSales: round2(partsSales),
    lubeSales: round2(lubeSales),
    taxableTotal,
    vatAmount,
    grandTotal,
    totalHours: round2(totalHours),
    estHours: round2(estHours),
  };
};

const buildPartLookup = (ds: ReportDataSource): Map<string, SparePart> => {
  const m = new Map<string, SparePart>();
  for (const p of ds.parts || []) {
    m.set(p.id, p);
    if (p.sku) m.set(norm(p.sku), p);
    if (p.partNumber) m.set(norm(p.partNumber), p);
  }
  return m;
};

// V1: Free Service Report (T7)
function runFreeServiceReport(ds: ReportDataSource, filters: ReportFilterValues): HandlerOutput {
  const { from, to } = getDateWindow(filters);
  const modelQ = norm(filters.model);
  const vinQ = norm(filters.vin_or_reg);
  const statusFilter = String(filters.status || '');
  const warrantyByJc = new Map((ds.warrantyClaims || []).map((w) => [w.jobCardId, w]));

  const rows: ReportRow[] = [];
  for (const jc of ds.jobCards || []) {
    const isFree = jc.serviceBillingType === 'Free Service' || Boolean(jc.couponNumber);
    if (!isFree) continue;
    const date = getJobCardDate(jc);
    if (!inRangeDate(date, from, to)) continue;
    const modelStr = `${jc.vehicle?.make || ''} ${jc.vehicle?.model || ''}`.trim();
    if (modelQ && !norm(modelStr).includes(modelQ)) continue;
    if (
      vinQ &&
      !norm(jc.vehicle?.registrationNumber).includes(vinQ) &&
      !norm(jc.vehicle?.chassisNumber || jc.vehicle?.vinNumber).includes(vinQ)
    ) {
      continue;
    }
    const isDone = jc.status === 'Delivered' || jc.status === 'Billed & Locked';
    const simpleStatus = isDone ? 'Done' : 'In Progress';
    if (statusFilter && simpleStatus !== statusFilter) continue;

    const claim = warrantyByJc.get(jc.id);
    rows.push({
      _rowId: `v1-${jc.id}`,
      _rowType: 'data',
      jobCardId: jc.id,
      date,
      jobCardNumber: jc.jobCardNumber,
      vehicleReg: jc.vehicle?.registrationNumber || '',
      model: modelStr,
      customerName: jc.customerName,
      couponNumber: jc.couponNumber || 'Free Service Coupon',
      odometer: Number(jc.inspection?.odometer ?? jc.vehicle?.odometerReading ?? 0),
      nextDueDate: (jc.nextServiceDueDate || jc.vehicle?.nextServiceDueDate || '').slice(0, 10),
      status: simpleStatus,
      oemClaimAmount: round2(claim?.totalClaimAmount || 0),
    });
  }

  return { rows };
}

// V2: Vehicle History (T7) — required vehicle_reg
function runVehicleHistory(ds: ReportDataSource, filters: ReportFilterValues): HandlerOutput {
  const { from, to } = getDateWindow(filters);
  const vehTarget = norm(filters.vehicle_reg);
  const jobTypeQ = norm(filters.job_type);
  const partMap = buildPartLookup(ds);
  const rows: ReportRow[] = [];

  for (const jc of ds.jobCards || []) {
    const date = getJobCardDate(jc);
    if (!inRangeDate(date, from, to)) continue;
    const regMatch = norm(jc.vehicle?.registrationNumber) === vehTarget || norm(jc.vehicle?.registrationNumber).includes(vehTarget);
    const vinMatch =
      norm(jc.vehicle?.chassisNumber || jc.vehicle?.vinNumber) === vehTarget ||
      norm(jc.vehicle?.id) === vehTarget;
    if (!regMatch && !vinMatch) continue;
    if (jobTypeQ && !norm(jc.serviceType).includes(jobTypeQ)) continue;

    const amts = computeJobCardAmounts(jc, partMap);
    const parts = getJobCardParts(jc);
    const warrantyFlag = jc.isWarrantyClaim
      ? 'Warranty'
      : jc.isInsuranceClaim
        ? 'Insurance'
        : jc.serviceBillingType === 'Free Service'
          ? 'Free Service'
          : 'Standard';

    rows.push({
      _rowId: `v2-${jc.id}`,
      _rowType: 'data',
      jobCardId: jc.id,
      date,
      jobCardNumber: jc.jobCardNumber,
      vehicleReg: jc.vehicle?.registrationNumber || '',
      odometer: Number(jc.inspection?.odometer ?? jc.vehicle?.odometerReading ?? 0),
      serviceType: jc.serviceType,
      complaints: (jc.inspection?.customerVoiceComplaints || []).join('; ') || 'Routine service',
      laborSummary: (jc.laborItems || []).map((l) => l.description).join(', ') || '-',
      partsCount: parts.reduce((s, p) => s + Number(p.quantity || 0), 0),
      laborAmount: amts.laborSales,
      partsAmount: round2(amts.partsSales + amts.lubeSales),
      totalAmount: amts.grandTotal,
      technicianName: jc.assignedTechnicianName || 'Unassigned',
      warrantyFlag,
    });
  }

  rows.sort((a, b) => String(a.date).localeCompare(String(b.date)));
  return { rows };
}

// V3: Job Type Stock Consumption (T8)
function runJobTypeStockConsumption(ds: ReportDataSource, filters: ReportFilterValues): HandlerOutput {
  const { from, to } = getDateWindow(filters);
  const jobTypeQ = norm(filters.job_type);
  const itemIds = asArray(filters.item_id);
  const modelQ = norm(filters.model);
  const partMap = buildPartLookup(ds);

  const agg = new Map<
    string,
    { jobType: string; partNumber: string; itemName: string; category: string; quantity: number; costValue: number; billedValue: number }
  >();

  for (const jc of ds.jobCards || []) {
    const date = getJobCardDate(jc);
    if (!inRangeDate(date, from, to)) continue;
    if (jobTypeQ && !norm(jc.serviceType).includes(jobTypeQ)) continue;
    const modelStr = `${jc.vehicle?.make || ''} ${jc.vehicle?.model || ''}`;
    if (modelQ && !norm(modelStr).includes(modelQ)) continue;

    for (const p of getJobCardParts(jc)) {
      const matched = partMap.get(p.partId) || partMap.get(norm(p.partNumber));
      if (itemIds.length > 0 && !itemIds.includes(p.partId) && !(matched && itemIds.includes(matched.id))) {
        continue;
      }
      const qty = Number(p.quantity || 0);
      if (qty <= 0) continue;
      const key = `${jc.serviceType}||${p.partId || p.partNumber}`;
      const existing = agg.get(key) || {
        jobType: jc.serviceType,
        partNumber: p.partNumber || matched?.sku || '-',
        itemName: p.name || p.partName || matched?.name || 'Spare Part',
        category: matched?.category || 'General',
        quantity: 0,
        costValue: 0,
        billedValue: 0,
      };
      existing.quantity = round2(existing.quantity + qty);
      existing.costValue = round2(existing.costValue + qty * (matched?.costPrice || 0));
      existing.billedValue = round2(
        existing.billedValue + Number(p.totalAmount ?? qty * (p.unitPrice || 0) - (p.discount || 0))
      );
      agg.set(key, existing);
    }
  }

  const rows: ReportRow[] = Array.from(agg.entries()).map(([k, v]) => ({
    _rowId: `v3-${k}`,
    _rowType: 'data',
    ...v,
  }));

  const byJobType = new Map<string, number>();
  for (const v of agg.values()) {
    byJobType.set(v.jobType, round2((byJobType.get(v.jobType) || 0) + v.billedValue));
  }
  const chartData = {
    primaryLabel: 'Billed Parts Value (NPR)',
    points: Array.from(byJobType.entries()).map(([name, primary]) => ({ name, primary })),
  };

  return { rows, chartData };
}

// V4: Job Type Wise Sales (T8)
function runJobTypeWiseSales(ds: ReportDataSource, filters: ReportFilterValues): HandlerOutput {
  const { from, to } = getDateWindow(filters);
  const jobTypeQ = norm(filters.job_type);
  const modelQ = norm(filters.model);
  const billTypeFilter = String(filters.bill_type || '');
  const partMap = buildPartLookup(ds);

  const agg = new Map<
    string,
    { jobCount: number; laborSales: number; partsSales: number; lubeSales: number; taxableTotal: number; vatAmount: number; grandTotal: number }
  >();

  for (const jc of ds.jobCards || []) {
    const date = getJobCardDate(jc);
    if (!inRangeDate(date, from, to)) continue;
    if (jobTypeQ && !norm(jc.serviceType).includes(jobTypeQ)) continue;
    const modelStr = `${jc.vehicle?.make || ''} ${jc.vehicle?.model || ''}`;
    if (modelQ && !norm(modelStr).includes(modelQ)) continue;
    if (billTypeFilter && getJobCardBillType(jc) !== billTypeFilter) continue;

    const amts = computeJobCardAmounts(jc, partMap);
    const cur = agg.get(jc.serviceType) || {
      jobCount: 0,
      laborSales: 0,
      partsSales: 0,
      lubeSales: 0,
      taxableTotal: 0,
      vatAmount: 0,
      grandTotal: 0,
    };
    cur.jobCount += 1;
    cur.laborSales = round2(cur.laborSales + amts.laborSales);
    cur.partsSales = round2(cur.partsSales + amts.partsSales);
    cur.lubeSales = round2(cur.lubeSales + amts.lubeSales);
    cur.taxableTotal = round2(cur.taxableTotal + amts.taxableTotal);
    cur.vatAmount = round2(cur.vatAmount + amts.vatAmount);
    cur.grandTotal = round2(cur.grandTotal + amts.grandTotal);
    agg.set(jc.serviceType, cur);
  }

  const rows: ReportRow[] = Array.from(agg.entries()).map(([jobType, v]) => ({
    _rowId: `v4-${jobType}`,
    _rowType: 'data',
    jobType,
    ...v,
  }));

  const chartData = {
    primaryLabel: 'Labour Sales',
    secondaryLabel: 'Parts & Lubes',
    points: Array.from(agg.entries()).map(([name, v]) => ({
      name,
      primary: v.laborSales,
      secondary: round2(v.partsSales + v.lubeSales),
    })),
  };

  return { rows, chartData };
}

// V5: Labour Revenue (T7)
function runLabourRevenue(ds: ReportDataSource, filters: ReportFilterValues): HandlerOutput {
  const { from, to } = getDateWindow(filters);
  const techIds = asArray(filters.technician_id);
  const labourQ = norm(filters.labour_code);
  const jobTypeQ = norm(filters.job_type);
  const billTypeFilter = String(filters.bill_type || '');
  const rows: ReportRow[] = [];

  for (const jc of ds.jobCards || []) {
    const date = getJobCardDate(jc);
    if (!inRangeDate(date, from, to)) continue;
    if (jobTypeQ && !norm(jc.serviceType).includes(jobTypeQ)) continue;
    const billType = getJobCardBillType(jc);
    if (billTypeFilter && billType !== billTypeFilter) continue;

    for (const l of jc.laborItems || []) {
      const tid = l.technicianId || jc.assignedTechnicianId || '';
      const tname = l.technicianName || jc.assignedTechnicianName || 'Unassigned';
      if (techIds.length > 0 && !techIds.includes(tid) && !techIds.some((id) => norm(id) === norm(tname))) {
        continue;
      }
      const code = l.code || l.serviceId || 'LABOUR';
      if (labourQ && !norm(code).includes(labourQ) && !norm(l.description).includes(labourQ)) continue;

      const hours = round2(Number(l.hours ?? l.hoursEstimated ?? 1));
      const rate = round2(Number(l.ratePerHour || 0));
      const amount = round2(Number(l.totalAmount ?? hours * rate));
      rows.push({
        _rowId: `v5-${jc.id}-${l.id}`,
        _rowType: 'data',
        date,
        jobCardNumber: jc.jobCardNumber,
        labourCode: code,
        description: l.description,
        technicianName: tname,
        billType,
        hours,
        rate,
        amount,
      });
    }
  }

  return { rows };
}

// V6: Service Summary (T8)
function runServiceSummary(ds: ReportDataSource, filters: ReportFilterValues): HandlerOutput {
  const { from, to } = getDateWindow(filters);
  const jobTypeQ = norm(filters.job_type);
  const groupBy = String(filters.group_by || 'month');
  const partMap = buildPartLookup(ds);

  const getPeriodKey = (iso: string): string => {
    if (groupBy === 'day') return iso.slice(0, 10);
    if (groupBy === 'week') {
      const d = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
      const day = d.getUTCDay();
      const start = new Date(d.getTime() - day * 86400000);
      return `Wk ${start.toISOString().slice(0, 10)}`;
    }
    return iso.slice(0, 7);
  };

  const agg = new Map<
    string,
    { openedCount: number; closedCount: number; pendingCount: number; vehicles: Set<string>; laborRevenue: number; partsRevenue: number; totalRevenue: number }
  >();

  for (const jc of ds.jobCards || []) {
    const date = getJobCardDate(jc);
    if (!inRangeDate(date, from, to)) continue;
    if (jobTypeQ && !norm(jc.serviceType).includes(jobTypeQ)) continue;

    const pk = getPeriodKey(date);
    const cur = agg.get(pk) || {
      openedCount: 0,
      closedCount: 0,
      pendingCount: 0,
      vehicles: new Set<string>(),
      laborRevenue: 0,
      partsRevenue: 0,
      totalRevenue: 0,
    };
    const isClosed = jc.status === 'Delivered' || jc.status === 'Billed & Locked';
    const amts = computeJobCardAmounts(jc, partMap);
    cur.openedCount += 1;
    if (isClosed) cur.closedCount += 1;
    else cur.pendingCount += 1;
    if (jc.vehicle?.registrationNumber) cur.vehicles.add(jc.vehicle.registrationNumber);
    cur.laborRevenue = round2(cur.laborRevenue + amts.laborSales);
    cur.partsRevenue = round2(cur.partsRevenue + amts.partsSales + amts.lubeSales);
    cur.totalRevenue = round2(cur.totalRevenue + amts.grandTotal);
    agg.set(pk, cur);
  }

  const sortedKeys = Array.from(agg.keys()).sort();
  const rows: ReportRow[] = sortedKeys.map((pk) => {
    const v = agg.get(pk)!;
    return {
      _rowId: `v6-${pk}`,
      _rowType: 'data',
      periodLabel: pk,
      openedCount: v.openedCount,
      closedCount: v.closedCount,
      pendingCount: v.pendingCount,
      vehiclesServiced: v.vehicles.size,
      laborRevenue: v.laborRevenue,
      partsRevenue: v.partsRevenue,
      totalRevenue: v.totalRevenue,
      avgTicket: v.openedCount > 0 ? round2(v.totalRevenue / v.openedCount) : 0,
    };
  });

  const chartData = {
    primaryLabel: 'Total Revenue (NPR)',
    secondaryLabel: 'Labour Revenue',
    points: rows.map((r) => ({
      name: String(r.periodLabel),
      primary: Number(r.totalRevenue || 0),
      secondary: Number(r.laborRevenue || 0),
    })),
  };

  return { rows, chartData };
}

// V7: Service Report (T7)
function runServiceReport(ds: ReportDataSource, filters: ReportFilterValues): HandlerOutput {
  const { from, to } = getDateWindow(filters);
  const jcQ = norm(filters.jc_no);
  const vinQ = norm(filters.vin_or_reg);
  const techIds = asArray(filters.technician_id);
  const jobTypeQ = norm(filters.job_type);
  const jcStatuses = asArray(filters.jc_status);
  const payStatuses = asArray(filters.payment_status);

  const partMap = buildPartLookup(ds);
  const invByJc = new Map<string, { billNo: string; paymentStatus: string; netTotal: number }>();
  for (const doc of getUnifiedCustomerInvoices(ds)) {
    const jcId = doc.rawIrd?.jobCardId;
    const jcNo = doc.rawIrd?.jobCardNumber || doc.rawManual?.sourceRefNumber;
    if (jcId) invByJc.set(jcId, { billNo: doc.billNo, paymentStatus: doc.paymentStatus, netTotal: doc.netTotal });
    if (jcNo) invByJc.set(jcNo, { billNo: doc.billNo, paymentStatus: doc.paymentStatus, netTotal: doc.netTotal });
  }

  const rows: ReportRow[] = [];
  for (const jc of ds.jobCards || []) {
    const inDate = getJobCardDate(jc);
    if (!inRangeDate(inDate, from, to)) continue;
    if (jcQ && !norm(jc.jobCardNumber).includes(jcQ)) continue;
    if (
      vinQ &&
      !norm(jc.vehicle?.registrationNumber).includes(vinQ) &&
      !norm(jc.vehicle?.chassisNumber || jc.vehicle?.vinNumber).includes(vinQ)
    ) {
      continue;
    }
    if (!matchCustomerFilter(jc.customerId, jc.customerName, filters.customer_id, ds)) continue;
    if (
      techIds.length > 0 &&
      !techIds.includes(jc.assignedTechnicianId || '') &&
      !techIds.some((t) => norm(t) === norm(jc.assignedTechnicianName))
    ) {
      continue;
    }
    if (jobTypeQ && !norm(jc.serviceType).includes(jobTypeQ)) continue;
    if (jcStatuses.length > 0 && !jcStatuses.includes(jc.status)) continue;

    const inv = invByJc.get(jc.id) || invByJc.get(jc.jobCardNumber);
    const paymentStatus = inv?.paymentStatus || 'Unbilled';
    if (payStatuses.length > 0 && !payStatuses.includes(paymentStatus)) continue;

    const amts = computeJobCardAmounts(jc, partMap);
    rows.push({
      _rowId: `v7-${jc.id}`,
      _rowType: 'data',
      jobCardId: jc.id,
      jobCardNumber: jc.jobCardNumber,
      inDate,
      outDate: (jc.actualDeliveredTime || '').slice(0, 10),
      vehicleReg: jc.vehicle?.registrationNumber || '',
      vehicleModel: `${jc.vehicle?.make || ''} ${jc.vehicle?.model || ''}`.trim(),
      customerName: jc.customerName,
      odometer: Number(jc.inspection?.odometer ?? jc.vehicle?.odometerReading ?? 0),
      technicianName: jc.assignedTechnicianName || 'Unassigned',
      serviceType: jc.serviceType,
      totalAmount: inv?.netTotal ?? amts.grandTotal,
      status: jc.status,
      invoiceNumber: inv?.billNo || jc.invoiceNumber || '-',
      paymentStatus,
    });
  }

  return { rows };
}

// V8: Cost & Time Estimation (T8)
function runCostTimeEstimation(ds: ReportDataSource, filters: ReportFilterValues): HandlerOutput {
  const { from, to } = getDateWindow(filters);
  const jcQ = norm(filters.jc_no);
  const modelQ = norm(filters.model);
  const jobTypeQ = norm(filters.job_type);
  const varianceOnly = filters.variance_only === true || filters.variance_only === 'true';

  const partMap = buildPartLookup(ds);
  const quoteByJc = new Map((ds.partsQuotations || []).filter((q) => q.jobCardId).map((q) => [q.jobCardId!, q]));
  const quoteByJcNo = new Map((ds.partsQuotations || []).filter((q) => q.jobCardNumber).map((q) => [q.jobCardNumber!, q]));

  const rows: ReportRow[] = [];
  for (const jc of ds.jobCards || []) {
    const date = getJobCardDate(jc);
    if (!inRangeDate(date, from, to)) continue;
    if (jcQ && !norm(jc.jobCardNumber).includes(jcQ)) continue;
    const modelStr = `${jc.vehicle?.make || ''} ${jc.vehicle?.model || ''}`.trim();
    if (modelQ && !norm(modelStr).includes(modelQ)) continue;
    if (jobTypeQ && !norm(jc.serviceType).includes(jobTypeQ)) continue;

    const amts = computeJobCardAmounts(jc, partMap);
    const quote = quoteByJc.get(jc.id) || quoteByJcNo.get(jc.jobCardNumber);
    const estHours = quote?.laborItems?.length
      ? round2(quote.laborItems.reduce((s, l) => s + Number(l.hours || 0), 0))
      : amts.estHours;
    const actHours = amts.totalHours;
    const hourVariance = round2(actHours - estHours);

    const estTotal = quote ? round2(quote.grandTotal) : amts.grandTotal;
    const actTotal = amts.grandTotal;
    const costVariance = round2(actTotal - estTotal);
    const variancePct = estTotal > 0 ? round2((costVariance / estTotal) * 100) : 0;

    if (varianceOnly && Math.abs(hourVariance) < 0.01 && Math.abs(costVariance) < 0.01) continue;

    rows.push({
      _rowId: `v8-${jc.id}`,
      _rowType: 'data',
      jobCardNumber: jc.jobCardNumber,
      date,
      vehicleModel: modelStr,
      serviceType: jc.serviceType,
      estHours,
      actHours,
      hourVariance,
      estTotal,
      actTotal,
      costVariance,
      variancePct,
    });
  }

  return { rows };
}

// V9: Same Day Delivery (T8)
function runSameDayDelivery(ds: ReportDataSource, filters: ReportFilterValues): HandlerOutput {
  const { from, to } = getDateWindow(filters);
  const jobTypeQ = norm(filters.job_type);
  const sameDayFilter = String(filters.same_day_filter || '');

  let totalDelivered = 0;
  let sameDayCount = 0;
  let totalTurnaround = 0;
  const rows: ReportRow[] = [];

  for (const jc of ds.jobCards || []) {
    const inDate = getJobCardDate(jc);
    if (!inRangeDate(inDate, from, to)) continue;
    if (jobTypeQ && !norm(jc.serviceType).includes(jobTypeQ)) continue;

    const outIso = jc.actualDeliveredTime || (jc.status === 'Delivered' ? jc.lockedAt : undefined);
    if (!outIso) continue;
    const outDate = outIso.slice(0, 10);
    const isSameDay = inDate === outDate;
    const inTs = new Date(jc.createdAt || `${inDate}T09:00:00Z`).getTime();
    const outTs = new Date(outIso).getTime();
    const turnaroundHours =
      Number.isFinite(inTs) && Number.isFinite(outTs) && outTs >= inTs
        ? round2((outTs - inTs) / 3600000)
        : isSameDay
          ? 4
          : Math.max(24, daysPastReference(inDate, outDate) * 24);

    totalDelivered += 1;
    if (isSameDay) sameDayCount += 1;
    totalTurnaround += turnaroundHours;

    if (sameDayFilter === 'same_day' && !isSameDay) continue;
    if (sameDayFilter === 'multi_day' && isSameDay) continue;

    rows.push({
      _rowId: `v9-${jc.id}`,
      _rowType: 'data',
      jobCardNumber: jc.jobCardNumber,
      vehicleReg: jc.vehicle?.registrationNumber || '',
      customerName: jc.customerName,
      serviceType: jc.serviceType,
      inDate,
      outDate,
      turnaroundHours,
      sameDayLabel: isSameDay ? 'Same Day' : 'Multi-Day',
    });
  }

  const sameDayPct = totalDelivered > 0 ? round2((sameDayCount / totalDelivered) * 100) : 0;
  const avgTurnaround = totalDelivered > 0 ? round2(totalTurnaround / totalDelivered) : 0;

  return {
    rows,
    summaryCards: [
      { label: 'Delivered Vehicles', value: totalDelivered, tone: 'neutral' },
      { label: 'Same-Day Delivered', value: sameDayCount, tone: 'success' },
      { label: 'Same-Day Rate', value: `${sameDayPct}%`, tone: sameDayPct >= 70 ? 'success' : 'warning' },
      { label: 'Avg Turnaround', value: `${avgTurnaround} hrs`, tone: 'primary' },
    ],
    chartData: {
      primaryLabel: 'Vehicles',
      points: [
        { name: 'Same Day', primary: sameDayCount },
        { name: 'Multi-Day', primary: totalDelivered - sameDayCount },
      ],
    },
  };
}

// V10: Workshop Progress / Performance (T8)
function runWorkshopProgressPerformance(ds: ReportDataSource, filters: ReportFilterValues): HandlerOutput {
  const { from, to } = getDateWindow(filters);
  const techIds = asArray(filters.technician_id);
  const bayNumbers = asArray(filters.bay_number);
  const overdueOnly = filters.overdue_only === true || filters.overdue_only === 'true';
  const partMap = buildPartLookup(ds);
  const nowTs = Date.now();

  const stageAgg = new Map<string, { count: number; totalHrs: number; hrsCount: number; onTime: number; evaluated: number; billedValue: number }>();
  let totalJcs = 0;

  for (const jc of ds.jobCards || []) {
    const inDate = getJobCardDate(jc);
    if (!inRangeDate(inDate, from, to)) continue;
    if (
      techIds.length > 0 &&
      !techIds.includes(jc.assignedTechnicianId || '') &&
      !techIds.some((t) => norm(t) === norm(jc.assignedTechnicianName))
    ) {
      continue;
    }
    if (bayNumbers.length > 0 && !bayNumbers.includes(jc.bayNumber)) continue;

    const estTs = jc.estimatedCompletionTime ? new Date(jc.estimatedCompletionTime).getTime() : NaN;
    const actTs = jc.actualDeliveredTime ? new Date(jc.actualDeliveredTime).getTime() : NaN;
    const isPastEst = Number.isFinite(estTs) && (Number.isFinite(actTs) ? actTs > estTs : nowTs > estTs);
    if (overdueOnly && !isPastEst) continue;

    totalJcs += 1;
    const amts = computeJobCardAmounts(jc, partMap);
    const stage = jc.status || 'Unknown';
    const cur = stageAgg.get(stage) || { count: 0, totalHrs: 0, hrsCount: 0, onTime: 0, evaluated: 0, billedValue: 0 };
    cur.count += 1;
    cur.billedValue = round2(cur.billedValue + amts.grandTotal);
    const inTs = new Date(jc.createdAt || `${inDate}T09:00:00Z`).getTime();
    if (Number.isFinite(inTs) && Number.isFinite(actTs) && actTs >= inTs) {
      cur.totalHrs += (actTs - inTs) / 3600000;
      cur.hrsCount += 1;
    }
    if (Number.isFinite(estTs)) {
      cur.evaluated += 1;
      if (!isPastEst) cur.onTime += 1;
    }
    stageAgg.set(stage, cur);
  }

  const rows: ReportRow[] = Array.from(stageAgg.entries()).map(([stage, v]) => ({
    _rowId: `v10-${stage}`,
    _rowType: 'data',
    stage,
    jobCount: v.count,
    sharePct: totalJcs > 0 ? round2((v.count / totalJcs) * 100) : 0,
    avgTurnaroundHrs: v.hrsCount > 0 ? round2(v.totalHrs / v.hrsCount) : 0,
    onTimePct: v.evaluated > 0 ? round2((v.onTime / v.evaluated) * 100) : 100,
    billedValue: v.billedValue,
  }));

  const bays = ds.bays || [];
  const activeBays = bays.filter((b) => b.status !== 'Maintenance');
  const occupiedBays = bays.filter((b) => b.status === 'Occupied');
  const bayUtilPct = activeBays.length > 0 ? round2((occupiedBays.length / activeBays.length) * 100) : 0;

  return {
    rows,
    summaryCards: [
      { label: 'Total Job Cards', value: totalJcs, tone: 'primary' },
      { label: 'Active Bays', value: `${occupiedBays.length} / ${activeBays.length}`, tone: 'neutral', subtext: `${bays.filter((b) => b.status === 'Maintenance').length} under maintenance` },
      { label: 'Bay Utilization', value: `${bayUtilPct}%`, tone: bayUtilPct >= 60 ? 'success' : 'warning' },
    ],
    chartData: {
      primaryLabel: 'Job Cards',
      points: rows.map((r) => ({ name: String(r.stage), primary: Number(r.jobCount || 0) })),
    },
  };
}

// V12: Spare & Lube Performance (T8)
function runSpareLubePerformance(ds: ReportDataSource, filters: ReportFilterValues): HandlerOutput {
  const { from, to } = getDateWindow(filters);
  const groupFilter = String(filters.item_group || '');
  const itemIds = asArray(filters.item_id);
  const jobTypeQ = norm(filters.job_type);
  const partMap = buildPartLookup(ds);

  const agg = new Map<
    string,
    { partNumber: string; itemName: string; itemGroup: 'Spare' | 'Lube'; jcs: Set<string>; quantity: number; revenue: number; cost: number }
  >();

  for (const jc of ds.jobCards || []) {
    const date = getJobCardDate(jc);
    if (!inRangeDate(date, from, to)) continue;
    if (jobTypeQ && !norm(jc.serviceType).includes(jobTypeQ)) continue;

    for (const p of getJobCardParts(jc)) {
      const matched = partMap.get(p.partId) || partMap.get(norm(p.partNumber));
      if (itemIds.length > 0 && !itemIds.includes(p.partId) && !(matched && itemIds.includes(matched.id))) continue;
      const isLube =
        matched?.category === 'Filters & Fluids' ||
        /oil|lube|coolant|fluid|grease/i.test(p.name || p.partName || '');
      const itemGroup: 'Spare' | 'Lube' = isLube ? 'Lube' : 'Spare';
      if (groupFilter && itemGroup !== groupFilter) continue;

      const qty = Number(p.quantity || 0);
      if (qty <= 0) continue;
      const key = p.partId || p.partNumber || norm(p.name || p.partName);
      const cur = agg.get(key) || {
        partNumber: p.partNumber || matched?.sku || '-',
        itemName: p.name || p.partName || matched?.name || 'Spare Part',
        itemGroup,
        jcs: new Set<string>(),
        quantity: 0,
        revenue: 0,
        cost: 0,
      };
      cur.jcs.add(jc.id);
      cur.quantity = round2(cur.quantity + qty);
      cur.revenue = round2(cur.revenue + Number(p.totalAmount ?? qty * (p.unitPrice || 0) - (p.discount || 0)));
      cur.cost = round2(cur.cost + qty * (matched?.costPrice || 0));
      agg.set(key, cur);
    }
  }

  const rows: ReportRow[] = Array.from(agg.entries()).map(([k, v]) => {
    const margin = round2(v.revenue - v.cost);
    const marginPct = v.revenue > 0 ? round2((margin / v.revenue) * 100) : 0;
    const jobCardsCount = v.jcs.size;
    return {
      _rowId: `v12-${k}`,
      _rowType: 'data',
      partNumber: v.partNumber,
      itemName: v.itemName,
      itemGroup: v.itemGroup,
      jobCardsCount,
      quantity: v.quantity,
      qtyPerJc: jobCardsCount > 0 ? round2(v.quantity / jobCardsCount) : 0,
      revenue: v.revenue,
      cost: v.cost,
      margin,
      marginPct,
    };
  });

  const spareRev = rows.filter((r) => r.itemGroup === 'Spare').reduce((s, r) => s + Number(r.revenue || 0), 0);
  const lubeRev = rows.filter((r) => r.itemGroup === 'Lube').reduce((s, r) => s + Number(r.revenue || 0), 0);

  return {
    rows,
    chartData: {
      primaryLabel: 'Revenue (NPR)',
      points: [
        { name: 'Spare Parts', primary: round2(spareRev) },
        { name: 'Lubricants & Fluids', primary: round2(lubeRev) },
      ],
    },
  };
}

// V13: Labour Performance (T8)
function runLabourPerformance(ds: ReportDataSource, filters: ReportFilterValues): HandlerOutput {
  const { from, to } = getDateWindow(filters);
  const techIds = asArray(filters.technician_id);
  const jobTypeQ = norm(filters.job_type);

  const techMap = new Map((ds.technicians || []).map((t) => [t.id, t]));
  const techByName = new Map((ds.technicians || []).map((t) => [norm(t.name), t]));

  // Track vehicle visits to flag repeat visits within 30 days as rework
  const visitsByReg = new Map<string, Array<{ date: string; jcId: string; techKey: string }>>();
  const filteredJcs = (ds.jobCards || [])
    .filter((jc) => inRangeDate(getJobCardDate(jc), from, to))
    .filter((jc) => !jobTypeQ || norm(jc.serviceType).includes(jobTypeQ))
    .sort((a, b) => getJobCardDate(a).localeCompare(getJobCardDate(b)));

  const reworkJcIds = new Set<string>();
  for (const jc of filteredJcs) {
    const reg = norm(jc.vehicle?.registrationNumber);
    const date = getJobCardDate(jc);
    if (!reg) continue;
    const prev = visitsByReg.get(reg) || [];
    if (prev.length > 0) {
      const last = prev[prev.length - 1];
      const gap = daysPastReference(last.date, date);
      if (gap >= 0 && gap <= 30 && jc.serviceType !== 'Periodic Maintenance Service') {
        reworkJcIds.add(jc.id);
      }
    }
    prev.push({ date, jcId: jc.id, techKey: jc.assignedTechnicianId || norm(jc.assignedTechnicianName) });
    visitsByReg.set(reg, prev);
  }

  const agg = new Map<
    string,
    { technicianName: string; specialization: string; jobsCompleted: number; clockedHours: number; billedHours: number; labourRevenue: number; reworkCount: number }
  >();

  for (const t of ds.technicians || []) {
    if (techIds.length > 0 && !techIds.includes(t.id) && !techIds.some((id) => norm(id) === norm(t.name))) continue;
    agg.set(t.id, {
      technicianName: t.name,
      specialization: t.specialization || 'General Service',
      jobsCompleted: 0,
      clockedHours: 0,
      billedHours: 0,
      labourRevenue: 0,
      reworkCount: 0,
    });
  }

  for (const jc of filteredJcs) {
    const jcTechId = jc.assignedTechnicianId || techByName.get(norm(jc.assignedTechnicianName))?.id || 'unassigned';
    const jcTechName = jc.assignedTechnicianName || techMap.get(jcTechId)?.name || 'Unassigned';
    if (techIds.length > 0 && !techIds.includes(jcTechId) && !techIds.some((id) => norm(id) === norm(jcTechName))) {
      continue;
    }

    const cur = agg.get(jcTechId) || {
      technicianName: jcTechName,
      specialization: techMap.get(jcTechId)?.specialization || 'General',
      jobsCompleted: 0,
      clockedHours: 0,
      billedHours: 0,
      labourRevenue: 0,
      reworkCount: 0,
    };

    if (jc.status === 'Delivered' || jc.status === 'Billed & Locked' || jc.status === 'Ready for Billing') {
      cur.jobsCompleted += 1;
    }
    if (reworkJcIds.has(jc.id)) {
      cur.reworkCount += 1;
    }

    for (const l of jc.laborItems || []) {
      const est = Number(l.hoursEstimated ?? l.hours ?? 1);
      const billed = Number(l.hours ?? l.hoursEstimated ?? 1);
      const amt = Number(l.totalAmount ?? round2(billed * (l.ratePerHour || 0)));
      cur.clockedHours = round2(cur.clockedHours + est);
      cur.billedHours = round2(cur.billedHours + billed);
      cur.labourRevenue = round2(cur.labourRevenue + amt);
    }

    agg.set(jcTechId, cur);
  }

  const rows: ReportRow[] = Array.from(agg.entries()).map(([id, v]) => ({
    _rowId: `v13-${id}`,
    _rowType: 'data',
    technicianName: v.technicianName,
    specialization: v.specialization,
    jobsCompleted: v.jobsCompleted,
    clockedHours: v.clockedHours,
    billedHours: v.billedHours,
    efficiencyPct: v.clockedHours > 0 ? round2((v.billedHours / v.clockedHours) * 100) : 0,
    labourRevenue: v.labourRevenue,
    reworkCount: v.reworkCount,
  }));

  const chartData = {
    primaryLabel: 'Labour Revenue (NPR)',
    points: rows.map((r) => ({ name: String(r.technicianName), primary: Number(r.labourRevenue || 0) })),
  };

  return { rows, chartData };
}

// V14: Service Reminder Report (T7) — phone gated by reports.view_contact_details
function runServiceReminderReport(ds: ReportDataSource, filters: ReportFilterValues): HandlerOutput {
  const { from, to } = getDateWindow(filters);
  const hasDateFilter = Boolean(filters.date_from && filters.date_to);
  const modelQ = norm(filters.model);
  const statusFilter = String(filters.reminder_status || '');
  const today = new Date().toISOString().slice(0, 10);

  const scheduledRegs = new Set(
    (ds.appointments || [])
      .filter((a) => a.status === 'Scheduled')
      .map((a) => norm(a.vehicleReg))
  );
  const notifiedRegs = new Set(
    (ds.readyNotifications || []).map((n) => norm(n.vehicleReg))
  );

  const rows: ReportRow[] = [];

  for (const c of ds.customers || []) {
    if (!matchCustomerFilter(c.id, c.name, filters.customer_id, ds)) continue;
    for (const v of c.vehicles || []) {
      const modelStr = `${v.make || ''} ${v.model || ''}`.trim();
      if (modelQ && !norm(modelStr).includes(modelQ)) continue;

      const lastServiceDate = (v.lastServiceDate || c.lastVisit || '').slice(0, 10);
      let nextDueDate = (v.nextServiceDueDate || '').slice(0, 10);
      if (!nextDueDate && lastServiceDate) {
        const dt = new Date(`${lastServiceDate}T00:00:00Z`);
        dt.setUTCDate(dt.getUTCDate() + 180); // standard 6-month service interval
        nextDueDate = dt.toISOString().slice(0, 10);
      }
      if (!nextDueDate) continue;
      if (hasDateFilter && !inRangeDate(nextDueDate, from, to)) continue;

      const daysOverdue = daysPastReference(nextDueDate, today);
      if (!inNumberRange(daysOverdue, filters.days_overdue)) continue;

      const regKey = norm(v.registrationNumber);
      let reminderStatus = 'Due Soon';
      if (scheduledRegs.has(regKey)) reminderStatus = 'Scheduled';
      else if (notifiedRegs.has(regKey) && daysOverdue <= 0) reminderStatus = 'Notified';
      else if (daysOverdue > 0) reminderStatus = 'Overdue';
      else if (daysOverdue >= -30) reminderStatus = 'Due Soon';
      else reminderStatus = 'Scheduled';

      if (statusFilter && reminderStatus !== statusFilter) continue;

      const lastOdometer = Number(v.odometerReading || 0);
      const nextDueKm = Number(v.nextServiceDueKm || (lastOdometer > 0 ? lastOdometer + 5000 : 5000));

      rows.push({
        _rowId: `v14-${c.id}-${v.id}`,
        _rowType: 'data',
        customerId: c.id,
        vehicleReg: v.registrationNumber,
        vehicleModel: modelStr,
        customerName: c.name,
        phone: c.phone || '-',
        lastServiceDate,
        lastOdometer,
        nextDueDate,
        nextDueKm,
        daysOverdue: Math.max(0, daysOverdue),
        reminderStatus,
      });
    }
  }

  rows.sort((a, b) => Number(b.daysOverdue || 0) - Number(a.daysOverdue || 0));
  return { rows };
}

export const INVENTORY_SERVICE_HANDLERS: Record<
  string,
  (ds: ReportDataSource, filters: ReportFilterValues) => HandlerOutput
> = {
  // Inventory (I1 - I11)
  'inventory.stock_summary_details': runStockSummaryDetails,
  'inventory.available_inventory': runAvailableInventory,
  'inventory.item_age_value': runItemAgeValue,
  'inventory.item_age_qty': runItemAgeQty,
  'inventory.abc_analysis': runAbcAnalysis,
  'inventory.closing_stock': runInventoryClosingStock,
  'inventory.inventory_valuation': runInventoryValuation,
  'inventory.item_stock_movement': runItemStockMovement,
  'inventory.item_stock_ledger': runItemStockLedger,
  'inventory.stock_report_detail': runStockReportDetail,
  'inventory.item_sales_price': runItemSalesPrice,
  // Service (V1 - V10, V12 - V14)
  'service.free_service_report': runFreeServiceReport,
  'service.vehicle_history': runVehicleHistory,
  'service.job_type_stock_consumption': runJobTypeStockConsumption,
  'service.job_type_wise_sales': runJobTypeWiseSales,
  'service.labour_revenue': runLabourRevenue,
  'service.service_summary': runServiceSummary,
  'service.service_report': runServiceReport,
  'service.cost_time_estimation': runCostTimeEstimation,
  'service.same_day_delivery': runSameDayDelivery,
  'service.workshop_progress_performance': runWorkshopProgressPerformance,
  'service.spare_lube_performance': runSpareLubePerformance,
  'service.labour_performance': runLabourPerformance,
  'service.service_reminder_report': runServiceReminderReport,
};
