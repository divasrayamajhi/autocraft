import React, { useMemo } from 'react';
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
  Receipt
} from 'lucide-react';
import {
  JobCard,
  Appointment,
  SparePart,
  Invoice,
  Technician,
  WorkshopProfile,
  WarrantyClaim
} from '../../types';
import { round2 } from '../../utils/accountingEngine';

interface WorkshopOverviewProps {
  jobCards: JobCard[];
  appointments: Appointment[];
  parts: SparePart[];
  invoices: Invoice[];
  technicians: Technician[];
  warrantyClaims: WarrantyClaim[];
  profile: WorkshopProfile;
  onNavigateTab: (tab: any) => void;
  onSelectJobCard: (jc: JobCard) => void;
  onNewIntake: () => void;
}

export const WorkshopOverview: React.FC<WorkshopOverviewProps> = ({
  jobCards = [],
  appointments = [],
  parts = [],
  invoices = [],
  warrantyClaims = [],
  profile,
  onNavigateTab,
  onSelectJobCard,
  onNewIntake
}) => {
  const safeJobCards = Array.isArray(jobCards) ? jobCards.filter(Boolean) : [];
  const safeAppointments = Array.isArray(appointments) ? appointments.filter(Boolean) : [];
  const safeParts = Array.isArray(parts) ? parts.filter(Boolean) : [];
  const safeInvoices = Array.isArray(invoices) ? invoices.filter(Boolean) : [];
  const safeWarrantyClaims = Array.isArray(warrantyClaims) ? warrantyClaims.filter(Boolean) : [];

  const {
    activeJobCards,
    deliveredCards,
    lowStockParts,
    pendingWarranty,
    collectedRevenue,
    totalVat13Collected,
    bayOccupantMap,
  } = useMemo(() => {
    const active: JobCard[] = [];
    const delivered: JobCard[] = [];
    const bMap = new Map<number, JobCard>();

    for (const j of safeJobCards) {
      if (!j) continue;
      if (j.status === 'Delivered') {
        delivered.push(j);
      } else {
        active.push(j);
        const match = (j.bayNumber || '').match(/bay\s*(\d+)/i);
        if (match) {
          const idx = Number(match[1]);
          if (!bMap.has(idx)) bMap.set(idx, j);
        }
      }
    }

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
      bayOccupantMap: bMap,
    };
  }, [safeJobCards, safeParts, safeWarrantyClaims, safeInvoices]);

  const BAYS = [
    { bay: 'Bay 1 (Mechanical Lift)', type: 'Two-Post Hydraulic' },
    { bay: 'Bay 2 (Express Service)', type: 'Scissor Lift' },
    { bay: 'Bay 3 (3D Wheel Alignment)', type: 'Four-Post Aligner' },
    { bay: 'Bay 4 (Diagnostics)', type: 'OBD-II Scan Station' },
    { bay: 'Bay 5 (Body & Paint)', type: 'Tinkering / Spray' },
    { bay: 'Bay 6 (Wash & Detailing)', type: 'High-Pressure Wash' }
  ];

  const occupiedCount = BAYS.reduce((acc, _, i) => acc + (bayOccupantMap.has(i + 1) ? 1 : 0), 0);

  return (
    <div className="space-y-5">
      {/* SAP Fiori / Salesforce Lightning Object Page Header */}
      <div className="bg-[#FFFFFF] px-5 py-5 rounded-xl border border-[#E2E8F0] flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] font-medium text-[#64748B]">
            <span className="font-semibold text-[#2450e6]">Workshop Operations</span>
            <span className="text-[#CBD5E1]">·</span>
            <span>
              FY <span className="font-mono tabular-nums text-[#0F172A]">{profile.fiscalYear} B.S.</span>
            </span>
            <span className="text-[#CBD5E1]">·</span>
            <span>
              PAN <span className="font-mono tabular-nums text-[#0F172A]">{profile.panVatNumber}</span>
            </span>
            <span className="text-[#CBD5E1]">·</span>
            <span>Nepal IRD 13% VAT</span>
          </div>
          <h2 className="text-xl font-semibold text-[#0F172A] tracking-tight">
            {profile.name}
          </h2>
          <p className="text-xs text-[#64748B] max-w-2xl">
            Live bay occupancy, job card throughput, spares reorder status, and Nepal VAT billing overview.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onNavigateTab('inventory')}
            className="px-3.5 py-2 bg-[#FFFFFF] hover:bg-[#F8FAFC] text-[#334155] border border-[#CBD5E1] rounded-lg text-xs font-medium transition inline-flex items-center space-x-1.5 cursor-pointer"
          >
            <Package className="w-3.5 h-3.5 text-[#2450e6]" />
            <span>Spare Parts</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigateTab('billing')}
            className="px-3.5 py-2 bg-[#FFFFFF] hover:bg-[#F8FAFC] text-[#334155] border border-[#CBD5E1] rounded-lg text-xs font-medium transition inline-flex items-center space-x-1.5 cursor-pointer"
          >
            <Receipt className="w-3.5 h-3.5 text-[#2450e6]" />
            <span>Billing Register</span>
          </button>
          <button
            type="button"
            onClick={onNewIntake}
            className="px-4 py-2 bg-[#2450e6] hover:bg-[#1d42c4] text-white rounded-lg text-xs font-semibold transition inline-flex items-center space-x-1.5 whitespace-nowrap cursor-pointer shadow-xs"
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
          className="text-left bg-[#FFFFFF] p-4.5 rounded-xl border border-[#E2E8F0] hover:border-[#2450e6]/50 transition cursor-pointer group"
        >
          <div className="flex justify-between items-start">
            <span className="text-[11px] font-semibold text-[#64748B] uppercase tracking-wider">
              Vehicles in Workshop
            </span>
            <div className="w-8 h-8 rounded-lg bg-[#EEF2FF] text-[#2450e6] flex items-center justify-center">
              <Car className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-bold text-[#0F172A] font-mono tabular-nums mt-2.5">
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
          onClick={() => onNavigateTab('billing')}
          className="text-left bg-[#FFFFFF] p-4.5 rounded-xl border border-[#E2E8F0] hover:border-[#16A34A]/50 transition cursor-pointer group"
        >
          <div className="flex justify-between items-start">
            <span className="text-[11px] font-semibold text-[#64748B] uppercase tracking-wider">
              Payments Collected
            </span>
            <div className="w-8 h-8 rounded-lg bg-emerald-50 text-[#16A34A] flex items-center justify-center">
              <QrCode className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-bold text-[#0F172A] font-mono tabular-nums mt-2.5">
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
          className="text-left bg-[#FFFFFF] p-4.5 rounded-xl border border-[#E2E8F0] hover:border-[#2450e6]/50 transition cursor-pointer group"
        >
          <div className="flex justify-between items-start">
            <span className="text-[11px] font-semibold text-[#64748B] uppercase tracking-wider">
              Nepal 13% VAT Output
            </span>
            <div className="w-8 h-8 rounded-lg bg-[#EEF2FF] text-[#2450e6] flex items-center justify-center">
              <TrendingUp className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-bold text-[#2450e6] font-mono tabular-nums mt-2.5">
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
          className="text-left bg-[#FFFFFF] p-4.5 rounded-xl border border-[#E2E8F0] hover:border-[#F59E0B]/60 transition cursor-pointer group"
        >
          <div className="flex justify-between items-start">
            <span className="text-[11px] font-semibold text-[#64748B] uppercase tracking-wider">
              Low Stock Alerts
            </span>
            <div className="w-8 h-8 rounded-lg bg-amber-50 text-[#D97706] flex items-center justify-center">
              <AlertTriangle className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-bold text-[#D97706] font-mono tabular-nums mt-2.5">
            {lowStockParts.length} SKUs
          </div>
          <div className="text-[11px] text-[#64748B] mt-1.5 flex items-center justify-between">
            <span>Below minimum reorder level</span>
            <ArrowRight className="w-3.5 h-3.5 text-[#94A3B8] group-hover:text-[#D97706] transition" />
          </div>
        </button>
      </div>

      {/* Main Operations Split: Bay Occupancy + Appointments & Warranty */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Left 2 Columns: Bay Allocation Matrix */}
        <div className="lg:col-span-2 bg-[#FFFFFF] rounded-xl border border-[#E2E8F0] p-5 space-y-4">
          <div className="flex flex-wrap justify-between items-center gap-2 border-b border-[#E2E8F0] pb-3.5">
            <div>
              <h3 className="text-sm font-semibold text-[#0F172A] flex items-center space-x-2">
                <Wrench className="w-4 h-4 text-[#2450e6]" />
                <span>Live Workshop Bay Allocation</span>
              </h3>
              <p className="text-xs text-[#64748B] mt-0.5">
                Select any occupied bay to open its active job card and technician tasks.
              </p>
            </div>
            <span className="text-xs font-mono tabular-nums font-semibold text-[#2450e6]">
              {occupiedCount} / {BAYS.length} Bays Occupied
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
            {BAYS.map((b, i) => {
              const occupyingJc = bayOccupantMap.get(i + 1);
              const isOccupied = !!occupyingJc;

              return (
                <div
                  key={b.bay}
                  onClick={() => occupyingJc && onSelectJobCard(occupyingJc)}
                  className={`p-3.5 rounded-lg border transition-colors ${
                    isOccupied
                      ? 'border-[#C7D2FE] bg-[#F8FAFF] cursor-pointer hover:border-[#2450e6]'
                      : 'border-[#E2E8F0] bg-[#F8FAFC]'
                  }`}
                >
                  <div className="flex justify-between items-center mb-1">
                    <span className="text-xs font-semibold text-[#0F172A]">Bay {i + 1}</span>
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-semibold tracking-wide ${
                        isOccupied
                          ? 'bg-[#2450e6] text-white'
                          : 'bg-[#E2E8F0] text-[#475569]'
                      }`}
                    >
                      {isOccupied ? 'OCCUPIED' : 'VACANT'}
                    </span>
                  </div>

                  <span className="text-[11px] text-[#64748B] block mb-2.5">{b.type}</span>

                  {isOccupied && occupyingJc ? (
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
                  ) : (
                    <div className="pt-2 border-t border-[#E2E8F0] text-[11px] text-[#94A3B8]">
                      Available for next vehicle intake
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
                              minute: '2-digit'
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
    </div>
  );
};
