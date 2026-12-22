import React, { useRef, useState } from 'react';
import { BillingTemplateConfig, GatePass, Invoice, JobCard, NepalPaymentMethod, WorkshopProfile } from '../../types';
import { Printer, X, CheckCircle2, Shield, QrCode, Lock, RotateCcw, Scissors } from 'lucide-react';
import { printElement, numberToWordsNPR, formatNPR } from '../../utils/printDocument';
import { adToBs } from '../../utils/nepaliDate';
import { formatAccountingNPR, round2 } from '../../utils/accountingEngine';
import { useEscapeKey, usePrintShortcut } from '../../hooks/useKeyboardShortcuts';
import {
  getDesignerFontClass,
  getDesignerLogoHeightClass,
  getReadableTextColor,
  resolveInvoiceLayout,
} from '../../utils/invoiceDesignerCatalog';
import { renderInvoiceHeaderDecoration } from '../billing/InvoiceDesignerModule';

interface PrintInvoiceModalProps {
  invoice: Invoice;
  jobCard?: JobCard;
  gatePass?: GatePass;
  profile?: WorkshopProfile;
  templateConfig?: BillingTemplateConfig;
  onClose: () => void;
  onRecordPrint?: (invoice: Invoice) => void;
  onCreateCreditNote?: (
    originalInv: Invoice,
    refundTaxable: number,
    reason: string,
    refundMethod: NepalPaymentMethod
  ) => void;
}

export const PrintInvoiceModal: React.FC<PrintInvoiceModalProps> = ({
  invoice,
  jobCard,
  gatePass,
  profile,
  templateConfig,
  onClose,
  onRecordPrint,
  onCreateCreditNote
}) => {
  const printAreaRef = useRef<HTMLDivElement>(null);
  const activeLayout = resolveInvoiceLayout(templateConfig?.layoutId);
  const brandPrimary = templateConfig?.primaryColor || '#2450e6';
  const brandAccent = templateConfig?.accentColor || '#0f172a';
  const brandText = getReadableTextColor(brandPrimary);
  const designerFontClass = getDesignerFontClass(templateConfig?.fontFamily);
  const designerLogoClass = getDesignerLogoHeightClass(templateConfig?.logoSize);
  const isPanBill = invoice.billCategory === 'PAN' || (Number(invoice.vatRate ?? 13) === 0 && Number(invoice.vatAmount ?? 0) === 0);
  const exciseTotal = Number(invoice.exciseAmount || 0);
  const [isCnOpen, setIsCnOpen] = useState(false);
  const [cnTaxable, setCnTaxable] = useState<number>(Math.abs(Number(invoice.taxableAmount ?? invoice.subTotal ?? 0)));
  const [cnReason, setCnReason] = useState('Customer billing adjustment / service or part return');
  const [cnMethod, setCnMethod] = useState<NepalPaymentMethod>('Cash');
  const [cnSubmittedMsg, setCnSubmittedMsg] = useState<string | null>(null);

  const workshopName = profile?.name || 'CONTINENTAL AUTO KRAFT';
  const legalEntity = profile?.legalEntityName || workshopName;
  const workshopAddress = profile?.address
    ? `${profile.address}${profile.city ? `, ${profile.city}` : ''}, Nepal`
    : 'Sukedhara-04, Ring Road, Kathmandu, Nepal';
  const workshopPhone = profile?.contactNumber || '+977-1-4378920';
  const workshopEmail = profile?.email || '';
  const workshopPan = profile?.panVatNumber || '609812453';
  const fiscalYear = invoice.fiscalYear || profile?.fiscalYear || '2081/82';

  // Safe numeric calculations (guards against missing/legacy fields)
  const items = invoice.items || [];
  const computedSubTotal = items.reduce(
    (sum, item) => sum + Number(item.taxableAmount ?? (Number(item.quantity || 1) * Number(item.unitPrice || 0))),
    0
  );
  const subTotal = Number(invoice.subTotal ?? invoice.subtotal ?? computedSubTotal) || 0;
  const discountTotal = Number(invoice.discountTotal ?? invoice.totalDiscount ?? 0) || 0;
  const taxableAmount = Number(invoice.taxableAmount ?? invoice.totalTaxableAmount ?? Math.max(0, subTotal - discountTotal)) || 0;
  const vatRate = Number(invoice.vatRate ?? 13);
  const vatAmount = Number(invoice.vatAmount ?? invoice.totalVatAmount ?? Math.round(taxableAmount * (vatRate / 100))) || 0;
  const grandTotal = Number(invoice.grandTotal ?? (taxableAmount + vatAmount)) || 0;
  const paidAmount = Number(invoice.paidAmount ?? invoice.amountPaid ?? 0) || 0;
  const balanceDue = Number(invoice.balanceDue ?? Math.max(0, grandTotal - paidAmount)) || 0;

  const formattedDate = (() => {
    const raw = invoice.createdAt || invoice.date;
    if (!raw) return new Date().toISOString().slice(0, 10);
    const d = new Date(raw);
    if (isNaN(d.getTime())) return String(raw).slice(0, 10);
    return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  })();

  const isoDate = (invoice.date || invoice.createdAt || new Date().toISOString()).slice(0, 10);
  const bsDateObj = adToBs(isoDate);
  const odometer = jobCard?.vehicle?.odometerReading;
  const vinNumber = jobCard?.vehicle?.vinNumber || jobCard?.vehicle?.chassisNumber;
  const isCreditNote = invoice.type === 'Credit Note' || grandTotal < 0;
  const isOtcInvoice = Boolean(
    invoice.salesOrderId ||
      invoice.salesOrderNumber ||
      invoice.jobCardId === 'JC-OTC' ||
      invoice.jobCardNumber === 'OTC-SALES' ||
      (invoice.jobCardNumber || '').startsWith('PSO-') ||
      invoice.vehicleReg === 'OTC-WALKIN' ||
      (invoice.invoiceNumber || '').startsWith('OTC-')
  );
  const otcOrderRef =
    invoice.salesOrderNumber ||
    (invoice.jobCardNumber && invoice.jobCardNumber !== 'OTC-SALES' ? invoice.jobCardNumber : invoice.paymentReference) ||
    invoice.invoiceNumber;
  const totalPartsQty = items.reduce((sum, it) => sum + (Number(it.quantity) || 0), 0);
  const docTitle = isCreditNote
    ? 'CREDIT NOTE'
    : isPanBill
      ? 'PAN BILL (NON-VAT)'
      : isOtcInvoice
        ? 'OTC TAX INVOICE'
        : 'TAX INVOICE';

  const existingPrintCount = Math.max(0, Number(invoice.printCount || 0));
  const isCopyPrint = existingPrintCount >= 1;
  const copyNumber = existingPrintCount;
  const isVoided = Boolean(
    invoice.isCancelled || invoice.status === 'Voided' || invoice.documentStatus === 'Voided'
  );

  // Ensure Rs. 0 Free Service bills and fully-paid invoices always reflect Paid status (unless Voided)
  const effectiveStatus: Invoice['status'] = isVoided
    ? 'Voided'
    : isCreditNote
      ? 'Paid'
      : invoice.status === 'Paid' || grandTotal <= 0.01 || paidAmount >= grandTotal - 0.01 || balanceDue <= 0.01
        ? 'Paid'
        : paidAmount > 0.01
          ? 'Partially Paid'
          : 'Unpaid';
  const effectiveBalanceDue =
    effectiveStatus === 'Paid' || effectiveStatus === 'Voided'
      ? 0
      : Math.max(0, round2(grandTotal - paidAmount));

  const statusBadge =
    effectiveStatus === 'Voided'
      ? 'bg-red-100 text-[#B91C1C] border-red-400'
      : effectiveStatus === 'Paid'
        ? 'bg-green-50 text-[#16A34A] border-green-300'
        : effectiveStatus === 'Partially Paid'
          ? 'bg-amber-50 text-[#B45309] border-amber-300'
          : 'bg-red-50 text-[#DC2626] border-red-300';

  const handlePrint = () => {
    const suffix = isCopyPrint ? `-COPY-${copyNumber}` : '-ORIGINAL';
    printElement(printAreaRef.current, `${docTitle.replace(/\s+/g, '-')}-${invoice.invoiceNumber}${suffix}`);
    onRecordPrint?.(invoice);
  };

  // ESC closes inner dialogs first, then the invoice preview; Ctrl/Cmd+P prints
  useEscapeKey(true, onClose);
  useEscapeKey(isCnOpen, () => setIsCnOpen(false));
  usePrintShortcut(!isCnOpen, handlePrint);

  const gatePassNumber = gatePass?.passNumber || `GP-${invoice.invoiceNumber.replace(/^TAX-/, '')}`;
  const gatePassAuthBy = gatePass?.authorizedBy || 'Workshop Manager';
  const gatePassTime = gatePass?.issueTime || new Date(invoice.createdAt || Date.now()).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  return (
    <div className="print-modal-root fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/40 backdrop-blur-[2px] p-3 sm:p-5 overflow-y-auto">
      <div className="bg-white rounded-2xl shadow-[0_24px_64px_-16px_rgba(16,24,40,0.18)] max-w-4xl w-full max-h-[94vh] flex flex-col overflow-hidden border border-[#E8EBF0]">
        {/* Modal Action Toolbar (hidden during print) */}
        <div className="print:hidden flex flex-wrap items-center justify-between gap-3 px-6 py-4 border-b border-[#ECEEF2] bg-white">
          <div className="flex items-center space-x-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[#EEF2FF] border border-[#C7D2FE] text-[#2450e6] flex items-center justify-center shrink-0">
              <Printer className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="text-[15px] font-bold text-[#111827] tracking-tight truncate">
                  {docTitle} · <span className="font-mono text-[#2450e6]">{invoice.invoiceNumber}</span>
                </h2>
                <span className="px-2 py-0.5 text-[10px] font-semibold rounded-md bg-[#EEF2FF] text-[#2450e6] border border-[#C7D2FE] shrink-0">
                  IRD 13% VAT
                </span>
                {isCopyPrint ? (
                  <span className="px-2 py-0.5 text-[10px] font-bold rounded-md bg-amber-50 text-amber-800 border border-amber-300 shrink-0">
                    COPY OF ORIGINAL (#{copyNumber})
                  </span>
                ) : (
                  <span className="px-2 py-0.5 text-[10px] font-bold rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 shrink-0">
                    ORIGINAL
                  </span>
                )}
              </div>
              <p className="text-xs text-[#6B7280] mt-0.5">
                {isCopyPrint
                  ? `Already printed ${existingPrintCount} time(s)${invoice.printedBy ? ` · Last by ${invoice.printedBy}` : ''} · Next print stamped "Copy of Original"`
                  : 'First print issues Original copy; every reprint is automatically marked "Copy of Original"'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!isCreditNote && !isVoided && onCreateCreditNote && (
              <button
                type="button"
                onClick={() => {
                  setCnTaxable(Math.abs(taxableAmount));
                  setCnReason('Customer billing adjustment / service or part return');
                  setIsCnOpen(true);
                }}
                className="inline-flex items-center space-x-1.5 h-9 px-3.5 bg-[#FEF2F2] hover:bg-[#FEE2E2] text-[#DC2626] border border-[#FECACA] text-xs font-semibold rounded-xl transition cursor-pointer"
                title="Add Sales Invoice Credit Note (separate from Purchase Orders)"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Add Credit Note</span>
              </button>
            )}
            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center space-x-1.5 h-9 px-4 bg-[#2450e6] hover:bg-[#1d42c4] text-white text-xs font-semibold rounded-xl shadow-xs transition cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>{isCopyPrint ? `Print Copy #${copyNumber} (Copy of Original)` : 'Print Original / Save PDF'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="w-9 h-9 rounded-xl border border-[#E5E7EB] bg-white hover:bg-[#F8F9FB] text-[#6B7280] hover:text-[#111827] flex items-center justify-center transition cursor-pointer"
              aria-label="Close invoice modal"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {cnSubmittedMsg && (
          <div className="print:hidden px-6 py-2.5 bg-[#ECFDF3] border-b border-[#BBF7D0] text-[#15803D] text-xs font-semibold flex items-center justify-between">
            <span>{cnSubmittedMsg}</span>
            <button type="button" onClick={() => setCnSubmittedMsg(null)} className="text-[#15803D] hover:underline text-[11px] cursor-pointer">
              Dismiss
            </button>
          </div>
        )}

        {/* Scrollable Preview Wrapper */}
        <div className="overflow-y-auto flex-1 bg-[#F8F9FB] p-4 sm:p-6">
          {/* Single-Page A4 Printable Sheet (Tax Invoice + Detachable Vehicle Exit Gate Pass) */}
          <div
            ref={printAreaRef}
            className={`a4-sheet invoice-single-a4 relative bg-[#FFFFFF] mx-auto max-w-[210mm] border border-[#E2E8F0] print:border-0 text-[#0F172A] text-xs overflow-hidden ${designerFontClass}`}
          >
            {/* IRD Print Watermark for Reprints ("COPY OF ORIGINAL") or Voided Invoices */}
            {(isCopyPrint || isVoided) && (
              <div className="pointer-events-none select-none absolute inset-0 flex items-center justify-center z-10 overflow-hidden">
                <div
                  className={`border-4 rounded-xl px-6 py-2 font-extrabold tracking-[0.22em] uppercase text-center -rotate-24 ${
                    isVoided
                      ? 'border-red-500/30 text-red-600/20 text-3xl'
                      : 'border-slate-500/25 text-slate-600/18 text-2xl'
                  }`}
                >
                  {isVoided ? 'CANCELLED / VOIDED' : `COPY OF ORIGINAL (${copyNumber})`}
                </div>
              </div>
            )}

            {/* Top Brand Accent / 60-Layout Designer Header Decoration */}
            {templateConfig?.layoutId ? (
              renderInvoiceHeaderDecoration(
                templateConfig.headerStyle || activeLayout.headerStyle,
                brandPrimary,
                brandAccent,
                activeLayout.variantIndex
              )
            ) : (
              <div className="h-1.5 print:h-1 w-full" style={{ backgroundColor: brandPrimary }} />
            )}

            <div className="p-5 sm:p-6 print:p-0 print:pt-1.5 space-y-3.5 print:space-y-2 relative z-20">
              {isVoided && (
                <div className="border border-red-300 bg-red-50 rounded-lg px-3 py-1.5 text-[10px] text-red-800 flex flex-wrap items-center justify-between gap-2">
                  <span>
                    <strong>CANCELLED / VOIDED BILL:</strong> {invoice.cancellationReason || 'Cancelled per IRD rule'}
                    {invoice.cancellationCreditNoteNumber ? ` · Reversed via Credit Note ${invoice.cancellationCreditNoteNumber}` : ''}
                  </span>
                  <span className="font-mono">
                    {invoice.cancelledBy ? `By ${invoice.cancelledBy}` : ''}
                    {invoice.cancelledAt ? ` · ${invoice.cancelledAt.slice(0, 10)}` : ''}
                  </span>
                </div>
              )}

              {/* Two-Column Executive Masthead */}
              <div
                className="flex flex-col sm:flex-row justify-between items-start gap-3 print:gap-2 pb-3 print:pb-2 border-b-2"
                style={{ borderColor: brandPrimary }}
              >
                <div className="space-y-0.5 max-w-[60%]">
                  {templateConfig?.showLogo && templateConfig?.logoDataUrl && (
                    <img
                      src={templateConfig.logoDataUrl}
                      alt={workshopName}
                      className={`${designerLogoClass} object-contain mb-1`}
                    />
                  )}
                  <h1
                    className="text-base print:text-sm font-extrabold tracking-tight uppercase leading-tight"
                    style={{ color: brandPrimary }}
                  >
                    {workshopName}
                  </h1>
                  {legalEntity && legalEntity !== workshopName && (
                    <p className="text-[11px] print:text-[10px] font-semibold text-[#0F172A]">{legalEntity}</p>
                  )}
                  <p className="text-[11px] print:text-[10px] text-[#64748B] leading-snug">{workshopAddress}</p>
                  <p className="text-[11px] print:text-[10px] text-[#64748B]">
                    Tel: <span className="text-[#0F172A] font-medium">{workshopPhone}</span>
                    {workshopEmail && (
                      <>
                        {' · '}Email: <span className="text-[#0F172A] font-medium">{workshopEmail}</span>
                      </>
                    )}
                  </p>
                  <p className="text-[11px] print:text-[10px] font-mono font-bold text-[#0F172A]">
                    Seller PAN / VAT No.: <span style={{ color: brandPrimary }}>{workshopPan}</span>
                  </p>
                </div>

                <div className="sm:text-right flex flex-col sm:items-end space-y-1 print:space-y-0.5">
                  <div className="flex flex-wrap items-center sm:justify-end gap-1.5">
                    <div
                      className="inline-block px-3 py-0.5 border-2 font-extrabold text-xs tracking-widest uppercase"
                      style={{ borderColor: brandPrimary, color: brandPrimary }}
                    >
                      {docTitle}
                    </div>
                    <span className={`inline-block px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider border rounded ${statusBadge}`}>
                      {effectiveStatus}
                    </span>
                  </div>
                  {isCopyPrint && (
                    <div className="inline-block px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-wider border border-amber-500 bg-amber-50 text-amber-900 rounded">
                      Copy of Original · Copy #{copyNumber}
                    </div>
                  )}
                  <p className="text-[9px] text-[#64748B]">
                    Section 14, Nepal Value Added Tax Act, 2052
                  </p>
                  <div className="space-y-0.5 text-[10px] leading-tight">
                    <div>
                      <span className="text-[#64748B]">Invoice No.: </span>
                      <span className="font-mono font-bold text-[#0F172A]">{invoice.invoiceNumber}</span>
                      {' · '}
                      <span className="text-[#64748B]">FY: </span>
                      <span className="font-mono font-bold text-[#0F172A]">{fiscalYear}</span>
                    </div>
                    {isCreditNote && invoice.originalInvoiceNumber && (
                      <div>
                        <span className="text-[#64748B]">Against Invoice: </span>
                        <span className="font-mono font-bold text-[#DC2626]">{invoice.originalInvoiceNumber}</span>
                      </div>
                    )}
                    <div>
                      <span className="text-[#64748B]">Date (B.S.): </span>
                      <span className="font-mono font-bold text-[#2450e6]">{bsDateObj.fullLabel}</span>
                    </div>
                    <div>
                      <span className="text-[#64748B]">Date (A.D.): </span>
                      <span className="font-semibold text-[#0F172A]">{formattedDate}</span>
                      <span className="text-[#64748B] font-mono ml-1">({isoDate})</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Buyer & Vehicle Information Grid */}
              <div className="grid grid-cols-2 gap-3 print:gap-2">
                <div className="border border-[#E2E8F0] rounded-lg p-2.5 print:p-2 space-y-0.5">
                  <div className="flex items-center justify-between pb-1 border-b border-[#E2E8F0]">
                    <p className="text-[9px] font-bold uppercase tracking-wider text-[#0284C7]">
                      {invoice.billedToType === 'Company' || invoice.companyName
                        ? 'Billed To (Company / VAT Buyer)'
                        : 'Billed To (Buyer Details)'}
                    </p>
                    {(invoice.billedToType === 'Company' || invoice.companyName) && (
                      <span className="px-1.5 py-0.5 text-[8px] font-bold uppercase rounded bg-sky-50 text-[#2450e6] border border-sky-200">
                        Company Bill
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] font-bold text-[#0F172A] pt-0.5">
                    {invoice.companyName || invoice.customerName}
                  </p>
                  <div className="grid grid-cols-[88px_1fr] gap-y-0.5 text-[10px] leading-tight">
                    <span className="text-[#64748B]">Buyer VAT/PAN:</span>
                    <span className="font-mono font-bold text-[#2450e6]">
                      {invoice.customerPan || invoice.customerPanVat || 'Consumer (Unregistered)'}
                    </span>
                    {(invoice.companyAddress || invoice.customerAddress) && (
                      <>
                        <span className="text-[#64748B]">Address:</span>
                        <span className="text-[#0F172A] leading-tight">
                          {invoice.companyAddress || invoice.customerAddress}
                        </span>
                      </>
                    )}
                    <span className="text-[#64748B]">Phone:</span>
                    <span className="font-mono text-[#0F172A]">
                      {invoice.companyPhone || invoice.customerPhone || 'N/A'}
                    </span>
                    {invoice.buyerContactPerson &&
                      invoice.buyerContactPerson !== (invoice.companyName || invoice.customerName) && (
                        <>
                          <span className="text-[#64748B]">Attn / Owner:</span>
                          <span className="font-medium text-[#0F172A]">{invoice.buyerContactPerson}</span>
                        </>
                      )}
                    <span className="text-[#64748B]">Payment Mode:</span>
                    <span className="font-semibold text-[#2450e6]">
                      {invoice.paymentMethod || 'Cash'}
                      {invoice.paymentReference ? ` · Ref: ${invoice.paymentReference}` : ''}
                    </span>
                  </div>
                </div>

                <div className="border border-[#E2E8F0] rounded-lg p-2.5 print:p-2 space-y-0.5">
                  <p className="text-[9px] font-bold uppercase tracking-wider text-[#0284C7] pb-1 border-b border-[#E2E8F0]">
                    {isOtcInvoice ? 'OTC Spares Sales & Dispatch Ref' : 'Vehicle & Job Reference'}
                  </p>
                  {isOtcInvoice ? (
                    <>
                      <p className="text-[11px] font-mono font-bold text-[#0F172A] pt-0.5">
                        Order #{otcOrderRef}
                      </p>
                      <div className="grid grid-cols-[90px_1fr] gap-y-0.5 text-[10px] leading-tight">
                        <span className="text-[#64748B]">Sale Channel:</span>
                        <span className="font-semibold text-[#2450e6]">Over-the-Counter Spares</span>
                        <span className="text-[#64748B]">Discount Applied:</span>
                        <span className="font-medium text-[#0F172A]">
                          {discountTotal > 0
                            ? invoice.discountType === 'percent' && invoice.discountValue
                              ? `${invoice.discountValue}% (NPR ${formatNPR(discountTotal)})`
                              : `NPR ${formatNPR(discountTotal)}`
                            : 'None'}
                        </span>
                        <span className="text-[#64748B]">Items / Units:</span>
                        <span className="font-mono text-[#0F172A]">{items.length} SKU(s) · {totalPartsQty} unit(s)</span>
                        <span className="text-[#64748B]">Dispatch Status:</span>
                        <span className="font-semibold text-[#16A34A]">Dispatched from Spares Store</span>
                      </div>
                    </>
                  ) : (
                    <>
                      <p className="text-[11px] font-mono font-bold text-[#0F172A] pt-0.5">
                        {invoice.vehicleReg || 'N/A'}
                      </p>
                      <div className="grid grid-cols-[82px_1fr] gap-y-0.5 text-[10px] leading-tight">
                        <span className="text-[#64748B]">Vehicle:</span>
                        <span className="font-medium text-[#0F172A]">
                          {[invoice.vehicleBrand, invoice.vehicleModel].filter(Boolean).join(' ') || 'Multi-Brand Vehicle'}
                        </span>
                        <span className="text-[#64748B]">Job Card #:</span>
                        <span className="font-mono font-semibold text-[#0F172A]">{invoice.jobCardNumber || 'DIRECT'}</span>
                        {odometer !== undefined && odometer > 0 && (
                          <>
                            <span className="text-[#64748B]">Odometer:</span>
                            <span className="font-mono text-[#0F172A]">{odometer.toLocaleString('en-IN')} km</span>
                          </>
                        )}
                        {vinNumber && (
                          <>
                            <span className="text-[#64748B]">VIN / Chassis:</span>
                            <span className="font-mono text-[#0F172A]">{vinNumber}</span>
                          </>
                        )}
                      </div>
                    </>
                  )}
                </div>
              </div>

              {/* Line Items Table */}
              <div>
                <table className="w-full text-left border-collapse border border-[#CBD5E1] text-[10px]">
                  <thead>
                    <tr className="font-semibold" style={{ backgroundColor: brandPrimary, color: brandText }}>
                      <th className="py-1.5 print:py-1 px-2 border-r border-white/20 w-8 text-center">S.N.</th>
                      <th className="py-1.5 print:py-1 px-2.5 border-r border-white/20">Particulars / Description</th>
                      <th className="py-1.5 print:py-1 px-2 border-r border-white/20 text-center w-18">HSN / SAC</th>
                      <th className="py-1.5 print:py-1 px-1.5 border-r border-white/20 text-center w-10">Qty</th>
                      <th className="py-1.5 print:py-1 px-2 border-r border-white/20 text-right w-20">Rate (NPR)</th>
                      <th className="py-1.5 print:py-1 px-2 border-r border-white/20 text-right w-22">Taxable Amt</th>
                      <th className="py-1.5 print:py-1 px-2 text-right w-22">Total (NPR)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0]">
                    {items.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-4 text-center text-[#64748B]">
                          No itemized lines recorded on this invoice.
                        </td>
                      </tr>
                    ) : (
                      items.map((item, index) => {
                        const qty = Number(item.quantity || 1);
                        const rate = Number(item.unitPrice || 0);
                        const lineTaxable = Number(item.taxableAmount ?? qty * rate);
                        const lineTotal = Number(item.totalAmount ?? Math.round(lineTaxable * (1 + vatRate / 100)));

                        return (
                          <tr key={item.id || index} className={index % 2 === 1 ? 'bg-[#F8FAFC]' : 'bg-[#FFFFFF]'}>
                            <td className="py-1.5 print:py-1 px-2 border-r border-[#E2E8F0] text-center font-mono text-[#64748B]">
                              {index + 1}
                            </td>
                            <td className="py-1.5 print:py-1 px-2.5 border-r border-[#E2E8F0]">
                              <span className="font-semibold text-[#0F172A]">{item.description}</span>
                              <span className="text-[9px] text-[#64748B] ml-1.5">({item.itemType || 'Service'})</span>
                              {(item.batchNumber || (item.serialNumbers && item.serialNumbers.length > 0) || item.warrantyEndDate) && (
                                <div className="text-[8.5px] font-mono text-[#475569] mt-0.5">
                                  {item.batchNumber ? `Batch: ${item.batchNumber}${item.expiryDate ? ` · Exp: ${item.expiryDate}` : ''}` : ''}
                                  {item.serialNumbers && item.serialNumbers.length > 0
                                    ? `${item.batchNumber ? ' · ' : ''}SN/IMEI: ${item.serialNumbers.join(', ')}`
                                    : ''}
                                  {item.warrantyEndDate ? ` · Warranty till: ${item.warrantyEndDate}` : ''}
                                </div>
                              )}
                            </td>
                            <td className="py-1.5 print:py-1 px-2 border-r border-[#E2E8F0] text-center font-mono text-[9px] text-[#64748B]">
                              {item.hsnSacCode || (item.itemType === 'Labor' ? '998714' : '87082900')}
                            </td>
                            <td className="py-1.5 print:py-1 px-1.5 border-r border-[#E2E8F0] text-center font-mono tabular-nums">
                              {qty}
                            </td>
                            <td className="py-1.5 print:py-1 px-2 border-r border-[#E2E8F0] text-right font-mono tabular-nums">
                              {formatNPR(rate)}
                            </td>
                            <td className="py-1.5 print:py-1 px-2 border-r border-[#E2E8F0] text-right font-mono tabular-nums">
                              {formatNPR(lineTaxable)}
                            </td>
                            <td className="py-1.5 print:py-1 px-2 text-right font-mono font-semibold text-[#0F172A] tabular-nums">
                              {formatNPR(lineTotal)}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

              {/* Amount in Words + Accounting Summary */}
              <div className="grid grid-cols-12 gap-3 print:gap-2 items-start print-avoid-break">
                {/* Left Column: Amount in Words, IRD CBMS & Payment QR */}
                <div className="col-span-7 space-y-2 print:space-y-1.5">
                  <div className="border border-[#E2E8F0] rounded-lg p-2 print:p-1.5 bg-[#F8FAFC]">
                    <p className="text-[9px] font-bold uppercase tracking-wider text-[#64748B]">
                      Amount in Words
                    </p>
                    <p className="text-[11px] print:text-[10px] font-bold text-[#0F172A] mt-0.5 leading-snug">
                      {numberToWordsNPR(Math.abs(grandTotal))}
                    </p>
                  </div>

                  <div className="border border-[#E2E8F0] rounded-lg p-2 print:p-1.5 space-y-0.5">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center space-x-1.5 text-[10px] font-bold text-[#0F172A]">
                        <CheckCircle2 className="w-3 h-3 text-[#16A34A]" />
                        <span>IRD CBMS E-Billing Verification</span>
                      </div>
                      {invoice.isLocked && (
                        <span className="inline-flex items-center space-x-1 text-[9px] font-semibold text-[#B45309] bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded">
                          <Lock className="w-2.5 h-2.5" />
                          <span>Immutable</span>
                        </span>
                      )}
                    </div>
                    <p className="text-[9px] text-[#64748B] font-mono">
                      Ack Ref: {invoice.irdSyncDetails?.cbmsAckNumber || `CBMS-${invoice.invoiceNumber}`} · FY {fiscalYear}
                    </p>
                  </div>

                  <div className="flex items-center space-x-2.5 border border-[#E2E8F0] rounded-lg p-2 print:p-1.5">
                    <div className="w-10 h-10 bg-[#2450e6] text-white p-1 rounded flex items-center justify-center flex-shrink-0">
                      <QrCode className="w-8 h-8" />
                    </div>
                    <div className="space-y-0.5 leading-tight">
                      <p className="font-bold text-[#0F172A] text-[10px]">Fonepay / NepalPay Dynamic QR</p>
                      <p className="text-[9px] text-[#64748B]">
                        Scan using mobile banking, eSewa, or Khalti · Merchant: <span className="font-mono font-semibold text-[#0284C7]">{workshopName}</span>
                      </p>
                    </div>
                  </div>
                </div>

                {/* Right Column: Financial Breakdown Table */}
                <div className="col-span-5 border border-[#CBD5E1] rounded-lg overflow-hidden">
                  <div className="divide-y divide-[#E2E8F0] text-[10px]">
                    <div className="flex justify-between px-3 py-1.5 print:py-1">
                      <span className="text-[#64748B]">Gross Subtotal</span>
                      <span className="font-mono font-semibold text-[#0F172A] tabular-nums">
                        NPR {formatNPR(subTotal)}
                      </span>
                    </div>
                    {discountTotal > 0 && (
                      <div className="flex justify-between px-3 py-1.5 print:py-1">
                        <span className="text-[#64748B]">
                          Less: Discount{invoice.discountType === 'percent' && invoice.discountValue ? ` (${invoice.discountValue}%)` : ''}
                        </span>
                        <span className="font-mono font-semibold text-[#DC2626] tabular-nums">
                          - NPR {formatNPR(discountTotal)}
                        </span>
                      </div>
                    )}
                    {exciseTotal > 0 && (
                      <div className="flex justify-between px-3 py-1.5 print:py-1">
                        <span className="text-[#64748B]">Excise Duty (Schedule 13)</span>
                        <span className="font-mono font-semibold text-[#0F172A] tabular-nums">
                          NPR {formatNPR(exciseTotal)}
                        </span>
                      </div>
                    )}
                    <div className="flex justify-between px-3 py-1.5 print:py-1">
                      <span className="text-[#64748B]">{isPanBill ? 'Net Amount (Non-VAT)' : 'Taxable Amount'}</span>
                      <span className="font-mono font-semibold text-[#0F172A] tabular-nums">
                        NPR {formatNPR(taxableAmount)}
                      </span>
                    </div>
                    {!isPanBill && (
                      <div className="flex justify-between px-3 py-1.5 print:py-1">
                        <span className="font-semibold" style={{ color: brandPrimary }}>
                          Value Added Tax ({vatRate}%)
                        </span>
                        <span className="font-mono font-bold tabular-nums" style={{ color: brandPrimary }}>
                          NPR {formatNPR(vatAmount)}
                        </span>
                      </div>
                    )}
                    <div
                      className="flex justify-between px-3 py-2 print:py-1.5 text-[11px] font-extrabold"
                      style={{ backgroundColor: brandPrimary, color: brandText }}
                    >
                      <span>Grand Total</span>
                      <span className="font-mono tabular-nums">NPR {formatNPR(grandTotal)}</span>
                    </div>
                    <div className="flex justify-between px-3 py-1.5 print:py-1 bg-[#F8FAFC]">
                      <span className="text-[#16A34A] font-semibold">Amount Paid</span>
                      <span className="font-mono font-semibold text-[#16A34A] tabular-nums">
                        NPR {formatNPR(paidAmount)}
                      </span>
                    </div>
                    <div className="flex justify-between px-3 py-1.5 print:py-1 bg-[#FFFFFF]">
                      <span className="font-bold text-[#0F172A]">Balance Due</span>
                      <span className={`font-mono font-bold tabular-nums ${effectiveBalanceDue > 0 ? 'text-[#DC2626]' : 'text-[#16A34A]'}`}>
                        NPR {formatNPR(effectiveBalanceDue)}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Terms & 3-Column Signature Block */}
              <div className="pt-2.5 print:pt-1.5 border-t border-[#E2E8F0] space-y-4 print:space-y-2.5 print-avoid-break">
                <div className="text-[9px] text-[#64748B] leading-snug">
                  <strong className="text-[#0F172A]">Terms &amp; Conditions:</strong>{' '}
                  {templateConfig?.footerNote ||
                    (isOtcInvoice
                      ? 'Over-the-counter genuine spare parts once sold and unsealed cannot be returned unless defective under OEM policy. Please verify part SKUs and quantities at the spares counter before leaving. E.&O.E.'
                      : 'Goods and services once invoiced are subject to standard workshop warranty terms. Please verify vehicle items and gate pass prior to exit. E.&O.E.')}
                </div>

                <div className="grid grid-cols-3 gap-6 pt-4 print:pt-3 text-center text-[10px]">
                  <div>
                    <div className="border-t border-[#94A3B8] pt-1 font-semibold text-[#0F172A]">
                      Prepared By
                    </div>
                    <p className="text-[9px] text-[#64748B]">{isOtcInvoice ? 'Spares Counter Desk' : 'Billing Desk'}</p>
                  </div>
                  <div>
                    <div className="border-t border-[#94A3B8] pt-1 font-semibold text-[#0F172A]">
                      Customer Signature
                    </div>
                    <p className="text-[9px] text-[#64748B]">
                      {isOtcInvoice ? 'Spare Parts Received in Good Condition' : 'Vehicle Received in Good Order'}
                    </p>
                  </div>
                  <div>
                    <div className="border-t border-[#2450e6] pt-1 font-bold text-[#2450e6]">
                      Authorized Signatory
                    </div>
                    <p className="text-[9px] text-[#64748B]">For {workshopName}</p>
                  </div>
                </div>
              </div>

              {/* Compact Detachable Exit / Store Dispatch Slip Footer Section (Fits Together on Single A4 Sheet) */}
              {!isCreditNote && (
                <div className="pt-2.5 print:pt-2 mt-1 border-t-2 border-dashed border-[#94A3B8] print-avoid-break">
                  <div className="flex items-center justify-between text-[8.5px] text-[#64748B] uppercase tracking-wider mb-1.5 print:mb-1">
                    <span className="inline-flex items-center space-x-1 font-semibold">
                      <Scissors className="w-2.5 h-2.5 text-[#64748B]" />
                      <span>
                        {isOtcInvoice
                          ? 'Detach Along Perforation — Present Slip to Spares Store / Exit Security'
                          : 'Detach Along Perforation — Present Slip to Main Gate Security'}
                      </span>
                    </span>
                    <span className="font-mono font-bold text-[#2450e6]">{workshopName}</span>
                  </div>

                  <div className="border border-[#2450e6] rounded-lg overflow-hidden">
                    <div className="bg-[#2450e6] text-white px-2.5 py-1 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center space-x-1.5">
                        <Shield className="w-3 h-3 text-[#0EA5E9]" />
                        <span className="text-[10px] font-extrabold uppercase tracking-wider">
                          {isOtcInvoice ? 'OTC Spares Dispatch & Store Exit Slip' : 'Vehicle Exit Gate Pass'}
                        </span>
                        <span className="text-[9px] font-mono text-sky-200">
                          #{gatePassNumber}
                        </span>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded text-[8.5px] font-extrabold uppercase tracking-wider ${
                          effectiveStatus === 'Paid'
                            ? 'bg-[#16A34A] text-white'
                            : 'bg-[#DC2626] text-white'
                        }`}
                      >
                        {effectiveStatus === 'Paid'
                          ? isOtcInvoice
                            ? 'PAID — CLEARED FOR SPARES DISPATCH'
                            : 'PAID — CLEARED FOR EXIT'
                          : `BALANCE DUE (NPR ${formatNPR(effectiveBalanceDue)}) — HOLD AT GATE`}
                      </span>
                    </div>

                    <div className="p-2.5 print:p-2 bg-[#FFFFFF] space-y-2 print:space-y-1.5 text-[9.5px] leading-tight">
                      <div className="grid grid-cols-4 gap-x-2.5 gap-y-1">
                        {isOtcInvoice ? (
                          <>
                            <div>
                              <span className="text-[#64748B] uppercase text-[8px] font-semibold block">OTC Order #</span>
                              <span className="font-mono font-extrabold text-[#0F172A] text-[10px]">
                                {otcOrderRef}
                              </span>
                            </div>
                            <div>
                              <span className="text-[#64748B] uppercase text-[8px] font-semibold block">Tax Invoice #</span>
                              <span className="font-mono font-bold text-[#0284C7]">
                                {invoice.invoiceNumber}
                              </span>
                            </div>
                            <div>
                              <span className="text-[#64748B] uppercase text-[8px] font-semibold block">Dispatched Qty</span>
                              <span className="font-mono font-semibold text-[#0F172A]">
                                {items.length} SKU(s) · {totalPartsQty} unit(s)
                              </span>
                            </div>
                            <div>
                              <span className="text-[#64748B] uppercase text-[8px] font-semibold block">Date (B.S. / A.D.)</span>
                              <span className="font-mono font-semibold text-[#2450e6]">
                                {bsDateObj.formatted} BS
                              </span>{' '}
                              <span className="text-[#64748B] font-mono">({isoDate})</span>
                            </div>
                          </>
                        ) : (
                          <>
                            <div>
                              <span className="text-[#64748B] uppercase text-[8px] font-semibold block">Vehicle Reg #</span>
                              <span className="font-mono font-extrabold text-[#0F172A] text-[10px]">
                                {invoice.vehicleReg || 'N/A'}
                              </span>
                            </div>
                            <div>
                              <span className="text-[#64748B] uppercase text-[8px] font-semibold block">Make / Model</span>
                              <span className="font-semibold text-[#0F172A]">
                                {[invoice.vehicleBrand, invoice.vehicleModel].filter(Boolean).join(' ') || 'Vehicle'}
                              </span>
                            </div>
                            <div>
                              <span className="text-[#64748B] uppercase text-[8px] font-semibold block">Job Card / Invoice #</span>
                              <span className="font-mono font-semibold text-[#0F172A]">
                                {invoice.jobCardNumber || 'DIRECT'} · {invoice.invoiceNumber}
                              </span>
                            </div>
                            <div>
                              <span className="text-[#64748B] uppercase text-[8px] font-semibold block">Date (B.S. / A.D.)</span>
                              <span className="font-mono font-semibold text-[#2450e6]">
                                {bsDateObj.formatted} BS
                              </span>{' '}
                              <span className="text-[#64748B] font-mono">({isoDate})</span>
                            </div>
                          </>
                        )}
                        <div>
                          <span className="text-[#64748B] uppercase text-[8px] font-semibold block">
                            {isOtcInvoice ? 'Buyer / Company' : 'Owner / Company'}
                          </span>
                          <span className="font-semibold text-[#0F172A] truncate block">
                            {invoice.companyName || invoice.customerName}
                          </span>
                        </div>
                        <div>
                          <span className="text-[#64748B] uppercase text-[8px] font-semibold block">Contact Phone</span>
                          <span className="font-mono text-[#0F172A]">
                            {invoice.companyPhone || invoice.customerPhone || 'N/A'}
                          </span>
                        </div>
                        <div>
                          <span className="text-[#64748B] uppercase text-[8px] font-semibold block">
                            {isOtcInvoice ? 'Payment Mode' : 'VIN / Odometer'}
                          </span>
                          <span className="font-mono text-[#0F172A]">
                            {isOtcInvoice
                              ? `${invoice.paymentMethod || 'Cash'} (${effectiveStatus})`
                              : `${vinNumber ? vinNumber.slice(-8) : 'N/A'}${odometer !== undefined && odometer > 0 ? ` · ${odometer.toLocaleString('en-IN')} km` : ''}`}
                          </span>
                        </div>
                        <div>
                          <span className="text-[#64748B] uppercase text-[8px] font-semibold block">Bill Total / Issued</span>
                          <span className="font-mono font-bold text-[#0F172A]">
                            NPR {formatNPR(grandTotal)} · {gatePassTime}
                          </span>
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-4 pt-3 print:pt-2.5 border-t border-[#E2E8F0] text-center text-[9px]">
                        <div>
                          <div className="border-t border-[#94A3B8] pt-0.5 font-semibold text-[#0F172A]">
                            {isOtcInvoice ? `Storekeeper (${gatePassAuthBy})` : `Authorized By (${gatePassAuthBy})`}
                          </div>
                        </div>
                        <div>
                          <div className="border-t border-[#94A3B8] pt-0.5 font-semibold text-[#0F172A]">
                            Main Gate Security Sign
                          </div>
                        </div>
                        <div>
                          <div className="border-t border-[#94A3B8] pt-0.5 font-semibold text-[#0F172A]">
                            {isOtcInvoice ? 'Buyer Receipt Sign' : 'Actual Exit Time: ____:____'}
                          </div>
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

      {/* Inline Sales Invoice Credit Note Modal */}
      {isCnOpen && onCreateCreditNote && (
        <div
          className="print:hidden fixed inset-0 z-[70] flex items-center justify-center bg-[#0F172A]/40 backdrop-blur-[2px] p-4"
          onClick={() => setIsCnOpen(false)}
        >
          <div
            className="bg-white rounded-2xl shadow-[0_24px_64px_-16px_rgba(16,24,40,0.18)] max-w-md w-full border border-[#E8EBF0] overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 bg-white border-b border-[#ECEEF2] flex items-center justify-between gap-3">
              <div className="flex items-center space-x-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-[#DC2626] flex items-center justify-center shrink-0">
                  <RotateCcw className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h4 className="font-bold text-[15px] text-[#111827] tracking-tight truncate">
                    Credit Note · {invoice.invoiceNumber}
                  </h4>
                  <p className="text-xs text-[#6B7280] mt-0.5 truncate">
                    Sales Invoice Credit Note (separate from Purchase Orders)
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsCnOpen(false)}
                aria-label="Close credit note dialog"
                className="w-9 h-9 rounded-xl border border-[#E5E7EB] bg-white hover:bg-[#F8F9FB] text-[#6B7280] hover:text-[#111827] flex items-center justify-center transition shrink-0 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const maxVal = Math.abs(taxableAmount);
                const applied = round2(Math.min(Math.max(0, cnTaxable), maxVal));
                if (applied <= 0) return;
                onCreateCreditNote(invoice, applied, cnReason.trim() || 'Invoice adjustment / return', cnMethod);
                setIsCnOpen(false);
                setCnSubmittedMsg(
                  `Credit Note issued against ${invoice.invoiceNumber} for ${formatAccountingNPR(round2(applied * 1.13))} (incl. 13% VAT).`
                );
              }}
            >
              <div className="p-6 bg-[#F8F9FB] space-y-4 text-xs">
                <div className="bg-white rounded-xl border border-[#E8EBF0] p-4 space-y-3.5">
                  <div>
                    <label className="block font-semibold text-[#374151] mb-1.5">
                      Credit Note Taxable Amount (Excl. 13% VAT) *
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min={1}
                      max={Math.abs(taxableAmount)}
                      value={cnTaxable}
                      onChange={(e) => setCnTaxable(parseFloat(e.target.value) || 0)}
                      className="w-full font-mono font-bold border border-[#E5E7EB] bg-white rounded-xl px-3 py-2 text-[#111827] outline-none focus:border-[#2450e6] focus:ring-2 focus:ring-[#2450e6]/15"
                      required
                    />
                    <div className="mt-2 flex justify-between text-[11px] text-[#6B7280] font-mono bg-[#F8F9FB] px-3 py-2 rounded-xl border border-[#E8EBF0]">
                      <span>13% VAT Reversal: {formatAccountingNPR(round2(cnTaxable * 0.13))}</span>
                      <span className="font-bold text-[#DC2626]">
                        Total Credit: {formatAccountingNPR(round2(cnTaxable * 1.13))}
                      </span>
                    </div>
                  </div>

                  <div>
                    <label className="block font-semibold text-[#374151] mb-1.5">Refund / Adjustment Mode</label>
                    <select
                      value={cnMethod}
                      onChange={(e) => setCnMethod(e.target.value as NepalPaymentMethod)}
                      className="w-full border border-[#E5E7EB] rounded-xl px-3 py-2 outline-none bg-white text-[#111827] focus:border-[#2450e6] focus:ring-2 focus:ring-[#2450e6]/15"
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
                      className="w-full border border-[#E5E7EB] bg-white rounded-xl px-3 py-2 text-[#111827] outline-none focus:border-[#2450e6] focus:ring-2 focus:ring-[#2450e6]/15"
                      required
                    />
                  </div>
                </div>
              </div>

              <div className="px-6 py-4 bg-white border-t border-[#ECEEF2] flex justify-end space-x-2.5">
                <button
                  type="button"
                  onClick={() => setIsCnOpen(false)}
                  className="h-9 px-4 border border-[#E5E7EB] bg-white rounded-xl text-xs font-semibold text-[#374151] hover:bg-[#F8F9FB] transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="h-9 px-5 bg-[#DC2626] hover:bg-[#B91C1C] text-white rounded-xl text-xs font-semibold shadow-xs transition cursor-pointer"
                >
                  Issue Invoice Credit Note
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
