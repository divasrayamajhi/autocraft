import React, { useState, useRef } from 'react';
import {
  Invoice,
  ManualSalesReturnRecord,
  PurchaseOrder,
  PurchaseReturnRecord,
  WorkshopProfile,
} from '../../types';
import { Printer, X } from 'lucide-react';
import { printElement } from '../../utils/printDocument';
import {
  formatAccountingNPR,
  isCreditNoteInvoice,
  isPurchaseOrderItcEligible,
  round2,
} from '../../utils/accountingEngine';
import { adToBs, formatBsYearMonthLabel } from '../../utils/nepaliDate';
import { VAT_ORDINANCE_2083_BS_LABEL } from '../../utils/vatOrdinance2083';

export type PrintVatRegisterView =
  | 'sales'
  | 'sales_returns'
  | 'purchase'
  | 'purchase_returns'
  | 'vat_return';

interface PrintIrdVatRegisterModalProps {
  type: PrintVatRegisterView;
  invoices: Invoice[];
  purchaseOrders: PurchaseOrder[];
  purchaseReturns?: PurchaseReturnRecord[];
  manualSalesReturns?: ManualSalesReturnRecord[];
  disallowed180DayVat?: number;
  profile: WorkshopProfile;
  filterMonth?: string;
  onClose: () => void;
}

export const PrintIrdVatRegisterModal: React.FC<PrintIrdVatRegisterModalProps> = ({
  type,
  invoices,
  purchaseOrders,
  purchaseReturns = [],
  manualSalesReturns = [],
  disallowed180DayVat = 0,
  profile,
  filterMonth = 'All',
  onClose,
}) => {
  const [activeView, setActiveView] = useState<PrintVatRegisterView>(type);
  const printAreaRef = useRef<HTMLDivElement>(null);

  const workshopName = profile?.name || 'Auto Workshop Pvt. Ltd.';
  const legalName = profile?.legalEntityName || workshopName;
  const pan = profile?.panVatNumber || '302849182';
  const fiscalYear = profile?.fiscalYear || '2083/84';

  // Sales totals (Net of Credit Notes)
  const totalTaxableSales = round2(
    invoices.reduce((acc, inv) => acc + Number(inv.taxableAmount ?? inv.totalTaxableAmount ?? inv.subTotal ?? 0), 0)
  );
  const totalVatSales = round2(
    invoices.reduce((acc, inv) => acc + Number(inv.vatAmount ?? inv.totalVatAmount ?? 0), 0)
  );
  const totalGrossSales = round2(
    invoices.reduce((acc, inv) => acc + Number(inv.grandTotal ?? 0), 0)
  );

  // Sales Return Register rows (IRD Credit Notes + Manual Returns)
  const irdSalesReturns = invoices.filter(isCreditNoteInvoice);
  const totalSalesReturnTaxable = round2(
    irdSalesReturns.reduce(
      (acc, inv) => acc + Math.abs(Number(inv.taxableAmount ?? inv.totalTaxableAmount ?? inv.subTotal ?? 0)),
      0
    ) + manualSalesReturns.reduce((acc, r) => acc + Math.abs(Number(r.subtotalAdjustment || 0)), 0)
  );
  const totalSalesReturnVat = round2(
    irdSalesReturns.reduce((acc, inv) => acc + Math.abs(Number(inv.vatAmount ?? inv.totalVatAmount ?? 0)), 0) +
      manualSalesReturns.reduce((acc, r) => acc + Math.abs(Number(r.vatAdjustment || 0)), 0)
  );
  const totalSalesReturnGross = round2(
    irdSalesReturns.reduce((acc, inv) => acc + Math.abs(Number(inv.grandTotal ?? 0)), 0) +
      manualSalesReturns.reduce((acc, r) => acc + Math.abs(Number(r.totalAdjustment || 0)), 0)
  );

  // Purchase totals: ONLY ITC-Eligible (Received / Billed) Supplier Bills per Nepal VAT Act 2052 Sec 17
  const eligiblePurchases = purchaseOrders.filter(isPurchaseOrderItcEligible);
  const grossTaxablePurchases = round2(
    eligiblePurchases.reduce((acc, po) => acc + Number(po.taxableAmount ?? po.subtotal ?? 0), 0)
  );
  const grossVatPurchases = round2(
    eligiblePurchases.reduce((acc, po) => acc + Number(po.vatTotal ?? 0), 0)
  );
  const totalGrossPurchases = round2(
    eligiblePurchases.reduce((acc, po) => acc + Number(po.totalAmount ?? 0), 0)
  );

  // Purchase Return totals (Debit Notes)
  const totalPurchaseReturnTaxable = round2(
    purchaseReturns.reduce((acc, r) => acc + Number(r.subtotal || 0), 0)
  );
  const totalPurchaseReturnVat = round2(
    purchaseReturns.reduce((acc, r) => acc + Number(r.vatAmount || 0), 0)
  );
  const totalPurchaseReturnGross = round2(
    purchaseReturns.reduce((acc, r) => acc + Number(r.totalAmount || 0), 0)
  );

  // Net Claimable Input VAT after Purchase Returns AND 180-Day Ordinance (23 Mangsir 2083) Add-Back
  const netTaxablePurchases = round2(Math.max(0, grossTaxablePurchases - totalPurchaseReturnTaxable));
  const netClaimableInputVat = round2(
    Math.max(0, grossVatPurchases - totalPurchaseReturnVat - round2(disallowed180DayVat))
  );

  // VAT Return Net Position
  const netPayable = round2(Math.max(0, totalVatSales - netClaimableInputVat));
  const carryForwardCredit = round2(Math.max(0, netClaimableInputVat - totalVatSales));

  const handlePrint = () => {
    printElement(printAreaRef.current, `IRD-VAT-${activeView}-${fiscalYear}`);
  };

  return (
    <div className="print-modal-root fixed inset-0 z-50 overflow-y-auto bg-[#0F172A]/40 backdrop-blur-[2px] flex items-center justify-center p-4 sm:p-6">
      <div className="bg-white w-full max-w-5xl rounded-2xl shadow-[0_24px_64px_-16px_rgba(16,24,40,0.18)] border border-[#E8EBF0] overflow-hidden flex flex-col max-h-[92vh]">
        {/* Modal Toolbar */}
        <div className="bg-white border-b border-[#ECEEF2] px-6 py-4 flex flex-wrap items-center justify-between gap-3 print:hidden">
          <div className="flex items-center space-x-3">
            <div className="w-10 h-10 rounded-xl bg-[#EEF2FF] border border-[#C7D2FE] text-[#2450e6] flex items-center justify-center shrink-0">
              <Printer className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-[15px] font-bold text-[#111827] tracking-tight leading-tight">
                Nepal IRD Statutory VAT Registers (Schedule 13 / Form VAT-01)
              </h3>
              <p className="text-xs text-[#6B7280] mt-0.5">
                Tax Period: {filterMonth === 'All' ? `FY ${fiscalYear} B.S. (All Months)` : formatBsYearMonthLabel(filterMonth)}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex flex-wrap bg-[#F8F9FB] p-1 rounded-xl border border-[#E5E7EB] text-xs">
              {(
                [
                  { id: 'sales', label: 'Sales' },
                  { id: 'sales_returns', label: 'Sales Return' },
                  { id: 'purchase', label: 'Purchase' },
                  { id: 'purchase_returns', label: 'Purchase Return' },
                  { id: 'vat_return', label: 'VAT Return' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveView(tab.id)}
                  className={`px-2.5 py-1.5 rounded-lg font-semibold transition cursor-pointer ${
                    activeView === tab.id
                      ? 'bg-white text-[#2450e6] shadow-xs'
                      : 'text-[#6B7280] hover:text-[#111827]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={handlePrint}
              className="h-9 px-4 bg-[#2450e6] hover:bg-[#1d42c4] text-white rounded-xl text-xs font-semibold flex items-center space-x-1.5 shadow-xs transition cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print A4 / PDF</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close VAT register preview"
              className="w-9 h-9 rounded-xl border border-[#E5E7EB] bg-white hover:bg-[#F8F9FB] text-[#6B7280] hover:text-[#111827] flex items-center justify-center transition cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Document Body */}
        <div className="overflow-y-auto flex-1 bg-[#F8F9FB] p-4 sm:p-6">
          <div
            ref={printAreaRef}
            className="a4-sheet p-6 sm:p-8 print:p-0 text-[#0F172A] bg-[#FFFFFF] border border-[#E2E8F0] print:border-0 font-sans text-xs"
          >
            {/* Header Section */}
            <div className="text-center border-b-2 border-[#2450e6] pb-4 mb-5">
              <p className="text-[11px] font-semibold text-[#64748B]">
                Government of Nepal | Ministry of Finance | Inland Revenue Department
              </p>
              <p className="text-xs font-bold text-[#0F172A]">
                Electronic Invoice Procedure 2082 &amp; Value Added Tax Rules 2052, Rule 23(1)
              </p>
              <h1 className="text-lg font-bold text-[#2450e6] mt-1 uppercase tracking-tight">
                {activeView === 'sales' && 'Schedule 13: Sales Register (Sales Book)'}
                {activeView === 'sales_returns' && 'Schedule 13: Sales Return Register (Credit Note Book)'}
                {activeView === 'purchase' && 'Schedule 13: Purchase Register (Purchase Book)'}
                {activeView === 'purchase_returns' && 'Schedule 13: Purchase Return Register (Debit Note Book)'}
                {activeView === 'vat_return' && 'Schedule 10: Monthly Value Added Tax Return (VAT-01)'}
              </h1>

              <div className="grid grid-cols-2 md:grid-cols-4 gap-2 mt-3 text-left pt-3 border-t border-[#E2E8F0] text-xs">
                <div>
                  <span className="text-[#64748B] block text-[10px]">Legal Entity Name:</span>
                  <strong className="text-[#0F172A]">{legalName}</strong>
                </div>
                <div>
                  <span className="text-[#64748B] block text-[10px]">Trading Name:</span>
                  <strong className="text-[#0F172A]">{workshopName}</strong>
                </div>
                <div>
                  <span className="text-[#64748B] block text-[10px]">PAN / VAT Registration No:</span>
                  <strong className="font-mono text-[#0F172A] text-sm tracking-wider">{pan}</strong>
                </div>
                <div>
                  <span className="text-[#64748B] block text-[10px]">Fiscal Year / Period:</span>
                  <strong className="font-mono text-[#0F172A]">
                    {fiscalYear} B.S. ({filterMonth === 'All' ? 'All B.S. Months' : formatBsYearMonthLabel(filterMonth, false)})
                  </strong>
                </div>
              </div>
            </div>

            {/* VIEW 1: SALES BOOK */}
            {activeView === 'sales' && (
              <table className="w-full border-collapse border border-[#CBD5E1] text-[11px]">
                <thead>
                  <tr className="bg-[#F1F5F9] text-[#0F172A] font-bold">
                    <th className="border border-[#CBD5E1] p-2 text-center">S.N.</th>
                    <th className="border border-[#CBD5E1] p-2">Date</th>
                    <th className="border border-[#CBD5E1] p-2">Document #</th>
                    <th className="border border-[#CBD5E1] p-2">Buyer Name</th>
                    <th className="border border-[#CBD5E1] p-2 text-center">Buyer PAN</th>
                    <th className="border border-[#CBD5E1] p-2 text-right">Total Sales</th>
                    <th className="border border-[#CBD5E1] p-2 text-right">Exempt</th>
                    <th className="border border-[#CBD5E1] p-2 text-right">Taxable Sales</th>
                    <th className="border border-[#CBD5E1] p-2 text-right">Output VAT (13%)</th>
                    <th className="border border-[#CBD5E1] p-2 text-center">CBMS Ack</th>
                  </tr>
                </thead>
                <tbody>
                  {invoices.map((inv, idx) => {
                    const isCN = isCreditNoteInvoice(inv);
                    const taxable = Number(inv.taxableAmount ?? inv.totalTaxableAmount ?? inv.subTotal ?? 0);
                    const vat = Number(inv.vatAmount ?? inv.totalVatAmount ?? 0);
                    const grand = Number(inv.grandTotal ?? round2(taxable + vat));
                    const dateStr = (inv.date || inv.createdAt || '').slice(0, 10);
                    const ack = inv.irdSyncDetails?.cbmsAckNumber || inv.irdCompliance?.irdAcknowledgementCode || 'PENDING';

                    return (
                      <tr key={inv.id} className={isCN ? 'text-[#DC2626]' : ''}>
                        <td className="border border-[#CBD5E1] p-2 text-center font-mono">{idx + 1}</td>
                        <td className="border border-[#CBD5E1] p-2 font-mono whitespace-nowrap">{dateStr}</td>
                        <td className="border border-[#CBD5E1] p-2 font-mono font-bold">{inv.invoiceNumber}</td>
                        <td className="border border-[#CBD5E1] p-2">{inv.customerName}</td>
                        <td className="border border-[#CBD5E1] p-2 text-center font-mono">{inv.customerPan || 'Consumer'}</td>
                        <td className="border border-[#CBD5E1] p-2 text-right font-mono font-bold">{formatAccountingNPR(grand)}</td>
                        <td className="border border-[#CBD5E1] p-2 text-right font-mono">Rs. 0</td>
                        <td className="border border-[#CBD5E1] p-2 text-right font-mono">{formatAccountingNPR(taxable)}</td>
                        <td className="border border-[#CBD5E1] p-2 text-right font-mono font-bold">{formatAccountingNPR(vat)}</td>
                        <td className="border border-[#CBD5E1] p-2 text-center font-mono text-[9px]">{ack}</td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="bg-[#F1F5F9] font-bold text-[#0F172A] border-t-2 border-[#2450e6]">
                    <td colSpan={5} className="border border-[#CBD5E1] p-2.5 text-right uppercase">
                      Net Sales Total (NPR):
                    </td>
                    <td className="border border-[#CBD5E1] p-2.5 text-right font-mono">{formatAccountingNPR(totalGrossSales)}</td>
                    <td className="border border-[#CBD5E1] p-2.5 text-right font-mono">Rs. 0</td>
                    <td className="border border-[#CBD5E1] p-2.5 text-right font-mono">{formatAccountingNPR(totalTaxableSales)}</td>
                    <td className="border border-[#CBD5E1] p-2.5 text-right font-mono">{formatAccountingNPR(totalVatSales)}</td>
                    <td className="border border-[#CBD5E1] p-2.5 text-center text-[10px]">IRD Annex 13</td>
                  </tr>
                </tfoot>
              </table>
            )}

            {/* VIEW 1B: SALES RETURN REGISTER (CREDIT NOTE BOOK) */}
            {activeView === 'sales_returns' && (
              <table className="w-full border-collapse border border-[#CBD5E1] text-[11px]">
                <thead>
                  <tr className="bg-[#F1F5F9] text-[#0F172A] font-bold">
                    <th className="border border-[#CBD5E1] p-2 text-center">S.N.</th>
                    <th className="border border-[#CBD5E1] p-2">Date (B.S. / A.D.)</th>
                    <th className="border border-[#CBD5E1] p-2">Credit Note #</th>
                    <th className="border border-[#CBD5E1] p-2">Ref Invoice #</th>
                    <th className="border border-[#CBD5E1] p-2">Buyer Name</th>
                    <th className="border border-[#CBD5E1] p-2 text-center">Buyer PAN</th>
                    <th className="border border-[#CBD5E1] p-2">Reason</th>
                    <th className="border border-[#CBD5E1] p-2 text-right">Taxable</th>
                    <th className="border border-[#CBD5E1] p-2 text-right">13% VAT</th>
                    <th className="border border-[#CBD5E1] p-2 text-right">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {irdSalesReturns.length === 0 && manualSalesReturns.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="border border-[#CBD5E1] p-4 text-center text-[#64748B]">
                        No sales returns / credit notes recorded for this period.
                      </td>
                    </tr>
                  ) : (
                    <>
                      {irdSalesReturns.map((inv, idx) => {
                        const dt = (inv.date || inv.createdAt || '').slice(0, 10);
                        const bs = inv.bsDate || adToBs(dt || undefined).formatted;
                        const taxable = Math.abs(Number(inv.taxableAmount ?? inv.totalTaxableAmount ?? inv.subTotal ?? 0));
                        const vat = Math.abs(Number(inv.vatAmount ?? inv.totalVatAmount ?? 0));
                        const grand = Math.abs(Number(inv.grandTotal ?? round2(taxable + vat)));
                        return (
                          <tr key={inv.id}>
                            <td className="border border-[#CBD5E1] p-2 text-center font-mono">{idx + 1}</td>
                            <td className="border border-[#CBD5E1] p-2 font-mono">{bs} ({dt})</td>
                            <td className="border border-[#CBD5E1] p-2 font-mono font-bold text-[#DC2626]">{inv.invoiceNumber}</td>
                            <td className="border border-[#CBD5E1] p-2 font-mono">{inv.originalInvoiceNumber || '—'}</td>
                            <td className="border border-[#CBD5E1] p-2">{inv.customerName}</td>
                            <td className="border border-[#CBD5E1] p-2 text-center font-mono">{inv.customerPan || 'Consumer'}</td>
                            <td className="border border-[#CBD5E1] p-2">{inv.creditNoteReason || 'Sales Return'}</td>
                            <td className="border border-[#CBD5E1] p-2 text-right font-mono">{formatAccountingNPR(taxable)}</td>
                            <td className="border border-[#CBD5E1] p-2 text-right font-mono font-bold">{formatAccountingNPR(vat)}</td>
                            <td className="border border-[#CBD5E1] p-2 text-right font-mono font-bold">{formatAccountingNPR(grand)}</td>
                          </tr>
                        );
                      })}
                      {manualSalesReturns.map((ret, idx) => {
                        const dt = (ret.date || '').slice(0, 10);
                        const bs = adToBs(dt || undefined).formatted;
                        return (
                          <tr key={ret.id}>
                            <td className="border border-[#CBD5E1] p-2 text-center font-mono">{irdSalesReturns.length + idx + 1}</td>
                            <td className="border border-[#CBD5E1] p-2 font-mono">{bs} ({dt})</td>
                            <td className="border border-[#CBD5E1] p-2 font-mono font-bold text-[#DC2626]">{ret.creditNoteNumber || ret.returnNumber}</td>
                            <td className="border border-[#CBD5E1] p-2 font-mono">{ret.physicalInvoiceNumber || ret.erpSalesId}</td>
                            <td className="border border-[#CBD5E1] p-2">{ret.customerName}</td>
                            <td className="border border-[#CBD5E1] p-2 text-center font-mono">Manual</td>
                            <td className="border border-[#CBD5E1] p-2">{ret.reason || ret.returnType}</td>
                            <td className="border border-[#CBD5E1] p-2 text-right font-mono">{formatAccountingNPR(Math.abs(ret.subtotalAdjustment))}</td>
                            <td className="border border-[#CBD5E1] p-2 text-right font-mono font-bold">{formatAccountingNPR(Math.abs(ret.vatAdjustment))}</td>
                            <td className="border border-[#CBD5E1] p-2 text-right font-mono font-bold">{formatAccountingNPR(Math.abs(ret.totalAdjustment))}</td>
                          </tr>
                        );
                      })}
                    </>
                  )}
                </tbody>
                <tfoot>
                  <tr className="bg-[#F1F5F9] font-bold text-[#0F172A] border-t-2 border-[#2450e6]">
                    <td colSpan={7} className="border border-[#CBD5E1] p-2.5 text-right uppercase">
                      Total Sales Returns Reversed (NPR):
                    </td>
                    <td className="border border-[#CBD5E1] p-2.5 text-right font-mono">{formatAccountingNPR(totalSalesReturnTaxable)}</td>
                    <td className="border border-[#CBD5E1] p-2.5 text-right font-mono text-[#DC2626]">{formatAccountingNPR(totalSalesReturnVat)}</td>
                    <td className="border border-[#CBD5E1] p-2.5 text-right font-mono">{formatAccountingNPR(totalSalesReturnGross)}</td>
                  </tr>
                </tfoot>
              </table>
            )}

            {/* VIEW 2: PURCHASE BOOK (ONLY ENTERED SUPPLIER TAX BILLS — NON-IRD STOCK POs EXCLUDED) */}
            {activeView === 'purchase' && (
              <div className="space-y-3">
                <p className="text-[11px] text-[#64748B]">
                  Note: Per Electronic Invoice Procedure 2082, Nepal VAT Act 2052 Sec. 17 &amp; Ordinance of {VAT_ORDINANCE_2083_BS_LABEL}, only entered Supplier Tax Bills (never unbilled Stock Purchase Orders) appear in this Purchase Book and retain 13% Input Tax Credit if settled within 180 days (or written advance agreement limit).
                </p>
                <table className="w-full border-collapse border border-[#CBD5E1] text-[11px]">
                  <thead>
                    <tr className="bg-[#F1F5F9] text-[#0F172A] font-bold">
                      <th className="border border-[#CBD5E1] p-2 text-center">S.N.</th>
                      <th className="border border-[#CBD5E1] p-2">Inv Date</th>
                      <th className="border border-[#CBD5E1] p-2">Supplier Tax Bill #</th>
                      <th className="border border-[#CBD5E1] p-2">Supplier Name</th>
                      <th className="border border-[#CBD5E1] p-2 text-center">Supplier PAN</th>
                      <th className="border border-[#CBD5E1] p-2 text-right">Total Bill</th>
                      <th className="border border-[#CBD5E1] p-2 text-right">Taxable Purchase</th>
                      <th className="border border-[#CBD5E1] p-2 text-right">Input VAT (13%)</th>
                      <th className="border border-[#CBD5E1] p-2 text-center">ITC Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {eligiblePurchases.map((po, idx) => {
                      const taxable = Number(po.taxableAmount ?? po.subtotal ?? 0);
                      const vat = Number(po.vatTotal ?? 0);
                      const grand = Number(po.totalAmount ?? round2(taxable + vat));

                      return (
                        <tr key={po.id}>
                          <td className="border border-[#CBD5E1] p-2 text-center font-mono">{idx + 1}</td>
                          <td className="border border-[#CBD5E1] p-2 font-mono whitespace-nowrap">{po.supplierInvoiceDate || po.date}</td>
                          <td className="border border-[#CBD5E1] p-2 font-mono font-bold">
                            {po.billNumber || po.poNumber}
                            {po.linkedPoNumber && (
                              <span className="block text-[9px] font-normal text-[#64748B]">PO: {po.linkedPoNumber}</span>
                            )}
                          </td>
                          <td className="border border-[#CBD5E1] p-2">{po.supplierName}</td>
                          <td className="border border-[#CBD5E1] p-2 text-center font-mono">{po.supplierPanVat || '—'}</td>
                          <td className="border border-[#CBD5E1] p-2 text-right font-mono font-bold">{formatAccountingNPR(grand)}</td>
                          <td className="border border-[#CBD5E1] p-2 text-right font-mono">{formatAccountingNPR(taxable)}</td>
                          <td className="border border-[#CBD5E1] p-2 text-right font-mono font-bold">{formatAccountingNPR(vat)}</td>
                          <td className="border border-[#CBD5E1] p-2 text-center text-[#16A34A] font-bold">
                            {po.writtenPaymentAgreement ? `Agmt (${po.agreedPaymentTermDays}d)` : 'Claimable'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr className="bg-[#F1F5F9] font-bold text-[#0F172A] border-t-2 border-[#2450e6]">
                      <td colSpan={5} className="border border-[#CBD5E1] p-2.5 text-right uppercase">
                        Entered Supplier Tax Bills Total (NPR):
                      </td>
                      <td className="border border-[#CBD5E1] p-2.5 text-right font-mono">{formatAccountingNPR(totalGrossPurchases)}</td>
                      <td className="border border-[#CBD5E1] p-2.5 text-right font-mono">{formatAccountingNPR(grossTaxablePurchases)}</td>
                      <td className="border border-[#CBD5E1] p-2.5 text-right font-mono">{formatAccountingNPR(grossVatPurchases)}</td>
                      <td className="border border-[#CBD5E1] p-2.5 text-center text-[10px]">Sec. 17 ITC</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}

            {/* VIEW 2B: PURCHASE RETURN REGISTER (DEBIT NOTE BOOK) */}
            {activeView === 'purchase_returns' && (
              <table className="w-full border-collapse border border-[#CBD5E1] text-[11px]">
                <thead>
                  <tr className="bg-[#F1F5F9] text-[#0F172A] font-bold">
                    <th className="border border-[#CBD5E1] p-2 text-center">S.N.</th>
                    <th className="border border-[#CBD5E1] p-2">Date (B.S. / A.D.)</th>
                    <th className="border border-[#CBD5E1] p-2">Debit Note #</th>
                    <th className="border border-[#CBD5E1] p-2">Supplier Tax Bill #</th>
                    <th className="border border-[#CBD5E1] p-2">Supplier Name</th>
                    <th className="border border-[#CBD5E1] p-2 text-center">Supplier PAN</th>
                    <th className="border border-[#CBD5E1] p-2">Reason</th>
                    <th className="border border-[#CBD5E1] p-2 text-right">Taxable</th>
                    <th className="border border-[#CBD5E1] p-2 text-right">13% ITC Reversed</th>
                    <th className="border border-[#CBD5E1] p-2 text-right">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {purchaseReturns.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="border border-[#CBD5E1] p-4 text-center text-[#64748B]">
                        No purchase returns / debit notes recorded for this period.
                      </td>
                    </tr>
                  ) : (
                    purchaseReturns.map((pr, idx) => {
                      const dt = (pr.date || '').slice(0, 10);
                      const bs = adToBs(dt || undefined).formatted;
                      return (
                        <tr key={pr.id}>
                          <td className="border border-[#CBD5E1] p-2 text-center font-mono">{idx + 1}</td>
                          <td className="border border-[#CBD5E1] p-2 font-mono">{bs} ({dt})</td>
                          <td className="border border-[#CBD5E1] p-2 font-mono font-bold text-[#DC2626]">{pr.debitNoteNumber}</td>
                          <td className="border border-[#CBD5E1] p-2 font-mono">{pr.originalPoNumber}</td>
                          <td className="border border-[#CBD5E1] p-2">{pr.supplierName}</td>
                          <td className="border border-[#CBD5E1] p-2 text-center font-mono">{pr.supplierPanVat || '—'}</td>
                          <td className="border border-[#CBD5E1] p-2">{pr.reason}</td>
                          <td className="border border-[#CBD5E1] p-2 text-right font-mono">{formatAccountingNPR(pr.subtotal)}</td>
                          <td className="border border-[#CBD5E1] p-2 text-right font-mono font-bold text-[#DC2626]">{formatAccountingNPR(pr.vatAmount)}</td>
                          <td className="border border-[#CBD5E1] p-2 text-right font-mono font-bold">{formatAccountingNPR(pr.totalAmount)}</td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
                <tfoot>
                  <tr className="bg-[#F1F5F9] font-bold text-[#0F172A] border-t-2 border-[#2450e6]">
                    <td colSpan={7} className="border border-[#CBD5E1] p-2.5 text-right uppercase">
                      Total Purchase Returns / ITC Reversed (NPR):
                    </td>
                    <td className="border border-[#CBD5E1] p-2.5 text-right font-mono">{formatAccountingNPR(totalPurchaseReturnTaxable)}</td>
                    <td className="border border-[#CBD5E1] p-2.5 text-right font-mono text-[#DC2626]">{formatAccountingNPR(totalPurchaseReturnVat)}</td>
                    <td className="border border-[#CBD5E1] p-2.5 text-right font-mono">{formatAccountingNPR(totalPurchaseReturnGross)}</td>
                  </tr>
                </tfoot>
              </table>
            )}

            {/* VIEW 3: MONTHLY VAT RETURN */}
            {activeView === 'vat_return' && (
              <div className="space-y-5 max-w-3xl mx-auto">
                <div className="border border-[#CBD5E1] rounded-lg overflow-hidden">
                  <div className="bg-[#F1F5F9] px-4 py-2 font-bold text-[#2450e6] border-b border-[#CBD5E1]">
                    Section A: Sales &amp; Output VAT (13%)
                  </div>
                  <div className="p-4 space-y-2 text-xs">
                    <div className="flex justify-between py-1 border-b border-[#F1F5F9]">
                      <span>1. Net Gross Turnover (Incl. VAT):</span>
                      <span className="font-mono font-bold">{formatAccountingNPR(totalGrossSales)}</span>
                    </div>
                    <div className="flex justify-between py-1 border-b border-[#F1F5F9]">
                      <span>2. Exempt / Zero-rated Sales:</span>
                      <span className="font-mono text-[#64748B]">Rs. 0</span>
                    </div>
                    <div className="flex justify-between py-1 border-b border-[#F1F5F9]">
                      <span>3. Net Taxable Sales Turnover (After Credit Notes):</span>
                      <span className="font-mono font-bold">{formatAccountingNPR(totalTaxableSales)}</span>
                    </div>
                    <div className="flex justify-between py-1.5 font-bold text-[#2450e6] bg-[#EEF2FF] px-2 rounded">
                      <span>4. Net 13% Output VAT Collected:</span>
                      <span className="font-mono text-sm">{formatAccountingNPR(totalVatSales)}</span>
                    </div>
                  </div>
                </div>

                <div className="border border-[#CBD5E1] rounded-lg overflow-hidden">
                  <div className="bg-[#F1F5F9] px-4 py-2 font-bold text-[#16A34A] border-b border-[#CBD5E1]">
                    Section B: Purchases &amp; Claimable Input Tax Credit (13%)
                  </div>
                  <div className="p-4 space-y-2 text-xs">
                    <div className="flex justify-between py-1 border-b border-[#F1F5F9]">
                      <span>5. Entered Supplier Tax Bills (Gross Taxable — Stock POs Excluded):</span>
                      <span className="font-mono font-bold">{formatAccountingNPR(grossTaxablePurchases)}</span>
                    </div>
                    <div className="flex justify-between py-1 border-b border-[#F1F5F9]">
                      <span>6. Less: Purchase Returns / Debit Notes (Taxable):</span>
                      <span className="font-mono font-bold text-[#DC2626]">
                        -{formatAccountingNPR(totalPurchaseReturnTaxable)}
                      </span>
                    </div>
                    <div className="flex justify-between py-1 border-b border-[#F1F5F9]">
                      <span>7. Net Taxable Purchases:</span>
                      <span className="font-mono font-bold">{formatAccountingNPR(netTaxablePurchases)}</span>
                    </div>
                    <div className="flex justify-between py-1 border-b border-[#F1F5F9]">
                      <span>8. Gross Input VAT (13%) Less Purchase Return ITC Reversal:</span>
                      <span className="font-mono font-bold">
                        {formatAccountingNPR(round2(Math.max(0, grossVatPurchases - totalPurchaseReturnVat)))}
                      </span>
                    </div>
                    <div className="flex justify-between py-1 border-b border-[#F1F5F9]">
                      <span>9. Less: 180-Day Unpaid Supplier VAT Add-Back (Ord. {VAT_ORDINANCE_2083_BS_LABEL}):</span>
                      <span className="font-mono font-bold text-[#DC2626]">
                        -{formatAccountingNPR(disallowed180DayVat)}
                      </span>
                    </div>
                    <div className="flex justify-between py-1.5 font-bold text-[#16A34A] bg-emerald-50 px-2 rounded">
                      <span>10. Net Claimable 13% Input Tax Credit (ITC):</span>
                      <span className="font-mono text-sm">{formatAccountingNPR(netClaimableInputVat)}</span>
                    </div>
                  </div>
                </div>

                <div className="border-2 border-[#2450e6] rounded-lg overflow-hidden">
                  <div className="bg-[#2450e6] text-white px-4 py-2.5 font-bold text-sm flex justify-between">
                    <span>Section C: Net VAT Tax Position</span>
                    <span className="font-mono text-xs text-blue-100">IRD Form VAT-01</span>
                  </div>
                  <div className="p-4 space-y-2.5 text-xs">
                    <div className="flex justify-between items-center text-sm font-bold">
                      <span>11. Net VAT Payable to Inland Revenue Department:</span>
                      <span className="font-mono text-base text-[#DC2626]">{formatAccountingNPR(netPayable)}</span>
                    </div>
                    {carryForwardCredit > 0 && (
                      <div className="flex justify-between items-center text-sm font-bold text-[#16A34A]">
                        <span>12. Excess Input Tax Credit Carry-Forward:</span>
                        <span className="font-mono text-base">{formatAccountingNPR(carryForwardCredit)}</span>
                      </div>
                    )}
                    <p className="text-[11px] text-[#64748B] pt-2 border-t border-[#E2E8F0]">
                      <strong>Statutory Due Date:</strong> Payable on or before the 25th of the subsequent Bikram Sambat month via Nepal IRD portal / revenue bank deposit. Includes 180-day unpaid supplier Input VAT add-back check per Ordinance of {VAT_ORDINANCE_2083_BS_LABEL}.
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* Statutory Signatures */}
            <div className="grid grid-cols-3 gap-8 mt-12 pt-6 border-t border-[#CBD5E1] text-center text-xs">
              <div>
                <div className="h-12 border-b border-dashed border-[#94A3B8] mb-2" />
                <p className="font-bold text-[#0F172A]">Prepared By</p>
                <p className="text-[10px] text-[#64748B]">Accountant / Cashier</p>
              </div>
              <div>
                <div className="h-12 border-b border-dashed border-[#94A3B8] mb-2" />
                <p className="font-bold text-[#0F172A]">Audited &amp; Verified By</p>
                <p className="text-[10px] text-[#64748B]">Chartered Accountant / Finance Manager</p>
              </div>
              <div>
                <div className="h-12 border-b border-dashed border-[#94A3B8] mb-2" />
                <p className="font-bold text-[#0F172A]">Authorized Signatory</p>
                <p className="text-[10px] text-[#64748B]">Managing Director &amp; Company Stamp</p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
