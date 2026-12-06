import React, { useMemo, useState } from 'react';
import {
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
  GLAccount,
  GLJournalEntry,
  Invoice,
  ManualInvoiceRecord,
  PurchaseOrder,
  WorkshopProfile,
} from '../../types';
import {
  buildBankOrCashVoucherJournalEntry,
  computeCashFlowStatement,
  formatAccountingNPR,
  generateUniqueId,
  round2,
} from '../../utils/accountingEngine';
import { exportTableToExcel, exportTableToHtml, exportTableToWord } from '../../utils/documentExport';

interface FinancialAccountingExtrasPanelProps {
  mode: 'cash_bank_vouchers' | 'cash_bank_books' | 'bank_recon' | 'cash_flow';
  profile: WorkshopProfile;
  glAccounts: GLAccount[];
  journalEntries: GLJournalEntry[];
  bankReconciliations: BankReconciliationEntry[];
  invoices: Invoice[];
  manualInvoices: ManualInvoiceRecord[];
  purchaseOrders: PurchaseOrder[];
  currentUserName?: string;
  onAddJournalEntry?: (entry: GLJournalEntry) => void;
  onUpsertBankRecon?: (entry: BankReconciliationEntry) => void;
}

export const FinancialAccountingExtrasPanel: React.FC<FinancialAccountingExtrasPanelProps> = ({
  mode,
  profile,
  glAccounts,
  journalEntries,
  bankReconciliations,
  invoices,
  manualInvoices,
  currentUserName = 'Accountant',
  onAddJournalEntry,
  onUpsertBankRecon,
}) => {
  const [banner, setBanner] = useState<string | null>(null);

  // Cash & Bank Voucher Form
  const [vType, setVType] = useState<'Cash Receipt' | 'Cash Payment' | 'Bank Receipt' | 'Bank Payment'>('Bank Receipt');
  const [cashBankCode, setCashBankCode] = useState('1020');
  const [counterCode, setCounterCode] = useState('1100');
  const [vDate, setVDate] = useState(new Date().toISOString().slice(0, 10));
  const [vParty, setVParty] = useState('');
  const [vAmount, setVAmount] = useState('');
  const [vNarration, setVNarration] = useState('');
  const [vJournalNote, setVJournalNote] = useState('');

  // Cash / Bank Book selector
  const [bookAccountCode, setBookAccountCode] = useState<'1010' | '1020' | '1030' | '1040'>('1010');

  // Bank recon quick entry
  const [reconRef, setReconRef] = useState('');
  const [reconDesc, setReconDesc] = useState('');
  const [reconBookAmt, setReconBookAmt] = useState('');
  const [reconBankAmt, setReconBankAmt] = useState('');

  const cashFlow = useMemo(
    () => computeCashFlowStatement(glAccounts, journalEntries),
    [glAccounts, journalEntries]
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
    if (!onAddJournalEntry || !vParty.trim()) return;
    const amt = round2(Number(vAmount) || 0);
    if (amt <= 0) return;

    const cbAcc = glAccounts.find((a) => a.accountCode === cashBankCode) || {
      accountCode: cashBankCode,
      accountName: cashBankCode === '1010' ? 'Cash in Hand (Cashier Drawer)' : 'Nabil Bank Ltd. - Current Account',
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
      onAddJournalEntry(entry);
      setVParty('');
      setVAmount('');
      setVNarration('');
      setVJournalNote('');
      setBanner(`Posted balanced ${vType} voucher ${entry.entryNumber} (${formatAccountingNPR(amt)}) to General Ledger.`);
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
            id: `${e.id}-${l.accountCode}`,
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
    if (!onUpsertBankRecon || !reconRef.trim()) return;
    const bookAmt = round2(Number(reconBookAmt) || 0);
    const bankAmt = round2(Number(reconBankAmt) || 0);
    onUpsertBankRecon({
      id: generateUniqueId('BREC'),
      bankAccountCode: '1020',
      bankAccountName: 'Nabil Bank Ltd. - Current Account',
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
    setBanner('Bank statement line added to reconciliation schedule.');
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
        e.documentSource === 'bank_voucher' ||
        e.documentSource === 'cashier_voucher'
    );

    return (
      <div className="space-y-4">
        {banner && (
          <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 px-4 py-2.5 rounded-xl text-xs font-medium flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4" /> {banner}
          </div>
        )}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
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
                  setCashBankCode(next.startsWith('Cash') ? '1010' : '1020');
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
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Cash / Bank Account</label>
              <select
                value={cashBankCode}
                onChange={(e) => setCashBankCode(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              >
                <option value="1010">1010 — Cash in Hand (Cashier Drawer)</option>
                <option value="1020">1020 — Nabil Bank Ltd. Current Account</option>
                <option value="1030">1030 — Fonepay Settlement Clearing</option>
                <option value="1040">1040 — NepalPay / connectIPS Clearing</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Offsetting GL Account</label>
              <select
                value={counterCode}
                onChange={(e) => setCounterCode(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              >
                {glAccounts
                  .filter((a) => !['1010', '1020', '1030', '1040'].includes(a.accountCode))
                  .map((a) => (
                    <option key={a.accountCode} value={a.accountCode}>
                      {a.accountCode} — {a.accountName}
                    </option>
                  ))}
              </select>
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

          <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm">
            <div className="p-4 border-b border-slate-200">
              <h3 className="text-sm font-bold text-slate-900">Posted Cash &amp; Bank Vouchers ({cashBankVouchers.length})</h3>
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

  if (mode === 'cash_bank_books') {
    return (
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm">
        <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            {bookAccountCode === '1010' ? (
              <Banknote className="w-5 h-5 text-[#2450e6]" />
            ) : (
              <Building2 className="w-5 h-5 text-[#2450e6]" />
            )}
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                {bookAccountCode === '1010' ? 'Cash Book (GL 1010)' : `Bank / Digital Clearing Book (GL ${bookAccountCode})`}
              </h3>
              <p className="text-xs text-slate-500">Running daily balance ledger across all Manual &amp; IRD transactions</p>
            </div>
          </div>
          <div className="flex gap-1.5">
            {(
              [
                { code: '1010', label: 'Cash Book (1010)' },
                { code: '1020', label: 'Bank Book (1020)' },
                { code: '1030', label: 'Fonepay (1030)' },
                { code: '1040', label: 'connectIPS (1040)' },
              ] as const
            ).map((btn) => (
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
    const bankGlBalance = glAccounts.find((a) => a.accountCode === '1020')?.currentBalance || 0;
    const unreconciledVariance = round2(
      bankReconciliations.reduce((s, r) => s + (r.reconciled ? 0 : r.bookAmount - r.bankAmount), 0)
    );
    return (
      <div className="space-y-4">
        {banner && (
          <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 px-4 py-2.5 rounded-xl text-xs font-medium">
            {banner}
          </div>
        )}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-[11px] font-semibold text-slate-500 uppercase">Bank Ledger Balance (GL 1020)</div>
            <div className="text-xl font-bold text-[#2450e6] mt-1 font-mono">{formatAccountingNPR(bankGlBalance)}</div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-[11px] font-semibold text-slate-500 uppercase">Matched Statement Items</div>
            <div className="text-xl font-bold text-emerald-700 mt-1">
              {bankReconciliations.filter((r) => r.reconciled).length} / {bankReconciliations.length}
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-[11px] font-semibold text-slate-500 uppercase">Unreconciled Variance</div>
            <div className="text-xl font-bold text-slate-900 mt-1 font-mono">{formatAccountingNPR(unreconciledVariance)}</div>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4 shadow-sm">
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <Landmark className="w-4 h-4 text-[#2450e6]" /> Bank Statement Reconciliation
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
                {bankReconciliations.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-3 py-6 text-center text-slate-400">
                      Add bank statement entries above to reconcile against GL 1020.
                    </td>
                  </tr>
                ) : (
                  bankReconciliations.map((r) => (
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
