import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Barcode,
  Boxes,
  CheckCircle2,
  Factory,
  FileSpreadsheet,
  History,
  PackageCheck,
  Plus,
  Printer,
  QrCode,
  Search,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import type {
  BillOfMaterial,
  ProductionRun,
  SerialUnitRecord,
  SparePart,
  StockBatch,
  WorkshopProfile,
} from '../../types';
import { adToBs } from '../../utils/nepaliDate';
import { generateUniqueId, round2 } from '../../utils/accountingEngine';
import { formatNepaliDecimal } from '../../utils/fixedAssetsEngine';
import {
  allocateFefoBatches,
  buildProductionSummaryCsv,
  computeBomEstimatedCost,
  computePartFifoValuation,
  computeWarrantyEndDate,
  daysUntilExpiry,
  isBatchExpired,
  isSerialAlreadyInStock,
} from '../../utils/manufacturingEngine';
import { exportTableToExcel } from '../../utils/documentExport';

export type ManufacturingSubTab = 'production' | 'batches' | 'serials' | 'barcodes';

interface ManufacturingBatchModuleProps {
  initialTab?: ManufacturingSubTab;
  workshopProfile: WorkshopProfile;
  parts: SparePart[];
  boms: BillOfMaterial[];
  productionRuns: ProductionRun[];
  stockBatches: StockBatch[];
  serialUnits: SerialUnitRecord[];
  currentUserName: string;
  onSaveBom: (bom: BillOfMaterial) => void;
  onExecuteProductionRun: (
    run: ProductionRun,
    consumedBatchPicks: { batchId: string; qty: number }[],
    outputBatch?: StockBatch
  ) => void;
  onSaveBatch: (batch: StockBatch) => void;
  onUpdateBatch: (batch: StockBatch) => void;
  onSaveSerialUnit: (unit: SerialUnitRecord) => void;
  onBulkUpdatePartTracking: (
    updates: Array<{
      partId: string;
      trackingMode: 'quantity' | 'batch_expiry' | 'serial_imei';
      warrantyMonths?: number;
      barcode?: string;
    }>
  ) => void;
}

const renderMiniBarcodeSvg = (code: string): string => {
  const clean = (code || '000000').toUpperCase();
  let x = 6;
  const bars: string[] = [];
  for (let i = 0; i < clean.length; i++) {
    const ch = clean.charCodeAt(i);
    for (let b = 0; b < 4; b++) {
      const w = ((ch >> b) & 1) === 1 ? 2.4 : 1.1;
      if (b % 2 === 0) {
        bars.push(`<rect x="${x.toFixed(1)}" y="4" width="${w.toFixed(1)}" height="34" fill="#0f172a"/>`);
      }
      x += w + 1.1;
    }
  }
  const width = Math.max(120, Math.ceil(x + 6));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} 48" width="100%" height="46">${bars.join('')}<text x="${width / 2}" y="46" font-family="monospace" font-size="9" text-anchor="middle" fill="#0f172a">${clean}</text></svg>`;
};

export const ManufacturingBatchModule: React.FC<ManufacturingBatchModuleProps> = ({
  initialTab = 'production',
  workshopProfile,
  parts,
  boms,
  productionRuns,
  stockBatches,
  serialUnits,
  currentUserName,
  onSaveBom,
  onExecuteProductionRun,
  onSaveBatch,
  onUpdateBatch,
  onSaveSerialUnit,
  onBulkUpdatePartTracking,
}) => {
  const [activeTab, setActiveTab] = useState<ManufacturingSubTab>(initialTab);
  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  const todayAd = new Date().toISOString().slice(0, 10);
  const todayBs = adToBs(todayAd);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // ================= PRODUCTION & BOM STATE =================
  const [showBomModal, setShowBomModal] = useState(false);
  const [showRunModal, setShowRunModal] = useState(false);
  const [bomForm, setBomForm] = useState({
    bomCode: '',
    finishedPartId: parts[0]?.id || '',
    outputUnit: 'pcs',
    overheadCostPerUnit: 0,
    notes: '',
    materials: [{ partId: parts[0]?.id || '', quantityPerUnit: 1, unit: 'pcs' }],
  });
  const [runForm, setRunForm] = useState({
    bomId: boms[0]?.id || '',
    quantityProduced: 1,
    dateAd: todayAd,
    outputBatchNumber: '',
    outputExpiryDate: '',
  });

  // ================= BATCH & EXPIRY STATE =================
  const [expiryWindowDays, setExpiryWindowDays] = useState<number>(60);
  const [recallQuery, setRecallQuery] = useState<string>('');
  const [showBatchModal, setShowBatchModal] = useState(false);
  const [writeOffTarget, setWriteOffTarget] = useState<StockBatch | null>(null);
  const [writeOffForm, setWriteOffForm] = useState({
    action: 'Written Off' as 'Written Off' | 'Returned to Supplier',
    reason: 'Expired stock write-off',
  });
  const [batchForm, setBatchForm] = useState({
    partId: parts[0]?.id || '',
    batchNumber: '',
    expiryDate: '',
    supplierName: 'Opening / Existing Stock',
    sourceDocNumber: 'INIT-BATCH',
    quantity: 1,
    unitCost: 0,
  });

  // ================= SERIAL / IMEI & WARRANTY STATE =================
  const [serialLookup, setSerialLookup] = useState('');
  const [showSerialModal, setShowSerialModal] = useState(false);
  const [serialForm, setSerialForm] = useState({
    partId: parts[0]?.id || '',
    serialNumber: '',
    supplierName: '',
    purchaseDocNumber: '',
    unitCost: 0,
    warrantyMonths: 12,
  });

  // ================= BARCODE STUDIO STATE =================
  const [labelLayout, setLabelLayout] = useState<'a4' | 'thermal'>('a4');
  const [barcodeQuantities, setBarcodeQuantities] = useState<Record<string, number>>({});
  const [showBulkTrackingModal, setShowBulkTrackingModal] = useState(false);
  const [trackingDraft, setTrackingDraft] = useState<
    Record<string, { mode: 'quantity' | 'batch_expiry' | 'serial_imei'; warrantyMonths: number }>
  >({});

  // FIFO Valuation across all parts
  const fifoValuations = useMemo(
    () => parts.map((p) => computePartFifoValuation(p, stockBatches)),
    [parts, stockBatches]
  );
  const totalFifoStockValue = useMemo(
    () => round2(fifoValuations.reduce((s, r) => s + r.fifoStockValue, 0)),
    [fifoValuations]
  );

  // Expiry report rows
  const expiryReportRows = useMemo(() => {
    return stockBatches
      .filter((b) => b.remainingQty > 0 && b.status === 'Active')
      .map((b) => {
        const part = parts.find((p) => p.id === b.partId);
        const daysLeft = daysUntilExpiry(b.expiryDate, todayAd);
        return {
          batch: b,
          daysLeft,
          expired: daysLeft <= 0,
          costValue: round2(b.remainingQty * b.unitCost),
          saleValue: round2(b.remainingQty * (part?.sellingPrice || b.unitCost)),
        };
      })
      .filter((row) => row.daysLeft <= expiryWindowDays)
      .sort((a, b) => a.daysLeft - b.daysLeft);
  }, [stockBatches, parts, expiryWindowDays, todayAd]);

  // Recall Trace matches
  const recallMatches = useMemo(() => {
    const q = recallQuery.trim().toLowerCase();
    if (!q) return [];
    return stockBatches.filter(
      (b) =>
        b.batchNumber.toLowerCase().includes(q) ||
        b.partName.toLowerCase().includes(q) ||
        b.supplierName.toLowerCase().includes(q)
    );
  }, [stockBatches, recallQuery]);

  // Serial lookup match
  const matchedSerial = useMemo(() => {
    const q = serialLookup.trim().toLowerCase();
    if (!q) return null;
    return serialUnits.find((u) => u.serialNumber.toLowerCase() === q) || null;
  }, [serialUnits, serialLookup]);

  // Handlers
  const handleSaveBomSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const finPart = parts.find((p) => p.id === bomForm.finishedPartId);
    if (!finPart) return;
    const validMats = bomForm.materials
      .map((m) => {
        const mp = parts.find((p) => p.id === m.partId);
        if (!mp || m.quantityPerUnit <= 0) return null;
        return {
          partId: mp.id,
          sku: mp.sku,
          partName: mp.name,
          quantityPerUnit: Number(m.quantityPerUnit),
          unit: m.unit || mp.unit || 'pcs',
        };
      })
      .filter(Boolean) as BillOfMaterial['materials'];
    if (validMats.length === 0) return;

    const bom: BillOfMaterial = {
      id: generateUniqueId('BOM'),
      bomCode: bomForm.bomCode.trim() || `BOM-${String(boms.length + 1).padStart(3, '0')}`,
      finishedPartId: finPart.id,
      finishedPartSku: finPart.sku,
      finishedPartName: finPart.name,
      outputUnit: bomForm.outputUnit || finPart.unit || 'pcs',
      materials: validMats,
      overheadCostPerUnit: Math.max(0, Number(bomForm.overheadCostPerUnit) || 0),
      notes: bomForm.notes.trim() || undefined,
      createdAt: new Date().toISOString(),
    };
    onSaveBom(bom);
    setShowBomModal(false);
    setBanner({ type: 'success', text: `Saved Bill of Material ${bom.bomCode} for ${bom.finishedPartName}.` });
  };

  const handleRunProductionSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const bom = boms.find((b) => b.id === runForm.bomId) || boms[0];
    if (!bom || runForm.quantityProduced <= 0) return;

    const qty = Number(runForm.quantityProduced);
    const consumedBatchPicks: { batchId: string; qty: number }[] = [];
    const materialsConsumed: ProductionRun['materialsConsumed'] = [];

    // Check FEFO & non-expired batches + FIFO cost for every raw material
    for (const mat of bom.materials) {
      const part = parts.find((p) => p.id === mat.partId);
      if (!part) continue;
      const reqQty = round2(mat.quantityPerUnit * qty);

      if (part.trackingMode === 'batch_expiry') {
        const fefo = allocateFefoBatches(part.id, reqQty, stockBatches, runForm.dateAd);
        if (!fefo.ok) {
          setBanner({ type: 'error', text: `${part.name}: ${fefo.error}` });
          return;
        }
        fefo.picks.forEach((pk) => {
          consumedBatchPicks.push({ batchId: pk.batchId, qty: pk.qty });
          materialsConsumed.push({
            partId: part.id,
            sku: part.sku,
            partName: part.name,
            quantityUsed: pk.qty,
            fifoUnitCost: pk.unitCost,
            totalCost: round2(pk.qty * pk.unitCost),
            batchNumber: pk.batchNumber,
          });
        });
      } else {
        if ((part.currentStock || 0) < reqQty) {
          setBanner({
            type: 'error',
            text: `Insufficient stock of ${part.name}: need ${reqQty}, have ${part.currentStock || 0}.`,
          });
          return;
        }
        const fifo = computePartFifoValuation(part, stockBatches);
        materialsConsumed.push({
          partId: part.id,
          sku: part.sku,
          partName: part.name,
          quantityUsed: reqQty,
          fifoUnitCost: fifo.fifoUnitCost,
          totalCost: round2(reqQty * fifo.fifoUnitCost),
        });
      }
    }

    const totalMaterialCost = round2(materialsConsumed.reduce((s, m) => s + m.totalCost, 0));
    const totalOverheadCost = round2((bom.overheadCostPerUnit || 0) * qty);
    const totalFinishedCost = round2(totalMaterialCost + totalOverheadCost);
    const unitFinishedCost = round2(totalFinishedCost / qty);
    const bs = adToBs(runForm.dateAd);
    const runNum = `PRD-${bs.year}-${String(productionRuns.length + 1).padStart(4, '0')}`;

    const run: ProductionRun = {
      id: generateUniqueId('PRUN'),
      runNumber: runNum,
      dateAd: runForm.dateAd,
      dateBs: bs.formatted,
      bomId: bom.id,
      bomCode: bom.bomCode,
      finishedPartId: bom.finishedPartId,
      finishedPartSku: bom.finishedPartSku,
      finishedPartName: bom.finishedPartName,
      quantityProduced: qty,
      outputBatchNumber: runForm.outputBatchNumber.trim() || undefined,
      outputExpiryDate: runForm.outputExpiryDate || undefined,
      materialsConsumed,
      totalMaterialCost,
      totalOverheadCost,
      unitFinishedCost,
      totalFinishedCost,
      createdBy: currentUserName,
      createdAt: new Date().toISOString(),
    };

    let outputBatch: StockBatch | undefined;
    if (run.outputBatchNumber) {
      outputBatch = {
        id: generateUniqueId('BAT'),
        partId: bom.finishedPartId,
        sku: bom.finishedPartSku,
        partName: bom.finishedPartName,
        batchNumber: run.outputBatchNumber,
        expiryDate: run.outputExpiryDate || computeWarrantyEndDate(runForm.dateAd, 12),
        expiryDateBs: adToBs(run.outputExpiryDate || computeWarrantyEndDate(runForm.dateAd, 12)).formatted,
        supplierName: 'In-House Manufacturing',
        sourceDocNumber: runNum,
        receivedDateAd: runForm.dateAd,
        unitCost: unitFinishedCost,
        initialQty: qty,
        remainingQty: qty,
        status: 'Active',
        allocations: [],
        createdAt: new Date().toISOString(),
      };
    }

    onExecuteProductionRun(run, consumedBatchPicks, outputBatch);
    setShowRunModal(false);
    setBanner({
      type: 'success',
      text: `Posted Production Run ${runNum}: Produced ${qty} × ${bom.finishedPartName} @ FIFO cost Rs. ${formatNepaliDecimal(unitFinishedCost)}/unit.`,
    });
  };

  const handleExportManufacturingExcel = (mode: 'register' | 'by_item' | 'raw_materials') => {
    if (mode === 'register') {
      const csv = '\uFEFF' + buildProductionSummaryCsv(productionRuns);
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Production_Register_${todayAd}.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      return;
    }
    if (mode === 'by_item') {
      const byItem = new Map<string, { sku: string; name: string; qty: number; totalCost: number }>();
      productionRuns.forEach((r) => {
        const cur = byItem.get(r.finishedPartId) || { sku: r.finishedPartSku, name: r.finishedPartName, qty: 0, totalCost: 0 };
        cur.qty += r.quantityProduced;
        cur.totalCost = round2(cur.totalCost + r.totalFinishedCost);
        byItem.set(r.finishedPartId, cur);
      });
      exportTableToExcel(
        {
          title: 'Manufacturing Production by Finished Item',
          companyName: workshopProfile.name,
          panVatNumber: workshopProfile.panVatNumber,
          headers: ['SKU', 'Finished Item', 'Total Qty Produced', 'Avg Unit Cost (Rs)', 'Total Cost (Rs)'],
          rows: Array.from(byItem.values()).map((x) => [
            x.sku,
            x.name,
            x.qty,
            x.qty > 0 ? (x.totalCost / x.qty).toFixed(2) : '0.00',
            x.totalCost.toFixed(2),
          ]),
        },
        `Production_By_Item_${todayAd}`
      );
      return;
    }
    const rawMap = new Map<string, { sku: string; name: string; qty: number; cost: number }>();
    productionRuns.forEach((r) =>
      r.materialsConsumed.forEach((m) => {
        const cur = rawMap.get(m.partId) || { sku: m.sku, name: m.partName, qty: 0, cost: 0 };
        cur.qty = round2(cur.qty + m.quantityUsed);
        cur.cost = round2(cur.cost + m.totalCost);
        rawMap.set(m.partId, cur);
      })
    );
    exportTableToExcel(
      {
        title: 'Raw Materials Consumed in Production (FIFO)',
        companyName: workshopProfile.name,
        panVatNumber: workshopProfile.panVatNumber,
        headers: ['SKU', 'Raw Material', 'Qty Consumed', 'Total FIFO Cost (Rs)'],
        rows: Array.from(rawMap.values()).map((x) => [x.sku, x.name, x.qty, x.cost.toFixed(2)]),
      },
      `Raw_Materials_Used_${todayAd}`
    );
  };

  const handleCreateBatchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const part = parts.find((p) => p.id === batchForm.partId);
    if (!part || !batchForm.batchNumber.trim() || !batchForm.expiryDate) return;
    const bs = adToBs(batchForm.expiryDate);
    const batch: StockBatch = {
      id: generateUniqueId('BAT'),
      partId: part.id,
      sku: part.sku,
      partName: part.name,
      batchNumber: batchForm.batchNumber.trim(),
      expiryDate: batchForm.expiryDate,
      expiryDateBs: bs.formatted,
      supplierName: batchForm.supplierName.trim() || 'Opening / Existing Stock',
      sourceDocNumber: batchForm.sourceDocNumber.trim() || 'BATCH-ASSIGN',
      receivedDateAd: todayAd,
      unitCost: round2(batchForm.unitCost || part.costPrice || 0),
      initialQty: Math.max(1, Number(batchForm.quantity) || 1),
      remainingQty: Math.max(1, Number(batchForm.quantity) || 1),
      status: isBatchExpired(batchForm.expiryDate, todayAd) ? 'Expired' : 'Active',
      allocations: [],
      createdAt: new Date().toISOString(),
    };
    onSaveBatch(batch);
    setShowBatchModal(false);
    setBanner({ type: 'success', text: `Assigned batch ${batch.batchNumber} (${batch.initialQty} units) to ${part.name}.` });
  };

  const handleWriteOffBatchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!writeOffTarget || !writeOffForm.reason.trim()) return;
    const updated: StockBatch = {
      ...writeOffTarget,
      remainingQty: 0,
      status: writeOffForm.action,
      writeOffReason: writeOffForm.reason.trim(),
      allocations: [
        ...(writeOffTarget.allocations || []),
        {
          id: generateUniqueId('BAL'),
          dateAd: todayAd,
          type: writeOffForm.action === 'Written Off' ? 'Write-Off' : 'Supplier Return',
          refNumber: `WO-${Date.now().toString().slice(-5)}`,
          partyName: writeOffTarget.supplierName,
          quantity: writeOffTarget.remainingQty,
          reason: writeOffForm.reason.trim(),
        },
      ],
    };
    onUpdateBatch(updated);
    setWriteOffTarget(null);
    setBanner({ type: 'success', text: `Batch ${updated.batchNumber} marked as ${updated.status} (${updated.writeOffReason}).` });
  };

  const handleSaveSerialSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const part = parts.find((p) => p.id === serialForm.partId);
    const cleanSerial = serialForm.serialNumber.trim();
    if (!part || !cleanSerial) return;
    if (isSerialAlreadyInStock(cleanSerial, serialUnits)) {
      setBanner({ type: 'error', text: `Serial/IMEI "${cleanSerial}" is already in stock. Duplicates are strictly blocked.` });
      return;
    }
    const rec: SerialUnitRecord = {
      id: generateUniqueId('SER'),
      serialNumber: cleanSerial,
      partId: part.id,
      sku: part.sku,
      partName: part.name,
      supplierName: serialForm.supplierName.trim() || 'Supplier',
      purchaseDocNumber: serialForm.purchaseDocNumber.trim() || 'INWARD',
      purchaseDateAd: todayAd,
      unitCost: round2(serialForm.unitCost || part.costPrice || 0),
      status: 'In Stock',
      warrantyMonths: Math.max(0, Number(serialForm.warrantyMonths) || part.warrantyMonths || 0),
      movements: [
        {
          id: generateUniqueId('SMV'),
          dateAd: todayAd,
          type: 'Purchased',
          refNumber: serialForm.purchaseDocNumber.trim() || 'INWARD',
          partyName: serialForm.supplierName.trim() || 'Supplier',
          note: 'Initial serial/IMEI intake',
        },
      ],
      createdAt: new Date().toISOString(),
    };
    onSaveSerialUnit(rec);
    setShowSerialModal(false);
    setBanner({ type: 'success', text: `Registered unique Serial/IMEI ${rec.serialNumber} for ${part.name}.` });
  };

  const handlePrintBarcodeLabels = () => {
    const itemsToPrint = parts
      .map((p) => ({ part: p, count: Math.max(0, barcodeQuantities[p.id] || 0) }))
      .filter((x) => x.count > 0);
    if (itemsToPrint.length === 0) {
      setBanner({ type: 'error', text: 'Set label quantity (>= 1) for at least one item before printing.' });
      return;
    }

    const cardsHtml: string[] = [];
    itemsToPrint.forEach(({ part, count }) => {
      const code = part.barcode || part.sku || part.id.slice(-8);
      const svg = renderMiniBarcodeSvg(code);
      for (let i = 0; i < Math.min(count, 100); i++) {
        cardsHtml.push(`
          <div class="label">
            <div class="shop">${workshopProfile.name}</div>
            <div class="name">${part.name}</div>
            ${svg}
            <div class="price">Rs. ${formatNepaliDecimal(part.sellingPrice)}</div>
          </div>
        `);
      }
    });

    const isThermal = labelLayout === 'thermal';
    const html = `<!DOCTYPE html><html><head><meta charset="utf-8"/><title>Barcode Labels</title>
      <style>
        body { margin: ${isThermal ? '4mm' : '10mm'}; font-family: Arial, sans-serif; }
        .grid { display: grid; grid-template-columns: ${isThermal ? '1fr' : 'repeat(3, 1fr)'}; gap: ${isThermal ? '4mm' : '6mm'}; }
        .label { border: 1px dashed #94a3b8; padding: 6px 8px; text-align: center; page-break-inside: avoid; max-width: ${isThermal ? '58mm' : 'none'}; }
        .shop { font-size: 9px; color: #475569; text-transform: uppercase; letter-spacing: 0.05em; }
        .name { font-size: 11px; font-weight: 700; color: #0f172a; margin: 2px 0 4px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .price { font-size: 11px; font-weight: 700; color: #2450e6; margin-top: 2px; }
      </style></head><body><div class="grid">${cardsHtml.join('')}</div></body></html>`;

    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);
    const doc = iframe.contentWindow?.document;
    if (doc) {
      doc.open();
      doc.write(html);
      doc.close();
      setTimeout(() => {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
        setTimeout(() => {
          if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
        }, 1500);
      }, 200);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-slate-200 pb-3">
        <div>
          <h2 className="text-lg font-bold text-[#111827] tracking-tight">
            Manufacturing, Batches, Serials &amp; Barcodes
          </h2>
          <p className="text-xs text-[#6B7280] mt-0.5 leading-snug">
            FIFO COGS &amp; BOM Production · FEFO Expiry &amp; Recall Trace · Unique Serial/IMEI &amp; Warranty · A4/Thermal Barcode Studio
          </p>
        </div>
        <div className="text-right">
          <div className="text-[11px] font-medium text-slate-500">Total Stock Value (FIFO)</div>
          <div className="text-base font-bold font-mono text-[#2450e6] tabular-nums">Rs. {formatNepaliDecimal(totalFifoStockValue)}</div>
        </div>
      </div>

      {banner && (
        <div
          className={`flex items-center justify-between px-3.5 py-2.5 rounded-lg border text-xs ${
            banner.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <span>{banner.text}</span>
          <button onClick={() => setBanner(null)}><X className="w-3.5 h-3.5" /></button>
        </div>
      )}

      {/* Sub-tabs */}
      <div className="flex items-center gap-1 border-b border-[#E8EBF0] overflow-x-auto">
        {(
          [
            { id: 'production', label: `Manufacturing & BOM (${productionRuns.length})`, icon: Factory },
            { id: 'batches', label: `Batches & Expiry FEFO (${stockBatches.length})`, icon: Boxes },
            { id: 'serials', label: `Serial / IMEI & Warranty (${serialUnits.length})`, icon: ShieldCheck },
            { id: 'barcodes', label: 'Barcode Label Studio', icon: Barcode },
          ] as const
        ).map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              onClick={() => setActiveTab(t.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border-b-2 whitespace-nowrap transition-colors ${
                active
                  ? 'border-[#2450e6] text-[#2450e6]'
                  : 'border-transparent text-[#6B7280] hover:text-[#111827] hover:border-slate-300'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* ================= TAB 1: MANUFACTURING & BOM ================= */}
      {activeTab === 'production' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => handleExportManufacturingExcel('register')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                Production Register (CSV)
              </button>
              <button
                onClick={() => handleExportManufacturingExcel('by_item')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                Production by Item (Excel)
              </button>
              <button
                onClick={() => handleExportManufacturingExcel('raw_materials')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                Raw Materials Used (Excel)
              </button>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => {
                  setBomForm({
                    bomCode: `BOM-${String(boms.length + 1).padStart(3, '0')}`,
                    finishedPartId: parts[0]?.id || '',
                    outputUnit: parts[0]?.unit || 'pcs',
                    overheadCostPerUnit: 0,
                    notes: '',
                    materials: [{ partId: parts[0]?.id || '', quantityPerUnit: 1, unit: 'pcs' }],
                  });
                  setShowBomModal(true);
                }}
                disabled={parts.length === 0}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#2450e6] text-[#2450e6] bg-white text-xs font-semibold hover:bg-blue-50 disabled:opacity-40"
              >
                <Plus className="w-3.5 h-3.5" />
                Create BOM
              </button>
              <button
                onClick={() => {
                  setRunForm({
                    bomId: boms[0]?.id || '',
                    quantityProduced: 1,
                    dateAd: todayAd,
                    outputBatchNumber: '',
                    outputExpiryDate: '',
                  });
                  setShowRunModal(true);
                }}
                disabled={boms.length === 0}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#2450e6] text-white text-xs font-semibold hover:bg-[#1d42c4] disabled:opacity-40"
              >
                <Factory className="w-3.5 h-3.5" />
                Post Production Run
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <h3 className="text-sm font-bold text-slate-900 mb-3">Bills of Materials ({boms.length})</h3>
              {boms.length === 0 ? (
                <p className="text-xs text-slate-500">
                  No Bills of Materials defined yet. Create a BOM linking raw materials to a finished good to run FIFO production.
                </p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {boms.map((bom) => {
                    const est = computeBomEstimatedCost(bom, parts, stockBatches);
                    return (
                      <div key={bom.id} className="py-3 text-xs">
                        <div className="flex items-center justify-between">
                          <div className="font-semibold text-slate-900">
                            {bom.finishedPartName} <span className="font-mono text-slate-500">({bom.bomCode})</span>
                          </div>
                          <span className="font-bold text-[#2450e6] tabular-nums">
                            Est. FIFO Rs. {formatNepaliDecimal(est)} / {bom.outputUnit}
                          </span>
                        </div>
                        <div className="text-slate-500 mt-1">
                          Materials:{' '}
                          {bom.materials.map((m) => `${m.quantityPerUnit} ${m.unit} ${m.partName}`).join(' · ')}
                          {bom.overheadCostPerUnit > 0 ? ` · Overhead Rs. ${bom.overheadCostPerUnit}` : ''}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <h3 className="text-sm font-bold text-slate-900 mb-3">Recent Production Runs ({productionRuns.length})</h3>
              {productionRuns.length === 0 ? (
                <p className="text-xs text-slate-500">
                  No production runs recorded yet. Posting a run deducts raw materials at FIFO cost, blocks expired batches, increases finished stock, and posts a GL entry.
                </p>
              ) : (
                <div className="divide-y divide-slate-100 text-xs">
                  {productionRuns.map((run) => (
                    <div key={run.id} className="py-3 flex items-center justify-between gap-2">
                      <div>
                        <div className="font-semibold text-slate-900">
                          {run.runNumber} · {run.quantityProduced} × {run.finishedPartName}
                        </div>
                        <div className="text-slate-500 mt-0.5">
                          {run.dateBs} BS · BOM {run.bomCode}
                          {run.outputBatchNumber ? ` · Batch ${run.outputBatchNumber}` : ''}
                          {run.journalEntryNumber ? ` · GL ${run.journalEntryNumber}` : ''}
                        </div>
                      </div>
                      <div className="text-right tabular-nums">
                        <div className="font-bold text-slate-900">Rs. {formatNepaliDecimal(run.totalFinishedCost)}</div>
                        <div className="text-slate-500">Rs. {formatNepaliDecimal(run.unitFinishedCost)}/unit</div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ================= TAB 2: BATCHES & EXPIRY (FEFO) ================= */}
      {activeTab === 'batches' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  value={recallQuery}
                  onChange={(e) => setRecallQuery(e.target.value)}
                  placeholder="Recall trace: batch #, item, or supplier…"
                  className="pl-9 pr-3 py-2 border border-slate-300 rounded-lg text-xs w-64"
                />
              </div>
              <select
                value={expiryWindowDays}
                onChange={(e) => setExpiryWindowDays(Number(e.target.value))}
                className="px-3 py-2 border border-slate-300 rounded-lg text-xs bg-white"
              >
                <option value={0}>Expired Only</option>
                <option value={30}>Expiring within 30 days</option>
                <option value={60}>Expiring within 60 days</option>
                <option value={180}>Expiring within 180 days</option>
                <option value={3650}>All Active Batches</option>
              </select>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => {
                  const init: Record<string, { mode: 'quantity' | 'batch_expiry' | 'serial_imei'; warrantyMonths: number }> = {};
                  parts.forEach((p) => {
                    init[p.id] = { mode: p.trackingMode || 'quantity', warrantyMonths: p.warrantyMonths || 0 };
                  });
                  setTrackingDraft(init);
                  setShowBulkTrackingModal(true);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <PackageCheck className="w-3.5 h-3.5" />
                Bulk Tracking Setup
              </button>
              <button
                onClick={() => {
                  const p0 = parts[0];
                  setBatchForm({
                    partId: p0?.id || '',
                    batchNumber: '',
                    expiryDate: '',
                    supplierName: 'Existing Stock Batch',
                    sourceDocNumber: 'INIT-BATCH',
                    quantity: Math.max(1, p0?.currentStock || 1),
                    unitCost: p0?.costPrice || 0,
                  });
                  setShowBatchModal(true);
                }}
                disabled={parts.length === 0}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#2450e6] text-white text-xs font-semibold hover:bg-[#1d42c4] disabled:opacity-40"
              >
                <Plus className="w-3.5 h-3.5" />
                Assign / Receive Batch
              </button>
            </div>
          </div>

          {/* Recall Trace Results */}
          {recallQuery.trim() && (
            <div className="bg-blue-50/70 border border-blue-200 rounded-xl p-4 space-y-2">
              <div className="text-xs font-bold text-[#2450e6]">
                Batch Recall Trace ({recallMatches.length} batch match{recallMatches.length === 1 ? '' : 'es'})
              </div>
              {recallMatches.length === 0 ? (
                <p className="text-xs text-slate-600">No batches matched "{recallQuery}".</p>
              ) : (
                recallMatches.map((b) => (
                  <div key={b.id} className="bg-white border border-slate-200 rounded-lg p-3 text-xs">
                    <div className="font-semibold text-slate-900">
                      Batch {b.batchNumber} · {b.partName} · Source Supplier: {b.supplierName} ({b.sourceDocNumber})
                    </div>
                    <div className="text-slate-500 mt-0.5">
                      Received {b.receivedDateAd} · Expiry {b.expiryDate} · Remaining {b.remainingQty}/{b.initialQty}
                    </div>
                    {b.allocations.length > 0 ? (
                      <div className="mt-2 pt-2 border-t border-slate-100 space-y-1">
                        {b.allocations.map((al) => (
                          <div key={al.id} className="text-slate-700">
                            {al.dateAd} · <strong>{al.type}</strong> · {al.partyName} ({al.refNumber}) · Qty {al.quantity}
                            {al.reason ? ` — ${al.reason}` : ''}
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="text-slate-400 mt-1">No customer sales or production allocations yet.</div>
                    )}
                  </div>
                ))
              )}
            </div>
          )}

          {/* Expiry & Batch Register */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            {expiryReportRows.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                No batches expiring within {expiryWindowDays} days. Assign batch numbers &amp; expiry dates from purchase bills or existing stock to enforce FEFO and block expired sales.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                    <tr>
                      <th className="text-left px-4 py-3 font-semibold">Item &amp; Batch</th>
                      <th className="text-left px-3 py-3 font-semibold">Supplier / Doc</th>
                      <th className="text-left px-3 py-3 font-semibold">Expiry Date</th>
                      <th className="text-right px-3 py-3 font-semibold">Remaining Qty</th>
                      <th className="text-right px-3 py-3 font-semibold">Cost Value</th>
                      <th className="text-right px-3 py-3 font-semibold">Sale Value</th>
                      <th className="text-right px-4 py-3 font-semibold">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {expiryReportRows.map(({ batch, daysLeft, expired, costValue, saleValue }) => (
                      <tr key={batch.id} className={expired ? 'bg-rose-50/40' : ''}>
                        <td className="px-4 py-3 text-xs">
                          <div className="font-semibold text-slate-900">{batch.partName}</div>
                          <div className="font-mono text-slate-500">Batch {batch.batchNumber} · {batch.sku}</div>
                        </td>
                        <td className="px-3 py-3 text-xs text-slate-600">
                          <div>{batch.supplierName}</div>
                          <div className="text-slate-400">{batch.sourceDocNumber}</div>
                        </td>
                        <td className="px-3 py-3 text-xs">
                          <div className={`font-semibold ${expired ? 'text-rose-600' : daysLeft <= 30 ? 'text-amber-700' : 'text-slate-800'}`}>
                            {batch.expiryDate} ({batch.expiryDateBs || ''})
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {expired ? 'EXPIRED — Blocked from sale/production' : `${daysLeft} days left (FEFO)`}
                          </div>
                        </td>
                        <td className="px-3 py-3 text-right tabular-nums font-semibold">
                          {batch.remainingQty} / {batch.initialQty}
                        </td>
                        <td className="px-3 py-3 text-right tabular-nums">Rs. {formatNepaliDecimal(costValue)}</td>
                        <td className="px-3 py-3 text-right tabular-nums">Rs. {formatNepaliDecimal(saleValue)}</td>
                        <td className="px-4 py-3 text-right">
                          <button
                            onClick={() => {
                              setWriteOffTarget(batch);
                              setWriteOffForm({
                                action: 'Written Off',
                                reason: expired ? 'Expired stock write-off' : 'Damaged / obsolete batch',
                              });
                            }}
                            className="text-xs font-semibold text-rose-600 hover:underline"
                          >
                            Write-off / Return
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================= TAB 3: SERIAL / IMEI & WARRANTY ================= */}
      {activeTab === 'serials' && (
        <div className="space-y-5">
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex-1 flex items-center gap-2">
              <QrCode className="w-4 h-4 text-[#2450e6] shrink-0" />
              <input
                value={serialLookup}
                onChange={(e) => setSerialLookup(e.target.value)}
                placeholder="Scan or enter Serial # / IMEI to check supplier, buyer & warranty status…"
                className="h-9 w-full px-3 border border-slate-300 rounded-lg text-xs font-mono"
              />
            </div>
            <button
              onClick={() => {
                const p0 = parts[0];
                setSerialForm({
                  partId: p0?.id || '',
                  serialNumber: '',
                  supplierName: '',
                  purchaseDocNumber: '',
                  unitCost: p0?.costPrice || 0,
                  warrantyMonths: p0?.warrantyMonths || 12,
                });
                setShowSerialModal(true);
              }}
              disabled={parts.length === 0}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#2450e6] text-white text-xs font-semibold hover:bg-[#1d42c4] disabled:opacity-40"
            >
              <Plus className="w-3.5 h-3.5" />
              Register Serial / IMEI
            </button>
          </div>

          {serialLookup.trim() && (
            <div className="bg-white border border-slate-200 rounded-xl p-4 text-sm">
              {!matchedSerial ? (
                <div className="text-slate-500 text-xs">No registered unit found with Serial/IMEI "{serialLookup}".</div>
              ) : (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-mono font-bold text-slate-900">{matchedSerial.serialNumber}</span>
                      <span className="text-slate-500 text-xs ml-2">{matchedSerial.partName} ({matchedSerial.sku})</span>
                    </div>
                    <span className="text-xs font-semibold text-[#2450e6]">{matchedSerial.status}</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs pt-1">
                    <div>
                      <span className="text-slate-500">Supplier:</span>{' '}
                      <strong className="text-slate-800">{matchedSerial.supplierName}</strong> ({matchedSerial.purchaseDocNumber})
                    </div>
                    <div>
                      <span className="text-slate-500">Customer:</span>{' '}
                      <strong className="text-slate-800">{matchedSerial.customerName || 'Not sold yet'}</strong>
                      {matchedSerial.saleInvoiceNumber ? ` (${matchedSerial.saleInvoiceNumber})` : ''}
                    </div>
                    <div>
                      <span className="text-slate-500">Warranty:</span>{' '}
                      {matchedSerial.warrantyEndDateAd ? (
                        <strong className={matchedSerial.warrantyEndDateAd >= todayAd ? 'text-emerald-700' : 'text-rose-600'}>
                          {matchedSerial.warrantyEndDateAd >= todayAd ? 'Valid until ' : 'Expired on '}
                          {matchedSerial.warrantyEndDateAd}
                        </strong>
                      ) : (
                        <strong>{matchedSerial.warrantyMonths} months from sale</strong>
                      )}
                    </div>
                  </div>
                  <div className="pt-2 border-t border-slate-100 text-xs text-slate-600 space-y-1">
                    <div className="font-semibold text-slate-700 flex items-center gap-1">
                      <History className="w-3.5 h-3.5" /> Movement History
                    </div>
                    {matchedSerial.movements.map((m) => (
                      <div key={m.id}>
                        {m.dateAd} · <strong>{m.type}</strong> · {m.partyName} ({m.refNumber}) {m.note ? `— ${m.note}` : ''}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            {serialUnits.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                No serialized units registered yet. Scan serial numbers / IMEIs on purchase intake to track unit-level warranty and prevent duplicate stock.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                    <tr>
                      <th className="text-left px-4 py-3 font-semibold">Serial / IMEI</th>
                      <th className="text-left px-3 py-3 font-semibold">Product</th>
                      <th className="text-left px-3 py-3 font-semibold">Supplier</th>
                      <th className="text-left px-3 py-3 font-semibold">Customer &amp; Invoice</th>
                      <th className="text-left px-3 py-3 font-semibold">Warranty</th>
                      <th className="text-left px-4 py-3 font-semibold">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {serialUnits.map((u) => (
                      <tr key={u.id}>
                        <td className="px-4 py-3 font-mono font-semibold text-slate-900">{u.serialNumber}</td>
                        <td className="px-3 py-3 text-slate-800">{u.partName}</td>
                        <td className="px-3 py-3 text-slate-600">{u.supplierName}</td>
                        <td className="px-3 py-3 text-slate-600">
                          {u.customerName ? `${u.customerName} (${u.saleInvoiceNumber || '-'})` : '—'}
                        </td>
                        <td className="px-3 py-3 text-slate-700">
                          {u.warrantyEndDateAd ? `Ends ${u.warrantyEndDateAd}` : `${u.warrantyMonths} mo`}
                        </td>
                        <td className="px-4 py-3 font-semibold text-slate-800">{u.status}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================= TAB 4: BARCODE LABEL STUDIO ================= */}
      {activeTab === 'barcodes' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="text-xs font-semibold text-slate-700">Print Sheet Format:</span>
              <div className="inline-flex rounded-lg border border-slate-300 overflow-hidden text-xs">
                <button
                  onClick={() => setLabelLayout('a4')}
                  className={`px-3 py-1.5 font-semibold ${labelLayout === 'a4' ? 'bg-[#2450e6] text-white' : 'bg-white text-slate-700'}`}
                >
                  A4 Sticker Sheet (3-col)
                </button>
                <button
                  onClick={() => setLabelLayout('thermal')}
                  className={`px-3 py-1.5 font-semibold ${labelLayout === 'thermal' ? 'bg-[#2450e6] text-white' : 'bg-white text-slate-700'}`}
                >
                  Thermal Label Roll (58mm)
                </button>
              </div>
            </div>
            <button
              onClick={handlePrintBarcodeLabels}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#2450e6] text-white text-xs font-semibold hover:bg-[#1d42c4]"
            >
              <Printer className="w-4 h-4" />
              Print Barcode Labels
            </button>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            {parts.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">Add products in Inventory to generate &amp; print barcode labels.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                    <tr>
                      <th className="text-left px-4 py-3 font-semibold">Product</th>
                      <th className="text-left px-3 py-3 font-semibold">Barcode / SKU</th>
                      <th className="text-right px-3 py-3 font-semibold">Sale Price</th>
                      <th className="text-right px-4 py-3 font-semibold">Labels to Print</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {parts.map((p) => (
                      <tr key={p.id}>
                        <td className="px-4 py-3 font-semibold text-slate-900">{p.name}</td>
                        <td className="px-3 py-3 font-mono text-slate-600">{p.barcode || p.sku}</td>
                        <td className="px-3 py-3 text-right tabular-nums">Rs. {formatNepaliDecimal(p.sellingPrice)}</td>
                        <td className="px-4 py-3 text-right">
                          <input
                            type="number"
                            min={0}
                            max={100}
                            value={barcodeQuantities[p.id] ?? 0}
                            onChange={(e) =>
                              setBarcodeQuantities((prev) => ({
                                ...prev,
                                [p.id]: Math.max(0, Number(e.target.value) || 0),
                              }))
                            }
                            className="w-20 px-2 py-1 text-right border border-slate-300 rounded tabular-nums"
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* CREATE BOM MODAL */}
      {showBomModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-xl shadow-xl">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">Create Bill of Materials (BOM)</h3>
              <button onClick={() => setShowBomModal(false)}><X className="w-5 h-5 text-slate-400" /></button>
            </div>
            <form onSubmit={handleSaveBomSubmit} className="p-5 space-y-3 text-xs max-h-[80vh] overflow-y-auto">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">BOM Code</label>
                  <input value={bomForm.bomCode} onChange={(e) => setBomForm({ ...bomForm, bomCode: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Finished Product *</label>
                  <select value={bomForm.finishedPartId} onChange={(e) => setBomForm({ ...bomForm, finishedPartId: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white">
                    {parts.map((p) => (
                      <option key={p.id} value={p.id}>{p.name} ({p.sku})</option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Overhead Cost per Output Unit (Rs)</label>
                <input type="number" min={0} value={bomForm.overheadCostPerUnit} onChange={(e) => setBomForm({ ...bomForm, overheadCostPerUnit: Number(e.target.value) || 0 })} className="w-full px-3 py-2 border border-slate-300 rounded-lg tabular-nums" />
              </div>
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-700">Raw Materials Required per 1 Unit</span>
                  <button
                    type="button"
                    onClick={() =>
                      setBomForm((p) => ({
                        ...p,
                        materials: [...p.materials, { partId: parts[0]?.id || '', quantityPerUnit: 1, unit: 'pcs' }],
                      }))
                    }
                    className="text-xs font-semibold text-[#2450e6]"
                  >
                    + Add Material
                  </button>
                </div>
                {bomForm.materials.map((m, idx) => (
                  <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                    <select
                      value={m.partId}
                      onChange={(e) =>
                        setBomForm((p) => ({
                          ...p,
                          materials: p.materials.map((x, i) => (i === idx ? { ...x, partId: e.target.value } : x)),
                        }))
                      }
                      className="col-span-7 px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white text-xs"
                    >
                      {parts.map((p) => (
                        <option key={p.id} value={p.id}>{p.name} (Stock {p.currentStock})</option>
                      ))}
                    </select>
                    <input
                      type="number"
                      step="0.01"
                      min={0.01}
                      value={m.quantityPerUnit}
                      onChange={(e) =>
                        setBomForm((p) => ({
                          ...p,
                          materials: p.materials.map((x, i) => (i === idx ? { ...x, quantityPerUnit: Number(e.target.value) || 0 } : x)),
                        }))
                      }
                      className="col-span-3 px-2 py-1.5 border border-slate-300 rounded-lg text-xs text-right tabular-nums"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setBomForm((p) => ({ ...p, materials: p.materials.filter((_, i) => i !== idx) }))
                      }
                      className="col-span-2 flex justify-center text-rose-500"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowBomModal(false)} className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold">Cancel</button>
                <button type="submit" className="px-4 py-2 rounded-lg bg-[#2450e6] text-white text-xs font-semibold">Save BOM</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* POST PRODUCTION RUN MODAL */}
      {showRunModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-md shadow-xl">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">Post Production Run (FIFO Costing)</h3>
              <button onClick={() => setShowRunModal(false)}><X className="w-5 h-5 text-slate-400" /></button>
            </div>
            <form onSubmit={handleRunProductionSubmit} className="p-5 space-y-3 text-xs">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Bill of Materials *</label>
                <select value={runForm.bomId} onChange={(e) => setRunForm({ ...runForm, bomId: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white">
                  {boms.map((b) => (
                    <option key={b.id} value={b.id}>{b.bomCode} — {b.finishedPartName}</option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Qty to Produce *</label>
                  <input type="number" min={1} required value={runForm.quantityProduced} onChange={(e) => setRunForm({ ...runForm, quantityProduced: Number(e.target.value) || 1 })} className="w-full px-3 py-2 border border-slate-300 rounded-lg tabular-nums" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Date (AD)</label>
                  <input type="date" value={runForm.dateAd} onChange={(e) => setRunForm({ ...runForm, dateAd: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Output Batch # (Optional)</label>
                  <input value={runForm.outputBatchNumber} onChange={(e) => setRunForm({ ...runForm, outputBatchNumber: e.target.value })} placeholder="e.g. FG-2083-01" className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Output Expiry (Optional)</label>
                  <input type="date" value={runForm.outputExpiryDate} onChange={(e) => setRunForm({ ...runForm, outputExpiryDate: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowRunModal(false)} className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold">Cancel</button>
                <button type="submit" className="px-4 py-2 rounded-lg bg-[#2450e6] text-white text-xs font-semibold">Run Production</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ASSIGN / RECEIVE BATCH MODAL */}
      {showBatchModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-md shadow-xl">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">Assign / Receive Stock Batch &amp; Expiry</h3>
              <button onClick={() => setShowBatchModal(false)}><X className="w-5 h-5 text-slate-400" /></button>
            </div>
            <form onSubmit={handleCreateBatchSubmit} className="p-5 space-y-3 text-xs">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Product *</label>
                <select value={batchForm.partId} onChange={(e) => setBatchForm({ ...batchForm, partId: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white">
                  {parts.map((p) => (
                    <option key={p.id} value={p.id}>{p.name} ({p.sku})</option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Batch Number *</label>
                  <input required value={batchForm.batchNumber} onChange={(e) => setBatchForm({ ...batchForm, batchNumber: e.target.value })} placeholder="e.g. B-2083-09" className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Expiry Date (AD) *</label>
                  <input type="date" required value={batchForm.expiryDate} onChange={(e) => setBatchForm({ ...batchForm, expiryDate: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Quantity *</label>
                  <input type="number" min={1} required value={batchForm.quantity} onChange={(e) => setBatchForm({ ...batchForm, quantity: Number(e.target.value) || 1 })} className="w-full px-3 py-2 border border-slate-300 rounded-lg tabular-nums" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Unit Cost (Rs)</label>
                  <input type="number" min={0} value={batchForm.unitCost} onChange={(e) => setBatchForm({ ...batchForm, unitCost: Number(e.target.value) || 0 })} className="w-full px-3 py-2 border border-slate-300 rounded-lg tabular-nums" />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Supplier / Source</label>
                <input value={batchForm.supplierName} onChange={(e) => setBatchForm({ ...batchForm, supplierName: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowBatchModal(false)} className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold">Cancel</button>
                <button type="submit" className="px-4 py-2 rounded-lg bg-[#2450e6] text-white text-xs font-semibold">Save Batch</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* WRITE-OFF / RETURN EXPIRED BATCH MODAL */}
      {writeOffTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-md shadow-xl">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">Write Off / Return Batch {writeOffTarget.batchNumber}</h3>
              <button onClick={() => setWriteOffTarget(null)}><X className="w-5 h-5 text-slate-400" /></button>
            </div>
            <form onSubmit={handleWriteOffBatchSubmit} className="p-5 space-y-3 text-xs">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Action</label>
                <select value={writeOffForm.action} onChange={(e) => setWriteOffForm({ ...writeOffForm, action: e.target.value as 'Written Off' | 'Returned to Supplier' })} className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white">
                  <option value="Written Off">Write Off Expired / Damaged Stock</option>
                  <option value="Returned to Supplier">Return to Supplier ({writeOffTarget.supplierName})</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Audit Reason *</label>
                <input required value={writeOffForm.reason} onChange={(e) => setWriteOffForm({ ...writeOffForm, reason: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setWriteOffTarget(null)} className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold">Cancel</button>
                <button type="submit" className="px-4 py-2 rounded-lg bg-rose-600 text-white text-xs font-semibold">Confirm</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* REGISTER SERIAL / IMEI MODAL */}
      {showSerialModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-md shadow-xl">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">Register Unique Serial / IMEI</h3>
              <button onClick={() => setShowSerialModal(false)}><X className="w-5 h-5 text-slate-400" /></button>
            </div>
            <form onSubmit={handleSaveSerialSubmit} className="p-5 space-y-3 text-xs">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Product *</label>
                <select value={serialForm.partId} onChange={(e) => setSerialForm({ ...serialForm, partId: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white">
                  {parts.map((p) => (
                    <option key={p.id} value={p.id}>{p.name} ({p.sku})</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Serial Number / IMEI *</label>
                <input required value={serialForm.serialNumber} onChange={(e) => setSerialForm({ ...serialForm, serialNumber: e.target.value })} placeholder="Scan or type unique IMEI / Serial" className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Supplier</label>
                  <input value={serialForm.supplierName} onChange={(e) => setSerialForm({ ...serialForm, supplierName: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Warranty (Months)</label>
                  <input type="number" min={0} value={serialForm.warrantyMonths} onChange={(e) => setSerialForm({ ...serialForm, warrantyMonths: Number(e.target.value) || 0 })} className="w-full px-3 py-2 border border-slate-300 rounded-lg tabular-nums" />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowSerialModal(false)} className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold">Cancel</button>
                <button type="submit" className="px-4 py-2 rounded-lg bg-[#2450e6] text-white text-xs font-semibold">Register Unit</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* BULK TRACKING MODE SETUP MODAL */}
      {showBulkTrackingModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-2xl shadow-xl">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">Bulk Enable Batch / Serial Tracking &amp; Warranty</h3>
              <button onClick={() => setShowBulkTrackingModal(false)}><X className="w-5 h-5 text-slate-400" /></button>
            </div>
            <div className="p-5 max-h-[65vh] overflow-y-auto">
              <p className="text-xs text-slate-500 mb-3">
                Switching tracking modes never alters existing stock costs or accounting ledger figures.
              </p>
              <table className="w-full text-xs">
                <thead className="border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="text-left py-2">Item</th>
                    <th className="text-left py-2">Tracking Mode</th>
                    <th className="text-right py-2">Warranty (Mo)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {parts.map((p) => {
                    const row = trackingDraft[p.id] || { mode: p.trackingMode || 'quantity', warrantyMonths: p.warrantyMonths || 0 };
                    return (
                      <tr key={p.id}>
                        <td className="py-2 font-medium text-slate-800">{p.name}</td>
                        <td className="py-2">
                          <select
                            value={row.mode}
                            onChange={(e) =>
                              setTrackingDraft((prev) => ({
                                ...prev,
                                [p.id]: { ...row, mode: e.target.value as 'quantity' | 'batch_expiry' | 'serial_imei' },
                              }))
                            }
                            className="px-2 py-1 border border-slate-200 rounded bg-white"
                          >
                            <option value="quantity">Quantity Only</option>
                            <option value="batch_expiry">Batches &amp; Expiry (FEFO)</option>
                            <option value="serial_imei">Serial / IMEI per Unit</option>
                          </select>
                        </td>
                        <td className="py-2 text-right">
                          <input
                            type="number"
                            min={0}
                            value={row.warrantyMonths}
                            onChange={(e) =>
                              setTrackingDraft((prev) => ({
                                ...prev,
                                [p.id]: { ...row, warrantyMonths: Math.max(0, Number(e.target.value) || 0) },
                              }))
                            }
                            className="w-16 px-2 py-1 text-right border border-slate-200 rounded tabular-nums"
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
              <button onClick={() => setShowBulkTrackingModal(false)} className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold">Cancel</button>
              <button
                onClick={() => {
                  onBulkUpdatePartTracking(
                    (
                      Object.entries(trackingDraft) as Array<
                        [string, { mode: 'quantity' | 'batch_expiry' | 'serial_imei'; warrantyMonths: number }]
                      >
                    ).map(([partId, val]) => ({
                      partId,
                      trackingMode: val.mode,
                      warrantyMonths: val.warrantyMonths,
                    }))
                  );
                  setShowBulkTrackingModal(false);
                  setBanner({ type: 'success', text: 'Updated item tracking modes & warranties.' });
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#2450e6] text-white text-xs font-semibold"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                Apply Changes
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
