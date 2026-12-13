import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Banknote,
  Building2,
  CheckCircle2,
  Edit3,
  Eye,
  EyeOff,
  Lock,
  Plus,
  Power,
  Trash2,
  X,
} from 'lucide-react';
import {
  BankAccountSubType,
  FinancialAccount,
  FinancialAccountType,
  GLAccount,
  NEPAL_BANK_MASTER_LIST,
} from '../../types';
import {
  FinancialAccountInput,
  maskAccountNumber,
} from '../../utils/allocationEngine';
import { formatAccountingNPR, round2 } from '../../utils/accountingEngine';
import { useWorkspaceRecordLock } from '../../context/ConcurrencyContext';
import { RecordLockBanner } from '../common/RecordLockBanner';

export interface FinancialAccountsPanelProps {
  financialAccounts: FinancialAccount[];
  glAccounts: GLAccount[];
  canManage?: boolean;
  canViewAccountNumber?: boolean;
  onSaveAccount: (
    input: FinancialAccountInput,
    existingId?: string
  ) => { success: boolean; error?: string };
  onToggleActive: (accountId: string) => { success: boolean; error?: string };
  onDeleteAccount?: (accountId: string) => { success: boolean; error?: string };
}

export const FinancialAccountsPanel: React.FC<FinancialAccountsPanelProps> = ({
  financialAccounts = [],
  glAccounts = [],
  canManage = false,
  canViewAccountNumber = false,
  onSaveAccount,
  onToggleActive,
  onDeleteAccount,
}) => {
  const [filterType, setFilterType] = useState<'all' | 'cash' | 'bank'>('all');
  const [showInactive, setShowInactive] = useState(true);
  const [revealNumbers, setRevealNumbers] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState<FinancialAccount | null>(null);

  // Form state
  const [accountType, setAccountType] = useState<FinancialAccountType>('cash');
  const [displayName, setDisplayName] = useState('');
  const [code, setCode] = useState('');
  const [bankName, setBankName] = useState<string>('');
  const [accountName, setAccountName] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [bankAccountType, setBankAccountType] = useState<BankAccountSubType>('Current');
  const [currencyCode, setCurrencyCode] = useState('NPR');
  const [existingGlAccountCode, setExistingGlAccountCode] = useState('');

  const [banner, setBanner] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const accountEditLock = useWorkspaceRecordLock({
    recordType: 'financial_account',
    recordId: editingAccount?.id,
    recordLabel: editingAccount ? `${editingAccount.displayName} (${editingAccount.code})` : '',
    enabled: isModalOpen && Boolean(editingAccount),
  });

  const liveEditingAccount = useMemo(
    () => (editingAccount ? financialAccounts.find((a) => a.id === editingAccount.id) || null : null),
    [editingAccount, financialAccounts]
  );

  const isStaleAccount = Boolean(
    editingAccount &&
      liveEditingAccount &&
      (liveEditingAccount.version ?? 0) > (editingAccount.version ?? 0)
  );

  const glBalanceByCode = useMemo(() => {
    const map = new Map<string, number>();
    (glAccounts || []).forEach((g) => map.set(g.accountCode, round2(g.currentBalance || 0)));
    return map;
  }, [glAccounts]);

  const unlinkedAssetGlAccounts = useMemo(() => {
    const linked = new Set((financialAccounts || []).map((a) => a.glAccountCode));
    return (glAccounts || []).filter(
      (g) => g.category === 'Asset' && g.accountCode.startsWith('10') && !linked.has(g.accountCode)
    );
  }, [glAccounts, financialAccounts]);

  const stats = useMemo(() => {
    const cashList = (financialAccounts || []).filter((a) => a.accountType === 'cash');
    const bankList = (financialAccounts || []).filter((a) => a.accountType === 'bank');
    const cashTotal = round2(
      cashList.reduce((s, a) => s + (glBalanceByCode.get(a.glAccountCode) || 0), 0)
    );
    const bankTotal = round2(
      bankList.reduce((s, a) => s + (glBalanceByCode.get(a.glAccountCode) || 0), 0)
    );
    return {
      cashCount: cashList.length,
      bankCount: bankList.length,
      cashTotal,
      bankTotal,
      activeCount: (financialAccounts || []).filter((a) => a.isActive).length,
    };
  }, [financialAccounts, glBalanceByCode]);

  const visibleAccounts = useMemo(() => {
    return (financialAccounts || []).filter((acc) => {
      if (!showInactive && !acc.isActive) return false;
      if (filterType !== 'all' && acc.accountType !== filterType) return false;
      return true;
    });
  }, [financialAccounts, filterType, showInactive]);

  const openCreateModal = (initialType: FinancialAccountType) => {
    setEditingAccount(null);
    setAccountType(initialType);
    setDisplayName('');
    setCode('');
    setBankName('');
    setAccountName('');
    setAccountNumber('');
    setBankAccountType('Current');
    setCurrencyCode('NPR');
    setExistingGlAccountCode('');
    setErrorMsg(null);
    setIsModalOpen(true);
  };

  const openEditModal = (acc: FinancialAccount) => {
    setEditingAccount(acc);
    setAccountType(acc.accountType);
    setDisplayName(acc.displayName);
    setCode(acc.code);
    setBankName(acc.bankName || '');
    setAccountName(acc.accountName || '');
    setAccountNumber(acc.accountNumber || '');
    setBankAccountType(acc.bankAccountType || 'Current');
    setCurrencyCode(acc.currencyCode || 'NPR');
    setExistingGlAccountCode('');
    setErrorMsg(null);
    setIsModalOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const resolvedBankName = bankName.trim();
    const payload: FinancialAccountInput =
      accountType === 'cash'
        ? {
            accountType: 'cash',
            displayName: displayName.trim(),
            code: code.trim().toUpperCase(),
            currencyCode: 'NPR',
            ...(existingGlAccountCode ? { existingGlAccountCode } : {}),
          }
        : {
            accountType: 'bank',
            displayName: displayName.trim(),
            code: code.trim().toUpperCase(),
            bankName: resolvedBankName,
            accountName: accountName.trim(),
            accountNumber: accountNumber.trim(),
            bankAccountType,
            currencyCode: (currencyCode || 'NPR').trim().toUpperCase(),
            ...(existingGlAccountCode ? { existingGlAccountCode } : {}),
          };

    const res = onSaveAccount(payload, editingAccount?.id);
    if (!res.success) {
      setErrorMsg(res.error || 'Could not save account.');
      return;
    }
    setBanner(
      editingAccount
        ? `Updated ${accountType === 'cash' ? 'Cash' : 'Bank'} account "${payload.displayName}" (${payload.code}).`
        : `Created ${accountType === 'cash' ? 'Cash' : 'Bank'} account "${payload.displayName}" (${payload.code}) with 1:1 Chart of Accounts linkage.`
    );
    setIsModalOpen(false);
  };

  return (
    <div className="space-y-4">
      {/* Compact Sub-Tab Header & Action Bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 bg-white border border-slate-200 rounded-xl px-4 py-3">
        <h2 className="text-base font-bold text-slate-900">Cash &amp; Bank Accounts</h2>
        <div className="flex flex-wrap items-center gap-2">
          {canViewAccountNumber && (
            <button
              type="button"
              onClick={() => setRevealNumbers((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              {revealNumbers ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              {revealNumbers ? 'Mask A/C Numbers' : 'Reveal A/C Numbers'}
            </button>
          )}
          {canManage && (
            <>
              <button
                type="button"
                onClick={() => openCreateModal('cash')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Cash Account
              </button>
              <button
                type="button"
                onClick={() => openCreateModal('bank')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#2450e6] text-white hover:bg-[#1e40af] cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Bank Account
              </button>
            </>
          )}
        </div>
      </div>

      {banner && (
        <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
            <span>{banner}</span>
          </div>
          <button type="button" onClick={() => setBanner(null)} className="text-emerald-700 hover:text-emerald-900 cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {errorMsg && !isModalOpen && (
        <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
            <span>{errorMsg}</span>
          </div>
          <button type="button" onClick={() => setErrorMsg(null)} className="text-red-700 cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Cash Accounts ({stats.cashCount})</span>
            <Banknote className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-lg font-bold font-mono tabular-nums text-slate-900 mt-1">
            {formatAccountingNPR(stats.cashTotal)}
          </div>
          <p className="text-[11px] text-slate-500 mt-0.5">Used in Cashier Day Book &amp; Cash Book</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Bank Accounts ({stats.bankCount})</span>
            <Building2 className="w-4 h-4 text-[#2450e6]" />
          </div>
          <div className="text-lg font-bold font-mono tabular-nums text-slate-900 mt-1">
            {formatAccountingNPR(stats.bankTotal)}
          </div>
          <p className="text-[11px] text-slate-500 mt-0.5">Used in Bank Book &amp; Bank Reconciliation</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Combined Liquidity ({stats.activeCount} Active)</span>
            <Lock className="w-4 h-4 text-slate-400" />
          </div>
          <div className="text-lg font-bold font-mono tabular-nums text-slate-900 mt-1">
            {formatAccountingNPR(round2(stats.cashTotal + stats.bankTotal))}
          </div>
          <p className="text-[11px] text-slate-500 mt-0.5">1:1 linked to Chart of Accounts</p>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
          {(['all', 'cash', 'bank'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setFilterType(t)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition cursor-pointer ${
                filterType === t ? 'bg-[#2450e6] text-white' : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              {t === 'all' ? 'All Accounts' : t === 'cash' ? 'Cash Only' : 'Bank Only'}
            </button>
          ))}
        </div>
        <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
          <input
            type="checkbox"
            checked={showInactive}
            onChange={(e) => setShowInactive(e.target.checked)}
            className="rounded border-slate-300"
          />
          Show deactivated accounts
        </label>
      </div>

      {/* Accounts Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <th className="px-4 py-2.5">Type</th>
                <th className="px-4 py-2.5">Display Name &amp; Code</th>
                <th className="px-4 py-2.5">Bank / Account Info</th>
                <th className="px-4 py-2.5">Linked GL Account</th>
                <th className="px-4 py-2.5 text-right">GL Balance</th>
                <th className="px-4 py-2.5">Status</th>
                {canManage && <th className="px-4 py-2.5 text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {visibleAccounts.length === 0 ? (
                <tr>
                  <td colSpan={canManage ? 7 : 6} className="px-4 py-8 text-center text-slate-500">
                    No financial accounts found matching the selected filter.
                  </td>
                </tr>
              ) : (
                visibleAccounts.map((acc) => {
                  const bal = glBalanceByCode.get(acc.glAccountCode) || 0;
                  return (
                    <tr key={acc.id} className={!acc.isActive ? 'bg-slate-50/70 opacity-75' : 'hover:bg-slate-50'}>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded font-semibold text-[11px] ${
                            acc.accountType === 'cash'
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-blue-50 text-[#2450e6] border border-blue-200'
                          }`}
                        >
                          {acc.accountType === 'cash' ? <Banknote className="w-3 h-3" /> : <Building2 className="w-3 h-3" />}
                          {acc.accountType === 'cash' ? 'Cash' : 'Bank'}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-900">{acc.displayName}</div>
                        <div className="font-mono text-[11px] text-slate-500">{acc.code} · {acc.currencyCode || 'NPR'}</div>
                      </td>
                      <td className="px-4 py-3 text-slate-600">
                        {acc.accountType === 'cash' ? (
                          <span className="text-slate-400 italic">Cash Counter (No bank details)</span>
                        ) : (
                          <div>
                            <div className="font-medium text-slate-800">
                              {acc.bankName} · <span className="text-slate-500">{acc.bankAccountType || 'Current'}</span>
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {acc.accountName} ·{' '}
                              <span className="font-mono">
                                {maskAccountNumber(acc.accountNumber, canViewAccountNumber && revealNumbers)}
                              </span>
                            </div>
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <span className="font-mono font-semibold text-slate-800">{acc.glAccountCode}</span>
                        <div className="text-[11px] text-slate-500 truncate max-w-[200px]">{acc.glAccountName}</div>
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-slate-900">
                        {formatAccountingNPR(bal)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-col gap-0.5">
                          <span
                            className={`inline-flex w-fit px-2 py-0.5 rounded text-[11px] font-semibold ${
                              acc.isActive ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-200 text-slate-600'
                            }`}
                          >
                            {acc.isActive ? 'Active' : 'Deactivated'}
                          </span>
                          {acc.hasTransactions && (
                            <span className="text-[10px] text-slate-500">Has posted txns</span>
                          )}
                        </div>
                      </td>
                      {canManage && (
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openEditModal(acc)}
                              className="p-1.5 rounded-md text-slate-600 hover:bg-slate-100 hover:text-[#2450e6] cursor-pointer"
                              title="Edit account"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setErrorMsg(null);
                                const res = onToggleActive(acc.id);
                                if (!res.success) setErrorMsg(res.error || 'Could not update status.');
                                else setBanner(`${acc.isActive ? 'Deactivated' : 'Activated'} "${acc.displayName}".`);
                              }}
                              className="p-1.5 rounded-md text-slate-600 hover:bg-amber-50 hover:text-amber-700 cursor-pointer"
                              title={acc.isActive ? 'Deactivate account' : 'Reactivate account'}
                            >
                              <Power className="w-3.5 h-3.5" />
                            </button>
                            {onDeleteAccount && (
                              <button
                                type="button"
                                disabled={acc.hasTransactions}
                                onClick={() => {
                                  setErrorMsg(null);
                                  const res = onDeleteAccount(acc.id);
                                  if (!res.success) setErrorMsg(res.error || 'Cannot delete account.');
                                  else setBanner(`Deleted unused account "${acc.displayName}".`);
                                }}
                                className="p-1.5 rounded-md text-slate-600 hover:bg-red-50 hover:text-red-600 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                                title={
                                  acc.hasTransactions
                                    ? 'Accounts with transactions cannot be deleted — deactivate instead'
                                    : 'Delete unused account'
                                }
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create / Edit Modal */}
      {isModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/40 backdrop-blur-[2px] p-4"
          onClick={() => setIsModalOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl border border-[#E8EBF0] shadow-[0_24px_64px_-16px_rgba(16,24,40,0.18)] w-full max-w-2xl overflow-hidden flex flex-col max-h-[90vh]"
          >
            <div className="flex items-center justify-between gap-4 px-6 py-4 border-b border-[#ECEEF2] bg-white shrink-0">
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-[#F4F2FF] border border-[#E4DEFF] text-[#6347F5] flex items-center justify-center shrink-0">
                  {accountType === 'cash' ? <Banknote className="w-5 h-5" /> : <Building2 className="w-5 h-5" />}
                </div>
                <div className="min-w-0">
                  <h3 className="text-[16px] font-bold text-[#111827] tracking-tight leading-tight">
                    {editingAccount
                      ? `Edit ${editingAccount.accountType === 'cash' ? 'Cash' : 'Bank'} Account`
                      : `New ${accountType === 'cash' ? 'Cash' : 'Bank'} Account`}
                  </h3>
                  <p className="text-xs text-[#6B7280] mt-0.5">
                    Configure workshop treasury account details and Chart of Accounts linkage
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="w-9 h-9 rounded-xl border border-[#E5E7EB] bg-white hover:bg-[#F8F9FB] text-[#6B7280] hover:text-[#111827] flex items-center justify-center transition cursor-pointer shrink-0"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="flex flex-col flex-1 overflow-hidden">
              <div className="p-6 space-y-4 overflow-y-auto flex-1 bg-[#F8F9FB]">
                {editingAccount && (
                  <RecordLockBanner
                    isLockedByOther={accountEditLock.isLockedByOther}
                    lockHolder={accountEditLock.lockHolder}
                    canTakeOver={accountEditLock.canTakeOver}
                    onTakeOver={accountEditLock.takeOverLock}
                    isStaleVersion={isStaleAccount}
                    staleModifiedBy={liveEditingAccount?.lastModifiedBy}
                    staleModifiedByRole={liveEditingAccount?.lastModifiedByRole}
                    onReloadLatest={
                      liveEditingAccount ? () => openEditModal(liveEditingAccount) : undefined
                    }
                  />
                )}
                {errorMsg && (
                  <div className="flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#B91C1C]">
                    <AlertCircle className="w-4 h-4 shrink-0 text-[#DC2626]" />
                    <span>{errorMsg}</span>
                  </div>
                )}

                <div className="bg-white rounded-xl border border-[#E8EBF0] p-4 space-y-4">
                  {/* Account Type Toggle */}
                  <div>
                    <label className="block text-xs font-semibold text-[#374151] mb-1.5">
                      Account Category
                      {editingAccount?.hasTransactions && (
                        <span className="ml-2 text-[#D97706] font-normal">(Locked after transactions)</span>
                      )}
                    </label>
                    <div className="grid grid-cols-2 gap-2.5">
                      {(['cash', 'bank'] as const).map((t) => (
                        <button
                          key={t}
                          type="button"
                          disabled={Boolean(editingAccount?.hasTransactions)}
                          onClick={() => setAccountType(t)}
                          className={`flex items-center justify-center gap-2 px-3 py-2.5 text-xs font-semibold rounded-xl border transition cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${
                            accountType === t
                              ? 'bg-[#F4F2FF] border-[#6347F5] text-[#6347F5]'
                              : 'bg-white border-[#E5E7EB] text-[#4B5563] hover:bg-[#F8F9FB]'
                          }`}
                        >
                          {t === 'cash' ? <Banknote className="w-4 h-4" /> : <Building2 className="w-4 h-4" />}
                          {t === 'cash' ? 'Cash Account' : 'Bank Account'}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Common Fields: Display Name & Code */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label className="block text-xs font-semibold text-[#374151] mb-1.5">
                        Display Name <span className="text-[#DC2626]">*</span>
                      </label>
                      <input
                        type="text"
                        required
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        placeholder={accountType === 'cash' ? 'e.g. Main Cash Counter' : 'e.g. Nabil Operations'}
                        className="w-full px-3 py-2 text-xs bg-white border border-[#E5E7EB] rounded-xl text-[#111827] outline-none focus:border-[#6347F5] focus:ring-2 focus:ring-[#6347F5]/15 transition"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#374151] mb-1.5">
                        Code (Unique per Tenant) <span className="text-[#DC2626]">*</span>
                      </label>
                      <input
                        type="text"
                        required
                        value={code}
                        onChange={(e) => setCode(e.target.value.toUpperCase())}
                        placeholder={accountType === 'cash' ? 'e.g. CASH-MAIN' : 'e.g. BNK-NABIL'}
                        className="w-full px-3 py-2 text-xs font-mono bg-white border border-[#E5E7EB] rounded-xl text-[#111827] outline-none focus:border-[#6347F5] focus:ring-2 focus:ring-[#6347F5]/15 transition"
                      />
                    </div>
                  </div>
                </div>

                {/* Bank-Only Fields */}
                {accountType === 'bank' && (
                  <div className="bg-white rounded-xl border border-[#E8EBF0] p-4 space-y-3.5">
                    <p className="text-xs font-bold text-[#111827]">
                      Bank Details &amp; Account Info
                    </p>
                    <div>
                      <label className="block text-xs font-semibold text-[#374151] mb-1.5">
                        Bank Name <span className="text-[#DC2626]">*</span>
                      </label>
                      <input
                        type="text"
                        required
                        list="tenant-bank-name-suggestions"
                        value={bankName}
                        onChange={(e) => setBankName(e.target.value)}
                        placeholder="Enter any bank or financial institution name"
                        className="w-full px-3 py-2 text-xs border border-[#E5E7EB] rounded-xl bg-white text-[#111827] outline-none focus:border-[#6347F5] focus:ring-2 focus:ring-[#6347F5]/15 transition"
                      />
                      <datalist id="tenant-bank-name-suggestions">
                        {NEPAL_BANK_MASTER_LIST.map((b) => (
                          <option key={b} value={b} />
                        ))}
                      </datalist>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      <div>
                        <label className="block text-xs font-semibold text-[#374151] mb-1.5">
                          Account Name (Holder) <span className="text-[#DC2626]">*</span>
                        </label>
                        <input
                          type="text"
                          required
                          value={accountName}
                          onChange={(e) => setAccountName(e.target.value)}
                          placeholder="e.g. Lavish Mobility Pvt. Ltd."
                          className="w-full px-3 py-2 text-xs bg-white border border-[#E5E7EB] rounded-xl text-[#111827] outline-none focus:border-[#6347F5] focus:ring-2 focus:ring-[#6347F5]/15 transition"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-[#374151] mb-1.5">
                          Account Number <span className="text-[#DC2626]">*</span>
                        </label>
                        <input
                          type="text"
                          required
                          value={accountNumber}
                          onChange={(e) => setAccountNumber(e.target.value)}
                          placeholder="e.g. 01201017500894"
                          className="w-full px-3 py-2 text-xs font-mono bg-white border border-[#E5E7EB] rounded-xl text-[#111827] outline-none focus:border-[#6347F5] focus:ring-2 focus:ring-[#6347F5]/15 transition"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      <div>
                        <label className="block text-xs font-semibold text-[#374151] mb-1.5">
                          Account Type <span className="text-[#DC2626]">*</span>
                        </label>
                        <select
                          value={bankAccountType}
                          onChange={(e) => setBankAccountType(e.target.value as BankAccountSubType)}
                          className="w-full px-3 py-2 text-xs border border-[#E5E7EB] rounded-xl bg-white text-[#111827] outline-none focus:border-[#6347F5] focus:ring-2 focus:ring-[#6347F5]/15 transition"
                        >
                          <option value="Current">Current</option>
                          <option value="Savings">Savings</option>
                          <option value="Overdraft">Overdraft</option>
                          <option value="Call">Call</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-[#374151] mb-1.5">
                          Currency Code (ISO 4217) <span className="text-[#DC2626]">*</span>
                        </label>
                        <input
                          type="text"
                          required
                          maxLength={3}
                          value={currencyCode}
                          onChange={(e) => setCurrencyCode(e.target.value.toUpperCase())}
                          className="w-full px-3 py-2 text-xs font-mono bg-white border border-[#E5E7EB] rounded-xl text-[#111827] outline-none focus:border-[#6347F5] focus:ring-2 focus:ring-[#6347F5]/15 transition"
                        />
                      </div>
                    </div>
                  </div>
                )}

                {/* Optional GL Linkage on Create */}
                {!editingAccount && unlinkedAssetGlAccounts.length > 0 && (
                  <div className="bg-white rounded-xl border border-[#E8EBF0] p-4">
                    <label className="block text-xs font-semibold text-[#374151] mb-1.5">
                      Chart of Accounts Ledger (Optional)
                    </label>
                    <select
                      value={existingGlAccountCode}
                      onChange={(e) => setExistingGlAccountCode(e.target.value)}
                      className="w-full px-3 py-2 text-xs border border-[#E5E7EB] rounded-xl bg-white text-[#111827] outline-none focus:border-[#6347F5] focus:ring-2 focus:ring-[#6347F5]/15 transition"
                    >
                      <option value="">Auto-create new dedicated 1:1 GL Account (Recommended)</option>
                      {unlinkedAssetGlAccounts.map((g) => (
                        <option key={g.accountCode} value={g.accountCode}>
                          Link existing GL {g.accountCode} — {g.accountName}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              <div className="bg-white border-t border-[#ECEEF2] px-6 py-4 flex items-center justify-end gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="h-9 px-4 text-xs font-semibold rounded-xl border border-[#E5E7EB] bg-white text-[#374151] hover:bg-[#F8F9FB] transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={accountEditLock.isLockedByOther || isStaleAccount}
                  className="h-9 px-5 text-xs font-semibold rounded-xl bg-[#6347F5] hover:bg-[#5236E0] disabled:bg-slate-300 disabled:cursor-not-allowed text-white shadow-xs transition cursor-pointer"
                >
                  {editingAccount ? 'Save Changes' : 'Create Account'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
