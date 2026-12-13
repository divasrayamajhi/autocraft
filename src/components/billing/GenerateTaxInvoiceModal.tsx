import React, { useState, useEffect } from 'react';
import {
  CompanyBillingDetails,
  Customer,
  JobCard,
  NepalPaymentMethod,
} from '../../types';
import {
  Building2,
  User,
  FileText,
  X,
  CheckCircle2,
  MapPin,
  Phone,
  Hash,
  Percent,
} from 'lucide-react';
import { formatAccountingNPR, round2 } from '../../utils/accountingEngine';
import { useEscapeKey } from '../../hooks/useKeyboardShortcuts';

export interface TaxInvoiceGenerationOptions {
  companyBilling?: CompanyBillingDetails;
  paymentMethod?: NepalPaymentMethod;
  customerPan?: string;
  customerAddress?: string;
  onlyUnbilledItems?: boolean;
  discountType?: 'percent' | 'amount';
  discountValue?: number;
}

interface GenerateTaxInvoiceModalProps {
  isOpen: boolean;
  jobCard: JobCard | null;
  customer?: Customer;
  onlyUnbilledItems?: boolean;
  previousPaidInvoiceNumber?: string;
  onClose: () => void;
  onConfirm: (jobCard: JobCard, options: TaxInvoiceGenerationOptions) => void;
}

export const GenerateTaxInvoiceModal: React.FC<GenerateTaxInvoiceModalProps> = ({
  isOpen,
  jobCard,
  customer,
  onlyUnbilledItems = false,
  previousPaidInvoiceNumber,
  onClose,
  onConfirm,
}) => {
  const [billToCompany, setBillToCompany] = useState(false);
  const [companyName, setCompanyName] = useState('');
  const [companyPanVat, setCompanyPanVat] = useState('');
  const [companyAddress, setCompanyAddress] = useState('');
  const [companyPhone, setCompanyPhone] = useState('');

  const [individualPan, setIndividualPan] = useState('');
  const [individualAddress, setIndividualAddress] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<NepalPaymentMethod>('Fonepay');
  const [discountType, setDiscountType] = useState<'percent' | 'amount'>('percent');
  const [discountValue, setDiscountValue] = useState<number>(0);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!isOpen || !jobCard) return;
    const existingPan = jobCard.customerPan || customer?.panVatNumber || '';
    const existingAddress = customer?.address || '';
    const isCorporateCustomer =
      customer?.customerType === 'Corporate' || customer?.customerType === 'Fleet';

    setBillToCompany(Boolean(isCorporateCustomer));
    setCompanyName(isCorporateCustomer ? customer?.name || jobCard.customerName || '' : '');
    setCompanyPanVat(existingPan);
    setCompanyAddress(existingAddress);
    setCompanyPhone(customer?.phone || jobCard.customerPhone || '');
    setIndividualPan(existingPan);
    setIndividualAddress(existingAddress);
    setPaymentMethod('Fonepay');
    setDiscountType('percent');
    setDiscountValue(0);
    setErrorMsg('');
  }, [isOpen, jobCard, customer]);

  useEscapeKey(isOpen, onClose);

  if (!isOpen || !jobCard) return null;

  const billedPartSet = new Set(jobCard.billedPartIds || []);
  const billedLaborSet = new Set(jobCard.billedLaborIds || []);
  const allParts = jobCard.partsRequested || jobCard.partsItems || [];
  const allLabor = jobCard.laborItems || [];
  const rawParts = onlyUnbilledItems ? allParts.filter((p) => !billedPartSet.has(p.id)) : allParts;
  const rawLabor = onlyUnbilledItems ? allLabor.filter((l) => !billedLaborSet.has(l.id)) : allLabor;
  const partsSubtotal = round2(
    rawParts.reduce(
      (acc, p) =>
        acc + (p.totalAmount ?? ((p.quantity || 1) * (p.unitPrice || 0) - (p.discount || 0))),
      0
    )
  );
  const laborSubtotal = round2(
    rawLabor.reduce(
      (acc, l) => acc + (l.totalAmount ?? ((l.hours || 1) * (l.ratePerHour ?? 0))),
      0
    )
  );
  const grossSubtotal = round2(partsSubtotal + laborSubtotal);
  const safeDiscVal = Math.max(0, Number(discountValue) || 0);
  const clampedDiscVal =
    discountType === 'percent' ? Math.min(100, safeDiscVal) : Math.min(grossSubtotal, safeDiscVal);
  const discountAmount =
    discountType === 'percent'
      ? round2((grossSubtotal * clampedDiscVal) / 100)
      : round2(clampedDiscVal);
  const taxableAmount = round2(Math.max(0, grossSubtotal - discountAmount));
  const vatAmount = round2(taxableAmount * 0.13);
  const grandTotal = round2(taxableAmount + vatAmount);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    if (billToCompany) {
      if (!companyName.trim()) {
        setErrorMsg('Please enter the Company Name for corporate tax billing.');
        return;
      }
      if (!companyPanVat.trim()) {
        setErrorMsg('Please enter the Company VAT / PAN Number.');
        return;
      }
      if (!companyAddress.trim()) {
        setErrorMsg('Please enter the Company Address.');
        return;
      }
      if (!companyPhone.trim()) {
        setErrorMsg('Please enter the Company Phone Number.');
        return;
      }

      onConfirm(jobCard, {
        companyBilling: {
          isCompanyBill: true,
          companyName: companyName.trim(),
          panVatNumber: companyPanVat.trim(),
          address: companyAddress.trim(),
          phone: companyPhone.trim(),
        },
        paymentMethod,
        onlyUnbilledItems,
        discountType,
        discountValue: clampedDiscVal,
      });
    } else {
      onConfirm(jobCard, {
        companyBilling: {
          isCompanyBill: false,
          companyName: '',
          panVatNumber: '',
          address: '',
          phone: '',
        },
        customerPan: individualPan.trim() || undefined,
        customerAddress: individualAddress.trim() || undefined,
        paymentMethod,
        onlyUnbilledItems,
        discountType,
        discountValue: clampedDiscVal,
      });
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-[#0F172A]/40 backdrop-blur-[2px] p-3 sm:p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl shadow-[0_24px_64px_-16px_rgba(16,24,40,0.18)] max-w-xl w-full border border-[#E8EBF0] overflow-hidden my-auto flex flex-col max-h-[92vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="bg-white border-b border-[#ECEEF2] px-6 py-4 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center space-x-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[#EEF2FF] border border-[#C7D2FE] text-[#2450e6] flex items-center justify-center shrink-0">
              <FileText className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-[16px] font-bold text-[#111827] tracking-tight truncate">
                Generate IRD Tax Invoice (13% VAT)
              </h3>
              <p className="text-xs text-[#6B7280] font-mono mt-0.5 truncate">
                {jobCard.jobCardNumber} • {jobCard.vehicle?.registrationNumber} ({jobCard.vehicle?.brand} {jobCard.vehicle?.model})
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close tax invoice dialog"
            className="w-9 h-9 rounded-xl border border-[#E5E7EB] bg-white hover:bg-[#F8F9FB] text-[#6B7280] hover:text-[#111827] flex items-center justify-center transition shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0 text-xs">
          <div className="p-6 bg-[#F8F9FB] space-y-4 overflow-y-auto flex-1">
            {onlyUnbilledItems && (
              <div className="bg-[#ECFDF3] border border-[#BBF7D0] text-[#15803D] px-3.5 py-2.5 rounded-xl text-[11px] font-medium">
                <strong>Separate Supplementary Invoice:</strong> Earlier Paid Invoice{' '}
                <span className="font-mono font-bold">{previousPaidInvoiceNumber || ''}</span> remains fully Paid and untouched. This separate invoice bills only the{' '}
                <strong>{rawLabor.length} new labor</strong> and <strong>{rawParts.length} new part</strong> item(s) added after re-opening.
              </div>
            )}

            {/* Financial Preview Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-white p-4 rounded-xl border border-[#E8EBF0]">
              <div>
                <span className="text-[11px] font-semibold text-[#6B7280] block">Labor</span>
                <span className="font-mono font-bold text-[#111827] tabular-nums">
                  {formatAccountingNPR(laborSubtotal)}
                </span>
              </div>
              <div>
                <span className="text-[11px] font-semibold text-[#6B7280] block">Spares</span>
                <span className="font-mono font-bold text-[#111827] tabular-nums">
                  {formatAccountingNPR(partsSubtotal)}
                </span>
              </div>
              <div>
                <span className="text-[11px] font-semibold text-[#6B7280] block">13% VAT</span>
                <span className="font-mono font-bold text-[#2450e6] tabular-nums">
                  {formatAccountingNPR(vatAmount)}
                </span>
              </div>
              <div>
                <span className="text-[11px] font-semibold text-[#6B7280] block">Grand Total</span>
                <span className="font-mono font-extrabold text-[#111827] tabular-nums text-sm">
                  {formatAccountingNPR(grandTotal)}
                </span>
              </div>
              {discountAmount > 0 && (
                <div className="col-span-2 sm:col-span-4 pt-2.5 border-t border-[#ECEEF2] flex items-center justify-between text-[11px]">
                  <span className="text-[#DC2626] font-semibold">
                    Discount Applied ({discountType === 'percent' ? `${clampedDiscVal}%` : 'Fixed Amount'}):
                  </span>
                  <span className="font-mono font-bold text-[#DC2626]">
                    - {formatAccountingNPR(discountAmount)} (Taxable: {formatAccountingNPR(taxableAmount)})
                  </span>
                </div>
              )}
            </div>

            {grandTotal <= 0.01 && (
              <div className="bg-[#ECFDF3] border border-[#BBF7D0] text-[#15803D] px-3.5 py-2.5 rounded-xl text-[11px] font-semibold flex items-center space-x-2">
                <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
                <span>
                  Free Service — Rs. 0 Payable. This invoice will be automatically marked <strong>Paid</strong> upon generation.
                </span>
              </div>
            )}

            {/* Billing Entity Switcher */}
            <div className="bg-white rounded-xl border border-[#E8EBF0] p-4 space-y-3">
              <label className="block text-xs font-semibold text-[#374151]">
                Bill In The Name Of
              </label>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setBillToCompany(false);
                    setErrorMsg('');
                  }}
                  className={`p-3 rounded-xl border text-left transition flex items-start space-x-2.5 cursor-pointer ${
                    !billToCompany
                      ? 'bg-[#EEF2FF] border-[#2450e6] ring-1 ring-[#2450e6]/20'
                      : 'bg-white border-[#E5E7EB] hover:bg-[#F8F9FB]'
                  }`}
                >
                  <User
                    className={`w-4 h-4 mt-0.5 flex-shrink-0 ${
                      !billToCompany ? 'text-[#2450e6]' : 'text-[#6B7280]'
                    }`}
                  />
                  <div>
                    <div className="font-bold text-[#111827]">Individual Customer</div>
                    <div className="text-[11px] text-[#6B7280] mt-0.5">
                      Bill in vehicle owner&apos;s name ({jobCard.customerName})
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setBillToCompany(true);
                    setErrorMsg('');
                  }}
                  className={`p-3 rounded-xl border text-left transition flex items-start space-x-2.5 cursor-pointer ${
                    billToCompany
                      ? 'bg-[#EEF2FF] border-[#2450e6] ring-1 ring-[#2450e6]/20'
                      : 'bg-white border-[#E5E7EB] hover:bg-[#F8F9FB]'
                  }`}
                >
                  <Building2
                    className={`w-4 h-4 mt-0.5 flex-shrink-0 ${
                      billToCompany ? 'text-[#2450e6]' : 'text-[#6B7280]'
                    }`}
                  />
                  <div>
                    <div className="font-bold text-[#111827]">Bill in Company Name</div>
                    <div className="text-[11px] text-[#6B7280] mt-0.5">
                      Add Company Name, VAT/PAN, Address &amp; Phone
                    </div>
                  </div>
                </button>
              </div>
            </div>

            {errorMsg && (
              <div className="bg-[#FEF2F2] border border-[#FECACA] text-[#DC2626] px-3.5 py-2.5 rounded-xl text-xs font-semibold">
                {errorMsg}
              </div>
            )}

            {/* Individual Details OR Company Billing Details */}
            {billToCompany ? (
              <div className="bg-white border border-[#E8EBF0] rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between border-b border-[#ECEEF2] pb-2.5">
                  <div className="flex items-center space-x-1.5 text-[#2450e6] font-bold">
                    <Building2 className="w-4 h-4" />
                    <span>Company VAT / PAN Billing Details</span>
                  </div>
                  <span className="text-[11px] text-[#6B7280]">
                    Vehicle Owner: <strong className="text-[#111827]">{jobCard.customerName}</strong>
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="sm:col-span-2">
                    <label className="block font-semibold text-[#374151] mb-1.5">
                      Company Name <span className="text-[#DC2626]">*</span>
                    </label>
                    <div className="relative">
                      <Building2 className="w-3.5 h-3.5 text-[#9CA3AF] absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={companyName}
                        onChange={(e) => setCompanyName(e.target.value)}
                        placeholder="e.g. Himalayan Traders & Logistics Pvt. Ltd."
                        className="w-full pl-8 pr-3 py-2 bg-white border border-[#E5E7EB] rounded-xl text-[#111827] outline-none focus:border-[#2450e6] focus:ring-2 focus:ring-[#2450e6]/15"
                        required
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block font-semibold text-[#374151] mb-1.5">
                      Company VAT / PAN Number <span className="text-[#DC2626]">*</span>
                    </label>
                    <div className="relative">
                      <Hash className="w-3.5 h-3.5 text-[#9CA3AF] absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={companyPanVat}
                        onChange={(e) => setCompanyPanVat(e.target.value)}
                        placeholder="e.g. 601234567"
                        className="w-full pl-8 pr-3 py-2 bg-white border border-[#E5E7EB] rounded-xl font-mono text-[#111827] outline-none focus:border-[#2450e6] focus:ring-2 focus:ring-[#2450e6]/15"
                        required
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block font-semibold text-[#374151] mb-1.5">
                      Company Phone Number <span className="text-[#DC2626]">*</span>
                    </label>
                    <div className="relative">
                      <Phone className="w-3.5 h-3.5 text-[#9CA3AF] absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={companyPhone}
                        onChange={(e) => setCompanyPhone(e.target.value)}
                        placeholder="e.g. +977-1-4220192"
                        className="w-full pl-8 pr-3 py-2 bg-white border border-[#E5E7EB] rounded-xl font-mono text-[#111827] outline-none focus:border-[#2450e6] focus:ring-2 focus:ring-[#2450e6]/15"
                        required
                      />
                    </div>
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block font-semibold text-[#374151] mb-1.5">
                      Company Address <span className="text-[#DC2626]">*</span>
                    </label>
                    <div className="relative">
                      <MapPin className="w-3.5 h-3.5 text-[#9CA3AF] absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={companyAddress}
                        onChange={(e) => setCompanyAddress(e.target.value)}
                        placeholder="e.g. Durbar Marg, Ward No. 1, Kathmandu, Nepal"
                        className="w-full pl-8 pr-3 py-2 bg-white border border-[#E5E7EB] rounded-xl text-[#111827] outline-none focus:border-[#2450e6] focus:ring-2 focus:ring-[#2450e6]/15"
                        required
                      />
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="bg-white border border-[#E8EBF0] rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="font-bold text-[#111827]">{jobCard.customerName}</div>
                    <div className="text-[11px] text-[#6B7280] font-mono">{jobCard.customerPhone}</div>
                  </div>
                  <span className="px-2.5 py-0.5 bg-[#F8F9FB] border border-[#E5E7EB] text-[#6B7280] rounded-lg text-[10px] font-semibold">
                    Individual Consumer Bill
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3 border-t border-[#ECEEF2]">
                  <div>
                    <label className="block font-semibold text-[#374151] mb-1.5">
                      Buyer PAN (Optional)
                    </label>
                    <input
                      type="text"
                      value={individualPan}
                      onChange={(e) => setIndividualPan(e.target.value)}
                      placeholder="Optional 9-digit PAN"
                      className="w-full px-3 py-2 bg-white border border-[#E5E7EB] rounded-xl font-mono text-[#111827] outline-none focus:border-[#2450e6] focus:ring-2 focus:ring-[#2450e6]/15"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[#374151] mb-1.5">
                      Address (Optional)
                    </label>
                    <input
                      type="text"
                      value={individualAddress}
                      onChange={(e) => setIndividualAddress(e.target.value)}
                      placeholder="City / Street address"
                      className="w-full px-3 py-2 bg-white border border-[#E5E7EB] rounded-xl text-[#111827] outline-none focus:border-[#2450e6] focus:ring-2 focus:ring-[#2450e6]/15"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* Discount Option (% or Amount) & Payment Method Preference */}
            <div className="bg-white rounded-xl border border-[#E8EBF0] p-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-[#374151] mb-1.5 flex items-center space-x-1">
                  <Percent className="w-3.5 h-3.5 text-[#2450e6]" />
                  <span>Invoice Discount (% or NPR)</span>
                </label>
                <div className="flex items-stretch space-x-1.5">
                  <div className="inline-flex rounded-xl border border-[#E5E7EB] bg-[#F8F9FB] p-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setDiscountType('percent');
                        setDiscountValue((v) => Math.min(100, Math.max(0, v)));
                      }}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                        discountType === 'percent'
                          ? 'bg-[#2450e6] text-white'
                          : 'text-[#6B7280] hover:text-[#111827]'
                      }`}
                    >
                      %
                    </button>
                    <button
                      type="button"
                      onClick={() => setDiscountType('amount')}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                        discountType === 'amount'
                          ? 'bg-[#2450e6] text-white'
                          : 'text-[#6B7280] hover:text-[#111827]'
                      }`}
                    >
                      NPR
                    </button>
                  </div>
                  <input
                    type="number"
                    min={0}
                    max={discountType === 'percent' ? 100 : undefined}
                    step="any"
                    value={discountValue === 0 ? '' : discountValue}
                    onChange={(e) => {
                      const parsed = parseFloat(e.target.value);
                      if (isNaN(parsed) || parsed < 0) {
                        setDiscountValue(0);
                      } else {
                        setDiscountValue(discountType === 'percent' ? Math.min(100, parsed) : parsed);
                      }
                    }}
                    placeholder={discountType === 'percent' ? '0%' : '0 NPR'}
                    className="w-full px-3 py-1.5 bg-white border border-[#E5E7EB] rounded-xl font-mono font-bold text-[#111827] outline-none focus:border-[#2450e6] focus:ring-2 focus:ring-[#2450e6]/15"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-[#374151] mb-1.5">
                  Expected / Preferred Payment Mode
                </label>
                <select
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value as NepalPaymentMethod)}
                  className="w-full px-3 py-2 bg-white border border-[#E5E7EB] rounded-xl font-medium text-[#111827] outline-none focus:border-[#2450e6] focus:ring-2 focus:ring-[#2450e6]/15"
                >
                  <option value="Fonepay">Fonepay QR</option>
                  <option value="Cash">Cash</option>
                  <option value="NepalPay">NepalPay / connectIPS</option>
                  <option value="Bank Transfer">Bank Transfer / Cheque</option>
                  <option value="eSewa">eSewa</option>
                  <option value="Khalti">Khalti</option>
                </select>
              </div>
            </div>
          </div>

          {/* Actions */}
          <div className="flex items-center justify-end space-x-2.5 px-6 py-4 bg-white border-t border-[#ECEEF2] shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-4 border border-[#E5E7EB] bg-white text-[#374151] rounded-xl font-semibold hover:bg-[#F8F9FB] transition cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="h-9 px-5 bg-[#2450e6] hover:bg-[#1d42c4] text-white rounded-xl font-semibold flex items-center space-x-1.5 shadow-xs transition cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>Generate Official IRD Tax Invoice</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
