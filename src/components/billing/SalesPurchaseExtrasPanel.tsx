import React, { useMemo, useState } from 'react';
import {
  Truck,
  RotateCcw,
  Users,
  MapPin,
  TrendingUp,
  Plus,
  CheckCircle2,
  Tag,
} from 'lucide-react';
import {
  AreaAgentRecord,
  Customer,
  DeliveryChallan,
  ManualInvoiceRecord,
  PartsSalesOrder,
  PurchaseOrder,
  PurchaseReturnRecord,
  SparePart,
} from '../../types';
import { generateUniqueId, round2 } from '../../utils/accountingEngine';

interface SalesPurchaseExtrasPanelProps {
  mode: 'challans' | 'purchase_returns' | 'party_analysis';
  customers: Customer[];
  parts: SparePart[];
  salesOrders: PartsSalesOrder[];
  purchaseOrders: PurchaseOrder[];
  manualInvoices: ManualInvoiceRecord[];
  deliveryChallans: DeliveryChallan[];
  purchaseReturns: PurchaseReturnRecord[];
  areaAgents: AreaAgentRecord[];
  currentUserName: string;
  onAddChallan?: (challan: DeliveryChallan) => void;
  onAddPurchaseReturn?: (ret: PurchaseReturnRecord) => void;
  onAddAreaAgent?: (record: AreaAgentRecord) => void;
}

export const SalesPurchaseExtrasPanel: React.FC<SalesPurchaseExtrasPanelProps> = ({
  mode,
  customers,
  parts,
  salesOrders,
  purchaseOrders,
  manualInvoices,
  deliveryChallans,
  purchaseReturns,
  areaAgents,
  currentUserName,
  onAddChallan,
  onAddPurchaseReturn,
  onAddAreaAgent,
}) => {
  const [banner, setBanner] = useState<string | null>(null);

  // Delivery Challan form
  const [chForm, setChForm] = useState({
    partyType: 'Customer' as 'Customer' | 'Supplier',
    partyName: '',
    partyPhone: '',
    referenceOrderNumber: '',
    vehicleNumber: '',
    areaName: areaAgents.find((a) => a.type === 'Area')?.name || '',
    agentName: areaAgents.find((a) => a.type === 'Sales Agent')?.name || '',
    itemDesc: '',
    quantity: '1',
    unitPrice: '',
  });

  // Purchase Return form
  const [prForm, setPrForm] = useState({
    originalPoNumber: purchaseOrders[0]?.poNumber || '',
    supplierName: purchaseOrders[0]?.supplierName || '',
    supplierPanVat: purchaseOrders[0]?.supplierPanVat || '',
    reason: 'Defective / wrong OEM spare part received',
    subtotal: '',
    deductStock: true,
  });

  // Area / Agent form
  const [aaForm, setAaForm] = useState({
    code: '',
    name: '',
    type: 'Area' as 'Area' | 'Sales Agent',
    region: 'Bagmati Province',
    contactPhone: '',
    commissionRatePct: '2.0',
  });

  const handleCreateChallan = (e: React.FormEvent) => {
    e.preventDefault();
    if (!onAddChallan || !chForm.partyName.trim() || !chForm.itemDesc.trim()) return;
    const qty = Math.max(1, Number(chForm.quantity) || 1);
    const price = Math.max(0, Number(chForm.unitPrice) || 0);
    const total = round2(qty * price);
    const nextNum = `DC-${new Date().getFullYear().toString().slice(-2)}-${String(deliveryChallans.length + 1).padStart(4, '0')}`;
    onAddChallan({
      id: generateUniqueId('DC'),
      challanNumber: nextNum,
      date: new Date().toISOString().slice(0, 10),
      partyType: chForm.partyType,
      partyName: chForm.partyName.trim(),
      partyPhone: chForm.partyPhone.trim() || undefined,
      referenceOrderNumber: chForm.referenceOrderNumber.trim() || undefined,
      vehicleNumber: chForm.vehicleNumber.trim() || undefined,
      areaName: chForm.areaName || undefined,
      agentName: chForm.agentName || undefined,
      items: [{ description: chForm.itemDesc.trim(), quantity: qty, unitPrice: price, total }],
      totalAmount: total,
      status: 'Dispatched',
      createdBy: currentUserName,
      createdAt: new Date().toISOString(),
    });
    setChForm({ ...chForm, partyName: '', itemDesc: '', unitPrice: '', referenceOrderNumber: '' });
    setBanner(`Delivery Challan ${nextNum} created.`);
  };

  const handleCreatePurchaseReturn = (e: React.FormEvent) => {
    e.preventDefault();
    if (!onAddPurchaseReturn || !prForm.supplierName.trim()) return;
    const sub = round2(Number(prForm.subtotal) || 0);
    if (sub <= 0) return;
    const vat = round2(sub * 0.13);
    const total = round2(sub + vat);
    const dn = `PR-DN-${new Date().getFullYear().toString().slice(-2)}-${String(purchaseReturns.length + 1).padStart(4, '0')}`;
    onAddPurchaseReturn({
      id: generateUniqueId('PRDN'),
      debitNoteNumber: dn,
      originalPoNumber: prForm.originalPoNumber.trim() || 'DIRECT-PO',
      supplierName: prForm.supplierName.trim(),
      supplierPanVat: prForm.supplierPanVat.trim() || undefined,
      date: new Date().toISOString().slice(0, 10),
      reason: prForm.reason.trim(),
      subtotal: sub,
      vatRate: 13,
      vatAmount: vat,
      totalAmount: total,
      deductStock: prForm.deductStock,
      items: [{ description: `Return against ${prForm.originalPoNumber || 'Supplier Bill'}`, quantity: 1, unitCost: sub, total: sub }],
      status: 'Completed',
      recordedBy: currentUserName,
      createdAt: new Date().toISOString(),
    });
    setPrForm({ ...prForm, subtotal: '' });
    setBanner(`Purchase Return Debit Note ${dn} recorded & posted to Shared Financial Accounting (Dr AP / Cr Inventory & Input VAT).`);
  };

  const handleCreateAreaAgent = (e: React.FormEvent) => {
    e.preventDefault();
    if (!onAddAreaAgent || !aaForm.code.trim() || !aaForm.name.trim()) return;
    onAddAreaAgent({
      id: generateUniqueId('AA'),
      code: aaForm.code.trim().toUpperCase(),
      name: aaForm.name.trim(),
      type: aaForm.type,
      region: aaForm.region.trim(),
      contactPhone: aaForm.contactPhone.trim() || undefined,
      commissionRatePct: aaForm.type === 'Sales Agent' ? Number(aaForm.commissionRatePct) || 0 : undefined,
      assignedCustomersCount: 0,
      active: true,
    });
    setAaForm({ ...aaForm, code: '', name: '', contactPhone: '' });
    setBanner(`${aaForm.type} "${aaForm.name}" added to register.`);
  };

  // Top Customers & Supplier rollup
  const topCustomers = useMemo(() => {
    const map = new Map<string, { name: string; count: number; revenue: number }>();
    manualInvoices.forEach((m) => {
      const key = m.customerName.trim().toLowerCase();
      const prev = map.get(key) || { name: m.customerName, count: 0, revenue: 0 };
      map.set(key, { name: prev.name, count: prev.count + 1, revenue: round2(prev.revenue + m.totalAmount) });
    });
    customers.forEach((c) => {
      const key = c.name.trim().toLowerCase();
      if (!map.has(key) && (c.totalSpent || 0) > 0) {
        map.set(key, { name: c.name, count: c.vehicles?.length || 1, revenue: round2(c.totalSpent || 0) });
      }
    });
    return Array.from(map.values()).sort((a, b) => b.revenue - a.revenue).slice(0, 10);
  }, [manualInvoices, customers]);

  const supplierSummary = useMemo(() => {
    const map = new Map<string, { name: string; pan: string; orders: number; total: number }>();
    purchaseOrders.forEach((p) => {
      const key = p.supplierName.trim().toLowerCase();
      const prev = map.get(key) || { name: p.supplierName, pan: p.supplierPanVat || 'N/A', orders: 0, total: 0 };
      map.set(key, { ...prev, orders: prev.orders + 1, total: round2(prev.total + (p.totalAmount || 0)) });
    });
    return Array.from(map.values()).sort((a, b) => b.total - a.total);
  }, [purchaseOrders]);

  if (mode === 'challans') {
    return (
      <div className="space-y-5">
        {banner && (
          <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 px-4 py-2.5 rounded-xl text-xs font-medium flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4" /> {banner}
          </div>
        )}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <form onSubmit={handleCreateChallan} className="bg-white border border-slate-200 rounded-xl p-5 space-y-3 shadow-sm">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Truck className="w-4 h-4 text-[#2450e6]" /> Create Delivery Challan
            </h3>
            <div className="grid grid-cols-2 gap-2">
              <select
                value={chForm.partyType}
                onChange={(e) => setChForm({ ...chForm, partyType: e.target.value as 'Customer' | 'Supplier' })}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              >
                <option value="Customer">Customer Dispatch</option>
                <option value="Supplier">Supplier Challan</option>
              </select>
              <input
                type="text"
                placeholder="Order / PO Ref"
                value={chForm.referenceOrderNumber}
                onChange={(e) => setChForm({ ...chForm, referenceOrderNumber: e.target.value })}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <input
              type="text"
              required
              placeholder="Party / Customer Name"
              value={chForm.partyName}
              onChange={(e) => setChForm({ ...chForm, partyName: e.target.value })}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
            />
            <input
              type="text"
              required
              placeholder="Item / Spare Parts Description"
              value={chForm.itemDesc}
              onChange={(e) => setChForm({ ...chForm, itemDesc: e.target.value })}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="number"
                min="1"
                placeholder="Qty"
                value={chForm.quantity}
                onChange={(e) => setChForm({ ...chForm, quantity: e.target.value })}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <input
                type="number"
                min="0"
                step="0.01"
                placeholder="Unit Price (NPR)"
                value={chForm.unitPrice}
                onChange={(e) => setChForm({ ...chForm, unitPrice: e.target.value })}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <button type="submit" className="w-full py-2 bg-[#2450e6] text-white text-xs font-semibold rounded-lg hover:bg-blue-700">
              Issue Delivery Challan
            </button>
          </form>

          <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm">
            <div className="p-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">
                Delivery Challans ({deliveryChallans.length}) &amp; Live Orders ({salesOrders.length} Sales / {purchaseOrders.length} POs)
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-2.5">Challan #</th>
                    <th className="px-4 py-2.5">Date</th>
                    <th className="px-4 py-2.5">Party</th>
                    <th className="px-4 py-2.5">Order Ref</th>
                    <th className="px-4 py-2.5 text-right">Amount</th>
                    <th className="px-4 py-2.5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {deliveryChallans.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-6 text-center text-slate-500">
                        No delivery challans issued yet. Create one using the form on the left.
                      </td>
                    </tr>
                  ) : (
                    deliveryChallans.map((c) => (
                      <tr key={c.id}>
                        <td className="px-4 py-2.5 font-mono font-semibold text-[#2450e6]">{c.challanNumber}</td>
                        <td className="px-4 py-2.5">{c.date}</td>
                        <td className="px-4 py-2.5 font-medium">{c.partyName}</td>
                        <td className="px-4 py-2.5 font-mono text-slate-500">{c.referenceOrderNumber || '-'}</td>
                        <td className="px-4 py-2.5 text-right font-semibold">NPR {c.totalAmount.toLocaleString()}</td>
                        <td className="px-4 py-2.5">
                          <span className="px-2 py-0.5 rounded bg-blue-50 text-[#2450e6] text-[10px] font-bold">{c.status}</span>
                        </td>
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

  if (mode === 'purchase_returns') {
    return (
      <div className="mt-6 bg-white border border-slate-200 rounded-xl p-5 space-y-4 shadow-sm">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <RotateCcw className="w-4 h-4 text-[#2450e6]" />
            <h3 className="text-sm font-bold text-slate-900">Purchase Returns (Supplier Debit Notes)</h3>
          </div>
          <span className="text-[11px] font-semibold text-slate-500">Auto-posts Dr AP (2010) / Cr Inventory (1200) &amp; Input VAT (1250)</span>
        </div>
        {banner && (
          <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 px-3 py-2 rounded-lg text-xs font-medium">
            {banner}
          </div>
        )}
        <form onSubmit={handleCreatePurchaseReturn} className="grid grid-cols-1 md:grid-cols-5 gap-2.5">
          <input
            type="text"
            placeholder="Original PO #"
            value={prForm.originalPoNumber}
            onChange={(e) => setPrForm({ ...prForm, originalPoNumber: e.target.value })}
            className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
          />
          <input
            type="text"
            required
            placeholder="Supplier Name"
            value={prForm.supplierName}
            onChange={(e) => setPrForm({ ...prForm, supplierName: e.target.value })}
            className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
          />
          <input
            type="number"
            required
            min="1"
            step="0.01"
            placeholder="Taxable Return (NPR)"
            value={prForm.subtotal}
            onChange={(e) => setPrForm({ ...prForm, subtotal: e.target.value })}
            className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
          />
          <input
            type="text"
            placeholder="Return Reason"
            value={prForm.reason}
            onChange={(e) => setPrForm({ ...prForm, reason: e.target.value })}
            className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
          />
          <button type="submit" className="px-3 py-2 bg-[#2450e6] text-white text-xs font-semibold rounded-lg hover:bg-blue-700">
            Post Purchase Return
          </button>
        </form>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="px-3 py-2">Debit Note #</th>
                <th className="px-3 py-2">Date</th>
                <th className="px-3 py-2">Supplier</th>
                <th className="px-3 py-2">PO Ref</th>
                <th className="px-3 py-2 text-right">Taxable</th>
                <th className="px-3 py-2 text-right">VAT 13%</th>
                <th className="px-3 py-2 text-right">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {purchaseReturns.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-3 py-5 text-center text-slate-400">
                    No purchase returns recorded yet.
                  </td>
                </tr>
              ) : (
                purchaseReturns.map((pr) => (
                  <tr key={pr.id}>
                    <td className="px-3 py-2 font-mono font-semibold text-[#2450e6]">{pr.debitNoteNumber}</td>
                    <td className="px-3 py-2">{pr.date}</td>
                    <td className="px-3 py-2 font-medium">{pr.supplierName}</td>
                    <td className="px-3 py-2 font-mono">{pr.originalPoNumber}</td>
                    <td className="px-3 py-2 text-right">NPR {pr.subtotal.toLocaleString()}</td>
                    <td className="px-3 py-2 text-right">NPR {pr.vatAmount.toLocaleString()}</td>
                    <td className="px-3 py-2 text-right font-bold">NPR {pr.totalAmount.toLocaleString()}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  // mode === 'party_analysis': Areas, Agents, Top Customers, Suppliers & Price History
  return (
    <div className="space-y-5">
      {banner && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 px-4 py-2.5 rounded-xl text-xs font-medium">
          {banner}
        </div>
      )}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Area & Sales Agent Register */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4 shadow-sm">
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <MapPin className="w-4 h-4 text-[#2450e6]" /> Area &amp; Sales Agent Registers ({areaAgents.length})
          </h3>
          <form onSubmit={handleCreateAreaAgent} className="grid grid-cols-2 gap-2">
            <select
              value={aaForm.type}
              onChange={(e) => setAaForm({ ...aaForm, type: e.target.value as 'Area' | 'Sales Agent' })}
              className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
            >
              <option value="Area">Territory / Area</option>
              <option value="Sales Agent">Sales Agent</option>
            </select>
            <input
              type="text"
              required
              placeholder="Code (e.g. POK-01)"
              value={aaForm.code}
              onChange={(e) => setAaForm({ ...aaForm, code: e.target.value })}
              className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
            />
            <input
              type="text"
              required
              placeholder="Area or Agent Name"
              value={aaForm.name}
              onChange={(e) => setAaForm({ ...aaForm, name: e.target.value })}
              className="col-span-2 px-3 py-2 text-xs border border-slate-300 rounded-lg"
            />
            <input
              type="text"
              placeholder="Province / Region"
              value={aaForm.region}
              onChange={(e) => setAaForm({ ...aaForm, region: e.target.value })}
              className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
            />
            <button type="submit" className="px-3 py-2 bg-[#2450e6] text-white text-xs font-semibold rounded-lg flex items-center justify-center gap-1">
              <Plus className="w-3.5 h-3.5" /> Register
            </button>
          </form>
          <div className="divide-y divide-slate-100 border-t border-slate-100 pt-2">
            {areaAgents.map((a) => (
              <div key={a.id} className="py-2 flex items-center justify-between text-xs">
                <div>
                  <span className="font-mono text-[10px] font-bold bg-slate-100 px-1.5 py-0.5 rounded mr-2">{a.code}</span>
                  <span className="font-semibold text-slate-900">{a.name}</span>
                  <div className="text-[11px] text-slate-500">{a.type} • {a.region}</div>
                </div>
                {a.commissionRatePct !== undefined && (
                  <span className="text-[11px] font-bold text-[#2450e6]">{a.commissionRatePct}% comm.</span>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Top Customers & Supplier Directory */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4 shadow-sm">
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-[#2450e6]" /> Top Customers &amp; Suppliers Analysis
          </h3>
          <div className="space-y-2">
            <div className="text-[11px] font-bold uppercase text-slate-500">Top Customers by Revenue</div>
            {topCustomers.slice(0, 5).map((c, i) => (
              <div key={c.name} className="flex items-center justify-between text-xs py-1.5 border-b border-slate-100">
                <span className="font-medium text-slate-800">{i + 1}. {c.name}</span>
                <span className="font-bold text-[#2450e6]">NPR {c.revenue.toLocaleString()}</span>
              </div>
            ))}
          </div>
          <div className="space-y-2 pt-2">
            <div className="text-[11px] font-bold uppercase text-slate-500 flex items-center gap-1">
              <Users className="w-3.5 h-3.5" /> Active Suppliers ({supplierSummary.length})
            </div>
            {supplierSummary.slice(0, 5).map((s) => (
              <div key={s.name} className="flex items-center justify-between text-xs py-1.5 border-b border-slate-100">
                <div>
                  <div className="font-medium text-slate-800">{s.name}</div>
                  <div className="text-[10px] text-slate-500">PAN: {s.pan} • {s.orders} POs</div>
                </div>
                <span className="font-bold text-slate-900">NPR {s.total.toLocaleString()}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Product & Price History Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm">
        <div className="p-4 border-b border-slate-200 flex items-center gap-2">
          <Tag className="w-4 h-4 text-[#2450e6]" />
          <h3 className="text-sm font-bold text-slate-900">Product Margin &amp; Spare Parts Price History</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="px-4 py-2.5">SKU</th>
                <th className="px-4 py-2.5">Part Name</th>
                <th className="px-4 py-2.5 text-right">Purchase Cost</th>
                <th className="px-4 py-2.5 text-right">Selling Price</th>
                <th className="px-4 py-2.5 text-right">Margin %</th>
                <th className="px-4 py-2.5 text-right">Stock On Hand</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {parts.slice(0, 15).map((p) => {
                const margin = p.sellingPrice > 0 ? round2(((p.sellingPrice - p.costPrice) / p.sellingPrice) * 100) : 0;
                return (
                  <tr key={p.id}>
                    <td className="px-4 py-2 font-mono font-semibold text-slate-700">{p.sku}</td>
                    <td className="px-4 py-2 font-medium text-slate-900">{p.name}</td>
                    <td className="px-4 py-2 text-right">NPR {round2(p.costPrice).toLocaleString()}</td>
                    <td className="px-4 py-2 text-right font-semibold">NPR {round2(p.sellingPrice).toLocaleString()}</td>
                    <td className="px-4 py-2 text-right text-emerald-700 font-semibold">{margin}%</td>
                    <td className="px-4 py-2 text-right">{p.currentStock}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
