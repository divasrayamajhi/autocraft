import React, { useMemo, useRef, useState } from 'react';
import {
  AreaAgentRecord,
  Customer,
  DeliveryChallan,
  FinancialAccount,
  GatePass,
  Invoice,
  JobCard,
  ManualBillingSourceType,
  ManualInvoicePaymentStatus,
  ManualInvoiceRecord,
  ManualSalesReturnRecord,
  PartsQuotation,
  PartsSalesOrder,
  PaymentAllocation,
  PurchaseOrder,
  PurchaseReturnRecord,
  SalesCollectionMethod,
  SalesPaymentReceipt,
  SparePart,
  UserAccount,
  Vehicle,
  WorkshopProfile
} from '../../types';
import {
  FileText,
  BookOpen,
  BarChart3,
  Wallet,
  RotateCcw,
  Plus,
  Search,
  Printer,
  Upload,
  Eye,
  CheckCircle2,
  X,
  Download,
  Shield,
  Paperclip,
  Trash2,
  Edit3,
  AlertCircle,
  CreditCard,
  Banknote,
  QrCode,
  Building2,
  Send,
  ArrowRight,
  Layers,
  Undo2,
  Users
} from 'lucide-react';
import { formatNPR, printElement } from '../../utils/printDocument';
import { EstimateBillData } from './PrintEstimateBillModal';
import { SalesPurchaseExtrasPanel } from './SalesPurchaseExtrasPanel';
import { FinancialAccountSelector } from '../common/FinancialAccountSelector';
import { RecordLockBanner } from '../common/RecordLockBanner';
import { useWorkspaceRecordLock } from '../../context/ConcurrencyContext';
import {
  computeCustomerSubLedgerBalance,
  computeDocumentOutstanding,
  computePaymentUnallocated,
  getActiveAllocations,
  suggestOldestDueFirstAllocations,
} from '../../utils/allocationEngine';

type SalesBillingSubTab =
  | 'estimates'
  | 'manual_invoices'
  | 'tax_invoices'
  | 'sales_register'
  | 'challans'
  | 'payments'
  | 'returns'
  | 'customer_ledger'
  | 'party_analysis';

interface SalesBillingModuleProps {
  profile: WorkshopProfile;
  currentUser: UserAccount;
  isIrdMode?: boolean;
  customers: Customer[];
  vehicles: Vehicle[];
  jobCards: JobCard[];
  parts: SparePart[];
  quotations: PartsQuotation[];
  salesOrders: PartsSalesOrder[];
  purchaseOrders?: PurchaseOrder[];
  invoices?: Invoice[];
  manualInvoices: ManualInvoiceRecord[];
  paymentReceipts: SalesPaymentReceipt[];
  salesReturns: ManualSalesReturnRecord[];
  deliveryChallans?: DeliveryChallan[];
  purchaseReturns?: PurchaseReturnRecord[];
  areaAgents?: AreaAgentRecord[];
  gatePasses: GatePass[];
  financialAccounts?: FinancialAccount[];
  paymentAllocations?: PaymentAllocation[];
  canViewAccountNumber?: boolean;
  onCreateQuotation: (q: PartsQuotation) => void;
  onUpdateQuotation: (q: PartsQuotation) => void;
  onAddManualInvoice: (inv: ManualInvoiceRecord, initialReceipt?: SalesPaymentReceipt) => void;
  onUpdateManualInvoice: (inv: ManualInvoiceRecord) => void;
  onDeleteManualInvoice: (id: string) => void;
  onRecordPayment: (receipt: SalesPaymentReceipt) => void;
  onRecordCustomerRefund?: (params: {
    customerId?: string;
    customerName: string;
    date: string;
    amount: number;
    financialAccountId: string;
    reason?: string;
  }) => { success: boolean; error?: string } | void;
  onAllocateCustomerPayment?: (params: {
    paymentId: string;
    targetDocType: 'manual_invoice' | 'ird_invoice';
    targetDocId: string;
    targetDocNumber: string;
    allocatedAmount: number;
  }) => { success: boolean; error?: string } | void;
  onReverseAllocation?: (allocationId: string, reason: string) => { success: boolean; error?: string } | void;
  onNavigateToIrdBilling?: () => void;
  onAddSalesReturn: (ret: ManualSalesReturnRecord) => void;
  onAddChallan?: (challan: DeliveryChallan) => void;
  onAddPurchaseReturn?: (ret: PurchaseReturnRecord) => void;
  onAddAreaAgent?: (record: AreaAgentRecord) => void;
  onPrintEstimateBill: (data: EstimateBillData) => void;
  onIssueGatePassForManualSale: (inv: ManualInvoiceRecord) => void;
  onOpenGatePass?: (gp: GatePass) => void;
  externalSubTab?: string;
  onSubTabChange?: (subTab: string) => void;
}

const VAT_RATE = 0.13;

function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function getTodayDate(): string {
  return new Date().toISOString().split('T')[0];
}

function generateNextId(prefix: string, existingCodes: string[], padLength = 6): string {
  let maxNum = 123;
  existingCodes.forEach((code) => {
    const match = code.match(/(\d+)$/);
    if (match) {
      const n = parseInt(match[1], 10);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  });
  return `${prefix}-${String(maxNum + 1).padStart(padLength, '0')}`;
}

async function compressAttachmentFile(
  file: File
): Promise<{ name: string; mimeType: string; dataUrl?: string; note?: string }> {
  const maxPdfBytes = 240 * 1024;
  if (file.type === 'application/pdf') {
    if (file.size <= maxPdfBytes) {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read PDF'));
        reader.readAsDataURL(file);
      });
      return { name: file.name, mimeType: file.type, dataUrl };
    }
    return {
      name: file.name,
      mimeType: file.type,
      note: 'PDF metadata saved (file exceeds 240 KB inline preview cap).'
    };
  }

  if (file.type.startsWith('image/')) {
    const rawDataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Failed to read image'));
      reader.readAsDataURL(file);
    });

    const compressed = await new Promise<string>((resolve) => {
      const img = new Image();
      img.onload = () => {
        const maxWidth = 1100;
        const scale = img.width > maxWidth ? maxWidth / img.width : 1;
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(rawDataUrl.slice(0, 180000));
          return;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        let quality = 0.72;
        let out = canvas.toDataURL('image/jpeg', quality);
        while (out.length > 220000 && quality > 0.35) {
          quality -= 0.1;
          out = canvas.toDataURL('image/jpeg', quality);
        }
        resolve(out);
      };
      img.onerror = () => resolve('');
      img.src = rawDataUrl;
    });

    return {
      name: file.name,
      mimeType: 'image/jpeg',
      dataUrl: compressed || undefined
    };
  }

  return { name: file.name, mimeType: file.type || 'application/octet-stream' };
}

export const SalesBillingModule: React.FC<SalesBillingModuleProps> = ({
  profile,
  currentUser,
  isIrdMode = false,
  customers = [],
  vehicles = [],
  jobCards = [],
  parts = [],
  quotations = [],
  salesOrders = [],
  purchaseOrders = [],
  invoices = [],
  manualInvoices = [],
  paymentReceipts = [],
  salesReturns = [],
  deliveryChallans = [],
  purchaseReturns = [],
  areaAgents = [],
  gatePasses = [],
  financialAccounts = [],
  paymentAllocations = [],
  canViewAccountNumber = false,
  onCreateQuotation,
  onUpdateQuotation,
  onAddManualInvoice,
  onUpdateManualInvoice,
  onDeleteManualInvoice,
  onRecordPayment,
  onRecordCustomerRefund,
  onAllocateCustomerPayment,
  onReverseAllocation,
  onNavigateToIrdBilling,
  onAddSalesReturn,
  onAddChallan,
  onAddPurchaseReturn,
  onAddAreaAgent,
  onPrintEstimateBill,
  onIssueGatePassForManualSale,
  onOpenGatePass,
  externalSubTab,
  onSubTabChange
}) => {
  const isValidSalesSubTab = (val?: string): val is SalesBillingSubTab =>
    val === 'estimates' ||
    val === 'manual_invoices' ||
    val === 'tax_invoices' ||
    val === 'sales_register' ||
    val === 'challans' ||
    val === 'payments' ||
    val === 'returns' ||
    val === 'customer_ledger' ||
    val === 'party_analysis';

  const normalizeSubTabForMode = (val?: string): SalesBillingSubTab => {
    if (!isValidSalesSubTab(val)) return 'estimates';
    if (isIrdMode && val === 'manual_invoices') return 'tax_invoices';
    if (!isIrdMode && val === 'tax_invoices') return 'manual_invoices';
    return val;
  };

  const [subTab, setSubTab] = useState<SalesBillingSubTab>(() =>
    normalizeSubTabForMode(externalSubTab)
  );

  React.useEffect(() => {
    if (externalSubTab) {
      const next = normalizeSubTabForMode(externalSubTab);
      setSubTab((prev) => (prev === next ? prev : next));
    }
  }, [externalSubTab, isIrdMode]);

  // Unified Advance / Refund / Allocation state
  const activeFinAccounts = useMemo(
    () => financialAccounts.filter((a) => a.isActive),
    [financialAccounts]
  );
  const customerAllocations = useMemo(
    () => paymentAllocations.filter((a) => a.direction === 'customer'),
    [paymentAllocations]
  );
  const [advMode, setAdvMode] = useState<'advance' | 'refund'>('advance');
  const [advCustomerId, setAdvCustomerId] = useState<string>(() => customers[0]?.id || '');
  const [advAccountId, setAdvAccountId] = useState<string>(() => activeFinAccounts[0]?.id || '');
  const [advAmount, setAdvAmount] = useState('');
  const [advDate, setAdvDate] = useState(getTodayDate());
  const [advRef, setAdvRef] = useState('');
  const [advNotes, setAdvNotes] = useState('');
  const [allocPaymentId, setAllocPaymentId] = useState('');
  const [allocDocKey, setAllocDocKey] = useState('');
  const [allocAmountInput, setAllocAmountInput] = useState('');
  const [allocError, setAllocError] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [registerSourceFilter, setRegisterSourceFilter] = useState<string>('ALL');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [feedbackBanner, setFeedbackBanner] = useState<string | null>(null);

  // Modals state
  const [showManualModal, setShowManualModal] = useState(false);
  const [editingManualInvoice, setEditingManualInvoice] = useState<ManualInvoiceRecord | null>(null);
  const [previewAttachmentInv, setPreviewAttachmentInv] = useState<ManualInvoiceRecord | null>(null);

  const [showEstimateModal, setShowEstimateModal] = useState(false);
  const [collectTargetInv, setCollectTargetInv] = useState<ManualInvoiceRecord | null>(null);
  const [showReturnModal, setShowReturnModal] = useState(false);
  const [printReturnRecord, setPrintReturnRecord] = useState<ManualSalesReturnRecord | null>(null);
  const returnPrintRef = useRef<HTMLDivElement>(null);

  const activeLockedManualInv =
    showManualModal && editingManualInvoice
      ? editingManualInvoice
      : collectTargetInv || null;

  const manualInvoiceLock = useWorkspaceRecordLock({
    recordType: 'manual_invoice',
    recordId: activeLockedManualInv?.id,
    recordLabel: activeLockedManualInv
      ? `${activeLockedManualInv.erpSalesId} (${activeLockedManualInv.customerName})`
      : '',
    enabled: Boolean(activeLockedManualInv),
  });

  const liveEditingManualInv = useMemo(
    () =>
      editingManualInvoice
        ? manualInvoices.find((m) => m.id === editingManualInvoice.id) || null
        : null,
    [editingManualInvoice, manualInvoices]
  );

  const isStaleEditingManualInv = Boolean(
    showManualModal &&
      editingManualInvoice &&
      liveEditingManualInv &&
      (liveEditingManualInv.version ?? 0) > (editingManualInvoice.version ?? 0)
  );

  const liveCollectTargetInv = useMemo(
    () =>
      collectTargetInv
        ? manualInvoices.find((m) => m.id === collectTargetInv.id) || null
        : null,
    [collectTargetInv, manualInvoices]
  );

  const isStaleCollectTargetInv = Boolean(
    collectTargetInv &&
      liveCollectTargetInv &&
      ((liveCollectTargetInv.version ?? 0) > (collectTargetInv.version ?? 0) ||
        Math.abs((liveCollectTargetInv.balanceDue ?? 0) - (collectTargetInv.balanceDue ?? 0)) > 0.01)
  );

  // Manual Invoice Form State
  const [mErpSalesId, setMErpSalesId] = useState('');
  const [mPhysicalNo, setMPhysicalNo] = useState('');
  const [mDate, setMDate] = useState(getTodayDate());
  const [mCustomerId, setMCustomerId] = useState('');
  const [mCustomerName, setMCustomerName] = useState('');
  const [mCustomerPhone, setMCustomerPhone] = useState('');
  const [mVehicleReg, setMVehicleReg] = useState('');
  const [mSourceType, setMSourceType] = useState<ManualBillingSourceType>('Job Card');
  const [mSourceRefId, setMSourceRefId] = useState('');
  const [mSourceRefNumber, setMSourceRefNumber] = useState('');
  const [mCalcMode, setMCalcMode] = useState<'total' | 'subtotal'>('total');
  const [mSubtotal, setMSubtotal] = useState<string>('0');
  const [mVatAmount, setMVatAmount] = useState<string>('0');
  const [mTotalAmount, setMTotalAmount] = useState<string>('0');
  const [mPaymentStatus, setMPaymentStatus] = useState<ManualInvoicePaymentStatus>('Paid');
  const [mPaidAmount, setMPaidAmount] = useState<string>('0');
  const [mPaymentMethod, setMPaymentMethod] = useState<SalesCollectionMethod>('Cash');
  const [mAttachmentName, setMAttachmentName] = useState<string>('');
  const [mAttachmentMime, setMAttachmentMime] = useState<string>('');
  const [mAttachmentDataUrl, setMAttachmentDataUrl] = useState<string>('');
  const [mAttachmentNote, setMAttachmentNote] = useState<string>('');
  const [mNotes, setMNotes] = useState('');
  const [mFormError, setMFormError] = useState('');

  // New Estimate / Quotation Form State
  const [estCustomerId, setEstCustomerId] = useState('');
  const [estCustomerName, setEstCustomerName] = useState('');
  const [estCustomerPhone, setEstCustomerPhone] = useState('');
  const [estJobCardId, setEstJobCardId] = useState('');
  const [estValidUntil, setEstValidUntil] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 14);
    return d.toISOString().split('T')[0];
  });
  const [estNotes, setEstNotes] = useState('Valid for 14 days. Prices include 13% VAT.');
  const [estItems, setEstItems] = useState<
    Array<{ partId: string; description: string; type: 'Part' | 'Labor'; quantity: number; unitPrice: number }>
  >([{ partId: '', description: '', type: 'Part', quantity: 1, unitPrice: 0 }]);

  // Payment Collection Modal State
  const [payAmount, setPayAmount] = useState<string>('0');
  const [payMethod, setPayMethod] = useState<SalesCollectionMethod>('Cash');
  const [payDate, setPayDate] = useState(getTodayDate());
  const [payRef, setPayRef] = useState('');
  const [payNotes, setPayNotes] = useState('');

  // Sales Return / Credit Note Modal State
  const [retManualInvId, setRetManualInvId] = useState('');
  const [retErpSalesId, setRetErpSalesId] = useState('');
  const [retPhysicalNo, setRetPhysicalNo] = useState('');
  const [retCustomerName, setRetCustomerName] = useState('');
  const [retType, setRetType] = useState<'Sales Return' | 'Cancellation' | 'Price Adjustment'>('Sales Return');
  const [retSourceType, setRetSourceType] = useState<'Service' | 'Spare Parts' | 'Combined'>('Spare Parts');
  const [retDate, setRetDate] = useState(getTodayDate());
  const [retTotalAmount, setRetTotalAmount] = useState<string>('0');
  const [retRefundMethod, setRetRefundMethod] = useState<SalesCollectionMethod>('Cash');
  const [retRestockParts, setRetRestockParts] = useState(false);
  const [retRestockPartId, setRetRestockPartId] = useState('');
  const [retRestockQty, setRetRestockQty] = useState<number>(1);
  const [retReason, setRetReason] = useState('');
  const [retError, setRetError] = useState('');

  const showToast = (msg: string) => {
    setFeedbackBanner(msg);
    setTimeout(() => setFeedbackBanner(null), 4000);
  };

  // --- Computed Metrics ---
  const totalManualSales = useMemo(
    () => manualInvoices.reduce((sum, i) => sum + (Number(i.totalAmount) || 0), 0),
    [manualInvoices]
  );

  const totalCollected = useMemo(
    () => manualInvoices.reduce((sum, i) => sum + (Number(i.paidAmount) || 0), 0),
    [manualInvoices]
  );

  const totalOutstanding = useMemo(
    () => manualInvoices.reduce((sum, i) => sum + Math.max(0, Number(i.balanceDue) || 0), 0),
    [manualInvoices]
  );

  const totalReturnsValue = useMemo(
    () => salesReturns.reduce((sum, r) => sum + (Number(r.totalAdjustment) || 0), 0),
    [salesReturns]
  );

  const paymentMethodTotals = useMemo(() => {
    const totals: Record<SalesCollectionMethod, number> = {
      Cash: 0,
      Bank: 0,
      QR: 0,
      Credit: 0
    };
    paymentReceipts.forEach((r) => {
      if (totals[r.method] !== undefined) {
        totals[r.method] += Number(r.amount) || 0;
      }
    });
    return totals;
  }, [paymentReceipts]);

  // Unified Sales Register Rows
  const salesRegisterRows = useMemo(() => {
    const loggedOrderIds = new Set(
      manualInvoices.filter((m) => m.sourceRefId).map((m) => m.sourceRefId as string)
    );

    const rows: Array<{
      id: string;
      date: string;
      refNo: string;
      physicalNo: string;
      customerName: string;
      category: 'Service Revenue' | 'Parts Revenue' | 'Sales Return';
      sourceLabel: string;
      subtotal: number;
      vatAmount: number;
      totalAmount: number;
      status: string;
      sign: 1 | -1;
    }> = [];

    manualInvoices.forEach((inv) => {
      rows.push({
        id: inv.id,
        date: inv.invoiceDate,
        refNo: inv.erpSalesId,
        physicalNo: inv.physicalInvoiceNumber,
        customerName: inv.customerName,
        category: inv.sourceType === 'OTC Parts Sale' ? 'Parts Revenue' : 'Service Revenue',
        sourceLabel: `${inv.sourceType} (Manual)`,
        subtotal: inv.subtotal,
        vatAmount: inv.vatAmount,
        totalAmount: inv.totalAmount,
        status: inv.paymentStatus,
        sign: 1
      });
    });

    salesOrders.forEach((so) => {
      if (loggedOrderIds.has(so.id)) return;
      rows.push({
        id: `so-${so.id}`,
        date: so.date,
        refNo: so.estimateNumber || so.orderNumber,
        physicalNo: 'Estimate / Pending Manual Log',
        customerName: so.customerName,
        category: 'Parts Revenue',
        sourceLabel: 'OTC Counter Estimate',
        subtotal: so.subtotal,
        vatAmount: so.vatAmount,
        totalAmount: so.grandTotal,
        status: so.invoiceStatus,
        sign: 1
      });
    });

    salesReturns.forEach((ret) => {
      rows.push({
        id: `ret-${ret.id}`,
        date: ret.date,
        refNo: ret.returnNumber,
        physicalNo: ret.creditNoteNumber,
        customerName: ret.customerName,
        category: 'Sales Return',
        sourceLabel: `${ret.returnType} (${ret.sourceType})`,
        subtotal: -ret.subtotalAdjustment,
        vatAmount: -ret.vatAdjustment,
        totalAmount: -ret.totalAdjustment,
        status: ret.status,
        sign: -1
      });
    });

    return rows
      .filter((r) => {
        if (registerSourceFilter !== 'ALL' && r.category !== registerSourceFilter) return false;
        if (dateFrom && r.date < dateFrom) return false;
        if (dateTo && r.date > dateTo) return false;
        if (searchTerm.trim()) {
          const q = searchTerm.toLowerCase();
          return (
            r.refNo.toLowerCase().includes(q) ||
            r.physicalNo.toLowerCase().includes(q) ||
            r.customerName.toLowerCase().includes(q) ||
            r.sourceLabel.toLowerCase().includes(q)
          );
        }
        return true;
      })
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [manualInvoices, salesOrders, salesReturns, registerSourceFilter, dateFrom, dateTo, searchTerm]);

  const registerSummary = useMemo(() => {
    let serviceRev = 0;
    let partsRev = 0;
    let returnsTotal = 0;
    let netVat = 0;
    salesRegisterRows.forEach((r) => {
      if (r.category === 'Service Revenue') serviceRev += r.totalAmount;
      if (r.category === 'Parts Revenue') partsRev += r.totalAmount;
      if (r.category === 'Sales Return') returnsTotal += Math.abs(r.totalAmount);
      netVat += r.vatAmount;
    });
    return {
      serviceRev,
      partsRev,
      returnsTotal,
      netTotal: serviceRev + partsRev - returnsTotal,
      netVat
    };
  }, [salesRegisterRows]);

  // --- Manual Invoice Modal Helpers ---
  const applyAmountsFromTotal = (rawTotal: string) => {
    setMTotalAmount(rawTotal);
    const total = parseFloat(rawTotal);
    if (!Number.isFinite(total) || total < 0) {
      setMSubtotal('0');
      setMVatAmount('0');
      return;
    }
    const sub = round2(total / (1 + VAT_RATE));
    const vat = round2(total - sub);
    setMSubtotal(sub.toFixed(2));
    setMVatAmount(vat.toFixed(2));
    if (mPaymentStatus === 'Paid') {
      setMPaidAmount(total.toFixed(2));
    } else if (mPaymentStatus === 'Unpaid') {
      setMPaidAmount('0');
    }
  };

  const applyAmountsFromSubtotal = (rawSub: string) => {
    setMSubtotal(rawSub);
    const sub = parseFloat(rawSub);
    if (!Number.isFinite(sub) || sub < 0) {
      setMVatAmount('0');
      setMTotalAmount('0');
      return;
    }
    const vat = round2(sub * VAT_RATE);
    const total = round2(sub + vat);
    setMVatAmount(vat.toFixed(2));
    setMTotalAmount(total.toFixed(2));
    if (mPaymentStatus === 'Paid') {
      setMPaidAmount(total.toFixed(2));
    } else if (mPaymentStatus === 'Unpaid') {
      setMPaidAmount('0');
    }
  };

  const openNewManualInvoiceModal = (prefill?: {
    customerId?: string;
    customerName?: string;
    customerPhone?: string;
    vehicleReg?: string;
    sourceType?: ManualBillingSourceType;
    sourceRefId?: string;
    sourceRefNumber?: string;
    totalAmount?: number;
    notes?: string;
  }) => {
    setEditingManualInvoice(null);
    setMErpSalesId(
      generateNextId(
        'SALE',
        manualInvoices.map((m) => m.erpSalesId),
        6
      )
    );
    setMPhysicalNo('');
    setMDate(getTodayDate());
    setMCustomerId(prefill?.customerId || '');
    setMCustomerName(prefill?.customerName || '');
    setMCustomerPhone(prefill?.customerPhone || '');
    setMVehicleReg(prefill?.vehicleReg || '');
    setMSourceType(prefill?.sourceType || 'Job Card');
    setMSourceRefId(prefill?.sourceRefId || '');
    setMSourceRefNumber(prefill?.sourceRefNumber || '');
    setMCalcMode('total');

    const initTotal = prefill?.totalAmount ?? 0;
    const initSub = round2(initTotal / (1 + VAT_RATE));
    const initVat = round2(initTotal - initSub);
    setMSubtotal(initTotal > 0 ? initSub.toFixed(2) : '');
    setMVatAmount(initTotal > 0 ? initVat.toFixed(2) : '');
    setMTotalAmount(initTotal > 0 ? initTotal.toFixed(2) : '');
    setMPaymentStatus('Paid');
    setMPaidAmount(initTotal > 0 ? initTotal.toFixed(2) : '');
    setMPaymentMethod('Cash');
    setMAttachmentName('');
    setMAttachmentMime('');
    setMAttachmentDataUrl('');
    setMAttachmentNote('');
    setMNotes(prefill?.notes || '');
    setMFormError('');
    setShowManualModal(true);
  };

  const openEditManualInvoiceModal = (inv: ManualInvoiceRecord) => {
    setEditingManualInvoice(inv);
    setMErpSalesId(inv.erpSalesId);
    setMPhysicalNo(inv.physicalInvoiceNumber);
    setMDate(inv.invoiceDate);
    setMCustomerId(inv.customerId || '');
    setMCustomerName(inv.customerName);
    setMCustomerPhone(inv.customerPhone || '');
    setMVehicleReg(inv.vehicleReg || '');
    setMSourceType(inv.sourceType);
    setMSourceRefId(inv.sourceRefId || '');
    setMSourceRefNumber(inv.sourceRefNumber || '');
    setMCalcMode('total');
    setMSubtotal(inv.subtotal.toFixed(2));
    setMVatAmount(inv.vatAmount.toFixed(2));
    setMTotalAmount(inv.totalAmount.toFixed(2));
    setMPaymentStatus(inv.paymentStatus);
    setMPaidAmount(inv.paidAmount.toFixed(2));
    setMPaymentMethod(inv.paymentMethod || 'Cash');
    setMAttachmentName(inv.attachmentName || '');
    setMAttachmentMime(inv.attachmentMimeType || '');
    setMAttachmentDataUrl(inv.attachmentDataUrl || '');
    setMAttachmentNote('');
    setMNotes(inv.notes || '');
    setMFormError('');
    setShowManualModal(true);
  };

  const handleAttachmentUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const processed = await compressAttachmentFile(file);
      setMAttachmentName(processed.name);
      setMAttachmentMime(processed.mimeType);
      setMAttachmentDataUrl(processed.dataUrl || '');
      setMAttachmentNote(processed.note || '');
    } catch {
      setMFormError('Could not process the selected invoice attachment.');
    }
  };

  const handleSaveManualInvoice = (e: React.FormEvent) => {
    e.preventDefault();
    setMFormError('');

    if (!mPhysicalNo.trim()) {
      setMFormError('Physical invoice number is required (e.g. 2083/0845).');
      return;
    }
    if (!mCustomerName.trim()) {
      setMFormError('Customer name is required.');
      return;
    }
    const subtotalNum = round2(parseFloat(mSubtotal) || 0);
    const vatNum = round2(parseFloat(mVatAmount) || 0);
    const totalNum = round2(parseFloat(mTotalAmount) || 0);
    if (totalNum <= 0) {
      setMFormError('Invoice total amount must be greater than NPR 0.');
      return;
    }

    let paidNum = 0;
    if (mPaymentStatus === 'Paid') {
      paidNum = totalNum;
    } else if (mPaymentStatus === 'Partially Paid') {
      paidNum = Math.min(totalNum, Math.max(0, round2(parseFloat(mPaidAmount) || 0)));
    }
    const balanceNum = round2(Math.max(0, totalNum - paidNum));
    const effectiveStatus: ManualInvoicePaymentStatus =
      balanceNum <= 0.01 ? 'Paid' : paidNum > 0 ? 'Partially Paid' : 'Unpaid';

    const nowIso = new Date().toISOString();
    const record: ManualInvoiceRecord = {
      id: editingManualInvoice?.id || `man-${Date.now()}`,
      erpSalesId:
        editingManualInvoice?.erpSalesId ||
        mErpSalesId.trim() ||
        generateNextId('SALE', manualInvoices.map((m) => m.erpSalesId), 6),
      billingMethod: 'Manual',
      physicalInvoiceNumber: mPhysicalNo.trim(),
      invoiceDate: mDate || getTodayDate(),
      customerId: mCustomerId || undefined,
      customerName: mCustomerName.trim(),
      customerPhone: mCustomerPhone.trim() || undefined,
      vehicleReg: mVehicleReg.trim() || undefined,
      sourceType: mSourceType,
      sourceRefId: mSourceRefId || undefined,
      sourceRefNumber: mSourceRefNumber.trim() || undefined,
      subtotal: subtotalNum,
      vatRate: 13,
      vatAmount: vatNum,
      totalAmount: totalNum,
      paidAmount: paidNum,
      balanceDue: balanceNum,
      paymentStatus: effectiveStatus,
      paymentMethod: mPaymentMethod,
      attachmentName: mAttachmentName || undefined,
      attachmentMimeType: mAttachmentMime || undefined,
      attachmentDataUrl: mAttachmentDataUrl || undefined,
      gatePassId: editingManualInvoice?.gatePassId,
      gatePassNumber: editingManualInvoice?.gatePassNumber,
      notes: mNotes.trim() || undefined,
      createdBy: editingManualInvoice?.createdBy || currentUser.name,
      createdAt: editingManualInvoice?.createdAt || nowIso,
      updatedAt: nowIso
    };

    if (editingManualInvoice) {
      onUpdateManualInvoice(record);
      showToast(`Manual invoice ${record.erpSalesId} (#${record.physicalInvoiceNumber}) updated.`);
    } else {
      let initialReceipt: SalesPaymentReceipt | undefined;
      if (paidNum > 0) {
        initialReceipt = {
          id: `rcpt-${Date.now()}`,
          receiptNumber: generateNextId(
            'RCPT',
            paymentReceipts.map((r) => r.receiptNumber),
            6
          ),
          erpSalesId: record.erpSalesId,
          manualInvoiceId: record.id,
          physicalInvoiceNumber: record.physicalInvoiceNumber,
          customerName: record.customerName,
          date: record.invoiceDate,
          amount: paidNum,
          method: mPaymentMethod,
          referenceNumber: `Initial settlement (${record.physicalInvoiceNumber})`,
          notes: record.notes,
          recordedBy: currentUser.name,
          createdAt: nowIso
        };
      }
      onAddManualInvoice(record, initialReceipt);
      showToast(`Physical invoice ${record.physicalInvoiceNumber} logged under ${record.erpSalesId}.`);
    }

    setShowManualModal(false);
  };

  // --- Estimate / Quotation Creation ---
  const handleSelectJobCardForEstimate = (jcId: string) => {
    setEstJobCardId(jcId);
    const jc = jobCards.find((j) => j.id === jcId);
    if (!jc) return;
    const cust = customers.find((c) => c.id === jc.customerId);
    setEstCustomerId(cust?.id || jc.customerId || '');
    setEstCustomerName(cust?.name || jc.customerName || '');
    setEstCustomerPhone(cust?.phone || jc.customerPhone || '');

    const lines: Array<{
      partId: string;
      description: string;
      type: 'Part' | 'Labor';
      quantity: number;
      unitPrice: number;
    }> = [];
    (jc.partsRequested || jc.partsItems || []).forEach((p) => {
      lines.push({
        partId: p.partId,
        description: p.partName || p.name || p.partNumber,
        type: 'Part',
        quantity: p.quantity,
        unitPrice: p.unitPrice
      });
    });
    (jc.laborItems || []).forEach((l) => {
      const laborCost =
        typeof l.totalAmount === 'number'
          ? l.totalAmount
          : round2((l.hours ?? l.hoursEstimated ?? 1) * (l.ratePerHour || 0));
      lines.push({
        partId: '',
        description: l.description,
        type: 'Labor',
        quantity: 1,
        unitPrice: laborCost
      });
    });
    if (lines.length > 0) {
      setEstItems(lines);
    }
  };

  const handleSaveEstimate = (e: React.FormEvent) => {
    e.preventDefault();
    const validLines = estItems.filter((l) => l.description.trim() && l.quantity > 0 && l.unitPrice >= 0);
    if (!estCustomerName.trim() || validLines.length === 0) return;

    const subtotal = round2(validLines.reduce((sum, l) => sum + l.quantity * l.unitPrice, 0));
    const vatAmount = round2(subtotal * VAT_RATE);
    const grandTotal = round2(subtotal + vatAmount);

    const estNum = generateNextId(
      'EST',
      quotations.map((q) => q.quotationNumber),
      5
    );

    const quotation: PartsQuotation = {
      id: `quo-${Date.now()}`,
      quotationNumber: estNum,
      date: getTodayDate(),
      expiryDate: estValidUntil,
      customerId: estCustomerId || 'walkin',
      customerName: estCustomerName.trim(),
      customerPhone: estCustomerPhone.trim() || undefined,
      items: validLines.map((l) => ({
        partId: l.partId || `custom-${l.type.toLowerCase()}`,
        partName: l.type === 'Labor' ? `[Labor] ${l.description.trim()}` : l.description.trim(),
        sku: l.type === 'Labor' ? 'LABOR' : parts.find((p) => p.id === l.partId)?.sku || 'PART',
        quantity: l.quantity,
        unitPrice: l.unitPrice,
        discount: 0,
        vatRate: 13,
        total: round2(l.quantity * l.unitPrice)
      })),
      subtotal,
      vatAmount,
      grandTotal,
      status: 'Draft',
      notes: estNotes.trim() || undefined,
      isEstimateBill: true
    };

    onCreateQuotation(quotation);
    setShowEstimateModal(false);
    setEstCustomerId('');
    setEstCustomerName('');
    setEstCustomerPhone('');
    setEstJobCardId('');
    setEstItems([{ partId: '', description: '', type: 'Part', quantity: 1, unitPrice: 0 }]);
    showToast(`Estimate ${estNum} created (NPR ${formatNPR(grandTotal)} incl. 13% VAT).`);
  };

  const handlePrintQuotationAsEstimate = (q: PartsQuotation) => {
    const linkedGp = q.gatePassId
      ? gatePasses.find((g) => g.id === q.gatePassId) || null
      : gatePasses.find((g) => g.invoiceNumber === q.quotationNumber) || null;

    onPrintEstimateBill({
      estimateNumber: q.quotationNumber,
      date: q.date,
      sourceType: 'Quotation',
      sourceRefId: q.id,
      sourceRefNumber: q.quotationNumber,
      customerId: q.customerId,
      customerName: q.customerName,
      customerPhone: q.customerPhone,
      items: q.items.map((item) => ({
        description: item.partName.replace(/^\[Labor\]\s*/i, ''),
        code: item.sku,
        type: item.sku === 'LABOR' || item.partName.startsWith('[Labor]') ? 'Labor' : 'Part',
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        total: item.total
      })),
      grossSubtotal: q.subtotal,
      discountAmount: 0,
      subtotal: q.subtotal,
      vatAmount: q.vatAmount,
      grandTotal: q.grandTotal,
      paymentStatus: q.status,
      notes: q.notes,
      preparedBy: currentUser.name,
      gatePass: linkedGp
    });
  };

  // --- Collect Payment Submit ---
  const openCollectPaymentModal = (inv: ManualInvoiceRecord) => {
    setCollectTargetInv(inv);
    setPayAmount(inv.balanceDue.toFixed(2));
    setPayMethod('Cash');
    setPayDate(getTodayDate());
    setPayRef('');
    setPayNotes('');
  };

  const handleSubmitPayment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!collectTargetInv) return;
    const amt = round2(parseFloat(payAmount) || 0);
    if (amt <= 0) return;

    const receipt: SalesPaymentReceipt = {
      id: `rcpt-${Date.now()}`,
      receiptNumber: generateNextId(
        'RCPT',
        paymentReceipts.map((r) => r.receiptNumber),
        6
      ),
      erpSalesId: collectTargetInv.erpSalesId,
      manualInvoiceId: collectTargetInv.id,
      physicalInvoiceNumber: collectTargetInv.physicalInvoiceNumber,
      customerName: collectTargetInv.customerName,
      date: payDate || getTodayDate(),
      amount: amt,
      method: payMethod,
      referenceNumber: payRef.trim() || undefined,
      notes: payNotes.trim() || undefined,
      recordedBy: currentUser.name,
      createdAt: new Date().toISOString()
    };

    onRecordPayment(receipt);
    setCollectTargetInv(null);
    showToast(`Recorded NPR ${formatNPR(amt)} (${payMethod}) against ${collectTargetInv.erpSalesId}.`);
  };

  // --- Sales Return Submit ---
  const handleSelectManualInvForReturn = (invId: string) => {
    setRetManualInvId(invId);
    const inv = manualInvoices.find((m) => m.id === invId);
    if (!inv) return;
    setRetErpSalesId(inv.erpSalesId);
    setRetPhysicalNo(inv.physicalInvoiceNumber);
    setRetCustomerName(inv.customerName);
    setRetSourceType(inv.sourceType === 'OTC Parts Sale' ? 'Spare Parts' : 'Service');
    setRetTotalAmount(inv.totalAmount.toFixed(2));
  };

  const handleSubmitSalesReturn = (e: React.FormEvent) => {
    e.preventDefault();
    setRetError('');
    const totalAdj = round2(parseFloat(retTotalAmount) || 0);
    if (!retCustomerName.trim()) {
      setRetError('Customer name is required.');
      return;
    }
    if (totalAdj <= 0) {
      setRetError('Adjustment / return amount must be greater than NPR 0.');
      return;
    }
    if (!retReason.trim()) {
      setRetError('Please provide an audit reason for this return or credit adjustment.');
      return;
    }

    const subAdj = round2(totalAdj / (1 + VAT_RATE));
    const vatAdj = round2(totalAdj - subAdj);
    const selectedPart = retRestockParts ? parts.find((p) => p.id === retRestockPartId) : undefined;

    const record: ManualSalesReturnRecord = {
      id: `msret-${Date.now()}`,
      returnNumber: generateNextId(
        'SRET',
        salesReturns.map((r) => r.returnNumber),
        6
      ),
      creditNoteNumber: generateNextId(
        'MCN',
        salesReturns.map((r) => r.creditNoteNumber),
        6
      ),
      erpSalesId: retErpSalesId.trim() || 'DIRECT-ADJ',
      manualInvoiceId: retManualInvId || undefined,
      physicalInvoiceNumber: retPhysicalNo.trim() || undefined,
      customerName: retCustomerName.trim(),
      date: retDate || getTodayDate(),
      returnType: retType,
      sourceType: retSourceType,
      reason: retReason.trim(),
      subtotalAdjustment: subAdj,
      vatAdjustment: vatAdj,
      totalAdjustment: totalAdj,
      refundMethod: retRefundMethod,
      restockParts: Boolean(retRestockParts && selectedPart),
      items:
        retRestockParts && selectedPart
          ? [
              {
                partId: selectedPart.id,
                description: selectedPart.name,
                quantity: Math.max(1, retRestockQty),
                unitPrice: selectedPart.sellingPrice,
                total: totalAdj
              }
            ]
          : undefined,
      status: 'Completed',
      recordedBy: currentUser.name,
      createdAt: new Date().toISOString()
    };

    onAddSalesReturn(record);
    setShowReturnModal(false);
    setRetManualInvId('');
    setRetErpSalesId('');
    setRetPhysicalNo('');
    setRetCustomerName('');
    setRetTotalAmount('0');
    setRetReason('');
    setRetRestockParts(false);
    setRetRestockPartId('');
    setRetRestockQty(1);
    showToast(`Recorded ${record.returnType} ${record.returnNumber} (Manual Credit Note ${record.creditNoteNumber}).`);
  };

  // --- Export Sales Register CSV ---
  const handleExportRegisterCsv = () => {
    const headers = [
      'Date',
      'ERP Sales / Ref ID',
      'Physical Invoice / Credit Note #',
      'Customer',
      'Category',
      'Source',
      'Subtotal (NPR)',
      'VAT 13% (NPR)',
      'Total (NPR)',
      'Status'
    ];
    const csvLines = [
      headers.join(','),
      ...salesRegisterRows.map((r) =>
        [
          r.date,
          `"${r.refNo}"`,
          `"${r.physicalNo}"`,
          `"${r.customerName.replace(/"/g, '""')}"`,
          `"${r.category}"`,
          `"${r.sourceLabel}"`,
          r.subtotal.toFixed(2),
          r.vatAmount.toFixed(2),
          r.totalAmount.toFixed(2),
          `"${r.status}"`
        ].join(',')
      )
    ];
    const blob = new Blob([csvLines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sales-register-${getTodayDate()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Filtered Lists
  const filteredManualInvoices = useMemo(() => {
    return manualInvoices
      .filter((inv) => {
        if (statusFilter !== 'ALL' && inv.paymentStatus !== statusFilter) return false;
        if (!searchTerm.trim()) return true;
        const q = searchTerm.toLowerCase();
        return (
          inv.erpSalesId.toLowerCase().includes(q) ||
          inv.physicalInvoiceNumber.toLowerCase().includes(q) ||
          inv.customerName.toLowerCase().includes(q) ||
          (inv.vehicleReg || '').toLowerCase().includes(q) ||
          (inv.sourceRefNumber || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.invoiceDate.localeCompare(a.invoiceDate));
  }, [manualInvoices, statusFilter, searchTerm]);

  const filteredQuotations = useMemo(() => {
    return quotations
      .filter((q) => {
        if (!searchTerm.trim()) return true;
        const term = searchTerm.toLowerCase();
        return (
          q.quotationNumber.toLowerCase().includes(term) ||
          q.customerName.toLowerCase().includes(term) ||
          (q.customerPhone || '').toLowerCase().includes(term)
        );
      })
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [quotations, searchTerm]);

  const outstandingManualInvoices = useMemo(
    () => manualInvoices.filter((inv) => inv.balanceDue > 0.01 || inv.paymentStatus !== 'Paid'),
    [manualInvoices]
  );

  const subTabs: Array<{ id: SalesBillingSubTab; label: string; icon: React.FC<{ className?: string }>; count?: number }> = [
    { id: 'estimates', label: '1. Estimates & Quotations', icon: FileText, count: quotations.length },
    ...(isIrdMode
      ? [{ id: 'tax_invoices' as const, label: '2. Sales Invoices (IRD)', icon: Shield, count: invoices.length }]
      : [{ id: 'manual_invoices' as const, label: '2. Manual Invoice Register', icon: BookOpen, count: manualInvoices.length }]),
    { id: 'sales_register', label: '3. Sales Register', icon: BarChart3 },
    { id: 'challans', label: '4. Orders & Challans', icon: Send, count: deliveryChallans.length },
    { id: 'payments', label: '5. Customer Payments & Advances', icon: Wallet, count: outstandingManualInvoices.length },
    { id: 'returns', label: '6. Sales Returns / Credit Notes', icon: RotateCcw, count: salesReturns.length },
    { id: 'customer_ledger', label: '7. Customer Ledger', icon: Users, count: customers.length },
    { id: 'party_analysis', label: '8. Areas, Agents & Price History', icon: Building2 }
  ];

  const customerLedgerRows = useMemo(() => {
    return customers.map((c) => {
      const key = c.name.trim().toLowerCase();
      const cManualInvs = manualInvoices.filter(
        (m) => m.customerId === c.id || m.customerName.trim().toLowerCase() === key
      );
      const cIrdInvs = invoices.filter(
        (i) => i.type !== 'Credit Note' && (i.customerId === c.id || i.customerName.trim().toLowerCase() === key)
      );
      const cIrdCns = invoices.filter(
        (i) => i.type === 'Credit Note' && (i.customerId === c.id || i.customerName.trim().toLowerCase() === key)
      );
      const cManualRets = salesReturns.filter((r) => r.customerName.trim().toLowerCase() === key);
      const cPays = paymentReceipts.filter(
        (p) => !p.isRefund && (p.customerId === c.id || p.customerName.trim().toLowerCase() === key)
      );
      const cRefunds = paymentReceipts.filter(
        (p) => p.isRefund && (p.customerId === c.id || p.customerName.trim().toLowerCase() === key)
      );

      const totalInvoiced = round2(
        cManualInvs.reduce((s, m) => s + (m.totalAmount || 0), 0) +
          cIrdInvs.reduce((s, i) => s + (i.grandTotal || 0), 0)
      );
      const irdDirectPaid = round2(
        cIrdInvs.reduce((s, i) => s + (i.paidAmount ?? i.amountPaid ?? 0), 0)
      );
      const totalPaymentsReceived = round2(
        cPays.reduce((s, p) => s + (p.amount || 0), 0) + irdDirectPaid
      );
      const totalCreditNotes = round2(
        cManualRets.reduce((s, r) => s + Math.abs(r.totalAdjustment || 0), 0) +
          cIrdCns.reduce((s, i) => s + Math.abs(i.grandTotal || 0), 0)
      );
      const totalRefunds = round2(cRefunds.reduce((s, r) => s + Math.abs(r.amount || 0), 0));

      const bal = computeCustomerSubLedgerBalance({
        totalInvoiced,
        totalPaymentsReceived,
        totalCreditNotes,
        totalRefunds,
      });
      return {
        customer: c,
        totalInvoiced,
        totalPaymentsReceived,
        totalCreditNotes,
        totalRefunds,
        ...bal,
      };
    });
  }, [customers, manualInvoices, invoices, salesReturns, paymentReceipts]);

  const paymentStatusBadge = (status: ManualInvoicePaymentStatus) => {
    if (status === 'Paid') return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    if (status === 'Partially Paid') return 'bg-amber-50 text-amber-800 border-amber-200';
    return 'bg-rose-50 text-rose-700 border-rose-200';
  };

  return (
    <div className="space-y-4">
      {/* Compact Sub-Tab Header & Actions */}
      <div className="bg-white rounded-xl border border-[#E2E8F0] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-base font-bold text-[#0F172A] tracking-tight">
            {subTabs.find((t) => t.id === subTab)?.label || 'Sales & Billing'}
          </h2>
          <span
            className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold border ${
              isIrdMode
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                : 'bg-amber-50 text-amber-800 border-amber-200'
            }`}
          >
            {isIrdMode ? 'IRD Mode' : 'Non-IRD Mode'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowEstimateModal(true)}
            className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-[#0F172A] text-xs font-semibold transition cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5 text-[#2450e6]" />
            <span>New Estimate</span>
          </button>
          {isIrdMode ? (
            onNavigateToIrdBilling && (
              <button
                type="button"
                onClick={onNavigateToIrdBilling}
                className="inline-flex items-center space-x-1.5 px-3.5 py-1.5 rounded-lg bg-[#2450e6] hover:bg-[#0B2F49] text-white text-xs font-semibold shadow-xs transition cursor-pointer"
              >
                <Shield className="w-3.5 h-3.5 text-[#0EA5E9]" />
                <span>Open IRD Tax Invoicing</span>
              </button>
            )
          ) : (
            <button
              type="button"
              onClick={() => openNewManualInvoiceModal()}
              className="inline-flex items-center space-x-1.5 px-3.5 py-1.5 rounded-lg bg-[#2450e6] hover:bg-[#0B2F49] text-white text-xs font-semibold shadow-xs transition cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5 text-[#0EA5E9]" />
              <span>Log Physical Invoice</span>
            </button>
          )}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-3 rounded-xl bg-white border border-[#E2E8F0]">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
            Manual Register Sales
          </p>
          <p className="text-lg font-bold text-[#0F172A] font-mono mt-0.5">
            NPR {formatNPR(totalManualSales)}
          </p>
          <p className="text-[11px] text-[#64748B] mt-0.5">
            {manualInvoices.length} physical bills logged
          </p>
        </div>

        <div className="p-3 rounded-xl bg-emerald-50/60 border border-emerald-200/80">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-700">
            Total Collected
          </p>
          <p className="text-lg font-bold text-emerald-800 font-mono mt-0.5">
            NPR {formatNPR(totalCollected)}
          </p>
          <p className="text-[11px] text-emerald-700/80 mt-0.5">
            {paymentReceipts.length} receipts (Cash/Bank/QR)
          </p>
        </div>

        <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-200/80">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-amber-800">
            Outstanding Credit
          </p>
          <p className="text-lg font-bold text-amber-900 font-mono mt-0.5">
            NPR {formatNPR(totalOutstanding)}
          </p>
          <p className="text-[11px] text-amber-800/80 mt-0.5">
            {outstandingManualInvoices.length} unpaid / partial bills
          </p>
        </div>

        <div className="p-3 rounded-xl bg-rose-50/60 border border-rose-200/80">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-rose-700">
            Returns &amp; Credit Notes
          </p>
          <p className="text-lg font-bold text-rose-800 font-mono mt-0.5">
            NPR {formatNPR(totalReturnsValue)}
          </p>
          <p className="text-[11px] text-rose-700/80 mt-0.5">
            {salesReturns.length} audited adjustments
          </p>
        </div>
      </div>

      {feedbackBanner && (
        <div className="flex items-center justify-between px-4 py-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-semibold">
          <div className="flex items-center space-x-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{feedbackBanner}</span>
          </div>
          <button type="button" onClick={() => setFeedbackBanner(null)} className="text-emerald-700 hover:text-emerald-950">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* IRD-INTEGRATED SALES INVOICES VIEW (Strictly hidden for Non-IRD tenants) */}
      {isIrdMode && subTab === 'tax_invoices' && (
        <div className="bg-white rounded-xl border border-[#E2E8F0] shadow-xs overflow-hidden">
          <div className="p-4 border-b border-[#E2E8F0] flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-[#0F172A]">Sales Invoices (IRD Electronic Tax Invoices)</h2>
              <p className="text-xs text-[#64748B]">
                Live list of IRD-compliant tax invoices &amp; CBMS synchronization status. Issue new tax invoices or credit notes from Invoicing &amp; IRD Tax.
              </p>
            </div>
            {onNavigateToIrdBilling && (
              <button
                type="button"
                onClick={onNavigateToIrdBilling}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#2450e6] hover:bg-blue-700 text-white text-xs font-semibold"
              >
                <Shield className="w-3.5 h-3.5" />
                <span>Issue IRD Tax Invoice</span>
              </button>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[11px] uppercase text-[#64748B]">
                  <th className="py-3 px-4">Invoice #</th>
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4">Customer / Vehicle</th>
                  <th className="py-3 px-4">CBMS Status</th>
                  <th className="py-3 px-4 text-right">Grand Total</th>
                  <th className="py-3 px-4 text-right">Balance Due</th>
                  <th className="py-3 px-4">Payment Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {invoices.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-[#64748B]">
                      No IRD tax invoices issued yet.
                    </td>
                  </tr>
                ) : (
                  invoices.map((inv) => {
                    const synced = Boolean(inv.irdSyncDetails?.isSynced || inv.irdCompliance?.isTransmittedToCbms);
                    return (
                      <tr key={inv.id} className="hover:bg-[#F8FAFC]">
                        <td className="py-3 px-4 font-mono font-bold text-[#2450e6]">{inv.invoiceNumber}</td>
                        <td className="py-3 px-4 font-mono">{(inv.date || inv.createdAt || '').slice(0, 10)}</td>
                        <td className="py-3 px-4">
                          <div className="font-semibold text-[#0F172A]">{inv.customerName}</div>
                          <div className="text-[10px] text-[#64748B]">{inv.vehicleReg || inv.type}</div>
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                              synced ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'
                            }`}
                          >
                            {synced ? 'CBMS Synced' : 'Pending Sync'}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-bold">NPR {formatNPR(inv.grandTotal)}</td>
                        <td className="py-3 px-4 text-right font-mono text-rose-700">NPR {formatNPR(inv.balanceDue)}</td>
                        <td className="py-3 px-4">
                          <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-700">
                            {inv.paymentStatus || inv.status || 'Unpaid'}
                          </span>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* TAB 1: ESTIMATES & QUOTATIONS                                */}
      {/* ============================================================ */}
      {subTab === 'estimates' && (
        <div className="bg-white rounded-xl border border-[#E2E8F0] shadow-xs overflow-hidden">
          <div className="p-4 border-b border-[#E2E8F0] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-[#0F172A]">Estimates &amp; Customer Quotations</h2>
              <p className="text-xs text-[#64748B]">
                Prepare VAT-included estimates, track customer approval, print Estimate Bill + Gate Pass, and convert into the Manual Invoice Register.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <div className="relative">
                <Search className="w-4 h-4 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Search estimate # or customer..."
                  className="pl-9 pr-3 py-1.5 text-xs border border-[#CBD5E1] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2450e6]/40 w-56"
                />
              </div>
              <button
                type="button"
                onClick={() => setShowEstimateModal(true)}
                className="inline-flex items-center space-x-1.5 px-3 py-1.5 bg-[#2450e6] hover:bg-[#1d42c4] text-white text-xs font-semibold rounded-lg transition"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Create Estimate</span>
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[11px] uppercase tracking-wider text-[#64748B]">
                  <th className="py-3 px-4">Estimate #</th>
                  <th className="py-3 px-4">Date / Valid Until</th>
                  <th className="py-3 px-4">Customer</th>
                  <th className="py-3 px-4 text-right">Subtotal</th>
                  <th className="py-3 px-4 text-right">VAT (13%)</th>
                  <th className="py-3 px-4 text-right">Total (VAT Incl.)</th>
                  <th className="py-3 px-4 text-center">Approval Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {filteredQuotations.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-[#64748B]">
                      No estimates or quotations yet. Click &ldquo;Create Estimate&rdquo; or prepare an estimate directly from a Job Card.
                    </td>
                  </tr>
                ) : (
                  filteredQuotations.map((q) => (
                    <tr key={q.id} className="hover:bg-[#F8FAFC] transition">
                      <td className="py-3 px-4 font-mono font-bold text-[#2450e6]">
                        {q.quotationNumber}
                        {q.gatePassNumber && (
                          <div className="text-[10px] font-normal text-sky-700">GP: {q.gatePassNumber}</div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-[#475569]">
                        <div className="font-medium text-[#0F172A]">{q.date}</div>
                        <div className="text-[10px] text-[#64748B]">Valid till {q.expiryDate}</div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-[#0F172A]">{q.customerName}</div>
                        {q.customerPhone && <div className="text-[10px] font-mono text-[#64748B]">{q.customerPhone}</div>}
                      </td>
                      <td className="py-3 px-4 text-right font-mono">NPR {formatNPR(q.subtotal)}</td>
                      <td className="py-3 px-4 text-right font-mono text-[#64748B]">NPR {formatNPR(q.vatAmount)}</td>
                      <td className="py-3 px-4 text-right font-mono font-bold text-[#0F172A]">
                        NPR {formatNPR(q.grandTotal)}
                      </td>
                      <td className="py-3 px-4 text-center">
                        <select
                          value={q.status}
                          onChange={(e) =>
                            onUpdateQuotation({
                              ...q,
                              status: e.target.value as PartsQuotation['status']
                            })
                          }
                          className="text-[11px] font-semibold px-2 py-1 rounded-md border border-[#CBD5E1] bg-white text-[#0F172A]"
                        >
                          <option value="Draft">Draft</option>
                          <option value="Sent">Sent to Customer</option>
                          <option value="Approved">Approved</option>
                          <option value="Converted to Order">Converted</option>
                          <option value="Expired">Expired</option>
                        </select>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handlePrintQuotationAsEstimate(q)}
                            className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-md bg-sky-50 hover:bg-sky-100 text-[#2450e6] font-semibold text-[11px] border border-sky-200 transition"
                            title="Print Estimate Bill & Gate Pass"
                          >
                            <Printer className="w-3 h-3" />
                            <span>Estimate Bill</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              openNewManualInvoiceModal({
                                customerId: q.customerId,
                                customerName: q.customerName,
                                customerPhone: q.customerPhone,
                                sourceType: 'Estimate',
                                sourceRefId: q.id,
                                sourceRefNumber: q.quotationNumber,
                                totalAmount: q.grandTotal,
                                notes: `Converted from Estimate ${q.quotationNumber}`
                              })
                            }
                            className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-md bg-[#2450e6] hover:bg-[#0B2F49] text-white font-semibold text-[11px] transition"
                            title="Log Physical Invoice in Manual Register"
                          >
                            <ArrowRight className="w-3 h-3" />
                            <span>Log Manual Bill</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* TAB 2: MANUAL INVOICE REGISTER                               */}
      {/* ============================================================ */}
      {!isIrdMode && subTab === 'manual_invoices' && (
        <div className="bg-white rounded-xl border border-[#E2E8F0] shadow-xs overflow-hidden">
          <div className="p-4 border-b border-[#E2E8F0] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-[#0F172A]">Manual Invoice Register</h2>
              <p className="text-xs text-[#64748B]">
                Record physical/pre-printed invoice number, date, taxable subtotal, 13% VAT, total, payment status, and scanned bill attachment. No unapproved electronic IRD tax invoice is generated.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-4 h-4 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Search SALE ID, physical #, customer..."
                  className="pl-9 pr-3 py-1.5 text-xs border border-[#CBD5E1] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2450e6]/40 w-56"
                />
              </div>

              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="text-xs px-2.5 py-1.5 rounded-lg border border-[#CBD5E1] bg-white text-[#0F172A]"
              >
                <option value="ALL">All Statuses</option>
                <option value="Paid">Paid</option>
                <option value="Partially Paid">Partially Paid</option>
                <option value="Unpaid">Unpaid</option>
              </select>

              <button
                type="button"
                onClick={() => openNewManualInvoiceModal()}
                className="inline-flex items-center space-x-1.5 px-3.5 py-1.5 bg-[#2450e6] hover:bg-[#0B2F49] text-white text-xs font-semibold rounded-lg transition"
              >
                <Plus className="w-3.5 h-3.5 text-[#0EA5E9]" />
                <span>Add Manual Invoice</span>
              </button>
            </div>
          </div>

          {/* Desktop Table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[11px] uppercase tracking-wider text-[#64748B]">
                  <th className="py-3 px-3.5">ERP Sales ID</th>
                  <th className="py-3 px-3">Billing Method</th>
                  <th className="py-3 px-3">Physical Invoice #</th>
                  <th className="py-3 px-3">Invoice Date</th>
                  <th className="py-3 px-3">Customer</th>
                  <th className="py-3 px-3 text-right">Subtotal</th>
                  <th className="py-3 px-3 text-right">VAT (13%)</th>
                  <th className="py-3 px-3 text-right">Total</th>
                  <th className="py-3 px-3 text-center">Payment Status</th>
                  <th className="py-3 px-3 text-center">Attachment</th>
                  <th className="py-3 px-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {filteredManualInvoices.length === 0 ? (
                  <tr>
                    <td colSpan={11} className="py-10 text-center text-[#64748B]">
                      No manual invoices matching your filter. Click &ldquo;Add Manual Invoice&rdquo; to log a physical invoice.
                    </td>
                  </tr>
                ) : (
                  filteredManualInvoices.map((inv) => {
                    const linkedGp = inv.gatePassId
                      ? gatePasses.find((g) => g.id === inv.gatePassId)
                      : gatePasses.find((g) => g.invoiceNumber === inv.erpSalesId || g.invoiceNumber === inv.physicalInvoiceNumber);

                    return (
                      <tr key={inv.id} className="hover:bg-[#F8FAFC] transition">
                        <td className="py-3 px-3.5 font-mono font-bold text-[#2450e6]">
                          {inv.erpSalesId}
                          {inv.sourceRefNumber && (
                            <div className="text-[10px] font-normal text-[#64748B]">{inv.sourceRefNumber}</div>
                          )}
                        </td>
                        <td className="py-3 px-3">
                          <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-700 border border-slate-200">
                            {inv.billingMethod}
                          </span>
                        </td>
                        <td className="py-3 px-3 font-mono font-bold text-[#0F172A]">
                          {inv.physicalInvoiceNumber}
                        </td>
                        <td className="py-3 px-3 font-mono text-[#475569]">{inv.invoiceDate}</td>
                        <td className="py-3 px-3">
                          <div className="font-semibold text-[#0F172A]">{inv.customerName}</div>
                          <div className="text-[10px] text-[#64748B]">
                            {inv.sourceType}
                            {inv.vehicleReg ? ` · ${inv.vehicleReg}` : ''}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-right font-mono">NPR {formatNPR(inv.subtotal)}</td>
                        <td className="py-3 px-3 text-right font-mono text-[#64748B]">NPR {formatNPR(inv.vatAmount)}</td>
                        <td className="py-3 px-3 text-right font-mono font-bold text-[#0F172A]">
                          NPR {formatNPR(inv.totalAmount)}
                          {inv.balanceDue > 0.01 && (
                            <div className="text-[10px] font-normal text-rose-600">
                              Due: NPR {formatNPR(inv.balanceDue)}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-3 text-center">
                          <span
                            className={`inline-flex px-2 py-0.5 rounded-md text-[10px] font-bold border ${paymentStatusBadge(
                              inv.paymentStatus
                            )}`}
                          >
                            {inv.paymentStatus}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-center">
                          {inv.attachmentName ? (
                            <button
                              type="button"
                              onClick={() => setPreviewAttachmentInv(inv)}
                              className="inline-flex items-center space-x-1 px-2 py-1 rounded bg-sky-50 hover:bg-sky-100 text-[#2450e6] border border-sky-200 text-[10px] font-semibold transition"
                              title={inv.attachmentName}
                            >
                              <Paperclip className="w-3 h-3" />
                              <span className="max-w-[85px] truncate">{inv.attachmentName}</span>
                            </button>
                          ) : (
                            <span className="text-[10px] text-[#94A3B8]">—</span>
                          )}
                        </td>
                        <td className="py-3 px-3.5 text-right">
                          <div className="inline-flex items-center gap-1">
                            {inv.balanceDue > 0.01 && (
                              <button
                                type="button"
                                onClick={() => openCollectPaymentModal(inv)}
                                className="px-2 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-semibold transition"
                                title="Collect Payment"
                              >
                                Collect
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                if (linkedGp && onOpenGatePass) {
                                  onOpenGatePass(linkedGp);
                                } else {
                                  onIssueGatePassForManualSale(inv);
                                }
                              }}
                              className="p-1.5 rounded bg-slate-100 hover:bg-sky-100 text-[#2450e6] transition"
                              title={linkedGp ? `View Gate Pass ${linkedGp.passNumber}` : 'Issue Gate Pass'}
                            >
                              <Shield className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditManualInvoiceModal(inv)}
                              className="p-1.5 rounded bg-slate-100 hover:bg-slate-200 text-[#475569] transition"
                              title="Edit Manual Invoice"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            {currentUser.role === 'Admin' && (
                              <button
                                type="button"
                                onClick={() => onDeleteManualInvoice(inv.id)}
                                className="p-1.5 rounded bg-rose-50 hover:bg-rose-100 text-rose-600 transition"
                                title="Delete Entry"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Mobile Card Layout */}
          <div className="md:hidden divide-y divide-[#E2E8F0]">
            {filteredManualInvoices.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#64748B]">
                No manual invoices logged yet.
              </div>
            ) : (
              filteredManualInvoices.map((inv) => (
                <div key={inv.id} className="p-4 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono font-bold text-xs text-[#2450e6]">{inv.erpSalesId}</span>
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-700">
                          {inv.billingMethod}
                        </span>
                      </div>
                      <p className="text-xs font-bold text-[#0F172A] mt-0.5">{inv.customerName}</p>
                      <p className="text-[11px] font-mono text-[#64748B]">
                        Physical #: {inv.physicalInvoiceNumber} · {inv.invoiceDate}
                      </p>
                    </div>
                    <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${paymentStatusBadge(inv.paymentStatus)}`}>
                      {inv.paymentStatus}
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-[11px] bg-[#F8FAFC] p-2.5 rounded-lg border border-[#E2E8F0]">
                    <div>
                      <span className="text-[#64748B] block text-[10px]">Subtotal</span>
                      <span className="font-mono font-semibold">NPR {formatNPR(inv.subtotal)}</span>
                    </div>
                    <div>
                      <span className="text-[#64748B] block text-[10px]">VAT (13%)</span>
                      <span className="font-mono font-semibold">NPR {formatNPR(inv.vatAmount)}</span>
                    </div>
                    <div>
                      <span className="text-[#64748B] block text-[10px]">Total</span>
                      <span className="font-mono font-bold text-[#0F172A]">NPR {formatNPR(inv.totalAmount)}</span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    {inv.attachmentName ? (
                      <button
                        type="button"
                        onClick={() => setPreviewAttachmentInv(inv)}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0284C7]"
                      >
                        <Paperclip className="w-3 h-3" />
                        <span className="truncate max-w-[140px]">{inv.attachmentName}</span>
                      </button>
                    ) : (
                      <span className="text-[11px] text-[#94A3B8]">No scan attached</span>
                    )}

                    <div className="flex items-center gap-1.5">
                      {inv.balanceDue > 0.01 && (
                        <button
                          type="button"
                          onClick={() => openCollectPaymentModal(inv)}
                          className="px-2.5 py-1 rounded bg-emerald-600 text-white text-[11px] font-semibold"
                        >
                          Collect
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onIssueGatePassForManualSale(inv)}
                        className="px-2.5 py-1 rounded bg-sky-50 text-[#2450e6] border border-sky-200 text-[11px] font-semibold"
                      >
                        Gate Pass
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditManualInvoiceModal(inv)}
                        className="px-2.5 py-1 rounded bg-slate-100 text-slate-700 text-[11px] font-semibold"
                      >
                        Edit
                      </button>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* TAB 3: SALES REGISTER                                        */}
      {/* ============================================================ */}
      {subTab === 'sales_register' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-white rounded-xl border border-[#E2E8F0] p-4">
              <p className="text-[11px] uppercase font-semibold text-[#64748B]">Service Revenue</p>
              <p className="text-lg font-bold font-mono text-[#2450e6] mt-1">
                NPR {formatNPR(registerSummary.serviceRev)}
              </p>
            </div>
            <div className="bg-white rounded-xl border border-[#E2E8F0] p-4">
              <p className="text-[11px] uppercase font-semibold text-[#64748B]">Parts Revenue</p>
              <p className="text-lg font-bold font-mono text-[#0284C7] mt-1">
                NPR {formatNPR(registerSummary.partsRev)}
              </p>
            </div>
            <div className="bg-white rounded-xl border border-[#E2E8F0] p-4">
              <p className="text-[11px] uppercase font-semibold text-[#64748B]">Returns Deducted</p>
              <p className="text-lg font-bold font-mono text-rose-600 mt-1">
                - NPR {formatNPR(registerSummary.returnsTotal)}
              </p>
            </div>
            <div className="bg-[#2450e6] text-white rounded-xl p-4">
              <p className="text-[11px] uppercase font-semibold text-sky-200">Net Sales (VAT Incl.)</p>
              <p className="text-lg font-bold font-mono mt-1">
                NPR {formatNPR(registerSummary.netTotal)}
              </p>
              <p className="text-[10px] text-sky-200/80 font-mono mt-0.5">
                Net 13% VAT Component: NPR {formatNPR(registerSummary.netVat)}
              </p>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-[#E2E8F0] shadow-xs overflow-hidden">
            <div className="p-4 border-b border-[#E2E8F0] flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={registerSourceFilter}
                  onChange={(e) => setRegisterSourceFilter(e.target.value)}
                  className="text-xs px-2.5 py-1.5 rounded-lg border border-[#CBD5E1] bg-white"
                >
                  <option value="ALL">All Categories</option>
                  <option value="Service Revenue">Service Revenue</option>
                  <option value="Parts Revenue">Parts Revenue</option>
                  <option value="Sales Return">Sales Returns</option>
                </select>
                <input
                  type="date"
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                  className="text-xs px-2.5 py-1.5 rounded-lg border border-[#CBD5E1]"
                  aria-label="Filter from date"
                />
                <input
                  type="date"
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                  className="text-xs px-2.5 py-1.5 rounded-lg border border-[#CBD5E1]"
                  aria-label="Filter to date"
                />
              </div>

              <button
                type="button"
                onClick={handleExportRegisterCsv}
                className="inline-flex items-center space-x-1.5 px-3 py-1.5 bg-[#2450e6] hover:bg-[#0B2F49] text-white text-xs font-semibold rounded-lg transition"
              >
                <Download className="w-3.5 h-3.5 text-[#0EA5E9]" />
                <span>Export CSV</span>
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[11px] uppercase tracking-wider text-[#64748B]">
                    <th className="py-3 px-4">Date</th>
                    <th className="py-3 px-4">ERP Ref</th>
                    <th className="py-3 px-4">Physical Bill / Credit Note</th>
                    <th className="py-3 px-4">Customer</th>
                    <th className="py-3 px-4">Category</th>
                    <th className="py-3 px-4 text-right">Subtotal</th>
                    <th className="py-3 px-4 text-right">VAT (13%)</th>
                    <th className="py-3 px-4 text-right">Total</th>
                    <th className="py-3 px-4 text-center">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {salesRegisterRows.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-10 text-center text-[#64748B]">
                        No sales or return records found for the selected filter.
                      </td>
                    </tr>
                  ) : (
                    salesRegisterRows.map((row) => (
                      <tr key={row.id} className="hover:bg-[#F8FAFC]">
                        <td className="py-3 px-4 font-mono text-[#475569]">{row.date}</td>
                        <td className="py-3 px-4 font-mono font-bold text-[#2450e6]">{row.refNo}</td>
                        <td className="py-3 px-4 font-mono text-[#0F172A]">{row.physicalNo}</td>
                        <td className="py-3 px-4">
                          <div className="font-semibold text-[#0F172A]">{row.customerName}</div>
                          <div className="text-[10px] text-[#64748B]">{row.sourceLabel}</div>
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`inline-flex px-2 py-0.5 rounded text-[10px] font-bold ${
                              row.category === 'Sales Return'
                                ? 'bg-rose-50 text-rose-700'
                                : row.category === 'Parts Revenue'
                                ? 'bg-sky-50 text-[#2450e6]'
                                : 'bg-indigo-50 text-indigo-700'
                            }`}
                          >
                            {row.category}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right font-mono">NPR {formatNPR(row.subtotal)}</td>
                        <td className="py-3 px-4 text-right font-mono text-[#64748B]">NPR {formatNPR(row.vatAmount)}</td>
                        <td
                          className={`py-3 px-4 text-right font-mono font-bold ${
                            row.sign < 0 ? 'text-rose-600' : 'text-[#0F172A]'
                          }`}
                        >
                          NPR {formatNPR(row.totalAmount)}
                        </td>
                        <td className="py-3 px-4 text-center text-[11px] font-semibold text-[#475569]">
                          {row.status}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* TAB 4: PAYMENT COLLECTION                                    */}
      {/* ============================================================ */}
      {subTab === 'payments' && (
        <div className="space-y-5">
          {/* Payment Channel Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-white rounded-xl border border-[#E2E8F0] p-4 flex items-center justify-between">
              <div>
                <p className="text-[11px] font-semibold uppercase text-[#64748B]">Cash Collected</p>
                <p className="text-lg font-bold font-mono text-[#0F172A] mt-1">
                  NPR {formatNPR(paymentMethodTotals.Cash)}
                </p>
              </div>
              <Banknote className="w-7 h-7 text-emerald-600/80" />
            </div>
            <div className="bg-white rounded-xl border border-[#E2E8F0] p-4 flex items-center justify-between">
              <div>
                <p className="text-[11px] font-semibold uppercase text-[#64748B]">Bank Transfer</p>
                <p className="text-lg font-bold font-mono text-[#0F172A] mt-1">
                  NPR {formatNPR(paymentMethodTotals.Bank)}
                </p>
              </div>
              <Building2 className="w-7 h-7 text-[#2450e6]/80" />
            </div>
            <div className="bg-white rounded-xl border border-[#E2E8F0] p-4 flex items-center justify-between">
              <div>
                <p className="text-[11px] font-semibold uppercase text-[#64748B]">QR / Fonepay</p>
                <p className="text-lg font-bold font-mono text-[#0F172A] mt-1">
                  NPR {formatNPR(paymentMethodTotals.QR)}
                </p>
              </div>
              <QrCode className="w-7 h-7 text-[#0EA5E9]" />
            </div>
            <div className="bg-amber-50 rounded-xl border border-amber-200 p-4 flex items-center justify-between">
              <div>
                <p className="text-[11px] font-semibold uppercase text-amber-800">Credit / Outstanding</p>
                <p className="text-lg font-bold font-mono text-amber-900 mt-1">
                  NPR {formatNPR(totalOutstanding)}
                </p>
              </div>
              <CreditCard className="w-7 h-7 text-amber-600" />
            </div>
          </div>

          {/* Outstanding Receivables Queue */}
          <div className="bg-white rounded-xl border border-[#E2E8F0] shadow-xs overflow-hidden">
            <div className="p-4 border-b border-[#E2E8F0]">
              <h2 className="text-sm font-bold text-[#0F172A]">Outstanding &amp; Credit Balances</h2>
              <p className="text-xs text-[#64748B]">
                Collect Cash, Bank, QR, or Credit settlements against unpaid or partially paid manual invoices.
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[11px] uppercase text-[#64748B]">
                    <th className="py-3 px-4">ERP Sales ID</th>
                    <th className="py-3 px-4">Physical Invoice #</th>
                    <th className="py-3 px-4">Customer</th>
                    <th className="py-3 px-4 text-right">Invoice Total</th>
                    <th className="py-3 px-4 text-right">Paid</th>
                    <th className="py-3 px-4 text-right">Balance Due</th>
                    <th className="py-3 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {outstandingManualInvoices.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-emerald-700 font-medium">
                        All manual invoices are fully settled! Zero outstanding receivables.
                      </td>
                    </tr>
                  ) : (
                    outstandingManualInvoices.map((inv) => (
                      <tr key={inv.id} className="hover:bg-[#F8FAFC]">
                        <td className="py-3 px-4 font-mono font-bold text-[#2450e6]">{inv.erpSalesId}</td>
                        <td className="py-3 px-4 font-mono">{inv.physicalInvoiceNumber}</td>
                        <td className="py-3 px-4 font-semibold text-[#0F172A]">{inv.customerName}</td>
                        <td className="py-3 px-4 text-right font-mono">NPR {formatNPR(inv.totalAmount)}</td>
                        <td className="py-3 px-4 text-right font-mono text-emerald-700">NPR {formatNPR(inv.paidAmount)}</td>
                        <td className="py-3 px-4 text-right font-mono font-bold text-rose-600">
                          NPR {formatNPR(inv.balanceDue)}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => openCollectPaymentModal(inv)}
                            className="inline-flex items-center space-x-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition"
                          >
                            <Wallet className="w-3.5 h-3.5" />
                            <span>Collect Payment</span>
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Payment Receipts Ledger */}
          <div className="bg-white rounded-xl border border-[#E2E8F0] shadow-xs overflow-hidden">
            <div className="p-4 border-b border-[#E2E8F0]">
              <h2 className="text-sm font-bold text-[#0F172A]">Payment Receipts History</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[11px] uppercase text-[#64748B]">
                    <th className="py-3 px-4">Receipt #</th>
                    <th className="py-3 px-4">Date</th>
                    <th className="py-3 px-4">ERP Sales ID / Bill #</th>
                    <th className="py-3 px-4">Customer</th>
                    <th className="py-3 px-4">Method</th>
                    <th className="py-3 px-4">Reference</th>
                    <th className="py-3 px-4 text-right">Amount</th>
                    <th className="py-3 px-4">Recorded By</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {paymentReceipts.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-8 text-center text-[#64748B]">
                        No payment receipts recorded yet.
                      </td>
                    </tr>
                  ) : (
                    [...paymentReceipts]
                      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
                      .map((r) => (
                        <tr key={r.id} className="hover:bg-[#F8FAFC]">
                          <td className="py-3 px-4 font-mono font-bold text-[#2450e6]">{r.receiptNumber}</td>
                          <td className="py-3 px-4 font-mono text-[#475569]">{r.date}</td>
                          <td className="py-3 px-4 font-mono">
                            {r.erpSalesId}
                            {r.physicalInvoiceNumber ? ` (${r.physicalInvoiceNumber})` : ''}
                          </td>
                          <td className="py-3 px-4 font-semibold text-[#0F172A]">{r.customerName}</td>
                          <td className="py-3 px-4">
                            <span className="px-2 py-0.5 rounded bg-sky-50 text-[#2450e6] font-bold text-[10px] border border-sky-200">
                              {r.method}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-[#475569]">{r.referenceNumber || '—'}</td>
                          <td className="py-3 px-4 text-right font-mono font-bold text-emerald-700">
                            NPR {formatNPR(r.amount)}
                          </td>
                          <td className="py-3 px-4 text-[#475569]">{r.recordedBy}</td>
                        </tr>
                      ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Customer Advance, Refund & Multi-Invoice Allocation Workspace */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setAllocError(null);
                const cust = customers.find((c) => c.id === advCustomerId) || customers[0];
                const acc = activeFinAccounts.find((a) => a.id === advAccountId);
                const amt = round2(parseFloat(advAmount) || 0);
                if (!cust || !acc || amt <= 0) {
                  setAllocError('Select customer, active Cash/Bank account, and valid amount > 0.');
                  return;
                }
                if (advMode === 'advance') {
                  const receipt: SalesPaymentReceipt = {
                    id: `ADV-${Date.now()}`,
                    receiptNumber: `ADV-${String(paymentReceipts.length + 1).padStart(5, '0')}`,
                    erpSalesId: 'ADVANCE',
                    manualInvoiceId: '',
                    customerId: cust.id,
                    customerName: cust.name,
                    date: advDate,
                    amount: amt,
                    method: acc.accountType === 'cash' ? 'Cash' : 'Bank',
                    financialAccountId: acc.id,
                    isAdvance: true,
                    currencyCode: acc.currencyCode || 'NPR',
                    referenceNumber: advRef.trim() || undefined,
                    notes: advNotes.trim() || 'Customer Advance Deposit',
                    recordedBy: currentUser.name,
                    createdAt: new Date().toISOString(),
                  };
                  onRecordPayment(receipt);
                  setAdvAmount('');
                  setAdvRef('');
                  setAdvNotes('');
                  setFeedbackBanner(
                    `Customer Advance ${receipt.receiptNumber} (NPR ${formatNPR(amt)}) posted to ${acc.displayName} / AR 1100. Allocate to open invoices below.`
                  );
                } else {
                  const res = onRecordCustomerRefund?.({
                    customerId: cust.id,
                    customerName: cust.name,
                    date: advDate,
                    amount: amt,
                    financialAccountId: acc.id,
                    reason: advNotes.trim() || advRef.trim() || 'Customer advance / credit refund',
                  });
                  if (res && typeof res === 'object' && 'success' in res && !res.success) {
                    setAllocError(res.error || 'Could not post customer refund.');
                    return;
                  }
                  setAdvAmount('');
                  setAdvRef('');
                  setAdvNotes('');
                  setFeedbackBanner(`Customer refund of NPR ${formatNPR(amt)} to ${cust.name} posted via ${acc.displayName}.`);
                }
              }}
              className="bg-white rounded-xl border border-[#E2E8F0] p-5 space-y-3 shadow-xs"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-[#0F172A]">Customer Advance Receipt / Refund</h3>
                <div className="flex gap-1">
                  {(['advance', 'refund'] as const).map((k) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setAdvMode(k)}
                      className={`px-2.5 py-1 rounded text-[11px] font-semibold ${
                        advMode === k ? 'bg-[#2450e6] text-white' : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {k === 'advance' ? 'Receive Advance' : 'Customer Refund'}
                    </button>
                  ))}
                </div>
              </div>
              {allocError && (
                <div className="bg-rose-50 border border-rose-200 text-rose-700 px-3 py-2 rounded-lg text-xs">
                  {allocError}
                </div>
              )}
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Customer</label>
                <select
                  value={advCustomerId}
                  onChange={(e) => setAdvCustomerId(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                >
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.phone})
                    </option>
                  ))}
                </select>
              </div>
              <FinancialAccountSelector
                label={advMode === 'advance' ? 'Deposit Into Account (Active Cash / Bank)' : 'Refund From Account (Active Cash / Bank)'}
                accounts={financialAccounts}
                filterType="all"
                value={advAccountId}
                onChange={setAdvAccountId}
                canViewAccountNumber={canViewAccountNumber}
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="date"
                  value={advDate}
                  onChange={(e) => setAdvDate(e.target.value)}
                  className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
                <input
                  type="number"
                  min="1"
                  step="0.01"
                  required
                  placeholder="Amount (NPR)"
                  value={advAmount}
                  onChange={(e) => setAdvAmount(e.target.value)}
                  className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
              </div>
              <input
                type="text"
                placeholder="Ref # / Cheque / QR Txn ID"
                value={advRef}
                onChange={(e) => setAdvRef(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <input
                type="text"
                placeholder="Notes / Reason"
                value={advNotes}
                onChange={(e) => setAdvNotes(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <button type="submit" className="w-full py-2 bg-[#2450e6] hover:bg-blue-700 text-white text-xs font-semibold rounded-lg">
                {advMode === 'advance' ? 'Post Customer Advance to GL' : 'Post Customer Refund to GL'}
              </button>
            </form>

            {/* Multi-Invoice Allocation Panel (Zero Duplicate GL) */}
            <div className="bg-white rounded-xl border border-[#E2E8F0] p-5 space-y-3 shadow-xs">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-[#0F172A] flex items-center gap-1.5">
                  <Layers className="w-4 h-4 text-[#2450e6]" /> Multi-Invoice Payment Allocation
                </h3>
              </div>
              <p className="text-[11px] text-[#64748B]">
                Allocate unallocated customer payments/advances to open invoices (oldest due first or manual). Sub-ledger matching posts ZERO duplicate GL entries.
              </p>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  setAllocError(null);
                  const pay = paymentReceipts.find((p) => p.id === allocPaymentId);
                  if (!pay || !allocDocKey) {
                    setAllocError('Select a payment and a target invoice.');
                    return;
                  }
                  const [docType, docId] = allocDocKey.split('::');
                  const manualInv = docType === 'manual_invoice' ? manualInvoices.find((m) => m.id === docId) : undefined;
                  const irdInv = docType === 'ird_invoice' ? invoices.find((i) => i.id === docId) : undefined;
                  const amt = round2(parseFloat(allocAmountInput) || 0);
                  if ((!manualInv && !irdInv) || amt <= 0) {
                    setAllocError('Enter a valid allocation amount.');
                    return;
                  }
                  const res = onAllocateCustomerPayment?.({
                    paymentId: pay.id,
                    targetDocType: docType as 'manual_invoice' | 'ird_invoice',
                    targetDocId: docId,
                    targetDocNumber: manualInv ? manualInv.erpSalesId : irdInv!.invoiceNumber,
                    allocatedAmount: amt,
                  });
                  if (res && typeof res === 'object' && 'success' in res && !res.success) {
                    setAllocError(res.error || 'Allocation rejected.');
                    return;
                  }
                  setAllocAmountInput('');
                  setFeedbackBanner(
                    `Allocated NPR ${formatNPR(amt)} from ${pay.receiptNumber} to ${manualInv ? manualInv.erpSalesId : irdInv!.invoiceNumber}. Zero duplicate GL postings.`
                  );
                }}
                className="space-y-2.5"
              >
                <select
                  value={allocPaymentId}
                  onChange={(e) => {
                    setAllocPaymentId(e.target.value);
                    setAllocDocKey('');
                  }}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                >
                  <option value="">-- Select Payment / Advance with Unallocated Balance --</option>
                  {paymentReceipts
                    .filter((p) => !p.isRefund)
                    .map((p) => {
                      const unalloc = computePaymentUnallocated(p.amount, customerAllocations, p.id);
                      return (
                        <option key={p.id} value={p.id} disabled={unalloc <= 0.01}>
                          {p.receiptNumber} · {p.customerName} · Unallocated NPR {formatNPR(unalloc)}
                        </option>
                      );
                    })}
                </select>
                {(() => {
                  const selPay = paymentReceipts.find((p) => p.id === allocPaymentId);
                  const custKey = selPay ? selPay.customerName.trim().toLowerCase() : '';
                  const openDocs = selPay
                    ? [
                        ...manualInvoices
                          .filter(
                            (m) =>
                              (m.customerId && selPay.customerId ? m.customerId === selPay.customerId : m.customerName.trim().toLowerCase() === custKey) &&
                              computeDocumentOutstanding(m.totalAmount, customerAllocations, m.id) > 0.01
                          )
                          .map((m) => ({
                            key: `manual_invoice::${m.id}`,
                            id: m.id,
                            docType: 'manual_invoice' as const,
                            docNum: m.erpSalesId,
                            dueDate: m.dueDate || m.invoiceDate,
                            out: computeDocumentOutstanding(m.totalAmount, customerAllocations, m.id),
                          })),
                        ...invoices
                          .filter(
                            (i) =>
                              i.type !== 'Credit Note' &&
                              (i.customerId && selPay.customerId ? i.customerId === selPay.customerId : i.customerName.trim().toLowerCase() === custKey) &&
                              computeDocumentOutstanding(i.grandTotal, customerAllocations, i.id) > 0.01
                          )
                          .map((i) => ({
                            key: `ird_invoice::${i.id}`,
                            id: i.id,
                            docType: 'ird_invoice' as const,
                            docNum: i.invoiceNumber,
                            dueDate: i.dueDate || (i.date || '').slice(0, 10),
                            out: computeDocumentOutstanding(i.grandTotal, customerAllocations, i.id),
                          })),
                      ]
                    : [];
                  return (
                    <>
                      <select
                        value={allocDocKey}
                        onChange={(e) => {
                          setAllocDocKey(e.target.value);
                          const hit = openDocs.find((d) => d.key === e.target.value);
                          if (hit && selPay) {
                            const unalloc = computePaymentUnallocated(selPay.amount, customerAllocations, selPay.id);
                            setAllocAmountInput(String(round2(Math.min(unalloc, hit.out))));
                          }
                        }}
                        className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                      >
                        <option value="">-- Choose Open Invoice (Same Customer) --</option>
                        {openDocs.map((d) => (
                          <option key={d.key} value={d.key}>
                            {d.docNum} · Due NPR {formatNPR(d.out)}
                          </option>
                        ))}
                      </select>
                      <div className="flex gap-2">
                        <input
                          type="number"
                          min="0.01"
                          step="0.01"
                          placeholder="Amount to Allocate (NPR)"
                          value={allocAmountInput}
                          onChange={(e) => setAllocAmountInput(e.target.value)}
                          className="flex-1 px-3 py-2 text-xs border border-slate-300 rounded-lg"
                        />
                        <button type="submit" className="px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-lg">
                          Allocate
                        </button>
                        {selPay && openDocs.length > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              const unalloc = computePaymentUnallocated(selPay.amount, customerAllocations, selPay.id);
                              const suggestions = suggestOldestDueFirstAllocations(
                                unalloc,
                                openDocs.map((d) => ({
                                  targetDocId: d.id,
                                  targetDocNumber: d.docNum,
                                  targetDocType: d.docType,
                                  dueDate: d.dueDate,
                                  outstandingAmount: d.out,
                                }))
                              );
                              let count = 0;
                              suggestions.forEach((s) => {
                                const res = onAllocateCustomerPayment?.({
                                  paymentId: selPay.id,
                                  targetDocType: s.targetDocType as 'manual_invoice' | 'ird_invoice',
                                  targetDocId: s.targetDocId,
                                  targetDocNumber: s.targetDocNumber,
                                  allocatedAmount: s.suggestedAmount,
                                });
                                if (!res || res.success) count += 1;
                              });
                              setFeedbackBanner(`Auto-allocated ${selPay.receiptNumber} across ${count} oldest-due invoice(s).`);
                            }}
                            className="px-3 py-2 bg-[#2450e6] text-white text-xs font-semibold rounded-lg"
                          >
                            Auto Oldest
                          </button>
                        )}
                      </div>
                    </>
                  );
                })()}
              </form>

              {getActiveAllocations(customerAllocations).length > 0 && (
                <div className="pt-2 border-t border-slate-200 space-y-1.5 max-h-44 overflow-y-auto">
                  <div className="text-[11px] font-bold text-slate-700">Active Customer Allocations</div>
                  {getActiveAllocations(customerAllocations).map((al) => (
                    <div key={al.id} className="flex items-center justify-between text-[11px] bg-slate-50 px-2.5 py-1.5 rounded">
                      <span>
                        <strong className="font-mono text-[#2450e6]">{al.targetDocNumber}</strong> · {al.partyName} ·{' '}
                        <strong className="font-mono">NPR {formatNPR(al.allocatedAmount)}</strong>
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          const res = onReverseAllocation?.(al.id, 'User de-allocated customer payment');
                          if (res && typeof res === 'object' && 'success' in res && !res.success) {
                            setAllocError(res.error || 'Could not reverse allocation.');
                          } else {
                            setFeedbackBanner(`De-allocated NPR ${formatNPR(al.allocatedAmount)} from ${al.targetDocNumber}. Cash/Bank unchanged.`);
                          }
                        }}
                        className="inline-flex items-center gap-1 text-rose-700 hover:underline font-semibold"
                      >
                        <Undo2 className="w-3 h-3" /> De-Allocate
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* TAB 5: SALES RETURNS & CREDIT NOTES                          */}
      {/* ============================================================ */}
      {subTab === 'returns' && (
        <div className="bg-white rounded-xl border border-[#E2E8F0] shadow-xs overflow-hidden">
          <div className="p-4 border-b border-[#E2E8F0] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-[#0F172A]">Sales Returns, Cancellations &amp; Manual Credit Notes</h2>
              <p className="text-xs text-[#64748B]">
                Manage non-IRD returns, cancellations, and price adjustments with complete audit trail and optional spare parts restocking.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setRetError('');
                setShowReturnModal(true);
              }}
              className="inline-flex items-center space-x-1.5 px-3.5 py-1.5 bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold rounded-lg transition"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Record Return / Credit Note</span>
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[11px] uppercase text-[#64748B]">
                  <th className="py-3 px-4">Return / Credit Note #</th>
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4">Linked Sale</th>
                  <th className="py-3 px-4">Customer &amp; Reason</th>
                  <th className="py-3 px-4">Type</th>
                  <th className="py-3 px-4 text-right">Subtotal Adj.</th>
                  <th className="py-3 px-4 text-right">VAT (13%)</th>
                  <th className="py-3 px-4 text-right">Total Adj.</th>
                  <th className="py-3 px-4">Audit</th>
                  <th className="py-3 px-4 text-right">Slip</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {salesReturns.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="py-10 text-center text-[#64748B]">
                      No sales returns or credit adjustments recorded yet.
                    </td>
                  </tr>
                ) : (
                  [...salesReturns]
                    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
                    .map((ret) => (
                      <tr key={ret.id} className="hover:bg-[#F8FAFC]">
                        <td className="py-3 px-4 font-mono">
                          <div className="font-bold text-rose-700">{ret.returnNumber}</div>
                          <div className="text-[10px] text-[#64748B]">CN: {ret.creditNoteNumber}</div>
                        </td>
                        <td className="py-3 px-4 font-mono text-[#475569]">{ret.date}</td>
                        <td className="py-3 px-4 font-mono">
                          <div className="font-semibold text-[#2450e6]">{ret.erpSalesId}</div>
                          {ret.physicalInvoiceNumber && (
                            <div className="text-[10px] text-[#64748B]">Bill #{ret.physicalInvoiceNumber}</div>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-semibold text-[#0F172A]">{ret.customerName}</div>
                          <div className="text-[11px] text-[#64748B] max-w-xs truncate">{ret.reason}</div>
                        </td>
                        <td className="py-3 px-4">
                          <span className="px-2 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200 font-bold text-[10px]">
                            {ret.returnType}
                          </span>
                          {ret.restockParts && (
                            <div className="text-[10px] text-emerald-700 font-semibold mt-0.5">Stock Restocked</div>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right font-mono">NPR {formatNPR(ret.subtotalAdjustment)}</td>
                        <td className="py-3 px-4 text-right font-mono text-[#64748B]">NPR {formatNPR(ret.vatAdjustment)}</td>
                        <td className="py-3 px-4 text-right font-mono font-bold text-rose-700">
                          NPR {formatNPR(ret.totalAdjustment)}
                        </td>
                        <td className="py-3 px-4 text-[11px] text-[#475569]">
                          <div>{ret.recordedBy}</div>
                          <div className="text-[10px] text-[#94A3B8]">{ret.refundMethod}</div>
                        </td>
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => setPrintReturnRecord(ret)}
                            className="inline-flex items-center space-x-1 px-2.5 py-1 rounded bg-slate-100 hover:bg-slate-200 text-[#0F172A] text-[11px] font-semibold transition"
                          >
                            <Printer className="w-3 h-3" />
                            <span>Print</span>
                          </button>
                        </td>
                      </tr>
                    ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* CUSTOMER SUB-LEDGER TAB */}
      {subTab === 'customer_ledger' && (
        <div className="bg-white rounded-xl border border-[#E2E8F0] shadow-xs overflow-hidden">
          <div className="p-4 border-b border-[#E2E8F0]">
            <h2 className="text-sm font-bold text-[#0F172A]">Customer Sub-Ledger &amp; Net Balances</h2>
            <p className="text-xs text-[#64748B]">
              Reconciles Total Invoiced (Manual &amp; IRD), Payments Received, Credit Notes, and Refunds into Net Receivable Due vs Customer Advance Credit.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[11px] uppercase text-[#64748B]">
                  <th className="py-3 px-4">Customer</th>
                  <th className="py-3 px-4 text-right">Total Invoiced</th>
                  <th className="py-3 px-4 text-right">Payments Received</th>
                  <th className="py-3 px-4 text-right">Credit Notes</th>
                  <th className="py-3 px-4 text-right">Refunds</th>
                  <th className="py-3 px-4 text-right">Net Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {customerLedgerRows.map((row) => (
                  <tr key={row.customer.id} className="hover:bg-[#F8FAFC]">
                    <td className="py-3 px-4">
                      <div className="font-semibold text-[#0F172A]">{row.customer.name}</div>
                      <div className="text-[10px] text-[#64748B]">{row.customer.phone}</div>
                    </td>
                    <td className="py-3 px-4 text-right font-mono">NPR {formatNPR(row.totalInvoiced)}</td>
                    <td className="py-3 px-4 text-right font-mono text-emerald-700">NPR {formatNPR(row.totalPaymentsReceived)}</td>
                    <td className="py-3 px-4 text-right font-mono text-amber-700">NPR {formatNPR(row.totalCreditNotes)}</td>
                    <td className="py-3 px-4 text-right font-mono">NPR {formatNPR(row.totalRefunds)}</td>
                    <td className="py-3 px-4 text-right font-mono font-bold">
                      {row.receivableDue > 0 ? (
                        <span className="text-rose-700">Due NPR {formatNPR(row.receivableDue)}</span>
                      ) : row.advanceCredit > 0 ? (
                        <span className="text-emerald-700">Advance NPR {formatNPR(row.advanceCredit)}</span>
                      ) : (
                        <span className="text-slate-500">Settled</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {(subTab === 'challans' || subTab === 'party_analysis') && (
        <SalesPurchaseExtrasPanel
          mode={subTab}
          customers={customers}
          parts={parts}
          salesOrders={salesOrders}
          purchaseOrders={purchaseOrders}
          manualInvoices={manualInvoices}
          deliveryChallans={deliveryChallans}
          purchaseReturns={purchaseReturns}
          areaAgents={areaAgents}
          currentUserName={currentUser.name}
          onAddChallan={onAddChallan}
          onAddPurchaseReturn={onAddPurchaseReturn}
          onAddAreaAgent={onAddAreaAgent}
        />
      )}

      {/* ============================================================ */}
      {/* MODAL: ADD / EDIT MANUAL INVOICE REGISTER                    */}
      {/* ============================================================ */}
      {showManualModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/40 backdrop-blur-[2px] p-3 sm:p-6 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-[0_24px_64px_-16px_rgba(16,24,40,0.18)] border border-[#E8EBF0] w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 bg-white border-b border-[#ECEEF2] flex items-center justify-between gap-3">
              <div>
                <h3 className="text-[16px] font-bold text-[#111827]">
                  {editingManualInvoice ? 'Edit Manual Invoice Entry' : 'Log Physical Invoice in Manual Register'}
                </h3>
                <p className="text-xs text-[#6B7280] mt-0.5">
                  Records your pre-printed / physical bill for ERP tracking. Does not generate an electronic IRD tax invoice.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowManualModal(false)}
                className="w-9 h-9 rounded-xl border border-[#E5E7EB] bg-white hover:bg-[#F8F9FB] text-[#6B7280] hover:text-[#111827] flex items-center justify-center transition cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveManualInvoice} className="overflow-y-auto p-6 space-y-4 bg-[#F8F9FB] text-xs">
              {editingManualInvoice && (
                <RecordLockBanner
                  isLockedByOther={manualInvoiceLock.isLockedByOther}
                  lockHolder={manualInvoiceLock.lockHolder}
                  canTakeOver={manualInvoiceLock.canTakeOver}
                  onTakeOver={manualInvoiceLock.takeOverLock}
                  isStaleVersion={isStaleEditingManualInv}
                  staleModifiedBy={liveEditingManualInv?.lastModifiedBy}
                  staleModifiedByRole={liveEditingManualInv?.lastModifiedByRole}
                  onReloadLatest={
                    liveEditingManualInv
                      ? () => {
                          setEditingManualInvoice(liveEditingManualInv);
                          setMPhysicalNo(liveEditingManualInv.physicalInvoiceNumber);
                          setMDate(liveEditingManualInv.invoiceDate);
                          setMCustomerName(liveEditingManualInv.customerName);
                          setMNotes(liveEditingManualInv.notes || '');
                        }
                      : undefined
                  }
                />
              )}
              {mFormError && (
                <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 font-semibold flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{mFormError}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-[#334155] mb-1">ERP Sales ID</label>
                  <input
                    type="text"
                    value={mErpSalesId}
                    onChange={(e) => setMErpSalesId(e.target.value)}
                    disabled={Boolean(editingManualInvoice)}
                    className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1] font-mono font-bold bg-slate-50 disabled:bg-slate-100 disabled:text-slate-600"
                    required
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#334155] mb-1">Billing Method</label>
                  <input
                    type="text"
                    value="Manual"
                    disabled
                    className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1] bg-slate-100 text-slate-600 font-semibold"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#334155] mb-1">
                    Physical Invoice # <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={mPhysicalNo}
                    onChange={(e) => setMPhysicalNo(e.target.value)}
                    placeholder="e.g. 2083/0845"
                    className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1] font-mono"
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-[#334155] mb-1">
                    Invoice Date <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="date"
                    value={mDate}
                    onChange={(e) => setMDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1]"
                    required
                  />
                </div>

                <div>
                  <label className="block font-semibold text-[#334155] mb-1">Source Type</label>
                  <select
                    value={mSourceType}
                    onChange={(e) => setMSourceType(e.target.value as ManualBillingSourceType)}
                    className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1] bg-white"
                  >
                    <option value="Job Card">Job Card</option>
                    <option value="OTC Parts Sale">OTC Parts Sale</option>
                    <option value="Estimate">Estimate</option>
                    <option value="Direct Sale">Direct Sale</option>
                  </select>
                </div>
              </div>

              {/* Customer & Reference */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-[#334155] mb-1">
                    Customer <span className="text-rose-500">*</span>
                  </label>
                  <select
                    value={mCustomerId}
                    onChange={(e) => {
                      const cid = e.target.value;
                      setMCustomerId(cid);
                      const c = customers.find((x) => x.id === cid);
                      if (c) {
                        setMCustomerName(c.name);
                        setMCustomerPhone(c.phone);
                        const v = vehicles.find((vh) => vh.customerId === c.id);
                        if (v) setMVehicleReg(v.registrationNumber);
                      }
                    }}
                    className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1] bg-white mb-1.5"
                  >
                    <option value="">-- Select Registered Customer (or type below) --</option>
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.phone})
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={mCustomerName}
                    onChange={(e) => setMCustomerName(e.target.value)}
                    placeholder="Customer Full Name (e.g. Ram Sharma)"
                    className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1]"
                    required
                  />
                </div>

                <div className="space-y-2">
                  <div>
                    <label className="block font-semibold text-[#334155] mb-1">Vehicle Reg # (Optional)</label>
                    <input
                      type="text"
                      value={mVehicleReg}
                      onChange={(e) => setMVehicleReg(e.target.value)}
                      placeholder="e.g. BA 15 PA 4821"
                      className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1] font-mono uppercase"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[#334155] mb-1">Source Ref # (Job Card / OTC / Estimate)</label>
                    <input
                      type="text"
                      value={mSourceRefNumber}
                      onChange={(e) => setMSourceRefNumber(e.target.value)}
                      placeholder="e.g. JC-2081-0102"
                      className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1] font-mono"
                    />
                  </div>
                </div>
              </div>

              {/* Amount Breakdown Calculator */}
              <div className="p-4 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-[#0F172A]">Amount &amp; 13% VAT Split (NPR)</span>
                  <div className="inline-flex rounded-lg border border-[#CBD5E1] bg-white p-0.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setMCalcMode('total')}
                      className={`px-2.5 py-1 rounded-md font-semibold ${
                        mCalcMode === 'total' ? 'bg-[#2450e6] text-white' : 'text-[#475569]'
                      }`}
                    >
                      Enter VAT-Incl. Total
                    </button>
                    <button
                      type="button"
                      onClick={() => setMCalcMode('subtotal')}
                      className={`px-2.5 py-1 rounded-md font-semibold ${
                        mCalcMode === 'subtotal' ? 'bg-[#2450e6] text-white' : 'text-[#475569]'
                      }`}
                    >
                      Enter Taxable Subtotal
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block font-semibold text-[#475569] mb-1">Subtotal (Taxable NPR)</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={mSubtotal}
                      onChange={(e) =>
                        mCalcMode === 'subtotal'
                          ? applyAmountsFromSubtotal(e.target.value)
                          : setMSubtotal(e.target.value)
                      }
                      className={`w-full px-3 py-2 rounded-lg border font-mono ${
                        mCalcMode === 'subtotal'
                          ? 'border-[#0EA5E9] bg-white font-bold'
                          : 'border-[#CBD5E1] bg-slate-100'
                      }`}
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[#475569] mb-1">VAT (13% NPR)</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={mVatAmount}
                      onChange={(e) => setMVatAmount(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1] bg-slate-100 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[#0F172A] mb-1">Total Amount (NPR) *</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={mTotalAmount}
                      onChange={(e) =>
                        mCalcMode === 'total'
                          ? applyAmountsFromTotal(e.target.value)
                          : setMTotalAmount(e.target.value)
                      }
                      placeholder="e.g. 7300"
                      className={`w-full px-3 py-2 rounded-lg border font-mono ${
                        mCalcMode === 'total'
                          ? 'border-[#0EA5E9] bg-white font-bold text-[#2450e6]'
                          : 'border-[#CBD5E1] bg-slate-100 font-bold'
                      }`}
                      required
                    />
                  </div>
                </div>
              </div>

              {/* Payment Status & Method */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-[#334155] mb-1">Payment Status</label>
                  <select
                    value={mPaymentStatus}
                    onChange={(e) => {
                      const st = e.target.value as ManualInvoicePaymentStatus;
                      setMPaymentStatus(st);
                      if (st === 'Paid') setMPaidAmount(mTotalAmount || '0');
                      if (st === 'Unpaid') setMPaidAmount('0');
                    }}
                    className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1] bg-white"
                  >
                    <option value="Paid">Paid</option>
                    <option value="Partially Paid">Partially Paid</option>
                    <option value="Unpaid">Unpaid</option>
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-[#334155] mb-1">Paid Amount (NPR)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    disabled={mPaymentStatus !== 'Partially Paid'}
                    value={mPaidAmount}
                    onChange={(e) => setMPaidAmount(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1] font-mono disabled:bg-slate-100"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-[#334155] mb-1">Payment Method</label>
                  <select
                    value={mPaymentMethod}
                    onChange={(e) => setMPaymentMethod(e.target.value as SalesCollectionMethod)}
                    className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1] bg-white"
                  >
                    <option value="Cash">Cash</option>
                    <option value="Bank">Bank Transfer</option>
                    <option value="QR">QR / Fonepay</option>
                    <option value="Credit">Credit</option>
                  </select>
                </div>
              </div>

              {/* Scanned Invoice Attachment */}
              <div className="p-3.5 rounded-xl border border-dashed border-[#94A3B8] bg-[#F8FAFC]">
                <label className="block font-semibold text-[#334155] mb-1.5">
                  Scanned Physical Invoice Attachment (Image or PDF)
                </label>
                <div className="flex flex-wrap items-center gap-3">
                  <label className="inline-flex items-center space-x-2 px-3 py-1.5 rounded-lg bg-white border border-[#CBD5E1] hover:bg-slate-50 cursor-pointer font-semibold text-[#2450e6]">
                    <Upload className="w-3.5 h-3.5 text-[#0EA5E9]" />
                    <span>{mAttachmentName ? 'Replace Scan' : 'Upload Scanned Invoice'}</span>
                    <input
                      type="file"
                      accept="image/*,.pdf"
                      onChange={handleAttachmentUpload}
                      className="hidden"
                    />
                  </label>
                  {mAttachmentName && (
                    <div className="flex items-center gap-2 text-emerald-700 font-semibold">
                      <Paperclip className="w-3.5 h-3.5" />
                      <span className="truncate max-w-[220px]">{mAttachmentName}</span>
                      <button
                        type="button"
                        onClick={() => {
                          setMAttachmentName('');
                          setMAttachmentMime('');
                          setMAttachmentDataUrl('');
                        }}
                        className="text-rose-600 hover:underline text-[11px]"
                      >
                        Remove
                      </button>
                    </div>
                  )}
                </div>
                {mAttachmentNote && (
                  <p className="text-[11px] text-amber-700 mt-1">{mAttachmentNote}</p>
                )}
              </div>

              <div>
                <label className="block font-semibold text-[#334155] mb-1">Notes / Remarks</label>
                <textarea
                  rows={2}
                  value={mNotes}
                  onChange={(e) => setMNotes(e.target.value)}
                  placeholder="Optional reference notes..."
                  className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1]"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-[#E2E8F0]">
                <button
                  type="button"
                  onClick={() => setShowManualModal(false)}
                  className="px-4 py-2 rounded-lg border border-[#CBD5E1] text-[#475569] font-semibold hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={
                    Boolean(editingManualInvoice) &&
                    (manualInvoiceLock.isLockedByOther || isStaleEditingManualInv)
                  }
                  className="px-5 py-2 rounded-lg bg-[#2450e6] hover:bg-[#0B2F49] disabled:bg-slate-300 disabled:cursor-not-allowed text-white font-semibold"
                >
                  {editingManualInvoice ? 'Update Register Entry' : 'Save to Manual Invoice Register'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* MODAL: CREATE ESTIMATE / QUOTATION                           */}
      {/* ============================================================ */}
      {showEstimateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/40 backdrop-blur-[2px] p-3 sm:p-6 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-[0_24px_64px_-16px_rgba(16,24,40,0.18)] border border-[#E8EBF0] w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 bg-white border-b border-[#ECEEF2] flex items-center justify-between gap-3">
              <div>
                <h3 className="text-[16px] font-bold text-[#111827]">Prepare Estimate / Quotation (VAT Included)</h3>
                <p className="text-xs text-[#6B7280] mt-0.5">Build a customer estimate from a Job Card or spare parts catalog.</p>
              </div>
              <button
                type="button"
                onClick={() => setShowEstimateModal(false)}
                className="w-9 h-9 rounded-xl border border-[#E5E7EB] bg-white hover:bg-[#F8F9FB] text-[#6B7280] hover:text-[#111827] flex items-center justify-center transition cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEstimate} className="overflow-y-auto p-6 space-y-4 bg-[#F8F9FB] text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-[#334155] mb-1">Import from Job Card (Optional)</label>
                  <select
                    value={estJobCardId}
                    onChange={(e) => handleSelectJobCardForEstimate(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1] bg-white"
                  >
                    <option value="">-- Standalone Estimate --</option>
                    {jobCards.map((jc) => (
                      <option key={jc.id} value={jc.id}>
                        {jc.jobCardNumber} — {jc.status}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-[#334155] mb-1">Valid Until</label>
                  <input
                    type="date"
                    value={estValidUntil}
                    onChange={(e) => setEstValidUntil(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1]"
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-[#334155] mb-1">Customer *</label>
                  <select
                    value={estCustomerId}
                    onChange={(e) => {
                      const cid = e.target.value;
                      setEstCustomerId(cid);
                      const c = customers.find((x) => x.id === cid);
                      if (c) {
                        setEstCustomerName(c.name);
                        setEstCustomerPhone(c.phone);
                      }
                    }}
                    className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1] bg-white mb-1.5"
                  >
                    <option value="">-- Select Customer or Enter Walk-in --</option>
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.phone})
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={estCustomerName}
                    onChange={(e) => setEstCustomerName(e.target.value)}
                    placeholder="Customer Name"
                    className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1]"
                    required
                  />
                </div>

                <div>
                  <label className="block font-semibold text-[#334155] mb-1">Customer Phone</label>
                  <input
                    type="text"
                    value={estCustomerPhone}
                    onChange={(e) => setEstCustomerPhone(e.target.value)}
                    placeholder="98XXXXXXXX"
                    className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1] font-mono"
                  />
                </div>
              </div>

              {/* Line Items */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-[#0F172A]">Estimate Line Items</span>
                  <button
                    type="button"
                    onClick={() =>
                      setEstItems((prev) => [
                        ...prev,
                        { partId: '', description: '', type: 'Part', quantity: 1, unitPrice: 0 }
                      ])
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-sky-50 text-[#2450e6] font-semibold border border-sky-200"
                  >
                    <Plus className="w-3 h-3" /> Add Line
                  </button>
                </div>

                {estItems.map((line, idx) => (
                  <div key={idx} className="grid grid-cols-12 gap-2 items-center bg-[#F8FAFC] p-2 rounded-lg border border-[#E2E8F0]">
                    <select
                      value={line.type}
                      onChange={(e) =>
                        setEstItems((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, type: e.target.value as 'Part' | 'Labor' } : item
                          )
                        )
                      }
                      className="col-span-3 sm:col-span-2 px-2 py-1.5 rounded border border-[#CBD5E1] bg-white"
                    >
                      <option value="Part">Part</option>
                      <option value="Labor">Labor</option>
                    </select>

                    <div className="col-span-9 sm:col-span-5">
                      {line.type === 'Part' && parts.length > 0 && (
                        <select
                          value={line.partId}
                          onChange={(e) => {
                            const p = parts.find((x) => x.id === e.target.value);
                            setEstItems((prev) =>
                              prev.map((item, i) =>
                                i === idx
                                  ? {
                                      ...item,
                                      partId: e.target.value,
                                      description: p ? p.name : item.description,
                                      unitPrice: p ? p.sellingPrice : item.unitPrice
                                    }
                                  : item
                              )
                            );
                          }}
                          className="w-full px-2 py-1 rounded border border-[#CBD5E1] bg-white mb-1 text-[11px]"
                        >
                          <option value="">Pick part or type below...</option>
                          {parts.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name} (NPR {p.sellingPrice})
                            </option>
                          ))}
                        </select>
                      )}
                      <input
                        type="text"
                        value={line.description}
                        onChange={(e) =>
                          setEstItems((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, description: e.target.value } : item))
                          )
                        }
                        placeholder="Part or labor description"
                        className="w-full px-2 py-1.5 rounded border border-[#CBD5E1]"
                        required
                      />
                    </div>

                    <input
                      type="number"
                      min="1"
                      value={line.quantity}
                      onChange={(e) =>
                        setEstItems((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, quantity: Math.max(1, Number(e.target.value) || 1) } : item
                          )
                        )
                      }
                      className="col-span-4 sm:col-span-2 px-2 py-1.5 rounded border border-[#CBD5E1] font-mono text-right"
                    />

                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={line.unitPrice}
                      onChange={(e) =>
                        setEstItems((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, unitPrice: Math.max(0, Number(e.target.value) || 0) } : item
                          )
                        )
                      }
                      className="col-span-6 sm:col-span-2 px-2 py-1.5 rounded border border-[#CBD5E1] font-mono text-right"
                    />

                    <button
                      type="button"
                      onClick={() => setEstItems((prev) => prev.filter((_, i) => i !== idx))}
                      disabled={estItems.length === 1}
                      className="col-span-2 sm:col-span-1 p-1.5 text-rose-500 hover:bg-rose-50 rounded disabled:opacity-30 flex justify-center"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>

              {/* Live VAT Summary */}
              {(() => {
                const sub = round2(estItems.reduce((s, l) => s + l.quantity * l.unitPrice, 0));
                const vat = round2(sub * VAT_RATE);
                const tot = round2(sub + vat);
                return (
                  <div className="p-3 rounded-lg bg-[#2450e6] text-white flex flex-wrap items-center justify-between gap-2 font-mono">
                    <span>Subtotal: NPR {formatNPR(sub)}</span>
                    <span>VAT (13%): NPR {formatNPR(vat)}</span>
                    <span className="font-bold text-sm">Estimate Total: NPR {formatNPR(tot)}</span>
                  </div>
                );
              })()}

              <div>
                <label className="block font-semibold text-[#334155] mb-1">Estimate Notes</label>
                <input
                  type="text"
                  value={estNotes}
                  onChange={(e) => setEstNotes(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1]"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-[#E2E8F0]">
                <button
                  type="button"
                  onClick={() => setShowEstimateModal(false)}
                  className="px-4 py-2 rounded-lg border border-[#CBD5E1] text-[#475569] font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-lg bg-[#2450e6] hover:bg-[#1d42c4] text-white font-semibold"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Save Estimate</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* MODAL: COLLECT PAYMENT                                       */}
      {/* ============================================================ */}
      {collectTargetInv && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/40 backdrop-blur-[2px] p-4">
          <div className="bg-white rounded-2xl shadow-[0_24px_64px_-16px_rgba(16,24,40,0.18)] border border-[#E8EBF0] w-full max-w-lg overflow-hidden">
            <div className="px-6 py-4 bg-white border-b border-[#ECEEF2] flex items-center justify-between gap-3">
              <div>
                <h3 className="text-[16px] font-bold text-[#111827]">Collect Payment</h3>
                <p className="text-xs text-[#6B7280] font-mono mt-0.5">
                  {collectTargetInv.erpSalesId} · Bill #{collectTargetInv.physicalInvoiceNumber}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCollectTargetInv(null)}
                className="w-8 h-8 rounded-xl border border-[#E5E7EB] bg-white hover:bg-[#F8F9FB] text-[#6B7280] hover:text-[#111827] flex items-center justify-center transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitPayment} className="p-6 space-y-4 bg-[#F8F9FB] text-xs">
              <RecordLockBanner
                isLockedByOther={manualInvoiceLock.isLockedByOther}
                lockHolder={manualInvoiceLock.lockHolder}
                canTakeOver={manualInvoiceLock.canTakeOver}
                onTakeOver={manualInvoiceLock.takeOverLock}
                isStaleVersion={isStaleCollectTargetInv}
                staleModifiedBy={liveCollectTargetInv?.lastModifiedBy}
                staleModifiedByRole={liveCollectTargetInv?.lastModifiedByRole}
                onReloadLatest={
                  liveCollectTargetInv
                    ? () => {
                        setCollectTargetInv(liveCollectTargetInv);
                        setPayAmount(String(liveCollectTargetInv.balanceDue));
                      }
                    : undefined
                }
              />
              <div className="p-3.5 rounded-xl bg-white border border-[#E8EBF0] flex justify-between">
                <div>
                  <p className="text-[#6B7280]">Customer</p>
                  <p className="font-bold text-[#111827]">{collectTargetInv.customerName}</p>
                </div>
                <div className="text-right">
                  <p className="text-[#6B7280]">Balance Due</p>
                  <p className="font-mono font-bold text-[#DC2626] text-sm tabular-nums">
                    NPR {formatNPR(collectTargetInv.balanceDue)}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-[#374151] mb-1.5">Amount Received (NPR) *</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    max={collectTargetInv.balanceDue}
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#E5E7EB] bg-white font-mono font-bold outline-none focus:border-[#6347F5] focus:ring-2 focus:ring-[#6347F5]/15"
                    required
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#374151] mb-1.5">Payment Date</label>
                  <input
                    type="date"
                    value={payDate}
                    onChange={(e) => setPayDate(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#E5E7EB] bg-white outline-none focus:border-[#6347F5] focus:ring-2 focus:ring-[#6347F5]/15"
                    required
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-[#374151] mb-1.5">Payment Method</label>
                <div className="grid grid-cols-4 gap-2">
                  {(['Cash', 'Bank', 'QR', 'Credit'] as SalesCollectionMethod[]).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setPayMethod(m)}
                      className={`py-2 rounded-xl font-semibold border transition cursor-pointer ${
                        payMethod === m
                          ? 'bg-[#6347F5] text-white border-[#6347F5] shadow-xs'
                          : 'bg-white text-[#4B5563] border-[#E5E7EB] hover:bg-[#F8F9FB]'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block font-semibold text-[#374151] mb-1.5">Transaction / QR / Cheque Ref</label>
                <input
                  type="text"
                  value={payRef}
                  onChange={(e) => setPayRef(e.target.value)}
                  placeholder="e.g. Fonepay-982341 / Bank Deposit Slip"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#E5E7EB] bg-white outline-none focus:border-[#6347F5] focus:ring-2 focus:ring-[#6347F5]/15"
                />
              </div>

              <div>
                <label className="block font-semibold text-[#374151] mb-1.5">Notes</label>
                <input
                  type="text"
                  value={payNotes}
                  onChange={(e) => setPayNotes(e.target.value)}
                  placeholder="Optional payment note"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#E5E7EB] bg-white outline-none focus:border-[#6347F5] focus:ring-2 focus:ring-[#6347F5]/15"
                />
              </div>

              <div className="flex justify-end gap-2.5 pt-4 border-t border-[#ECEEF2]">
                <button
                  type="button"
                  onClick={() => setCollectTargetInv(null)}
                  className="h-9 px-4 rounded-xl border border-[#E5E7EB] bg-white text-[#374151] hover:bg-[#F8F9FB] font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={manualInvoiceLock.isLockedByOther || isStaleCollectTargetInv}
                  className="h-9 px-5 rounded-xl bg-[#6347F5] hover:bg-[#5236E0] disabled:bg-slate-300 disabled:cursor-not-allowed text-white font-semibold shadow-xs cursor-pointer"
                >
                  Confirm Payment
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* MODAL: RECORD SALES RETURN / MANUAL CREDIT NOTE              */}
      {/* ============================================================ */}
      {showReturnModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/40 backdrop-blur-[2px] p-3 sm:p-6 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-[0_24px_64px_-16px_rgba(16,24,40,0.18)] border border-[#E8EBF0] w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 bg-white border-b border-[#ECEEF2] flex items-center justify-between gap-3">
              <div>
                <h3 className="text-[16px] font-bold text-[#111827]">Record Sales Return / Manual Credit Note</h3>
                <p className="text-xs text-[#6B7280] mt-0.5">Audited Non-IRD return, cancellation, or billing adjustment record.</p>
              </div>
              <button
                type="button"
                onClick={() => setShowReturnModal(false)}
                className="w-9 h-9 rounded-xl border border-[#E5E7EB] bg-white hover:bg-[#F8F9FB] text-[#6B7280] hover:text-[#111827] flex items-center justify-center transition cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitSalesReturn} className="overflow-y-auto p-6 space-y-4 bg-[#F8F9FB] text-xs">
              {retError && (
                <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 font-semibold">
                  {retError}
                </div>
              )}

              <div>
                <label className="block font-semibold text-[#334155] mb-1">Link Manual Invoice (Optional)</label>
                <select
                  value={retManualInvId}
                  onChange={(e) => handleSelectManualInvForReturn(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1] bg-white"
                >
                  <option value="">-- Select from Manual Invoice Register --</option>
                  {manualInvoices.map((inv) => (
                    <option key={inv.id} value={inv.id}>
                      {inv.erpSalesId} · Physical #{inv.physicalInvoiceNumber} · {inv.customerName} (NPR {formatNPR(inv.totalAmount)})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-[#334155] mb-1">ERP Sales ID</label>
                  <input
                    type="text"
                    value={retErpSalesId}
                    onChange={(e) => setRetErpSalesId(e.target.value)}
                    placeholder="SALE-000124"
                    className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1] font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#334155] mb-1">Physical Bill #</label>
                  <input
                    type="text"
                    value={retPhysicalNo}
                    onChange={(e) => setRetPhysicalNo(e.target.value)}
                    placeholder="2083/0845"
                    className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1] font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#334155] mb-1">Date</label>
                  <input
                    type="date"
                    value={retDate}
                    onChange={(e) => setRetDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1]"
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-[#334155] mb-1">Customer Name *</label>
                  <input
                    type="text"
                    value={retCustomerName}
                    onChange={(e) => setRetCustomerName(e.target.value)}
                    placeholder="Customer Name"
                    className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1]"
                    required
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#334155] mb-1">Adjustment Type</label>
                  <select
                    value={retType}
                    onChange={(e) =>
                      setRetType(e.target.value as 'Sales Return' | 'Cancellation' | 'Price Adjustment')
                    }
                    className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1] bg-white"
                  >
                    <option value="Sales Return">Sales Return</option>
                    <option value="Cancellation">Bill Cancellation</option>
                    <option value="Price Adjustment">Price Adjustment</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-[#334155] mb-1">Revenue Source</label>
                  <select
                    value={retSourceType}
                    onChange={(e) => setRetSourceType(e.target.value as 'Service' | 'Spare Parts' | 'Combined')}
                    className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1] bg-white"
                  >
                    <option value="Spare Parts">Spare Parts</option>
                    <option value="Service">Service</option>
                    <option value="Combined">Combined</option>
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-[#334155] mb-1">Total Adjustment (VAT Incl.) *</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    value={retTotalAmount}
                    onChange={(e) => setRetTotalAmount(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1] font-mono font-bold"
                    required
                  />
                </div>

                <div>
                  <label className="block font-semibold text-[#334155] mb-1">Refund / Credit Mode</label>
                  <select
                    value={retRefundMethod}
                    onChange={(e) => setRetRefundMethod(e.target.value as SalesCollectionMethod)}
                    className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1] bg-white"
                  >
                    <option value="Cash">Cash Refund</option>
                    <option value="Bank">Bank Transfer</option>
                    <option value="QR">QR Refund</option>
                    <option value="Credit">Customer Credit Note</option>
                  </select>
                </div>
              </div>

              {/* Optional Parts Restock */}
              {parts.length > 0 && (
                <div className="p-3 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] space-y-2">
                  <label className="inline-flex items-center gap-2 font-semibold text-[#0F172A] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={retRestockParts}
                      onChange={(e) => setRetRestockParts(e.target.checked)}
                      className="rounded border-[#CBD5E1]"
                    />
                    <span>Restock returned spare part into Inventory</span>
                  </label>

                  {retRestockParts && (
                    <div className="grid grid-cols-12 gap-2">
                      <select
                        value={retRestockPartId}
                        onChange={(e) => setRetRestockPartId(e.target.value)}
                        className="col-span-9 px-2.5 py-1.5 rounded border border-[#CBD5E1] bg-white"
                      >
                        <option value="">Select spare part to restock...</option>
                        {parts.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} ({p.sku}) — Stock: {p.currentStock}
                          </option>
                        ))}
                      </select>
                      <input
                        type="number"
                        min="1"
                        value={retRestockQty}
                        onChange={(e) => setRetRestockQty(Math.max(1, Number(e.target.value) || 1))}
                        className="col-span-3 px-2.5 py-1.5 rounded border border-[#CBD5E1] font-mono text-right"
                      />
                    </div>
                  )}
                </div>
              )}

              <div>
                <label className="block font-semibold text-[#334155] mb-1">Audit Reason / Notes *</label>
                <textarea
                  rows={2}
                  value={retReason}
                  onChange={(e) => setRetReason(e.target.value)}
                  placeholder="Describe why the return, cancellation, or adjustment is being issued..."
                  className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1]"
                  required
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-[#E2E8F0]">
                <button
                  type="button"
                  onClick={() => setShowReturnModal(false)}
                  className="px-4 py-2 rounded-lg border border-[#CBD5E1] text-[#475569] font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-semibold"
                >
                  Save Audited Return Record
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* MODAL: ATTACHMENT PREVIEW                                    */}
      {/* ============================================================ */}
      {previewAttachmentInv && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/40 backdrop-blur-[2px] p-4">
          <div className="bg-white rounded-2xl shadow-[0_24px_64px_-16px_rgba(16,24,40,0.18)] border border-[#E8EBF0] w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 bg-white border-b border-[#ECEEF2] flex items-center justify-between gap-3">
              <div>
                <h3 className="text-[15px] font-bold text-[#111827]">
                  Scanned Invoice Attachment — {previewAttachmentInv.erpSalesId}
                </h3>
                <p className="text-xs text-[#6B7280] font-mono mt-0.5">
                  Physical Invoice #{previewAttachmentInv.physicalInvoiceNumber} · {previewAttachmentInv.attachmentName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewAttachmentInv(null)}
                className="w-8 h-8 rounded-xl border border-[#E5E7EB] bg-white hover:bg-[#F8F9FB] text-[#6B7280] hover:text-[#111827] flex items-center justify-center transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 overflow-y-auto flex-1 bg-[#F8F9FB] flex items-center justify-center">
              {previewAttachmentInv.attachmentDataUrl &&
              previewAttachmentInv.attachmentMimeType?.startsWith('image/') ? (
                <img
                  src={previewAttachmentInv.attachmentDataUrl}
                  alt={previewAttachmentInv.attachmentName || 'Scanned physical invoice'}
                  className="max-w-full max-h-[68vh] rounded-xl border border-[#E8EBF0]"
                />
              ) : previewAttachmentInv.attachmentDataUrl &&
                previewAttachmentInv.attachmentMimeType === 'application/pdf' ? (
                <iframe
                  src={previewAttachmentInv.attachmentDataUrl}
                  title="Scanned PDF Invoice"
                  className="w-full h-[65vh] rounded-xl border border-[#E8EBF0]"
                />
              ) : (
                <div className="text-center py-10 space-y-2 text-xs text-[#6B7280]">
                  <Eye className="w-8 h-8 mx-auto text-[#9CA3AF]" />
                  <p className="font-semibold text-[#111827]">{previewAttachmentInv.attachmentName}</p>
                  <p>File reference recorded in the Manual Invoice Register. Upload a scan image to preview inline.</p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* MODAL: PRINTABLE NON-IRD RETURN / CREDIT NOTE SLIP           */}
      {/* ============================================================ */}
      {printReturnRecord && (
        <div className="print-modal-root fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/40 backdrop-blur-[2px] p-4">
          <div className="bg-white rounded-2xl shadow-[0_24px_64px_-16px_rgba(16,24,40,0.18)] border border-[#E8EBF0] max-w-2xl w-full overflow-hidden">
            <div className="print:hidden px-6 py-4 bg-white border-b border-[#ECEEF2] flex items-center justify-between gap-3">
              <span className="text-sm font-bold text-[#111827] font-mono">
                Return Voucher #{printReturnRecord.returnNumber}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => printElement(returnPrintRef.current, `Return-${printReturnRecord.returnNumber}`)}
                  className="h-9 inline-flex items-center gap-1.5 px-4 rounded-xl bg-[#6347F5] hover:bg-[#5236E0] text-white text-xs font-semibold shadow-xs cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" /> Print
                </button>
                <button
                  type="button"
                  onClick={() => setPrintReturnRecord(null)}
                  className="w-9 h-9 rounded-xl border border-[#E5E7EB] bg-white hover:bg-[#F8F9FB] text-[#6B7280] hover:text-[#111827] flex items-center justify-center transition cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="p-6 bg-[#F8F9FB]">
              <div ref={returnPrintRef} className="bg-white p-6 border border-[#E2E8F0] text-xs space-y-4">
                <div className="text-center border-b-2 border-slate-900 pb-3">
                  <h2 className="text-base font-black uppercase text-slate-900">
                    {profile.legalEntityName || profile.name}
                  </h2>
                  <p className="text-[11px] text-slate-600">{profile.address}, {profile.city}</p>
                  <div className="inline-block mt-2 px-4 py-1 border-2 border-slate-900 font-black uppercase text-xs">
                    {printReturnRecord.returnType} / MANUAL CREDIT NOTE
                  </div>
                  <p className="text-[10px] text-amber-800 mt-1">
                    Internal Non-IRD Return &amp; Adjustment Audit Record
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <p><strong>Return No:</strong> <span className="font-mono">{printReturnRecord.returnNumber}</span></p>
                    <p><strong>Credit Note No:</strong> <span className="font-mono">{printReturnRecord.creditNoteNumber}</span></p>
                    <p><strong>Customer:</strong> {printReturnRecord.customerName}</p>
                  </div>
                  <div className="text-right">
                    <p><strong>Date:</strong> {printReturnRecord.date}</p>
                    <p><strong>ERP Sales ID:</strong> <span className="font-mono">{printReturnRecord.erpSalesId}</span></p>
                    {printReturnRecord.physicalInvoiceNumber && (
                      <p><strong>Physical Bill #:</strong> <span className="font-mono">{printReturnRecord.physicalInvoiceNumber}</span></p>
                    )}
                  </div>
                </div>

                <div className="p-3 bg-slate-50 border border-slate-200 rounded">
                  <p className="font-bold text-slate-700">Audit Reason:</p>
                  <p className="text-slate-900 mt-0.5">{printReturnRecord.reason}</p>
                </div>

                <div className="border border-slate-300 rounded divide-y divide-slate-200">
                  <div className="flex justify-between px-3 py-2">
                    <span>Taxable Subtotal Adjustment</span>
                    <span className="font-mono">NPR {formatNPR(printReturnRecord.subtotalAdjustment)}</span>
                  </div>
                  <div className="flex justify-between px-3 py-2">
                    <span>VAT (13%) Adjustment</span>
                    <span className="font-mono">NPR {formatNPR(printReturnRecord.vatAdjustment)}</span>
                  </div>
                  <div className="flex justify-between px-3 py-2.5 bg-slate-900 text-white font-bold">
                    <span>Total Credit / Refund ({printReturnRecord.refundMethod})</span>
                    <span className="font-mono">NPR {formatNPR(printReturnRecord.totalAdjustment)}</span>
                  </div>
                </div>

                <div className="flex justify-between pt-6 text-[10px] text-slate-600">
                  <div>
                    <div className="border-b border-slate-400 w-32 mb-1">{printReturnRecord.recordedBy}</div>
                    <p className="font-bold">Recorded By</p>
                  </div>
                  <div className="text-right">
                    <div className="border-b border-slate-400 w-32 mb-1 ml-auto" />
                    <p className="font-bold">Customer Acknowledgement</p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
