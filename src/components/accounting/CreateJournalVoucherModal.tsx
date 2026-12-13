import React, { useState } from 'react';
import { GLAccount, GLJournalEntry } from '../../types';
import { X, Plus, Trash2, CheckCircle2, AlertCircle, BookOpen } from 'lucide-react';

interface CreateJournalVoucherModalProps {
  glAccounts: GLAccount[];
  existingEntriesCount: number;
  onSave: (entry: GLJournalEntry) => void;
  onClose: () => void;
}

interface JournalLineDraft {
  accountCode: string;
  accountName: string;
  debit: number;
  credit: number;
}

export const CreateJournalVoucherModal: React.FC<CreateJournalVoucherModalProps> = ({
  glAccounts,
  existingEntriesCount,
  onSave,
  onClose
}) => {
  const nextNumber = `JV-2081-${(existingEntriesCount + 1).toString().padStart(3, '0')}`;
  const [entryNumber, setEntryNumber] = useState(nextNumber);
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [sourceDocument, setSourceDocument] = useState('');
  const [narration, setNarration] = useState('');
  
  const [lines, setLines] = useState<JournalLineDraft[]>([
    {
      accountCode: glAccounts[0]?.accountCode || '1010',
      accountName: glAccounts[0]?.accountName || 'Cash in Hand',
      debit: 0,
      credit: 0
    },
    {
      accountCode: glAccounts[1]?.accountCode || '1020',
      accountName: glAccounts[1]?.accountName || 'Bank Account',
      debit: 0,
      credit: 0
    }
  ]);

  const handleAccountChange = (index: number, code: string) => {
    const acc = glAccounts.find(a => a.accountCode === code);
    if (!acc) return;
    const updated = [...lines];
    updated[index] = {
      ...updated[index],
      accountCode: acc.accountCode,
      accountName: acc.accountName
    };
    setLines(updated);
  };

  const handleAmountChange = (index: number, field: 'debit' | 'credit', value: number) => {
    const updated = [...lines];
    updated[index] = {
      ...updated[index],
      [field]: Math.max(0, value),
      // If debit is entered, credit should be 0, and vice versa
      ...(field === 'debit' && value > 0 ? { credit: 0 } : {}),
      ...(field === 'credit' && value > 0 ? { debit: 0 } : {})
    };
    setLines(updated);
  };

  const handleAddLine = () => {
    const defaultAcc = glAccounts[0];
    setLines([
      ...lines,
      {
        accountCode: defaultAcc ? defaultAcc.accountCode : '',
        accountName: defaultAcc ? defaultAcc.accountName : '',
        debit: 0,
        credit: 0
      }
    ]);
  };

  const handleRemoveLine = (index: number) => {
    if (lines.length <= 2) return;
    setLines(lines.filter((_, i) => i !== index));
  };

  const totalDebit = lines.reduce((acc, l) => acc + (Number(l.debit) || 0), 0);
  const totalCredit = lines.reduce((acc, l) => acc + (Number(l.credit) || 0), 0);
  const isBalanced = totalDebit > 0 && totalDebit === totalCredit;
  const difference = Math.abs(totalDebit - totalCredit);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isBalanced) return;
    if (!narration.trim()) return;

    const newEntry: GLJournalEntry = {
      id: `JV-${Date.now()}`,
      entryNumber,
      date,
      sourceDocument: sourceDocument.trim() || 'MANUAL-VOUCHER',
      narration: narration.trim(),
      totalAmount: totalDebit,
      lines: lines.map(l => ({
        accountCode: l.accountCode,
        accountName: l.accountName,
        debit: Number(l.debit) || 0,
        credit: Number(l.credit) || 0
      }))
    };

    onSave(newEntry);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 overflow-y-auto bg-[#0F172A]/40 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white w-full max-w-4xl rounded-2xl shadow-[0_24px_64px_-16px_rgba(16,24,40,0.18)] border border-[#E8EBF0] overflow-hidden flex flex-col max-h-[92vh]"
      >
        {/* Modal Header */}
        <div className="bg-white border-b border-[#ECEEF2] px-6 py-4 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[#EEF2FF] border border-[#C7D2FE] text-[#2450e6] flex items-center justify-center shrink-0">
              <BookOpen className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-[16px] font-bold text-[#111827] tracking-tight leading-tight">
                New General Journal Voucher
              </h3>
              <p className="text-xs text-[#6B7280] mt-0.5">
                Double-entry accounting — total debits must equal total credits
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-xl border border-[#E5E7EB] bg-white hover:bg-[#F8F9FB] text-[#6B7280] hover:text-[#111827] flex items-center justify-center transition cursor-pointer shrink-0"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Modal Form */}
        <form onSubmit={handleSubmit} className="flex flex-col flex-1 overflow-hidden text-xs text-[#111827]">
          <div className="p-6 space-y-5 overflow-y-auto flex-1 bg-[#F8F9FB]">
            {/* Voucher Header Info */}
            <div className="bg-white rounded-xl border border-[#E8EBF0] p-4 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#374151] mb-1.5">
                    Voucher #
                  </label>
                  <input
                    type="text"
                    value={entryNumber}
                    onChange={(e) => setEntryNumber(e.target.value)}
                    required
                    className="w-full px-3 py-2 bg-white border border-[#E5E7EB] rounded-xl font-mono font-semibold text-[#2450e6] text-xs outline-none focus:border-[#2450e6] focus:ring-2 focus:ring-[#2450e6]/15 transition"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#374151] mb-1.5">
                    Voucher Date
                  </label>
                  <input
                    type="date"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    required
                    className="w-full px-3 py-2 bg-white border border-[#E5E7EB] rounded-xl font-mono text-xs text-[#111827] outline-none focus:border-[#2450e6] focus:ring-2 focus:ring-[#2450e6]/15 transition"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#374151] mb-1.5">
                    Source Document #
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. INV-01, PO-02, NEA-081"
                    value={sourceDocument}
                    onChange={(e) => setSourceDocument(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-[#E5E7EB] rounded-xl font-mono text-xs text-[#111827] outline-none focus:border-[#2450e6] focus:ring-2 focus:ring-[#2450e6]/15 transition"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#374151] mb-1.5">
                  Narration / Description <span className="text-[#DC2626]">*</span>
                </label>
                <input
                  type="text"
                  placeholder="e.g. Paid workshop electricity bill via Nabil Bank Cheque"
                  value={narration}
                  onChange={(e) => setNarration(e.target.value)}
                  required
                  className="w-full px-3 py-2 bg-white border border-[#E5E7EB] rounded-xl text-xs text-[#111827] outline-none focus:border-[#2450e6] focus:ring-2 focus:ring-[#2450e6]/15 transition"
                />
              </div>
            </div>

            {/* Journal Lines Table */}
            <div className="bg-white rounded-xl border border-[#E8EBF0] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-[#111827]">
                  Debit &amp; Credit Ledger Lines
                </label>
                <button
                  type="button"
                  onClick={handleAddLine}
                  className="h-8 px-3 text-xs font-semibold text-[#2450e6] bg-[#EEF2FF] hover:bg-[#EAE6FF] rounded-lg border border-[#C7D2FE] transition flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Row</span>
                </button>
              </div>

              <div className="border border-[#E8EBF0] rounded-xl overflow-hidden">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="bg-[#F8F9FB] text-[#4B5563] font-semibold border-b border-[#E8EBF0]">
                      <th className="p-2.5">GL Account</th>
                      <th className="p-2.5 text-right w-36">Debit (NPR)</th>
                      <th className="p-2.5 text-right w-36">Credit (NPR)</th>
                      <th className="p-2.5 w-10 text-center"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#ECEEF2] bg-white">
                    {lines.map((line, idx) => (
                      <tr key={idx} className="hover:bg-[#F8F9FB]/70">
                        <td className="p-2">
                          <select
                            value={line.accountCode}
                            onChange={(e) => handleAccountChange(idx, e.target.value)}
                            className="w-full px-2.5 py-2 bg-white border border-[#E5E7EB] rounded-lg text-xs font-medium text-[#111827] outline-none focus:border-[#2450e6] focus:ring-2 focus:ring-[#2450e6]/15 transition"
                          >
                            {glAccounts.map((acc) => (
                              <option key={acc.accountCode} value={acc.accountCode}>
                                {acc.accountCode} - {acc.accountName} ({acc.category})
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="p-2 text-right">
                          <input
                            type="number"
                            min="0"
                            step="1"
                            placeholder="0"
                            value={line.debit || ''}
                            onChange={(e) => handleAmountChange(idx, 'debit', parseFloat(e.target.value) || 0)}
                            className="w-full text-right px-2.5 py-2 font-mono font-semibold bg-white border border-[#E5E7EB] rounded-lg text-xs text-[#111827] outline-none focus:border-[#2450e6] focus:ring-2 focus:ring-[#2450e6]/15 transition"
                          />
                        </td>
                        <td className="p-2 text-right">
                          <input
                            type="number"
                            min="0"
                            step="1"
                            placeholder="0"
                            value={line.credit || ''}
                            onChange={(e) => handleAmountChange(idx, 'credit', parseFloat(e.target.value) || 0)}
                            className="w-full text-right px-2.5 py-2 font-mono font-semibold bg-white border border-[#E5E7EB] rounded-lg text-xs text-[#111827] outline-none focus:border-[#2450e6] focus:ring-2 focus:ring-[#2450e6]/15 transition"
                          />
                        </td>
                        <td className="p-2 text-center">
                          {lines.length > 2 && (
                            <button
                              type="button"
                              onClick={() => handleRemoveLine(idx)}
                              className="p-1.5 text-[#9CA3AF] hover:text-[#DC2626] rounded-lg hover:bg-[#FEF2F2] transition cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="bg-[#F8F9FB] font-semibold border-t border-[#E8EBF0]">
                      <td className="p-2.5 text-right text-[#4B5563]">Totals (NPR):</td>
                      <td className="p-2.5 text-right font-mono font-bold text-[#111827] tabular-nums">
                        Rs. {totalDebit.toLocaleString()}
                      </td>
                      <td className="p-2.5 text-right font-mono font-bold text-[#111827] tabular-nums">
                        Rs. {totalCredit.toLocaleString()}
                      </td>
                      <td></td>
                    </tr>
                  </tfoot>
                </table>
              </div>

              {/* Balance Status Banner */}
              <div className={`p-3 rounded-xl flex items-center justify-between text-xs font-medium ${
                isBalanced
                  ? 'bg-[#ECFDF3] text-[#15803D] border border-[#BBF7D0]'
                  : 'bg-[#FEF2F2] text-[#B91C1C] border border-[#FECACA]'
              }`}>
                <div className="flex items-center gap-2">
                  {isBalanced ? (
                    <CheckCircle2 className="w-4 h-4 text-[#16A34A] shrink-0" />
                  ) : (
                    <AlertCircle className="w-4 h-4 text-[#DC2626] shrink-0" />
                  )}
                  <span>
                    {isBalanced
                      ? 'Voucher is balanced (Total Debits = Total Credits)'
                      : `Voucher is out of balance! Difference: Rs. ${difference.toLocaleString()} (Total Debits must equal Total Credits)`}
                  </span>
                </div>
                <span className="font-mono font-semibold text-xs tabular-nums">
                  Net: Rs. {difference.toLocaleString()}
                </span>
              </div>
            </div>
          </div>

          {/* Modal Actions */}
          <div className="bg-white border-t border-[#ECEEF2] px-6 py-4 flex items-center justify-end gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-4 border border-[#E5E7EB] bg-white text-[#374151] hover:bg-[#F8F9FB] rounded-xl font-semibold transition text-xs cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!isBalanced || !narration.trim()}
              className="h-9 px-5 bg-[#2450e6] hover:bg-[#1d42c4] disabled:bg-[#D1D5DB] disabled:cursor-not-allowed text-white rounded-xl font-semibold shadow-xs transition text-xs flex items-center gap-1.5 cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>Post Journal Voucher</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
