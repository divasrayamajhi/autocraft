import React, { useState, useMemo } from 'react';
import { 
  X, 
  RotateCcw, 
  CheckCircle2, 
  ShieldAlert, 
  PackageCheck, 
  Plus, 
  Trash2, 
  FileText, 
  Search,
  ArrowRight,
  AlertCircle
} from 'lucide-react';
import { SparePart, Customer, PartsSalesReturn, PartsSalesOrder, Invoice } from '../../types';

interface SalesReturnModalProps {
  isOpen: boolean;
  onClose: () => void;
  parts: SparePart[];
  customers: Customer[];
  salesOrders?: PartsSalesOrder[];
  invoices?: Invoice[];
  onCreateSalesReturn?: (returnData: PartsSalesReturn) => void;
  onNotify: (msg: string) => void;
  isIrdMode?: boolean;
}

interface ReturnItemEntry {
  partId: string;
  partName: string;
  maxQuantity?: number;
  quantity: number;
  unitPrice: number;
  vatAmount: number;
  refundAmount: number;
  restockBin?: string;
}

export const SalesReturnModal: React.FC<SalesReturnModalProps> = ({
  isOpen,
  onClose,
  parts,
  customers,
  salesOrders = [],
  invoices = [],
  onCreateSalesReturn,
  onNotify,
  isIrdMode = true
}) => {
  const [returnSource, setReturnSource] = useState<'existing_order' | 'manual'>('existing_order');
  const [selectedOrderId, setSelectedOrderId] = useState<string>('');
  const [originalInvoiceNumber, setOriginalInvoiceNumber] = useState<string>('');
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>('walkin');
  const [customerName, setCustomerName] = useState<string>('Walk-in Customer (Kathmandu)');
  const [customerPhone, setCustomerPhone] = useState<string>('');
  
  // Return items list
  const [returnItems, setReturnItems] = useState<ReturnItemEntry[]>([
    {
      partId: parts[0]?.id || 'PART-01',
      partName: parts[0]?.name || 'Spare Part',
      quantity: 1,
      unitPrice: parts[0]?.sellingPrice || 1000,
      vatAmount: Math.round((parts[0]?.sellingPrice || 1000) * 0.13),
      refundAmount: Math.round((parts[0]?.sellingPrice || 1000) * 1.13),
      restockBin: parts[0]?.rackLocation || 'Bin-A1'
    }
  ]);

  const [reasonCategory, setReasonCategory] = useState<string>('Wrong SKU purchased / customer exchange');
  const [specificReason, setSpecificReason] = useState<string>('Customer purchased incorrect part specification; seals intact.');
  const [refundPaymentMode, setRefundPaymentMode] = useState<'Cash' | 'Bank Transfer / FonePay' | 'Customer Account Credit'>('Cash');
  const [isRestockVerified, setIsRestockVerified] = useState<boolean>(true);

  // When selecting an existing sales order or invoice
  const handleSelectOrder = (sourceKey: string) => {
    setSelectedOrderId(sourceKey);
    if (!sourceKey) return;

    if (sourceKey.startsWith('PSO-')) {
      const order = salesOrders.find(o => o.id === sourceKey || o.orderNumber === sourceKey);
      if (order) {
        setOriginalInvoiceNumber(order.orderNumber);
        setSelectedCustomerId(order.customerId || 'walkin');
        setCustomerName(order.customerName);
        const matchingCust = customers.find(c => c.id === order.customerId || c.name === order.customerName);
        if (matchingCust) {
          setCustomerPhone(matchingCust.phone);
        }

        // Populate items from the order
        if (order.items && order.items.length > 0) {
          const mappedItems: ReturnItemEntry[] = order.items.map(item => {
            const matchingPart = parts.find(p => p.id === item.partId || p.name === item.name);
            const unitPrice = item.unitPrice || matchingPart?.sellingPrice || 0;
            const qty = 1;
            const taxable = unitPrice * qty;
            const vat = Math.round(taxable * 0.13);
            return {
              partId: item.partId || matchingPart?.id || 'PART-01',
              partName: item.name || matchingPart?.name || 'Spare Part',
              maxQuantity: item.quantity,
              quantity: Math.min(qty, item.quantity),
              unitPrice,
              vatAmount: vat,
              refundAmount: taxable + vat,
              restockBin: matchingPart?.rackLocation || 'Bin-A1'
            };
          });
          setReturnItems(mappedItems);
        }
      }
    } else if (sourceKey.startsWith('INV-') || sourceKey.startsWith('BILL-')) {
      const inv = invoices.find(i => i.id === sourceKey || i.invoiceNumber === sourceKey);
      if (inv) {
        setOriginalInvoiceNumber(inv.invoiceNumber);
        setCustomerName(inv.customerName);
        setCustomerPhone(inv.customerPhone || '');
        const partItems = (inv.items || []).filter(it => it.itemType === 'Part');
        if (partItems.length > 0) {
          const mappedItems: ReturnItemEntry[] = partItems.map(item => {
            const matchingPart = parts.find(p => p.name === item.description || p.partNumber === item.description);
            const unitPrice = item.unitPrice || matchingPart?.sellingPrice || 0;
            const qty = 1;
            const taxable = unitPrice * qty;
            const vat = Math.round(taxable * 0.13);
            return {
              partId: matchingPart?.id || 'PART-01',
              partName: item.description,
              maxQuantity: item.quantity,
              quantity: Math.min(qty, item.quantity),
              unitPrice,
              vatAmount: vat,
              refundAmount: taxable + vat,
              restockBin: matchingPart?.rackLocation || 'Bin-A1'
            };
          });
          setReturnItems(mappedItems);
        }
      }
    }
  };

  const handleItemChange = (index: number, field: keyof ReturnItemEntry, value: any) => {
    const updated = [...returnItems];
    const item = { ...updated[index], [field]: value };

    if (field === 'partId') {
      const part = parts.find(p => p.id === value);
      if (part) {
        item.partName = part.name;
        item.unitPrice = part.sellingPrice;
        item.restockBin = part.rackLocation;
      }
    }

    if (field === 'quantity' && item.maxQuantity && item.quantity > item.maxQuantity) {
      item.quantity = item.maxQuantity;
    }

    const taxable = item.unitPrice * (item.quantity || 0);
    item.vatAmount = Math.round(taxable * 0.13);
    item.refundAmount = taxable + item.vatAmount;
    updated[index] = item;
    setReturnItems(updated);
  };

  const handleAddItem = () => {
    const defaultPart = parts[0];
    const unitPrice = defaultPart?.sellingPrice || 1000;
    const taxable = unitPrice * 1;
    const vat = Math.round(taxable * 0.13);
    setReturnItems([
      ...returnItems,
      {
        partId: defaultPart?.id || 'PART-01',
        partName: defaultPart?.name || 'Spare Part',
        quantity: 1,
        unitPrice,
        vatAmount: vat,
        refundAmount: taxable + vat,
        restockBin: defaultPart?.rackLocation || 'Bin-A1'
      }
    ]);
  };

  const handleRemoveItem = (index: number) => {
    if (returnItems.length <= 1) {
      onNotify('At least one item must be included in the return');
      return;
    }
    setReturnItems(returnItems.filter((_, i) => i !== index));
  };

  // Grand totals
  const subtotalRefund = returnItems.reduce((sum, it) => sum + it.unitPrice * it.quantity, 0);
  const totalVatRefund = returnItems.reduce((sum, it) => sum + it.vatAmount, 0);
  const totalRefundAmount = subtotalRefund + totalVatRefund;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    if (returnItems.length === 0) {
      onNotify('Please specify at least one returned part');
      return;
    }

    for (const it of returnItems) {
      if (!it.quantity || it.quantity <= 0) {
        onNotify(`Quantity for ${it.partName} must be at least 1`);
        return;
      }
      if (it.maxQuantity && it.quantity > it.maxQuantity) {
        onNotify(`Quantity for ${it.partName} cannot exceed original sold amount (${it.maxQuantity})`);
        return;
      }
    }

    const returnNumber = `RET-81-${Math.floor(1000 + Math.random() * 9000)}`;
    const creditNoteNumber = `${isIrdMode ? 'CN' : 'MCN'}-81-${Math.floor(1000 + Math.random() * 9000)}`;
    const fullReason = `${reasonCategory}: ${specificReason} | Refund Mode: ${refundPaymentMode}`;

    const returnData: PartsSalesReturn = {
      id: `RET-${Date.now().toString().slice(-4)}`,
      returnNumber,
      originalInvoiceNumber: originalInvoiceNumber.trim() || (isIrdMode ? 'INV-OTC-MANUAL' : 'EST-OTC-MANUAL'),
      customerId: selectedCustomerId,
      customerName: customerName.trim() || 'Valued Customer',
      date: new Date().toISOString().slice(0, 10),
      reason: fullReason,
      items: returnItems.map(it => ({
        partId: it.partId,
        partName: it.partName,
        quantity: it.quantity,
        unitPrice: it.unitPrice,
        vatAmount: it.vatAmount,
        refundAmount: it.refundAmount
      })),
      totalRefundAmount,
      creditNoteNumber,
      status: isRestockVerified ? 'Restocked' : 'Approved'
    };

    if (onCreateSalesReturn) {
      onCreateSalesReturn(returnData);
    }

    const totalQty = returnItems.reduce((s, it) => s + it.quantity, 0);
    onNotify(
      isIrdMode
        ? `Return authorized! IRD Credit Note ${creditNoteNumber} issued, NPR ${totalRefundAmount.toLocaleString()} refunded via ${refundPaymentMode}, and ${totalQty} parts restocked.`
        : `Return authorized! Manual Credit Note ${creditNoteNumber} synced to Sales & Billing, NPR ${totalRefundAmount.toLocaleString()} adjusted via ${refundPaymentMode}, and ${totalQty} parts restocked.`
    );
    onClose();
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/40 backdrop-blur-[2px] p-3 sm:p-6 overflow-y-auto">
      <div className="bg-white rounded-2xl shadow-[0_24px_64px_-16px_rgba(16,24,40,0.18)] max-w-4xl w-full border border-[#E8EBF0] text-xs my-6 flex flex-col max-h-[92vh] overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 bg-white border-b border-[#ECEEF2] shrink-0">
          <div className="flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-[#DC2626] flex items-center justify-center shrink-0">
              <RotateCcw className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-[16px] font-bold text-[#111827] tracking-tight flex items-center gap-2.5">
                <span>Process Spare Parts Sales Return</span>
                <span className="px-2 py-0.5 rounded-md text-[10px] font-mono font-semibold bg-[#FEF2F2] text-[#DC2626] border border-[#FECACA]">
                  {isIrdMode ? 'IRD Credit Note' : 'Manual Credit Note'}
                </span>
              </h3>
              <p className="text-xs text-[#6B7280] mt-0.5">
                {isIrdMode
                  ? 'Authorize customer return, reverse 13% VAT, restock physical inventory, and issue official Nepal IRD Credit Note.'
                  : 'Authorize customer return, restock physical inventory, and log audited Non-IRD return adjustment in Sales & Billing.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sales return modal"
            className="w-9 h-9 rounded-xl border border-[#E5E7EB] bg-white hover:bg-[#F8F9FB] text-[#6B7280] hover:text-[#111827] flex items-center justify-center transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Form Body */}
        <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0">
          <div className="overflow-y-auto p-6 bg-[#F8F9FB] space-y-5 flex-1">
            {/* Source Selection Segment */}
            <div className="p-5 bg-white rounded-xl border border-[#E8EBF0] space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[#F1F3F7]">
                <span className="font-bold text-[#111827] flex items-center gap-1.5">
                  <FileText className="w-4 h-4 text-[#6347F5]" />
                  <span>Reference Invoice / Sales Order</span>
                </span>
                <div className="flex gap-1 bg-[#F8F9FB] border border-[#E5E7EB] p-0.5 rounded-xl">
                  <button
                    type="button"
                    onClick={() => setReturnSource('existing_order')}
                    className={`px-3 py-1 rounded-lg text-[11px] font-semibold transition cursor-pointer ${
                      returnSource === 'existing_order'
                        ? 'bg-white text-[#111827] shadow-2xs border border-[#E8EBF0]'
                        : 'text-[#6B7280] hover:text-[#111827]'
                    }`}
                  >
                    Link Existing Order / Bill
                  </button>
                  <button
                    type="button"
                    onClick={() => setReturnSource('manual')}
                    className={`px-3 py-1 rounded-lg text-[11px] font-semibold transition cursor-pointer ${
                      returnSource === 'manual'
                        ? 'bg-white text-[#111827] shadow-2xs border border-[#E8EBF0]'
                        : 'text-[#6B7280] hover:text-[#111827]'
                    }`}
                  >
                    Manual / Walk-in Receipt
                  </button>
                </div>
              </div>

              {returnSource === 'existing_order' ? (
                <div>
                  <label className="block text-xs font-semibold text-[#374151] mb-1">
                    Select Order or Invoice to Return Against
                  </label>
                  <select
                    value={selectedOrderId}
                    onChange={(e) => handleSelectOrder(e.target.value)}
                    className="w-full border border-[#E5E7EB] rounded-xl px-3 py-2 outline-none bg-white font-mono text-xs text-[#111827] focus:border-[#6347F5] focus:ring-2 focus:ring-[#6347F5]/15 font-medium"
                    required
                  >
                    <option value="">-- Choose Sales Order or Tax Invoice --</option>
                    <optgroup label="OTC Sales Orders">
                      {salesOrders.map(o => (
                        <option key={o.id} value={o.id}>
                          {o.orderNumber} • {o.customerName} • NPR {o.grandTotal.toLocaleString()} ({o.items?.length || 0} items)
                        </option>
                      ))}
                    </optgroup>
                    {invoices.length > 0 && (
                      <optgroup label="Workshop Tax Invoices">
                        {invoices.filter(i => i.type !== 'Credit Note').map(i => (
                          <option key={i.id} value={i.id}>
                            {i.invoiceNumber} • {i.customerName} ({i.vehicleReg}) • NPR {i.grandTotal.toLocaleString()}
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#374151] mb-1">Original Invoice #</label>
                    <input
                      value={originalInvoiceNumber}
                      onChange={(e) => setOriginalInvoiceNumber(e.target.value)}
                      placeholder="e.g. INV-81-OTC-1092"
                      className="w-full font-mono border border-[#E5E7EB] rounded-xl px-3 py-2 outline-none bg-white font-bold text-[#111827] focus:border-[#6347F5] focus:ring-2 focus:ring-[#6347F5]/15"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#374151] mb-1">Customer Selection</label>
                    <select
                      value={selectedCustomerId}
                      onChange={(e) => {
                        const id = e.target.value;
                        setSelectedCustomerId(id);
                        if (id !== 'walkin') {
                          const found = customers.find(c => c.id === id);
                          if (found) {
                            setCustomerName(found.name);
                            setCustomerPhone(found.phone);
                          }
                        } else {
                          setCustomerName('Walk-in Customer (Kathmandu)');
                          setCustomerPhone('');
                        }
                      }}
                      className="w-full border border-[#E5E7EB] rounded-xl px-3 py-2 outline-none bg-white font-medium text-[#111827] focus:border-[#6347F5] focus:ring-2 focus:ring-[#6347F5]/15"
                    >
                      <option value="walkin">Walk-in Customer</option>
                      {customers.map(c => (
                        <option key={c.id} value={c.id}>{c.name} ({c.phone})</option>
                      ))}
                    </select>
                  </div>
                </div>
              )}

              {/* Customer Summary Card */}
              <div className="p-3 bg-[#F8F9FB] rounded-xl border border-[#ECEEF2] grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <span className="text-[#6B7280] block text-[11px] font-semibold mb-1">Customer Name</span>
                  <input
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    className="w-full bg-white border border-[#E5E7EB] rounded-lg px-2.5 py-1.5 font-semibold text-[#111827] outline-none focus:border-[#6347F5]"
                    placeholder="Customer Full Name"
                    required
                  />
                </div>
                <div>
                  <span className="text-[#6B7280] block text-[11px] font-semibold mb-1">Contact Phone</span>
                  <input
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    className="w-full bg-white border border-[#E5E7EB] rounded-lg px-2.5 py-1.5 font-mono text-[#374151] outline-none focus:border-[#6347F5]"
                    placeholder="+977-98..."
                  />
                </div>
              </div>
            </div>

            {/* Returned Items Table */}
            <div className="p-5 bg-white rounded-xl border border-[#E8EBF0] space-y-3.5">
              <div className="flex items-center justify-between pb-2.5 border-b border-[#F1F3F7]">
                <div>
                  <span className="font-bold text-[#111827] block">Items Being Returned for Restock &amp; Refund</span>
                  <span className="text-[11px] text-[#6B7280]">
                    Select parts to return, verify quantities, and specify restocking shelf locations.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleAddItem}
                  className="h-8 px-3 bg-[#FEF2F2] hover:bg-[#FEE2E2] text-[#DC2626] border border-[#FECACA] rounded-xl text-[11px] font-semibold flex items-center gap-1 transition cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Item</span>
                </button>
              </div>

              <div className="space-y-2.5">
                {returnItems.map((item, index) => (
                  <div key={index} className="p-3.5 bg-[#F8F9FB] rounded-xl border border-[#E8EBF0] space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-[#111827] text-xs">Item #{index + 1}</span>
                      {returnItems.length > 1 && (
                        <button
                          type="button"
                          onClick={() => handleRemoveItem(index)}
                          className="text-[#9CA3AF] hover:text-[#DC2626] p-1 cursor-pointer"
                          title="Remove item"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center">
                      <div className="sm:col-span-6">
                        <label className="block text-[11px] font-semibold text-[#6B7280] mb-1">Part Catalog</label>
                        <select
                          value={item.partId}
                          onChange={(e) => handleItemChange(index, 'partId', e.target.value)}
                          className="w-full border border-[#E5E7EB] rounded-xl px-2.5 py-1.5 outline-none bg-white font-mono text-xs text-[#111827] focus:border-[#6347F5]"
                        >
                          {parts.map(p => (
                            <option key={p.id} value={p.id}>
                              {p.sku} - {p.name} (Stock: {p.currentStock} {p.unit})
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="sm:col-span-2">
                        <label className="block text-[11px] font-semibold text-[#6B7280] mb-1">
                          Return Qty {item.maxQuantity ? `(Max ${item.maxQuantity})` : ''}
                        </label>
                        <input
                          type="number"
                          min="1"
                          max={item.maxQuantity || 999}
                          value={item.quantity}
                          onChange={(e) => handleItemChange(index, 'quantity', parseInt(e.target.value, 10) || 1)}
                          className="w-full border border-[#E5E7EB] rounded-xl px-2 py-1.5 outline-none bg-white text-center font-bold font-mono text-[#111827] focus:border-[#6347F5]"
                          required
                        />
                      </div>

                      <div className="sm:col-span-2">
                        <label className="block text-[11px] font-semibold text-[#6B7280] mb-1">Rate (NPR)</label>
                        <input
                          type="number"
                          min="0"
                          value={item.unitPrice}
                          onChange={(e) => handleItemChange(index, 'unitPrice', parseFloat(e.target.value) || 0)}
                          className="w-full border border-[#E5E7EB] rounded-xl px-2 py-1.5 outline-none bg-white text-right font-mono text-[#111827] focus:border-[#6347F5]"
                          required
                        />
                      </div>

                      <div className="sm:col-span-2 text-right">
                        <label className="block text-[11px] font-semibold text-[#6B7280] mb-1">Total Refund</label>
                        <span className="font-mono font-bold text-[#DC2626] text-xs block py-1.5">
                          Rs. {item.refundAmount.toLocaleString()}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px] text-[#6B7280]">
                      <span>Restock Target Shelf:</span>
                      <input
                        value={item.restockBin || ''}
                        onChange={(e) => handleItemChange(index, 'restockBin', e.target.value)}
                        placeholder="e.g. Bin-A1-04"
                        className="bg-white border border-[#E5E7EB] rounded-lg px-2 py-0.5 font-mono text-[11px] w-28 uppercase text-[#111827] focus:border-[#6347F5] outline-none"
                      />
                      <span className="text-[#9CA3AF]">• Includes 13% VAT: Rs. {item.vatAmount.toLocaleString()}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Reason & Refund Method */}
            <div className="p-5 bg-white rounded-xl border border-[#E8EBF0] grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-semibold text-[#374151] mb-1">Return Reason Category</label>
                <select
                  value={reasonCategory}
                  onChange={(e) => setReasonCategory(e.target.value)}
                  className="w-full border border-[#E5E7EB] rounded-xl px-3 py-2 outline-none bg-white font-medium text-[#111827] focus:border-[#6347F5] focus:ring-2 focus:ring-[#6347F5]/15"
                >
                  <option value="Wrong SKU purchased / customer exchange">Wrong SKU purchased / customer exchange</option>
                  <option value="Customer cancelled repair / change of mind">Customer cancelled repair / change of mind</option>
                  <option value="Excess unneeded quantity returned from job">Excess unneeded quantity returned from job</option>
                  <option value="Defective on unboxing (supplier claim / RMA)">Defective on unboxing (supplier claim / RMA)</option>
                  <option value="Part compatibility mismatch with vehicle">Part compatibility mismatch with vehicle</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#374151] mb-1">Refund Settlement Mode</label>
                <select
                  value={refundPaymentMode}
                  onChange={(e) => setRefundPaymentMode(e.target.value as any)}
                  className="w-full border border-[#E5E7EB] rounded-xl px-3 py-2 outline-none bg-white font-medium text-[#111827] focus:border-[#6347F5] focus:ring-2 focus:ring-[#6347F5]/15"
                >
                  <option value="Cash">Cash Payout from Workshop Till</option>
                  <option value="Bank Transfer / FonePay">Bank Transfer / FonePay</option>
                  <option value="Customer Account Credit">Customer Account Credit Note Ledger</option>
                </select>
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-[#374151] mb-1">Inspection &amp; Quality Assessment Notes</label>
                <textarea
                  value={specificReason}
                  onChange={(e) => setSpecificReason(e.target.value)}
                  rows={2}
                  placeholder="Physical condition details, seal status, engineer inspection report..."
                  className="w-full border border-[#E5E7EB] rounded-xl px-3 py-2 outline-none bg-white text-[#111827] focus:border-[#6347F5] focus:ring-2 focus:ring-[#6347F5]/15"
                  required
                />
              </div>
            </div>

            {/* Restock Verification Toggle */}
            <div className="p-3.5 bg-[#ECFDF3] border border-[#BBF7D0] rounded-xl flex items-start gap-2.5">
              <input
                type="checkbox"
                id="restockCheck"
                checked={isRestockVerified}
                onChange={(e) => setIsRestockVerified(e.target.checked)}
                className="mt-0.5 rounded text-[#16A34A] focus:ring-[#16A34A] w-4 h-4 cursor-pointer"
              />
              <label htmlFor="restockCheck" className="text-[11px] text-[#14532D] cursor-pointer font-medium">
                <span className="font-bold block">Verified Physical Packaging &amp; Immediate Restocking</span>
                Part packaging is intact, tamper seals verified, and shelf inventory count will be immediately increased by {returnItems.reduce((s, it) => s + it.quantity, 0)} total pcs.
              </label>
            </div>

            {/* Financial Breakdown Card */}
            <div className="p-5 bg-white rounded-xl border border-[#E8EBF0] space-y-1.5 font-medium">
              <div className="flex justify-between text-[#6B7280]">
                <span>Return Taxable Subtotal:</span>
                <span className="font-mono text-[#111827]">Rs. {subtotalRefund.toLocaleString()}</span>
              </div>
              <div className="flex justify-between text-[#6B7280]">
                <span>Nepal 13% VAT Reversal:</span>
                <span className="font-mono text-[#DC2626] font-semibold">+ Rs. {totalVatRefund.toLocaleString()}</span>
              </div>
              <div className="flex justify-between text-[#111827] font-bold text-sm pt-2.5 border-t border-[#ECEEF2]">
                <span>{isIrdMode ? 'Total IRD Credit Note Value:' : 'Total Return / Credit Value:'}</span>
                <span className="font-mono text-[#DC2626] font-bold text-base">Rs. {totalRefundAmount.toLocaleString()}</span>
              </div>
            </div>
          </div>

          {/* Actions */}
          <div className="px-6 py-4 bg-white border-t border-[#ECEEF2] flex items-center justify-end gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-4 border border-[#E5E7EB] bg-white rounded-xl font-semibold text-[#374151] hover:bg-[#F8F9FB] transition cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="h-9 px-5 bg-[#DC2626] hover:bg-[#B91C1C] text-white rounded-xl font-semibold flex items-center gap-1.5 shadow-xs transition cursor-pointer"
            >
              <PackageCheck className="w-4 h-4" />
              <span>{isIrdMode ? 'Authorize Return & Generate Credit Note' : 'Authorize Return & Record Adjustment'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
