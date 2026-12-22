/**
 * FIFO Costing, Manufacturing (BOM + Production Runs), FEFO Batch/Expiry & Serial/IMEI Engine
 */

import type {
  BillOfMaterial,
  GLJournalEntry,
  ProductionRun,
  SerialUnitRecord,
  SparePart,
  StockBatch,
} from '../types';
import { generateUniqueId, round2 } from './accountingEngine';
import { adToBs } from './nepaliDate';

export interface FifoValuationRow {
  partId: string;
  sku: string;
  name: string;
  currentStock: number;
  fifoUnitCost: number;
  fifoStockValue: number;
  retailValue: number;
  trackingMode: 'quantity' | 'batch_expiry' | 'serial_imei';
}

/**
 * Computes real FIFO unit cost & valuation from a part's chronological purchase history
 * and active stock batches (falls back cleanly to part.costPrice when no purchase layers exist).
 */
export function computePartFifoValuation(part: SparePart, batches: StockBatch[] = []): FifoValuationRow {
  const partBatches = batches
    .filter((b) => b.partId === part.id && b.remainingQty > 0 && b.status === 'Active')
    .sort((a, b) => a.receivedDateAd.localeCompare(b.receivedDateAd));

  if (partBatches.length > 0) {
    const qty = partBatches.reduce((s, b) => s + b.remainingQty, 0);
    const val = round2(partBatches.reduce((s, b) => s + b.remainingQty * b.unitCost, 0));
    const unitCost = qty > 0 ? round2(val / qty) : part.costPrice;
    return {
      partId: part.id,
      sku: part.sku,
      name: part.name,
      currentStock: qty,
      fifoUnitCost: unitCost,
      fifoStockValue: val,
      retailValue: round2(qty * (part.sellingPrice || 0)),
      trackingMode: part.trackingMode || 'quantity',
    };
  }

  const history = [...(part.purchaseHistory || [])].sort((a, b) => b.date.localeCompare(a.date));
  let remaining = Math.max(0, part.currentStock || 0);
  let fifoVal = 0;

  // Remaining stock under FIFO comes from the MOST RECENT purchase layers!
  for (const layer of history) {
    if (remaining <= 0) break;
    const take = Math.min(remaining, Math.max(0, layer.quantity || 0));
    fifoVal += take * (layer.unitCost || part.costPrice || 0);
    remaining -= take;
  }
  if (remaining > 0) {
    fifoVal += remaining * (part.costPrice || 0);
  }
  const stockQty = Math.max(0, part.currentStock || 0);
  const unitCost = stockQty > 0 ? round2(fifoVal / stockQty) : round2(part.costPrice || 0);

  return {
    partId: part.id,
    sku: part.sku,
    name: part.name,
    currentStock: stockQty,
    fifoUnitCost: unitCost,
    fifoStockValue: round2(fifoVal),
    retailValue: round2(stockQty * (part.sellingPrice || 0)),
    trackingMode: part.trackingMode || 'quantity',
  };
}

/**
 * Checks if a batch is expired on or before today (AD YYYY-MM-DD).
 */
export function isBatchExpired(expiryDateAd: string, asOfAd = new Date().toISOString().slice(0, 10)): boolean {
  if (!expiryDateAd) return false;
  return expiryDateAd <= asOfAd;
}

export function daysUntilExpiry(expiryDateAd: string, asOfAd = new Date().toISOString().slice(0, 10)): number {
  if (!expiryDateAd) return 9999;
  const diff = new Date(expiryDateAd).getTime() - new Date(asOfAd).getTime();
  return Math.ceil(diff / (1000 * 60 * 60 * 24));
}

/**
 * FEFO (First-Expired-First-Out) batch allocation — strictly skips expired batches!
 */
export function allocateFefoBatches(
  partId: string,
  requiredQty: number,
  batches: StockBatch[],
  asOfAd = new Date().toISOString().slice(0, 10)
): {
  ok: boolean;
  error?: string;
  picks: { batchId: string; batchNumber: string; expiryDate: string; qty: number; unitCost: number }[];
} {
  const candidates = batches
    .filter(
      (b) =>
        b.partId === partId &&
        b.status === 'Active' &&
        b.remainingQty > 0 &&
        !isBatchExpired(b.expiryDate, asOfAd)
    )
    .sort((a, b) => a.expiryDate.localeCompare(b.expiryDate));

  let left = requiredQty;
  const picks: { batchId: string; batchNumber: string; expiryDate: string; qty: number; unitCost: number }[] = [];

  for (const batch of candidates) {
    if (left <= 0) break;
    const take = Math.min(left, batch.remainingQty);
    picks.push({
      batchId: batch.id,
      batchNumber: batch.batchNumber,
      expiryDate: batch.expiryDate,
      qty: take,
      unitCost: batch.unitCost,
    });
    left -= take;
  }

  if (left > 0) {
    const expiredAvailable = batches
      .filter((b) => b.partId === partId && b.remainingQty > 0 && isBatchExpired(b.expiryDate, asOfAd))
      .reduce((s, b) => s + b.remainingQty, 0);
    return {
      ok: false,
      error:
        expiredAvailable > 0
          ? `Insufficient unexpired stock — ${expiredAvailable} units are expired and blocked from sale/production.`
          : `Insufficient active batch stock (short by ${left} units).`,
      picks: [],
    };
  }

  return { ok: true, picks };
}

/**
 * Computes warranty end date AD given sale date AD and warranty months.
 */
export function computeWarrantyEndDate(saleDateAd: string, warrantyMonths: number): string {
  const dt = new Date(saleDateAd || new Date().toISOString().slice(0, 10));
  dt.setMonth(dt.getMonth() + Math.max(0, warrantyMonths || 0));
  return dt.toISOString().slice(0, 10);
}

/**
 * Checks whether a serial/IMEI already exists in stock (cannot be in stock twice).
 */
export function isSerialAlreadyInStock(serialNumber: string, serialUnits: SerialUnitRecord[]): boolean {
  const clean = serialNumber.trim().toLowerCase();
  if (!clean) return false;
  return serialUnits.some(
    (u) =>
      u.serialNumber.trim().toLowerCase() === clean &&
      (u.status === 'In Stock' || u.status === 'Returned to Stock')
  );
}

/**
 * Builds Double-Entry GL Journal Voucher for a Production Run:
 *   Dr 1310 Finished Goods Inventory (Total Material FIFO Cost + Overhead)
 *   Cr 1300 Raw Materials / Spare Parts Inventory (Total Material FIFO Cost)
 *   Cr 5030 Manufacturing Overhead Absorbed (Total Overhead Cost, if > 0)
 */
export function buildProductionRunJournalEntry(
  run: ProductionRun,
  existingEntriesCount: number,
  actorName = 'Production'
): GLJournalEntry | null {
  if (run.totalFinishedCost <= 0) return null;
  const lines: GLJournalEntry['lines'] = [
    {
      accountCode: '1310',
      accountName: 'Finished Goods Inventory',
      debit: round2(run.totalFinishedCost),
      credit: 0,
    },
    {
      accountCode: '1300',
      accountName: 'Inventory / Raw Materials Stock',
      debit: 0,
      credit: round2(run.totalMaterialCost),
    },
  ];
  if (run.totalOverheadCost > 0) {
    lines.push({
      accountCode: '5030',
      accountName: 'Manufacturing Overhead Absorbed',
      debit: 0,
      credit: round2(run.totalOverheadCost),
    });
  }

  return {
    id: generateUniqueId('JV-MFG'),
    entryNumber: `JV-MFG-${String(existingEntriesCount + 1).padStart(4, '0')}`,
    date: run.dateAd,
    sourceDocument: run.runNumber,
    documentSource: 'manual_journal',
    postingKey: `production_run:${run.id}`,
    voucherType: 'Journal',
    narration: `Production Run ${run.runNumber}: ${run.quantityProduced} × ${run.finishedPartName} (BOM ${run.bomCode})`,
    createdBy: actorName,
    createdAt: new Date().toISOString(),
    lines,
    totalAmount: round2(run.totalFinishedCost),
  };
}

export function buildProductionSummaryCsv(runs: ProductionRun[]): string {
  const headers = [
    'Run #',
    'Date (BS)',
    'Date (AD)',
    'BOM Code',
    'Finished Item',
    'Qty Produced',
    'Material Cost (FIFO)',
    'Overhead Cost',
    'Unit Cost',
    'Total Cost',
    'Output Batch',
    'JV Ref',
  ];
  const rows = runs.map((r) => [
    r.runNumber,
    r.dateBs,
    r.dateAd,
    r.bomCode,
    `"${r.finishedPartName.replace(/"/g, '""')}"`,
    String(r.quantityProduced),
    r.totalMaterialCost.toFixed(2),
    r.totalOverheadCost.toFixed(2),
    r.unitFinishedCost.toFixed(2),
    r.totalFinishedCost.toFixed(2),
    r.outputBatchNumber || '',
    r.journalEntryNumber || '',
  ]);
  return [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
}

export function computeBomEstimatedCost(
  bom: BillOfMaterial,
  parts: SparePart[],
  batches: StockBatch[]
): number {
  const matCost = bom.materials.reduce((sum, m) => {
    const part = parts.find((p) => p.id === m.partId);
    if (!part) return sum;
    const fifo = computePartFifoValuation(part, batches);
    return sum + fifo.fifoUnitCost * m.quantityPerUnit;
  }, 0);
  return round2(matCost + (bom.overheadCostPerUnit || 0));
}
