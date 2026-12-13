import React, { useState } from 'react';
import { GLAccount } from '../../types';
import { X, Plus, CheckCircle2, BookOpen } from 'lucide-react';

interface CreateGLAccountModalProps {
  existingAccounts: GLAccount[];
  onSave: (account: GLAccount) => void;
  onClose: () => void;
}

export const CreateGLAccountModal: React.FC<CreateGLAccountModalProps> = ({
  existingAccounts,
  onSave,
  onClose
}) => {
  const [accountCode, setAccountCode] = useState('');
  const [accountName, setAccountName] = useState('');
  const [category, setCategory] = useState<'Asset' | 'Liability' | 'Equity' | 'Revenue' | 'Expense'>('Expense');
  const [subCategory, setSubCategory] = useState('Operating Expenses');
  const [openingBalance, setOpeningBalance] = useState<number>(0);

  const isCodeTaken = existingAccounts.some(a => a.accountCode.trim() === accountCode.trim());

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!accountCode.trim() || !accountName.trim() || isCodeTaken) return;

    const newAccount: GLAccount = {
      accountCode: accountCode.trim(),
      accountName: accountName.trim(),
      category,
      subCategory: subCategory.trim() || category,
      currentBalance: Number(openingBalance) || 0
    };

    onSave(newAccount);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 overflow-y-auto bg-[#0F172A]/40 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-white w-full max-w-lg rounded-2xl shadow-[0_24px_64px_-16px_rgba(16,24,40,0.18)] border border-[#E8EBF0] overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="bg-white border-b border-[#ECEEF2] px-6 py-4 flex items-center justify-between gap-3">
          <div className="flex items-center space-x-3">
            <div className="w-10 h-10 rounded-xl bg-[#F4F2FF] border border-[#E4DEFF] text-[#6347F5] flex items-center justify-center shrink-0">
              <BookOpen className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-[16px] font-bold text-[#111827] tracking-tight leading-tight">
                Add New GL Account
              </h3>
              <p className="text-xs text-[#6B7280] mt-0.5">
                Chart of Accounts Ledger Definition
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close GL account modal"
            className="w-9 h-9 rounded-xl border border-[#E5E7EB] bg-white hover:bg-[#F8F9FB] text-[#6B7280] hover:text-[#111827] flex items-center justify-center transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Modal Form */}
        <form onSubmit={handleSubmit} className="text-xs text-[#111827]">
          <div className="p-6 bg-[#F8F9FB]">
            <div className="bg-white rounded-xl border border-[#E8EBF0] p-5 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#374151] mb-1.5">
                  Account Code <span className="text-[#DC2626]">*</span>
                </label>
                <input
                  type="text"
                  placeholder="e.g. 1050, 2030, 6020"
                  value={accountCode}
                  onChange={(e) => setAccountCode(e.target.value)}
                  required
                  className={`w-full px-3 py-2 bg-white border rounded-xl font-mono font-bold text-xs outline-none ${
                    isCodeTaken
                      ? 'border-[#DC2626] text-[#DC2626] focus:ring-2 focus:ring-[#DC2626]/15'
                      : 'border-[#E5E7EB] text-[#111827] focus:border-[#6347F5] focus:ring-2 focus:ring-[#6347F5]/15'
                  }`}
                />
                {isCodeTaken && (
                  <p className="text-[11px] text-[#DC2626] font-semibold mt-1">
                    This account code is already registered. Please use a unique code.
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#374151] mb-1.5">
                  GL Account Name <span className="text-[#DC2626]">*</span>
                </label>
                <input
                  type="text"
                  placeholder="e.g. Global IME Bank Ltd. - Current A/C"
                  value={accountName}
                  onChange={(e) => setAccountName(e.target.value)}
                  required
                  className="w-full px-3 py-2 bg-white border border-[#E5E7EB] rounded-xl text-xs text-[#111827] outline-none focus:border-[#6347F5] focus:ring-2 focus:ring-[#6347F5]/15"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#374151] mb-1.5">
                    Category
                  </label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as any)}
                    className="w-full px-3 py-2 bg-white border border-[#E5E7EB] rounded-xl text-xs font-semibold text-[#111827] outline-none focus:border-[#6347F5] focus:ring-2 focus:ring-[#6347F5]/15"
                  >
                    <option value="Asset">Asset</option>
                    <option value="Liability">Liability</option>
                    <option value="Equity">Equity</option>
                    <option value="Revenue">Revenue</option>
                    <option value="Expense">Expense</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#374151] mb-1.5">
                    Sub-Category
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Current Assets, Bank"
                    value={subCategory}
                    onChange={(e) => setSubCategory(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-[#E5E7EB] rounded-xl text-xs text-[#111827] outline-none focus:border-[#6347F5] focus:ring-2 focus:ring-[#6347F5]/15"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#374151] mb-1.5">
                  Opening Balance (NPR)
                </label>
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={openingBalance}
                  onChange={(e) => setOpeningBalance(parseFloat(e.target.value) || 0)}
                  className="w-full px-3 py-2 bg-white border border-[#E5E7EB] rounded-xl font-mono text-xs text-[#111827] outline-none focus:border-[#6347F5] focus:ring-2 focus:ring-[#6347F5]/15"
                />
              </div>
            </div>
          </div>

          {/* Modal Actions */}
          <div className="flex items-center justify-end space-x-2.5 px-6 py-4 bg-white border-t border-[#ECEEF2]">
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-4 border border-[#E5E7EB] bg-white text-[#374151] hover:bg-[#F8F9FB] rounded-xl font-semibold transition text-xs cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!accountCode.trim() || !accountName.trim() || isCodeTaken}
              className="h-9 px-5 bg-[#6347F5] hover:bg-[#5236E0] disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-xl font-semibold shadow-xs transition text-xs flex items-center space-x-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Add Account</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
