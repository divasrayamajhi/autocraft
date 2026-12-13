import React, { useState, useEffect } from 'react';
import { 
  X, 
  Plus, 
  Trash2, 
  ShoppingCart, 
  Save, 
  Printer, 
  AlertTriangle, 
  CheckCircle2, 
  Package, 
  Clock, 
  Building2,
  Calendar,
  Layers,
  ArrowDownCircle
} from 'lucide-react';
import { 
  PurchaseOrder, 
  PurchaseOrderItem, 
  PurchaseOrderStatus, 
  SparePart, 
  WorkshopProfile 
} from '../../types';

interface PurchaseOrderModalProps {
  isOpen: boolean;
  onClose: () => void;
  parts: SparePart[];
  existingPO?: PurchaseOrder | null;
  profile?: WorkshopProfile;
  onSavePO: (po: PurchaseOrder) => void;
  onReceivePO?: (po: PurchaseOrder) => void;
  onPrintPO?: (po: PurchaseOrder) => void;
  isIrdMode?: boolean;
}

const COMMON_SUPPLIERS = [
  { name: 'Sipradi Trading Pvt. Ltd. (Tata Genuine)', pan: '300049211', phone: '+977-1-4240000', address: 'Naikap, Kathmandu' },
  { name: 'Pioneer Moto Corp (Nissan Genuine Parts)', pan: '302849102', phone: '+977-1-4433555', address: 'Thapathali, Kathmandu' },
  { name: 'Dugar Spares & Lubricants (Bajaj / Mahindra)', pan: '301192834', phone: '+977-1-4221144', address: 'Kantipath, Kathmandu' },
  { name: 'Laxmi InterContinental (Hyundai Genuine)', pan: '303492819', phone: '+977-1-5544332', address: 'Kupandole, Lalitpur' },
  { name: 'Continental Spares Center', pan: '301984729', phone: '+977-1-4359988', address: 'Teku, Kathmandu' }
];

export const PurchaseOrderModal: React.FC<PurchaseOrderModalProps> = ({
  isOpen,
  onClose,
  parts,
  existingPO,
  profile,
  onSavePO,
  onReceivePO,
  onPrintPO,
  isIrdMode = true
}) => {
  const [poNumber, setPoNumber] = useState('');
  const [supplierName, setSupplierName] = useState('');
  const [supplierPan, setSupplierPan] = useState('');
  const [supplierPhone, setSupplierPhone] = useState('');
  const [supplierAddress, setSupplierAddress] = useState('');
  const [date, setDate] = useState('');
  const [expectedDate, setExpectedDate] = useState('');
  const [paymentTerms, setPaymentTerms] = useState('Net 30 Days (Credit)');
  const [notes, setNotes] = useState('');
  const [status, setStatus] = useState<PurchaseOrderStatus>('Pending');
  const [items, setItems] = useState<PurchaseOrderItem[]>([]);

  // Add Part Line Inputs
  const [selectedPartId, setSelectedPartId] = useState<string>('');
  const [lineQty, setLineQty] = useState<number>(5);
  const [lineUnitCost, setLineUnitCost] = useState<number>(0);

  // Initialize or reset form
  useEffect(() => {
    if (existingPO) {
      setPoNumber(existingPO.poNumber);
      setSupplierName(existingPO.supplierName || existingPO.vendorName || '');
      setSupplierPan(existingPO.supplierPanVat || '');
      setSupplierPhone(existingPO.supplierContact || '');
      setSupplierAddress(existingPO.supplierAddress || '');
      setDate(existingPO.date);
      setExpectedDate(existingPO.expectedDeliveryDate || '');
      setPaymentTerms(existingPO.paymentTerms || 'Net 30 Days (Credit)');
      setNotes(existingPO.notes || '');
      setStatus(existingPO.status || 'Pending');
      setItems(existingPO.items || []);
    } else {
      const today = new Date().toISOString().slice(0, 10);
      const delivery = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
      setPoNumber(`PO-${new Date().getFullYear()}-${Date.now().toString().slice(-4)}`);
      const defaultSupplier = COMMON_SUPPLIERS[0];
      setSupplierName(defaultSupplier.name);
      setSupplierPan(defaultSupplier.pan);
      setSupplierPhone(defaultSupplier.phone);
      setSupplierAddress(defaultSupplier.address);
      setDate(today);
      setExpectedDate(delivery);
      setPaymentTerms('Net 30 Days (Credit)');
      setNotes(
        isIrdMode
          ? 'Standard OEM/OES spares procurement order. Please supply with Nepal IRD VAT bill.'
          : 'Standard OEM/OES spares procurement order. Please supply with physical VAT invoice.'
      );
      setStatus('Pending');

      // Auto-suggest low stock items if creating new PO
      const lowStockParts = (parts || []).filter(p => p.currentStock <= p.minStockLevel);
      if (lowStockParts.length > 0) {
        const initialItems: PurchaseOrderItem[] = lowStockParts.slice(0, 3).map(p => {
          const orderQty = Math.max(5, (p.maxStockLevel || p.reorderPoint || 10) - p.currentStock);
          const cost = p.purchasePrice || p.unitCost || 500;
          const taxable = orderQty * cost;
          const vat = Math.round(taxable * 0.13);
          return {
            partId: p.id,
            partNumber: p.partNumber || p.sku,
            partName: p.name,
            currentStock: p.currentStock,
            orderedQuantity: orderQty,
            unitCost: cost,
            vatRate: 13,
            vatAmount: vat,
            lineTotal: taxable + vat,
            quantity: orderQty,
            unitPrice: cost,
            total: taxable + vat
          };
        });
        setItems(initialItems);
      } else {
        setItems([]);
      }
    }
  }, [existingPO, isOpen, parts]);

  // Set default part line cost when user picks part from dropdown
  const handlePartSelect = (partId: string) => {
    setSelectedPartId(partId);
    const p = parts.find(x => x.id === partId);
    if (p) {
      setLineUnitCost(p.purchasePrice || p.unitCost || 0);
      const suggestedQty = Math.max(1, (p.minStockLevel || 5) * 2 - p.currentStock);
      setLineQty(suggestedQty > 0 ? suggestedQty : 5);
    }
  };

  const handleAddItem = (e: React.FormEvent) => {
    e.preventDefault();
    const p = parts.find(x => x.id === selectedPartId);
    if (!p) return;

    // Check if already in items
    const existingIndex = items.findIndex(i => i.partId === p.id);
    const cost = Number(lineUnitCost) || 0;
    const qty = Number(lineQty) || 1;
    const taxable = qty * cost;
    const vat = Math.round(taxable * 0.13);
    const total = taxable + vat;

    if (existingIndex >= 0) {
      const updated = [...items];
      const newQty = updated[existingIndex].orderedQuantity + qty;
      const newTaxable = newQty * cost;
      const newVat = Math.round(newTaxable * 0.13);
      updated[existingIndex] = {
        ...updated[existingIndex],
        orderedQuantity: newQty,
        quantity: newQty,
        unitCost: cost,
        unitPrice: cost,
        vatAmount: newVat,
        lineTotal: newTaxable + newVat,
        total: newTaxable + newVat
      };
      setItems(updated);
    } else {
      const newItem: PurchaseOrderItem = {
        partId: p.id,
        partNumber: p.partNumber || p.sku,
        partName: p.name,
        currentStock: p.currentStock,
        orderedQuantity: qty,
        unitCost: cost,
        vatRate: 13,
        vatAmount: vat,
        lineTotal: total,
        quantity: qty,
        unitPrice: cost,
        total: total
      };
      setItems([...items, newItem]);
    }

    // Reset line picker
    setSelectedPartId('');
    setLineQty(5);
    setLineUnitCost(0);
  };

  const handleRemoveItem = (index: number) => {
    setItems(items.filter((_, idx) => idx !== index));
  };

  const handleUpdateItemQty = (index: number, newQty: number) => {
    if (newQty < 1) return;
    const updated = [...items];
    const item = updated[index];
    const cost = item.unitCost;
    const taxable = newQty * cost;
    const vat = Math.round(taxable * 0.13);
    updated[index] = {
      ...item,
      orderedQuantity: newQty,
      quantity: newQty,
      vatAmount: vat,
      lineTotal: taxable + vat,
      total: taxable + vat
    };
    setItems(updated);
  };

  const handleUpdateItemCost = (index: number, newCost: number) => {
    if (newCost < 0) return;
    const updated = [...items];
    const item = updated[index];
    const qty = item.orderedQuantity;
    const taxable = qty * newCost;
    const vat = Math.round(taxable * 0.13);
    updated[index] = {
      ...item,
      unitCost: newCost,
      unitPrice: newCost,
      vatAmount: vat,
      lineTotal: taxable + vat,
      total: taxable + vat
    };
    setItems(updated);
  };

  // Financial calculations
  const subtotal = items.reduce((acc, i) => acc + (i.orderedQuantity * i.unitCost), 0);
  const vatTotal = items.reduce((acc, i) => acc + (i.vatAmount || 0), 0);
  const totalAmount = subtotal + vatTotal;

  const handleSupplierPreset = (supplier: typeof COMMON_SUPPLIERS[0]) => {
    setSupplierName(supplier.name);
    setSupplierPan(supplier.pan);
    setSupplierPhone(supplier.phone);
    setSupplierAddress(supplier.address);
  };

  const handleSave = (targetStatus?: PurchaseOrderStatus) => {
    if (!supplierName.trim()) {
      alert('Please enter a supplier name.');
      return;
    }
    if (items.length === 0) {
      alert('Please add at least one spare part item to the Purchase Order.');
      return;
    }

    const currentStatus = targetStatus || status;

    const poRecord: PurchaseOrder = {
      id: existingPO?.id || `PO-${Date.now().toString().slice(-4)}`,
      poNumber: poNumber.trim() || `PO-${Date.now()}`,
      date,
      expectedDeliveryDate: expectedDate,
      supplierName: supplierName.trim(),
      supplierPanVat: supplierPan.trim(),
      supplierContact: supplierPhone.trim(),
      supplierAddress: supplierAddress.trim(),
      paymentTerms,
      notes,
      status: currentStatus,
      items,
      subtotal,
      taxableAmount: subtotal,
      vatTotal,
      totalAmount,
      updatedAt: new Date().toISOString()
    };

    onSavePO(poRecord);
    onClose();
  };

  const handleReceiveClick = () => {
    if (items.length === 0) {
      alert('No items in this Purchase Order to receive.');
      return;
    }

    const confirmed = window.confirm(
      `Confirm receiving Purchase Order ${poNumber}?\n\nThis will increase current inventory stock for ${items.length} spare parts and record stock-in movements.`
    );
    if (!confirmed) return;

    const poRecord: PurchaseOrder = {
      id: existingPO?.id || `PO-${Date.now().toString().slice(-4)}`,
      poNumber: poNumber.trim() || `PO-${Date.now()}`,
      date,
      expectedDeliveryDate: expectedDate,
      supplierName: supplierName.trim(),
      supplierPanVat: supplierPan.trim(),
      supplierContact: supplierPhone.trim(),
      supplierAddress: supplierAddress.trim(),
      paymentTerms,
      notes,
      status: 'Received',
      items,
      subtotal,
      taxableAmount: subtotal,
      vatTotal,
      totalAmount,
      updatedAt: new Date().toISOString()
    };

    if (onReceivePO) {
      onReceivePO(poRecord);
    } else {
      onSavePO(poRecord);
    }
    onClose();
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/40 backdrop-blur-[2px] p-3 sm:p-6 overflow-y-auto">
      <div className="bg-white rounded-2xl shadow-[0_24px_64px_-16px_rgba(16,24,40,0.18)] max-w-5xl w-full max-h-[92vh] flex flex-col overflow-hidden border border-[#E8EBF0]">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#ECEEF2] bg-white shrink-0">
          <div className="flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-[#EEF2FF] border border-[#C7D2FE] text-[#2450e6] flex items-center justify-center shrink-0">
              <ShoppingCart className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2.5">
                <h3 className="text-[16px] font-bold text-[#111827] tracking-tight">
                  {existingPO ? `Purchase Order ${existingPO.poNumber}` : 'New Spares Purchase Order'}
                </h3>
                <span className={`px-2.5 py-0.5 rounded-md text-[11px] font-semibold border ${
                  status === 'Received' || status === 'Fully Received'
                    ? 'bg-[#ECFDF3] text-[#15803D] border-[#BBF7D0]'
                    : status === 'Ordered'
                      ? 'bg-[#EEF2FF] text-[#2450e6] border-[#C7D2FE]'
                      : status === 'Cancelled'
                        ? 'bg-[#FEF2F2] text-[#DC2626] border-[#FECACA]'
                        : 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]'
                }`}>
                  {status}
                </span>
              </div>
              <p className="text-xs text-[#6B7280] mt-0.5">
                {isIrdMode
                  ? 'Procure replacement spare parts, fluids, and filters with Nepal IRD 13% VAT'
                  : 'Procure replacement spare parts, fluids, and filters with 13% VAT'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {existingPO && onPrintPO && (
              <button
                type="button"
                onClick={() => onPrintPO(existingPO)}
                className="h-9 px-3.5 bg-white hover:bg-[#F8F9FB] text-[#374151] border border-[#E5E7EB] rounded-xl text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5 text-[#6B7280]" />
                <span>Print PO</span>
              </button>
            )}
            <button
              onClick={onClose}
              aria-label="Close purchase order modal"
              className="w-9 h-9 rounded-xl border border-[#E5E7EB] bg-white hover:bg-[#F8F9FB] text-[#6B7280] hover:text-[#111827] flex items-center justify-center transition cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Content */}
        <div className="p-6 bg-[#F8F9FB] overflow-y-auto space-y-5 text-xs text-[#374151]">
          {/* Inventory Safety Notice Banner */}
          <div className="p-3.5 bg-[#EEF2FF] border border-[#C7D2FE] rounded-xl flex items-start gap-2.5 text-[#374151]">
            <Package className="w-4 h-4 text-[#2450e6] shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-[#111827]">Inventory Stock Accounting Rule</p>
              <p className="text-[11px] text-[#6B7280] mt-0.5">
                Creating or saving a Purchase Order as <strong>Draft</strong>, <strong>Pending</strong>, or <strong>Ordered</strong> does <u>NOT</u> increase stock levels. Inventory stock increases only when spare parts are physically checked and marked as <strong>&ldquo;Received&rdquo;</strong>.
              </p>
            </div>
          </div>

          {/* Supplier & PO Particulars Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Supplier Details */}
            <div className="space-y-3 p-5 bg-white rounded-xl border border-[#E8EBF0]">
              <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[#F1F3F7]">
                <span className="font-bold text-[#111827] flex items-center gap-1.5">
                  <Building2 className="w-3.5 h-3.5 text-[#2450e6]" />
                  <span>Supplier / Vendor Info</span>
                </span>
                {/* Preset dropdown */}
                <select
                  onChange={(e) => {
                    const found = COMMON_SUPPLIERS.find(s => s.name === e.target.value);
                    if (found) handleSupplierPreset(found);
                  }}
                  className="text-[11px] bg-white border border-[#E5E7EB] rounded-lg px-2 py-1 text-[#374151] outline-none focus:border-[#2450e6]"
                  defaultValue=""
                >
                  <option value="" disabled>Select Known Supplier...</option>
                  {COMMON_SUPPLIERS.map(s => (
                    <option key={s.name} value={s.name}>{s.name.split(' (')[0]}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#374151] mb-1">Supplier Name *</label>
                <input
                  type="text"
                  value={supplierName}
                  onChange={(e) => setSupplierName(e.target.value)}
                  placeholder="e.g. Sipradi Trading Pvt. Ltd."
                  className="w-full bg-white border border-[#E5E7EB] rounded-xl px-3 py-2 outline-none font-medium text-[#111827] focus:border-[#2450e6] focus:ring-2 focus:ring-[#2450e6]/15"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#374151] mb-1">Supplier PAN / VAT</label>
                  <input
                    type="text"
                    value={supplierPan}
                    onChange={(e) => setSupplierPan(e.target.value)}
                    placeholder="9-digit PAN"
                    className="w-full bg-white border border-[#E5E7EB] rounded-xl px-3 py-2 outline-none font-mono text-[#111827] focus:border-[#2450e6] focus:ring-2 focus:ring-[#2450e6]/15"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#374151] mb-1">Contact Phone</label>
                  <input
                    type="text"
                    value={supplierPhone}
                    onChange={(e) => setSupplierPhone(e.target.value)}
                    placeholder="+977-98..."
                    className="w-full bg-white border border-[#E5E7EB] rounded-xl px-3 py-2 outline-none text-[#111827] focus:border-[#2450e6] focus:ring-2 focus:ring-[#2450e6]/15"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#374151] mb-1">Supplier Address</label>
                <input
                  type="text"
                  value={supplierAddress}
                  onChange={(e) => setSupplierAddress(e.target.value)}
                  placeholder="Kathmandu, Nepal"
                  className="w-full bg-white border border-[#E5E7EB] rounded-xl px-3 py-2 outline-none text-[#111827] focus:border-[#2450e6] focus:ring-2 focus:ring-[#2450e6]/15"
                />
              </div>
            </div>

            {/* PO Particulars */}
            <div className="space-y-3 p-5 bg-white rounded-xl border border-[#E8EBF0]">
              <div className="pb-2.5 border-b border-[#F1F3F7]">
                <span className="font-bold text-[#111827] flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-[#2450e6]" />
                  <span>PO Particulars &amp; Lifecycle</span>
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#374151] mb-1">PO Number</label>
                  <input
                    type="text"
                    value={poNumber}
                    onChange={(e) => setPoNumber(e.target.value)}
                    className="w-full bg-white border border-[#E5E7EB] rounded-xl px-3 py-2 outline-none font-mono font-bold text-[#111827] focus:border-[#2450e6] focus:ring-2 focus:ring-[#2450e6]/15"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#374151] mb-1">Lifecycle Status</label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as PurchaseOrderStatus)}
                    className="w-full bg-white border border-[#E5E7EB] rounded-xl px-3 py-2 outline-none font-semibold text-[#111827] focus:border-[#2450e6] focus:ring-2 focus:ring-[#2450e6]/15"
                  >
                    <option value="Draft">Draft (Preliminary)</option>
                    <option value="Pending">Pending Approval</option>
                    <option value="Ordered">Ordered (Sent to Supplier)</option>
                    <option value="Received">Received (Stock Updated)</option>
                    <option value="Cancelled">Cancelled</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#374151] mb-1">Order Date</label>
                  <input
                    type="date"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="w-full bg-white border border-[#E5E7EB] rounded-xl px-3 py-2 outline-none text-[#111827] focus:border-[#2450e6] focus:ring-2 focus:ring-[#2450e6]/15"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#374151] mb-1">Expected Delivery</label>
                  <input
                    type="date"
                    value={expectedDate}
                    onChange={(e) => setExpectedDate(e.target.value)}
                    className="w-full bg-white border border-[#E5E7EB] rounded-xl px-3 py-2 outline-none text-[#111827] focus:border-[#2450e6] focus:ring-2 focus:ring-[#2450e6]/15"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#374151] mb-1">Payment &amp; Delivery Terms</label>
                <input
                  type="text"
                  value={paymentTerms}
                  onChange={(e) => setPaymentTerms(e.target.value)}
                  placeholder="e.g. Net 30 Days / Cash on Delivery"
                  className="w-full bg-white border border-[#E5E7EB] rounded-xl px-3 py-2 outline-none text-[#111827] focus:border-[#2450e6] focus:ring-2 focus:ring-[#2450e6]/15"
                />
              </div>
            </div>
          </div>

          {/* Quick Add Spare Item Row */}
          <form onSubmit={handleAddItem} className="p-4 bg-white rounded-xl border border-[#E8EBF0] space-y-2.5">
            <span className="font-bold text-[#111827] text-xs flex items-center gap-1.5">
              <Plus className="w-3.5 h-3.5 text-[#2450e6]" />
              <span>Add Spares to Purchase Order</span>
            </span>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
              <div className="sm:col-span-6">
                <select
                  value={selectedPartId}
                  onChange={(e) => handlePartSelect(e.target.value)}
                  className="w-full bg-white border border-[#E5E7EB] rounded-xl px-3 py-2 outline-none font-medium text-[#111827] focus:border-[#2450e6] focus:ring-2 focus:ring-[#2450e6]/15"
                >
                  <option value="">-- Choose Spare Part from Catalog --</option>
                  {(parts || []).map(p => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.partNumber || p.sku}) • Stock: {p.currentStock} {p.unit || 'pcs'}
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-2">
                <input
                  type="number"
                  min="1"
                  value={lineQty}
                  onChange={(e) => setLineQty(parseInt(e.target.value) || 1)}
                  placeholder="Qty"
                  className="w-full bg-white border border-[#E5E7EB] rounded-xl px-3 py-2 outline-none font-mono text-center text-[#111827] focus:border-[#2450e6] focus:ring-2 focus:ring-[#2450e6]/15"
                />
              </div>

              <div className="sm:col-span-2">
                <input
                  type="number"
                  min="0"
                  value={lineUnitCost}
                  onChange={(e) => setLineUnitCost(parseFloat(e.target.value) || 0)}
                  placeholder="Unit Cost (NPR)"
                  className="w-full bg-white border border-[#E5E7EB] rounded-xl px-3 py-2 outline-none font-mono text-right text-[#111827] focus:border-[#2450e6] focus:ring-2 focus:ring-[#2450e6]/15"
                />
              </div>

              <div className="sm:col-span-2">
                <button
                  type="submit"
                  disabled={!selectedPartId}
                  className="w-full h-9 bg-[#2450e6] hover:bg-[#1d42c4] disabled:opacity-50 text-white font-semibold px-3 rounded-xl shadow-xs transition cursor-pointer"
                >
                  Add Item
                </button>
              </div>
            </div>
          </form>

          {/* Items Table */}
          <div className="bg-white border border-[#E8EBF0] rounded-xl overflow-hidden">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#F8F9FB] border-b border-[#ECEEF2] text-[#6B7280] font-semibold text-[11px]">
                  <th className="p-3 w-10 text-center">#</th>
                  <th className="p-3">Part Name</th>
                  <th className="p-3 font-mono">Part No. / SKU</th>
                  <th className="p-3 text-center">Current Stock</th>
                  <th className="p-3 text-center w-20">Ordered Qty</th>
                  <th className="p-3 text-right w-28">Unit Cost (NPR)</th>
                  <th className="p-3 text-right w-24">13% VAT</th>
                  <th className="p-3 text-right w-28">Line Total</th>
                  <th className="p-3 w-12 text-center">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ECEEF2] bg-white">
                {items.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="p-8 text-center text-[#9CA3AF]">
                      No spare parts added to this purchase order yet.
                    </td>
                  </tr>
                ) : (
                  items.map((item, idx) => (
                    <tr key={idx} className="hover:bg-[#F8F9FB]">
                      <td className="p-3 text-center font-mono text-[#9CA3AF]">{idx + 1}</td>
                      <td className="p-3 font-semibold text-[#111827]">{item.partName}</td>
                      <td className="p-3 font-mono text-[#6B7280]">{item.partNumber}</td>
                      <td className="p-3 text-center font-mono">
                        <span className={`px-2 py-0.5 rounded-md text-[10px] font-semibold ${
                          (item.currentStock || 0) <= 2 ? 'bg-[#FEF2F2] text-[#DC2626]' : 'bg-[#F3F4F6] text-[#374151]'
                        }`}>
                          {item.currentStock ?? '—'}
                        </span>
                      </td>
                      <td className="p-2.5 text-center">
                        <input
                          type="number"
                          min="1"
                          value={item.orderedQuantity}
                          onChange={(e) => handleUpdateItemQty(idx, parseInt(e.target.value) || 1)}
                          className="w-16 text-center border border-[#E5E7EB] rounded-lg p-1 font-mono font-bold text-[#111827] focus:border-[#2450e6] outline-none"
                        />
                      </td>
                      <td className="p-2.5 text-right">
                        <input
                          type="number"
                          min="0"
                          value={item.unitCost}
                          onChange={(e) => handleUpdateItemCost(idx, parseFloat(e.target.value) || 0)}
                          className="w-24 text-right border border-[#E5E7EB] rounded-lg p-1 font-mono text-[#111827] focus:border-[#2450e6] outline-none"
                        />
                      </td>
                      <td className="p-3 text-right font-mono text-[#6B7280]">
                        Rs. {(item.vatAmount || 0).toLocaleString()}
                      </td>
                      <td className="p-3 text-right font-mono font-bold text-[#111827]">
                        Rs. {(item.lineTotal || 0).toLocaleString()}
                      </td>
                      <td className="p-3 text-center">
                        <button
                          type="button"
                          onClick={() => handleRemoveItem(idx)}
                          className="text-[#9CA3AF] hover:text-[#DC2626] transition cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Financial Calculation & Notes */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
            <div className="bg-white rounded-xl border border-[#E8EBF0] p-4">
              <label className="block text-xs font-semibold text-[#374151] mb-1.5">Notes &amp; Procurement Instructions</label>
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                rows={3}
                placeholder="Specific instructions for supplier (e.g. delivery bay slot, packaging terms)..."
                className="w-full bg-white border border-[#E5E7EB] rounded-xl p-2.5 outline-none text-[#111827] focus:border-[#2450e6] focus:ring-2 focus:ring-[#2450e6]/15"
              />
            </div>

            <div className="bg-white border border-[#E8EBF0] rounded-xl p-4 space-y-2 font-mono text-xs">
              <div className="flex justify-between text-[#6B7280]">
                <span>Subtotal (Excl. VAT):</span>
                <span className="font-bold text-[#111827]">Rs. {subtotal.toLocaleString()}</span>
              </div>
              <div className="flex justify-between text-[#6B7280]">
                <span>Nepal VAT (13%):</span>
                <span className="text-[#111827]">Rs. {vatTotal.toLocaleString()}</span>
              </div>
              <div className="flex justify-between pt-2.5 border-t border-[#ECEEF2] text-sm font-bold text-[#111827]">
                <span>Grand Total (NPR):</span>
                <span className="text-[#2450e6]">Rs. {totalAmount.toLocaleString()}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-6 py-4 border-t border-[#ECEEF2] bg-white flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2">
            {/* Mark as Received Button (Increases Stock) */}
            {status !== 'Received' && status !== 'Fully Received' && (
              <button
                type="button"
                onClick={handleReceiveClick}
                className="h-9 px-4 bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-semibold rounded-xl flex items-center gap-1.5 shadow-xs transition cursor-pointer"
                title="Mark PO as Received and physically increase stock in Inventory"
              >
                <ArrowDownCircle className="w-4 h-4" />
                <span>Mark Received &amp; Update Stock</span>
              </button>
            )}

            {status === 'Draft' && (
              <button
                type="button"
                onClick={() => handleSave('Ordered')}
                className="h-9 px-4 border border-[#C7D2FE] bg-[#EEF2FF] hover:bg-[#EAE6FF] text-[#2450e6] text-xs font-semibold rounded-xl flex items-center gap-1 transition cursor-pointer"
              >
                <span>Approve &amp; Mark Ordered</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-4 border border-[#E5E7EB] bg-white text-[#374151] rounded-xl text-xs font-semibold hover:bg-[#F8F9FB] transition cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => handleSave()}
              className="h-9 px-5 bg-[#2450e6] hover:bg-[#1d42c4] text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 shadow-xs transition cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Save Purchase Order</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
