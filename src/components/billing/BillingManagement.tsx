import React, { useState, useMemo } from 'react';
import {
  BillingTemplateConfig,
  CbmsSubmissionLog,
  DraftInvoice,
  Invoice,
  JobCard,
  Customer,
  SparePart,
  NepalPaymentMethod,
  UserRole,
  GatePass,
  VatPeriodFiling,
  WorkshopProfile,
} from '../../types';
import {
  FileText,
  Search,
  Printer,
  CheckCircle2,
  CreditCard,
  QrCode,
  ShieldCheck,
  Lock,
  X,
  CalendarDays,
  RotateCcw,
  AlertCircle,
  Building2,
  Plus,
  Ban,
  Download,
  Table2,
} from 'lucide-react';
import { PrintInvoiceModal } from '../common/PrintInvoiceModal';
import { PaginationBar } from '../common/PaginationBar';
import { GenerateTaxInvoiceModal, TaxInvoiceGenerationOptions } from './GenerateTaxInvoiceModal';
import {
  formatAccountingNPR,
  generateUniqueId,
  isCreditNoteInvoice,
  isInvoiceSyncedToCbms,
  round2,
  toNepalBsDate,
} from '../../utils/accountingEngine';
import { useEscapeKey } from '../../hooks/useKeyboardShortcuts';
import { useWorkspaceRecordLock } from '../../context/ConcurrencyContext';
import { RecordLockBanner } from '../common/RecordLockBanner';
import { transmitDocumentToIrdCbms } from '../../services/irdCbmsService';

import { CbmsCompliancePanel } from './CbmsCompliancePanel';

interface BillingManagementProps {
  invoices: Invoice[];
  jobCards: JobCard[];
  customers: Customer[];
  availableParts: SparePart[];
  cbmsLogs?: CbmsSubmissionLog[];
  userRole: UserRole;
  gatePasses?: GatePass[];
  profile?: WorkshopProfile;
  currentUserName?: string;
  onCreateInvoice: (newInv: Invoice) => void;
  onConvertJobCardToInvoice?: (jc: JobCard, options?: TaxInvoiceGenerationOptions) => void;
  onUpdateInvoice: (updatedInv: Invoice) => void;
  onRecordPayment: (invoiceId: string, amount: number, method: NepalPaymentMethod, ref: string) => void;
  onCreateCreditNote?: (
    originalInv: Invoice,
    refundTaxable: number,
    reason: string,
    refundMethod: NepalPaymentMethod
  ) => void;
  onVerifyAndSyncCbms?: (updatedInv: Invoice, log: CbmsSubmissionLog) => void;
  onRecordInvoicePrint?: (invoice: Invoice) => void;
  onCancelInvoice?: (
    originalInv: Invoice,
    reason: string,
    refundMethod: NepalPaymentMethod
  ) => void;
  onViewGatePass?: (gatePass: GatePass) => void;
  externalSubTab?: string;
  onSubTabChange?: (subTab: string) => void;
  templateConfig?: BillingTemplateConfig;
  draftInvoices?: DraftInvoice[];
  vatPeriodFilings?: VatPeriodFiling[];
  onSaveDraftInvoice?: (draft: DraftInvoice) => void;
  onDeleteDraftInvoice?: (draftId: string) => void;
  onIssueDraftInvoice?: (draft: DraftInvoice) => { ok: boolean; message: string };
}

export const BillingManagement: React.FC<BillingManagementProps> = ({
  invoices = [],
  jobCards,
  customers,
  availableParts,
  cbmsLogs = [],
  userRole,
  gatePasses = [],
  profile,
  currentUserName,
  onConvertJobCardToInvoice,
  onUpdateInvoice,
  onRecordPayment,
  onCreateCreditNote,
  onVerifyAndSyncCbms,
  onRecordInvoicePrint,
  onCancelInvoice,
  onViewGatePass,
  externalSubTab,
  onSubTabChange,
  templateConfig,
  draftInvoices = [],
  vatPeriodFilings = [],
  onSaveDraftInvoice,
  onDeleteDraftInvoice,
  onIssueDraftInvoice,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'All' | 'Paid' | 'Partially Paid' | 'Unpaid' | 'Credit Note' | 'Voided'>('All');
  const [selectedInvoiceForPrint, setSelectedInvoiceForPrint] = useState<Invoice | null>(null);
  const [billingSubTab, setBillingSubTab] = useState<'invoices' | 'drafts' | 'materialized_view' | 'cbms_logs'>(() =>
    externalSubTab === 'invoices' || externalSubTab === 'drafts' || externalSubTab === 'cbms_logs' || externalSubTab === 'materialized_view'
      ? externalSubTab
      : 'invoices'
  );

  // Quick Draft / PAN Bill (Non-VAT) / VAT Tax Invoice modal
  const [isDraftModalOpen, setIsDraftModalOpen] = useState(false);
  const [editingDraftId, setEditingDraftId] = useState<string | null>(null);
  const [draftForm, setDraftForm] = useState({
    billCategory: 'VAT' as 'VAT' | 'PAN',
    customerName: '',
    customerPan: '',
    customerPhone: '',
    description: '',
    quantity: 1,
    unitPrice: 0,
    discountAmount: 0,
    paymentMethod: 'Cash' as NepalPaymentMethod,
    notes: '',
  });

  React.useEffect(() => {
    if (externalSubTab === 'invoices' || externalSubTab === 'drafts' || externalSubTab === 'cbms_logs' || externalSubTab === 'materialized_view') {
      setBillingSubTab((prev) => (prev === externalSubTab ? prev : externalSubTab));
    }
  }, [externalSubTab]);
  const [invoicePage, setInvoicePage] = useState(1);
  const [invoicePageSize, setInvoicePageSize] = useState(50);

  // Generate Tax Invoice from Job Card (supports Bill in Company Name)
  const [isJobCardPickerOpen, setIsJobCardPickerOpen] = useState(false);
  const [jobCardToBill, setJobCardToBill] = useState<JobCard | null>(null);

  // Dynamic QR Payment Modal State
  const [qrModalInvoice, setQrModalInvoice] = useState<Invoice | null>(null);
  const [qrGateway, setQrGateway] = useState<'Fonepay' | 'NepalPay' | 'eSewa' | 'Khalti'>('Fonepay');
  const [qrPaymentSimulated, setQrPaymentSimulated] = useState(false);

  // Manual Payment Recording Modal
  const [paymentInvoice, setPaymentInvoice] = useState<Invoice | null>(null);
  const [payAmount, setPayAmount] = useState(0);
  const [payMethod, setPayMethod] = useState<NepalPaymentMethod>('Fonepay');
  const [payRef, setPayRef] = useState('');

  // IRD Credit Note Modal (VAT Rule 20)
  const [creditNoteSource, setCreditNoteSource] = useState<Invoice | null>(null);
  const [cnTaxableAmount, setCnTaxableAmount] = useState(0);
  const [cnReason, setCnReason] = useState('Billing rate revision / customer part return');
  const [cnRefundMethod, setCnRefundMethod] = useState<NepalPaymentMethod>('Cash');

  // IRD Cancel / Void Bill Modal (keeps bill permanently on record & issues reversing Credit Note)
  const [cancelTargetInvoice, setCancelTargetInvoice] = useState<Invoice | null>(null);
  const [cancelReason, setCancelReason] = useState('Customer requested cancellation / billing error');
  const [cancelRefundMethod, setCancelRefundMethod] = useState<NepalPaymentMethod>('Cash');

  // Notification Banner
  const [notification, setNotification] = useState<string | null>(null);

  // ESC closes active Billing dialogs in LIFO order
  useEscapeKey(Boolean(qrModalInvoice), () => setQrModalInvoice(null));
  useEscapeKey(Boolean(paymentInvoice), () => setPaymentInvoice(null));
  useEscapeKey(Boolean(creditNoteSource), () => setCreditNoteSource(null));
  useEscapeKey(Boolean(cancelTargetInvoice), () => setCancelTargetInvoice(null));
  useEscapeKey(isJobCardPickerOpen, () => setIsJobCardPickerOpen(false));

  // Always resolve the print preview invoice live so Paid / Balance updates reflect immediately
  const livePrintInvoice = selectedInvoiceForPrint
    ? invoices.find((i) => i.id === selectedInvoiceForPrint.id) || selectedInvoiceForPrint
    : null;

  const livePaymentInvoice = paymentInvoice
    ? invoices.find((i) => i.id === paymentInvoice.id) || paymentInvoice
    : null;

  const invoicePaymentLock = useWorkspaceRecordLock({
    recordType: 'invoice',
    recordId: paymentInvoice?.id,
    recordLabel: paymentInvoice ? `${paymentInvoice.invoiceNumber} (${paymentInvoice.customerName})` : '',
    enabled: Boolean(paymentInvoice),
  });

  const isStalePaymentInvoice = Boolean(
    paymentInvoice &&
      livePaymentInvoice &&
      ((livePaymentInvoice.version ?? 0) > (paymentInvoice.version ?? 0) ||
        Math.abs((livePaymentInvoice.balanceDue ?? 0) - (paymentInvoice.balanceDue ?? 0)) > 0.01)
  );

  // O(N) Map-indexed lookup — prevents O(N^2) browser freeze at 10,000+ Job Cards x Invoices
  const unbilledJobCards = useMemo(() => {
    const byJcId = new Map<string, Invoice[]>();
    const byJcNum = new Map<string, Invoice[]>();
    const byInvId = new Map<string, Invoice>();

    for (let i = 0; i < invoices.length; i++) {
      const inv = invoices[i];
      if (isCreditNoteInvoice(inv)) continue;
      if (inv.id) byInvId.set(inv.id, inv);
      if (inv.jobCardId) {
        const arr = byJcId.get(inv.jobCardId);
        if (arr) arr.push(inv);
        else byJcId.set(inv.jobCardId, [inv]);
      }
      if (inv.jobCardNumber) {
        const arr = byJcNum.get(inv.jobCardNumber);
        if (arr) arr.push(inv);
        else byJcNum.set(inv.jobCardNumber, [inv]);
      }
    }

    return (jobCards || []).filter((jc) => {
      const matchedSet = new Set<Invoice>();
      if (jc.id) byJcId.get(jc.id)?.forEach((inv) => matchedSet.add(inv));
      if (jc.jobCardNumber) byJcNum.get(jc.jobCardNumber)?.forEach((inv) => matchedSet.add(inv));
      if (jc.invoiceId) {
        const direct = byInvId.get(jc.invoiceId);
        if (direct) matchedSet.add(direct);
      }

      if (matchedSet.size === 0) return true;
      // Allow re-opened Paid Job Cards that have newly added unbilled labor/parts to issue a separate invoice
      let allPaid = true;
      matchedSet.forEach((inv) => {
        if (inv.status !== 'Paid') allPaid = false;
      });
      if (!allPaid || jc.isLocked) return false;
      const billedLabor = new Set(jc.billedLaborIds || []);
      const billedParts = new Set(jc.billedPartIds || []);
      const hasNewLabor = (jc.laborItems || []).some((l) => !billedLabor.has(l.id));
      const hasNewParts = (jc.partsRequested || jc.partsItems || []).some((p) => !billedParts.has(p.id));
      return hasNewLabor || hasNewParts;
    });
  }, [jobCards, invoices]);

  const workshopName = profile?.name || 'Auto Workshop Pvt. Ltd.';
  const workshopPan = profile?.panVatNumber || '302849182';

  const notify = (msg: string) => {
    setNotification(msg);
    setTimeout(() => setNotification(null), 4000);
  };

  // Filtered Invoices
  const filteredInvoices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return invoices.filter((inv) => {
      const isCN = isCreditNoteInvoice(inv);
      const matchesSearch =
        !q ||
        (inv.invoiceNumber || '').toLowerCase().includes(q) ||
        (inv.customerName || '').toLowerCase().includes(q) ||
        (inv.vehicleReg || '').toLowerCase().includes(q) ||
        (inv.jobCardNumber || '').toLowerCase().includes(q) ||
        (inv.customerPan || '').toLowerCase().includes(q);
      const isVoided = Boolean(inv.isCancelled || inv.status === 'Voided' || inv.documentStatus === 'Voided');
      const matchesStatus =
        statusFilter === 'All' ||
        (statusFilter === 'Credit Note'
          ? isCN
          : statusFilter === 'Voided'
            ? isVoided
            : !isCN && !isVoided && inv.status === statusFilter);
      return matchesSearch && matchesStatus;
    });
  }, [invoices, searchQuery, statusFilter]);

  const totalInvoicePages = Math.max(1, Math.ceil(filteredInvoices.length / invoicePageSize));
  const safeInvoicePage = Math.min(invoicePage, totalInvoicePages);
  const paginatedInvoices = useMemo(() => {
    const start = (safeInvoicePage - 1) * invoicePageSize;
    return filteredInvoices.slice(start, start + invoicePageSize);
  }, [filteredInvoices, safeInvoicePage, invoicePageSize]);

  // Chartered Accountant Reconciled KPIs (Net of Credit Notes)
  const metrics = useMemo(() => {
    let grossTaxable = 0;
    let cnTaxable = 0;
    let netOutputVat = 0;
    let netGrandTotal = 0;
    let netCollected = 0;
    let accountsReceivable = 0;
    let syncedCount = 0;

    invoices.forEach((inv) => {
      const isCN = isCreditNoteInvoice(inv);
      const taxable = Number(inv.taxableAmount ?? inv.totalTaxableAmount ?? inv.subTotal ?? 0);
      const vat = Number(inv.vatAmount ?? inv.totalVatAmount ?? 0);
      const grand = Number(inv.grandTotal ?? round2(taxable + vat));
      const paid = Number(inv.paidAmount ?? inv.amountPaid ?? 0);
      const due = isCN ? 0 : Math.max(0, Number(inv.balanceDue ?? round2(grand - paid)));

      if (isCN) {
        cnTaxable = round2(cnTaxable + Math.abs(taxable));
      } else {
        grossTaxable = round2(grossTaxable + taxable);
      }
      netOutputVat = round2(netOutputVat + vat);
      netGrandTotal = round2(netGrandTotal + grand);
      netCollected = round2(netCollected + paid);
      accountsReceivable = round2(accountsReceivable + due);
      if (isInvoiceSyncedToCbms(inv)) syncedCount += 1;
    });

    const netTaxable = round2(grossTaxable - cnTaxable);
    return {
      grossTaxable,
      cnTaxable,
      netTaxable,
      netOutputVat,
      netGrandTotal,
      netCollected,
      accountsReceivable,
      syncedCount,
    };
  }, [invoices]);

  const handleTriggerDynamicQr = (inv: Invoice) => {
    if (isCreditNoteInvoice(inv)) return;
    setQrModalInvoice(inv);
    setQrGateway('Fonepay');
    setQrPaymentSimulated(false);
  };

  const handleConfirmQrPayment = () => {
    if (!qrModalInvoice) return;
    const txRef = generateUniqueId(`${qrGateway.toUpperCase()}-TXN`);
    onRecordPayment(qrModalInvoice.id, qrModalInvoice.balanceDue, qrGateway as NepalPaymentMethod, txRef);
    setQrPaymentSimulated(true);
    notify(`Payment of ${formatAccountingNPR(qrModalInvoice.balanceDue)} settled via ${qrGateway} QR & posted to GL.`);
    setTimeout(() => {
      setQrModalInvoice(null);
      setQrPaymentSimulated(false);
    }, 1000);
  };

  const handleLockAndSyncIrd = async (inv: Invoice) => {
    const outcome = await transmitDocumentToIrdCbms(
      inv,
      profile,
      profile?.irdCbmsEnvironment || 'uat'
    );
    if (onVerifyAndSyncCbms) {
      onVerifyAndSyncCbms(outcome.updatedInvoice, outcome.log);
    } else {
      onUpdateInvoice(outcome.updatedInvoice);
    }
    notify(
      outcome.success
        ? `${inv.invoiceNumber} transmitted via ${outcome.endpoint} (${outcome.log.cbmsAckNumber || 'OK'}).`
        : `${inv.invoiceNumber} CBMS sync failed: ${outcome.log.message}`
    );
  };

  const handleSubmitCreditNote = (e: React.FormEvent) => {
    e.preventDefault();
    if (!creditNoteSource || !onCreateCreditNote) return;
    const maxTaxable = Math.abs(creditNoteSource.taxableAmount ?? creditNoteSource.subTotal ?? 0);
    const amount = round2(Math.min(Math.max(0, cnTaxableAmount), maxTaxable));
    if (amount <= 0) return;
    onCreateCreditNote(creditNoteSource, amount, cnReason.trim() || 'Sales Return / Tax Adjustment', cnRefundMethod);
    notify(
      `IRD Credit Note issued for ${creditNoteSource.invoiceNumber} (Taxable ${formatAccountingNPR(amount)} + 13% VAT reversed in GL).`
    );
    setCreditNoteSource(null);
  };

  const paymentDue = paymentInvoice ? round2(paymentInvoice.balanceDue ?? 0) : 0;

  return (
    <div className="space-y-5">
      {/* Notification Toast */}
      {notification && (
        <div className="fixed bottom-5 right-5 z-50 bg-[#2450e6] text-white px-4 py-3 rounded-lg shadow-lg border border-[#0EA5E9] flex items-center space-x-2.5 text-xs font-medium max-w-md">
          <CheckCircle2 className="w-4 h-4 text-[#0EA5E9] flex-shrink-0" />
          <span>{notification}</span>
        </div>
      )}

      {/* Active Sub-Tab Heading & Switcher */}
      <div className="bg-[#FFFFFF] px-4 py-3 rounded-xl border border-[#E2E8F0] flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {([
            { id: 'invoices', label: `Tax & PAN Bills (${invoices.length})` },
            { id: 'drafts', label: `Saved Drafts (${draftInvoices.length})` },
            { id: 'materialized_view', label: 'IRD Materialised View' },
            { id: 'cbms_logs', label: `CBMS Sync & Queue (${metrics.syncedCount}/${invoices.length})` },
          ] as const).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setBillingSubTab(t.id);
                onSubTabChange?.(t.id);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition border cursor-pointer ${
                billingSubTab === t.id
                  ? 'bg-[#2450e6] text-white border-[#2450e6]'
                  : 'bg-[#F8FAFC] text-[#475569] border-[#E2E8F0] hover:bg-[#F1F5F9]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          {onSaveDraftInvoice && (
            <button
              type="button"
              onClick={() => {
                setEditingDraftId(null);
                setDraftForm({
                  billCategory: 'PAN',
                  customerName: '',
                  customerPan: '',
                  customerPhone: '',
                  description: '',
                  quantity: 1,
                  unitPrice: 0,
                  discountAmount: 0,
                  paymentMethod: 'Cash',
                  notes: '',
                });
                setIsDraftModalOpen(true);
              }}
              className="px-3 py-1.5 rounded-lg bg-[#2450e6] hover:bg-[#1d42c4] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              New PAN / Draft Bill
            </button>
          )}
          <span className="text-xs font-mono text-[#64748B]">
            PAN {workshopPan} · FY {profile?.fiscalYear || '2083/84'}
          </span>
        </div>
      </div>

      {/* Render Saved Drafts, CBMS Logs View, or IRD Materialised View when selected */}
      {billingSubTab === 'drafts' ? (
        <div className="bg-[#FFFFFF] rounded-xl border border-[#E2E8F0] overflow-hidden">
          <div className="px-4 py-3.5 border-b border-[#E2E8F0] flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-[#0F172A]">Saved Draft Bills ({draftInvoices.length})</h3>
              <p className="text-xs text-[#64748B]">
                Drafts never consume an IRD bill sequence number until you click Issue Bill. Supports both 13% VAT Tax Invoices and 0% Non-VAT PAN Bills.
              </p>
            </div>
            {vatPeriodFilings.some((f) => f.isLocked) && (
              <span className="text-[11px] font-semibold text-amber-700">
                Filed VAT months locked: {vatPeriodFilings.filter((f) => f.isLocked).map((f) => f.bsMonthKey).join(', ')}
              </span>
            )}
          </div>
          {draftInvoices.length === 0 ? (
            <div className="p-10 text-center text-xs text-[#64748B]">
              No draft bills saved yet. Click <strong>New PAN / Draft Bill</strong> above to start a draft and finish it later.
            </div>
          ) : (
            <div className="divide-y divide-[#F1F5F9]">
              {draftInvoices.map((dr) => {
                const sub = round2(dr.items.reduce((s, it) => s + it.quantity * it.unitPrice, 0));
                const taxable = round2(Math.max(0, sub - (dr.discountAmount || 0)));
                const vat = dr.billCategory === 'VAT' ? round2(taxable * 0.13) : 0;
                const grand = round2(taxable + vat);
                return (
                  <div key={dr.id} className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                    <div>
                      <div className="font-bold text-[#0F172A]">
                        {dr.draftNumber} · {dr.customerName}{' '}
                        <span className="font-mono text-[#2450e6]">({dr.billCategory === 'PAN' ? 'PAN Bill 0%' : 'VAT 13%'})</span>
                      </div>
                      <div className="text-[#64748B] mt-0.5">
                        {dr.items.map((i) => `${i.quantity}× ${i.description}`).join(', ')} · Updated {dr.updatedAt.slice(0, 10)}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-[#0F172A] mr-2">Rs. {formatAccountingNPR(grand)}</span>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingDraftId(dr.id);
                          setDraftForm({
                            billCategory: dr.billCategory,
                            customerName: dr.customerName,
                            customerPan: dr.customerPan || '',
                            customerPhone: dr.customerPhone || '',
                            description: dr.items[0]?.description || '',
                            quantity: dr.items[0]?.quantity || 1,
                            unitPrice: dr.items[0]?.unitPrice || 0,
                            discountAmount: dr.discountAmount || 0,
                            paymentMethod: dr.paymentMethod || 'Cash',
                            notes: dr.notes || '',
                          });
                          setIsDraftModalOpen(true);
                        }}
                        className="px-2.5 py-1.5 rounded border border-[#CBD5E1] text-[#334155] font-semibold hover:bg-[#F8FAFC] cursor-pointer"
                      >
                        Resume
                      </button>
                      {onIssueDraftInvoice && (
                        <button
                          type="button"
                          onClick={() => {
                            const res = onIssueDraftInvoice(dr);
                            setNotification(res.message);
                            setTimeout(() => setNotification(null), 4000);
                          }}
                          className="px-3 py-1.5 rounded bg-[#2450e6] hover:bg-[#1d42c4] text-white font-semibold cursor-pointer"
                        >
                          Issue Final Bill
                        </button>
                      )}
                      {onDeleteDraftInvoice && (
                        <button
                          type="button"
                          onClick={() => onDeleteDraftInvoice(dr.id)}
                          className="px-2.5 py-1.5 rounded border border-rose-200 text-rose-600 font-semibold hover:bg-rose-50 cursor-pointer"
                        >
                          Discard
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : billingSubTab === 'cbms_logs' ? (
        <CbmsCompliancePanel
          profile={profile}
          invoices={invoices}
          cbmsLogs={cbmsLogs}
          onVerifyAndSyncInvoice={(updatedInv, log) => {
            if (onVerifyAndSyncCbms) {
              onVerifyAndSyncCbms(updatedInv, log);
            } else {
              onUpdateInvoice(updatedInv);
            }
          }}
        />
      ) : billingSubTab === 'materialized_view' ? (
        <div className="bg-[#FFFFFF] rounded-xl border border-[#E2E8F0] overflow-hidden">
          <div className="px-4 py-3.5 border-b border-[#E2E8F0] flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-[#0F172A] flex items-center gap-2">
                <Table2 className="w-4 h-4 text-[#2450e6]" />
                <span>IRD Materialised View of Bills (Electronic Invoice Procedure 2082)</span>
              </h3>
              <p className="text-[11px] text-[#64748B] mt-0.5">
                Every bill, reprint ("Copy of Original"), cancellation, creator, printer, and real-time CBMS sync status is permanently recorded.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                const headers = [
                  'Fiscal_Year',
                  'Bill_No',
                  'Customer_Name',
                  'Customer_PAN',
                  'Bill_Date_BS',
                  'Bill_Date_AD',
                  'Amount',
                  'Discount',
                  'Taxable_Amount',
                  'Tax_Amount',
                  'Total_Amount',
                  'Sync_With_IRD',
                  'Is_Bill_Printed',
                  'Is_Bill_Active',
                  'Printed_Time',
                  'Entered_By',
                  'Printed_By',
                  'Is_RealTime',
                  'Print_Count',
                ];
                const rows = invoices.map((inv) => {
                  const dateStr = (inv.date || inv.createdAt || '').slice(0, 10);
                  const isActive = !(inv.isCancelled || inv.status === 'Voided' || inv.documentStatus === 'Voided');
                  const synced = isInvoiceSyncedToCbms(inv);
                  const pCount = Math.max(0, Number(inv.printCount || 0));
                  return [
                    inv.fiscalYear || profile?.fiscalYear || '2083/84',
                    inv.invoiceNumber,
                    inv.companyName || inv.customerName,
                    inv.customerPan || inv.customerPanVat || '',
                    inv.bsDate || toNepalBsDate(dateStr),
                    dateStr,
                    round2(inv.subTotal ?? inv.taxableAmount ?? 0),
                    round2(inv.discountTotal ?? inv.totalDiscount ?? 0),
                    round2(inv.taxableAmount ?? inv.totalTaxableAmount ?? 0),
                    round2(inv.vatAmount ?? inv.totalVatAmount ?? 0),
                    round2(inv.grandTotal ?? 0),
                    synced ? 'Yes' : 'No',
                    pCount > 0 || inv.isPrinted ? 'Yes' : 'No',
                    isActive ? 'Yes' : 'No',
                    inv.printedTime ? inv.printedTime.replace('T', ' ').slice(0, 19) : '',
                    inv.enteredBy || inv.lockedBy || 'Billing Desk',
                    inv.printedBy || '',
                    inv.isRealtimeSynced === false ? 'No' : synced ? 'Yes' : 'No',
                    pCount,
                  ];
                });
                const csv = [
                  headers.join(','),
                  ...rows.map((r) =>
                    r
                      .map((v) => {
                        const s = String(v ?? '');
                        return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
                      })
                      .join(',')
                  ),
                ].join('\n');
                const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `IRD_Materialised_View_${(profile?.fiscalYear || '2083-84').replace('/', '-')}.csv`;
                a.click();
                URL.revokeObjectURL(url);
                notify('Exported IRD Materialised View CSV.');
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-[#2450e6] hover:bg-[#1d42c4] text-white rounded-lg text-xs font-semibold transition cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export Materialised View CSV</span>
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-[11px]">
              <thead>
                <tr className="bg-[#F8FAFC] text-[#64748B] uppercase text-[10px] font-semibold border-b border-[#E2E8F0]">
                  <th className="p-2.5">FY</th>
                  <th className="p-2.5">Bill No.</th>
                  <th className="p-2.5">Date (BS / AD)</th>
                  <th className="p-2.5">Buyer &amp; PAN</th>
                  <th className="p-2.5 text-right">Taxable</th>
                  <th className="p-2.5 text-right">VAT (13%)</th>
                  <th className="p-2.5 text-right">Total</th>
                  <th className="p-2.5 text-center">IRD Sync</th>
                  <th className="p-2.5 text-center">Real-Time</th>
                  <th className="p-2.5 text-center">Printed</th>
                  <th className="p-2.5 text-center">Copies</th>
                  <th className="p-2.5 text-center">Active</th>
                  <th className="p-2.5">Entered / Printed By</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {invoices.length === 0 ? (
                  <tr>
                    <td colSpan={13} className="p-8 text-center text-[#64748B]">
                      No bills issued yet. Materialised View populates automatically as invoices and credit notes are issued and printed.
                    </td>
                  </tr>
                ) : (
                  invoices.map((inv) => {
                    const dateStr = (inv.date || inv.createdAt || '').slice(0, 10);
                    const isActive = !(inv.isCancelled || inv.status === 'Voided' || inv.documentStatus === 'Voided');
                    const synced = isInvoiceSyncedToCbms(inv);
                    const pCount = Math.max(0, Number(inv.printCount || 0));
                    return (
                      <tr key={inv.id} className={!isActive ? 'bg-red-50/40' : 'hover:bg-[#F8FAFC]'}>
                        <td className="p-2.5 font-mono text-[#475569]">{inv.fiscalYear || profile?.fiscalYear || '2083/84'}</td>
                        <td className="p-2.5 font-mono font-bold text-[#2450e6] whitespace-nowrap">{inv.invoiceNumber}</td>
                        <td className="p-2.5 font-mono whitespace-nowrap">
                          <div>{inv.bsDate || toNepalBsDate(dateStr)}</div>
                          <div className="text-[10px] text-[#64748B]">{dateStr}</div>
                        </td>
                        <td className="p-2.5">
                          <div className="font-semibold text-[#0F172A]">{inv.companyName || inv.customerName}</div>
                          <div className="text-[10px] font-mono text-[#64748B]">{inv.customerPan || inv.customerPanVat || 'Consumer'}</div>
                        </td>
                        <td className="p-2.5 text-right font-mono">{formatAccountingNPR(inv.taxableAmount ?? 0)}</td>
                        <td className="p-2.5 text-right font-mono text-[#0284C7]">{formatAccountingNPR(inv.vatAmount ?? 0)}</td>
                        <td className="p-2.5 text-right font-mono font-bold">{formatAccountingNPR(inv.grandTotal ?? 0)}</td>
                        <td className="p-2.5 text-center">
                          <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${synced ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'}`}>
                            {synced ? 'Yes' : 'Pending'}
                          </span>
                        </td>
                        <td className="p-2.5 text-center font-semibold">
                          {inv.isRealtimeSynced === false ? 'No (Queued)' : synced ? 'Yes' : 'Queued'}
                        </td>
                        <td className="p-2.5 text-center font-semibold">{pCount > 0 || inv.isPrinted ? 'Yes' : 'No'}</td>
                        <td className="p-2.5 text-center font-mono font-bold">
                          {pCount}
                          {pCount > 1 && <span className="block text-[9px] text-amber-700">{pCount - 1} Copy</span>}
                        </td>
                        <td className="p-2.5 text-center">
                          <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${isActive ? 'bg-emerald-50 text-emerald-700' : 'bg-red-100 text-red-700'}`}>
                            {isActive ? 'Yes' : 'Voided'}
                          </span>
                        </td>
                        <td className="p-2.5 text-[10px] text-[#475569]">
                          <div>By: {inv.enteredBy || inv.lockedBy || 'Billing Desk'}</div>
                          {inv.printedBy && (
                            <div className="text-[#64748B]">
                              Printed: {inv.printedBy} ({inv.printedTime?.slice(0, 16).replace('T', ' ')})
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <>
          {/* Chartered Accountant Financial Summary Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            <div className="bg-[#FFFFFF] p-4 rounded-xl border border-[#E2E8F0]">
              <span className="text-[11px] font-semibold text-[#64748B] uppercase tracking-wider block">
                Net Taxable Turnover
              </span>
              <div className="text-lg sm:text-xl font-bold text-[#0F172A] font-mono tabular-nums mt-1 truncate">
                {formatAccountingNPR(metrics.netTaxable)}
              </div>
              <span className="text-[11px] text-[#64748B] block mt-0.5 truncate">
                {metrics.cnTaxable > 0
                  ? `After ${formatAccountingNPR(metrics.cnTaxable)} Credit Notes`
                  : `Gross Billed: ${formatAccountingNPR(metrics.netGrandTotal)}`}
              </span>
            </div>

            <div className="bg-[#FFFFFF] p-4 rounded-xl border border-[#E2E8F0]">
              <span className="text-[11px] font-semibold text-[#64748B] uppercase tracking-wider block">
                Net Output VAT (13%)
              </span>
              <div className="text-lg sm:text-xl font-bold text-[#0284C7] font-mono tabular-nums mt-1 truncate">
                {formatAccountingNPR(metrics.netOutputVat)}
              </div>
              <span className="text-[11px] text-[#64748B] block mt-0.5">
                Posted to GL 2020 (Schedule 13)
              </span>
            </div>

            <div className="bg-[#FFFFFF] p-4 rounded-xl border border-[#E2E8F0]">
              <span className="text-[11px] font-semibold text-[#64748B] uppercase tracking-wider block">
                Net Receipts Collected
              </span>
              <div className="text-lg sm:text-xl font-bold text-[#16A34A] font-mono tabular-nums mt-1 truncate">
                {formatAccountingNPR(metrics.netCollected)}
              </div>
              <span className="text-[11px] text-[#64748B] block mt-0.5">
                Cash, Fonepay, NepalPay &amp; Bank
              </span>
            </div>

            <div className="bg-[#FFFFFF] p-4 rounded-xl border border-[#E2E8F0]">
              <span className="text-[11px] font-semibold text-[#64748B] uppercase tracking-wider block">
                Accounts Receivable (Due)
              </span>
              <div
                className={`text-lg sm:text-xl font-bold font-mono tabular-nums mt-1 truncate ${
                  metrics.accountsReceivable > 0 ? 'text-[#DC2626]' : 'text-[#16A34A]'
                }`}
              >
                {formatAccountingNPR(metrics.accountsReceivable)}
              </div>
              <span className="text-[11px] text-[#64748B] block mt-0.5">
                GL 1100 Trade Debtors Balance
              </span>
            </div>
          </div>

          {/* Search & Filter Toolbar */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 bg-[#FFFFFF] p-3.5 rounded-xl border border-[#E2E8F0]">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Search Invoice #, Credit Note, Customer, PAN, Vehicle Reg..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-9 pr-3 py-2 text-xs bg-[#F1F5F9] border border-[#E2E8F0] text-[#0F172A] placeholder:text-[#64748B] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2450e6] focus:bg-[#FFFFFF]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(['All', 'Paid', 'Partially Paid', 'Unpaid', 'Credit Note', 'Voided'] as const).map((status) => (
                <button
                  key={status}
                  onClick={() => setStatusFilter(status)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition border ${
                    statusFilter === status
                      ? 'bg-[#2450e6] text-white border-[#2450e6]'
                      : 'bg-[#FFFFFF] text-[#64748B] border-[#E2E8F0] hover:bg-[#F1F5F9] hover:text-[#0F172A]'
                  }`}
                >
                  {status}
                </button>
              ))}

              {onConvertJobCardToInvoice && (
                <button
                  type="button"
                  onClick={() => setIsJobCardPickerOpen(true)}
                  className="px-3.5 py-1.5 bg-[#2450e6] hover:bg-[#1d42c4] text-white rounded-lg text-xs font-semibold flex items-center space-x-1.5 transition"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Generate Tax Invoice</span>
                </button>
              )}
            </div>
          </div>

          {/* Mobile Card Layout (< lg) */}
          <div className="block lg:hidden space-y-3">
            {filteredInvoices.length === 0 ? (
              <div className="bg-[#FFFFFF] rounded-xl border border-[#E2E8F0] p-8 text-center text-xs text-[#64748B]">
                No invoices or credit notes match your filter criteria.
              </div>
            ) : (
              paginatedInvoices.map((inv) => {
                const isCN = isCreditNoteInvoice(inv);
                const synced = isInvoiceSyncedToCbms(inv);
                const dateStr = (inv.date || inv.createdAt || '').slice(0, 10);

                return (
                  <div
                    key={inv.id}
                    className={`bg-[#FFFFFF] rounded-xl border p-4 space-y-3 ${
                      isCN ? 'border-red-200 bg-red-50/20' : 'border-[#E2E8F0]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center space-x-1.5">
                          <span className={`font-mono font-bold text-xs ${isCN ? 'text-[#DC2626]' : 'text-[#0284C7]'}`}>
                            {inv.invoiceNumber}
                          </span>
                          {inv.isLocked && <Lock className="w-3 h-3 text-[#64748B]" />}
                        </div>
                        <div className="text-[11px] text-[#64748B] mt-0.5">
                          {dateStr} ({inv.bsDate || toNepalBsDate(dateStr)} BS)
                        </div>
                      </div>

                      {isCN ? (
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-red-100 text-[#DC2626] border border-red-200">
                          Credit Note
                        </span>
                      ) : (
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                            inv.status === 'Paid'
                              ? 'bg-emerald-50 text-[#16A34A] border-emerald-200'
                              : inv.status === 'Partially Paid'
                              ? 'bg-amber-50 text-[#F59E0B] border-amber-200'
                              : 'bg-red-50 text-[#DC2626] border-red-200'
                          }`}
                        >
                          {inv.status}
                        </span>
                      )}
                    </div>

                    <div className="text-xs">
                      <div className="flex items-center space-x-1.5">
                        <span className="font-semibold text-[#0F172A]">{inv.companyName || inv.customerName}</span>
                        {(inv.billedToType === 'Company' || inv.companyName) && (
                          <span className="inline-flex items-center space-x-0.5 px-1.5 py-0.5 rounded bg-sky-50 text-[#2450e6] border border-sky-200 text-[9px] font-bold uppercase">
                            <Building2 className="w-2.5 h-2.5" />
                            <span>Company</span>
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-[#64748B] font-mono">
                        {inv.vehicleReg} • {inv.jobCardNumber}
                        {(inv.customerPan || inv.customerPanVat) ? ` • VAT/PAN: ${inv.customerPan || inv.customerPanVat}` : ''}
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2 pt-2 border-t border-[#E2E8F0] text-[11px]">
                      <div>
                        <span className="text-[#64748B] block">Taxable</span>
                        <span className="font-mono font-semibold text-[#0F172A] tabular-nums">
                          {formatAccountingNPR(inv.taxableAmount)}
                        </span>
                      </div>
                      <div>
                        <span className="text-[#64748B] block">13% VAT</span>
                        <span className="font-mono font-semibold text-[#0284C7] tabular-nums">
                          {formatAccountingNPR(inv.vatAmount)}
                        </span>
                      </div>
                      <div className="text-right">
                        <span className="text-[#64748B] block">Grand Total</span>
                        <span className={`font-mono font-bold tabular-nums ${isCN ? 'text-[#DC2626]' : 'text-[#0F172A]'}`}>
                          {formatAccountingNPR(inv.grandTotal)}
                        </span>
                      </div>
                    </div>

                    {!isCN && (inv.balanceDue ?? 0) > 0 && (
                      <div className="flex items-center justify-between text-xs bg-red-50 border border-red-200 rounded-lg px-3 py-1.5">
                        <span className="text-[#DC2626] font-medium">Balance Due</span>
                        <span className="font-mono font-bold text-[#DC2626] tabular-nums">
                          {formatAccountingNPR(inv.balanceDue)}
                        </span>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-[#E2E8F0]">
                      <button
                        onClick={() => setSelectedInvoiceForPrint(inv)}
                        className="px-2.5 py-1.5 bg-[#2450e6] hover:bg-[#1d42c4] text-white rounded-lg text-[11px] font-semibold flex items-center space-x-1"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        <span>Print A4</span>
                      </button>

                      {!isCN && !(inv.isCancelled || inv.status === 'Voided') && inv.status !== 'Paid' && (
                        <>
                          <button
                            onClick={() => handleTriggerDynamicQr(inv)}
                            className="px-2.5 py-1.5 bg-[#2450e6] hover:bg-[#1d42c4] text-white rounded-lg text-[11px] font-semibold flex items-center space-x-1"
                          >
                            <QrCode className="w-3.5 h-3.5" />
                            <span>Pay QR</span>
                          </button>
                          <button
                            onClick={() => {
                              setPaymentInvoice(inv);
                              setPayAmount(round2(inv.balanceDue ?? 0));
                              setPayMethod('Cash');
                              setPayRef('');
                            }}
                            className="px-2.5 py-1.5 bg-[#F1F5F9] hover:bg-[#E2E8F0] text-[#0F172A] border border-[#E2E8F0] rounded-lg text-[11px] font-semibold flex items-center space-x-1"
                          >
                            <CreditCard className="w-3.5 h-3.5" />
                            <span>Record Pay</span>
                          </button>
                        </>
                      )}

                      {!isCN && !(inv.isCancelled || inv.status === 'Voided') && onCreateCreditNote && (
                        <button
                          onClick={() => {
                            setCreditNoteSource(inv);
                            setCnTaxableAmount(Math.abs(inv.taxableAmount ?? 0));
                            setCnReason('Sales return / billing adjustment');
                          }}
                          className="px-2.5 py-1.5 bg-red-50 hover:bg-red-100 text-[#DC2626] border border-red-200 rounded-lg text-[11px] font-semibold flex items-center space-x-1"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>Credit Note</span>
                        </button>
                      )}

                      {!isCN && !(inv.isCancelled || inv.status === 'Voided') && onCancelInvoice && (
                        <button
                          onClick={() => {
                            setCancelTargetInvoice(inv);
                            setCancelReason('Customer requested cancellation / billing error');
                          }}
                          className="px-2.5 py-1.5 bg-slate-100 hover:bg-red-50 text-slate-700 hover:text-red-700 border border-slate-200 rounded-lg text-[11px] font-semibold flex items-center space-x-1"
                        >
                          <Ban className="w-3.5 h-3.5" />
                          <span>Cancel Bill</span>
                        </button>
                      )}

                      {!synced && (
                        <button
                          onClick={() => handleLockAndSyncIrd(inv)}
                          className="px-2.5 py-1.5 bg-amber-50 hover:bg-amber-100 text-[#B45309] border border-amber-200 rounded-lg text-[11px] font-semibold"
                        >
                          Sync CBMS
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
            <div className="bg-[#FFFFFF] rounded-xl border border-[#E2E8F0] overflow-hidden">
              <PaginationBar
                totalItems={filteredInvoices.length}
                currentPage={safeInvoicePage}
                pageSize={invoicePageSize}
                onPageChange={setInvoicePage}
                onPageSizeChange={setInvoicePageSize}
                itemLabel="invoices"
              />
            </div>
          </div>

          {/* Desktop Invoices & Credit Notes Table (>= lg) */}
          <div className="hidden lg:block bg-[#FFFFFF] rounded-xl border border-[#E2E8F0] overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#F8FAFC] text-[#64748B] uppercase text-[11px] font-semibold tracking-wider border-b border-[#E2E8F0]">
                    <th className="p-3.5">Document # / Date</th>
                    <th className="p-3.5">Customer &amp; Vehicle</th>
                    <th className="p-3.5 text-right">Taxable (NPR)</th>
                    <th className="p-3.5 text-right">13% VAT</th>
                    <th className="p-3.5 text-right">Grand Total</th>
                    <th className="p-3.5 text-right">Paid / Balance</th>
                    <th className="p-3.5 text-center">Status &amp; CBMS</th>
                    <th className="p-3.5 text-center">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {filteredInvoices.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="p-8 text-center text-[#64748B]">
                        No invoices or credit notes match your filter criteria.
                      </td>
                    </tr>
                  ) : (
                    paginatedInvoices.map((inv) => {
                      const isCN = isCreditNoteInvoice(inv);
                      const synced = isInvoiceSyncedToCbms(inv);
                      const dateStr = (inv.date || inv.createdAt || '').slice(0, 10);

                      return (
                        <tr
                          key={inv.id}
                          className={`hover:bg-[#F8FAFC] transition ${isCN ? 'bg-red-50/30' : ''}`}
                        >
                          <td className="p-3.5 whitespace-nowrap">
                            <div className="flex items-center space-x-1.5">
                              <span className={`font-mono font-bold ${isCN ? 'text-[#DC2626]' : 'text-[#0284C7]'}`}>
                                {inv.invoiceNumber}
                              </span>
                              {inv.isLocked && <Lock className="w-3 h-3 text-[#64748B]" title="Locked per IRD Rule 20" />}
                            </div>
                            <div className="text-[10px] text-[#64748B] mt-0.5 font-mono">
                              {dateStr} • {inv.bsDate || toNepalBsDate(dateStr)} BS
                            </div>
                            <span
                              className={`inline-block mt-1 px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                                isCN
                                  ? 'bg-red-100 text-[#DC2626]'
                                  : 'bg-[#F1F5F9] text-[#64748B]'
                              }`}
                            >
                              {inv.type || 'Tax Invoice'}
                            </span>
                          </td>

                          <td className="p-3.5">
                            <div className="flex items-center space-x-1.5">
                              <span className="font-semibold text-[#0F172A]">{inv.companyName || inv.customerName}</span>
                              {(inv.billedToType === 'Company' || inv.companyName) && (
                                <span className="inline-flex items-center space-x-0.5 px-1.5 py-0.5 rounded bg-sky-50 text-[#2450e6] border border-sky-200 text-[9px] font-bold uppercase">
                                  <Building2 className="w-2.5 h-2.5" />
                                  <span>Company</span>
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-[#64748B] font-mono">
                              {inv.vehicleReg} • {inv.jobCardNumber}
                            </div>
                            {(inv.customerPan || inv.customerPanVat) && (
                              <div className="text-[10px] text-[#0284C7] font-mono">
                                VAT/PAN: {inv.customerPan || inv.customerPanVat}
                              </div>
                            )}
                          </td>

                          <td className="p-3.5 text-right font-mono tabular-nums text-[#0F172A] whitespace-nowrap">
                            {formatAccountingNPR(inv.taxableAmount)}
                          </td>

                          <td className="p-3.5 text-right font-mono tabular-nums text-[#0284C7] font-semibold whitespace-nowrap">
                            {formatAccountingNPR(inv.vatAmount)}
                          </td>

                          <td className={`p-3.5 text-right font-mono tabular-nums font-bold whitespace-nowrap ${isCN ? 'text-[#DC2626]' : 'text-[#0F172A]'}`}>
                            {formatAccountingNPR(inv.grandTotal)}
                          </td>

                          <td className="p-3.5 text-right font-mono tabular-nums whitespace-nowrap">
                            {isCN ? (
                              <span className="text-[11px] text-[#DC2626] font-semibold">Tax Reversed</span>
                            ) : (
                              <>
                                <div className="text-[#16A34A] font-semibold">
                                  Paid: {formatAccountingNPR(inv.paidAmount ?? inv.amountPaid ?? 0)}
                                </div>
                                {(inv.balanceDue ?? 0) > 0 && (
                                  <div className="text-[#DC2626] font-bold text-[11px]">
                                    Due: {formatAccountingNPR(inv.balanceDue)}
                                  </div>
                                )}
                              </>
                            )}
                          </td>

                          <td className="p-3.5 text-center whitespace-nowrap">
                            <div className="flex flex-col items-center space-y-1">
                              {isCN ? (
                                <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-red-100 text-[#DC2626] border border-red-200">
                                  Credit Note
                                </span>
                              ) : (
                                <span
                                  className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                                    inv.status === 'Paid'
                                      ? 'bg-emerald-50 text-[#16A34A] border-emerald-200'
                                      : inv.status === 'Partially Paid'
                                      ? 'bg-amber-50 text-[#F59E0B] border-amber-200'
                                      : 'bg-red-50 text-[#DC2626] border-red-200'
                                  }`}
                                >
                                  {inv.status}
                                </span>
                              )}

                              {synced ? (
                                <span className="text-[10px] text-[#16A34A] font-semibold flex items-center space-x-1">
                                  <ShieldCheck className="w-3 h-3" />
                                  <span>CBMS Verified</span>
                                </span>
                              ) : (
                                <button
                                  onClick={() => handleLockAndSyncIrd(inv)}
                                  className="text-[10px] text-[#0284C7] hover:underline font-semibold"
                                >
                                  Sync to IRD
                                </button>
                              )}
                            </div>
                          </td>

                          <td className="p-3.5">
                            <div className="flex items-center justify-center space-x-1">
                              <button
                                onClick={() => setSelectedInvoiceForPrint(inv)}
                                className="p-1.5 text-[#2450e6] hover:bg-[#F1F5F9] rounded-lg border border-transparent hover:border-[#E2E8F0] transition"
                                title="Print Official A4 IRD Tax Invoice"
                              >
                                <Printer className="w-4 h-4" />
                              </button>

                              {!isCN && !(inv.isCancelled || inv.status === 'Voided') && inv.status !== 'Paid' && (
                                <>
                                  <button
                                    onClick={() => handleTriggerDynamicQr(inv)}
                                    className="px-2 py-1 bg-[#2450e6] hover:bg-[#1d42c4] text-white rounded-lg text-[11px] font-semibold flex items-center space-x-1 transition"
                                    title="Dynamic Fonepay / NepalPay QR"
                                  >
                                    <QrCode className="w-3.5 h-3.5" />
                                    <span>QR</span>
                                  </button>

                                  <button
                                    onClick={() => {
                                      setPaymentInvoice(inv);
                                      setPayAmount(round2(inv.balanceDue ?? 0));
                                      setPayMethod('Cash');
                                      setPayRef('');
                                    }}
                                    className="p-1.5 text-[#0F172A] hover:bg-[#F1F5F9] rounded-lg border border-[#E2E8F0] transition"
                                    title="Record Cash / Bank / Cheque Payment"
                                  >
                                    <CreditCard className="w-3.5 h-3.5" />
                                  </button>
                                </>
                              )}

                              {!isCN && !(inv.isCancelled || inv.status === 'Voided') && onCreateCreditNote && (
                                <button
                                  onClick={() => {
                                    setCreditNoteSource(inv);
                                    setCnTaxableAmount(Math.abs(inv.taxableAmount ?? 0));
                                    setCnReason('Sales return / billing adjustment');
                                  }}
                                  className="p-1.5 text-[#DC2626] hover:bg-red-50 rounded-lg transition"
                                  title="Issue IRD Credit Note (VAT Rule 20)"
                                >
                                  <RotateCcw className="w-3.5 h-3.5" />
                                </button>
                              )}

                              {!isCN && !(inv.isCancelled || inv.status === 'Voided') && onCancelInvoice && (
                                <button
                                  onClick={() => {
                                    setCancelTargetInvoice(inv);
                                    setCancelReason('Customer requested cancellation / billing error');
                                  }}
                                  className="p-1.5 text-[#64748B] hover:text-[#DC2626] hover:bg-red-50 rounded-lg transition"
                                  title="Cancel / Void Bill (keeps on record & issues Credit Note)"
                                >
                                  <Ban className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                            {(inv.printCount || 0) > 0 && (
                              <div className="text-[9px] text-center text-[#64748B] mt-1 font-mono">
                                Printed ×{inv.printCount}
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
            <PaginationBar
              totalItems={filteredInvoices.length}
              currentPage={safeInvoicePage}
              pageSize={invoicePageSize}
              onPageChange={setInvoicePage}
              onPageSizeChange={setInvoicePageSize}
              itemLabel="invoices"
            />
          </div>
        </>
      )}

      {/* MODAL 1: DYNAMIC NEPAL PAYMENT QR */}
      {qrModalInvoice && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/40 backdrop-blur-[2px] p-4">
          <div className="bg-white rounded-2xl shadow-[0_24px_64px_-16px_rgba(16,24,40,0.18)] max-w-lg w-full overflow-hidden border border-[#E8EBF0]">
            <div className="px-6 py-4 bg-white border-b border-[#ECEEF2] flex items-center justify-between gap-3">
              <div className="flex items-center space-x-3">
                <div className="w-9 h-9 rounded-xl bg-[#EEF2FF] border border-[#C7D2FE] text-[#2450e6] flex items-center justify-center shrink-0">
                  <QrCode className="w-4 h-4" />
                </div>
                <div>
                  <h4 className="font-bold text-[15px] text-[#111827]">Dynamic QR Settlement</h4>
                  <p className="text-xs text-[#6B7280] font-mono">{qrModalInvoice.invoiceNumber}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setQrModalInvoice(null)}
                className="w-8 h-8 rounded-xl border border-[#E5E7EB] bg-white hover:bg-[#F8F9FB] text-[#6B7280] hover:text-[#111827] flex items-center justify-center transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 bg-[#F8F9FB] space-y-4">
              <div className="flex items-center justify-between bg-white p-4 rounded-xl border border-[#E8EBF0] text-xs">
                <div>
                  <span className="text-[#6B7280] block">Invoice #</span>
                  <span className="font-mono font-bold text-[#111827]">{qrModalInvoice.invoiceNumber}</span>
                </div>
                <div className="text-right">
                  <span className="text-[#6B7280] block">Balance Due</span>
                  <span className="text-base font-bold text-[#2450e6] font-mono tabular-nums">
                    {formatAccountingNPR(qrModalInvoice.balanceDue)}
                  </span>
                </div>
              </div>

              <div>
                <label className="text-xs font-semibold text-[#374151] block mb-1.5">
                  Select Settlement Network
                </label>
                <div className="grid grid-cols-4 gap-2">
                  {(['Fonepay', 'NepalPay', 'eSewa', 'Khalti'] as const).map((gw) => (
                    <button
                      key={gw}
                      type="button"
                      onClick={() => setQrGateway(gw)}
                      className={`py-2 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                        qrGateway === gw
                          ? 'bg-[#2450e6] border-[#2450e6] text-white shadow-xs'
                          : 'bg-white border-[#E5E7EB] text-[#374151] hover:bg-[#F8F9FB]'
                      }`}
                    >
                      {gw}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-col items-center justify-center p-5 bg-white border border-dashed border-[#E5E7EB] rounded-xl space-y-2.5">
                {qrPaymentSimulated ? (
                  <div className="text-center space-y-2 py-4">
                    <CheckCircle2 className="w-12 h-12 text-[#16A34A] mx-auto" />
                    <p className="text-sm font-bold text-[#111827]">Settlement Confirmed</p>
                    <p className="text-xs text-[#6B7280]">Receipt posted to GL &amp; Cashier Daybook</p>
                  </div>
                ) : (
                  <>
                    <div className="p-3 bg-white rounded-xl border border-[#E8EBF0]">
                      <QrCode className="w-28 h-28 text-[#111827]" />
                    </div>
                    <div className="text-center">
                      <p className="text-xs font-bold text-[#111827]">{workshopName}</p>
                      <p className="text-[11px] text-[#6B7280] font-mono">
                        {qrGateway} Merchant · PAN: {workshopPan}
                      </p>
                    </div>
                  </>
                )}
              </div>
            </div>

            {!qrPaymentSimulated && (
              <div className="px-6 py-4 bg-white border-t border-[#ECEEF2] flex justify-end space-x-2.5">
                <button
                  type="button"
                  onClick={() => setQrModalInvoice(null)}
                  className="h-9 px-4 border border-[#E5E7EB] bg-white text-[#374151] rounded-xl text-xs font-semibold hover:bg-[#F8F9FB] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleConfirmQrPayment}
                  className="h-9 px-5 bg-[#2450e6] hover:bg-[#1d42c4] text-white rounded-xl text-xs font-semibold shadow-xs cursor-pointer"
                >
                  Confirm Payment Received
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODAL 2: MANUAL PAYMENT RECEIPT */}
      {paymentInvoice && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/40 backdrop-blur-[2px] p-4">
          <div className="bg-white rounded-2xl shadow-[0_24px_64px_-16px_rgba(16,24,40,0.18)] max-w-lg w-full overflow-hidden border border-[#E8EBF0]">
            <div className="px-6 py-4 bg-white border-b border-[#ECEEF2] flex items-center justify-between gap-3">
              <div>
                <h4 className="font-bold text-[15px] text-[#111827]">Record Customer Payment Receipt</h4>
                <p className="text-xs text-[#6B7280] font-mono mt-0.5">
                  {paymentInvoice.invoiceNumber} · {paymentInvoice.customerName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPaymentInvoice(null)}
                className="w-8 h-8 rounded-xl border border-[#E5E7EB] bg-white hover:bg-[#F8F9FB] text-[#6B7280] hover:text-[#111827] flex items-center justify-center transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                const applied = round2(Math.min(Math.max(0, payAmount), paymentDue));
                if (paymentDue > 0.01 && applied <= 0) return;
                onRecordPayment(paymentInvoice.id, applied, payMethod, payRef.trim() || `${payMethod}-RCPT`);
                notify(
                  applied > 0
                    ? `Receipt of ${formatAccountingNPR(applied)} via ${payMethod} recorded & posted to GL.`
                    : `Zero-due invoice ${paymentInvoice.invoiceNumber} settled & marked Paid.`
                );
                setPaymentInvoice(null);
              }}
              className="bg-[#F8F9FB] text-xs"
            >
              <div className="p-6 space-y-4">
                <RecordLockBanner
                  isLockedByOther={invoicePaymentLock.isLockedByOther}
                  lockHolder={invoicePaymentLock.lockHolder}
                  canTakeOver={invoicePaymentLock.canTakeOver}
                  onTakeOver={invoicePaymentLock.takeOverLock}
                  isStaleVersion={isStalePaymentInvoice}
                  staleModifiedBy={livePaymentInvoice?.lastModifiedBy}
                  staleModifiedByRole={livePaymentInvoice?.lastModifiedByRole}
                  onReloadLatest={
                    livePaymentInvoice
                      ? () => {
                          setPaymentInvoice(livePaymentInvoice);
                          setPayAmount(round2(Math.max(0, livePaymentInvoice.balanceDue ?? 0)));
                        }
                      : undefined
                  }
                />
                <div className="bg-white p-3.5 rounded-xl border border-[#E8EBF0] flex justify-between items-center">
                  <span className="text-[#6B7280] font-medium">Outstanding Balance Due</span>
                  <span className="font-mono font-bold text-[#DC2626] text-sm tabular-nums">
                    {formatAccountingNPR(paymentDue)}
                  </span>
                </div>

                <div>
                  <label className="block font-semibold text-[#374151] mb-1.5">Receipt Amount (NPR) *</label>
                  <input
                    type="number"
                    step="0.01"
                    min={paymentDue <= 0.01 ? 0 : 0.01}
                    max={paymentDue}
                    value={payAmount}
                    onChange={(e) => setPayAmount(Math.min(paymentDue, Math.max(0, parseFloat(e.target.value) || 0)))}
                    className="w-full font-mono font-bold text-sm border border-[#E5E7EB] bg-white rounded-xl px-3.5 py-2.5 outline-none focus:border-[#2450e6] focus:ring-2 focus:ring-[#2450e6]/15"
                    required
                  />
                  <p className="text-[11px] text-[#6B7280] mt-1">
                    Cannot exceed balance due ({formatAccountingNPR(paymentDue)}). Automatically posts Dr Cash/Bank, Cr AR (1100).
                  </p>
                </div>

                <div>
                  <label className="block font-semibold text-[#374151] mb-1.5">Payment Mode (GL Settlement Account)</label>
                  <select
                    value={payMethod}
                    onChange={(e) => setPayMethod(e.target.value as NepalPaymentMethod)}
                    className="w-full border border-[#E5E7EB] rounded-xl px-3.5 py-2.5 outline-none bg-white font-medium"
                  >
                    <option value="Cash">Cash (GL 1010 - Cashier Drawer)</option>
                    <option value="Fonepay">Fonepay QR (GL 1030 - Fonepay Clearing)</option>
                    <option value="NepalPay">NepalPay / connectIPS (GL 1040 - NCHL Clearing)</option>
                    <option value="eSewa">eSewa Wallet (GL 1040 - Digital Clearing)</option>
                    <option value="Khalti">Khalti Wallet (GL 1040 - Digital Clearing)</option>
                    <option value="Bank Transfer">Bank Transfer / Cheque (GL 1020 - Nabil Bank)</option>
                    <option value="Card">Debit / Credit Card (GL 1020 - Bank POS)</option>
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-[#374151] mb-1.5">Transaction / Cheque / Receipt Reference</label>
                  <input
                    value={payRef}
                    onChange={(e) => setPayRef(e.target.value)}
                    placeholder="e.g. FP-998120, CHQ-4012, CASH-RCPT"
                    className="w-full font-mono border border-[#E5E7EB] bg-white rounded-xl px-3.5 py-2.5 outline-none focus:border-[#2450e6] focus:ring-2 focus:ring-[#2450e6]/15"
                  />
                </div>
              </div>

              <div className="px-6 py-4 bg-white border-t border-[#ECEEF2] flex justify-end space-x-2.5">
                <button
                  type="button"
                  onClick={() => setPaymentInvoice(null)}
                  className="h-9 px-4 border border-[#E5E7EB] bg-white rounded-xl font-semibold text-[#374151] hover:bg-[#F8F9FB] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={invoicePaymentLock.isLockedByOther || isStalePaymentInvoice}
                  className="h-9 px-5 bg-[#2450e6] hover:bg-[#1d42c4] disabled:bg-slate-300 disabled:cursor-not-allowed text-white rounded-xl font-semibold shadow-xs cursor-pointer"
                >
                  Post Receipt to Ledger
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 3: ISSUE IRD CREDIT NOTE (NEPAL VAT RULE 20) */}
      {creditNoteSource && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/40 backdrop-blur-[2px] p-4">
          <div className="bg-white rounded-2xl shadow-[0_24px_64px_-16px_rgba(16,24,40,0.18)] max-w-lg w-full overflow-hidden border border-[#E8EBF0]">
            <div className="px-6 py-4 bg-white border-b border-[#ECEEF2] flex items-center justify-between gap-3">
              <div className="flex items-center space-x-3">
                <div className="w-9 h-9 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-[#DC2626] flex items-center justify-center shrink-0">
                  <RotateCcw className="w-4 h-4" />
                </div>
                <div>
                  <h4 className="font-bold text-[15px] text-[#111827]">Issue IRD Credit Note (VAT Rule 20)</h4>
                  <p className="text-xs text-[#6B7280] font-mono">
                    Ref Invoice: {creditNoteSource.invoiceNumber}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setCreditNoteSource(null)}
                className="w-8 h-8 rounded-xl border border-[#E5E7EB] bg-white hover:bg-[#F8F9FB] text-[#6B7280] hover:text-[#111827] flex items-center justify-center transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitCreditNote} className="bg-[#F8F9FB] text-xs">
              <div className="p-6 space-y-4">
                <div className="p-3.5 bg-[#FFFBEB] border border-[#FDE68A] rounded-xl text-[11px] text-[#92400E] flex items-start space-x-2.5">
                  <AlertCircle className="w-4 h-4 text-[#D97706] flex-shrink-0 mt-0.5" />
                  <span>
                    Per Nepal IRD CBMS Guidelines, issued Tax Invoices cannot be edited or deleted. A Credit Note reverses Output VAT (13%) and posts an offsetting Double-Entry Voucher automatically.
                  </span>
                </div>

                <div>
                  <label className="block font-semibold text-[#374151] mb-1.5">
                    Credit Note Taxable Value (Excl. 13% VAT) *
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min={1}
                    max={Math.abs(creditNoteSource.taxableAmount ?? creditNoteSource.subTotal ?? 0)}
                    value={cnTaxableAmount}
                    onChange={(e) => setCnTaxableAmount(parseFloat(e.target.value) || 0)}
                    className="w-full font-mono font-bold border border-[#E5E7EB] bg-white rounded-xl px-3.5 py-2.5 outline-none focus:border-[#2450e6] focus:ring-2 focus:ring-[#2450e6]/15"
                    required
                  />
                  <div className="mt-2 flex justify-between text-[11px] text-[#6B7280] font-mono bg-white p-2.5 rounded-xl border border-[#E8EBF0]">
                    <span>13% VAT Reversal: {formatAccountingNPR(round2(cnTaxableAmount * 0.13))}</span>
                    <span className="font-bold text-[#DC2626]">
                      Total Credit: {formatAccountingNPR(round2(cnTaxableAmount * 1.13))}
                    </span>
                  </div>
                </div>

                <div>
                  <label className="block font-semibold text-[#374151] mb-1.5">Refund / Adjustment Mode</label>
                  <select
                    value={cnRefundMethod}
                    onChange={(e) => setCnRefundMethod(e.target.value as NepalPaymentMethod)}
                    className="w-full border border-[#E5E7EB] rounded-xl px-3.5 py-2.5 outline-none bg-white"
                  >
                    <option value="Cash">Cash Refund (GL 1010)</option>
                    <option value="Bank Transfer">Bank Transfer Refund (GL 1020)</option>
                    <option value="Fonepay">Fonepay Refund (GL 1030)</option>
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-[#374151] mb-1.5">Reason for Credit Note *</label>
                  <textarea
                    rows={2}
                    value={cnReason}
                    onChange={(e) => setCnReason(e.target.value)}
                    className="w-full border border-[#E5E7EB] bg-white rounded-xl px-3.5 py-2.5 outline-none focus:border-[#2450e6] focus:ring-2 focus:ring-[#2450e6]/15"
                    required
                  />
                </div>
              </div>

              <div className="px-6 py-4 bg-white border-t border-[#ECEEF2] flex justify-end space-x-2.5">
                <button
                  type="button"
                  onClick={() => setCreditNoteSource(null)}
                  className="h-9 px-4 border border-[#E5E7EB] bg-white rounded-xl font-semibold text-[#374151] hover:bg-[#F8F9FB] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="h-9 px-5 bg-[#DC2626] hover:bg-[#B91C1C] text-white rounded-xl font-semibold cursor-pointer"
                >
                  Issue IRD Credit Note
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 3B: IRD CANCEL / VOID BILL MODAL */}
      {cancelTargetInvoice && onCancelInvoice && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/40 backdrop-blur-[2px] p-4"
          onClick={() => setCancelTargetInvoice(null)}
        >
          <div
            className="bg-white rounded-2xl shadow-[0_24px_64px_-16px_rgba(16,24,40,0.18)] max-w-md w-full overflow-hidden border border-[#E8EBF0]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 bg-white border-b border-[#ECEEF2] flex items-center justify-between gap-3">
              <div className="flex items-center space-x-3">
                <div className="w-9 h-9 rounded-xl bg-red-50 border border-red-200 text-red-600 flex items-center justify-center shrink-0">
                  <Ban className="w-4 h-4" />
                </div>
                <div>
                  <h4 className="font-bold text-sm text-[#111827]">Cancel / Void Bill · {cancelTargetInvoice.invoiceNumber}</h4>
                  <p className="text-[11px] text-[#6B7280]">
                    Original bill stays permanently on record (never deleted) &amp; auto-issues a full IRD Credit Note
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setCancelTargetInvoice(null)}
                className="w-8 h-8 rounded-xl border border-[#E5E7EB] text-[#6B7280] flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!cancelReason.trim()) return;
                onCancelInvoice(cancelTargetInvoice, cancelReason.trim(), cancelRefundMethod);
                notify(`Bill ${cancelTargetInvoice.invoiceNumber} marked Voided and reversing IRD Credit Note issued.`);
                setCancelTargetInvoice(null);
              }}
              className="p-5 space-y-4 text-xs"
            >
              <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-[11px] text-amber-900">
                Per Nepal IRD Electronic Invoice Procedure 2082, issued bills cannot be edited or deleted. Cancelling stamps{' '}
                <strong>VOIDED</strong> on <strong>{cancelTargetInvoice.invoiceNumber}</strong>, preserves its sequence number, reverses VAT/GL via a linked Credit Note, and reports to IRD CBMS (<code className="font-mono">/api/billreturn</code>).
              </div>
              <div>
                <label className="block font-semibold text-[#374151] mb-1">Cancellation Reason *</label>
                <textarea
                  rows={2}
                  required
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  className="w-full border border-[#E5E7EB] rounded-xl px-3 py-2 text-[#111827] focus:outline-none focus:border-[#2450e6]"
                />
              </div>
              {(cancelTargetInvoice.paidAmount ?? cancelTargetInvoice.amountPaid ?? 0) > 0 && (
                <div>
                  <label className="block font-semibold text-[#374151] mb-1">Refund Mode (for already paid amount)</label>
                  <select
                    value={cancelRefundMethod}
                    onChange={(e) => setCancelRefundMethod(e.target.value as NepalPaymentMethod)}
                    className="w-full border border-[#E5E7EB] rounded-xl px-3 py-2 bg-white text-[#111827]"
                  >
                    <option value="Cash">Cash Refund</option>
                    <option value="Bank Transfer">Bank Transfer</option>
                    <option value="Fonepay">Fonepay</option>
                  </select>
                </div>
              )}
              <div className="flex justify-end gap-2 pt-2 border-t border-[#ECEEF2]">
                <button
                  type="button"
                  onClick={() => setCancelTargetInvoice(null)}
                  className="h-9 px-4 border border-[#E5E7EB] rounded-xl font-semibold text-[#374151]"
                >
                  Keep Active
                </button>
                <button
                  type="submit"
                  className="h-9 px-4 bg-[#DC2626] hover:bg-[#B91C1C] text-white rounded-xl font-semibold"
                >
                  Confirm Cancel / Void Bill
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 4: PRINTABLE A4 NEPAL IRD TAX INVOICE (WITH INTEGRATED GATE PASS FOOTER) */}
      {livePrintInvoice && (
        <PrintInvoiceModal
          invoice={livePrintInvoice}
          jobCard={jobCards.find(
            (jc) =>
              jc.id === livePrintInvoice.jobCardId ||
              jc.jobCardNumber === livePrintInvoice.jobCardNumber
          )}
          gatePass={gatePasses.find(
            (gp) =>
              gp.invoiceId === livePrintInvoice.id ||
              gp.invoiceNumber === livePrintInvoice.invoiceNumber
          )}
          profile={profile}
          templateConfig={templateConfig}
          onClose={() => setSelectedInvoiceForPrint(null)}
          onRecordPrint={onRecordInvoicePrint}
          onCreateCreditNote={onCreateCreditNote}
        />
      )}

      {/* MODAL: NEW / RESUME PAN BILL OR VAT DRAFT BILL */}
      {isDraftModalOpen && onSaveDraftInvoice && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/40 backdrop-blur-[2px] p-4">
          <div className="bg-white rounded-2xl shadow-xl max-w-lg w-full border border-[#E8EBF0] overflow-hidden">
            <div className="px-5 py-4 border-b border-[#ECEEF2] flex items-center justify-between">
              <div>
                <h4 className="font-bold text-sm text-[#111827]">
                  {editingDraftId ? 'Resume Draft Bill' : 'Create PAN Bill (Non-VAT) or VAT Draft'}
                </h4>
                <p className="text-[11px] text-[#6B7280]">
                  Save as Draft without consuming an IRD sequence number, or issue immediately.
                </p>
              </div>
              <button type="button" onClick={() => setIsDraftModalOpen(false)}>
                <X className="w-4 h-4 text-[#6B7280]" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setDraftForm({ ...draftForm, billCategory: 'VAT' })}
                  className={`py-2 rounded-lg border font-semibold cursor-pointer ${
                    draftForm.billCategory === 'VAT'
                      ? 'bg-[#2450e6] text-white border-[#2450e6]'
                      : 'bg-white text-[#374151] border-[#D0D5DD]'
                  }`}
                >
                  13% VAT Tax Invoice
                </button>
                <button
                  type="button"
                  onClick={() => setDraftForm({ ...draftForm, billCategory: 'PAN' })}
                  className={`py-2 rounded-lg border font-semibold cursor-pointer ${
                    draftForm.billCategory === 'PAN'
                      ? 'bg-[#2450e6] text-white border-[#2450e6]'
                      : 'bg-white text-[#374151] border-[#D0D5DD]'
                  }`}
                >
                  PAN Bill (Non-VAT 0%)
                </button>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-[#374151] mb-1">Customer / Buyer Name *</label>
                  <input
                    value={draftForm.customerName}
                    onChange={(e) => setDraftForm({ ...draftForm, customerName: e.target.value })}
                    placeholder="e.g. Walk-in / Company Name"
                    className="w-full px-3 py-2 border border-[#D0D5DD] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#374151] mb-1">Buyer PAN (Optional)</label>
                  <input
                    value={draftForm.customerPan}
                    onChange={(e) => setDraftForm({ ...draftForm, customerPan: e.target.value })}
                    placeholder="9-digit PAN"
                    className="w-full px-3 py-2 border border-[#D0D5DD] rounded-lg font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-[#374151] mb-1">Item / Service Description *</label>
                <input
                  value={draftForm.description}
                  onChange={(e) => setDraftForm({ ...draftForm, description: e.target.value })}
                  placeholder="e.g. Brake Pad Replacement / General Service"
                  className="w-full px-3 py-2 border border-[#D0D5DD] rounded-lg"
                />
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-[#374151] mb-1">Qty</label>
                  <input
                    type="number"
                    min={1}
                    value={draftForm.quantity}
                    onChange={(e) => setDraftForm({ ...draftForm, quantity: Math.max(1, Number(e.target.value) || 1) })}
                    className="w-full px-3 py-2 border border-[#D0D5DD] rounded-lg tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#374151] mb-1">Unit Rate (Rs)</label>
                  <input
                    type="number"
                    min={0}
                    value={draftForm.unitPrice || ''}
                    onChange={(e) => setDraftForm({ ...draftForm, unitPrice: Math.max(0, Number(e.target.value) || 0) })}
                    className="w-full px-3 py-2 border border-[#D0D5DD] rounded-lg tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#374151] mb-1">Discount (Rs)</label>
                  <input
                    type="number"
                    min={0}
                    value={draftForm.discountAmount || ''}
                    onChange={(e) => setDraftForm({ ...draftForm, discountAmount: Math.max(0, Number(e.target.value) || 0) })}
                    className="w-full px-3 py-2 border border-[#D0D5DD] rounded-lg tabular-nums"
                  />
                </div>
              </div>
              <div className="p-3 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] flex justify-between font-semibold">
                <span>
                  {draftForm.billCategory === 'PAN' ? 'Non-VAT Total (0% VAT)' : 'Total incl. 13% VAT'}
                </span>
                <span className="font-mono text-[#2450e6]">
                  Rs.{' '}
                  {formatAccountingNPR(
                    round2(
                      Math.max(0, draftForm.quantity * draftForm.unitPrice - draftForm.discountAmount) *
                        (draftForm.billCategory === 'VAT' ? 1.13 : 1)
                    )
                  )}
                </span>
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-[#E2E8F0]">
                <button
                  type="button"
                  onClick={() => setIsDraftModalOpen(false)}
                  className="px-3.5 py-2 rounded-lg border border-[#D0D5DD] font-semibold text-[#374151]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!draftForm.customerName.trim() || !draftForm.description.trim() || draftForm.unitPrice <= 0) return;
                    const nowIso = new Date().toISOString();
                    const draft: DraftInvoice = {
                      id: editingDraftId || generateUniqueId('DRF'),
                      draftNumber: `DRF-${String(draftInvoices.length + 1).padStart(4, '0')}`,
                      billCategory: draftForm.billCategory,
                      customerName: draftForm.customerName.trim(),
                      customerPan: draftForm.customerPan.trim() || undefined,
                      customerPhone: draftForm.customerPhone.trim(),
                      items: [
                        {
                          id: generateUniqueId('DI'),
                          description: draftForm.description.trim(),
                          quantity: draftForm.quantity,
                          unitPrice: draftForm.unitPrice,
                        },
                      ],
                      discountType: 'amount',
                      discountValue: draftForm.discountAmount,
                      paymentMethod: draftForm.paymentMethod,
                      notes: draftForm.notes.trim() || undefined,
                      createdBy: currentUserName || 'Billing Desk',
                      createdAt: nowIso,
                      updatedAt: nowIso,
                    };
                    onSaveDraftInvoice(draft);
                    setIsDraftModalOpen(false);
                    setBillingSubTab('drafts');
                    setNotification(`Saved draft ${draft.draftNumber} without consuming an IRD invoice number.`);
                    setTimeout(() => setNotification(null), 4000);
                  }}
                  className="px-4 py-2 rounded-lg border border-[#2450e6] text-[#2450e6] font-semibold hover:bg-blue-50 cursor-pointer"
                >
                  Save Draft
                </button>
                {onIssueDraftInvoice && (
                  <button
                    type="button"
                    onClick={() => {
                      if (!draftForm.customerName.trim() || !draftForm.description.trim() || draftForm.unitPrice <= 0) return;
                      const nowIso = new Date().toISOString();
                      const draft: DraftInvoice = {
                        id: editingDraftId || generateUniqueId('DRF'),
                        draftNumber: `DRF-${String(draftInvoices.length + 1).padStart(4, '0')}`,
                        billCategory: draftForm.billCategory,
                        customerName: draftForm.customerName.trim(),
                        customerPan: draftForm.customerPan.trim() || undefined,
                        customerPhone: draftForm.customerPhone.trim(),
                        items: [
                          {
                            id: generateUniqueId('DI'),
                            description: draftForm.description.trim(),
                            quantity: draftForm.quantity,
                            unitPrice: draftForm.unitPrice,
                          },
                        ],
                        discountType: 'amount',
                        discountValue: draftForm.discountAmount,
                        paymentMethod: draftForm.paymentMethod,
                        notes: draftForm.notes.trim() || undefined,
                        createdBy: currentUserName || 'Billing Desk',
                        createdAt: nowIso,
                        updatedAt: nowIso,
                      };
                      const res = onIssueDraftInvoice(draft);
                      setIsDraftModalOpen(false);
                      setNotification(res.message);
                      setTimeout(() => setNotification(null), 4000);
                    }}
                    className="px-4 py-2 rounded-lg bg-[#2450e6] hover:bg-[#1d42c4] text-white font-semibold cursor-pointer"
                  >
                    Issue Now
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 5: PICK UNBILLED JOB CARD TO GENERATE TAX INVOICE */}
      {isJobCardPickerOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/40 backdrop-blur-[2px] p-4">
          <div className="bg-white rounded-2xl shadow-[0_24px_64px_-16px_rgba(16,24,40,0.18)] max-w-xl w-full border border-[#E8EBF0] overflow-hidden">
            <div className="px-6 py-4 bg-white border-b border-[#ECEEF2] flex items-center justify-between gap-3">
              <div>
                <h4 className="font-bold text-[15px] text-[#111827]">Select Job Card for Tax Invoice</h4>
                <p className="text-xs text-[#6B7280] mt-0.5">
                  Choose an unbilled Job Card to issue an Individual or Company VAT Invoice
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsJobCardPickerOpen(false)}
                className="w-8 h-8 rounded-xl border border-[#E5E7EB] bg-white hover:bg-[#F8F9FB] text-[#6B7280] hover:text-[#111827] flex items-center justify-center transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 max-h-96 overflow-y-auto divide-y divide-[#F1F3F7] bg-[#F8F9FB]">
              {unbilledJobCards.length === 0 ? (
                <div className="py-10 text-center text-xs text-[#6B7280]">
                  All active Job Cards already have an IRD Tax Invoice issued.
                </div>
              ) : (
                unbilledJobCards.map((jc) => (
                  <button
                    key={jc.id}
                    type="button"
                    onClick={() => {
                      setIsJobCardPickerOpen(false);
                      setJobCardToBill(jc);
                    }}
                    className="w-full py-3.5 px-3.5 text-left bg-white hover:bg-[#FAF9FF] flex items-center justify-between transition cursor-pointer rounded-xl mb-1.5 border border-[#E8EBF0]"
                  >
                    <div>
                      <div className="font-mono font-bold text-xs text-[#2450e6]">
                        {jc.jobCardNumber} · {jc.vehicle?.registrationNumber}
                      </div>
                      <div className="text-xs font-semibold text-[#111827] mt-0.5">
                        {jc.customerName} ({jc.vehicle?.brand} {jc.vehicle?.model})
                      </div>
                      <div className="text-[11px] text-[#6B7280]">Status: {jc.status}</div>
                    </div>
                    <span className="h-8 px-3 bg-[#2450e6] text-white rounded-lg text-xs font-semibold inline-flex items-center">
                      Bill Now
                    </span>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL 6: GENERATE TAX INVOICE WITH COMPANY BILLING OPTION */}
      {(() => {
        const prevPaid = jobCardToBill
          ? invoices.find(
              (inv) =>
                !isCreditNoteInvoice(inv) &&
                inv.status === 'Paid' &&
                ((inv.jobCardId && inv.jobCardId === jobCardToBill.id) ||
                  (inv.jobCardNumber && inv.jobCardNumber === jobCardToBill.jobCardNumber))
            )
          : undefined;
        return (
          <GenerateTaxInvoiceModal
            isOpen={Boolean(jobCardToBill)}
            jobCard={jobCardToBill}
            customer={customers.find(
              (c) =>
                jobCardToBill &&
                ((jobCardToBill.customerId && c.id === jobCardToBill.customerId) ||
                  c.name.trim().toLowerCase() === (jobCardToBill.customerName || '').trim().toLowerCase())
            )}
            onlyUnbilledItems={Boolean(prevPaid)}
            previousPaidInvoiceNumber={prevPaid?.invoiceNumber}
            onClose={() => setJobCardToBill(null)}
            onConfirm={(jc, options) => {
              setJobCardToBill(null);
              if (onConvertJobCardToInvoice) {
                onConvertJobCardToInvoice(jc, { ...options, onlyUnbilledItems: Boolean(prevPaid) });
              }
            }}
          />
        );
      })()}
    </div>
  );
};
