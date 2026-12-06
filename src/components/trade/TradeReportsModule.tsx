import React, { useMemo, useState } from 'react';
import {
  Briefcase,
  CreditCard,
  Printer,
  TrendingUp,
  Ship,
  Activity,
  Download,
  Plus,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import {
  BillingTemplateConfig,
  ImportCostingRecord,
  Invoice,
  LetterOfCredit,
  ManualInvoiceRecord,
  PartsSalesOrder,
  PostDatedCheque,
  PurchaseOrder,
  WorkshopProfile,
} from '../../types';
import { generateUniqueId, round2 } from '../../utils/accountingEngine';
import { exportTableToExcel, exportTableToHtml, exportTableToWord } from '../../utils/documentExport';

export type TradeReportsSubTab =
  | 'pdc'
  | 'pos_custom'
  | 'sales_marketing'
  | 'lc_import'
  | 'order_monitoring'
  | 'exports';

interface TradeReportsModuleProps {
  profile: WorkshopProfile;
  isIrdMode: boolean;
  postDatedCheques: PostDatedCheque[];
  lettersOfCredit: LetterOfCredit[];
  importCostings: ImportCostingRecord[];
  billingTemplateConfig: BillingTemplateConfig;
  partsSalesOrders: PartsSalesOrder[];
  purchaseOrders: PurchaseOrder[];
  manualInvoices: ManualInvoiceRecord[];
  invoices: Invoice[];
  onAddPdc: (pdc: PostDatedCheque) => void;
  onUpdatePdcStatus: (id: string, status: PostDatedCheque['status']) => void;
  onAddLc: (lc: LetterOfCredit) => void;
  onAddImportCosting: (record: ImportCostingRecord) => void;
  onSaveBillingTemplate: (cfg: BillingTemplateConfig) => void;
  activeSubTab?: string;
  onSubTabChange?: (subTab: string) => void;
}

const VALID_TABS: TradeReportsSubTab[] = [
  'pdc',
  'pos_custom',
  'sales_marketing',
  'lc_import',
  'order_monitoring',
  'exports',
];

export const TradeReportsModule: React.FC<TradeReportsModuleProps> = ({
  profile,
  isIrdMode,
  postDatedCheques,
  lettersOfCredit,
  importCostings,
  billingTemplateConfig,
  partsSalesOrders,
  purchaseOrders,
  manualInvoices,
  invoices,
  onAddPdc,
  onUpdatePdcStatus,
  onAddLc,
  onAddImportCosting,
  onSaveBillingTemplate,
  activeSubTab,
  onSubTabChange,
}) => {
  const [internalTab, setInternalTab] = useState<TradeReportsSubTab>('pdc');
  const currentTab: TradeReportsSubTab =
    activeSubTab && VALID_TABS.includes(activeSubTab as TradeReportsSubTab)
      ? (activeSubTab as TradeReportsSubTab)
      : internalTab;

  const selectTab = (tab: TradeReportsSubTab) => {
    setInternalTab(tab);
    onSubTabChange?.(tab);
  };

  // PDC Form
  const [pdcForm, setPdcForm] = useState({
    chequeNumber: '',
    type: 'Receivable' as 'Receivable' | 'Payable',
    partyName: '',
    bankName: 'Nabil Bank Ltd.',
    maturityDate: new Date().toISOString().slice(0, 10),
    amount: '',
    referenceDoc: '',
  });

  // LC Form
  const [lcForm, setLcForm] = useState({
    lcNumber: '',
    supplierName: '',
    issuingBank: 'Global IME Bank',
    currency: 'USD' as LetterOfCredit['currency'],
    foreignAmount: '',
    exchangeRate: '134.50',
    expiryDate: new Date(Date.now() + 60 * 86400000).toISOString().slice(0, 10),
  });

  // Import Costing Form
  const [costForm, setCostForm] = useState({
    referenceNumber: '',
    lcNumber: '',
    supplierName: '',
    fobValueNpr: '',
    freightAndInsuranceNpr: '',
    customsDutyNpr: '',
    exciseAndHandlingNpr: '',
    clearingChargesNpr: '',
    totalQuantity: '1',
  });

  // Template state
  const [tplDraft, setTplDraft] = useState<BillingTemplateConfig>(billingTemplateConfig);
  const [banner, setBanner] = useState<string | null>(null);

  const handleSubmitPdc = (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(pdcForm.amount) || 0;
    if (!pdcForm.chequeNumber.trim() || !pdcForm.partyName.trim() || amt <= 0) return;
    onAddPdc({
      id: generateUniqueId('PDC'),
      chequeNumber: pdcForm.chequeNumber.trim(),
      type: pdcForm.type,
      partyName: pdcForm.partyName.trim(),
      bankName: pdcForm.bankName.trim(),
      issueDate: new Date().toISOString().slice(0, 10),
      maturityDate: pdcForm.maturityDate,
      amount: round2(amt),
      referenceDoc: pdcForm.referenceDoc.trim() || undefined,
      status: 'Pending',
      createdAt: new Date().toISOString(),
    });
    setPdcForm({ ...pdcForm, chequeNumber: '', partyName: '', amount: '', referenceDoc: '' });
    setBanner('Post-dated cheque logged successfully.');
  };

  const handleSubmitLc = (e: React.FormEvent) => {
    e.preventDefault();
    const fAmt = Number(lcForm.foreignAmount) || 0;
    const rate = Number(lcForm.exchangeRate) || 1;
    if (!lcForm.lcNumber.trim() || !lcForm.supplierName.trim() || fAmt <= 0) return;
    onAddLc({
      id: generateUniqueId('LC'),
      lcNumber: lcForm.lcNumber.trim(),
      supplierName: lcForm.supplierName.trim(),
      issuingBank: lcForm.issuingBank.trim(),
      currency: lcForm.currency,
      foreignAmount: round2(fAmt),
      exchangeRate: round2(rate),
      nprEquivalent: round2(fAmt * rate),
      openDate: new Date().toISOString().slice(0, 10),
      expiryDate: lcForm.expiryDate,
      status: 'Opened',
    });
    setLcForm({ ...lcForm, lcNumber: '', supplierName: '', foreignAmount: '' });
    setBanner('Letter of Credit registered successfully.');
  };

  const handleSubmitImportCosting = (e: React.FormEvent) => {
    e.preventDefault();
    const fob = Number(costForm.fobValueNpr) || 0;
    if (!costForm.supplierName.trim() || fob <= 0) return;
    const freight = Number(costForm.freightAndInsuranceNpr) || 0;
    const customs = Number(costForm.customsDutyNpr) || 0;
    const excise = Number(costForm.exciseAndHandlingNpr) || 0;
    const clearing = Number(costForm.clearingChargesNpr) || 0;
    const vatAtCustoms = round2((fob + freight + customs + excise) * 0.13);
    const landed = round2(fob + freight + customs + excise + clearing);
    const qty = Math.max(1, Number(costForm.totalQuantity) || 1);
    onAddImportCosting({
      id: generateUniqueId('IMP'),
      referenceNumber: costForm.referenceNumber.trim() || `IMP-${Date.now().toString().slice(-5)}`,
      lcNumber: costForm.lcNumber.trim() || undefined,
      supplierName: costForm.supplierName.trim(),
      date: new Date().toISOString().slice(0, 10),
      fobValueNpr: fob,
      freightAndInsuranceNpr: freight,
      customsDutyNpr: customs,
      exciseAndHandlingNpr: excise,
      clearingChargesNpr: clearing,
      vatAtCustomsNpr: vatAtCustoms,
      totalLandedCostNpr: landed,
      totalQuantity: qty,
      unitLandedCostNpr: round2(landed / qty),
    });
    setCostForm({
      referenceNumber: '',
      lcNumber: '',
      supplierName: '',
      fobValueNpr: '',
      freightAndInsuranceNpr: '',
      customsDutyNpr: '',
      exciseAndHandlingNpr: '',
      clearingChargesNpr: '',
      totalQuantity: '1',
    });
    setBanner('Import landed costing calculated and saved.');
  };

  const salesSummaryByChannel = useMemo(() => {
    const manualTotal = round2(manualInvoices.reduce((s, m) => s + (m.totalAmount || 0), 0));
    const irdTotal = round2(invoices.reduce((s, i) => s + (i.grandTotal || 0), 0));
    const otcTotal = round2(partsSalesOrders.reduce((s, o) => s + (o.grandTotal || 0), 0));
    const poTotal = round2(purchaseOrders.reduce((s, p) => s + (p.totalAmount || 0), 0));
    return { manualTotal, irdTotal, otcTotal, poTotal };
  }, [manualInvoices, invoices, partsSalesOrders, purchaseOrders]);

  const handleExportReport = (
    dataset: 'sales' | 'purchases' | 'pdc' | 'import_costing',
    format: 'word' | 'excel' | 'html'
  ) => {
    const companyName = profile.legalEntityName || profile.name;
    let payload;
    if (dataset === 'sales') {
      payload = {
        title: 'Consolidated Sales & Marketing Register',
        subtitle: `FY ${profile.fiscalYear}`,
        companyName,
        panVatNumber: profile.panVatNumber,
        headers: ['Date', 'Reference #', 'Billing Source', 'Customer', 'Status', 'Amount (NPR)'],
        rows: [
          ...manualInvoices.map((m) => [
            m.invoiceDate,
            `${m.erpSalesId} (#${m.physicalInvoiceNumber})`,
            'Manual Invoice',
            m.customerName,
            m.paymentStatus,
            round2(m.totalAmount).toFixed(2),
          ]),
          ...invoices.map((i) => [
            (i.date || '').slice(0, 10),
            i.invoiceNumber,
            'IRD Electronic Invoice',
            i.customerName,
            i.status,
            round2(i.grandTotal).toFixed(2),
          ]),
        ],
      };
    } else if (dataset === 'purchases') {
      payload = {
        title: 'Purchase Order & Supplier Register',
        subtitle: `FY ${profile.fiscalYear}`,
        companyName,
        panVatNumber: profile.panVatNumber,
        headers: ['PO #', 'Date', 'Supplier', 'PAN/VAT', 'Status', 'Total (NPR)'],
        rows: purchaseOrders.map((p) => [
          p.poNumber,
          p.date,
          p.supplierName,
          p.supplierPanVat || 'N/A',
          p.status,
          round2(p.totalAmount).toFixed(2),
        ]),
      };
    } else if (dataset === 'pdc') {
      payload = {
        title: 'Post-Dated Cheque (PDC) Register',
        subtitle: `FY ${profile.fiscalYear}`,
        companyName,
        panVatNumber: profile.panVatNumber,
        headers: ['Cheque #', 'Type', 'Party', 'Bank', 'Maturity Date', 'Amount (NPR)', 'Status'],
        rows: postDatedCheques.map((p) => [
          p.chequeNumber,
          p.type,
          p.partyName,
          p.bankName,
          p.maturityDate,
          round2(p.amount).toFixed(2),
          p.status,
        ]),
      };
    } else {
      payload = {
        title: 'Import Costing & Landed Value Register',
        subtitle: `FY ${profile.fiscalYear}`,
        companyName,
        panVatNumber: profile.panVatNumber,
        headers: ['Ref #', 'LC #', 'Supplier', 'FOB (NPR)', 'Customs & Freight', 'Landed Total (NPR)', 'Unit Cost'],
        rows: importCostings.map((c) => [
          c.referenceNumber,
          c.lcNumber || '-',
          c.supplierName,
          round2(c.fobValueNpr).toFixed(2),
          round2(c.freightAndInsuranceNpr + c.customsDutyNpr + c.exciseAndHandlingNpr + c.clearingChargesNpr).toFixed(2),
          round2(c.totalLandedCostNpr).toFixed(2),
          round2(c.unitLandedCostNpr).toFixed(2),
        ]),
      };
    }

    const baseName = `AutoCraftPro_${dataset}_${new Date().toISOString().slice(0, 10)}`;
    if (format === 'word') exportTableToWord(payload, baseName);
    else if (format === 'excel') exportTableToExcel(payload, baseName);
    else exportTableToHtml(payload, baseName);
  };

  const tabs: Array<{ id: TradeReportsSubTab; label: string; icon: React.ComponentType<any> }> = [
    { id: 'pdc', label: 'Post-Dated Cheques', icon: CreditCard },
    { id: 'pos_custom', label: 'POS & Customised Billing', icon: Printer },
    { id: 'sales_marketing', label: 'Sales & Marketing Reports', icon: TrendingUp },
    { id: 'lc_import', label: 'LC & Import Costing', icon: Ship },
    { id: 'order_monitoring', label: 'Real-Time Orders', icon: Activity },
    { id: 'exports', label: 'Word / Excel / HTML Exports', icon: Download },
  ];

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 shadow-sm">
        <div className="flex items-center gap-2.5">
          <div className="p-2 bg-[#2450e6]/10 text-[#2450e6] rounded-lg">
            <Briefcase className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900">Trade & Reports</h1>
            <p className="text-xs text-slate-500">
              Post-dated cheques, POS & custom print formats, sales/marketing analytics, LC & landed import costing, real-time order tracking & multi-format exports
            </p>
          </div>
        </div>
        <span className="inline-flex items-center px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 text-slate-700 border border-slate-200">
          {isIrdMode ? 'IRD-Integrated Mode' : 'Non-IRD Mode (Estimate/POS Receipts Only)'}
        </span>
      </div>

      {/* Active Section Heading (Sub-tabs controlled from Sidebar) */}
      <div className="bg-white border border-slate-200 rounded-xl px-4 py-3 shadow-sm">
        <h2 className="text-base font-bold text-slate-900 tracking-tight">
          {tabs.find((tab) => tab.id === currentTab)?.label || 'Trade & Reports'}
        </h2>
      </div>

      {banner && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 px-4 py-2.5 rounded-xl text-xs font-medium flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4" /> {banner}
        </div>
      )}

      {/* TAB 1: POST-DATED CHEQUES */}
      {currentTab === 'pdc' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <form onSubmit={handleSubmitPdc} className="bg-white border border-slate-200 rounded-xl p-5 space-y-3 shadow-sm">
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Plus className="w-4 h-4 text-[#2450e6]" /> Record Post-Dated Cheque
            </h2>
            <div className="grid grid-cols-2 gap-2">
              <select
                value={pdcForm.type}
                onChange={(e) => setPdcForm({ ...pdcForm, type: e.target.value as 'Receivable' | 'Payable' })}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              >
                <option value="Receivable">Receivable (Customer)</option>
                <option value="Payable">Payable (Supplier)</option>
              </select>
              <input
                type="text"
                required
                placeholder="Cheque Number"
                value={pdcForm.chequeNumber}
                onChange={(e) => setPdcForm({ ...pdcForm, chequeNumber: e.target.value })}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <input
              type="text"
              required
              placeholder="Party / Customer / Supplier Name"
              value={pdcForm.partyName}
              onChange={(e) => setPdcForm({ ...pdcForm, partyName: e.target.value })}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                placeholder="Bank Name"
                value={pdcForm.bankName}
                onChange={(e) => setPdcForm({ ...pdcForm, bankName: e.target.value })}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <input
                type="date"
                value={pdcForm.maturityDate}
                onChange={(e) => setPdcForm({ ...pdcForm, maturityDate: e.target.value })}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="number"
                required
                min="1"
                step="0.01"
                placeholder="Amount (NPR)"
                value={pdcForm.amount}
                onChange={(e) => setPdcForm({ ...pdcForm, amount: e.target.value })}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <input
                type="text"
                placeholder="Ref Doc / Invoice #"
                value={pdcForm.referenceDoc}
                onChange={(e) => setPdcForm({ ...pdcForm, referenceDoc: e.target.value })}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <button type="submit" className="w-full py-2 bg-[#2450e6] text-white text-xs font-semibold rounded-lg hover:bg-blue-700">
              Register PDC
            </button>
          </form>

          <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm">
            <div className="p-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900">Post-Dated Cheque Register ({postDatedCheques.length})</h2>
              <button
                type="button"
                onClick={() => handleExportReport('pdc', 'excel')}
                className="text-xs font-semibold text-[#2450e6] hover:underline"
              >
                Export Excel
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-2.5">Cheque #</th>
                    <th className="px-4 py-2.5">Type / Party</th>
                    <th className="px-4 py-2.5">Maturity</th>
                    <th className="px-4 py-2.5 text-right">Amount</th>
                    <th className="px-4 py-2.5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {postDatedCheques.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                        No post-dated cheques recorded yet.
                      </td>
                    </tr>
                  ) : (
                    postDatedCheques.map((p) => (
                      <tr key={p.id}>
                        <td className="px-4 py-2.5 font-mono font-semibold">{p.chequeNumber}</td>
                        <td className="px-4 py-2.5">
                          <div className="font-medium text-slate-900">{p.partyName}</div>
                          <div className="text-[10px] text-slate-500">{p.type} • {p.bankName}</div>
                        </td>
                        <td className="px-4 py-2.5">{p.maturityDate}</td>
                        <td className="px-4 py-2.5 text-right font-semibold">NPR {p.amount.toLocaleString()}</td>
                        <td className="px-4 py-2.5">
                          <select
                            value={p.status}
                            onChange={(e) => onUpdatePdcStatus(p.id, e.target.value as PostDatedCheque['status'])}
                            className="px-2 py-1 text-[11px] border border-slate-200 rounded bg-slate-50 font-semibold"
                          >
                            <option value="Pending">Pending</option>
                            <option value="Deposited">Deposited</option>
                            <option value="Cleared">Cleared</option>
                            <option value="Bounced">Bounced</option>
                            <option value="Cancelled">Cancelled</option>
                          </select>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: POS & CUSTOMISED BILLING */}
      {currentTab === 'pos_custom' && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4 shadow-sm">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="text-sm font-bold text-slate-900">POS & Customised Print Template Configuration</h2>
              <p className="text-xs text-slate-500">
                Customize counter slip headers, paper size (A4 / A5 / 80mm Thermal), and terms & conditions.
              </p>
            </div>
            {!isIrdMode && (
              <div className="flex items-center gap-1.5 bg-amber-50 border border-amber-200 text-amber-800 px-3 py-1.5 rounded-lg text-[11px] font-semibold">
                <AlertCircle className="w-4 h-4 shrink-0" />
                Non-IRD Mode: POS & custom prints are stamped "Estimate / Counter Slip — Not an IRD Tax Invoice"
              </div>
            )}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Header Title</label>
              <input
                type="text"
                value={tplDraft.headerTitle}
                onChange={(e) => setTplDraft({ ...tplDraft, headerTitle: e.target.value })}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Paper Format</label>
              <select
                value={tplDraft.paperSize}
                onChange={(e) =>
                  setTplDraft({ ...tplDraft, paperSize: e.target.value as BillingTemplateConfig['paperSize'] })
                }
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              >
                <option value="A4">A4 Standard ERP Sheet</option>
                <option value="A5">A5 Half-Sheet Counter Receipt</option>
                <option value="Thermal-80mm">80mm Thermal POS Slip</option>
              </select>
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Footer Note</label>
              <input
                type="text"
                value={tplDraft.footerNote}
                onChange={(e) => setTplDraft({ ...tplDraft, footerNote: e.target.value })}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Terms & Conditions</label>
              <textarea
                rows={3}
                value={tplDraft.termsText}
                onChange={(e) => setTplDraft({ ...tplDraft, termsText: e.target.value })}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              onSaveBillingTemplate(tplDraft);
              setBanner('POS & Customised Billing template saved.');
            }}
            className="px-4 py-2 bg-[#2450e6] text-white text-xs font-semibold rounded-lg hover:bg-blue-700"
          >
            Save Billing Template
          </button>
        </div>
      )}

      {/* TAB 3: SALES & MARKETING REPORTS */}
      {currentTab === 'sales_marketing' && (
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
            <div className="text-[11px] font-semibold text-slate-500 uppercase">Manual Invoice Sales</div>
            <div className="text-xl font-bold text-[#2450e6] mt-1">
              NPR {salesSummaryByChannel.manualTotal.toLocaleString()}
            </div>
            <div className="text-[11px] text-slate-500 mt-1">{manualInvoices.length} manual invoices</div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
            <div className="text-[11px] font-semibold text-slate-500 uppercase">IRD Electronic Sales</div>
            <div className="text-xl font-bold text-emerald-700 mt-1">
              NPR {salesSummaryByChannel.irdTotal.toLocaleString()}
            </div>
            <div className="text-[11px] text-slate-500 mt-1">{invoices.length} IRD invoices/notes</div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
            <div className="text-[11px] font-semibold text-slate-500 uppercase">OTC Counter Orders</div>
            <div className="text-xl font-bold text-slate-900 mt-1">
              NPR {salesSummaryByChannel.otcTotal.toLocaleString()}
            </div>
            <div className="text-[11px] text-slate-500 mt-1">{partsSalesOrders.length} sales orders</div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
            <div className="text-[11px] font-semibold text-slate-500 uppercase">Procurement Volume</div>
            <div className="text-xl font-bold text-slate-900 mt-1">
              NPR {salesSummaryByChannel.poTotal.toLocaleString()}
            </div>
            <div className="text-[11px] text-slate-500 mt-1">{purchaseOrders.length} purchase orders</div>
          </div>
        </div>
      )}

      {/* TAB 4: LC MANAGEMENT & IMPORT COSTING */}
      {currentTab === 'lc_import' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4 shadow-sm">
            <h2 className="text-sm font-bold text-slate-900">Letter of Credit (LC) Register</h2>
            <form onSubmit={handleSubmitLc} className="grid grid-cols-2 gap-2.5">
              <input
                type="text"
                required
                placeholder="LC Number"
                value={lcForm.lcNumber}
                onChange={(e) => setLcForm({ ...lcForm, lcNumber: e.target.value })}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <input
                type="text"
                required
                placeholder="Foreign Supplier"
                value={lcForm.supplierName}
                onChange={(e) => setLcForm({ ...lcForm, supplierName: e.target.value })}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <select
                value={lcForm.currency}
                onChange={(e) => setLcForm({ ...lcForm, currency: e.target.value as LetterOfCredit['currency'] })}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              >
                <option value="USD">USD</option>
                <option value="INR">INR</option>
                <option value="CNY">CNY</option>
                <option value="EUR">EUR</option>
              </select>
              <input
                type="number"
                required
                placeholder="Foreign Amount"
                value={lcForm.foreignAmount}
                onChange={(e) => setLcForm({ ...lcForm, foreignAmount: e.target.value })}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <input
                type="number"
                step="0.01"
                placeholder="Exchange Rate (NPR)"
                value={lcForm.exchangeRate}
                onChange={(e) => setLcForm({ ...lcForm, exchangeRate: e.target.value })}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <button type="submit" className="px-3 py-2 bg-[#2450e6] text-white text-xs font-semibold rounded-lg">
                Open LC
              </button>
            </form>
            <div className="divide-y divide-slate-100 border-t border-slate-100 pt-2">
              {lettersOfCredit.map((lc) => (
                <div key={lc.id} className="py-2 flex items-center justify-between text-xs">
                  <div>
                    <div className="font-semibold text-slate-900">{lc.lcNumber} • {lc.supplierName}</div>
                    <div className="text-[11px] text-slate-500">
                      {lc.currency} {lc.foreignAmount.toLocaleString()} @ {lc.exchangeRate} ({lc.issuingBank})
                    </div>
                  </div>
                  <div className="text-right font-bold text-[#2450e6]">NPR {lc.nprEquivalent.toLocaleString()}</div>
                </div>
              ))}
              {lettersOfCredit.length === 0 && <div className="text-xs text-slate-400 py-3">No active LCs registered.</div>}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4 shadow-sm">
            <h2 className="text-sm font-bold text-slate-900">Import Landed Costing Calculator</h2>
            <form onSubmit={handleSubmitImportCosting} className="grid grid-cols-2 gap-2.5">
              <input
                type="text"
                required
                placeholder="Supplier Name"
                value={costForm.supplierName}
                onChange={(e) => setCostForm({ ...costForm, supplierName: e.target.value })}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <input
                type="text"
                placeholder="Linked LC # (optional)"
                value={costForm.lcNumber}
                onChange={(e) => setCostForm({ ...costForm, lcNumber: e.target.value })}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <input
                type="number"
                required
                placeholder="FOB Value (NPR)"
                value={costForm.fobValueNpr}
                onChange={(e) => setCostForm({ ...costForm, fobValueNpr: e.target.value })}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <input
                type="number"
                placeholder="Freight & Insurance (NPR)"
                value={costForm.freightAndInsuranceNpr}
                onChange={(e) => setCostForm({ ...costForm, freightAndInsuranceNpr: e.target.value })}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <input
                type="number"
                placeholder="Customs Duty (NPR)"
                value={costForm.customsDutyNpr}
                onChange={(e) => setCostForm({ ...costForm, customsDutyNpr: e.target.value })}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <input
                type="number"
                placeholder="Clearing & Handling (NPR)"
                value={costForm.clearingChargesNpr}
                onChange={(e) => setCostForm({ ...costForm, clearingChargesNpr: e.target.value })}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <input
                type="number"
                min="1"
                placeholder="Total Units"
                value={costForm.totalQuantity}
                onChange={(e) => setCostForm({ ...costForm, totalQuantity: e.target.value })}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <button type="submit" className="px-3 py-2 bg-[#2450e6] text-white text-xs font-semibold rounded-lg">
                Calculate Landed Cost
              </button>
            </form>
            <div className="divide-y divide-slate-100 border-t border-slate-100 pt-2">
              {importCostings.map((c) => (
                <div key={c.id} className="py-2 flex items-center justify-between text-xs">
                  <div>
                    <div className="font-semibold text-slate-900">{c.referenceNumber} • {c.supplierName}</div>
                    <div className="text-[11px] text-slate-500">
                      FOB: {c.fobValueNpr.toLocaleString()} • Qty: {c.totalQuantity} • Customs VAT: {c.vatAtCustomsNpr.toLocaleString()}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="font-bold text-slate-900">NPR {c.totalLandedCostNpr.toLocaleString()}</div>
                    <div className="text-[10px] text-[#2450e6]">Unit: NPR {c.unitLandedCostNpr.toLocaleString()}</div>
                  </div>
                </div>
              ))}
              {importCostings.length === 0 && <div className="text-xs text-slate-400 py-3">No import costing sheets saved yet.</div>}
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: REAL-TIME SALES & PURCHASE ORDER MONITORING */}
      {currentTab === 'order_monitoring' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
            <h2 className="text-sm font-bold text-slate-900 mb-3">Live Sales Orders ({partsSalesOrders.length})</h2>
            <div className="space-y-2 max-h-80 overflow-y-auto">
              {partsSalesOrders.map((o) => (
                <div key={o.id} className="p-3 border border-slate-100 rounded-lg flex items-center justify-between text-xs">
                  <div>
                    <div className="font-semibold text-slate-900">{o.orderNumber} — {o.customerName}</div>
                    <div className="text-[11px] text-slate-500">{o.date} • {o.dispatchStatus}</div>
                  </div>
                  <div className="text-right">
                    <div className="font-bold text-slate-900">NPR {round2(o.grandTotal).toLocaleString()}</div>
                    <span className="text-[10px] font-semibold text-[#2450e6]">{o.invoiceStatus}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
            <h2 className="text-sm font-bold text-slate-900 mb-3">Live Purchase Orders ({purchaseOrders.length})</h2>
            <div className="space-y-2 max-h-80 overflow-y-auto">
              {purchaseOrders.map((p) => (
                <div key={p.id} className="p-3 border border-slate-100 rounded-lg flex items-center justify-between text-xs">
                  <div>
                    <div className="font-semibold text-slate-900">{p.poNumber} — {p.supplierName}</div>
                    <div className="text-[11px] text-slate-500">{p.date} • PAN: {p.supplierPanVat || 'N/A'}</div>
                  </div>
                  <div className="text-right">
                    <div className="font-bold text-slate-900">NPR {round2(p.totalAmount).toLocaleString()}</div>
                    <span className="text-[10px] font-semibold text-emerald-700">{p.status}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 6: EXPORT HUB (WORD, EXCEL, HTML) */}
      {currentTab === 'exports' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {[
            { id: 'sales' as const, title: 'Sales & Marketing Consolidated Register', desc: 'Combined Manual + IRD invoices with customer & payment status' },
            { id: 'purchases' as const, title: 'Purchase Order & Supplier Register', desc: 'All supplier POs, PAN/VAT references, and procurement totals' },
            { id: 'pdc' as const, title: 'Post-Dated Cheque (PDC) Schedule', desc: 'Receivable & payable cheques by maturity date and clearance state' },
            { id: 'import_costing' as const, title: 'Import Costing & Landed Value Sheet', desc: 'FOB, freight, customs duty, and unit landed cost schedules' },
          ].map((item) => (
            <div key={item.id} className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4 shadow-sm">
              <div>
                <h3 className="text-sm font-bold text-slate-900">{item.title}</h3>
                <p className="text-xs text-slate-500 mt-1">{item.desc}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => handleExportReport(item.id, 'word')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#2450e6] text-white text-xs font-semibold rounded-lg hover:bg-blue-700"
                >
                  <Download className="w-3.5 h-3.5" /> Word (.doc)
                </button>
                <button
                  type="button"
                  onClick={() => handleExportReport(item.id, 'excel')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 text-white text-xs font-semibold rounded-lg hover:bg-emerald-700"
                >
                  <Download className="w-3.5 h-3.5" /> Excel (.xls)
                </button>
                <button
                  type="button"
                  onClick={() => handleExportReport(item.id, 'html')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-700 text-white text-xs font-semibold rounded-lg hover:bg-slate-800"
                >
                  <Download className="w-3.5 h-3.5" /> HTML (.html)
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
