import React, { useMemo, useState } from 'react';
import {
  Building2,
  Check,
  Edit3,
  Plus,
  Search,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import { PartSupplier, SparePart } from '../../types';
import { getActiveTenantSubdomain } from '../../services/apiClient';

const SUPPLIER_STORE_PREFIX = 'AUTOCRAFT_PART_SUPPLIERS_V1_';

const DEFAULT_SUPPLIERS: PartSupplier[] = [
  {
    id: 'SUP-001',
    name: 'Laxmi Intercontinental Spares',
    contactPerson: 'Deepak Joshi',
    phone: '+977-9851120045',
    email: 'parts@laxmihyundai.com.np',
    panVatNumber: '300412985',
    address: 'Thapathali Auto Complex',
    city: 'Kathmandu',
    leadTimeDays: 2,
    paymentTerms: 'Net 30 Days',
    notes: 'Authorized Hyundai Genuine OEM parts & lubricants distributor',
    updatedAt: '2026-11-20T09:00:00.000Z',
  },
  {
    id: 'SUP-002',
    name: 'Cimex BYD Nepal Distribution',
    contactPerson: 'Aayush Shrestha',
    phone: '+977-9801998811',
    email: 'spares@cimex.com.np',
    panVatNumber: '605519204',
    address: 'Naxal EV Parts Hub',
    city: 'Kathmandu',
    leadTimeDays: 3,
    paymentTerms: 'Net 15 Days',
    notes: 'BYD EV thermal coolants, HV components & cabin filters',
    updatedAt: '2026-11-22T10:30:00.000Z',
  },
  {
    id: 'SUP-003',
    name: 'Sipradi Autoparts Hub',
    contactPerson: 'Manoj Thapa',
    phone: '+977-9841009988',
    email: 'b2b@sipradi.com.np',
    panVatNumber: '300019284',
    address: 'Naikap Central Warehouse',
    city: 'Kathmandu',
    leadTimeDays: 2,
    paymentTerms: 'Cash / Cheque on Delivery',
    notes: 'Tata Genuine Parts, Mak Lubricants & Exide Batteries',
    updatedAt: '2026-11-24T14:15:00.000Z',
  },
  {
    id: 'SUP-004',
    name: 'Bosch Nepal Authorized Distributors',
    contactPerson: 'Prabin Adhikari',
    phone: '+977-9851044712',
    email: 'orders@boschnepal.com.np',
    panVatNumber: '302198441',
    address: 'Teku Automotive Market',
    city: 'Kathmandu',
    leadTimeDays: 1,
    paymentTerms: 'Net 30 Days',
    notes: 'Brakes, spark plugs, wipers, diagnostic sensors & filters',
    updatedAt: '2026-11-26T11:00:00.000Z',
  },
];

function getStorageKey(): string {
  const slug = (getActiveTenantSubdomain() || 'default').toLowerCase();
  return `${SUPPLIER_STORE_PREFIX}${slug}`;
}

export function loadPartSuppliers(existingParts: SparePart[] = []): PartSupplier[] {
  if (typeof window === 'undefined') return DEFAULT_SUPPLIERS;
  let stored: PartSupplier[] | null = null;
  try {
    const raw = window.localStorage.getItem(getStorageKey());
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        stored = parsed as PartSupplier[];
      }
    }
  } catch {
    stored = null;
  }

  const base = stored ? [...stored] : [...DEFAULT_SUPPLIERS];
  const existingNames = new Set(base.map((s) => s.name.trim().toLowerCase()));

  // Also ensure any existing preferredVendor names already on SpareParts appear in the table so they can be edited!
  existingParts.forEach((part) => {
    const vendorName = (part.preferredVendor || '').trim();
    if (vendorName && !existingNames.has(vendorName.toLowerCase())) {
      existingNames.add(vendorName.toLowerCase());
      base.push({
        id: `SUP-AUTO-${base.length + 1}`,
        name: vendorName,
        contactPerson: 'Sales Desk',
        phone: '+977-01-4000000',
        email: '',
        panVatNumber: '',
        address: 'Nepal Distributor Network',
        city: 'Kathmandu',
        leadTimeDays: part.leadTimeDays || 3,
        paymentTerms: 'Net 15 Days',
        notes: 'Imported automatically from existing spare parts catalog',
        updatedAt: new Date().toISOString(),
      });
    }
  });

  if (!stored) {
    savePartSuppliers(base);
  }
  return base;
}

export function savePartSuppliers(suppliers: PartSupplier[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(getStorageKey(), JSON.stringify(suppliers));
  } catch {
    // Ignore storage quota issues
  }
}

interface SupplierDirectoryTableProps {
  suppliers: PartSupplier[];
  onChangeSuppliers: (next: PartSupplier[]) => void;
  selectedSupplierName?: string;
  onSelectSupplier?: (supplier: PartSupplier) => void;
  compact?: boolean;
  onNotify?: (msg: string) => void;
}

const EMPTY_FORM: Omit<PartSupplier, 'id' | 'updatedAt'> = {
  name: '',
  contactPerson: '',
  phone: '',
  email: '',
  panVatNumber: '',
  address: '',
  city: 'Kathmandu',
  leadTimeDays: 3,
  paymentTerms: 'Net 15 Days',
  notes: '',
};

export const SupplierDirectoryTable: React.FC<SupplierDirectoryTableProps> = ({
  suppliers,
  onChangeSuppliers,
  selectedSupplierName,
  onSelectSupplier,
  compact = false,
  onNotify,
}) => {
  const [search, setSearch] = useState('');
  const [isEditorOpen, setIsEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<Omit<PartSupplier, 'id' | 'updatedAt'>>({ ...EMPTY_FORM });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return suppliers;
    return suppliers.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.contactPerson.toLowerCase().includes(q) ||
        s.phone.toLowerCase().includes(q) ||
        s.panVatNumber.toLowerCase().includes(q) ||
        s.city.toLowerCase().includes(q)
    );
  }, [suppliers, search]);

  const openAddForm = () => {
    setEditingId(null);
    setForm({ ...EMPTY_FORM });
    setIsEditorOpen(true);
  };

  const openEditForm = (supplier: PartSupplier) => {
    setEditingId(supplier.id);
    setForm({
      name: supplier.name,
      contactPerson: supplier.contactPerson,
      phone: supplier.phone,
      email: supplier.email,
      panVatNumber: supplier.panVatNumber,
      address: supplier.address,
      city: supplier.city,
      leadTimeDays: supplier.leadTimeDays,
      paymentTerms: supplier.paymentTerms,
      notes: supplier.notes || '',
    });
    setIsEditorOpen(true);
  };

  const handleSaveSupplier = () => {
    if (!form.name.trim()) return;
    const nowIso = new Date().toISOString();

    if (editingId) {
      const updated = suppliers.map((s) =>
        s.id === editingId
          ? {
              ...s,
              ...form,
              name: form.name.trim(),
              contactPerson: form.contactPerson.trim() || 'Sales Desk',
              phone: form.phone.trim(),
              email: form.email.trim(),
              panVatNumber: form.panVatNumber.trim(),
              address: form.address.trim(),
              city: form.city.trim() || 'Kathmandu',
              leadTimeDays: Math.max(0, Number(form.leadTimeDays) || 1),
              paymentTerms: form.paymentTerms.trim() || 'Net 15 Days',
              notes: form.notes?.trim() || '',
              updatedAt: nowIso,
            }
          : s
      );
      onChangeSuppliers(updated);
      const editedObj = updated.find((s) => s.id === editingId);
      if (editedObj && onSelectSupplier && selectedSupplierName === suppliers.find((x) => x.id === editingId)?.name) {
        onSelectSupplier(editedObj);
      }
      onNotify?.(`Updated supplier "${form.name.trim()}" details.`);
    } else {
      const created: PartSupplier = {
        id: `SUP-${Date.now().toString().slice(-5)}`,
        name: form.name.trim(),
        contactPerson: form.contactPerson.trim() || 'Sales Desk',
        phone: form.phone.trim(),
        email: form.email.trim(),
        panVatNumber: form.panVatNumber.trim(),
        address: form.address.trim(),
        city: form.city.trim() || 'Kathmandu',
        leadTimeDays: Math.max(0, Number(form.leadTimeDays) || 1),
        paymentTerms: form.paymentTerms.trim() || 'Net 15 Days',
        notes: form.notes?.trim() || '',
        updatedAt: nowIso,
      };
      onChangeSuppliers([created, ...suppliers]);
      if (onSelectSupplier) {
        onSelectSupplier(created);
      }
      onNotify?.(`Added new supplier "${created.name}" to Spare Parts Master.`);
    }

    setIsEditorOpen(false);
    setEditingId(null);
    setForm({ ...EMPTY_FORM });
  };

  const handleDeleteSupplier = (supplier: PartSupplier) => {
    const next = suppliers.filter((s) => s.id !== supplier.id);
    onChangeSuppliers(next);
    onNotify?.(`Removed supplier "${supplier.name}".`);
  };

  return (
    <div
      className={`rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] overflow-hidden ${
        compact ? '' : 'bg-white'
      }`}
    >
      {/* Table Header & Add New Supplier Trigger */}
      <div className="px-3.5 sm:px-4 py-3 bg-[#F8FAFC] border-b border-[#E2E8F0] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <Truck className="w-4 h-4 text-[#0284C7] shrink-0" />
          <div className="min-w-0">
            <h4 className="text-xs font-bold text-[#0F172A] truncate">
              Supplier Information Table ({suppliers.length})
            </h4>
            <p className="text-[11px] text-[#64748B] truncate">
              Add new suppliers or edit existing vendor contact, PAN/VAT &amp; lead times
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative flex-1 sm:w-44">
            <Search className="w-3.5 h-3.5 text-[#94A3B8] absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search supplier..."
              className="w-full pl-8 pr-2.5 py-1.5 rounded-lg border border-[#CBD5E1] bg-white text-[11px] outline-none focus:ring-2 focus:ring-[#2450e6]/30"
            />
          </div>
          <button
            type="button"
            onClick={openAddForm}
            className="min-h-[34px] inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#2450e6] hover:bg-[#1735a3] text-white text-[11px] font-semibold whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5 text-[#0EA5E9]" />
            <span>Add Supplier</span>
          </button>
        </div>
      </div>

      {/* Inline Add / Edit Supplier Form (Uses div + button type="button" so it safely nests inside Part Master <form>!) */}
      {isEditorOpen && (
        <div className="p-3.5 sm:p-4 bg-sky-50/70 border-b border-sky-200 space-y-3 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-bold text-[#2450e6] flex items-center gap-1.5">
              <Building2 className="w-3.5 h-3.5 text-[#0284C7]" />
              <span>{editingId ? 'Edit Existing Supplier Details' : 'Register New Parts Supplier'}</span>
            </span>
            <button
              type="button"
              onClick={() => {
                setIsEditorOpen(false);
                setEditingId(null);
              }}
              className="p-1 text-[#64748B] hover:text-[#0F172A] rounded"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div>
              <label className="block text-[11px] font-semibold text-[#0F172A] mb-1">
                Supplier / Company Name *
              </label>
              <input
                type="text"
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                placeholder="e.g. Laxmi Intercontinental Spares"
                className="w-full px-2.5 py-1.5 rounded-lg border border-[#CBD5E1] bg-white text-xs"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#0F172A] mb-1">
                Contact Person
              </label>
              <input
                type="text"
                value={form.contactPerson}
                onChange={(e) => setForm((f) => ({ ...f, contactPerson: e.target.value }))}
                placeholder="e.g. Deepak Joshi"
                className="w-full px-2.5 py-1.5 rounded-lg border border-[#CBD5E1] bg-white text-xs"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#0F172A] mb-1">
                Phone / Mobile
              </label>
              <input
                type="tel"
                value={form.phone}
                onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
                placeholder="+977-98XXXXXXXX"
                className="w-full px-2.5 py-1.5 rounded-lg border border-[#CBD5E1] bg-white text-xs font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
            <div>
              <label className="block text-[11px] font-semibold text-[#0F172A] mb-1">
                Email Address
              </label>
              <input
                type="email"
                value={form.email}
                onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                placeholder="orders@supplier.com.np"
                className="w-full px-2.5 py-1.5 rounded-lg border border-[#CBD5E1] bg-white text-xs"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#0F172A] mb-1">
                PAN / VAT Number
              </label>
              <input
                type="text"
                value={form.panVatNumber}
                onChange={(e) => setForm((f) => ({ ...f, panVatNumber: e.target.value }))}
                placeholder="9-digit Nepal PAN"
                className="w-full px-2.5 py-1.5 rounded-lg border border-[#CBD5E1] bg-white text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#0F172A] mb-1">
                City / Address
              </label>
              <input
                type="text"
                value={form.address}
                onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))}
                placeholder="Teku, Kathmandu"
                className="w-full px-2.5 py-1.5 rounded-lg border border-[#CBD5E1] bg-white text-xs"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-semibold text-[#0F172A] mb-1">
                  Lead (Days)
                </label>
                <input
                  type="number"
                  min={0}
                  value={form.leadTimeDays}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, leadTimeDays: parseInt(e.target.value, 10) || 0 }))
                  }
                  className="w-full px-2 py-1.5 rounded-lg border border-[#CBD5E1] bg-white text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#0F172A] mb-1">
                  Terms
                </label>
                <input
                  type="text"
                  value={form.paymentTerms}
                  onChange={(e) => setForm((f) => ({ ...f, paymentTerms: e.target.value }))}
                  placeholder="Net 30"
                  className="w-full px-2 py-1.5 rounded-lg border border-[#CBD5E1] bg-white text-xs"
                />
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                setIsEditorOpen(false);
                setEditingId(null);
              }}
              className="px-3 py-1.5 rounded-lg border border-[#CBD5E1] bg-white text-[11px] font-semibold text-[#475569]"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSaveSupplier}
              disabled={!form.name.trim()}
              className="px-3.5 py-1.5 rounded-lg bg-[#2450e6] hover:bg-[#1d42c4] text-white text-[11px] font-semibold disabled:opacity-50"
            >
              {editingId ? 'Update Supplier' : 'Save New Supplier'}
            </button>
          </div>
        </div>
      )}

      {/* Responsive Supplier Table */}
      <div className={`overflow-x-auto bg-white ${compact ? 'max-h-56 overflow-y-auto' : ''}`}>
        <table className="w-full text-left border-collapse min-w-[640px]">
          <thead>
            <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[10px] font-semibold uppercase tracking-wider text-[#64748B]">
              <th className="py-2.5 px-3">Supplier &amp; Address</th>
              <th className="py-2.5 px-3">Contact Person</th>
              <th className="py-2.5 px-3">Phone &amp; Email</th>
              <th className="py-2.5 px-3">PAN / VAT</th>
              <th className="py-2.5 px-3">Lead / Terms</th>
              <th className="py-2.5 px-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E2E8F0] text-xs">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-6 text-center text-[#64748B]">
                  No suppliers match your search. Click &ldquo;Add Supplier&rdquo; to register one.
                </td>
              </tr>
            ) : (
              filtered.map((sup) => {
                const isSelected =
                  Boolean(selectedSupplierName) &&
                  selectedSupplierName!.trim().toLowerCase() === sup.name.trim().toLowerCase();
                return (
                  <tr
                    key={sup.id}
                    className={isSelected ? 'bg-sky-50/70' : 'hover:bg-[#F8FAFC]'}
                  >
                    <td className="py-2.5 px-3">
                      <p className="font-bold text-[#0F172A]">{sup.name}</p>
                      <p className="text-[10px] text-[#64748B]">
                        {[sup.address, sup.city].filter(Boolean).join(', ') || 'Nepal'}
                      </p>
                    </td>
                    <td className="py-2.5 px-3 text-[#0F172A] font-medium whitespace-nowrap">
                      {sup.contactPerson || '—'}
                    </td>
                    <td className="py-2.5 px-3">
                      <p className="font-mono text-[11px] text-[#0F172A]">{sup.phone || '—'}</p>
                      {sup.email && (
                        <p className="text-[10px] text-[#64748B] truncate max-w-[160px]">
                          {sup.email}
                        </p>
                      )}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-[11px] text-[#2450e6] whitespace-nowrap">
                      {sup.panVatNumber || '—'}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <span className="font-mono font-semibold text-[#0F172A]">
                        {sup.leadTimeDays}d
                      </span>
                      <span className="block text-[10px] text-[#64748B]">{sup.paymentTerms}</span>
                    </td>
                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        {onSelectSupplier && (
                          <button
                            type="button"
                            onClick={() => onSelectSupplier(sup)}
                            className={`px-2 py-1 rounded text-[11px] font-semibold inline-flex items-center gap-1 ${
                              isSelected
                                ? 'bg-[#16A34A] text-white'
                                : 'bg-sky-50 hover:bg-sky-100 text-[#0284C7] border border-sky-200'
                            }`}
                          >
                            {isSelected && <Check className="w-3 h-3" />}
                            <span>{isSelected ? 'Selected' : 'Use'}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openEditForm(sup)}
                          className="p-1.5 rounded border border-[#E2E8F0] hover:bg-[#F1F5F9] text-[#2450e6]"
                          title="Edit Supplier Details"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        {!compact && (
                          <button
                            type="button"
                            onClick={() => handleDeleteSupplier(sup)}
                            className="p-1.5 rounded border border-[#E2E8F0] hover:bg-red-50 text-[#DC2626]"
                            title="Delete Supplier"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
