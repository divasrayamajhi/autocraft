import React, { useMemo } from 'react';
import { FinancialAccount } from '../../types';
import { maskAccountNumber } from '../../utils/allocationEngine';

export interface FinancialAccountSelectorProps {
  label?: string;
  accounts: FinancialAccount[];
  value: string;
  onChange: (accountId: string) => void;
  filterType?: 'all' | 'cash' | 'bank';
  includeInactive?: boolean;
  canViewAccountNumber?: boolean;
  required?: boolean;
  disabled?: boolean;
  placeholder?: string;
  className?: string;
}

export const FinancialAccountSelector: React.FC<FinancialAccountSelectorProps> = ({
  label,
  accounts = [],
  value,
  onChange,
  filterType = 'all',
  includeInactive = false,
  canViewAccountNumber = false,
  required = true,
  disabled = false,
  placeholder,
  className = '',
}) => {
  const filtered = useMemo(() => {
    return (accounts || []).filter((acc) => {
      if (!includeInactive && !acc.isActive) return false;
      if (filterType === 'cash' && acc.accountType !== 'cash') return false;
      if (filterType === 'bank' && acc.accountType !== 'bank') return false;
      return true;
    });
  }, [accounts, filterType, includeInactive]);

  const cashAccounts = useMemo(
    () => filtered.filter((a) => a.accountType === 'cash'),
    [filtered]
  );
  const bankAccounts = useMemo(
    () => filtered.filter((a) => a.accountType === 'bank'),
    [filtered]
  );

  const formatOptionLabel = (acc: FinancialAccount): string => {
    const statusTag = !acc.isActive ? ' [Inactive]' : '';
    if (acc.accountType === 'cash') {
      return `${acc.displayName} (${acc.code} · GL ${acc.glAccountCode})${statusTag}`;
    }
    const masked = maskAccountNumber(acc.accountNumber, canViewAccountNumber);
    return `${acc.displayName} — ${acc.bankName || 'Bank'} (${masked} · ${acc.code} · GL ${acc.glAccountCode})${statusTag}`;
  };

  const defaultPlaceholder =
    placeholder ||
    (filterType === 'cash'
      ? 'Select active Cash account...'
      : filterType === 'bank'
      ? 'Select active Bank account...'
      : 'Select active Cash or Bank account...');

  return (
    <div className={className}>
      {label && (
        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
          {label}
          {required && <span className="text-red-500 ml-0.5">*</span>}
        </label>
      )}
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        required={required}
        disabled={disabled}
        className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#2450e6]/20 focus:border-[#2450e6] disabled:bg-slate-100 disabled:text-slate-500"
      >
        <option value="">{defaultPlaceholder}</option>
        {filterType === 'all' ? (
          <>
            {cashAccounts.length > 0 && (
              <optgroup label="Cash Accounts">
                {cashAccounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {formatOptionLabel(acc)}
                  </option>
                ))}
              </optgroup>
            )}
            {bankAccounts.length > 0 && (
              <optgroup label="Bank Accounts">
                {bankAccounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {formatOptionLabel(acc)}
                  </option>
                ))}
              </optgroup>
            )}
          </>
        ) : (
          filtered.map((acc) => (
            <option key={acc.id} value={acc.id}>
              {formatOptionLabel(acc)}
            </option>
          ))
        )}
      </select>
      {filtered.length === 0 && (
        <p className="mt-1 text-[11px] text-amber-700">
          No active {filterType === 'all' ? 'Cash or Bank' : filterType} accounts configured. Add one in Finance &amp; Accounting → Cash &amp; Bank Accounts.
        </p>
      )}
    </div>
  );
};
