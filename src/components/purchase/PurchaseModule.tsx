import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowUpRight,
  Building2,
  CheckCircle2,
  FileSignature,
  FileSpreadsheet,
  FileText,
  Layers,
  Plus,
  Receipt,
  RotateCcw,
  ShieldCheck,
  ShoppingCart,
  Undo2,
  Wallet,
  X,
} from 'lucide-react';
import {
  ExpenseRecord,
  FinancialAccount,
  GLAccount,
  PaymentAllocation,
  PurchaseBillPaymentMethod,
  PurchaseOrder,
  PurchaseReturnRecord,
  SparePart,
  SupplierPaymentRecord,
  SupplierRecord,
  TdsLedgerEntry,
  TdsRateConfig,
  WorkshopProfile,
} from '../../types';
import {
  formatAccountingNPR,
  generateUniqueId,
  isEnteredPurchaseBill,
  round2,
} from '../../utils/accountingEngine';
import {
  computeDocumentOutstanding,
  computePaymentUnallocated,
  computeSupplierSubLedgerBalance,
  derivePaymentStatus,
  getActiveAllocations,
  suggestOldestDueFirstAllocations,
} from '../../utils/allocationEngine';
import { FinancialAccountSelector } from '../common/FinancialAccountSelector';
import {
  evaluatePurchaseBillVatOrdinance,
  STANDARD_PAYMENT_LIMIT_DAYS,
  VAT_ORDINANCE_2083_BS_LABEL,
} from '../../utils/vatOrdinance2083';
import { DEFAULT_NEPAL_TDS_RATES, resolveTdsRate } from '../../utils/taxComplianceEngine';
import { adToBs } from '../../utils/nepaliDate';
import { getNextBsMonthDue25 } from '../../utils/payrollEngine';

export type PurchaseSubTab =
  | 'suppliers'
  | 'purchase_orders'
  | 'purchase_bills'
  | 'purchase_returns'
  | 'supplier_payments'
  | 'expenses'
  | 'supplier_ledger';

const VALID_PURCHASE_TABS: PurchaseSubTab[] = [
  'suppliers',
  'purchase_orders',
  'purchase_bills',
  'purchase_returns',
  'supplier_payments',
  'expenses',
  'supplier_ledger',
];

export interface PurchaseModuleProps {
  profile: WorkshopProfile;
  suppliers: SupplierRecord[];
  purchaseOrders: PurchaseOrder[];
  purchaseReturns: PurchaseReturnRecord[];
  supplierPayments: SupplierPaymentRecord[];
  expenses: ExpenseRecord[];
  financialAccounts: FinancialAccount[];
  paymentAllocations: PaymentAllocation[];
  glAccounts: GLAccount[];
  parts: SparePart[];
  currentUserName: string;
  canViewAccountNumber?: boolean;
  externalSubTab?: string;
  onSubTabChange?: (subTab: string) => void;
  onSaveSupplier: (supplier: SupplierRecord) => void;
  onCreatePurchaseOrder: (po: PurchaseOrder) => void;
  onUpdatePurchaseOrder?: (updatedPO: PurchaseOrder) => void;
  onEnterPurchaseBill?: (bill: PurchaseOrder, linkedStockPoId?: string) => void;
  onReceivePurchaseOrder: (poId: string) => void;
  onAddPurchaseReturn: (ret: PurchaseReturnRecord) => void;
  onRecordSupplierPayment: (
    payment: SupplierPaymentRecord,
    autoAllocateOldest?: boolean
  ) => { success: boolean; error?: string } | void;
  onRecordSupplierRefund: (
    refund: SupplierPaymentRecord
  ) => { success: boolean; error?: string } | void;
  onAddExpense: (expense: ExpenseRecord) => { success: boolean; error?: string } | void;
  onAddGLAccount?: (account: GLAccount) => void;
  onAllocateSupplierPayment: (params: {
    paymentId: string;
    targetDocType: 'purchase_bill' | 'credit_expense';
    targetDocId: string;
    targetDocNumber: string;
    allocatedAmount: number;
  }) => { success: boolean; error?: string } | void;
  onReverseAllocation: (allocationId: string, reason: string) => { success: boolean; error?: string } | void;
  tdsRates?: TdsRateConfig[];
  onAddTdsEntry?: (entry: TdsLedgerEntry) => void;
}

export const PurchaseModule: React.FC<PurchaseModuleProps> = ({
  profile,
  suppliers = [],
  purchaseOrders = [],
  purchaseReturns = [],
  supplierPayments = [],
  expenses = [],
  financialAccounts = [],
  paymentAllocations = [],
  glAccounts = [],
  parts = [],
  currentUserName,
  canViewAccountNumber = false,
  externalSubTab,
  onSubTabChange,
  onSaveSupplier,
  onCreatePurchaseOrder,
  onUpdatePurchaseOrder,
  onEnterPurchaseBill,
  onReceivePurchaseOrder,
  onAddPurchaseReturn,
  onRecordSupplierPayment,
  onRecordSupplierRefund,
  onAddExpense,
  onAddGLAccount,
  onAllocateSupplierPayment,
  onReverseAllocation,
  tdsRates,
  onAddTdsEntry,
}) => {
  const [activeTab, setActiveTab] = useState<PurchaseSubTab>(() =>
    externalSubTab && VALID_PURCHASE_TABS.includes(externalSubTab as PurchaseSubTab)
      ? (externalSubTab as PurchaseSubTab)
      : 'suppliers'
  );

  useEffect(() => {
    if (externalSubTab && VALID_PURCHASE_TABS.includes(externalSubTab as PurchaseSubTab)) {
      setActiveTab(externalSubTab as PurchaseSubTab);
    }
  }, [externalSubTab]);

  const switchTab = (tab: PurchaseSubTab) => {
    setActiveTab(tab);
    onSubTabChange?.(tab);
  };

  const [banner, setBanner] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const activeFinancialAccounts = useMemo(
    () => financialAccounts.filter((a) => a.isActive),
    [financialAccounts]
  );

  const expenseGlOptions = useMemo(() => {
    const filtered = glAccounts.filter((g) => g.category === 'Expense');
    return filtered.length > 0
      ? filtered
      : [
          { accountCode: '6010', accountName: 'Workshop Electricity & Rent', category: 'Expense' as const, subCategory: 'Overheads', currentBalance: 0 },
          { accountCode: '6020', accountName: 'Petty Cash & Workshop Operating Expenses', category: 'Expense' as const, subCategory: 'Overheads', currentBalance: 0 },
        ];
  }, [glAccounts]);

  // Supplier form state
  const [supName, setSupName] = useState('');
  const [supCode, setSupCode] = useState('');
  const [supPan, setSupPan] = useState('');
  const [supPhone, setSupPhone] = useState('');
  const [supAddress, setSupAddress] = useState('');
  const [supTerms, setSupTerms] = useState('30');

  // Operational Stock Purchase Order state (Non-IRD)
  const [poSupplierId, setPoSupplierId] = useState(() => suppliers[0]?.id || '');
  const [poPartId, setPoPartId] = useState(() => parts[0]?.id || '');
  const [poQty, setPoQty] = useState('5');
  const [poUnitCost, setPoUnitCost] = useState('1200');
  const [poReceiveImmediately, setPoReceiveImmediately] = useState(false);

  // IRD-Linked Supplier Purchase Bill Entry state (Purchase Book & 13% ITC)
  const [billLinkedPoId, setBillLinkedPoId] = useState('');
  const [billSupplierId, setBillSupplierId] = useState(() => suppliers[0]?.id || '');
  const [billSupplierPan, setBillSupplierPan] = useState(() => suppliers[0]?.panVatNumber || '');
  const [billNumber, setBillNumber] = useState('');
  const [billInvoiceDate, setBillInvoiceDate] = useState(new Date().toISOString().slice(0, 10));
  const [billTaxableAmount, setBillTaxableAmount] = useState('');
  const [billIsVatInvoice, setBillIsVatInvoice] = useState(true);
  const [billDescription, setBillDescription] = useState('Spares / Workshop Supplies Tax Bill');
  const [billPaidBy, setBillPaidBy] = useState<PurchaseBillPaymentMethod>('Credit (Not Paid)');
  const [billPaidAccountId, setBillPaidAccountId] = useState('');
  const [billPaidReference, setBillPaidReference] = useState('');
  const [billWrittenAgreement, setBillWrittenAgreement] = useState(false);
  const [billAgreedTermDays, setBillAgreedTermDays] = useState('240');
  const [billAgreementDate, setBillAgreementDate] = useState(new Date().toISOString().slice(0, 10));
  const [billAgreementRef, setBillAgreementRef] = useState('');
  const [billTdsCategoryCode, setBillTdsCategoryCode] = useState('');
  const activeTdsRates = useMemo(
    () => (tdsRates && tdsRates.length > 0 ? tdsRates : DEFAULT_NEPAL_TDS_RATES),
    [tdsRates]
  );

  // Inline Written Agreement Modal state for existing Purchase Bills
  const [editingAgreementPo, setEditingAgreementPo] = useState<PurchaseOrder | null>(null);
  const [editHasAgreement, setEditHasAgreement] = useState(true);
  const [editAgreedDays, setEditAgreedDays] = useState('240');
  const [editAgreementDate, setEditAgreementDate] = useState('');
  const [editAgreementRef, setEditAgreementRef] = useState('');
  const [editInvoiceDate, setEditInvoiceDate] = useState('');
  const [editAgreementError, setEditAgreementError] = useState<string | null>(null);

  // Purchase Return state
  const [prPoId, setPrPoId] = useState('');
  const [prReason, setPrReason] = useState('Defective / damaged spares returned');
  const [prSubtotal, setPrSubtotal] = useState('');

  // Supplier Payment / Advance / Refund state
  const [payModeKind, setPayModeKind] = useState<'payment' | 'advance' | 'refund'>('payment');
  const [paySupplierId, setPaySupplierId] = useState(() => suppliers[0]?.id || '');
  const [payAccountId, setPayAccountId] = useState(() => activeFinancialAccounts[0]?.id || '');
  const [payDate, setPayDate] = useState(new Date().toISOString().slice(0, 10));
  const [payAmount, setPayAmount] = useState('');
  const [payRef, setPayRef] = useState('');
  const [payNotes, setPayNotes] = useState('');
  const [autoAllocateOldest, setAutoAllocateOldest] = useState(true);

  // Allocation workspace state
  const [allocPaymentId, setAllocPaymentId] = useState('');
  const [allocTargetId, setAllocTargetId] = useState('');
  const [allocAmount, setAllocAmount] = useState('');

  // Expense form state
  const [expDate, setExpDate] = useState(new Date().toISOString().slice(0, 10));
  const [expDueDate, setExpDueDate] = useState('');
  const [expCategory, setExpCategory] = useState('Utilities & Rent');
  const [expGlCode, setExpGlCode] = useState(() => expenseGlOptions[0]?.accountCode || '6020');
  const [expSupplierId, setExpSupplierId] = useState('');
  const [expDescription, setExpDescription] = useState('');
  const [expPaymentMode, setExpPaymentMode] = useState<'Paid' | 'Credit'>('Paid');
  const [expAccountId, setExpAccountId] = useState(() => activeFinancialAccounts[0]?.id || '');
  const [expSubtotal, setExpSubtotal] = useState('');
  const [expVatRate, setExpVatRate] = useState<'0' | '13'>('13');
  const [expRef, setExpRef] = useState('');
  const [showQuickExpGl, setShowQuickExpGl] = useState(false);
  const [quickExpGlCode, setQuickExpGlCode] = useState('');
  const [quickExpGlName, setQuickExpGlName] = useState('');

  const supplierAllocations = useMemo(
    () => paymentAllocations.filter((a) => a.direction === 'supplier'),
    [paymentAllocations]
  );

  // Received Stock Purchase Orders that do NOT yet have a Supplier Purchase Bill entered (Non-IRD until billed)
  const unbilledReceivedStockPos = useMemo(() => {
    return purchaseOrders.filter((po) => {
      const st = (po.status || '').toLowerCase();
      const isReceived = st === 'received' || st === 'fully received' || st === 'partially received';
      return isReceived && !isEnteredPurchaseBill(po);
    });
  }, [purchaseOrders]);

  // Entered Supplier Purchase Bills (IRD VAT-linked — ONLY these enter the Purchase Book & Input Tax Credit)
  const purchaseBills = useMemo(() => {
    return purchaseOrders
      .filter((po) => isEnteredPurchaseBill(po) && (po.status || '').toLowerCase() !== 'cancelled')
      .map((po) => {
        const outstanding = computeDocumentOutstanding(po.totalAmount, supplierAllocations, po.id);
        const { paymentStatus, isOverdue } = derivePaymentStatus(
          po.totalAmount,
          outstanding,
          po.dueDate || po.expectedDeliveryDate
        );
        const allocated = round2(po.totalAmount - outstanding);
        return { po, allocated, outstanding, paymentStatus, isOverdue };
      });
  }, [purchaseOrders, supplierAllocations]);

  // Credit Expenses with derived outstanding
  const creditExpenses = useMemo(() => {
    return expenses
      .filter((e) => e.paymentMode === 'Credit')
      .map((ex) => {
        const outstanding = computeDocumentOutstanding(ex.totalAmount, supplierAllocations, ex.id);
        const { paymentStatus, isOverdue } = derivePaymentStatus(ex.totalAmount, outstanding, ex.dueDate);
        return { expense: ex, outstanding, paymentStatus, isOverdue };
      });
  }, [expenses, supplierAllocations]);

  // Supplier Ledger & AP Aging summary per supplier
  const supplierLedgerRows = useMemo(() => {
    const today = new Date();
    return suppliers.map((sup) => {
      const supKey = sup.name.trim().toLowerCase();
      const supBills = purchaseBills.filter(
        (b) => b.po.supplierId === sup.id || (b.po.supplierName || '').trim().toLowerCase() === supKey
      );
      const supCreditExp = creditExpenses.filter(
        (ce) => ce.expense.supplierId === sup.id || (ce.expense.supplierName || '').trim().toLowerCase() === supKey
      );
      const supReturns = purchaseReturns.filter(
        (r) => (r.supplierName || '').trim().toLowerCase() === supKey
      );
      const supPays = supplierPayments.filter(
        (p) => !p.isRefund && (p.supplierId === sup.id || p.supplierName.trim().toLowerCase() === supKey)
      );
      const supRefunds = supplierPayments.filter(
        (p) => p.isRefund && (p.supplierId === sup.id || p.supplierName.trim().toLowerCase() === supKey)
      );

      const totalBilled = round2(
        supBills.reduce((s, b) => s + b.po.totalAmount, 0) +
          supCreditExp.reduce((s, c) => s + c.expense.totalAmount, 0)
      );
      const totalDebitNotes = round2(supReturns.reduce((s, r) => s + Math.abs(r.totalAmount || 0), 0));
      const totalPaymentsMade = round2(supPays.reduce((s, p) => s + Math.abs(p.amount || 0), 0));
      const totalRefundsReceived = round2(supRefunds.reduce((s, p) => s + Math.abs(p.amount || 0), 0));
      const bal = computeSupplierSubLedgerBalance({
        totalBilled,
        totalPaymentsMade,
        totalDebitNotes,
        totalRefundsReceived,
      });

      // AP Aging buckets from open bills & credit expenses
      let b0_30 = 0;
      let b31_60 = 0;
      let b61_90 = 0;
      let b90p = 0;
      const pushAge = (dateStr: string, amt: number) => {
        if (amt <= 0.01) return;
        const d = new Date(dateStr || today.toISOString());
        const ageDays = Math.max(0, Math.floor((today.getTime() - d.getTime()) / (1000 * 60 * 60 * 24)));
        if (ageDays <= 30) b0_30 = round2(b0_30 + amt);
        else if (ageDays <= 60) b31_60 = round2(b31_60 + amt);
        else if (ageDays <= 90) b61_90 = round2(b61_90 + amt);
        else b90p = round2(b90p + amt);
      };
      supBills.forEach((b) => pushAge(b.po.date, b.outstanding));
      supCreditExp.forEach((ce) => pushAge(ce.expense.date, ce.outstanding));

      return {
        supplier: sup,
        totalBilled,
        totalDebitNotes,
        totalPaymentsMade,
        totalRefundsReceived,
        ...bal,
        aging: { b0_30, b31_60, b61_90, b90p },
      };
    });
  }, [suppliers, purchaseBills, creditExpenses, purchaseReturns, supplierPayments]);

  const handleAddSupplier = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!supName.trim()) {
      setErrorMsg('Supplier name is required.');
      return;
    }
    const code = (supCode.trim() || `SUP-${String(suppliers.length + 1).padStart(3, '0')}`).toUpperCase();
    onSaveSupplier({
      id: generateUniqueId('SUP'),
      code,
      name: supName.trim(),
      phone: supPhone.trim() || undefined,
      address: supAddress.trim() || undefined,
      panVatNumber: supPan.trim() || undefined,
      paymentTermsDays: parseInt(supTerms, 10) || 30,
      openingBalance: 0,
      isActive: true,
      createdAt: new Date().toISOString(),
    });
    setSupName('');
    setSupCode('');
    setSupPan('');
    setSupPhone('');
    setSupAddress('');
    setBanner(`Supplier "${supName.trim()}" (${code}) saved.`);
  };

  const handleCreatePo = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const sup = suppliers.find((s) => s.id === poSupplierId) || suppliers[0];
    if (!sup) {
      setErrorMsg('Please create at least one supplier first.');
      return;
    }
    const part = parts.find((p) => p.id === poPartId);
    const qty = Math.max(1, parseInt(poQty, 10) || 1);
    const unitCost = round2(parseFloat(poUnitCost) || 0);
    if (unitCost <= 0) {
      setErrorMsg('Unit cost must be greater than zero.');
      return;
    }
    const subtotal = round2(qty * unitCost);
    const vatTotal = round2(subtotal * 0.13);
    const totalAmount = round2(subtotal + vatTotal);
    const today = new Date().toISOString().slice(0, 10);
    const due = new Date(Date.now() + (sup.paymentTermsDays || 30) * 86400000).toISOString().slice(0, 10);
    // Stock Purchase Orders are operational ONLY (isPurchaseBill: false -> NOT IRD-linked).
    const po: PurchaseOrder = {
      id: generateUniqueId('PO'),
      poNumber: `PO-${new Date().getFullYear().toString().slice(-2)}-${String(purchaseOrders.length + 1).padStart(4, '0')}`,
      isPurchaseBill: false,
      date: today,
      dueDate: due,
      supplierId: sup.id,
      supplierName: sup.name,
      supplierContact: sup.phone,
      supplierAddress: sup.address,
      supplierPanVat: sup.panVatNumber,
      paymentTerms: `Net ${sup.paymentTermsDays || 30} Days`,
      status: poReceiveImmediately ? 'Received' : 'Ordered',
      items: [
        {
          partId: part?.id || 'GEN-PART',
          partNumber: part?.partNumber || 'SPARE-001',
          partName: part?.name || 'Spare Parts Supply',
          orderedQuantity: qty,
          receivedQuantity: poReceiveImmediately ? qty : 0,
          unitCost,
          vatRate: 13,
          vatAmount: vatTotal,
          lineTotal: totalAmount,
        },
      ],
      subtotal,
      taxableAmount: subtotal,
      vatTotal,
      totalAmount,
      paidAmount: 0,
      balanceDue: totalAmount,
      paymentStatus: 'Unpaid',
      currencyCode: 'NPR',
      createdAt: new Date().toISOString(),
    };
    onCreatePurchaseOrder(po);
    if (poReceiveImmediately) {
      onReceivePurchaseOrder(po.id);
    }
    setBanner(
      poReceiveImmediately
        ? `Stock PO ${po.poNumber} received into inventory. To claim 13% Input VAT credit, enter the supplier's tax bill in Purchase Bills.`
        : `Stock Purchase Order ${po.poNumber} created for ${sup.name} (operational stock order — not IRD-linked).`
    );
  };

  const prefillBillFromStockPo = (po: PurchaseOrder) => {
    setBillLinkedPoId(po.id);
    const matchedSup =
      suppliers.find((s) => s.id === po.supplierId || s.name === po.supplierName) || suppliers[0];
    if (matchedSup) {
      setBillSupplierId(matchedSup.id);
    }
    setBillSupplierPan(po.supplierPanVat || matchedSup?.panVatNumber || '');
    setBillTaxableAmount(String(round2(po.taxableAmount ?? po.subtotal ?? 0)));
    setBillInvoiceDate((po.date || new Date().toISOString().slice(0, 10)).slice(0, 10));
    setBillDescription(
      po.items?.[0]?.partName
        ? `${po.items[0].partName}${po.items.length > 1 ? ` (+${po.items.length - 1} items)` : ''} · Ref ${po.poNumber}`
        : `Supplier Tax Bill for ${po.poNumber}`
    );
    setBillIsVatInvoice(true);
    switchTab('purchase_bills');
  };

  const handleCreatePurchaseBill = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const linkedPo = billLinkedPoId
      ? purchaseOrders.find((p) => p.id === billLinkedPoId)
      : undefined;
    const sup =
      suppliers.find((s) => s.id === billSupplierId) ||
      (linkedPo
        ? {
            id: linkedPo.supplierId || 'SUP-LINKED',
            name: linkedPo.supplierName,
            phone: linkedPo.supplierContact || '',
            address: linkedPo.supplierAddress || '',
            panVatNumber: linkedPo.supplierPanVat || '',
            paymentTermsDays: 30,
          }
        : suppliers[0]);

    if (!sup) {
      setErrorMsg('Please select or create a supplier first.');
      return;
    }

    const cleanBillNo = billNumber.trim();
    if (!cleanBillNo) {
      setErrorMsg('Enter the Supplier Tax Invoice / Bill Number (required for Nepal IRD Purchase Book).');
      return;
    }

    const cleanPan = (billSupplierPan || sup.panVatNumber || '').trim();
    if (billIsVatInvoice && cleanPan.replace(/\D/g, '').length !== 9) {
      setErrorMsg('A valid 9-digit Supplier PAN/VAT number is required to claim 13% Input VAT credit.');
      return;
    }

    const taxable = round2(parseFloat(billTaxableAmount) || 0);
    if (taxable <= 0) {
      setErrorMsg('Taxable bill amount must be greater than zero.');
      return;
    }

    const invDate = (billInvoiceDate || new Date().toISOString().slice(0, 10)).slice(0, 10);
    const parsedAgreedDays = parseInt(billAgreedTermDays, 10) || 0;
    if (billWrittenAgreement) {
      if (parsedAgreedDays <= STANDARD_PAYMENT_LIMIT_DAYS) {
        setErrorMsg('Written advance payment agreement must specify more than 180 days.');
        return;
      }
      if (!billAgreementDate || billAgreementDate > invDate) {
        setErrorMsg(
          `Written agreement date (${billAgreementDate || 'missing'}) must be on or before the supplier tax invoice date (${invDate}) per Ordinance of ${VAT_ORDINANCE_2083_BS_LABEL}.`
        );
        return;
      }
      if (!billAgreementRef.trim()) {
        setErrorMsg('Enter a written contract / agreement reference number for IRD VAT compliance.');
        return;
      }
    }

    const vatTotal = billIsVatInvoice ? round2(taxable * 0.13) : 0;
    const totalAmount = round2(taxable + vatTotal);
    const effectiveTermsDays = billWrittenAgreement ? parsedAgreedDays : sup.paymentTermsDays || 30;
    const dueDate = new Date(new Date(invDate).getTime() + effectiveTermsDays * 86400000)
      .toISOString()
      .slice(0, 10);

    const isPaidNow = billPaidBy !== 'Credit (Not Paid)';
    const resolvedPaidAccount = isPaidNow
      ? activeFinancialAccounts.find((a) => a.id === billPaidAccountId) ||
        activeFinancialAccounts.find((a) =>
          billPaidBy === 'Cash'
            ? a.accountType === 'cash'
            : billPaidBy === 'eSewa' || billPaidBy === 'Khalti' || billPaidBy === 'connectIPS'
              ? a.glAccountCode === '1040' || a.glAccountCode === '1030' || a.accountType === 'bank'
              : a.accountType === 'bank'
        ) ||
        activeFinancialAccounts[0]
      : undefined;

    const newBill: PurchaseOrder = {
      ...(linkedPo || {}),
      id: linkedPo ? linkedPo.id : generateUniqueId('PB'),
      poNumber: linkedPo
        ? linkedPo.poNumber
        : `PB-${new Date().getFullYear().toString().slice(-2)}-${String(purchaseBills.length + 1).padStart(4, '0')}`,
      billNumber: cleanBillNo,
      isPurchaseBill: true,
      isVatBill: billIsVatInvoice,
      linkedPoId: linkedPo?.id,
      linkedPoNumber: linkedPo?.poNumber,
      paidByMethod: billPaidBy,
      paidByFinancialAccountId: resolvedPaidAccount?.id,
      paidByReference: isPaidNow && billPaidReference.trim() ? billPaidReference.trim() : undefined,
      date: invDate,
      supplierInvoiceDate: invDate,
      dueDate,
      supplierId: sup.id,
      supplierName: sup.name,
      supplierContact: sup.phone,
      supplierAddress: sup.address,
      supplierPanVat: cleanPan,
      paymentTerms: isPaidNow
        ? `Paid via ${billPaidBy}`
        : billWrittenAgreement
          ? `Written Agreement (${parsedAgreedDays} Days)`
          : `Net ${sup.paymentTermsDays || 30} Days`,
      writtenPaymentAgreement: !isPaidNow && billWrittenAgreement ? true : undefined,
      agreedPaymentTermDays: !isPaidNow && billWrittenAgreement ? parsedAgreedDays : undefined,
      agreementDate: !isPaidNow && billWrittenAgreement ? billAgreementDate : undefined,
      agreementReference: !isPaidNow && billWrittenAgreement ? billAgreementRef.trim() : undefined,
      status: 'Received',
      items:
        linkedPo?.items && linkedPo.items.length > 0
          ? linkedPo.items
          : [
              {
                partId: 'DIRECT-BILL',
                partNumber: cleanBillNo,
                partName: billDescription.trim() || 'Supplier Tax Bill',
                orderedQuantity: 1,
                receivedQuantity: 1,
                unitCost: taxable,
                vatRate: billIsVatInvoice ? 13 : 0,
                vatAmount: vatTotal,
                lineTotal: totalAmount,
              },
            ],
      subtotal: taxable,
      taxableAmount: taxable,
      vatTotal,
      totalAmount,
      paidAmount: isPaidNow ? totalAmount : (linkedPo?.paidAmount || 0),
      balanceDue: isPaidNow ? 0 : (linkedPo ? round2(Math.max(0, totalAmount - (linkedPo.paidAmount || 0))) : totalAmount),
      paymentStatus: isPaidNow ? 'Paid' : (linkedPo?.paymentStatus || 'Unpaid'),
      currencyCode: 'NPR',
      purchaseBillEnteredAt: new Date().toISOString(),
      purchaseBillEnteredBy: currentUserName,
      createdAt: linkedPo?.createdAt || new Date().toISOString(),
    };

    if (onEnterPurchaseBill) {
      onEnterPurchaseBill(newBill, linkedPo?.id);
    } else if (linkedPo && onUpdatePurchaseOrder) {
      onUpdatePurchaseOrder(newBill);
    } else {
      onCreatePurchaseOrder(newBill);
    }

    let tdsNote = '';
    if (billTdsCategoryCode && onAddTdsEntry) {
      const resolvedTds = resolveTdsRate(billTdsCategoryCode, billIsVatInvoice, activeTdsRates);
      const tdsAmt = round2((taxable * resolvedTds.ratePct) / 100);
      if (tdsAmt > 0 && resolvedTds.config) {
        const bsDateStr = adToBs(invDate).formatted;
        const bsMonthKey = bsDateStr.slice(0, 7);
        const dueDateBs = getNextBsMonthDue25(bsMonthKey);
        onAddTdsEntry({
          id: generateUniqueId('TDS'),
          entryNumber: `TDS-${bsMonthKey.replace('-', '')}-${Date.now().toString().slice(-4)}`,
          dateAd: invDate,
          dateBs: bsDateStr,
          bsMonthKey,
          fiscalYear: profile.fiscalYear || '2083/084',
          sourceType: 'Purchase Bill',
          sourceRefNumber: cleanBillNo,
          partyName: sup.name,
          partyPan: cleanPan || undefined,
          partyVatRegistered: billIsVatInvoice,
          tdsCategoryCode: resolvedTds.config.code,
          tdsCategoryLabel: resolvedTds.config.label,
          revenueCode: resolvedTds.config.revenueCode,
          grossPaymentAmount: taxable,
          tdsRatePct: resolvedTds.ratePct,
          tdsAmount: tdsAmt,
          netPaidToParty: round2(totalAmount - tdsAmt),
          dueDateBs,
          status: 'Pending Deposit',
          createdAt: new Date().toISOString(),
          createdBy: currentUserName,
        });
        tdsNote = ` • TDS (${resolvedTds.ratePct}%): ${formatAccountingNPR(tdsAmt)} logged to TDS Ledger`;
      }
    }

    setBillLinkedPoId('');
    setBillNumber('');
    setBillTaxableAmount('');
    setBillPaidBy('Credit (Not Paid)');
    setBillPaidAccountId('');
    setBillPaidReference('');
    setBillWrittenAgreement(false);
    setBillAgreementRef('');
    setBillTdsCategoryCode('');
    setBanner(
      billIsVatInvoice
        ? `Supplier Tax Bill ${cleanBillNo} posted to IRD Purchase Book (${billPaidBy}) • 13% Input VAT: ${formatAccountingNPR(vatTotal)}${tdsNote}.`
        : `Supplier Non-VAT Bill ${cleanBillNo} posted (${billPaidBy}) • No Input VAT claimed${tdsNote}.`
    );
  };

  const openBillAgreementEditor = (po: PurchaseOrder) => {
    const invDt = (po.supplierInvoiceDate || po.date || new Date().toISOString().slice(0, 10)).slice(0, 10);
    setEditingAgreementPo(po);
    setEditInvoiceDate(invDt);
    setEditHasAgreement(Boolean(po.writtenPaymentAgreement));
    setEditAgreedDays(String(po.agreedPaymentTermDays || 240));
    setEditAgreementDate((po.agreementDate || invDt).slice(0, 10));
    setEditAgreementRef(po.agreementReference || '');
    setEditAgreementError(null);
  };

  const handleSaveBillAgreement = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingAgreementPo || !onUpdatePurchaseOrder) return;
    setEditAgreementError(null);
    const invDt = (editInvoiceDate || editingAgreementPo.date).slice(0, 10);
    const days = parseInt(editAgreedDays, 10) || 0;
    if (editHasAgreement) {
      if (days <= STANDARD_PAYMENT_LIMIT_DAYS) {
        setEditAgreementError('Agreed payment term must exceed 180 days.');
        return;
      }
      if (!editAgreementDate || editAgreementDate > invDt) {
        setEditAgreementError(
          `Agreement date (${editAgreementDate || 'missing'}) must be on or before the tax invoice date (${invDt}).`
        );
        return;
      }
      if (!editAgreementRef.trim()) {
        setEditAgreementError('Enter the written agreement / contract reference number.');
        return;
      }
    }
    onUpdatePurchaseOrder({
      ...editingAgreementPo,
      supplierInvoiceDate: invDt,
      writtenPaymentAgreement: editHasAgreement,
      agreedPaymentTermDays: editHasAgreement ? days : undefined,
      agreementDate: editHasAgreement ? editAgreementDate : undefined,
      agreementReference: editHasAgreement ? editAgreementRef.trim() : undefined,
    });
    setEditingAgreementPo(null);
    setBanner(
      editHasAgreement
        ? `Updated written advance agreement (${days} days) on ${editingAgreementPo.poNumber}.`
        : `Cleared written agreement exception on ${editingAgreementPo.poNumber}; standard 180-day limit applies.`
    );
  };

  const handleCreatePurchaseReturn = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const po = purchaseOrders.find((p) => p.id === prPoId);
    if (!po) {
      setErrorMsg('Select an entered Supplier Purchase Bill to create a Purchase Return / Debit Note.');
      return;
    }
    const subtotal = round2(parseFloat(prSubtotal) || 0);
    if (subtotal <= 0) {
      setErrorMsg('Return subtotal must be greater than zero.');
      return;
    }
    const vatAmount = round2(subtotal * 0.13);
    const totalAmount = round2(subtotal + vatAmount);
    const num = `DN-${String(purchaseReturns.length + 1).padStart(4, '0')}`;
    const ret: PurchaseReturnRecord = {
      id: generateUniqueId('PRDN'),
      debitNoteNumber: num,
      originalPoNumber: po.billNumber || po.poNumber,
      supplierName: po.supplierName,
      supplierPanVat: po.supplierPanVat,
      date: new Date().toISOString().slice(0, 10),
      reason: prReason.trim() || 'Supplier return',
      subtotal,
      vatRate: 13,
      vatAmount,
      totalAmount,
      deductStock: true,
      items: [],
      status: 'Completed',
      recordedBy: currentUserName,
      createdAt: new Date().toISOString(),
    };
    onAddPurchaseReturn(ret);
    setPrSubtotal('');
    setBanner(`Supplier Debit Note ${num} (${formatAccountingNPR(totalAmount)}) posted: Dr AP (2010) / Cr Inventory (1200) + VAT Input (1250).`);
  };

  const handlePostSupplierPayment = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setBanner(null);
    const sup = suppliers.find((s) => s.id === paySupplierId) || suppliers[0];
    if (!sup) {
      setErrorMsg('Select a supplier.');
      return;
    }
    const acc = activeFinancialAccounts.find((a) => a.id === payAccountId);
    if (!acc) {
      setErrorMsg('Select an active Cash or Bank account.');
      return;
    }
    const amt = round2(parseFloat(payAmount) || 0);
    if (amt <= 0) {
      setErrorMsg('Amount must be greater than zero.');
      return;
    }
    const rec: SupplierPaymentRecord = {
      id: generateUniqueId(payModeKind === 'refund' ? 'SREF' : 'SPAY'),
      paymentNumber: `${payModeKind === 'refund' ? 'SREF' : 'SPAY'}-${String(supplierPayments.length + 1).padStart(5, '0')}`,
      supplierId: sup.id,
      supplierName: sup.name,
      date: payDate,
      amount: amt,
      paymentMethod: acc.accountType === 'cash' ? 'Cash' : 'Bank',
      financialAccountId: acc.id,
      isAdvance: payModeKind === 'advance',
      isRefund: payModeKind === 'refund',
      currencyCode: acc.currencyCode || 'NPR',
      referenceNumber: payRef.trim() || undefined,
      notes: payNotes.trim() || undefined,
      recordedBy: currentUserName,
      createdAt: new Date().toISOString(),
    };
    const res =
      payModeKind === 'refund'
        ? onRecordSupplierRefund(rec)
        : onRecordSupplierPayment(rec, payModeKind === 'payment' && autoAllocateOldest);
    if (res && typeof res === 'object' && 'success' in res && !res.success) {
      setErrorMsg(res.error || 'Could not record supplier payment.');
      return;
    }
    setPayAmount('');
    setPayRef('');
    setPayNotes('');
    setBanner(
      payModeKind === 'refund'
        ? `Supplier refund ${rec.paymentNumber} (${formatAccountingNPR(amt)}) posted: Dr ${acc.displayName} / Cr AP (2010).`
        : `Supplier ${payModeKind === 'advance' ? 'advance' : 'payment'} ${rec.paymentNumber} (${formatAccountingNPR(amt)}) posted: Dr AP (2010) / Cr ${acc.displayName}.`
    );
  };

  const handleManualAllocate = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setBanner(null);
    const payment = supplierPayments.find((p) => p.id === allocPaymentId);
    if (!payment) {
      setErrorMsg('Select a supplier payment or advance with unallocated balance.');
      return;
    }
    const billMatch = purchaseBills.find((b) => b.po.id === allocTargetId);
    const expMatch = creditExpenses.find((c) => c.expense.id === allocTargetId);
    if (!billMatch && !expMatch) {
      setErrorMsg('Select an open Purchase Bill or Credit Expense.');
      return;
    }
    const amt = round2(parseFloat(allocAmount) || 0);
    if (amt <= 0) {
      setErrorMsg('Allocation amount must be greater than zero.');
      return;
    }
    const res = onAllocateSupplierPayment({
      paymentId: payment.id,
      targetDocType: billMatch ? 'purchase_bill' : 'credit_expense',
      targetDocId: billMatch ? billMatch.po.id : expMatch!.expense.id,
      targetDocNumber: billMatch ? billMatch.po.poNumber : expMatch!.expense.expenseNumber,
      allocatedAmount: amt,
    });
    if (res && typeof res === 'object' && 'success' in res && !res.success) {
      setErrorMsg(res.error || 'Allocation failed.');
      return;
    }
    setAllocAmount('');
    setBanner(
      `Allocated ${formatAccountingNPR(amt)} from ${payment.paymentNumber} to ${
        billMatch ? billMatch.po.poNumber : expMatch!.expense.expenseNumber
      }. Sub-ledger matched with zero duplicate GL postings.`
    );
  };

  const handleAutoSuggestAllocate = (payment: SupplierPaymentRecord) => {
    setErrorMsg(null);
    const unallocated = computePaymentUnallocated(payment.amount, supplierAllocations, payment.id);
    if (unallocated <= 0.01) {
      setErrorMsg('This payment is already fully allocated.');
      return;
    }
    const supKey = payment.supplierName.trim().toLowerCase();
    const candidates = [
      ...purchaseBills
        .filter(
          (b) =>
            b.outstanding > 0.01 &&
            (b.po.supplierId === payment.supplierId || b.po.supplierName.trim().toLowerCase() === supKey)
        )
        .map((b) => ({
          targetDocId: b.po.id,
          targetDocNumber: b.po.poNumber,
          targetDocType: 'purchase_bill' as const,
          dueDate: b.po.dueDate || b.po.date,
          outstandingAmount: b.outstanding,
        })),
      ...creditExpenses
        .filter(
          (c) =>
            c.outstanding > 0.01 &&
            (c.expense.supplierId === payment.supplierId ||
              (c.expense.supplierName || '').trim().toLowerCase() === supKey)
        )
        .map((c) => ({
          targetDocId: c.expense.id,
          targetDocNumber: c.expense.expenseNumber,
          targetDocType: 'credit_expense' as const,
          dueDate: c.expense.dueDate || c.expense.date,
          outstandingAmount: c.outstanding,
        })),
    ];
    const suggestions = suggestOldestDueFirstAllocations(unallocated, candidates);
    if (suggestions.length === 0) {
      setErrorMsg(`No open bills or credit expenses found for ${payment.supplierName}.`);
      return;
    }
    let appliedCount = 0;
    for (const s of suggestions) {
      const res = onAllocateSupplierPayment({
        paymentId: payment.id,
        targetDocType: s.targetDocType as 'purchase_bill' | 'credit_expense',
        targetDocId: s.targetDocId,
        targetDocNumber: s.targetDocNumber,
        allocatedAmount: s.suggestedAmount,
      });
      if (!res || res.success) appliedCount += 1;
    }
    setBanner(`Auto-allocated ${payment.paymentNumber} across ${appliedCount} oldest-due document(s). Zero duplicate GL entries.`);
  };

  const handleCreateExpense = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setBanner(null);
    if (!expDescription.trim()) {
      setErrorMsg('Expense description is required.');
      return;
    }
    const subtotal = round2(parseFloat(expSubtotal) || 0);
    if (subtotal <= 0) {
      setErrorMsg('Subtotal must be greater than zero.');
      return;
    }
    if (expPaymentMode === 'Paid' && !activeFinancialAccounts.some((a) => a.id === expAccountId)) {
      setErrorMsg('Select an active Cash or Bank account for a Paid expense.');
      return;
    }
    const vatRateNum = expVatRate === '13' ? 13 : 0;
    const vatAmount = round2((subtotal * vatRateNum) / 100);
    const totalAmount = round2(subtotal + vatAmount);
    const gl = expenseGlOptions.find((g) => g.accountCode === expGlCode) || expenseGlOptions[0];
    const sup = suppliers.find((s) => s.id === expSupplierId);
    const exp: ExpenseRecord = {
      id: generateUniqueId('EXP'),
      expenseNumber: `EXP-${String(expenses.length + 1).padStart(5, '0')}`,
      date: expDate,
      dueDate: expPaymentMode === 'Credit' ? expDueDate || expDate : undefined,
      category: expCategory,
      expenseGlCode: gl.accountCode,
      expenseGlName: gl.accountName,
      supplierId: sup?.id,
      supplierName: sup?.name || undefined,
      description: expDescription.trim(),
      paymentMode: expPaymentMode,
      financialAccountId: expPaymentMode === 'Paid' ? expAccountId : undefined,
      subtotal,
      vatRate: vatRateNum,
      vatAmount,
      totalAmount,
      paidAmount: expPaymentMode === 'Paid' ? totalAmount : 0,
      balanceDue: expPaymentMode === 'Paid' ? 0 : totalAmount,
      paymentStatus: expPaymentMode === 'Paid' ? 'Paid' : 'Unpaid',
      currencyCode: 'NPR',
      referenceNumber: expRef.trim() || undefined,
      createdBy: currentUserName,
      createdAt: new Date().toISOString(),
    };
    const res = onAddExpense(exp);
    if (res && typeof res === 'object' && 'success' in res && !res.success) {
      setErrorMsg(res.error || 'Could not record expense.');
      return;
    }
    setExpDescription('');
    setExpSubtotal('');
    setExpRef('');
    setBanner(
      expPaymentMode === 'Paid'
        ? `Paid Expense ${exp.expenseNumber} (${formatAccountingNPR(totalAmount)}) posted to GL ${gl.accountCode} and Cash/Bank.`
        : `Credit Expense ${exp.expenseNumber} (${formatAccountingNPR(totalAmount)}) posted to GL ${gl.accountCode} & Accounts Payable (2010).`
    );
  };

  const selectedAllocPayment = supplierPayments.find((p) => p.id === allocPaymentId);
  const matchingOpenTargets = useMemo(() => {
    if (!selectedAllocPayment) return [];
    const supKey = selectedAllocPayment.supplierName.trim().toLowerCase();
    return [
      ...purchaseBills
        .filter(
          (b) =>
            b.outstanding > 0.01 &&
            (b.po.supplierId === selectedAllocPayment.supplierId ||
              b.po.supplierName.trim().toLowerCase() === supKey)
        )
        .map((b) => ({
          id: b.po.id,
          label: `${b.po.poNumber} (Bill) · Due ${formatAccountingNPR(b.outstanding)}`,
          outstanding: b.outstanding,
        })),
      ...creditExpenses
        .filter(
          (c) =>
            c.outstanding > 0.01 &&
            (c.expense.supplierId === selectedAllocPayment.supplierId ||
              (c.expense.supplierName || '').trim().toLowerCase() === supKey)
        )
        .map((c) => ({
          id: c.expense.id,
          label: `${c.expense.expenseNumber} (Credit Expense) · Due ${formatAccountingNPR(c.outstanding)}`,
          outstanding: c.outstanding,
        })),
    ];
  }, [selectedAllocPayment, purchaseBills, creditExpenses]);

  const totalPayableOutstanding = useMemo(
    () =>
      round2(
        purchaseBills.reduce((s, b) => s + b.outstanding, 0) +
          creditExpenses.reduce((s, c) => s + c.outstanding, 0)
      ),
    [purchaseBills, creditExpenses]
  );

  const tabs: Array<{ id: PurchaseSubTab; label: string; icon: React.FC<{ className?: string }> }> = [
    { id: 'suppliers', label: 'Suppliers', icon: Building2 },
    { id: 'purchase_orders', label: 'Purchase Orders', icon: ShoppingCart },
    { id: 'purchase_bills', label: 'Purchase Bills', icon: FileText },
    { id: 'purchase_returns', label: 'Returns / Debit Notes', icon: RotateCcw },
    { id: 'supplier_payments', label: 'Supplier Payments', icon: Wallet },
    { id: 'expenses', label: 'Expenses', icon: Receipt },
    { id: 'supplier_ledger', label: 'Supplier Ledger & AP Aging', icon: FileSpreadsheet },
  ];

  const activeTabLabel = tabs.find((t) => t.id === activeTab)?.label || 'Purchase';

  return (
    <div className="space-y-4">
      {/* Compact Sub-Tab Header (Sub-tab navigation lives on the left sidebar) */}
      <div className="bg-white px-4 py-3 rounded-xl border border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-bold text-slate-900 tracking-tight">
          {activeTabLabel}
        </h2>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div className="px-2.5 py-1 rounded-lg bg-slate-50 border border-slate-200 flex items-center gap-1.5">
            <span className="text-[10px] font-semibold uppercase text-slate-500">Suppliers</span>
            <span className="font-bold text-slate-900 font-mono tabular-nums">{suppliers.length}</span>
          </div>
          <div className="px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-200 flex items-center gap-1.5">
            <span className="text-[10px] font-semibold uppercase text-amber-800">Open AP</span>
            <span className="font-bold text-amber-900 font-mono tabular-nums">{formatAccountingNPR(totalPayableOutstanding)}</span>
          </div>
        </div>
      </div>

      {banner && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 px-4 py-2.5 rounded-xl text-xs font-medium flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{banner}</span>
        </div>
      )}
      {errorMsg && (
        <div className="bg-rose-50 border border-rose-200 text-rose-800 px-4 py-2.5 rounded-xl text-xs font-medium flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* 1. SUPPLIERS */}
      {activeTab === 'suppliers' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <form onSubmit={handleAddSupplier} className="bg-white border border-slate-200 rounded-xl p-5 space-y-3 shadow-sm">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Plus className="w-4 h-4 text-[#2450e6]" /> Add Supplier / Vendor
            </h3>
            <input
              type="text"
              required
              placeholder="Supplier Legal Name *"
              value={supName}
              onChange={(e) => setSupName(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                placeholder="Code (e.g. SUP-004)"
                value={supCode}
                onChange={(e) => setSupCode(e.target.value)}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg uppercase"
              />
              <input
                type="text"
                placeholder="PAN / VAT # (9 digits)"
                value={supPan}
                onChange={(e) => setSupPan(e.target.value)}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                placeholder="Contact Phone"
                value={supPhone}
                onChange={(e) => setSupPhone(e.target.value)}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <input
                type="number"
                min="0"
                placeholder="Credit Days (30)"
                value={supTerms}
                onChange={(e) => setSupTerms(e.target.value)}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <input
              type="text"
              placeholder="Address"
              value={supAddress}
              onChange={(e) => setSupAddress(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
            />
            <button type="submit" className="w-full py-2 bg-[#2450e6] hover:bg-blue-700 text-white text-xs font-semibold rounded-lg">
              Save Supplier Record
            </button>
          </form>

          <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm">
            <div className="p-4 border-b border-slate-200">
              <h3 className="text-sm font-bold text-slate-900">Supplier Master Register ({suppliers.length})</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-2.5">Code</th>
                    <th className="px-4 py-2.5">Supplier Name</th>
                    <th className="px-4 py-2.5">PAN / VAT</th>
                    <th className="px-4 py-2.5">Contact</th>
                    <th className="px-4 py-2.5 text-right">Net Payable / Advance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {supplierLedgerRows.map((row) => (
                    <tr key={row.supplier.id}>
                      <td className="px-4 py-2.5 font-mono font-semibold text-[#2450e6]">{row.supplier.code}</td>
                      <td className="px-4 py-2.5 font-semibold text-slate-900">{row.supplier.name}</td>
                      <td className="px-4 py-2.5 font-mono text-slate-600">{row.supplier.panVatNumber || '—'}</td>
                      <td className="px-4 py-2.5 text-slate-600">{row.supplier.phone || row.supplier.address || '—'}</td>
                      <td className="px-4 py-2.5 text-right font-mono font-bold">
                        {row.payableDue > 0 ? (
                          <span className="text-rose-700">Payable {formatAccountingNPR(row.payableDue)}</span>
                        ) : row.advanceCredit > 0 ? (
                          <span className="text-emerald-700">Advance {formatAccountingNPR(row.advanceCredit)}</span>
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
        </div>
      )}

      {/* 2. PURCHASE ORDERS (OPERATIONAL STOCK PROCUREMENT — NOT IRD-LINKED) */}
      {activeTab === 'purchase_orders' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <form onSubmit={handleCreatePo} className="bg-white border border-slate-200 rounded-xl p-5 space-y-3 shadow-sm">
            <div>
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Plus className="w-4 h-4 text-[#2450e6]" /> Create Stock Purchase Order
              </h3>
              <p className="text-[11px] text-slate-500 mt-1">
                Operational stock procurement only (not IRD-linked). To claim 13% Input VAT, enter the supplier&apos;s tax bill in <strong>Purchase Bills</strong>.
              </p>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Supplier</label>
              <select
                value={poSupplierId}
                onChange={(e) => setPoSupplierId(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              >
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.code})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Spare Part / Item</label>
              <select
                value={poPartId}
                onChange={(e) => setPoPartId(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              >
                {parts.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.partNumber} — {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Quantity</label>
                <input
                  type="number"
                  min="1"
                  value={poQty}
                  onChange={(e) => setPoQty(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Estimated Unit Cost (NPR)</label>
                <input
                  type="number"
                  min="1"
                  step="0.01"
                  value={poUnitCost}
                  onChange={(e) => setPoUnitCost(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={poReceiveImmediately}
                onChange={(e) => setPoReceiveImmediately(e.target.checked)}
                className="accent-[#2450e6]"
              />
              <span>Mark stock received immediately (updates inventory stock only)</span>
            </label>
            <button type="submit" className="w-full py-2 bg-[#2450e6] hover:bg-[#1d42c4] text-white text-xs font-semibold rounded-lg">
              Create Stock Purchase Order
            </button>
          </form>

          <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm">
            <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Stock Purchase Orders ({purchaseOrders.length})</h3>
                <p className="text-[11px] text-slate-500">
                  Non-IRD operational procurement log &middot; Receive stock here, then enter Supplier Tax Bills under Purchase Bills.
                </p>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-2.5">PO #</th>
                    <th className="px-4 py-2.5">Date</th>
                    <th className="px-4 py-2.5">Supplier</th>
                    <th className="px-4 py-2.5">Stock Status</th>
                    <th className="px-4 py-2.5 text-right">Est. Total</th>
                    <th className="px-4 py-2.5 text-right">Next Step</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {purchaseOrders.map((po) => {
                    const isReceived = (po.status || '').toLowerCase().includes('received');
                    const isBilled = isEnteredPurchaseBill(po);
                    return (
                      <tr key={po.id}>
                        <td className="px-4 py-2.5 font-mono font-semibold text-slate-900">{po.poNumber}</td>
                        <td className="px-4 py-2.5 font-mono text-slate-600">{po.date}</td>
                        <td className="px-4 py-2.5 font-medium text-slate-900">{po.supplierName}</td>
                        <td className="px-4 py-2.5">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                              isReceived ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'
                            }`}
                          >
                            {po.status}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono font-bold tabular-nums">{formatAccountingNPR(po.totalAmount)}</td>
                        <td className="px-4 py-2.5 text-right whitespace-nowrap">
                          {!isReceived ? (
                            <button
                              type="button"
                              onClick={() => {
                                onReceivePurchaseOrder(po.id);
                                setBanner(`Stock received for ${po.poNumber}. Enter the supplier's tax bill in Purchase Bills to claim 13% Input VAT.`);
                              }}
                              className="px-2.5 py-1 bg-[#2450e6] hover:bg-[#1d42c4] text-white rounded text-[11px] font-semibold"
                            >
                              Receive Stock
                            </button>
                          ) : isBilled ? (
                            <span className="text-[11px] text-emerald-700 font-mono font-semibold">
                              Billed: {po.billNumber}
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => prefillBillFromStockPo(po)}
                              className="px-2.5 py-1 bg-[#EEF2FF] hover:bg-blue-100 text-[#2450e6] border border-[#C7D2FE] rounded text-[11px] font-semibold"
                            >
                              Enter Supplier Bill &rarr;
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 3. PURCHASE BILLS (IRD VAT-LINKED SUPPLIER TAX BILLS & AP SUB-LEDGER) */}
      {activeTab === 'purchase_bills' && (
        <div className="space-y-5">
          {unbilledReceivedStockPos.length > 0 && (
            <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h4 className="text-xs font-bold text-amber-900">
                  {unbilledReceivedStockPos.length} Received Stock PO(s) Awaiting Supplier Tax Bill Entry
                </h4>
                <p className="text-[11px] text-amber-800 mt-0.5">
                  Stock Purchase Orders do not automatically enter the IRD Purchase Book. Enter the supplier&apos;s tax bill below so the 13% VAT paid counts as Input Tax Credit.
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {unbilledReceivedStockPos.slice(0, 4).map((po) => (
                  <button
                    key={po.id}
                    type="button"
                    onClick={() => prefillBillFromStockPo(po)}
                    className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-amber-100 border border-amber-300 text-amber-950 text-[11px] font-semibold font-mono"
                  >
                    + Bill {po.poNumber}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            {/* Enter Supplier Purchase Bill Form (IRD VAT-Linked) */}
            <form onSubmit={handleCreatePurchaseBill} className="bg-white border border-slate-200 rounded-xl p-5 space-y-3 shadow-sm">
              <div>
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <FileText className="w-4 h-4 text-[#2450e6]" /> Enter Supplier Purchase Bill
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  IRD VAT-linked &middot; Posts directly to the Statutory Purchase Book &amp; GL 1250 Input Tax Credit.
                </p>
              </div>

              {unbilledReceivedStockPos.length > 0 && (
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Link to Received Stock PO (Optional)
                  </label>
                  <select
                    value={billLinkedPoId}
                    onChange={(e) => {
                      const id = e.target.value;
                      setBillLinkedPoId(id);
                      const po = unbilledReceivedStockPos.find((p) => p.id === id);
                      if (po) prefillBillFromStockPo(po);
                    }}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-slate-50"
                  >
                    <option value="">-- Direct Supplier Tax Bill (No Stock PO) --</option>
                    {unbilledReceivedStockPos.map((po) => (
                      <option key={po.id} value={po.id}>
                        {po.poNumber} &middot; {po.supplierName} ({formatAccountingNPR(po.taxableAmount ?? po.subtotal)})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Supplier</label>
                <select
                  value={billSupplierId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setBillSupplierId(id);
                    const s = suppliers.find((x) => x.id === id);
                    if (s?.panVatNumber) setBillSupplierPan(s.panVatNumber);
                  }}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                >
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.panVatNumber || s.code})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Supplier Tax Bill # *</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g., SUP-TAX-83-0412"
                    value={billNumber}
                    onChange={(e) => setBillNumber(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Supplier PAN / VAT *</label>
                  <input
                    type="text"
                    placeholder="9-digit PAN"
                    value={billSupplierPan}
                    onChange={(e) => setBillSupplierPan(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Tax Invoice Date *</label>
                  <input
                    type="date"
                    required
                    value={billInvoiceDate}
                    onChange={(e) => setBillInvoiceDate(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Taxable Amount (NPR) *</label>
                  <input
                    type="number"
                    min="1"
                    step="0.01"
                    required
                    placeholder="0.00"
                    value={billTaxableAmount}
                    onChange={(e) => setBillTaxableAmount(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono"
                  />
                </div>
              </div>

              <input
                type="text"
                placeholder="Bill Particulars / Description"
                value={billDescription}
                onChange={(e) => setBillDescription(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />

              {/* Paid By Payment Mode Selector */}
              <div className="space-y-2 pt-0.5">
                <label className="block text-[11px] font-semibold text-slate-700">Paid by</label>
                <select
                  value={billPaidBy}
                  onChange={(e) => setBillPaidBy(e.target.value as PurchaseBillPaymentMethod)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white font-medium text-slate-900"
                >
                  <option value="Credit (Not Paid)">Credit (Not Paid)</option>
                  <option value="Cash">Cash</option>
                  <option value="Bank Transfer">Bank Transfer</option>
                  <option value="Cheque">Cheque</option>
                  <option value="eSewa">eSewa</option>
                  <option value="Khalti">Khalti</option>
                  <option value="connectIPS">connectIPS</option>
                </select>

                {billPaidBy !== 'Credit (Not Paid)' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-2.5 rounded-lg bg-[#EEF2FF]/60 border border-[#C7D2FE]">
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                        Paid From Account
                      </label>
                      <select
                        value={billPaidAccountId}
                        onChange={(e) => setBillPaidAccountId(e.target.value)}
                        className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                      >
                        <option value="">Auto-select ({billPaidBy})</option>
                        {activeFinancialAccounts.map((acc) => (
                          <option key={acc.id} value={acc.id}>
                            {acc.displayName} ({acc.glAccountCode})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                        {billPaidBy === 'Cheque' ? 'Cheque Number' : 'Txn / Reference #'}
                      </label>
                      <input
                        type="text"
                        placeholder={billPaidBy === 'Cheque' ? 'e.g. CHQ-004821' : 'Optional ref #'}
                        value={billPaidReference}
                        onChange={(e) => setBillPaidReference(e.target.value)}
                        className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white font-mono"
                      />
                    </div>
                  </div>
                )}
              </div>

              <label className="flex items-center justify-between p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs cursor-pointer">
                <span className="flex items-center gap-2 font-semibold text-slate-800">
                  <input
                    type="checkbox"
                    checked={billIsVatInvoice}
                    onChange={(e) => setBillIsVatInvoice(e.target.checked)}
                    className="accent-[#2450e6]"
                  />
                  13% VAT Tax Invoice (Claim Input Tax Credit)
                </span>
                <span className="font-mono font-bold text-[#2450e6] tabular-nums">
                  VAT: {formatAccountingNPR(billIsVatInvoice ? round2((parseFloat(billTaxableAmount) || 0) * 0.13) : 0)}
                </span>
              </label>

              {/* Optional Nepal TDS Deduction Category (Sec 88/89) */}
              {onAddTdsEntry && (
                <div className="p-2.5 rounded-lg border border-slate-200 bg-white space-y-1.5">
                  <label className="block text-[10px] font-semibold uppercase tracking-wide text-slate-600">
                    TDS Withholding Category (Optional — Auto VAT / Non-VAT Rate)
                  </label>
                  <select
                    value={billTdsCategoryCode}
                    onChange={(e) => setBillTdsCategoryCode(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                  >
                    <option value="">None (No TDS deducted on this bill)</option>
                    {activeTdsRates.map((r) => {
                      const effRate = billIsVatInvoice ? r.vatRegisteredRatePct : r.nonVatRatePct;
                      return (
                        <option key={r.code} value={r.code}>
                          {r.label} ({r.section}) — {effRate}% ({billIsVatInvoice ? 'VAT' : 'Non-VAT'})
                        </option>
                      );
                    })}
                  </select>
                  {billTdsCategoryCode && (() => {
                    const resolved = resolveTdsRate(billTdsCategoryCode, billIsVatInvoice, activeTdsRates);
                    const taxablePreview = round2(parseFloat(billTaxableAmount) || 0);
                    const vatPreview = billIsVatInvoice ? round2(taxablePreview * 0.13) : 0;
                    const tdsPreview = round2((taxablePreview * resolved.ratePct) / 100);
                    const netPayPreview = round2(taxablePreview + vatPreview - tdsPreview);
                    return (
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] bg-amber-50 border border-amber-200 rounded px-2.5 py-1.5">
                        <span className="text-amber-900 font-medium">
                          TDS ({resolved.ratePct}% on taxable): <strong className="font-mono">{formatAccountingNPR(tdsPreview)}</strong>
                        </span>
                        <span className="text-slate-700 font-semibold">
                          Net Payable: <strong className="font-mono text-[#2450e6]">{formatAccountingNPR(netPayPreview)}</strong>
                        </span>
                      </div>
                    );
                  })()}
                </div>
              )}

              {/* Ordinance of 23 Mangsir 2083: Written Advance Payment Agreement Exception */}
              <div className="p-2.5 rounded-lg border border-[#C7D2FE] bg-[#EEF2FF]/60 space-y-2">
                <label className="flex items-center gap-2 text-[11px] font-semibold text-[#1E3A8A] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={billWrittenAgreement}
                    onChange={(e) => setBillWrittenAgreement(e.target.checked)}
                    className="accent-[#2450e6]"
                  />
                  <span>Written advance agreement &gt;180 days (Ord. {VAT_ORDINANCE_2083_BS_LABEL})</span>
                </label>
                {billWrittenAgreement && (
                  <div className="space-y-2 pt-1">
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">Agreed Days (&gt;180)</label>
                        <input
                          type="number"
                          min={181}
                          max={1095}
                          value={billAgreedTermDays}
                          onChange={(e) => setBillAgreedTermDays(e.target.value)}
                          className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">Agreement Date (&le; Inv)</label>
                        <input
                          type="date"
                          value={billAgreementDate}
                          onChange={(e) => setBillAgreementDate(e.target.value)}
                          className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white font-mono"
                        />
                      </div>
                    </div>
                    <input
                      type="text"
                      placeholder="Written Agreement / Contract Ref #"
                      value={billAgreementRef}
                      onChange={(e) => setBillAgreementRef(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                    />
                  </div>
                )}
              </div>

              <button
                type="submit"
                className="w-full py-2.5 bg-[#2450e6] hover:bg-[#1d42c4] text-white text-xs font-semibold rounded-lg"
              >
                Post Supplier Purchase Bill to IRD Book
              </button>
            </form>

            {/* Posted IRD Purchase Bills Table */}
            <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm">
              <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Entered Supplier Purchase Bills &mdash; IRD Linked ({purchaseBills.length})
                  </h3>
                  <p className="text-xs text-slate-500">
                    Only entered Supplier Tax Bills flow into the Statutory Purchase Book &amp; claim 13% Input Tax Credit.
                  </p>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="px-4 py-2.5">Supplier Bill #</th>
                      <th className="px-4 py-2.5">Supplier &amp; PAN</th>
                      <th className="px-4 py-2.5">Inv Date</th>
                      <th className="px-4 py-2.5 text-right">13% VAT (ITC)</th>
                      <th className="px-4 py-2.5 text-right">Total / Due</th>
                      <th className="px-4 py-2.5">AP Status</th>
                      <th className="px-4 py-2.5">180-Day VAT Rule (2083)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {purchaseBills.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="px-4 py-8 text-center text-slate-400">
                          No Supplier Purchase Bills entered yet. Enter your suppliers&apos; tax invoices on the left to claim 13% Input VAT credit.
                        </td>
                      </tr>
                    ) : (
                      purchaseBills.map(({ po, outstanding, paymentStatus, isOverdue }) => {
                        const vatCheck = evaluatePurchaseBillVatOrdinance(
                          po,
                          paymentAllocations,
                          supplierPayments,
                          purchaseReturns
                        );
                        return (
                          <tr key={po.id}>
                            <td className="px-4 py-2.5 font-mono font-semibold text-[#2450e6] whitespace-nowrap">
                              {po.billNumber || po.poNumber}
                              {po.linkedPoNumber && (
                                <span className="block text-[10px] text-slate-400">PO: {po.linkedPoNumber}</span>
                              )}
                            </td>
                            <td className="px-4 py-2.5">
                              <div className="font-medium text-slate-900">{po.supplierName}</div>
                              <div className="text-[10px] font-mono text-slate-500">PAN: {po.supplierPanVat || '—'}</div>
                            </td>
                            <td className="px-4 py-2.5 font-mono text-slate-600 whitespace-nowrap">
                              {po.supplierInvoiceDate || po.date}
                              {po.dueDate && <span className="block text-[10px]">Due: {po.dueDate}</span>}
                            </td>
                            <td className="px-4 py-2.5 text-right font-mono font-bold text-emerald-700 tabular-nums whitespace-nowrap">
                              {formatAccountingNPR(po.vatTotal || 0)}
                            </td>
                            <td className="px-4 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                              <div className="font-semibold text-slate-900">{formatAccountingNPR(po.totalAmount)}</div>
                              <div className="text-[10px] text-slate-500">Due: {formatAccountingNPR(outstanding)}</div>
                            </td>
                            <td className="px-4 py-2.5 whitespace-nowrap">
                              <span
                                className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                  paymentStatus === 'Paid'
                                    ? 'bg-emerald-50 text-emerald-700'
                                    : isOverdue
                                      ? 'bg-rose-50 text-rose-700'
                                      : paymentStatus === 'Partially Paid'
                                        ? 'bg-amber-50 text-amber-800'
                                        : 'bg-slate-100 text-slate-700'
                                }`}
                              >
                                {isOverdue ? `${paymentStatus} · Overdue` : paymentStatus}
                              </span>
                              {po.paidByMethod && (
                                <span className="block text-[10px] text-slate-500 mt-0.5">
                                  {po.paidByMethod}
                                </span>
                              )}
                            </td>
                            <td className="px-4 py-2.5 whitespace-nowrap">
                              <div className="flex items-center gap-1.5">
                                <span
                                  className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                    vatCheck.status === 'Disallowed - Add-Back Required'
                                      ? 'bg-rose-50 text-rose-700 border border-rose-200'
                                      : vatCheck.status === 'Protected by Written Agreement'
                                      ? 'bg-indigo-50 text-indigo-700 border border-indigo-200'
                                      : vatCheck.status === 'Expiring Soon'
                                      ? 'bg-amber-50 text-amber-800 border border-amber-200'
                                      : vatCheck.status === 'Paid Within Limit'
                                      ? 'bg-emerald-50 text-emerald-700'
                                      : vatCheck.status === 'Not Applicable'
                                      ? 'bg-slate-100 text-slate-500'
                                      : 'bg-[#EEF2FF] text-[#2450e6]'
                                  }`}
                                >
                                  {vatCheck.status === 'Disallowed - Add-Back Required'
                                    ? `Add-Back ${formatAccountingNPR(vatCheck.disallowedInputVat)}`
                                    : vatCheck.status === 'Protected by Written Agreement'
                                    ? `Agmt (${vatCheck.effectiveLimitDays}d)`
                                    : vatCheck.status === 'Paid Within Limit'
                                    ? `Paid ≤${vatCheck.effectiveLimitDays}d`
                                    : vatCheck.status === 'Not Applicable'
                                    ? 'Non-VAT'
                                    : `${vatCheck.daysRemaining}d left`}
                                </span>
                                {onUpdatePurchaseOrder && po.isVatBill !== false && (
                                  <button
                                    type="button"
                                    onClick={() => openBillAgreementEditor(po)}
                                    title="Record or edit written advance payment agreement (>180 days)"
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-slate-200 bg-white hover:bg-slate-50 text-[10px] font-semibold text-slate-700"
                                  >
                                    <FileSignature className="w-3 h-3 text-[#2450e6]" />
                                    {po.writtenPaymentAgreement ? 'Edit Agmt' : 'Agmt'}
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
            </div>
          </div>
        </div>
      )}

      {/* 4. PURCHASE RETURNS / DEBIT NOTES */}
      {activeTab === 'purchase_returns' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <form onSubmit={handleCreatePurchaseReturn} className="bg-white border border-slate-200 rounded-xl p-5 space-y-3 shadow-sm">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <RotateCcw className="w-4 h-4 text-[#2450e6]" /> Record Purchase Return / Debit Note
            </h3>
            <select
              value={prPoId}
              onChange={(e) => setPrPoId(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
            >
              <option value="">-- Select Entered Supplier Purchase Bill (IRD) --</option>
              {purchaseBills.map(({ po }) => (
                <option key={po.id} value={po.id}>
                  {po.billNumber || po.poNumber} · {po.supplierName} ({formatAccountingNPR(po.totalAmount)})
                </option>
              ))}
            </select>
            <input
              type="number"
              required
              min="1"
              step="0.01"
              placeholder="Return Taxable Subtotal (NPR, 13% VAT auto-computed)"
              value={prSubtotal}
              onChange={(e) => setPrSubtotal(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
            />
            <input
              type="text"
              required
              placeholder="Reason for Return"
              value={prReason}
              onChange={(e) => setPrReason(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
            />
            <button type="submit" className="w-full py-2 bg-[#2450e6] hover:bg-[#1d42c4] text-white text-xs font-semibold rounded-lg">
              Post Supplier Debit Note (IRD Register)
            </button>
          </form>

          <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm">
            <div className="p-4 border-b border-slate-200">
              <h3 className="text-sm font-bold text-slate-900">Supplier Debit Notes &mdash; IRD Purchase Return Register ({purchaseReturns.length})</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-2.5">Debit Note #</th>
                    <th className="px-4 py-2.5">Date</th>
                    <th className="px-4 py-2.5">Supplier</th>
                    <th className="px-4 py-2.5">Supplier Bill #</th>
                    <th className="px-4 py-2.5 text-right">Total Adjustment</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {purchaseReturns.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                        No purchase returns recorded yet.
                      </td>
                    </tr>
                  ) : (
                    purchaseReturns.map((r) => (
                      <tr key={r.id}>
                        <td className="px-4 py-2.5 font-mono font-semibold text-[#2450e6]">{r.debitNoteNumber}</td>
                        <td className="px-4 py-2.5">{r.date}</td>
                        <td className="px-4 py-2.5">{r.supplierName}</td>
                        <td className="px-4 py-2.5 font-mono">{r.originalPoNumber}</td>
                        <td className="px-4 py-2.5 text-right font-mono font-bold text-rose-700">{formatAccountingNPR(r.totalAmount)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 5. SUPPLIER PAYMENTS, ADVANCES, ALLOCATIONS & REFUNDS */}
      {activeTab === 'supplier_payments' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Record Supplier Payment / Advance / Refund */}
            <form onSubmit={handlePostSupplierPayment} className="bg-white border border-slate-200 rounded-xl p-5 space-y-3 shadow-sm">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  {payModeKind === 'refund' ? (
                    <ArrowDownLeft className="w-4 h-4 text-emerald-600" />
                  ) : (
                    <ArrowUpRight className="w-4 h-4 text-[#2450e6]" />
                  )}
                  <span>Record Supplier Payment / Advance / Refund</span>
                </h3>
              </div>
              <div className="flex gap-1.5">
                {(
                  [
                    { id: 'payment', label: 'Bill Payment' },
                    { id: 'advance', label: 'Supplier Advance' },
                    { id: 'refund', label: 'Supplier Refund' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setPayModeKind(m.id)}
                    className={`flex-1 py-1.5 rounded-lg text-xs font-semibold border ${
                      payModeKind === m.id
                        ? 'bg-[#2450e6] text-white border-[#2450e6]'
                        : 'bg-slate-50 text-slate-700 border-slate-200'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Supplier</label>
                <select
                  value={paySupplierId}
                  onChange={(e) => setPaySupplierId(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                >
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.code})
                    </option>
                  ))}
                </select>
              </div>
              <FinancialAccountSelector
                label={payModeKind === 'refund' ? 'Deposit Refund Into (Active Account)' : 'Pay From Account (Active Cash or Bank)'}
                accounts={financialAccounts}
                filterType="all"
                value={payAccountId}
                onChange={setPayAccountId}
                canViewAccountNumber={canViewAccountNumber}
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="date"
                  value={payDate}
                  onChange={(e) => setPayDate(e.target.value)}
                  className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
                <input
                  type="number"
                  required
                  min="1"
                  step="0.01"
                  placeholder="Amount (NPR)"
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
              </div>
              <input
                type="text"
                placeholder="Cheque / Bank Transfer Ref #"
                value={payRef}
                onChange={(e) => setPayRef(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <input
                type="text"
                placeholder="Remarks (optional)"
                value={payNotes}
                onChange={(e) => setPayNotes(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              {payModeKind === 'payment' && (
                <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoAllocateOldest}
                    onChange={(e) => setAutoAllocateOldest(e.target.checked)}
                  />
                  <span>Auto-allocate to oldest due bills (sub-ledger match, zero duplicate GL)</span>
                </label>
              )}
              <button type="submit" className="w-full py-2 bg-[#2450e6] hover:bg-blue-700 text-white text-xs font-semibold rounded-lg">
                Post {payModeKind === 'refund' ? 'Supplier Refund' : payModeKind === 'advance' ? 'Supplier Advance' : 'Supplier Payment'} to GL
              </button>
            </form>

            {/* Sub-Ledger Allocation Panel (Zero Duplicate GL) */}
            <form onSubmit={handleManualAllocate} className="bg-white border border-slate-200 rounded-xl p-5 space-y-3 shadow-sm">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Layers className="w-4 h-4 text-[#2450e6]" /> Allocate Payment / Advance to Open Bills
              </h3>
              <p className="text-[11px] text-slate-500">
                Sub-ledger matching ONLY — updates Bill/Expense outstanding &amp; payment status without creating duplicate Cash/Bank GL entries.
              </p>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Select Payment with Unallocated Balance</label>
                <select
                  value={allocPaymentId}
                  onChange={(e) => {
                    setAllocPaymentId(e.target.value);
                    setAllocTargetId('');
                  }}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                >
                  <option value="">-- Choose Supplier Payment / Advance --</option>
                  {supplierPayments
                    .filter((p) => !p.isRefund)
                    .map((p) => {
                      const unalloc = computePaymentUnallocated(p.amount, supplierAllocations, p.id);
                      return (
                        <option key={p.id} value={p.id} disabled={unalloc <= 0.01}>
                          {p.paymentNumber} · {p.supplierName} · Unallocated {formatAccountingNPR(unalloc)}
                        </option>
                      );
                    })}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Target Open Bill / Credit Expense (Same Supplier)</label>
                <select
                  value={allocTargetId}
                  onChange={(e) => {
                    setAllocTargetId(e.target.value);
                    const tgt = matchingOpenTargets.find((t) => t.id === e.target.value);
                    if (tgt && selectedAllocPayment) {
                      const unalloc = computePaymentUnallocated(
                        selectedAllocPayment.amount,
                        supplierAllocations,
                        selectedAllocPayment.id
                      );
                      setAllocAmount(String(round2(Math.min(unalloc, tgt.outstanding))));
                    }
                  }}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                >
                  <option value="">-- Choose Open Bill or Credit Expense --</option>
                  {matchingOpenTargets.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </div>
              <input
                type="number"
                min="0.01"
                step="0.01"
                placeholder="Allocation Amount (NPR)"
                value={allocAmount}
                onChange={(e) => setAllocAmount(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <button type="submit" className="w-full py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-lg">
                Apply Allocation
              </button>
            </form>
          </div>

          {/* Supplier Payments Register */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm">
            <div className="p-4 border-b border-slate-200">
              <h3 className="text-sm font-bold text-slate-900">Supplier Payments, Advances &amp; Refunds ({supplierPayments.length})</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-2.5">Voucher #</th>
                    <th className="px-4 py-2.5">Date</th>
                    <th className="px-4 py-2.5">Supplier</th>
                    <th className="px-4 py-2.5">Kind</th>
                    <th className="px-4 py-2.5 text-right">Amount</th>
                    <th className="px-4 py-2.5 text-right">Unallocated</th>
                    <th className="px-4 py-2.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {supplierPayments.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-6 text-center text-slate-400">
                        No supplier payments recorded yet.
                      </td>
                    </tr>
                  ) : (
                    supplierPayments.map((p) => {
                      const unalloc = p.isRefund
                        ? 0
                        : computePaymentUnallocated(p.amount, supplierAllocations, p.id);
                      return (
                        <tr key={p.id}>
                          <td className="px-4 py-2.5 font-mono font-semibold text-[#2450e6]">{p.paymentNumber}</td>
                          <td className="px-4 py-2.5">{p.date}</td>
                          <td className="px-4 py-2.5 font-medium">{p.supplierName}</td>
                          <td className="px-4 py-2.5">
                            <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-700">
                              {p.isRefund ? 'Refund' : p.isAdvance ? 'Advance' : 'Payment'}
                            </span>
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono font-bold">{formatAccountingNPR(p.amount)}</td>
                          <td className="px-4 py-2.5 text-right font-mono text-amber-800">
                            {p.isRefund ? '—' : formatAccountingNPR(unalloc)}
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            {!p.isRefund && unalloc > 0.01 && (
                              <button
                                type="button"
                                onClick={() => handleAutoSuggestAllocate(p)}
                                className="px-2.5 py-1 bg-[#2450e6] text-white rounded text-[11px] font-semibold"
                              >
                                Auto-Allocate Oldest
                              </button>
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

          {/* Active Allocations with De-Allocate / Reverse */}
          {getActiveAllocations(supplierAllocations).length > 0 && (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm">
              <div className="p-4 border-b border-slate-200">
                <h3 className="text-sm font-bold text-slate-900">Active Supplier Payment Allocations</h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="px-4 py-2">Payment ID</th>
                      <th className="px-4 py-2">Supplier</th>
                      <th className="px-4 py-2">Target Document</th>
                      <th className="px-4 py-2 text-right">Allocated Amount</th>
                      <th className="px-4 py-2 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {getActiveAllocations(supplierAllocations).map((al) => (
                      <tr key={al.id}>
                        <td className="px-4 py-2 font-mono">{al.paymentId}</td>
                        <td className="px-4 py-2">{al.partyName}</td>
                        <td className="px-4 py-2 font-mono font-semibold text-[#2450e6]">{al.targetDocNumber}</td>
                        <td className="px-4 py-2 text-right font-mono font-bold">{formatAccountingNPR(al.allocatedAmount)}</td>
                        <td className="px-4 py-2 text-right">
                          <button
                            type="button"
                            onClick={() => {
                              const res = onReverseAllocation(al.id, 'User requested de-allocation');
                              if (res && typeof res === 'object' && 'success' in res && !res.success) {
                                setErrorMsg(res.error || 'Could not reverse allocation.');
                              } else {
                                setBanner(`De-allocated ${formatAccountingNPR(al.allocatedAmount)} from ${al.targetDocNumber}. Cash/Bank ledger unchanged.`);
                              }
                            }}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 rounded"
                          >
                            <Undo2 className="w-3 h-3" /> De-Allocate
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 6. EXPENSES (PAID vs CREDIT) */}
      {activeTab === 'expenses' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <form onSubmit={handleCreateExpense} className="bg-white border border-slate-200 rounded-xl p-5 space-y-3 shadow-sm">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Plus className="w-4 h-4 text-[#2450e6]" /> Record Workshop Expense
            </h3>
            <div className="flex gap-1.5">
              {(['Paid', 'Credit'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setExpPaymentMode(m)}
                  className={`flex-1 py-1.5 rounded-lg text-xs font-semibold border ${
                    expPaymentMode === m
                      ? 'bg-[#2450e6] text-white border-[#2450e6]'
                      : 'bg-slate-50 text-slate-700 border-slate-200'
                  }`}
                >
                  {m === 'Paid' ? 'Paid Now (Cash/Bank)' : 'On Credit (AP Payable)'}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="date"
                value={expDate}
                onChange={(e) => setExpDate(e.target.value)}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              {expPaymentMode === 'Credit' ? (
                <input
                  type="date"
                  value={expDueDate}
                  onChange={(e) => setExpDueDate(e.target.value)}
                  placeholder="Due Date"
                  className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
              ) : (
                <select
                  value={expVatRate}
                  onChange={(e) => setExpVatRate(e.target.value as '0' | '13')}
                  className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
                >
                  <option value="13">VAT 13% (ITC)</option>
                  <option value="0">VAT 0% / Exempt</option>
                </select>
              )}
            </div>
            {expPaymentMode === 'Credit' && (
              <select
                value={expVatRate}
                onChange={(e) => setExpVatRate(e.target.value as '0' | '13')}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              >
                <option value="13">VAT 13% (Claimable ITC)</option>
                <option value="0">VAT 0% / Non-VAT</option>
              </select>
            )}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="block text-[11px] font-semibold text-slate-600">Expense GL Head</label>
                {onAddGLAccount && (
                  <button
                    type="button"
                    onClick={() => setShowQuickExpGl((v) => !v)}
                    className="text-[11px] font-semibold text-[#2450e6] hover:underline cursor-pointer"
                  >
                    {showQuickExpGl ? 'Close' : '+ New Expense GL'}
                  </button>
                )}
              </div>
              <select
                value={expGlCode}
                onChange={(e) => setExpGlCode(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                {expenseGlOptions.map((g) => (
                  <option key={g.accountCode} value={g.accountCode}>
                    {g.accountCode} — {g.accountName}
                  </option>
                ))}
              </select>
              {showQuickExpGl && onAddGLAccount && (
                <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-300 space-y-1.5">
                  <div className="grid grid-cols-3 gap-1.5">
                    <input
                      type="text"
                      placeholder="Code (e.g. 6090)"
                      value={quickExpGlCode}
                      onChange={(e) => setQuickExpGlCode(e.target.value.toUpperCase())}
                      className="px-2 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-md"
                    />
                    <input
                      type="text"
                      placeholder="Expense GL Name"
                      value={quickExpGlName}
                      onChange={(e) => setQuickExpGlName(e.target.value)}
                      className="col-span-2 px-2 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const code = quickExpGlCode.trim().toUpperCase();
                      const name = quickExpGlName.trim();
                      if (!code || !name) {
                        setErrorMsg('Enter both Expense GL Code and Name.');
                        return;
                      }
                      if (glAccounts.some((g) => g.accountCode.toUpperCase() === code)) {
                        setErrorMsg(`GL Account code "${code}" already exists.`);
                        return;
                      }
                      onAddGLAccount({
                        id: generateUniqueId('GL'),
                        accountCode: code,
                        accountName: name,
                        category: 'Expense',
                        subCategory: 'Operating Expenses',
                        currentBalance: 0,
                      });
                      setExpGlCode(code);
                      setQuickExpGlCode('');
                      setQuickExpGlName('');
                      setShowQuickExpGl(false);
                      setErrorMsg(null);
                      setBanner(`Added custom Expense GL ${code} — ${name} and selected it.`);
                    }}
                    className="w-full py-1.5 bg-[#2450e6] hover:bg-blue-700 text-white text-[11px] font-semibold rounded-md cursor-pointer"
                  >
                    Add &amp; Select Expense GL
                  </button>
                </div>
              )}
            </div>
            {expPaymentMode === 'Paid' ? (
              <FinancialAccountSelector
                label="Paid From Account (Active Cash / Bank)"
                accounts={financialAccounts}
                filterType="all"
                value={expAccountId}
                onChange={setExpAccountId}
                canViewAccountNumber={canViewAccountNumber}
              />
            ) : (
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Vendor / Supplier (for AP)</label>
                <select
                  value={expSupplierId}
                  onChange={(e) => setExpSupplierId(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                >
                  <option value="">-- Optional Vendor --</option>
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <input
              type="text"
              placeholder="Category (e.g. Utilities, Rent, Consumables)"
              value={expCategory}
              onChange={(e) => setExpCategory(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
            />
            <input
              type="text"
              required
              placeholder="Expense Description *"
              value={expDescription}
              onChange={(e) => setExpDescription(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
            />
            <input
              type="number"
              required
              min="1"
              step="0.01"
              placeholder="Subtotal Before VAT (NPR)"
              value={expSubtotal}
              onChange={(e) => setExpSubtotal(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
            />
            <input
              type="text"
              placeholder="Bill / Reference # (optional)"
              value={expRef}
              onChange={(e) => setExpRef(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
            />
            <button type="submit" className="w-full py-2 bg-[#2450e6] hover:bg-blue-700 text-white text-xs font-semibold rounded-lg">
              Post {expPaymentMode} Expense to GL
            </button>
          </form>

          <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm">
            <div className="p-4 border-b border-slate-200">
              <h3 className="text-sm font-bold text-slate-900">Workshop Expenses Register ({expenses.length})</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-2.5">Expense #</th>
                    <th className="px-4 py-2.5">Date</th>
                    <th className="px-4 py-2.5">Description &amp; GL</th>
                    <th className="px-4 py-2.5">Mode</th>
                    <th className="px-4 py-2.5 text-right">Total</th>
                    <th className="px-4 py-2.5 text-right">Due</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {expenses.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                        No workshop expenses posted yet.
                      </td>
                    </tr>
                  ) : (
                    expenses.map((ex) => {
                      const due =
                        ex.paymentMode === 'Paid'
                          ? 0
                          : computeDocumentOutstanding(ex.totalAmount, supplierAllocations, ex.id);
                      return (
                        <tr key={ex.id}>
                          <td className="px-4 py-2.5 font-mono font-semibold text-[#2450e6]">{ex.expenseNumber}</td>
                          <td className="px-4 py-2.5">{ex.date}</td>
                          <td className="px-4 py-2.5">
                            <div className="font-medium text-slate-900">{ex.description}</div>
                            <div className="text-[10px] text-slate-500">
                              GL {ex.expenseGlCode} · {ex.category}
                              {ex.supplierName ? ` · ${ex.supplierName}` : ''}
                            </div>
                          </td>
                          <td className="px-4 py-2.5">
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                ex.paymentMode === 'Paid' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'
                              }`}
                            >
                              {ex.paymentMode}
                            </span>
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono font-bold">{formatAccountingNPR(ex.totalAmount)}</td>
                          <td className="px-4 py-2.5 text-right font-mono">{formatAccountingNPR(due)}</td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 7. SUPPLIER LEDGER & AP AGING */}
      {activeTab === 'supplier_ledger' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm">
          <div className="p-4 border-b border-slate-200">
            <h3 className="text-sm font-bold text-slate-900">Supplier Sub-Ledger &amp; AP Aging Schedule</h3>
            <p className="text-xs text-slate-500">
              Live reconciliation of Total Billed (Bills + Credit Expenses), Debit Notes, Supplier Payments, Refunds, Net Payable/Advance, and 0–30 / 31–60 / 61–90 / 90+ Days Aging.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="px-4 py-2.5">Supplier</th>
                  <th className="px-4 py-2.5 text-right">Billed</th>
                  <th className="px-4 py-2.5 text-right">Debit Notes</th>
                  <th className="px-4 py-2.5 text-right">Paid</th>
                  <th className="px-4 py-2.5 text-right">0–30d</th>
                  <th className="px-4 py-2.5 text-right">31–60d</th>
                  <th className="px-4 py-2.5 text-right">61–90d</th>
                  <th className="px-4 py-2.5 text-right">90d+</th>
                  <th className="px-4 py-2.5 text-right">Net Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {supplierLedgerRows.map((row) => (
                  <tr key={row.supplier.id}>
                    <td className="px-4 py-2.5">
                      <div className="font-semibold text-slate-900">{row.supplier.name}</div>
                      <div className="text-[10px] font-mono text-slate-500">{row.supplier.code}</div>
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono">{formatAccountingNPR(row.totalBilled)}</td>
                    <td className="px-4 py-2.5 text-right font-mono text-amber-700">{formatAccountingNPR(row.totalDebitNotes)}</td>
                    <td className="px-4 py-2.5 text-right font-mono text-emerald-700">{formatAccountingNPR(row.totalPaymentsMade)}</td>
                    <td className="px-4 py-2.5 text-right font-mono">{formatAccountingNPR(row.aging.b0_30)}</td>
                    <td className="px-4 py-2.5 text-right font-mono">{formatAccountingNPR(row.aging.b31_60)}</td>
                    <td className="px-4 py-2.5 text-right font-mono">{formatAccountingNPR(row.aging.b61_90)}</td>
                    <td className="px-4 py-2.5 text-right font-mono text-rose-700">{formatAccountingNPR(row.aging.b90p)}</td>
                    <td className="px-4 py-2.5 text-right font-mono font-bold">
                      {row.payableDue > 0 ? (
                        <span className="text-rose-700">{formatAccountingNPR(row.payableDue)} Cr</span>
                      ) : row.advanceCredit > 0 ? (
                        <span className="text-emerald-700">{formatAccountingNPR(row.advanceCredit)} Adv</span>
                      ) : (
                        <span className="text-slate-500">Rs. 0</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Written Advance Payment Agreement Modal (Ord. 23 Mangsir 2083) */}
      {editingAgreementPo && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h4 className="text-sm font-bold text-slate-900">
                  Written Advance Payment Agreement &mdash; {editingAgreementPo.billNumber || editingAgreementPo.poNumber}
                </h4>
                <p className="text-xs text-slate-500">
                  {editingAgreementPo.supplierName} &middot; Nepal VAT Ordinance ({VAT_ORDINANCE_2083_BS_LABEL})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingAgreementPo(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveBillAgreement} className="p-5 space-y-3.5 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Supplier Tax Invoice Date (A.D.)</label>
                <input
                  type="date"
                  value={editInvoiceDate}
                  onChange={(e) => setEditInvoiceDate(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono"
                  required
                />
              </div>
              <label className="flex items-center gap-2 p-3 rounded-lg border border-slate-200 bg-slate-50 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editHasAgreement}
                  onChange={(e) => setEditHasAgreement(e.target.checked)}
                  className="accent-[#2450e6]"
                />
                <span className="font-semibold text-slate-800">
                  Written agreement executed in advance for &gt;180 days payment term
                </span>
              </label>
              {editHasAgreement && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Agreed Term (Days &gt; 180)</label>
                    <input
                      type="number"
                      min={181}
                      max={1095}
                      value={editAgreedDays}
                      onChange={(e) => setEditAgreedDays(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono"
                      required
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Agreement Date (&le; Invoice)</label>
                    <input
                      type="date"
                      value={editAgreementDate}
                      onChange={(e) => setEditAgreementDate(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono"
                      required
                    />
                  </div>
                  <div className="col-span-2">
                    <label className="block font-semibold text-slate-700 mb-1">Contract / Agreement Reference #</label>
                    <input
                      type="text"
                      placeholder="e.g., SUP-AGMT-2083-012"
                      value={editAgreementRef}
                      onChange={(e) => setEditAgreementRef(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                      required
                    />
                  </div>
                </div>
              )}
              {editAgreementError && (
                <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 font-medium">
                  {editAgreementError}
                </div>
              )}
              <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditingAgreementPo(null)}
                  className="px-3.5 py-2 rounded-lg border border-slate-200 bg-white text-slate-700 font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-[#2450e6] hover:bg-[#1d42c4] text-white font-semibold flex items-center gap-1.5"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  Save Agreement
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
