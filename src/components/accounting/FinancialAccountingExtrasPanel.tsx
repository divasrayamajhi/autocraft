import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  Banknote,
  Building2,
  CheckCircle2,
  Download,
  Landmark,
  Plus,
  RefreshCw,
} from 'lucide-react';
import {
  BankReconciliationEntry,
  FinancialAccount,
  GLAccount,
  GLJournalEntry,
  Invoice,
  ManualInvoiceRecord,
  PurchaseOrder,
  WorkshopProfile,
} from '../../types';
import {
  buildAccountTransferJournalEntry,
  buildBankOrCashVoucherJournalEntry,
  computeCashFlowStatement,
  formatAccountingNPR,
  generateUniqueId,
  round2,
} from '../../utils/accountingEngine';
import { FinancialAccountInput, maskAccountNumber } from '../../utils/allocationEngine';
import { FinancialAccountSelector } from '../common/FinancialAccountSelector';
import { exportTableToExcel, exportTableToHtml, exportTableToWord } from '../../utils/documentExport';

interface FinancialAccountingExtrasPanelProps {
  mode: 'cash_bank_vouchers' | 'cash_bank_books' | 'cash_book' | 'bank_book' | 'bank_recon' | 'cash_flow';
  profile: WorkshopProfile;
  glAccounts: GLAccount[];
  journalEntries: GLJournalEntry[];
  bankReconciliations: BankReconciliationEntry[];
  financialAccounts?: FinancialAccount[];
  canViewAccountNumber?: boolean;
  canManageFinancialAccounts?: boolean;
  invoices: Invoice[];
  manualInvoices: ManualInvoiceRecord[];
  purchaseOrders: PurchaseOrder[];
  currentUserName?: string;
  onAddJournalEntry?: (entry: GLJournalEntry) => void;
  onAddGLAccount?: (account: GLAccount) => void;
  onSaveFinancialAccount?: (
    input: FinancialAccountInput,
    existingId?: string
  ) => { success: boolean; error?: string };
  onUpsertBankRecon?: (entry: BankReconciliationEntry) => void;
}

export const FinancialAccountingExtrasPanel: React.FC<FinancialAccountingExtrasPanelProps> = ({
  mode,
  profile,
  glAccounts,
  journalEntries,
  bankReconciliations,
  financialAccounts = [],
  canViewAccountNumber = false,
  canManageFinancialAccounts = true,
  invoices,
  manualInvoices,
  currentUserName = 'Accountant',
  onAddJournalEntry,
  onAddGLAccount,
  onSaveFinancialAccount,
  onUpsertBankRecon,
}) => {
  const [banner, setBanner] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const activeCashAccounts = useMemo(
    () => financialAccounts.filter((a) => a.accountType === 'cash' && a.isActive),
    [financialAccounts]
  );
  const activeBankAccounts = useMemo(
    () => financialAccounts.filter((a) => a.accountType === 'bank' && a.isActive),
    [financialAccounts]
  );
  const cashBookAccounts = useMemo(
    () => financialAccounts.filter((a) => a.accountType === 'cash'),
    [financialAccounts]
  );
  const bankBookAccounts = useMemo(
    () => financialAccounts.filter((a) => a.accountType === 'bank'),
    [financialAccounts]
  );

  // Cash & Bank Voucher Form
  const [vType, setVType] = useState<'Cash Receipt' | 'Cash Payment' | 'Bank Receipt' | 'Bank Payment'>('Bank Receipt');
  const [selectedVoucherAccountId, setSelectedVoucherAccountId] = useState<string>(
    () => activeBankAccounts[0]?.id || activeCashAccounts[0]?.id || ''
  );
  const [counterCode, setCounterCode] = useState('1100');
  const [vDate, setVDate] = useState(new Date().toISOString().slice(0, 10));
  const [vParty, setVParty] = useState('');
  const [vAmount, setVAmount] = useState('');
  const [vNarration, setVNarration] = useState('');
  const [vJournalNote, setVJournalNote] = useState('');

  // Inline Quick-Add Custom Cash/Bank Account state
  const [showQuickFinAcc, setShowQuickFinAcc] = useState(false);
  const [quickFinType, setQuickFinType] = useState<'cash' | 'bank'>('bank');
  const [quickFinName, setQuickFinName] = useState('');
  const [quickFinCode, setQuickFinCode] = useState('');
  const [quickFinBankName, setQuickFinBankName] = useState('');
  const [quickFinHolder, setQuickFinHolder] = useState('');
  const [quickFinNumber, setQuickFinNumber] = useState('');

  // Inline Quick-Add Custom Offsetting GL Account state
  const [showQuickGl, setShowQuickGl] = useState(false);
  const [quickGlCode, setQuickGlCode] = useState('');
  const [quickGlName, setQuickGlName] = useState('');
  const [quickGlCategory, setQuickGlCategory] = useState<GLAccount['category']>('Expense');

  // Internal Account Transfer Form (Cash <-> Bank / Bank <-> Bank)
  const [transferFromId, setTransferFromId] = useState<string>(() => activeCashAccounts[0]?.id || '');
  const [transferToId, setTransferToId] = useState<string>(() => activeBankAccounts[0]?.id || '');
  const [transferAmount, setTransferAmount] = useState('');
  const [transferDate, setTransferDate] = useState(new Date().toISOString().slice(0, 10));
  const [transferRef, setTransferRef] = useState('');
  const [transferNote, setTransferNote] = useState('');

  // Cash / Bank Book selector
  const [bookAccountCode, setBookAccountCode] = useState<string>(() =>
    mode === 'bank_book'
      ? bankBookAccounts[0]?.glAccountCode || '1020'
      : cashBookAccounts[0]?.glAccountCode || '1010'
  );

  useEffect(() => {
    if (mode === 'cash_book') {
      const valid = cashBookAccounts.some((a) => a.glAccountCode === bookAccountCode);
      if (!valid) setBookAccountCode(cashBookAccounts[0]?.glAccountCode || '1010');
    } else if (mode === 'bank_book') {
      const valid = bankBookAccounts.some((a) => a.glAccountCode === bookAccountCode);
      if (!valid) setBookAccountCode(bankBookAccounts[0]?.glAccountCode || '1020');
    }
  }, [mode, cashBookAccounts, bankBookAccounts, bookAccountCode]);

  // Bank recon quick entry (STRICTLY Bank Accounts only!)
  const [reconBankAccountId, setReconBankAccountId] = useState<string>(() => activeBankAccounts[0]?.id || '');
  const [reconRef, setReconRef] = useState('');
  const [reconDesc, setReconDesc] = useState('');
  const [reconBookAmt, setReconBookAmt] = useState('');
  const [reconBankAmt, setReconBankAmt] = useState('');

  const selectedReconBank = useMemo(
    () => activeBankAccounts.find((a) => a.id === reconBankAccountId) || activeBankAccounts[0],
    [activeBankAccounts, reconBankAccountId]
  );

  const cashFlow = useMemo(
    () => computeCashFlowStatement(glAccounts, journalEntries, financialAccounts),
    [glAccounts, journalEntries, financialAccounts]
  );

  // Merged P&L + Balance Sheet numbers for Merged Financial Reporting
  const mergedMetrics = useMemo(() => {
    const rev = round2(glAccounts.filter((a) => a.category === 'Revenue').reduce((s, a) => s + a.currentBalance, 0));
    const exp = round2(glAccounts.filter((a) => a.category === 'Expense').reduce((s, a) => s + a.currentBalance, 0));
    const netProfit = round2(rev - exp);
    const totalAssets = round2(glAccounts.filter((a) => a.category === 'Asset').reduce((s, a) => s + a.currentBalance, 0));
    const totalLiabilities = round2(glAccounts.filter((a) => a.category === 'Liability').reduce((s, a) => s + a.currentBalance, 0));
    const totalEquity = round2(
      glAccounts.filter((a) => a.category === 'Equity').reduce((s, a) => s + a.currentBalance, 0) + netProfit
    );
    return { rev, exp, netProfit, totalAssets, totalLiabilities, totalEquity };
  }, [glAccounts]);

  const handlePostVoucher = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorBanner(null);
    if (!onAddJournalEntry || !vParty.trim()) return;
    const amt = round2(Number(vAmount) || 0);
    if (amt <= 0) return;

    const isCashVoucher = vType.startsWith('Cash');
    const matchedFinAcc = financialAccounts.find(
      (a) => a.id === selectedVoucherAccountId && a.isActive
    ) || (isCashVoucher ? activeCashAccounts[0] : activeBankAccounts[0]);

    const resolvedGlCode = matchedFinAcc?.glAccountCode || (isCashVoucher ? '1010' : '1020');
    const cbAcc = glAccounts.find((a) => a.accountCode === resolvedGlCode) || {
      accountCode: resolvedGlCode,
      accountName: matchedFinAcc?.glAccountName || (isCashVoucher ? 'Cash in Hand (Cashier Drawer)' : 'Nabil Bank Ltd. - Current Account'),
    };
    const ctrAcc = glAccounts.find((a) => a.accountCode === counterCode) || {
      accountCode: counterCode,
      accountName: 'Accounts Receivable - Trade Debtors',
    };

    const entry = buildBankOrCashVoucherJournalEntry(
      {
        voucherNumber: `CBV-${Date.now().toString().slice(-6)}`,
        date: vDate,
        voucherType: vType,
        cashBankAccountCode: cbAcc.accountCode,
        cashBankAccountName: cbAcc.accountName,
        counterAccountCode: ctrAcc.accountCode,
        counterAccountName: ctrAcc.accountName,
        amount: amt,
        partyName: vParty.trim(),
        narration: vNarration.trim() || `${vType} transaction`,
        journalNote: vJournalNote.trim() || undefined,
        createdBy: currentUserName,
      },
      journalEntries.length
    );

    if (entry) {
      if (matchedFinAcc) entry.financialAccountId = matchedFinAcc.id;
      onAddJournalEntry(entry);
      setVParty('');
      setVAmount('');
      setVNarration('');
      setVJournalNote('');
      setBanner(`Posted balanced ${vType} voucher ${entry.entryNumber} (${formatAccountingNPR(amt)}) to General Ledger.`);
    }
  };

  const handleQuickCreateFinancialAccount = () => {
    setErrorBanner(null);
    if (!onSaveFinancialAccount) return;
    if (!quickFinName.trim() || !quickFinCode.trim()) {
      setErrorBanner('Enter both Display Name and Code for the new account.');
      return;
    }
    if (quickFinType === 'bank' && (!quickFinBankName.trim() || !quickFinHolder.trim() || !quickFinNumber.trim())) {
      setErrorBanner('For a Bank account, enter Bank Name, Account Holder Name, and Account Number.');
      return;
    }
    const payload: FinancialAccountInput =
      quickFinType === 'cash'
        ? {
            accountType: 'cash',
            displayName: quickFinName.trim(),
            code: quickFinCode.trim().toUpperCase(),
            currencyCode: 'NPR',
          }
        : {
            accountType: 'bank',
            displayName: quickFinName.trim(),
            code: quickFinCode.trim().toUpperCase(),
            bankName: quickFinBankName.trim(),
            accountName: quickFinHolder.trim(),
            accountNumber: quickFinNumber.trim(),
            bankAccountType: 'Current',
            currencyCode: 'NPR',
          };

    const res = onSaveFinancialAccount(payload);
    if (!res.success) {
      setErrorBanner(res.error || 'Could not create custom Cash/Bank account.');
      return;
    }
    setBanner(`Created ${quickFinType === 'cash' ? 'Cash' : 'Bank'} account "${payload.displayName}" (${payload.code}) and linked to Chart of Accounts.`);
    setQuickFinName('');
    setQuickFinCode('');
    setQuickFinBankName('');
    setQuickFinHolder('');
    setQuickFinNumber('');
    setShowQuickFinAcc(false);
  };

  const handleQuickCreateGlAccount = () => {
    setErrorBanner(null);
    if (!onAddGLAccount) return;
    const cleanCode = quickGlCode.trim().toUpperCase();
    const cleanName = quickGlName.trim();
    if (!cleanCode || !cleanName) {
      setErrorBanner('Enter both GL Account Code and Account Name.');
      return;
    }
    if (glAccounts.some((g) => g.accountCode.toUpperCase() === cleanCode)) {
      setErrorBanner(`GL Account code "${cleanCode}" already exists.`);
      return;
    }
    const newGl: GLAccount = {
      id: generateUniqueId('GL'),
      accountCode: cleanCode,
      accountName: cleanName,
      category: quickGlCategory,
      subCategory: `Custom ${quickGlCategory}`,
      currentBalance: 0,
    };
    onAddGLAccount(newGl);
    setCounterCode(cleanCode);
    setQuickGlCode('');
    setQuickGlName('');
    setShowQuickGl(false);
    setBanner(`Added custom GL Account ${cleanCode} — ${cleanName} (${quickGlCategory}) and selected it.`);
  };

  const handlePostTransfer = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorBanner(null);
    setBanner(null);
    if (!onAddJournalEntry) return;
    const amt = round2(Number(transferAmount) || 0);
    if (amt <= 0) {
      setErrorBanner('Enter a transfer amount greater than zero.');
      return;
    }
    try {
      const entry = buildAccountTransferJournalEntry(
        {
          transferNumber: `TRF-${Date.now().toString().slice(-6)}`,
          date: transferDate,
          fromAccountId: transferFromId,
          toAccountId: transferToId,
          amount: amt,
          referenceNumber: transferRef.trim() || undefined,
          narration: transferNote.trim() || undefined,
          createdBy: currentUserName,
        },
        financialAccounts,
        journalEntries.length
      );
      if (entry) {
        onAddJournalEntry(entry);
        setTransferAmount('');
        setTransferRef('');
        setTransferNote('');
        setBanner(`Posted internal transfer ${entry.entryNumber} (${formatAccountingNPR(amt)}). Zero P&L impact.`);
      }
    } catch (err: any) {
      setErrorBanner(err?.message || 'Could not post internal transfer.');
    }
  };

  const bookRows = useMemo(() => {
    const matching: Array<{
      id: string;
      date: string;
      voucher: string;
      narration: string;
      debit: number;
      credit: number;
      running: number;
    }> = [];
    let running = 0;
    const chrono = [...journalEntries].reverse();
    chrono.forEach((e) => {
      (e.lines || []).forEach((l) => {
        if (l.accountCode === bookAccountCode) {
          running = round2(running + (l.debit || 0) - (l.credit || 0));
          matching.push({
            id: `${e.id}-${l.accountCode}-${matching.length}`,
            date: e.date,
            voucher: e.entryNumber,
            narration: e.narration,
            debit: l.debit || 0,
            credit: l.credit || 0,
            running,
          });
        }
      });
    });
    return matching.reverse();
  }, [journalEntries, bookAccountCode]);

  const handleAddReconRow = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorBanner(null);
    if (!onUpsertBankRecon || !reconRef.trim()) return;
    if (!selectedReconBank) {
      setErrorBanner('Select an active Bank account before adding a bank reconciliation line.');
      return;
    }
    const bookAmt = round2(Number(reconBookAmt) || 0);
    const bankAmt = round2(Number(reconBankAmt) || 0);
    onUpsertBankRecon({
      id: generateUniqueId('BREC'),
      bankAccountCode: selectedReconBank.glAccountCode,
      bankAccountName: `${selectedReconBank.displayName} (${selectedReconBank.bankName || 'Bank'})`,
      statementDate: new Date().toISOString().slice(0, 10),
      referenceNumber: reconRef.trim(),
      description: reconDesc.trim() || 'Bank statement line item',
      bookAmount: bookAmt,
      bankAmount: bankAmt,
      reconciled: Math.abs(bookAmt - bankAmt) < 0.01,
      reconciledAt: Math.abs(bookAmt - bankAmt) < 0.01 ? new Date().toISOString() : undefined,
      reconciledBy: Math.abs(bookAmt - bankAmt) < 0.01 ? currentUserName : undefined,
    });
    setReconRef('');
    setReconDesc('');
    setReconBookAmt('');
    setReconBankAmt('');
    setBanner(`Bank statement line added to ${selectedReconBank.displayName} reconciliation schedule.`);
  };

  const handleExportMerged = (format: 'word' | 'excel' | 'html') => {
    const payload = {
      title: `Merged Financial Statements & Cash Flow (FY ${profile.fiscalYear})`,
      subtitle: `Manual Invoices: ${manualInvoices.length} | IRD Invoices: ${invoices.length} | Shared Double-Entry GL`,
      companyName: profile.legalEntityName || profile.name,
      panVatNumber: profile.panVatNumber,
      headers: ['Statement Section', 'Metric / Line Item', 'Amount (NPR)'],
      rows: [
        ['Profit & Loss', 'Total Operating Revenue', mergedMetrics.rev.toFixed(2)],
        ['Profit & Loss', 'Total Operating Expenses', mergedMetrics.exp.toFixed(2)],
        ['Profit & Loss', 'Net Profit / (Loss)', mergedMetrics.netProfit.toFixed(2)],
        ['Balance Sheet', 'Total Assets', mergedMetrics.totalAssets.toFixed(2)],
        ['Balance Sheet', 'Total Liabilities', mergedMetrics.totalLiabilities.toFixed(2)],
        ['Balance Sheet', 'Total Equity + Current Earnings', mergedMetrics.totalEquity.toFixed(2)],
        ['Cash Flow', 'Operating Cash Inflows', cashFlow.operatingCashInflow.toFixed(2)],
        ['Cash Flow', 'Operating Cash Outflows', (-cashFlow.operatingCashOutflow).toFixed(2)],
        ['Cash Flow', 'Net Operating Cash Flow', cashFlow.netOperatingCashFlow.toFixed(2)],
        ['Cash Flow', 'Investing Cash Flow', cashFlow.investingCashFlow.toFixed(2)],
        ['Cash Flow', 'Financing Cash Flow', cashFlow.financingCashFlow.toFixed(2)],
        ['Cash Flow', 'Ending Cash & Bank Balance', cashFlow.endingCashAndBankBalance.toFixed(2)],
      ],
    };
    const fname = `Merged_Financials_${profile.fiscalYear.replace('/', '-')}`;
    if (format === 'word') exportTableToWord(payload, fname);
    else if (format === 'excel') exportTableToExcel(payload, fname);
    else exportTableToHtml(payload, fname);
  };

  if (mode === 'cash_bank_vouchers') {
    const cashBankVouchers = journalEntries.filter(
      (e) =>
        e.voucherType === 'Cash Receipt' ||
        e.voucherType === 'Cash Payment' ||
        e.voucherType === 'Bank Receipt' ||
        e.voucherType === 'Bank Payment' ||
        e.voucherType === 'Transfer' ||
        e.documentSource === 'bank_voucher' ||
        e.documentSource === 'cashier_voucher' ||
        e.documentSource === 'account_transfer'
    );
    const isCashVoucher = vType.startsWith('Cash');
    const allCashBankGlCodes = new Set(financialAccounts.map((a) => a.glAccountCode));
    ['1010', '1020', '1030', '1040'].forEach((c) => allCashBankGlCodes.add(c));

    return (
      <div className="space-y-4">
        {banner && (
          <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 px-4 py-2.5 rounded-xl text-xs font-medium flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4" /> {banner}
          </div>
        )}
        {errorBanner && (
          <div className="bg-rose-50 border border-rose-200 text-rose-800 px-4 py-2.5 rounded-xl text-xs font-medium">
            {errorBanner}
          </div>
        )}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className="space-y-4">
            <form onSubmit={handlePostVoucher} className="bg-white border border-slate-200 rounded-xl p-5 space-y-3 shadow-sm">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Plus className="w-4 h-4 text-[#2450e6]" /> Post Cash / Bank Voucher
              </h3>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={vType}
                  onChange={(e) => {
                    const next = e.target.value as typeof vType;
                    setVType(next);
                    const nextAcc = next.startsWith('Cash') ? activeCashAccounts[0] : activeBankAccounts[0];
                    if (nextAcc) setSelectedVoucherAccountId(nextAcc.id);
                  }}
                  className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
                >
                  <option value="Cash Receipt">Cash Receipt</option>
                  <option value="Cash Payment">Cash Payment</option>
                  <option value="Bank Receipt">Bank Receipt</option>
                  <option value="Bank Payment">Bank Payment</option>
                </select>
                <input
                  type="date"
                  value={vDate}
                  onChange={(e) => setVDate(e.target.value)}
                  className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
              </div>
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-slate-600">
                    {isCashVoucher ? 'Cash Account (Active Only)' : 'Bank Account (Active Only)'}
                  </span>
                  {onSaveFinancialAccount && canManageFinancialAccounts && (
                    <button
                      type="button"
                      onClick={() => {
                        setQuickFinType(isCashVoucher ? 'cash' : 'bank');
                        setShowQuickFinAcc((v) => !v);
                      }}
                      className="text-[11px] font-semibold text-[#2450e6] hover:underline cursor-pointer"
                    >
                      {showQuickFinAcc ? 'Close' : `+ New ${isCashVoucher ? 'Cash' : 'Bank'} Account`}
                    </button>
                  )}
                </div>
                <FinancialAccountSelector
                  accounts={financialAccounts}
                  filterType={isCashVoucher ? 'cash' : 'bank'}
                  value={selectedVoucherAccountId}
                  onChange={setSelectedVoucherAccountId}
                  canViewAccountNumber={canViewAccountNumber}
                />
                {showQuickFinAcc && onSaveFinancialAccount && (
                  <div className="p-3 rounded-lg bg-[#F8FAFC] border border-[#CBD5E1] space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold text-[#0F172A]">
                        Quick Add Custom {quickFinType === 'cash' ? 'Cash' : 'Bank'} Account
                      </span>
                      <div className="inline-flex rounded border border-slate-200 bg-white overflow-hidden">
                        {(['cash', 'bank'] as const).map((t) => (
                          <button
                            key={t}
                            type="button"
                            onClick={() => setQuickFinType(t)}
                            className={`px-2 py-0.5 text-[10px] font-semibold cursor-pointer ${
                              quickFinType === t ? 'bg-[#2450e6] text-white' : 'text-slate-600'
                            }`}
                          >
                            {t === 'cash' ? 'Cash' : 'Bank'}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <input
                        type="text"
                        placeholder={quickFinType === 'cash' ? 'Account Name (e.g. Petty Cash)' : 'Display Name'}
                        value={quickFinName}
                        onChange={(e) => setQuickFinName(e.target.value)}
                        className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
                      />
                      <input
                        type="text"
                        placeholder={quickFinType === 'cash' ? 'Code (e.g. CASH-2)' : 'Code (e.g. BNK-02)'}
                        value={quickFinCode}
                        onChange={(e) => setQuickFinCode(e.target.value.toUpperCase())}
                        className="px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-md"
                      />
                    </div>
                    {quickFinType === 'bank' && (
                      <div className="space-y-1.5">
                        <input
                          type="text"
                          placeholder="Bank Name (any bank of your choice)"
                          value={quickFinBankName}
                          onChange={(e) => setQuickFinBankName(e.target.value)}
                          className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
                        />
                        <div className="grid grid-cols-2 gap-1.5">
                          <input
                            type="text"
                            placeholder="Account Holder Name"
                            value={quickFinHolder}
                            onChange={(e) => setQuickFinHolder(e.target.value)}
                            className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
                          />
                          <input
                            type="text"
                            placeholder="Account Number"
                            value={quickFinNumber}
                            onChange={(e) => setQuickFinNumber(e.target.value)}
                            className="px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-md"
                          />
                        </div>
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={handleQuickCreateFinancialAccount}
                      className="w-full py-1.5 bg-[#2450e6] hover:bg-blue-700 text-white text-[11px] font-semibold rounded-md cursor-pointer"
                    >
                      Save {quickFinType === 'cash' ? 'Cash' : 'Bank'} Account
                    </button>
                  </div>
                )}
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="block text-[11px] font-semibold text-slate-600">Offsetting GL Account</label>
                  {onAddGLAccount && (
                    <button
                      type="button"
                      onClick={() => setShowQuickGl((v) => !v)}
                      className="text-[11px] font-semibold text-[#2450e6] hover:underline cursor-pointer"
                    >
                      {showQuickGl ? 'Close' : '+ New GL Account'}
                    </button>
                  )}
                </div>
                <select
                  value={counterCode}
                  onChange={(e) => setCounterCode(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  {glAccounts
                    .filter((a) => !allCashBankGlCodes.has(a.accountCode))
                    .map((a) => (
                      <option key={a.accountCode} value={a.accountCode}>
                        {a.accountCode} — {a.accountName} ({a.category})
                      </option>
                    ))}
                </select>
                {showQuickGl && onAddGLAccount && (
                  <div className="p-3 rounded-lg bg-[#F8FAFC] border border-[#CBD5E1] space-y-2">
                    <span className="block text-[11px] font-bold text-[#0F172A]">
                      Quick Add Custom Offsetting GL Account
                    </span>
                    <div className="grid grid-cols-3 gap-1.5">
                      <input
                        type="text"
                        placeholder="Code (e.g. 5210)"
                        value={quickGlCode}
                        onChange={(e) => setQuickGlCode(e.target.value.toUpperCase())}
                        className="px-2 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-md"
                      />
                      <select
                        value={quickGlCategory}
                        onChange={(e) => setQuickGlCategory(e.target.value as GLAccount['category'])}
                        className="col-span-2 px-2 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
                      >
                        <option value="Expense">Expense</option>
                        <option value="Revenue">Revenue</option>
                        <option value="Asset">Asset</option>
                        <option value="Liability">Liability</option>
                        <option value="Equity">Equity</option>
                      </select>
                    </div>
                    <input
                      type="text"
                      placeholder="GL Account Name (e.g. Generator Fuel Expense)"
                      value={quickGlName}
                      onChange={(e) => setQuickGlName(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
                    />
                    <button
                      type="button"
                      onClick={handleQuickCreateGlAccount}
                      className="w-full py-1.5 bg-[#2450e6] hover:bg-blue-700 text-white text-[11px] font-semibold rounded-md cursor-pointer"
                    >
                      Add &amp; Select GL Account
                    </button>
                  </div>
                )}
              </div>
              <input
                type="text"
                required
                placeholder="Party / Payee / Payer Name"
                value={vParty}
                onChange={(e) => setVParty(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <input
                type="number"
                required
                min="1"
                step="0.01"
                placeholder="Amount (NPR)"
                value={vAmount}
                onChange={(e) => setVAmount(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <input
                type="text"
                placeholder="Voucher Narration"
                value={vNarration}
                onChange={(e) => setVNarration(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <input
                type="text"
                placeholder="Journal Note / Audit Memo (optional)"
                value={vJournalNote}
                onChange={(e) => setVJournalNote(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <button type="submit" className="w-full py-2 bg-[#2450e6] text-white text-xs font-semibold rounded-lg hover:bg-blue-700">
                Post Balanced Voucher to GL
              </button>
            </form>

            {/* Internal Account Transfer (Cash <-> Bank / Bank <-> Bank) */}
            <form onSubmit={handlePostTransfer} className="bg-white border border-slate-200 rounded-xl p-5 space-y-3 shadow-sm">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <ArrowLeftRight className="w-4 h-4 text-[#2450e6]" /> Internal Account Transfer
              </h3>
              <p className="text-[11px] text-slate-500">
                Move funds between active Cash &amp; Bank accounts (e.g., Cash deposit to Bank). Posts Dr Destination / Cr Source with zero P&amp;L impact.
              </p>
              <FinancialAccountSelector
                label="From Account (Source — Credit)"
                accounts={financialAccounts}
                filterType="all"
                value={transferFromId}
                onChange={setTransferFromId}
                canViewAccountNumber={canViewAccountNumber}
              />
              <FinancialAccountSelector
                label="To Account (Destination — Debit)"
                accounts={financialAccounts}
                filterType="all"
                value={transferToId}
                onChange={setTransferToId}
                canViewAccountNumber={canViewAccountNumber}
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="date"
                  value={transferDate}
                  onChange={(e) => setTransferDate(e.target.value)}
                  className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
                <input
                  type="number"
                  required
                  min="1"
                  step="0.01"
                  placeholder="Amount (NPR)"
                  value={transferAmount}
                  onChange={(e) => setTransferAmount(e.target.value)}
                  className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
              </div>
              <input
                type="text"
                placeholder="Deposit Slip / Transfer Ref # (optional)"
                value={transferRef}
                onChange={(e) => setTransferRef(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <input
                type="text"
                placeholder="Transfer Note (optional)"
                value={transferNote}
                onChange={(e) => setTransferNote(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <button type="submit" className="w-full py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-lg">
                Post Internal Transfer
              </button>
            </form>
          </div>

          <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm">
            <div className="p-4 border-b border-slate-200">
              <h3 className="text-sm font-bold text-slate-900">Posted Cash, Bank Vouchers &amp; Transfers ({cashBankVouchers.length})</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-2.5">Date</th>
                    <th className="px-4 py-2.5">Voucher #</th>
                    <th className="px-4 py-2.5">Type</th>
                    <th className="px-4 py-2.5">Narration &amp; Journal Note</th>
                    <th className="px-4 py-2.5 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {cashBankVouchers.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                        No Cash/Bank vouchers posted yet.
                      </td>
                    </tr>
                  ) : (
                    cashBankVouchers.slice(0, 40).map((v) => (
                      <tr key={v.id}>
                        <td className="px-4 py-2.5">{v.date}</td>
                        <td className="px-4 py-2.5 font-mono font-semibold text-[#2450e6]">{v.entryNumber}</td>
                        <td className="px-4 py-2.5 font-medium">{v.voucherType || 'Cash/Bank'}</td>
                        <td className="px-4 py-2.5">
                          <div className="text-slate-800">{v.narration}</div>
                          {v.journalNote && <div className="text-[10px] text-slate-500 italic">Note: {v.journalNote}</div>}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono font-bold">{formatAccountingNPR(v.totalAmount)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (mode === 'cash_bank_books' || mode === 'cash_book' || mode === 'bank_book') {
    const listAccounts =
      mode === 'cash_book'
        ? cashBookAccounts
        : mode === 'bank_book'
          ? bankBookAccounts
          : financialAccounts;
    const dynamicButtons =
      listAccounts.length > 0
        ? listAccounts.map((acc) => ({
            code: acc.glAccountCode,
            label: `${acc.displayName} (${acc.glAccountCode})`,
            type: acc.accountType,
            sub: acc.accountType === 'bank' ? `${acc.bankName || ''} · ${maskAccountNumber(acc.accountNumber, canViewAccountNumber)}` : acc.code,
          }))
        : mode === 'cash_book'
          ? [{ code: '1010', label: 'Cash Book (1010)', type: 'cash' as const, sub: 'CASH-MAIN' }]
          : mode === 'bank_book'
            ? [
                { code: '1020', label: 'Bank Book (1020)', type: 'bank' as const, sub: 'BANK-NABIL' },
                { code: '1030', label: 'Fonepay (1030)', type: 'bank' as const, sub: 'BANK-FONEPAY' },
                { code: '1040', label: 'connectIPS (1040)', type: 'bank' as const, sub: 'BANK-NCHL' },
              ]
            : [
                { code: '1010', label: 'Cash Book (1010)', type: 'cash' as const, sub: 'CASH-MAIN' },
                { code: '1020', label: 'Bank Book (1020)', type: 'bank' as const, sub: 'BANK-NABIL' },
                { code: '1030', label: 'Fonepay (1030)', type: 'bank' as const, sub: 'BANK-FONEPAY' },
                { code: '1040', label: 'connectIPS (1040)', type: 'bank' as const, sub: 'BANK-NCHL' },
              ];
    const currentBookBtn = dynamicButtons.find((b) => b.code === bookAccountCode) || dynamicButtons[0];
    const isCashMode = mode === 'cash_book' || currentBookBtn?.type === 'cash';

    return (
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm">
        <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            {isCashMode ? (
              <Banknote className="w-5 h-5 text-[#2450e6]" />
            ) : (
              <Building2 className="w-5 h-5 text-[#2450e6]" />
            )}
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                {mode === 'cash_book'
                  ? `Cash Book — ${currentBookBtn?.label || `GL ${bookAccountCode}`}`
                  : mode === 'bank_book'
                    ? `Bank Book — ${currentBookBtn?.label || `GL ${bookAccountCode}`}`
                    : `${currentBookBtn?.label || `GL ${bookAccountCode}`}`}
              </h3>
              <p className="text-xs text-slate-500">
                Running daily balance ledger across all Manual &amp; IRD transactions · {currentBookBtn?.sub || ''}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {dynamicButtons.map((btn) => (
              <button
                key={btn.code}
                type="button"
                onClick={() => setBookAccountCode(btn.code)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                  bookAccountCode === btn.code
                    ? 'bg-[#2450e6] text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {btn.label}
              </button>
            ))}
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="px-4 py-2.5">Date</th>
                <th className="px-4 py-2.5">Voucher #</th>
                <th className="px-4 py-2.5">Particulars</th>
                <th className="px-4 py-2.5 text-right">Receipts (Dr)</th>
                <th className="px-4 py-2.5 text-right">Payments (Cr)</th>
                <th className="px-4 py-2.5 text-right">Running Balance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {bookRows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                    No movements recorded in GL {bookAccountCode}.
                  </td>
                </tr>
              ) : (
                bookRows.slice(0, 60).map((r) => (
                  <tr key={r.id}>
                    <td className="px-4 py-2">{r.date}</td>
                    <td className="px-4 py-2 font-mono font-semibold text-[#2450e6]">{r.voucher}</td>
                    <td className="px-4 py-2 text-slate-700">{r.narration}</td>
                    <td className="px-4 py-2 text-right font-mono text-emerald-700">
                      {r.debit > 0 ? formatAccountingNPR(r.debit) : '-'}
                    </td>
                    <td className="px-4 py-2 text-right font-mono text-rose-700">
                      {r.credit > 0 ? formatAccountingNPR(r.credit) : '-'}
                    </td>
                    <td className="px-4 py-2 text-right font-mono font-bold text-slate-900">
                      {formatAccountingNPR(r.running)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  if (mode === 'bank_recon') {
    const activeReconGlCode = selectedReconBank?.glAccountCode || '1020';
    const bankGlBalance = glAccounts.find((a) => a.accountCode === activeReconGlCode)?.currentBalance || 0;
    const filteredRecons = bankReconciliations.filter(
      (r) => !selectedReconBank || r.bankAccountCode === activeReconGlCode
    );
    const unreconciledVariance = round2(
      filteredRecons.reduce((s, r) => s + (r.reconciled ? 0 : r.bookAmount - r.bankAmount), 0)
    );
    return (
      <div className="space-y-4">
        {banner && (
          <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 px-4 py-2.5 rounded-xl text-xs font-medium">
            {banner}
          </div>
        )}
        {errorBanner && (
          <div className="bg-rose-50 border border-rose-200 text-rose-800 px-4 py-2.5 rounded-xl text-xs font-medium">
            {errorBanner}
          </div>
        )}
        <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="w-full md:w-96">
            <FinancialAccountSelector
              label="Select Bank Account for Reconciliation (Bank Accounts Only)"
              accounts={financialAccounts}
              filterType="bank"
              value={selectedReconBank?.id || ''}
              onChange={setReconBankAccountId}
              canViewAccountNumber={canViewAccountNumber}
            />
          </div>
          {selectedReconBank && (
            <div className="text-xs text-slate-600">
              <div className="font-semibold text-slate-900">{selectedReconBank.bankName} · {selectedReconBank.bankAccountType}</div>
              <div className="font-mono text-[11px]">
                A/C {maskAccountNumber(selectedReconBank.accountNumber, canViewAccountNumber)} · GL {selectedReconBank.glAccountCode}
              </div>
            </div>
          )}
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-[11px] font-semibold text-slate-500 uppercase">
              Bank Ledger Balance (GL {activeReconGlCode})
            </div>
            <div className="text-xl font-bold text-[#2450e6] mt-1 font-mono">{formatAccountingNPR(bankGlBalance)}</div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-[11px] font-semibold text-slate-500 uppercase">Matched Statement Items</div>
            <div className="text-xl font-bold text-emerald-700 mt-1">
              {filteredRecons.filter((r) => r.reconciled).length} / {filteredRecons.length}
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-[11px] font-semibold text-slate-500 uppercase">Unreconciled Variance</div>
            <div className="text-xl font-bold text-slate-900 mt-1 font-mono">{formatAccountingNPR(unreconciledVariance)}</div>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4 shadow-sm">
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <Landmark className="w-4 h-4 text-[#2450e6]" /> Bank Statement Reconciliation ({selectedReconBank?.displayName || 'Select Bank'})
          </h3>
          <form onSubmit={handleAddReconRow} className="grid grid-cols-1 md:grid-cols-5 gap-2">
            <input
              type="text"
              required
              placeholder="Cheque / Ref #"
              value={reconRef}
              onChange={(e) => setReconRef(e.target.value)}
              className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
            />
            <input
              type="text"
              placeholder="Statement Narration"
              value={reconDesc}
              onChange={(e) => setReconDesc(e.target.value)}
              className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
            />
            <input
              type="number"
              step="0.01"
              placeholder="Book Amount (NPR)"
              value={reconBookAmt}
              onChange={(e) => setReconBookAmt(e.target.value)}
              className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
            />
            <input
              type="number"
              step="0.01"
              placeholder="Bank Stmt Amount"
              value={reconBankAmt}
              onChange={(e) => setReconBankAmt(e.target.value)}
              className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
            />
            <button type="submit" className="px-3 py-2 bg-[#2450e6] text-white text-xs font-semibold rounded-lg">
              Add &amp; Match Line
            </button>
          </form>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="px-3 py-2">Date</th>
                  <th className="px-3 py-2">Reference</th>
                  <th className="px-3 py-2">Description</th>
                  <th className="px-3 py-2 text-right">Book</th>
                  <th className="px-3 py-2 text-right">Bank</th>
                  <th className="px-3 py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredRecons.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-3 py-6 text-center text-slate-400">
                      Add bank statement entries above to reconcile against GL {activeReconGlCode}.
                    </td>
                  </tr>
                ) : (
                  filteredRecons.map((r) => (
                    <tr key={r.id}>
                      <td className="px-3 py-2">{r.statementDate}</td>
                      <td className="px-3 py-2 font-mono font-semibold">{r.referenceNumber}</td>
                      <td className="px-3 py-2">{r.description}</td>
                      <td className="px-3 py-2 text-right font-mono">{formatAccountingNPR(r.bookAmount)}</td>
                      <td className="px-3 py-2 text-right font-mono">{formatAccountingNPR(r.bankAmount)}</td>
                      <td className="px-3 py-2">
                        <button
                          type="button"
                          onClick={() =>
                            onUpsertBankRecon?.({
                              ...r,
                              reconciled: !r.reconciled,
                              reconciledAt: !r.reconciled ? new Date().toISOString() : undefined,
                              reconciledBy: !r.reconciled ? currentUserName : undefined,
                            })
                          }
                          className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            r.reconciled ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'
                          }`}
                        >
                          {r.reconciled ? 'RECONCILED' : 'MARK MATCHED'}
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  // mode === 'cash_flow' (Cash Flow Statement + Merged Financial Reporting)
  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-3 shadow-sm">
        <div>
          <h3 className="text-base font-bold text-slate-900">
            Cash Flow Statement &amp; Merged Financial Reporting (FY {profile.fiscalYear})
          </h3>
          <p className="text-xs text-slate-500">
            Consolidated real-time Cash Flow, Profit &amp; Loss, and Balance Sheet from the shared double-entry ledger (Manual + IRD sources merged)
          </p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => handleExportMerged('excel')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 text-white text-xs font-semibold rounded-lg"
          >
            <Download className="w-3.5 h-3.5" /> Excel
          </button>
          <button
            type="button"
            onClick={() => handleExportMerged('word')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#2450e6] text-white text-xs font-semibold rounded-lg"
          >
            <Download className="w-3.5 h-3.5" /> Word
          </button>
          <button
            type="button"
            onClick={() => handleExportMerged('html')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-700 text-white text-xs font-semibold rounded-lg"
          >
            <Download className="w-3.5 h-3.5" /> HTML
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3 shadow-sm">
          <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <RefreshCw className="w-4 h-4 text-[#2450e6]" /> Statement of Cash Flows
          </h4>
          <div className="divide-y divide-slate-100 text-xs">
            <div className="py-2 flex justify-between">
              <span className="text-slate-600">Operating Cash Inflows (Receipts &amp; Cash Sales)</span>
              <span className="font-mono font-semibold text-emerald-700">
                {formatAccountingNPR(cashFlow.operatingCashInflow)}
              </span>
            </div>
            <div className="py-2 flex justify-between">
              <span className="text-slate-600">Operating Cash Outflows (Expenses &amp; Vendor Payments)</span>
              <span className="font-mono font-semibold text-rose-700">
                ({formatAccountingNPR(cashFlow.operatingCashOutflow)})
              </span>
            </div>
            <div className="py-2 flex justify-between font-bold bg-slate-50 px-2 rounded">
              <span>Net Cash from Operating Activities</span>
              <span className="font-mono">{formatAccountingNPR(cashFlow.netOperatingCashFlow)}</span>
            </div>
            <div className="py-2 flex justify-between">
              <span className="text-slate-600">Cash Flows from Investing Activities (Fixed Assets)</span>
              <span className="font-mono">{formatAccountingNPR(cashFlow.investingCashFlow)}</span>
            </div>
            <div className="py-2 flex justify-between">
              <span className="text-slate-600">Cash Flows from Financing Activities (Capital / Drawings)</span>
              <span className="font-mono">{formatAccountingNPR(cashFlow.financingCashFlow)}</span>
            </div>
            <div className="py-3 flex justify-between font-bold text-sm text-[#2450e6] bg-blue-50/70 px-2 rounded">
              <span>Ending Cash &amp; Bank Equivalents (1010–1040)</span>
              <span className="font-mono">{formatAccountingNPR(cashFlow.endingCashAndBankBalance)}</span>
            </div>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3 shadow-sm">
          <h4 className="text-sm font-bold text-slate-900">Merged Financial Position Snapshot</h4>
          <div className="divide-y divide-slate-100 text-xs">
            <div className="py-2 flex justify-between">
              <span className="text-slate-600">Total Operating Revenue (4000s)</span>
              <span className="font-mono font-semibold">{formatAccountingNPR(mergedMetrics.rev)}</span>
            </div>
            <div className="py-2 flex justify-between">
              <span className="text-slate-600">Total Direct Cost &amp; Overheads (5000s–6000s)</span>
              <span className="font-mono font-semibold">{formatAccountingNPR(mergedMetrics.exp)}</span>
            </div>
            <div className="py-2 flex justify-between font-bold bg-emerald-50/70 px-2 rounded text-emerald-800">
              <span>Net Operating Profit / (Loss)</span>
              <span className="font-mono">{formatAccountingNPR(mergedMetrics.netProfit)}</span>
            </div>
            <div className="py-2 flex justify-between">
              <span className="text-slate-600">Total Assets (Cash, Bank, AR, Inventory, Equipment)</span>
              <span className="font-mono font-semibold">{formatAccountingNPR(mergedMetrics.totalAssets)}</span>
            </div>
            <div className="py-2 flex justify-between">
              <span className="text-slate-600">Total Liabilities (AP, VAT Payable, Payroll, Advances)</span>
              <span className="font-mono font-semibold">{formatAccountingNPR(mergedMetrics.totalLiabilities)}</span>
            </div>
            <div className="py-2 flex justify-between font-bold bg-slate-50 px-2 rounded">
              <span>Total Equity + Retained Profit</span>
              <span className="font-mono">{formatAccountingNPR(mergedMetrics.totalEquity)}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
