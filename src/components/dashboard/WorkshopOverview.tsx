import React, { useMemo, useState } from 'react';
import {
  Wrench,
  CheckCircle2,
  AlertTriangle,
  TrendingUp,
  ShieldCheck,
  Car,
  Calendar,
  QrCode,
  Plus,
  ArrowRight,
  Package,
  Receipt,
  Zap,
  X,
  BookOpen,
  CreditCard,
  ShoppingBag,
  Landmark,
  FileSpreadsheet,
  Settings,
  ClipboardList,
  Ban,
} from 'lucide-react';
import {
  JobCard,
  Appointment,
  SparePart,
  Invoice,
  Technician,
  WorkshopProfile,
  WarrantyClaim,
  BayArea,
} from '../../types';
import { round2 } from '../../utils/accountingEngine';
import { useEscapeKey } from '../../hooks/useKeyboardShortcuts';

interface WorkshopOverviewProps {
  jobCards: JobCard[];
  appointments: Appointment[];
  parts: SparePart[];
  invoices: Invoice[];
  technicians: Technician[];
  warrantyClaims: WarrantyClaim[];
  bays?: BayArea[];
  profile: WorkshopProfile;
  isIrdMode?: boolean;
  onNavigateTab: (tab: any) => void;
  onNavigateSubTab?: (tab: any, subTab?: string) => void;
  onSelectJobCard: (jc: JobCard) => void;
  onNewIntake: () => void;
}

const DEFAULT_BAYS: BayArea[] = [
  { id: 'BAY-01', bayNumber: 'Bay 1', name: 'Bay 1 (Mechanical Lift)', type: '2-Post Electro-Hydraulic Lift', status: 'Available' },
  { id: 'BAY-02', bayNumber: 'Bay 2', name: 'Bay 2 (Express Service)', type: 'Scissor Express Lift', status: 'Available' },
  { id: 'BAY-03', bayNumber: 'Bay 3', name: 'Bay 3 (3D Wheel Alignment)', type: '3D Wheel Alignment Bay', status: 'Available' },
  { id: 'BAY-04', bayNumber: 'Bay 4', name: 'Bay 4 (Diagnostics)', type: 'Diagnostics & Electrical', status: 'Available' },
  { id: 'BAY-05', bayNumber: 'Bay 5', name: 'Bay 5 (Body & Paint)', type: 'Paint Booth & Oven', status: 'Available' },
  { id: 'BAY-06', bayNumber: 'Bay 6', name: 'Bay 6 (Wash & Detailing)', type: 'Washing & Detailing Bay', status: 'Available' },
];

export const WorkshopOverview: React.FC<WorkshopOverviewProps> = ({
  jobCards = [],
  appointments = [],
  parts = [],
  invoices = [],
  warrantyClaims = [],
  bays = [],
  profile,
  isIrdMode = true,
  onNavigateTab,
  onNavigateSubTab,
  onSelectJobCard,
  onNewIntake,
}) => {
  const [isShortcutsOpen, setIsShortcutsOpen] = useState(false);
  useEscapeKey(isShortcutsOpen, () => setIsShortcutsOpen(false));

  const safeJobCards = Array.isArray(jobCards) ? jobCards.filter(Boolean) : [];
  const safeAppointments = Array.isArray(appointments) ? appointments.filter(Boolean) : [];
  const safeParts = Array.isArray(parts) ? parts.filter(Boolean) : [];
  const safeInvoices = Array.isArray(invoices) ? invoices.filter(Boolean) : [];
  const safeWarrantyClaims = Array.isArray(warrantyClaims) ? warrantyClaims.filter(Boolean) : [];
  const liveBays = Array.isArray(bays) && bays.length > 0 ? bays.filter(Boolean) : DEFAULT_BAYS;

  const navigateTarget = (tab: string, subTab?: string) => {
    setIsShortcutsOpen(false);
    if (onNavigateSubTab) {
      onNavigateSubTab(tab, subTab);
    } else {
      onNavigateTab(tab);
    }
  };

  const {
    activeJobCards,
    deliveredCards,
    lowStockParts,
    pendingWarranty,
    collectedRevenue,
    totalVat13Collected,
    bayViews,
    occupiedCount,
    maintenanceCount,
    availableCount,
  } = useMemo(() => {
    const active: JobCard[] = [];
    const delivered: JobCard[] = [];

    for (const j of safeJobCards) {
      if (!j) continue;
      if (j.status === 'Delivered') {
        delivered.push(j);
      } else {
        active.push(j);
      }
    }

    const findOccupyingJobCard = (bay: BayArea): JobCard | undefined => {
      const bayNameLower = (bay.name || '').trim().toLowerCase();
      const bayNumLower = (bay.bayNumber || '').trim().toLowerCase();
      return active.find((jc) => {
        if (jc.status === 'Ready for Billing' || jc.status === 'Delivered') return false;
        if (bay.currentJobCardId && jc.id === bay.currentJobCardId) return true;
        const jcBayLower = (jc.bayNumber || '').trim().toLowerCase();
        if (!jcBayLower) return false;
        return (
          jcBayLower === bayNameLower ||
          jcBayLower === bayNumLower ||
          (bayNameLower.length > 0 && jcBayLower.includes(bayNameLower)) ||
          (bayNumLower.length > 0 &&
            new RegExp(`^${bayNumLower.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\b|\\s|\\()`, 'i').test(jcBayLower))
        );
      });
    };

    let occ = 0;
    let maint = 0;
    let avail = 0;

    const views = liveBays.map((bay) => {
      const isMaintenance = bay.status === 'Maintenance';
      const occupyingJc = isMaintenance ? undefined : findOccupyingJobCard(bay);
      const isOccupied = !isMaintenance && (Boolean(occupyingJc) || bay.status === 'Occupied');

      if (isMaintenance) maint += 1;
      else if (isOccupied) occ += 1;
      else avail += 1;

      return {
        bay,
        isMaintenance,
        isOccupied,
        occupyingJc,
      };
    });

    const lowStock = safeParts.filter((p) => p && p.currentStock <= p.minReorderLevel);
    const pendingW = safeWarrantyClaims.filter(
      (w) => w && (w.status === 'Submitted to OEM' || w.status === 'OEM Inspection / Under Review')
    );

    let collected = 0;
    let vat13 = 0;
    for (const inv of safeInvoices) {
      collected = round2(collected + (inv.paidAmount ?? 0));
      vat13 = round2(vat13 + (inv.vatAmount ?? 0));
    }

    return {
      activeJobCards: active,
      deliveredCards: delivered,
      lowStockParts: lowStock,
      pendingWarranty: pendingW,
      collectedRevenue: collected,
      totalVat13Collected: vat13,
      bayViews: views,
      occupiedCount: occ,
      maintenanceCount: maint,
      availableCount: avail,
    };
  }, [safeJobCards, safeParts, safeWarrantyClaims, safeInvoices, liveBays]);

  const shortcutItems = [
    {
      title: 'New Vehicle Intake',
      subtitle: 'Open a new job card & assign an available bay',
      icon: Car,
      accent: 'bg-[#EEF2FF] text-[#2450e6]',
      onClick: () => {
        setIsShortcutsOpen(false);
        onNewIntake();
      },
    },
    {
      title: isIrdMode ? 'IRD Tax Invoices' : 'Manual Invoice Register',
      subtitle: isIrdMode
        ? 'Generate CBMS-synced Nepal 13% VAT tax bills'
        : 'Record manual / physical customer bills & receipts',
      icon: Receipt,
      accent: 'bg-emerald-50 text-[#16A34A]',
      onClick: () => navigateTarget(isIrdMode ? 'billing' : 'sales_billing', isIrdMode ? 'invoices' : 'invoices'),
    },
    {
      title: 'Cashier Day Book',
      subtitle: 'Daily cash/bank collections, vouchers & day close',
      icon: BookOpen,
      accent: 'bg-sky-50 text-[#0284C7]',
      onClick: () => navigateTarget('accounting', 'cashier_daybook'),
    },
    {
      title: 'Customer Payments & Advances',
      subtitle: 'Receive customer settlements & allocate invoices',
      icon: CreditCard,
      accent: 'bg-violet-50 text-violet-700',
      onClick: () => navigateTarget('sales_billing', 'payments'),
    },
    {
      title: 'Spare Parts Master',
      subtitle: 'Check live stock levels, reorder alerts & OTC issue',
      icon: Package,
      accent: 'bg-amber-50 text-[#D97706]',
      onClick: () => navigateTarget('inventory', 'master'),
    },
    {
      title: 'Purchase Bills & Expenses',
      subtitle: 'Record supplier bills, POs & workshop expenses',
      icon: ShoppingBag,
      accent: 'bg-indigo-50 text-indigo-700',
      onClick: () => navigateTarget('purchase', 'bills'),
    },
    {
      title: 'Cash & Bank Accounts',
      subtitle: 'Manage custom cash boxes, bank accounts & balances',
      icon: Landmark,
      accent: 'bg-teal-50 text-teal-700',
      onClick: () => navigateTarget('accounting', 'accounts'),
    },
    {
      title: 'Trial Balance & P&L',
      subtitle: 'View live General Ledger, Trial Balance & statements',
      icon: FileSpreadsheet,
      accent: 'bg-slate-100 text-slate-700',
      onClick: () => navigateTarget('accounting', 'trial_balance'),
    },
    {
      title: 'Workshop Bays & Lifts',
      subtitle: 'Toggle bay availability or mark bays under maintenance',
      icon: Settings,
      accent: 'bg-rose-50 text-rose-700',
      onClick: () => navigateTarget('admin_settings', 'bays'),
    },
    {
      title: 'Job Card Kanban Board',
      subtitle: 'Track live bay workflow & technician assignments',
      icon: ClipboardList,
      accent: 'bg-blue-50 text-blue-700',
      onClick: () => navigateTarget('jobcards', 'kanban'),
    },
  ];

  return (
    <div className="space-y-4">
      {/* Compact Sub-Tab Header Row with Quick Shortcuts & Actions */}
      <div className="bg-[#FFFFFF] px-4 py-3 rounded-xl border border-[#E2E8F0] flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <h2 className="text-base font-bold text-[#0F172A] tracking-tight">
            {profile.name}
          </h2>
          <span className="text-[#CBD5E1]">·</span>
          <span className="text-xs text-[#64748B]">
            FY <span className="font-mono tabular-nums font-semibold text-[#0F172A]">{profile.fiscalYear}</span>
          </span>
          <span className="hidden sm:inline text-[#CBD5E1]">·</span>
          <span className="hidden sm:inline text-xs text-[#64748B]">
            PAN <span className="font-mono tabular-nums font-semibold text-[#0F172A]">{profile.panVatNumber}</span>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setIsShortcutsOpen(true)}
            className="px-3.5 py-2 bg-[#EEF2FF] hover:bg-[#E0E7FF] text-[#2450e6] border border-[#C7D2FE] rounded-lg text-xs font-semibold transition inline-flex items-center space-x-1.5 cursor-pointer"
          >
            <Zap className="w-3.5 h-3.5" />
            <span>Quick Shortcuts</span>
          </button>
          <button
            type="button"
            onClick={() => navigateTarget(isIrdMode ? 'billing' : 'sales_billing', 'invoices')}
            className="px-3 py-2 bg-[#FFFFFF] hover:bg-[#F8FAFC] text-[#334155] border border-[#CBD5E1] rounded-lg text-xs font-medium transition inline-flex items-center space-x-1.5 cursor-pointer"
          >
            <Receipt className="w-3.5 h-3.5 text-[#2450e6]" />
            <span>{isIrdMode ? 'Billing Register' : 'Sales & Bills'}</span>
          </button>
          <button
            type="button"
            onClick={onNewIntake}
            className="px-3.5 py-2 bg-[#2450e6] hover:bg-[#1d42c4] text-white rounded-lg text-xs font-semibold transition inline-flex items-center space-x-1.5 whitespace-nowrap cursor-pointer shadow-xs"
          >
            <Plus className="w-4 h-4" />
            <span>New Vehicle Intake</span>
          </button>
        </div>
      </div>

      {/* 4-Column Tabular ERP KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => onNavigateTab('jobcards')}
          className="text-left bg-[#FFFFFF] p-4 rounded-xl border border-[#E2E8F0] hover:border-[#2450e6]/50 transition cursor-pointer group"
        >
          <div className="flex justify-between items-start">
            <span className="text-[11px] font-semibold text-[#64748B] uppercase tracking-wider">
              Vehicles in Workshop
            </span>
            <div className="w-8 h-8 rounded-lg bg-[#EEF2FF] text-[#2450e6] flex items-center justify-center">
              <Car className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-bold text-[#0F172A] font-mono tabular-nums mt-2">
            {activeJobCards.length}
          </div>
          <div className="text-[11px] text-[#64748B] mt-1.5 flex items-center justify-between">
            <span className="inline-flex items-center space-x-1">
              <CheckCircle2 className="w-3.5 h-3.5 text-[#16A34A]" />
              <span>{deliveredCards.length} delivered</span>
            </span>
            <ArrowRight className="w-3.5 h-3.5 text-[#94A3B8] group-hover:text-[#2450e6] transition" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => navigateTarget(isIrdMode ? 'billing' : 'sales_billing', 'payments')}
          className="text-left bg-[#FFFFFF] p-4 rounded-xl border border-[#E2E8F0] hover:border-[#16A34A]/50 transition cursor-pointer group"
        >
          <div className="flex justify-between items-start">
            <span className="text-[11px] font-semibold text-[#64748B] uppercase tracking-wider">
              Payments Collected
            </span>
            <div className="w-8 h-8 rounded-lg bg-emerald-50 text-[#16A34A] flex items-center justify-center">
              <QrCode className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-bold text-[#0F172A] font-mono tabular-nums mt-2">
            Rs. {collectedRevenue.toLocaleString()}
          </div>
          <div className="text-[11px] text-[#64748B] mt-1.5 flex items-center justify-between">
            <span className="text-[#16A34A] font-medium">Fonepay · NepalPay · eSewa</span>
            <ArrowRight className="w-3.5 h-3.5 text-[#94A3B8] group-hover:text-[#16A34A] transition" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('accounting')}
          className="text-left bg-[#FFFFFF] p-4 rounded-xl border border-[#E2E8F0] hover:border-[#2450e6]/50 transition cursor-pointer group"
        >
          <div className="flex justify-between items-start">
            <span className="text-[11px] font-semibold text-[#64748B] uppercase tracking-wider">
              Nepal 13% VAT Output
            </span>
            <div className="w-8 h-8 rounded-lg bg-[#EEF2FF] text-[#2450e6] flex items-center justify-center">
              <TrendingUp className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-bold text-[#2450e6] font-mono tabular-nums mt-2">
            Rs. {totalVat13Collected.toLocaleString()}
          </div>
          <div className="text-[11px] text-[#64748B] mt-1.5 flex items-center justify-between">
            <span>IRD filing due 25th of month</span>
            <ArrowRight className="w-3.5 h-3.5 text-[#94A3B8] group-hover:text-[#2450e6] transition" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('inventory')}
          className="text-left bg-[#FFFFFF] p-4 rounded-xl border border-[#E2E8F0] hover:border-[#F59E0B]/60 transition cursor-pointer group"
        >
          <div className="flex justify-between items-start">
            <span className="text-[11px] font-semibold text-[#64748B] uppercase tracking-wider">
              Low Stock Alerts
            </span>
            <div className="w-8 h-8 rounded-lg bg-amber-50 text-[#D97706] flex items-center justify-center">
              <AlertTriangle className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-bold text-[#D97706] font-mono tabular-nums mt-2">
            {lowStockParts.length} SKUs
          </div>
          <div className="text-[11px] text-[#64748B] mt-1.5 flex items-center justify-between">
            <span>Below minimum reorder level</span>
            <ArrowRight className="w-3.5 h-3.5 text-[#94A3B8] group-hover:text-[#D97706] transition" />
          </div>
        </button>
      </div>

      {/* Main Operations Split: Live Bay Allocation + Appointments & Warranty */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Left 2 Columns: Live Workshop Bay Allocation */}
        <div className="lg:col-span-2 bg-[#FFFFFF] rounded-xl border border-[#E2E8F0] p-5 space-y-4">
          <div className="flex flex-wrap justify-between items-center gap-2 border-b border-[#E2E8F0] pb-3.5">
            <div className="flex items-center space-x-2">
              <Wrench className="w-4 h-4 text-[#2450e6]" />
              <h3 className="text-sm font-semibold text-[#0F172A]">
                Live Workshop Bay Allocation
              </h3>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono tabular-nums">
              <span className="font-semibold text-[#2450e6]">{occupiedCount} Occupied</span>
              <span className="text-[#CBD5E1]">·</span>
              <span className="font-semibold text-[#16A34A]">{availableCount} Available</span>
              {maintenanceCount > 0 && (
                <>
                  <span className="text-[#CBD5E1]">·</span>
                  <span className="font-semibold text-rose-600">{maintenanceCount} Maintenance</span>
                </>
              )}
              <button
                type="button"
                onClick={() => navigateTarget('admin_settings', 'bays')}
                className="ml-1 px-2 py-0.5 text-[10px] font-sans font-semibold text-[#475569] hover:text-[#2450e6] bg-[#F8FAFC] border border-[#E2E8F0] rounded cursor-pointer transition"
              >
                Manage Bays
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
            {bayViews.map(({ bay, isMaintenance, isOccupied, occupyingJc }) => {
              return (
                <div
                  key={bay.id}
                  onClick={() => {
                    if (!isMaintenance && occupyingJc) {
                      onSelectJobCard(occupyingJc);
                    }
                  }}
                  className={`p-3.5 rounded-lg border transition-colors ${
                    isMaintenance
                      ? 'border-rose-200 bg-rose-50/70 opacity-90 cursor-not-allowed'
                      : isOccupied
                      ? 'border-[#C7D2FE] bg-[#F8FAFF] cursor-pointer hover:border-[#2450e6]'
                      : 'border-[#E2E8F0] bg-[#F8FAFC]'
                  }`}
                >
                  <div className="flex justify-between items-center gap-1 mb-1">
                    <span className="text-xs font-semibold text-[#0F172A] truncate">{bay.bayNumber || bay.name}</span>
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-semibold tracking-wide shrink-0 ${
                        isMaintenance
                          ? 'bg-rose-600 text-white'
                          : isOccupied
                          ? 'bg-[#2450e6] text-white'
                          : 'bg-emerald-100 text-emerald-800'
                      }`}
                    >
                      {isMaintenance ? 'MAINTENANCE' : isOccupied ? 'OCCUPIED' : 'VACANT'}
                    </span>
                  </div>

                  <span className="text-[11px] text-[#64748B] block mb-2.5 truncate" title={`${bay.name} — ${bay.type}`}>
                    {bay.type || bay.name}
                  </span>

                  {isMaintenance ? (
                    <div className="pt-2 border-t border-rose-200 text-[11px] text-rose-700 font-medium flex items-center space-x-1.5">
                      <Ban className="w-3.5 h-3.5 shrink-0" />
                      <span>Unavailable — under maintenance</span>
                    </div>
                  ) : isOccupied && occupyingJc ? (
                    <div className="space-y-1 pt-2 border-t border-[#E0E7FF]">
                      <div className="font-mono text-xs font-semibold text-[#0F172A] truncate">
                        {occupyingJc.vehicle.registrationNumber}
                      </div>
                      <div className="text-[11px] text-[#475569] truncate">
                        {occupyingJc.vehicle.brand} {occupyingJc.vehicle.model}
                      </div>
                      <div className="text-[11px] text-[#2450e6] font-medium truncate">
                        {occupyingJc.assignedTechnicianName || 'Workshop Tech'}
                      </div>
                    </div>
                  ) : isOccupied ? (
                    <div className="pt-2 border-t border-[#E0E7FF] text-[11px] text-[#2450e6] font-medium">
                      {bay.currentVehicleReg ? `Occupied by ${bay.currentVehicleReg}` : 'Marked Occupied'}
                    </div>
                  ) : (
                    <div className="pt-2 border-t border-[#E2E8F0] text-[11px] text-[#16A34A] font-medium">
                      Available for vehicle intake
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Right 1 Column: Appointments & OEM Warranty Queue */}
        <div className="bg-[#FFFFFF] rounded-xl border border-[#E2E8F0] p-5 flex flex-col justify-between space-y-4">
          <div className="space-y-4">
            <div className="flex justify-between items-center border-b border-[#E2E8F0] pb-3.5">
              <h3 className="text-sm font-semibold text-[#0F172A] flex items-center space-x-2">
                <Calendar className="w-4 h-4 text-[#2450e6]" />
                <span>Upcoming Appointments</span>
              </h3>
              <span className="text-xs font-mono tabular-nums font-semibold text-[#64748B]">
                {safeAppointments.length} scheduled
              </span>
            </div>

            <div className="space-y-2.5 overflow-y-auto max-h-[290px]">
              {safeAppointments.length === 0 ? (
                <div className="p-4 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] text-xs text-[#64748B]">
                  No appointments scheduled today.
                </div>
              ) : (
                safeAppointments.slice(0, 4).map((apt) => (
                  <div
                    key={apt.id}
                    className="p-3 bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg space-y-1 text-xs"
                  >
                    <div className="flex justify-between items-center">
                      <span className="font-mono font-semibold text-[#2450e6]">{apt.vehicleReg}</span>
                      <span className="text-[11px] text-[#64748B] font-mono tabular-nums">
                        {apt.scheduledDate
                          ? new Date(apt.scheduledDate).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            })
                          : 'Scheduled'}
                      </span>
                    </div>
                    <div className="font-semibold text-[#0F172A]">
                      {apt.customerName} <span className="font-normal text-[#64748B]">({apt.customerPhone})</span>
                    </div>
                    <div className="text-[11px] text-[#64748B]">{apt.serviceType}</div>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="pt-3 border-t border-[#E2E8F0]">
            <button
              type="button"
              onClick={() => onNavigateTab('warranty')}
              className="w-full flex justify-between items-center px-3.5 py-2.5 bg-[#EEF2FF] hover:bg-[#E0E7FF] border border-[#C7D2FE] rounded-lg text-xs font-semibold text-[#2450e6] cursor-pointer transition"
            >
              <div className="flex items-center space-x-2">
                <ShieldCheck className="w-4 h-4 text-[#2450e6]" />
                <span>Pending OEM Warranty Claims</span>
              </div>
              <span className="font-mono tabular-nums font-bold">{pendingWarranty.length}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Quick Shortcuts Modal Box */}
      {isShortcutsOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4"
          onClick={() => setIsShortcutsOpen(false)}
        >
          <div
            className="bg-[#FFFFFF] rounded-2xl border border-[#E2E8F0] shadow-2xl w-full max-w-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-[#E2E8F0] flex items-center justify-between bg-[#F8FAFC]">
              <div className="flex items-center space-x-2.5">
                <div className="w-8 h-8 rounded-lg bg-[#2450e6] text-white flex items-center justify-center">
                  <Zap className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-[#0F172A]">Workshop Quick Shortcuts</h3>
                  <p className="text-[11px] text-[#64748B]">Jump directly to the most used workflows</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsShortcutsOpen(false)}
                className="p-1.5 rounded-lg text-[#64748B] hover:text-[#0F172A] hover:bg-[#E2E8F0]/60 transition cursor-pointer"
                aria-label="Close shortcuts"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-[70vh] overflow-y-auto">
              {shortcutItems.map((item) => {
                const IconComp = item.icon;
                return (
                  <button
                    key={item.title}
                    type="button"
                    onClick={item.onClick}
                    className="flex items-start space-x-3 p-3 rounded-xl border border-[#E2E8F0] bg-white hover:border-[#2450e6] hover:bg-[#F8FAFF] text-left transition group cursor-pointer"
                  >
                    <div className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${item.accent}`}>
                      <IconComp className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-xs font-bold text-[#0F172A] group-hover:text-[#2450e6] truncate">
                          {item.title}
                        </span>
                        <ArrowRight className="w-3.5 h-3.5 text-[#94A3B8] group-hover:text-[#2450e6] shrink-0 transition" />
                      </div>
                      <p className="text-[11px] text-[#64748B] leading-snug mt-0.5 line-clamp-2">
                        {item.subtitle}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
