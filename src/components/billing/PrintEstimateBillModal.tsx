import React, { useRef, useState } from 'react';
import { GatePass, WorkshopProfile } from '../../types';
import {
  Printer,
  X,
  CheckCircle2,
  Shield,
  FileText,
  Car,
  QrCode,
  ClipboardCheck,
  BookOpen,
  Copy,
  Check
} from 'lucide-react';
import { printElement, numberToWordsNPR, formatNPR } from '../../utils/printDocument';

export interface EstimateBillItem {
  description: string;
  code?: string;
  type: 'Part' | 'Labor';
  quantity: number;
  unitPrice: number;
  total: number;
}

export interface EstimateBillData {
  estimateNumber: string;
  date: string;
  sourceType: 'Job Card' | 'OTC Parts Sale' | 'Quotation' | 'Manual Sale';
  sourceRefId?: string;
  sourceRefNumber?: string;
  customerId?: string;
  customerName: string;
  customerPhone?: string;
  vehicleReg?: string;
  vehicleLabel?: string;
  odometerReading?: number;
  items: EstimateBillItem[];
  grossSubtotal: number;
  discountAmount: number;
  subtotal: number; // Taxable amount before 13% VAT
  vatAmount: number; // 13% VAT included
  grandTotal: number; // Total (VAT Included)
  paymentStatus?: string;
  notes?: string;
  preparedBy?: string;
  gatePass?: GatePass | null;
}

interface PrintEstimateBillModalProps {
  estimate: EstimateBillData;
  profile: WorkshopProfile;
  onClose: () => void;
  onMarkGatePassExited?: (gatePassId: string) => void;
  onLogManualInvoice?: (estimate: EstimateBillData) => void;
}

export const PrintEstimateBillModal: React.FC<PrintEstimateBillModalProps> = ({
  estimate,
  profile,
  onClose,
  onMarkGatePassExited,
  onLogManualInvoice
}) => {
  const fullPrintRef = useRef<HTMLDivElement>(null);
  const gatePassOnlyRef = useRef<HTMLDivElement>(null);
  const [copied, setCopied] = useState(false);

  const handlePrintFull = () => {
    printElement(fullPrintRef.current, `Estimate-Bill-${estimate.estimateNumber}`);
  };

  const handlePrintGatePassOnly = () => {
    if (!estimate.gatePass) return;
    printElement(gatePassOnlyRef.current, `Gate-Pass-${estimate.gatePass.passNumber}`);
  };

  const handleCopySummary = () => {
    const lines = [
      `${profile.name} — Estimate Bill (13% VAT Included)`,
      `Estimate Ref: ${estimate.estimateNumber}`,
      `Date: ${estimate.date}`,
      `Customer: ${estimate.customerName}${estimate.customerPhone ? ` (${estimate.customerPhone})` : ''}`,
      estimate.vehicleReg ? `Vehicle: ${estimate.vehicleReg}${estimate.vehicleLabel ? ` — ${estimate.vehicleLabel}` : ''}` : '',
      `Taxable Subtotal: NPR ${formatNPR(estimate.subtotal)}`,
      `VAT (13%): NPR ${formatNPR(estimate.vatAmount)}`,
      `Total (VAT Included): NPR ${formatNPR(estimate.grandTotal)}`,
      estimate.gatePass ? `Gate Pass #: ${estimate.gatePass.passNumber}` : '',
      `Note: Estimate Bill only — not an electronic IRD tax invoice.`
    ].filter(Boolean);

    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(lines.join('\n')).then(() => {
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      }).catch(() => {});
    }
  };

  const partItems = estimate.items.filter((i) => i.type === 'Part');
  const laborItems = estimate.items.filter((i) => i.type === 'Labor');

  return (
    <div className="print-modal-root fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/40 backdrop-blur-[2px] p-3 sm:p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl shadow-[0_24px_64px_-16px_rgba(16,24,40,0.18)] max-w-4xl w-full max-h-[94vh] flex flex-col overflow-hidden border border-[#E8EBF0]">
        {/* Toolbar (hidden in print) */}
        <div className="print:hidden flex flex-wrap items-center justify-between gap-3 px-6 py-4 border-b border-[#ECEEF2] bg-white">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[#FFFBEB] border border-[#FDE68A] text-[#D97706] flex items-center justify-center shrink-0">
              <FileText className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-[15px] font-bold text-[#111827] tracking-tight">
                  Estimate Bill <span className="font-mono text-[#2450e6]">#{estimate.estimateNumber}</span>
                </h2>
                {estimate.gatePass && (
                  <span className="px-2 py-0.5 text-[11px] font-semibold rounded-lg bg-[#EEF2FF] text-[#2450e6] border border-[#C7D2FE] font-mono">
                    Gate Pass: {estimate.gatePass.passNumber}
                  </span>
                )}
              </div>
              <p className="text-xs text-[#6B7280] mt-0.5">VAT inclusive estimate preview (non-IRD document)</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onLogManualInvoice && (
              <button
                type="button"
                onClick={() => onLogManualInvoice(estimate)}
                className="inline-flex items-center space-x-1.5 h-9 px-3.5 bg-[#EEF2FF] hover:bg-[#EDE9FE] text-[#2450e6] border border-[#C7D2FE] text-xs font-semibold rounded-xl transition cursor-pointer"
              >
                <BookOpen className="w-3.5 h-3.5" />
                <span>Log Manual Invoice</span>
              </button>
            )}

            {estimate.gatePass && estimate.gatePass.status === 'Cleared for Exit' && onMarkGatePassExited && (
              <button
                type="button"
                onClick={() => onMarkGatePassExited(estimate.gatePass!.id)}
                className="inline-flex items-center space-x-1.5 h-9 px-3.5 bg-[#ECFDF3] hover:bg-[#DCFCE7] text-[#15803D] border border-[#BBF7D0] text-xs font-semibold rounded-xl transition cursor-pointer"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Mark Exited</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleCopySummary}
              className="inline-flex items-center space-x-1.5 h-9 px-3.5 bg-white hover:bg-[#F8F9FB] text-[#374151] border border-[#E5E7EB] text-xs font-semibold rounded-xl transition cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-[#16A34A]" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Copied' : 'Copy Summary'}</span>
            </button>

            {estimate.gatePass && (
              <button
                type="button"
                onClick={handlePrintGatePassOnly}
                className="inline-flex items-center space-x-1.5 h-9 px-3.5 bg-white hover:bg-[#F8F9FB] text-[#111827] border border-[#E5E7EB] text-xs font-semibold rounded-xl transition cursor-pointer"
              >
                <Shield className="w-3.5 h-3.5 text-[#2450e6]" />
                <span>Gate Pass Only</span>
              </button>
            )}

            <button
              type="button"
              onClick={handlePrintFull}
              className="inline-flex items-center space-x-1.5 h-9 px-4 bg-[#2450e6] hover:bg-[#1d42c4] text-white text-xs font-semibold rounded-xl shadow-xs transition cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print / PDF</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="w-9 h-9 rounded-xl border border-[#E5E7EB] bg-white hover:bg-[#F8F9FB] text-[#6B7280] hover:text-[#111827] flex items-center justify-center transition cursor-pointer"
              aria-label="Close estimate bill modal"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Preview Sheet */}
        <div className="overflow-y-auto flex-1 bg-[#F8F9FB] p-3 sm:p-6">
          <div
            ref={fullPrintRef}
            className="a4-sheet p-5 sm:p-8 print:p-0 text-[#0F172A] text-xs bg-white border border-[#E2E8F0] print:border-0 space-y-5"
          >
            {/* Workshop Header */}
            <div className="text-center pb-4 border-b-2 border-slate-900">
              <h1 className="text-lg sm:text-xl font-black text-slate-900 tracking-wide uppercase">
                {profile.legalEntityName || profile.name}
              </h1>
              <p className="text-xs text-slate-600 mt-0.5">
                {profile.address}, {profile.city}, Nepal | Phone: {profile.contactNumber}
              </p>
              {profile.panVatNumber && (
                <p className="text-xs font-mono font-bold text-slate-800 mt-0.5">
                  PAN / VAT No.: <span className="text-[#2450e6] font-extrabold">{profile.panVatNumber}</span>
                </p>
              )}

              <div className="inline-block mt-3 px-5 py-1.5 border-2 border-slate-900 rounded font-black text-sm uppercase tracking-wider bg-amber-50 text-slate-900">
                ESTIMATE BILL (13% VAT INCLUDED)
              </div>
              <p className="text-[10px] font-semibold text-amber-800 mt-1.5">
                Non-CBMS Estimate &amp; Quotation Document — Not an Electronic IRD Tax Invoice
              </p>
            </div>

            {/* Document Meta Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 py-3 px-4 rounded-xl border border-slate-200 bg-slate-50/70">
              <div className="space-y-1">
                <p>
                  <strong className="text-slate-500">Customer Name:</strong>{' '}
                  <span className="font-bold text-slate-900">{estimate.customerName}</span>
                </p>
                {estimate.customerPhone && (
                  <p>
                    <strong className="text-slate-500">Contact Phone:</strong>{' '}
                    <span className="font-mono text-slate-800">{estimate.customerPhone}</span>
                  </p>
                )}
                {estimate.vehicleReg && (
                  <p>
                    <strong className="text-slate-500">Vehicle Reg #:</strong>{' '}
                    <span className="font-mono font-bold text-slate-900 uppercase">{estimate.vehicleReg}</span>
                    {estimate.vehicleLabel ? ` (${estimate.vehicleLabel})` : ''}
                  </p>
                )}
                {typeof estimate.odometerReading === 'number' && estimate.odometerReading > 0 && (
                  <p>
                    <strong className="text-slate-500">Odometer:</strong>{' '}
                    <span className="font-mono">{estimate.odometerReading.toLocaleString()} km</span>
                  </p>
                )}
              </div>

              <div className="sm:text-right space-y-1">
                <p>
                  <strong className="text-slate-500">Estimate No:</strong>{' '}
                  <span className="font-mono font-bold text-[#2450e6] text-sm">{estimate.estimateNumber}</span>
                </p>
                <p>
                  <strong className="text-slate-500">Date:</strong>{' '}
                  <span className="font-bold">{estimate.date}</span>
                </p>
                <p>
                  <strong className="text-slate-500">Source:</strong>{' '}
                  <span className="font-semibold text-slate-800">
                    {estimate.sourceType}
                    {estimate.sourceRefNumber ? ` (${estimate.sourceRefNumber})` : ''}
                  </span>
                </p>
                {estimate.paymentStatus && (
                  <p>
                    <strong className="text-slate-500">Settlement Status:</strong>{' '}
                    <span className="font-bold text-slate-900">{estimate.paymentStatus}</span>
                  </p>
                )}
              </div>
            </div>

            {/* Line Items Table */}
            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-900 text-white text-[11px] uppercase tracking-wider">
                    <th className="py-2.5 px-3 w-10 text-center">S.N.</th>
                    <th className="py-2.5 px-3">Particulars / Description</th>
                    <th className="py-2.5 px-3 w-20 text-center">Category</th>
                    <th className="py-2.5 px-3 w-16 text-right">Qty</th>
                    <th className="py-2.5 px-3 w-28 text-right">Rate (NPR)</th>
                    <th className="py-2.5 px-3 w-32 text-right">Amount (NPR)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {estimate.items.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-4 px-3 text-center text-slate-500 italic">
                        No itemized parts or labor entries.
                      </td>
                    </tr>
                  ) : (
                    estimate.items.map((item, idx) => (
                      <tr key={`${item.description}-${idx}`} className={idx % 2 === 1 ? 'bg-slate-50/60' : 'bg-white'}>
                        <td className="py-2 px-3 text-center font-mono text-slate-500">{idx + 1}</td>
                        <td className="py-2 px-3">
                          <div className="font-semibold text-slate-900">{item.description}</div>
                          {item.code && (
                            <div className="text-[10px] font-mono text-slate-500">Code: {item.code}</div>
                          )}
                        </td>
                        <td className="py-2 px-3 text-center">
                          <span
                            className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold ${
                              item.type === 'Part'
                                ? 'bg-sky-50 text-[#2450e6]'
                                : 'bg-indigo-50 text-indigo-800'
                            }`}
                          >
                            {item.type}
                          </span>
                        </td>
                        <td className="py-2 px-3 text-right font-mono">{item.quantity}</td>
                        <td className="py-2 px-3 text-right font-mono">{formatNPR(item.unitPrice)}</td>
                        <td className="py-2 px-3 text-right font-mono font-bold text-slate-900">
                          {formatNPR(item.total)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* Totals Summary */}
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-start">
              <div className="sm:col-span-7 space-y-2">
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    Total Estimated Amount in Words (VAT Included)
                  </p>
                  <p className="font-bold text-slate-900 mt-1">
                    {numberToWordsNPR(estimate.grandTotal)}
                  </p>
                </div>

                <div className="flex flex-wrap gap-3 text-[11px] text-slate-600">
                  <span>
                    Parts Lines: <strong className="text-slate-900">{partItems.length}</strong>
                  </span>
                  <span>
                    Labor Lines: <strong className="text-slate-900">{laborItems.length}</strong>
                  </span>
                  {estimate.preparedBy && (
                    <span>
                      Prepared By: <strong className="text-slate-900">{estimate.preparedBy}</strong>
                    </span>
                  )}
                </div>

                {estimate.notes && (
                  <p className="text-[11px] text-slate-600 italic">
                    <strong>Remarks:</strong> {estimate.notes}
                  </p>
                )}

                <p className="text-[10px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                  <strong>Billing Notice:</strong> This estimate includes 13% VAT for customer transparency. If a formal tax invoice is required, issue a manual pre-printed physical bill and record its invoice number in the Manual Invoice Register.
                </p>
              </div>

              <div className="sm:col-span-5 border border-slate-300 rounded-xl overflow-hidden bg-white">
                <div className="divide-y divide-slate-200 text-xs">
                  <div className="flex justify-between px-3.5 py-2">
                    <span className="text-slate-600">Gross Amount</span>
                    <span className="font-mono font-semibold">NPR {formatNPR(estimate.grossSubtotal)}</span>
                  </div>
                  {estimate.discountAmount > 0 && (
                    <div className="flex justify-between px-3.5 py-2 text-emerald-700">
                      <span>Discount</span>
                      <span className="font-mono font-semibold">- NPR {formatNPR(estimate.discountAmount)}</span>
                    </div>
                  )}
                  <div className="flex justify-between px-3.5 py-2 bg-slate-50">
                    <span className="text-slate-700 font-medium">Taxable Subtotal</span>
                    <span className="font-mono font-bold">NPR {formatNPR(estimate.subtotal)}</span>
                  </div>
                  <div className="flex justify-between px-3.5 py-2">
                    <span className="text-slate-600">VAT (13% Included)</span>
                    <span className="font-mono font-semibold">NPR {formatNPR(estimate.vatAmount)}</span>
                  </div>
                  <div className="flex justify-between px-3.5 py-3 bg-[#2450e6] text-white">
                    <span className="font-bold uppercase tracking-wide text-[11px]">Estimate Total (VAT Incl.)</span>
                    <span className="font-mono font-black text-sm">NPR {formatNPR(estimate.grandTotal)}</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Integrated Gate Pass Section */}
            {estimate.gatePass && (
              <div className="pt-4 border-t-2 border-dashed border-slate-400">
                <div ref={gatePassOnlyRef} className="border-2 border-slate-900 rounded-xl p-4 sm:p-5 bg-slate-50/40">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-300">
                    <div className="flex items-center space-x-2">
                      <Shield className="w-5 h-5 text-[#2450e6]" />
                      <div>
                        <h3 className="text-sm font-black uppercase tracking-wider text-slate-900">
                          {estimate.sourceType === 'OTC Parts Sale'
                            ? 'PARTS DISPATCH GATE PASS'
                            : 'VEHICLE EXIT GATE PASS'}
                        </h3>
                        <p className="text-[10px] text-slate-500">
                          {profile.legalEntityName || profile.name} — Security Clearance Slip
                        </p>
                      </div>
                    </div>
                    <div className="text-right">
                      <p className="font-mono font-black text-sm text-[#2450e6]">
                        {estimate.gatePass.passNumber}
                      </p>
                      <p className="text-[10px] text-slate-600">
                        Issued: {estimate.gatePass.issueDate} {estimate.gatePass.issueTime}
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-3 text-[11px]">
                    <div className="p-2.5 bg-white rounded-lg border border-slate-200">
                      <p className="text-[10px] uppercase font-bold text-slate-400 flex items-center gap-1">
                        <Car className="w-3 h-3" /> Vehicle / Dispatch
                      </p>
                      <p className="font-mono font-black text-slate-900 text-xs mt-1 uppercase">
                        {estimate.gatePass.vehicleReg}
                      </p>
                      <p className="text-slate-600 truncate">
                        {[estimate.gatePass.vehicleMake, estimate.gatePass.vehicleModel].filter(Boolean).join(' ') || 'Counter Dispatch'}
                      </p>
                    </div>

                    <div className="p-2.5 bg-white rounded-lg border border-slate-200">
                      <p className="text-[10px] uppercase font-bold text-slate-400">Customer &amp; Ref</p>
                      <p className="font-bold text-slate-900 mt-1">{estimate.gatePass.customerName}</p>
                      <p className="text-slate-600 font-mono">
                        Ref: {estimate.gatePass.invoiceNumber}
                        {estimate.gatePass.jobCardNumber ? ` | ${estimate.gatePass.jobCardNumber}` : ''}
                      </p>
                    </div>

                    <div className="p-2.5 bg-white rounded-lg border border-slate-200">
                      <p className="text-[10px] uppercase font-bold text-slate-400 flex items-center gap-1">
                        <ClipboardCheck className="w-3 h-3" /> Clearance Status
                      </p>
                      <p className="font-bold text-emerald-700 mt-1 uppercase">
                        {estimate.gatePass.status}
                      </p>
                      <p className="font-mono font-bold text-slate-800">
                        NPR {formatNPR(estimate.gatePass.totalInvoiceAmount ?? estimate.grandTotal)}
                      </p>
                    </div>
                  </div>

                  <div className="mt-4 pt-3 border-t border-slate-200 flex flex-wrap items-end justify-between gap-4">
                    <div className="flex items-center space-x-2.5">
                      <div className="p-1.5 border border-slate-300 rounded bg-white">
                        <QrCode className="w-10 h-10 text-slate-900" />
                      </div>
                      <div className="text-[10px] text-slate-600">
                        <p className="font-bold text-slate-800">Estimate Bill (VAT Incl.) Issued</p>
                        <p>Present at security gate upon vehicle/parts exit.</p>
                        <p className="font-mono text-[9px] text-slate-400 mt-0.5">
                          PASS-REF: {estimate.gatePass.passNumber}
                        </p>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-6 text-center text-[10px]">
                      <div>
                        <div className="border-b border-slate-400 w-28 mx-auto mb-1 h-6 flex items-end justify-center pb-0.5 font-semibold text-slate-700">
                          {estimate.gatePass.authorizedBy}
                        </div>
                        <p className="font-bold text-slate-700">Authorized By</p>
                      </div>
                      <div>
                        <div className="border-b border-slate-400 w-28 mx-auto mb-1 h-6" />
                        <p className="font-bold text-slate-700">Security / Gate Officer</p>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
