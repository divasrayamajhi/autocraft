import React, { useMemo, useState } from 'react';
import {
  Wrench,
  AlertTriangle,
  Car,
  Calendar,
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
  ShieldCheck,
  TrendingUp,
  TrendingDown,
  Plus,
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
  ManualInvoiceRecord,
  PurchaseOrder,
  ExpenseRecord,
} from '../../types';
import { round2 } from '../../utils/accountingEngine';
import { useEscapeKey } from '../../hooks/useKeyboardShortcuts';
import { TenantInfo, hasTenantModule } from '../../services/apiClient';

interface WorkshopOverviewProps {
  jobCards: JobCard[];
  appointments: Appointment[];
  parts: SparePart[];
  invoices: Invoice[];
  manualInvoices?: ManualInvoiceRecord[];
  purchaseOrders?: PurchaseOrder[];
  expenses?: ExpenseRecord[];
  technicians: Technician[];
  warrantyClaims: WarrantyClaim[];
  bays?: BayArea[];
  profile: WorkshopProfile;
  activeTenant?: TenantInfo | null;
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

function formatCompactCurrency(val: number): string {
  const abs = Math.abs(val);
  if (abs >= 10_000_000) return `Rs. ${(val / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000_000) return `Rs. ${(val / 1_000_000).toFixed(2)}M`;
  if (abs >= 100_000) return `Rs. ${(val / 1_000).toFixed(1)}K`;
  return `Rs. ${Math.round(val).toLocaleString()}`;
}

function formatAxisLabel(val: number, isCurrency: boolean): string {
  if (!isCurrency) return `${Math.round(val)}`;
  if (val >= 1_000_000) return `${(val / 1_000_000).toFixed(1)}M`;
  if (val >= 1_000) return `${Math.round(val / 1_000)}K`;
  return `${Math.round(val)}`;
}

const MiniSparkline: React.FC<{ tone: 'positive' | 'negative' | 'violet'; seed?: number }> = ({
  tone,
  seed = 0,
}) => {
  const stroke =
    tone === 'positive' ? '#16A34A' : tone === 'negative' ? '#EF4444' : '#2450e6';
  const fill =
    tone === 'positive' ? '#DCFCE7' : tone === 'negative' ? '#FEE2E2' : '#EDE9FE';

  const paths = [
    { line: 'M2 24 L14 20 L26 17 L38 11 L50 8 L62 4', area: 'M2 24 L14 20 L26 17 L38 11 L50 8 L62 4 L62 28 L2 28 Z' },
    { line: 'M2 25 L15 19 L28 21 L40 12 L52 9 L62 5', area: 'M2 25 L15 19 L28 21 L40 12 L52 9 L62 5 L62 28 L2 28 Z' },
    { line: 'M2 22 L14 14 L26 18 L38 9 L50 11 L62 6', area: 'M2 22 L14 14 L26 18 L38 9 L50 11 L62 6 L62 28 L2 28 Z' },
    { line: 'M2 23 L16 21 L28 16 L40 13 L52 7 L62 4', area: 'M2 23 L16 21 L28 16 L40 13 L52 7 L62 4 L62 28 L2 28 Z' },
  ];
  const chosen = paths[seed % paths.length];
  const gradId = `spark-${tone}-${seed}`;

  return (
    <svg viewBox="0 0 64 28" className="w-16 h-7 shrink-0 overflow-visible" aria-hidden="true">
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={fill} stopOpacity="0.9" />
          <stop offset="100%" stopColor={fill} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={chosen.area} fill={`url(#${gradId})`} />
      <path
        d={chosen.line}
        fill="none"
        stroke={stroke}
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
};

export const WorkshopOverview: React.FC<WorkshopOverviewProps> = ({
  jobCards = [],
  appointments = [],
  parts = [],
  invoices = [],
  manualInvoices = [],
  purchaseOrders = [],
  expenses = [],
  warrantyClaims = [],
  bays = [],
  activeTenant,
  isIrdMode = true,
  onNavigateTab,
  onNavigateSubTab,
  onSelectJobCard,
  onNewIntake,
}) => {
  const [isShortcutsOpen, setIsShortcutsOpen] = useState(false);
  const [alertDismissed, setAlertDismissed] = useState(false);
  const [hoveredBarIdx, setHoveredBarIdx] = useState<number | null>(null);
  useEscapeKey(isShortcutsOpen, () => setIsShortcutsOpen(false));

  const hasSalesBilling = hasTenantModule(activeTenant, 'sales_billing');
  const hasAccounting = hasTenantModule(activeTenant, 'accounting');
  const hasInventory = hasTenantModule(activeTenant, 'inventory');
  const hasWarranty = hasTenantModule(activeTenant, 'warranty');
  const hasAnalytics = hasTenantModule(activeTenant, 'analytics');
  const hasSalesOrBilling = isIrdMode || hasSalesBilling;
  const hasFinanceMode = hasSalesOrBilling || hasAccounting;

  const safeJobCards = Array.isArray(jobCards) ? jobCards.filter(Boolean) : [];
  const safeAppointments = Array.isArray(appointments) ? appointments.filter(Boolean) : [];
  const safeParts = Array.isArray(parts) ? parts.filter(Boolean) : [];
  const safeInvoices = Array.isArray(invoices) ? invoices.filter(Boolean) : [];
  const safeManualInvoices = Array.isArray(manualInvoices) ? manualInvoices.filter(Boolean) : [];
  const safePurchaseOrders = Array.isArray(purchaseOrders) ? purchaseOrders.filter(Boolean) : [];
  const safeExpenses = Array.isArray(expenses) ? expenses.filter(Boolean) : [];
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
    inventoryValue,
    pendingWarranty,
    totalRevenue,
    totalCost,
    collectedRevenue,
    unpaidInvoiceCount,
    bayViews,
    occupiedCount,
    maintenanceCount,
    availableCount,
    completionRatePct,
    healthMetrics,
    chartSeries,
    recentJobCards,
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

      return { bay, isMaintenance, isOccupied, occupyingJc };
    });

    const lowStock = safeParts.filter((p) => p && p.currentStock <= p.minReorderLevel);
    const invVal = safeParts.reduce(
      (sum, p) => round2(sum + Math.max(0, p.currentStock || 0) * Math.max(0, p.costPrice || 0)),
      0
    );

    const pendingW = safeWarrantyClaims.filter(
      (w) => w && (w.status === 'Submitted to OEM' || w.status === 'OEM Inspection / Under Review')
    );

    let revenueSum = 0;
    let collectedSum = 0;
    let unpaidCnt = 0;
    for (const inv of safeInvoices) {
      revenueSum = round2(revenueSum + (inv.grandTotal ?? 0));
      collectedSum = round2(collectedSum + (inv.paidAmount ?? 0));
      if (inv.status !== 'Paid' && (inv.balanceDue ?? 0) > 0) unpaidCnt += 1;
    }
    for (const mInv of safeManualInvoices) {
      revenueSum = round2(revenueSum + (mInv.totalAmount ?? 0));
      collectedSum = round2(collectedSum + (mInv.paidAmount ?? 0));
      if ((mInv.balanceDue ?? 0) > 0) unpaidCnt += 1;
    }

    let costSum = 0;
    for (const po of safePurchaseOrders) {
      costSum = round2(costSum + (po.totalAmount ?? 0));
    }
    for (const exp of safeExpenses) {
      costSum = round2(costSum + (exp.totalAmount ?? 0));
    }

    const totalJc = safeJobCards.length;
    const readyOrDelivered = safeJobCards.filter(
      (j) => j.status === 'Delivered' || j.status === 'Ready for Billing'
    ).length;
    const compPct = totalJc > 0 ? Math.round((readyOrDelivered / totalJc) * 1000) / 10 : 100;

    // Build 6-month chart buckets from real dates
    const now = new Date();
    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const buckets: Array<{ key: string; label: string; primary: number; secondary: number }> = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      buckets.push({ key, label: monthNames[d.getMonth()], primary: 0, secondary: 0 });
    }
    const bucketMap = new Map(buckets.map((b) => [b.key, b]));

    const addToBucket = (dateStr: string | undefined, amount: number, field: 'primary' | 'secondary') => {
      if (!amount) return;
      const d = dateStr ? new Date(dateStr) : now;
      const valid = !Number.isNaN(d.getTime()) ? d : now;
      const key = `${valid.getFullYear()}-${String(valid.getMonth() + 1).padStart(2, '0')}`;
      const target = bucketMap.get(key) || buckets[buckets.length - 1];
      target[field] = round2(target[field] + amount);
    };

    if (hasFinanceMode) {
      for (const inv of safeInvoices) {
        addToBucket(inv.date || inv.dateTime || inv.createdAt, inv.grandTotal ?? 0, 'primary');
      }
      for (const mInv of safeManualInvoices) {
        addToBucket(mInv.date || mInv.createdAt, mInv.totalAmount ?? 0, 'primary');
      }
      for (const po of safePurchaseOrders) {
        addToBucket(po.date || po.createdAt, po.totalAmount ?? 0, 'secondary');
      }
      for (const exp of safeExpenses) {
        addToBucket(exp.date || exp.createdAt, exp.totalAmount ?? 0, 'secondary');
      }
    } else {
      for (const jc of safeJobCards) {
        addToBucket(jc.createdAt, 1, 'primary');
        if (jc.status === 'Delivered' || jc.status === 'Ready for Billing') {
          addToBucket(jc.createdAt, 1, 'secondary');
        }
      }
    }

    // Operational health metrics (100% live computed)
    const operationalBays = Math.max(1, liveBays.length - maint);
    const bayUtilPct = Math.min(100, Math.round((occ / operationalBays) * 100));
    const bayUptimePct = liveBays.length > 0 ? Math.round(((liveBays.length - maint) / liveBays.length) * 100) : 100;
    const assignedActive = active.filter((j) => Boolean(j.assignedTechnicianName?.trim())).length;
    const techAssignPct = active.length > 0 ? Math.round((assignedActive / active.length) * 100) : 100;
    const stockHealthyPct =
      safeParts.length > 0 ? Math.round(((safeParts.length - lowStock.length) / safeParts.length) * 100) : 100;
    const stockRiskPct =
      safeParts.length > 0 ? Math.round((lowStock.length / safeParts.length) * 100) : 0;
    const collectionPct =
      revenueSum > 0 ? Math.min(100, Math.round((collectedSum / revenueSum) * 100)) : 100;

    const metrics: Array<{ label: string; pct: number; color: string }> = [
      { label: 'Bay utilization rate', pct: bayUtilPct, color: '#2450e6' },
      { label: 'Bay operational uptime', pct: bayUptimePct, color: '#16A34A' },
      { label: 'Job completion & readiness', pct: Math.round(compPct), color: '#16A34A' },
      { label: 'Technician bay coverage', pct: techAssignPct, color: '#16A34A' },
      ...(hasInventory
        ? [{ label: 'Spare parts stock health', pct: stockHealthyPct, color: stockHealthyPct < 75 ? '#F97316' : '#16A34A' }]
        : []),
      ...(hasFinanceMode
        ? [{ label: 'Invoice collection rate', pct: collectionPct, color: collectionPct < 70 ? '#F97316' : '#2450e6' }]
        : []),
      ...(hasInventory
        ? [{ label: 'Low-stock reorder exposure', pct: stockRiskPct, color: stockRiskPct > 20 ? '#EF4444' : '#F97316' }]
        : []),
    ].slice(0, 6);

    const recent = [...safeJobCards]
      .sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime())
      .slice(0, 6);

    return {
      activeJobCards: active,
      deliveredCards: delivered,
      lowStockParts: lowStock,
      inventoryValue: invVal,
      pendingWarranty: pendingW,
      totalRevenue: revenueSum,
      totalCost: costSum,
      collectedRevenue: collectedSum,
      unpaidInvoiceCount: unpaidCnt,
      bayViews: views,
      occupiedCount: occ,
      maintenanceCount: maint,
      availableCount: avail,
      completionRatePct: compPct,
      healthMetrics: metrics,
      chartSeries: buckets,
      recentJobCards: recent,
    };
  }, [
    safeJobCards,
    safeParts,
    safeWarrantyClaims,
    safeInvoices,
    safeManualInvoices,
    safePurchaseOrders,
    safeExpenses,
    liveBays,
    hasFinanceMode,
    hasInventory,
  ]);

  const totalAlerts =
    (hasInventory ? lowStockParts.length : 0) +
    maintenanceCount +
    (hasWarranty ? pendingWarranty.length : 0) +
    (hasSalesOrBilling ? unpaidInvoiceCount : 0);

  const alertFragments: string[] = [];
  if (hasInventory && lowStockParts.length > 0) {
    alertFragments.push(`${lowStockParts.length} low-stock SKU${lowStockParts.length > 1 ? 's' : ''}`);
  }
  if (maintenanceCount > 0) {
    alertFragments.push(`${maintenanceCount} bay${maintenanceCount > 1 ? 's' : ''} under maintenance`);
  }
  if (hasSalesOrBilling && unpaidInvoiceCount > 0) {
    alertFragments.push(`${unpaidInvoiceCount} pending invoice${unpaidInvoiceCount > 1 ? 's' : ''}`);
  }
  if (hasWarranty && pendingWarranty.length > 0) {
    alertFragments.push(`${pendingWarranty.length} OEM warranty claim${pendingWarranty.length > 1 ? 's' : ''}`);
  }

  const handleOpenPrimaryAlert = () => {
    if (hasInventory && lowStockParts.length > 0) {
      navigateTarget('inventory', 'replenishment');
    } else if (maintenanceCount > 0) {
      navigateTarget('admin_settings', 'bays');
    } else if (hasSalesOrBilling && unpaidInvoiceCount > 0) {
      navigateTarget(isIrdMode ? 'billing' : 'sales_billing', 'invoices');
    } else if (hasWarranty && pendingWarranty.length > 0) {
      navigateTarget('warranty', 'claims');
    } else {
      navigateTarget('jobcards', 'kanban');
    }
  };

  const marginPct =
    totalRevenue > 0 ? Math.round(((totalRevenue - totalCost) / totalRevenue) * 1000) / 10 : 0;

  const maxChartValue = Math.max(
    1,
    ...chartSeries.flatMap((b) => [b.primary, b.secondary])
  );

  const shortcutItems = [
    {
      title: 'New Vehicle Intake',
      subtitle: 'Open a new job card & assign an available bay',
      icon: Car,
      accent: 'bg-[#EEF2FF] text-[#2450e6]',
      enabled: true,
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
      accent: 'bg-[#ECFDF3] text-[#16A34A]',
      enabled: hasSalesOrBilling,
      onClick: () => navigateTarget(isIrdMode ? 'billing' : 'sales_billing', 'invoices'),
    },
    {
      title: 'Cashier Day Book',
      subtitle: 'Daily cash/bank collections, vouchers & day close',
      icon: BookOpen,
      accent: 'bg-[#EFF6FF] text-[#0284C7]',
      enabled: hasAccounting,
      onClick: () => navigateTarget('accounting', 'cashier_daybook'),
    },
    {
      title: 'Customer Payments & Advances',
      subtitle: 'Receive customer settlements & allocate invoices',
      icon: CreditCard,
      accent: 'bg-[#EEF2FF] text-[#2450e6]',
      enabled: hasSalesBilling,
      onClick: () => navigateTarget('sales_billing', 'payments'),
    },
    {
      title: 'Spare Parts Master',
      subtitle: 'Check live stock levels, reorder alerts & OTC issue',
      icon: Package,
      accent: 'bg-[#FFF7ED] text-[#EA580C]',
      enabled: hasInventory,
      onClick: () => navigateTarget('inventory', 'master'),
    },
    {
      title: 'Purchase Bills & Expenses',
      subtitle: 'Record supplier bills, POs & workshop expenses',
      icon: ShoppingBag,
      accent: 'bg-[#EEF2FF] text-[#2450e6]',
      enabled: hasSalesBilling,
      onClick: () => navigateTarget('purchase', 'purchase_bills'),
    },
    {
      title: 'Cash & Bank Accounts',
      subtitle: 'Manage custom cash boxes, bank accounts & balances',
      icon: Landmark,
      accent: 'bg-[#ECFDF3] text-[#16A34A]',
      enabled: hasAccounting,
      onClick: () => navigateTarget('accounting', 'financial_accounts'),
    },
    {
      title: 'Trial Balance & P&L',
      subtitle: 'View live General Ledger, Trial Balance & statements',
      icon: FileSpreadsheet,
      accent: 'bg-[#F3F4F6] text-[#374151]',
      enabled: hasAccounting,
      onClick: () => navigateTarget('accounting', 'trial_balance'),
    },
    {
      title: 'Workshop Bays & Lifts',
      subtitle: 'Toggle bay availability or mark bays under maintenance',
      icon: Settings,
      accent: 'bg-[#FEF2F2] text-[#DC2626]',
      enabled: true,
      onClick: () => navigateTarget('admin_settings', 'bays'),
    },
    {
      title: 'Job Card Kanban Board',
      subtitle: 'Track live bay workflow & technician assignments',
      icon: ClipboardList,
      accent: 'bg-[#EFF6FF] text-[#2563EB]',
      enabled: true,
      onClick: () => navigateTarget('jobcards', 'kanban'),
    },
  ].filter((item) => item.enabled);

  const getJobStatusBadge = (status: string) => {
    switch (status) {
      case 'Delivered':
        return 'bg-[#ECFDF3] text-[#15803D]';
      case 'Ready for Billing':
        return 'bg-[#EEF2FF] text-[#2450e6]';
      case 'In Progress':
      case 'Working':
        return 'bg-[#EFF6FF] text-[#1D4ED8]';
      case 'Waiting Parts':
      case 'Awaiting Parts':
        return 'bg-[#FFF7ED] text-[#C2410C]';
      case 'Cancelled':
        return 'bg-[#FEF2F2] text-[#DC2626]';
      default:
        return 'bg-[#F3F4F6] text-[#4B5563]';
    }
  };

  return (
    <div className="space-y-5">
      {/* 1. Soft Lavender Contextual Alert Banner (Reference Image 2) */}
      {!alertDismissed && totalAlerts > 0 && (
        <div className="bg-[#F5F3FF] border border-[#C7D2FE] rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center space-x-2.5 min-w-0 text-xs">
            <AlertTriangle className="w-4 h-4 text-[#2450e6] shrink-0" />
            <p className="text-[#374151] truncate sm:whitespace-normal">
              <strong className="font-semibold text-[#111827]">
                {totalAlerts} Active alert{totalAlerts > 1 ? 's' : ''} require your attention
              </strong>
              <span className="mx-1.5 text-[#A5B4FC]">·</span>
              <span>Please review {alertFragments.join(', ')}.</span>
            </p>
          </div>
          <div className="flex items-center space-x-3 shrink-0">
            <button
              type="button"
              onClick={handleOpenPrimaryAlert}
              className="text-xs font-semibold text-[#2450e6] hover:text-[#1d42c4] inline-flex items-center space-x-1 cursor-pointer"
            >
              <span>View Alerts</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setAlertDismissed(true)}
              className="p-1 text-[#9CA3AF] hover:text-[#4B5563] rounded transition cursor-pointer"
              aria-label="Dismiss alerts banner"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* 2. Unified 4-Column Metric Strip with Inline Sparklines (Reference Image 2) */}
      <div className="bg-[#FFFFFF] rounded-2xl border border-[#E8EBF0] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[#F1F3F7] overflow-hidden">
        {/* Metric 1 */}
        {hasSalesOrBilling ? (
          <button
            type="button"
            onClick={() => navigateTarget(isIrdMode ? 'billing' : 'sales_billing', 'invoices')}
            className="text-left p-5 hover:bg-[#FAFBFD] transition cursor-pointer flex items-end justify-between gap-3"
          >
            <div className="min-w-0">
              <span className="text-xs font-medium text-[#6B7280] block">Total Revenue</span>
              <div className="text-2xl font-bold text-[#111827] font-mono tabular-nums tracking-tight mt-1.5 truncate">
                {formatCompactCurrency(totalRevenue)}
              </div>
              <div className="mt-1.5 inline-flex items-center space-x-1 text-[11.5px] font-medium text-[#16A34A]">
                <TrendingUp className="w-3 h-3" />
                <span>{formatCompactCurrency(collectedRevenue)} collected</span>
              </div>
            </div>
            <MiniSparkline tone="positive" seed={0} />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => onNavigateTab('jobcards')}
            className="text-left p-5 hover:bg-[#FAFBFD] transition cursor-pointer flex items-end justify-between gap-3"
          >
            <div className="min-w-0">
              <span className="text-xs font-medium text-[#6B7280] block">Vehicles in Workshop</span>
              <div className="text-2xl font-bold text-[#111827] font-mono tabular-nums tracking-tight mt-1.5">
                {activeJobCards.length}
              </div>
              <div className="mt-1.5 inline-flex items-center space-x-1 text-[11.5px] font-medium text-[#16A34A]">
                <TrendingUp className="w-3 h-3" />
                <span>{deliveredCards.length} delivered</span>
              </div>
            </div>
            <MiniSparkline tone="positive" seed={0} />
          </button>
        )}

        {/* Metric 2 */}
        <button
          type="button"
          onClick={() => onNavigateTab('jobcards')}
          className="text-left p-5 hover:bg-[#FAFBFD] transition cursor-pointer flex items-end justify-between gap-3"
        >
          <div className="min-w-0">
            <span className="text-xs font-medium text-[#6B7280] block">
              {hasSalesOrBilling ? 'Active Job Cards' : 'Available Bays'}
            </span>
            <div className="text-2xl font-bold text-[#111827] font-mono tabular-nums tracking-tight mt-1.5">
              {hasSalesOrBilling ? activeJobCards.length : `${availableCount} / ${liveBays.length}`}
            </div>
            <div className="mt-1.5 inline-flex items-center space-x-1 text-[11.5px] font-medium text-[#16A34A]">
              <TrendingUp className="w-3 h-3" />
              <span>
                {hasSalesOrBilling
                  ? `${deliveredCards.length} completed`
                  : `${occupiedCount} active · ${maintenanceCount} maint.`}
              </span>
            </div>
          </div>
          <MiniSparkline tone="positive" seed={1} />
        </button>

        {/* Metric 3 */}
        {hasInventory ? (
          <button
            type="button"
            onClick={() => onNavigateTab('inventory')}
            className="text-left p-5 hover:bg-[#FAFBFD] transition cursor-pointer flex items-end justify-between gap-3"
          >
            <div className="min-w-0">
              <span className="text-xs font-medium text-[#6B7280] block">Inventory Value</span>
              <div className="text-2xl font-bold text-[#111827] font-mono tabular-nums tracking-tight mt-1.5 truncate">
                {formatCompactCurrency(inventoryValue)}
              </div>
              <div
                className={`mt-1.5 inline-flex items-center space-x-1 text-[11.5px] font-medium ${
                  lowStockParts.length > 0 ? 'text-[#EF4444]' : 'text-[#16A34A]'
                }`}
              >
                {lowStockParts.length > 0 ? (
                  <TrendingDown className="w-3 h-3" />
                ) : (
                  <TrendingUp className="w-3 h-3" />
                )}
                <span>
                  {lowStockParts.length > 0
                    ? `${lowStockParts.length} low-stock SKU${lowStockParts.length > 1 ? 's' : ''}`
                    : `${safeParts.length} SKUs healthy`}
                </span>
              </div>
            </div>
            <MiniSparkline tone={lowStockParts.length > 0 ? 'negative' : 'positive'} seed={2} />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => navigateTarget('jobcards', 'appointments')}
            className="text-left p-5 hover:bg-[#FAFBFD] transition cursor-pointer flex items-end justify-between gap-3"
          >
            <div className="min-w-0">
              <span className="text-xs font-medium text-[#6B7280] block">Scheduled Bookings</span>
              <div className="text-2xl font-bold text-[#111827] font-mono tabular-nums tracking-tight mt-1.5">
                {safeAppointments.length}
              </div>
              <div className="mt-1.5 inline-flex items-center space-x-1 text-[11.5px] font-medium text-[#2450e6]">
                <Calendar className="w-3 h-3" />
                <span>Upcoming appointments</span>
              </div>
            </div>
            <MiniSparkline tone="violet" seed={2} />
          </button>
        )}

        {/* Metric 4 */}
        <button
          type="button"
          onClick={() => onNavigateTab('jobcards')}
          className="text-left p-5 hover:bg-[#FAFBFD] transition cursor-pointer flex items-end justify-between gap-3"
        >
          <div className="min-w-0">
            <span className="text-xs font-medium text-[#6B7280] block">Completion Rate</span>
            <div className="text-2xl font-bold text-[#111827] font-mono tabular-nums tracking-tight mt-1.5">
              {completionRatePct}%
            </div>
            <div className="mt-1.5 inline-flex items-center space-x-1 text-[11.5px] font-medium text-[#16A34A]">
              <TrendingUp className="w-3 h-3" />
              <span>{safeJobCards.length} total job cards</span>
            </div>
          </div>
          <MiniSparkline tone="positive" seed={3} />
        </button>
      </div>

      {/* 3. Analytical Middle Row: Paired Bar Chart + Workshop Health (Reference Image 2) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Left: Revenue vs Cost (Finance) OR Job Intakes vs Completed (Workshop-Only) */}
        <div className="lg:col-span-7 bg-[#FFFFFF] rounded-2xl border border-[#E8EBF0] p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-[#111827]">
                {hasFinanceMode ? 'Revenue vs Cost' : 'Job Intakes vs Completed'}
              </h2>
              <button
                type="button"
                onClick={() => navigateTarget('reports', hasFinanceMode ? 'finance' : 'service')}
                className="text-xs font-semibold text-[#2450e6] hover:text-[#1d42c4] transition cursor-pointer"
              >
                View full report
              </button>
            </div>

            <div className="mt-3 flex flex-wrap items-end justify-between gap-3">
              <div className="flex flex-wrap items-center gap-6">
                <div>
                  <div className="text-[22px] font-bold text-[#111827] font-mono tabular-nums leading-tight">
                    {hasFinanceMode ? formatCompactCurrency(totalRevenue) : safeJobCards.length}
                  </div>
                  <div className="flex items-center space-x-1.5 mt-1 text-[11.5px] text-[#6B7280]">
                    <span className="w-2 h-2 rounded-xs bg-[#2450e6] shrink-0" />
                    <span>{hasFinanceMode ? 'Total Revenue' : 'Total Intakes'}</span>
                  </div>
                </div>
                <div>
                  <div className="text-[22px] font-bold text-[#111827] font-mono tabular-nums leading-tight">
                    {hasFinanceMode ? formatCompactCurrency(totalCost) : deliveredCards.length}
                  </div>
                  <div className="flex items-center space-x-1.5 mt-1 text-[11.5px] text-[#6B7280]">
                    <span className="w-2 h-2 rounded-xs bg-[#D8D1FE] shrink-0" />
                    <span>{hasFinanceMode ? 'Total Cost' : 'Delivered'}</span>
                  </div>
                </div>
              </div>

              <div className="px-2.5 py-1 rounded-md bg-[#ECFDF3] text-[#15803D] text-xs font-semibold font-mono tabular-nums inline-flex items-center space-x-1">
                <TrendingUp className="w-3.5 h-3.5" />
                <span>
                  {hasFinanceMode ? `${marginPct}% Margin` : `${completionRatePct}% Ready/Done`}
                </span>
              </div>
            </div>
          </div>

          {/* Crisp Paired Vertical Bar Chart */}
          <div className="mt-6 pt-2">
            <div className="relative h-52 flex">
              {/* Y-Axis labels */}
              <div className="flex flex-col justify-between pr-3 pb-6 text-[10.5px] font-mono tabular-nums text-[#9CA3AF] text-right w-11 shrink-0 select-none">
                <span>{formatAxisLabel(maxChartValue, hasFinanceMode)}</span>
                <span>{formatAxisLabel(maxChartValue * 0.66, hasFinanceMode)}</span>
                <span>{formatAxisLabel(maxChartValue * 0.33, hasFinanceMode)}</span>
                <span>0</span>
              </div>

              {/* Plot Grid + Paired Bars */}
              <div className="flex-1 relative flex flex-col">
                {/* Horizontal hairline gridlines */}
                <div className="absolute inset-0 bottom-6 flex flex-col justify-between pointer-events-none">
                  {[0, 1, 2, 3].map((idx) => (
                    <div key={idx} className="border-t border-dashed border-[#ECEEF2] w-full" />
                  ))}
                </div>

                {/* Bars Row */}
                <div className="flex-1 grid grid-cols-6 gap-2 sm:gap-4 items-end pb-6 pt-2 relative z-10">
                  {chartSeries.map((bucket, idx) => {
                    const primaryPct = Math.max(
                      bucket.primary > 0 ? 8 : 3,
                      Math.round((bucket.primary / maxChartValue) * 100)
                    );
                    const secondaryPct = Math.max(
                      bucket.secondary > 0 ? 6 : 2,
                      Math.round((bucket.secondary / maxChartValue) * 100)
                    );
                    const isHovered = hoveredBarIdx === idx;

                    return (
                      <div
                        key={bucket.key}
                        onMouseEnter={() => setHoveredBarIdx(idx)}
                        onMouseLeave={() => setHoveredBarIdx(null)}
                        className="relative h-full flex flex-col justify-end items-center group"
                      >
                        {/* Floating Crisp White Tooltip (Reference Image 2) */}
                        {isHovered && (
                          <div className="absolute -top-2 -translate-y-full left-1/2 -translate-x-1/2 z-20 bg-white border border-[#E8EBF0] rounded-xl shadow-lg px-3 py-2 text-[11px] whitespace-nowrap pointer-events-none">
                            <div className="font-semibold text-[#111827] mb-1">{bucket.label}</div>
                            <div className="flex items-center justify-between gap-3 text-[#4B5563]">
                              <span className="inline-flex items-center gap-1.5">
                                <span className="w-2 h-2 rounded-xs bg-[#D8D1FE]" />
                                {hasFinanceMode ? 'Cost' : 'Delivered'}
                              </span>
                              <span className="font-mono tabular-nums font-semibold text-[#111827]">
                                {hasFinanceMode
                                  ? formatCompactCurrency(bucket.secondary)
                                  : bucket.secondary}
                              </span>
                            </div>
                            <div className="flex items-center justify-between gap-3 text-[#4B5563] mt-0.5">
                              <span className="inline-flex items-center gap-1.5">
                                <span className="w-2 h-2 rounded-xs bg-[#2450e6]" />
                                {hasFinanceMode ? 'Revenue' : 'Intakes'}
                              </span>
                              <span className="font-mono tabular-nums font-semibold text-[#111827]">
                                {hasFinanceMode
                                  ? formatCompactCurrency(bucket.primary)
                                  : bucket.primary}
                              </span>
                            </div>
                          </div>
                        )}

                        <div className="w-full h-full flex items-end justify-center gap-1 sm:gap-1.5 px-1">
                          <div
                            style={{ height: `${primaryPct}%` }}
                            className={`w-4 sm:w-6 rounded-t-md transition-all duration-200 ${
                              isHovered ? 'bg-[#1d42c4]' : 'bg-[#2450e6]'
                            }`}
                          />
                          <div
                            style={{ height: `${secondaryPct}%` }}
                            className={`w-4 sm:w-6 rounded-t-md transition-all duration-200 ${
                              isHovered ? 'bg-[#A5B4FC]' : 'bg-[#C7D2FE]'
                            }`}
                          />
                        </div>

                        <span className="absolute -bottom-6 text-[11px] font-medium text-[#6B7280]">
                          {bucket.label}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Right: Workshop Operations Health (Reference Image 2 Supply Chain Health) */}
        <div className="lg:col-span-5 bg-[#FFFFFF] rounded-2xl border border-[#E8EBF0] p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2 mb-5">
              <h2 className="text-sm font-bold text-[#111827]">Workshop Operations Health</h2>
              <button
                type="button"
                onClick={() => onNavigateTab(hasAnalytics ? 'analytics' : 'jobcards')}
                className="text-xs font-semibold text-[#2450e6] hover:text-[#1d42c4] transition cursor-pointer"
              >
                Details
              </button>
            </div>

            <div className="space-y-4">
              {healthMetrics.map((metric) => (
                <div key={metric.label} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[#4B5563] font-medium">{metric.label}</span>
                    <span className="font-mono tabular-nums font-semibold text-[#111827]">
                      {metric.pct}%
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-[#F1F3F7] overflow-hidden">
                    <div
                      style={{
                        width: `${Math.max(4, Math.min(100, metric.pct))}%`,
                        backgroundColor: metric.color,
                      }}
                      className="h-full rounded-full transition-all duration-300"
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="mt-5 pt-4 border-t border-[#F1F3F7] flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setIsShortcutsOpen(true)}
              className="px-3 py-1.5 rounded-lg bg-[#EEF2FF] hover:bg-[#E0E7FF] text-[#2450e6] text-xs font-semibold inline-flex items-center space-x-1.5 transition cursor-pointer"
            >
              <Zap className="w-3.5 h-3.5" />
              <span>Quick Shortcuts</span>
            </button>
            {hasWarranty && (
              <button
                type="button"
                onClick={() => onNavigateTab('warranty')}
                className="text-xs font-medium text-[#4B5563] hover:text-[#2450e6] inline-flex items-center space-x-1.5 cursor-pointer"
              >
                <ShieldCheck className="w-3.5 h-3.5 text-[#2450e6]" />
                <span>{pendingWarranty.length} Warranty Claims</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* 4. Live Workshop Bay Allocation Grid */}
      <div className="bg-[#FFFFFF] rounded-2xl border border-[#E8EBF0] p-5 space-y-4">
        <div className="flex flex-wrap justify-between items-center gap-2">
          <div className="flex items-center space-x-2">
            <h3 className="text-sm font-bold text-[#111827]">Live Workshop Bay Allocation</h3>
            <span className="text-[#D1D5DB]">·</span>
            <span className="text-xs text-[#6B7280] font-mono tabular-nums">
              {occupiedCount} Occupied · {availableCount} Available
              {maintenanceCount > 0 ? ` · ${maintenanceCount} Maintenance` : ''}
            </span>
          </div>
          <button
            type="button"
            onClick={() => navigateTarget('admin_settings', 'bays')}
            className="text-xs font-semibold text-[#2450e6] hover:text-[#1d42c4] transition cursor-pointer"
          >
            Manage Bays
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
          {bayViews.map(({ bay, isMaintenance, isOccupied, occupyingJc }) => (
            <div
              key={bay.id}
              onClick={() => {
                if (!isMaintenance && occupyingJc) {
                  onSelectJobCard(occupyingJc);
                }
              }}
              className={`p-3.5 rounded-xl border transition-colors ${
                isMaintenance
                  ? 'border-rose-200 bg-[#FEF2F2]/70 cursor-not-allowed'
                  : isOccupied
                  ? 'border-[#C7D2FE] bg-[#F5F3FF]/60 cursor-pointer hover:border-[#2450e6]'
                  : 'border-[#ECEEF2] bg-[#FAFBFD]'
              }`}
            >
              <div className="flex justify-between items-center gap-1 mb-1">
                <span className="text-xs font-bold text-[#111827] truncate">
                  {bay.bayNumber || bay.name}
                </span>
                <span
                  className={`px-1.5 py-0.5 rounded text-[10px] font-semibold shrink-0 ${
                    isMaintenance
                      ? 'bg-[#FEE2E2] text-[#DC2626]'
                      : isOccupied
                      ? 'bg-[#E0E7FF] text-[#2450e6]'
                      : 'bg-[#ECFDF3] text-[#15803D]'
                  }`}
                >
                  {isMaintenance ? 'Maint.' : isOccupied ? 'Busy' : 'Vacant'}
                </span>
              </div>
              <span className="text-[11px] text-[#6B7280] block mb-2 truncate" title={bay.type}>
                {bay.type || bay.name}
              </span>
              {isMaintenance ? (
                <div className="pt-2 border-t border-rose-200/70 text-[11px] text-[#DC2626] font-medium flex items-center space-x-1">
                  <Ban className="w-3 h-3 shrink-0" />
                  <span className="truncate">Unavailable</span>
                </div>
              ) : isOccupied && occupyingJc ? (
                <div className="pt-2 border-t border-[#C7D2FE] space-y-0.5">
                  <div className="font-mono text-[11.5px] font-semibold text-[#111827] truncate">
                    {occupyingJc.vehicle.registrationNumber}
                  </div>
                  <div className="text-[11px] text-[#2450e6] font-medium truncate">
                    {occupyingJc.assignedTechnicianName || 'Assigned Tech'}
                  </div>
                </div>
              ) : isOccupied ? (
                <div className="pt-2 border-t border-[#C7D2FE] text-[11px] text-[#2450e6] font-medium truncate">
                  {bay.currentVehicleReg || 'Occupied'}
                </div>
              ) : (
                <div className="pt-2 border-t border-[#ECEEF2] text-[11px] text-[#16A34A] font-medium">
                  Ready for intake
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* 5. Recent Job Cards Table (Directly Modeled on Reference Image 2 "Recent orders") */}
      <div className="bg-[#FFFFFF] rounded-2xl border border-[#E8EBF0] overflow-hidden">
        <div className="px-5 py-4 flex items-center justify-between gap-3 border-b border-[#F1F3F7]">
          <h3 className="text-sm font-bold text-[#111827]">Recent Job Cards</h3>
          <div className="flex items-center space-x-3">
            <button
              type="button"
              onClick={onNewIntake}
              className="text-xs font-semibold text-[#4B5563] hover:text-[#111827] inline-flex items-center space-x-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New Intake</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab('jobcards')}
              className="text-xs font-semibold text-[#2450e6] hover:text-[#1d42c4] cursor-pointer"
            >
              See all
            </button>
          </div>
        </div>

        {recentJobCards.length === 0 ? (
          <div className="p-8 text-center text-xs text-[#6B7280] space-y-2">
            <p>No workshop job cards recorded yet.</p>
            <button
              type="button"
              onClick={onNewIntake}
              className="inline-flex items-center space-x-1.5 px-3.5 py-2 rounded-lg bg-[#2450e6] hover:bg-[#1d42c4] text-white text-xs font-semibold cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Create First Job Card</span>
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr>
                  <th className="px-5 py-3 uppercase">Job Card ID</th>
                  <th className="px-4 py-3 uppercase">Customer &amp; Vehicle</th>
                  <th className="px-4 py-3 uppercase">Bay</th>
                  <th className="px-4 py-3 uppercase">Technician</th>
                  <th className="px-4 py-3 uppercase text-right">
                    {hasFinanceMode ? 'Estimate' : 'Items'}
                  </th>
                  <th className="px-5 py-3 uppercase text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F3F7]">
                {recentJobCards.map((jc) => {
                  const partsCount = (jc.parts || []).length;
                  const laborCount = (jc.laborTasks || []).length;
                  const estimateTotal =
                    (jc.parts || []).reduce((s, p) => s + (p.unitPrice || 0) * (p.quantity || 1), 0) +
                    (jc.laborTasks || []).reduce((s, l) => s + (l.cost || 0), 0);

                  return (
                    <tr
                      key={jc.id}
                      onClick={() => onSelectJobCard(jc)}
                      className="cursor-pointer hover:bg-[#FAFBFD] transition-colors"
                    >
                      <td className="px-5 py-3.5 font-mono font-semibold text-[#2450e6] whitespace-nowrap">
                        #{jc.jobCardNumber}
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="font-semibold text-[#111827]">{jc.customerName}</div>
                        <div className="text-[11px] text-[#6B7280] font-mono">
                          {jc.vehicle.registrationNumber} · {jc.vehicle.brand} {jc.vehicle.model}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-[#374151] whitespace-nowrap">
                        {jc.bayNumber || 'Unassigned'}
                      </td>
                      <td className="px-4 py-3.5 text-[#374151] whitespace-nowrap">
                        {jc.assignedTechnicianName || 'Pending'}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono tabular-nums font-semibold text-[#111827] whitespace-nowrap">
                        {hasFinanceMode
                          ? `Rs. ${Math.round(estimateTotal).toLocaleString()}`
                          : `${partsCount + laborCount} task${partsCount + laborCount === 1 ? '' : 's'}`}
                      </td>
                      <td className="px-5 py-3.5 text-right whitespace-nowrap">
                        <span
                          className={`inline-block px-2.5 py-1 rounded-md text-[11px] font-semibold ${getJobStatusBadge(
                            jc.status
                          )}`}
                        >
                          {jc.status}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Quick Shortcuts Modal Box */}
      {isShortcutsOpen && (
        <div
          className="fixed inset-0 z-50 bg-[#0F172A]/40 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => setIsShortcutsOpen(false)}
        >
          <div
            className="bg-white rounded-2xl border border-[#E8EBF0] shadow-[0_24px_64px_-16px_rgba(16,24,40,0.18)] w-full max-w-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-[#ECEEF2] flex items-center justify-between bg-white">
              <div className="flex items-center space-x-3">
                <div className="w-10 h-10 rounded-xl bg-[#EEF2FF] border border-[#C7D2FE] text-[#2450e6] flex items-center justify-center shrink-0">
                  <Zap className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-[16px] font-bold text-[#111827] tracking-tight">Workshop Quick Shortcuts</h3>
                  <p className="text-xs text-[#6B7280] mt-0.5">Jump directly to the most used workflows</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsShortcutsOpen(false)}
                className="w-9 h-9 rounded-xl border border-[#E5E7EB] bg-white hover:bg-[#F8F9FB] text-[#6B7280] hover:text-[#111827] flex items-center justify-center transition cursor-pointer"
                aria-label="Close shortcuts"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 bg-[#F8F9FB] grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-[70vh] overflow-y-auto">
              {shortcutItems.map((item) => {
                const IconComp = item.icon;
                return (
                  <button
                    key={item.title}
                    type="button"
                    onClick={item.onClick}
                    className="flex items-start space-x-3 p-3.5 rounded-xl border border-[#E8EBF0] bg-white hover:border-[#2450e6]/60 hover:bg-[#EEF2FF]/30 text-left transition group cursor-pointer"
                  >
                    <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${item.accent}`}>
                      <IconComp className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-xs font-bold text-[#111827] group-hover:text-[#2450e6] truncate">
                          {item.title}
                        </span>
                        <ArrowRight className="w-3.5 h-3.5 text-[#9CA3AF] group-hover:text-[#2450e6] shrink-0 transition" />
                      </div>
                      <p className="text-[11px] text-[#6B7280] leading-snug mt-0.5 line-clamp-2">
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
