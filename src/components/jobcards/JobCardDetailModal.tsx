import React, { useState, useEffect, useMemo } from 'react';
import { 
  JobCard, 
  SparePart, 
  Technician, 
  JobCardLaborItem, 
  JobCardPartItem,
  JobCardStatus,
  UserAccount,
  Invoice,
  GatePass,
  PartsQuotation,
  WorkshopProfile,
  ServicePriceItem,
  WorkshopBay,
  Customer,
  NepalPaymentMethod
} from '../../types';
import { 
  Wrench, 
  User, 
  Car, 
  Calendar, 
  Clock, 
  CheckCircle2, 
  AlertTriangle, 
  ShieldCheck, 
  Plus, 
  Trash2, 
  Gauge, 
  Fuel, 
  Printer, 
  Lock, 
  Unlock, 
  ShieldAlert, 
  X, 
  FileText, 
  Edit3, 
  Save, 
  History, 
  RotateCcw, 
  FileSpreadsheet, 
  Tag,
  Package,
  Search,
  Send,
  MessageSquare,
  Phone
} from 'lucide-react';
import { VehicleServiceHistoryModal } from '../common/VehicleServiceHistoryModal';
import { AccidentQuotationModal } from './AccidentQuotationModal';
import { PrintJobCardModal } from './PrintJobCardModal';
import { GenerateTaxInvoiceModal, TaxInvoiceGenerationOptions } from '../billing/GenerateTaxInvoiceModal';
import { DualCalendarPicker } from '../common/DualCalendarPicker';
import { RecordLockBanner } from '../common/RecordLockBanner';
import { useWorkspaceRecordLock } from '../../context/ConcurrencyContext';
import { adToBs } from '../../utils/nepaliDate';
import { formatAccountingNPR, isCreditNoteInvoice, isFreeServicePmsLabor, round2 } from '../../utils/accountingEngine';
import { useEscapeKey } from '../../hooks/useKeyboardShortcuts';

interface JobCardDetailModalProps {
  jobCard: JobCard;
  availableParts: SparePart[];
  technicians: Technician[];
  customers?: Customer[];
  currentUser: UserAccount;
  profile?: WorkshopProfile;
  servicePrices?: ServicePriceItem[];
  bays?: WorkshopBay[];
  allJobCards?: JobCard[];
  invoices?: Invoice[];
  gatePasses?: GatePass[];
  onClose: () => void;
  onUpdateJobCard: (updated: JobCard) => void;
  onUpdatePart?: (part: SparePart) => void;
  onUpdateBay?: (bay: WorkshopBay) => void;
  onConvertToInvoice: (jc: JobCard, options?: TaxInvoiceGenerationOptions) => void;
  onViewInvoice?: (invoice: Invoice) => void;
  onCreateQuotation?: (quotation: PartsQuotation) => void;
  onCreateCreditNote?: (
    originalInv: Invoice,
    refundTaxable: number,
    reason: string,
    refundMethod: NepalPaymentMethod
  ) => void;
  onTriggerReadyNotification?: (jc: JobCard) => void;
  isIrdMode?: boolean;
  onPrepareEstimateBillAndGatePass?: (jc: JobCard) => void;
}

export const JobCardDetailModal: React.FC<JobCardDetailModalProps> = ({
  jobCard,
  availableParts = [],
  technicians = [],
  customers = [],
  currentUser,
  profile,
  servicePrices = [],
  bays = [],
  allJobCards = [],
  invoices = [],
  gatePasses = [],
  onClose,
  onUpdateJobCard,
  onUpdatePart,
  onUpdateBay,
  onConvertToInvoice,
  onViewInvoice,
  onCreateQuotation,
  onCreateCreditNote,
  onTriggerReadyNotification,
  isIrdMode = true,
  onPrepareEstimateBillAndGatePass
}) => {
  const [activeTab, setActiveTab] = useState<'inspection' | 'labor' | 'parts' | 'status'>('inspection');
  const [isGenerateInvoiceOpen, setIsGenerateInvoiceOpen] = useState(false);
  const [invoiceOnlyUnbilled, setInvoiceOnlyUnbilled] = useState(false);
  const [currentJobCard, setCurrentJobCard] = useState<JobCard>(() => ({
    ...jobCard,
    laborItems: jobCard.laborItems || [],
    partsRequested: jobCard.partsRequested || jobCard.partsItems || []
  }));

  // Service History & Accident Quotation & Print modals
  const [isServiceHistoryOpen, setIsServiceHistoryOpen] = useState(false);
  const [isPrintModalOpen, setIsPrintModalOpen] = useState(false);
  const [isAccidentQuotationOpen, setIsAccidentQuotationOpen] = useState(false);

  // Re-open Job Card state (Admin only) & inline manual lock confirmation
  const [isReopenModalOpen, setIsReopenModalOpen] = useState(false);
  const [reopenReason, setReopenReason] = useState('Customer supplementary work / Labor & parts amendment authorized');
  const [confirmSealStep, setConfirmSealStep] = useState(false);

  // Keep local state synchronized if parent jobCard updates (e.g., auto-locked or invoiced)
  useEffect(() => {
    setCurrentJobCard({
      ...jobCard,
      laborItems: jobCard.laborItems || [],
      partsRequested: jobCard.partsRequested || jobCard.partsItems || []
    });
  }, [jobCard]);

  // Inspection Edit State
  const [isEditingInspection, setIsEditingInspection] = useState(false);
  const [editCustomerName, setEditCustomerName] = useState(jobCard.customerName || '');
  const [editCustomerPhone, setEditCustomerPhone] = useState(jobCard.customerPhone || '');
  const [editReg, setEditReg] = useState(jobCard.vehicle.registrationNumber || '');
  const [editBrand, setEditBrand] = useState(jobCard.vehicle.brand || jobCard.vehicle.make || '');
  const [editModel, setEditModel] = useState(jobCard.vehicle.model || '');
  const [editVin, setEditVin] = useState(jobCard.vehicle.vinNumber || jobCard.vehicle.chassisNumber || '');
  const [editEngineNo, setEditEngineNo] = useState(jobCard.vehicle.engineNumber || '');
  const [editOdo, setEditOdo] = useState(jobCard.vehicle.odometerReading || 0);
  const [editFuel, setEditFuel] = useState(jobCard.inspection.fuelLevel || 50);
  const [editArrivalDate, setEditArrivalDate] = useState(jobCard.arrivalDate || jobCard.createdAt.slice(0, 10));
  const [editEntryTime, setEditEntryTime] = useState(jobCard.entryTime || '09:30 AM');
  const [editCouponNumber, setEditCouponNumber] = useState(jobCard.couponNumber || '');
  const [editCouponNotes, setEditCouponNotes] = useState(jobCard.couponNotes || '');
  const [editRemarks, setEditRemarks] = useState(jobCard.inspection.generalRemarks || '');
  const [editServiceBillingType, setEditServiceBillingType] = useState<'Paid Service' | 'Free Service'>(
    jobCard.serviceBillingType || 'Paid Service'
  );

  // Labor Search & Results State (explicit Search input + Search button -> results list below with Add button)
  const [laborSearchInput, setLaborSearchInput] = useState('');
  const [laborSearchTerm, setLaborSearchTerm] = useState('');
  const [hasSearchedLabor, setHasSearchedLabor] = useState(false);
  const [newLaborTechId, setNewLaborTechId] = useState(technicians[0]?.id || '');
  const [showCustomLaborForm, setShowCustomLaborForm] = useState(false);
  const [customLaborCode, setCustomLaborCode] = useState('');
  const [customLaborDesc, setCustomLaborDesc] = useState('');
  const [customLaborRate, setCustomLaborRate] = useState<number>(0);

  // Spare Parts Search & Results State (explicit Search input + Search button -> results list below with Add button)
  const [partSearchInput, setPartSearchInput] = useState('');
  const [partSearchTerm, setPartSearchTerm] = useState('');
  const [hasSearchedParts, setHasSearchedParts] = useState(false);
  const [partQtyById, setPartQtyById] = useState<Record<string, number>>({});

  // Vehicle Ready SMS Notification state (strictly uses Customer Contact from Job Card Entry)
  const [readyBannerMsg, setReadyBannerMsg] = useState<string | null>(null);
  const [smsSentConfirmation, setSmsSentConfirmation] = useState<string | null>(null);

  // Direct Credit Note Modal state (separate from Purchase Orders)
  const [creditNoteTarget, setCreditNoteTarget] = useState<Invoice | null>(null);
  const [cnTaxable, setCnTaxable] = useState<number>(0);
  const [cnReason, setCnReason] = useState('Customer billing adjustment / returned service or spare part');
  const [cnMethod, setCnMethod] = useState<NepalPaymentMethod>('Cash');
  const [cnSuccessMsg, setCnSuccessMsg] = useState<string | null>(null);

  // ESC closes the topmost modal (LIFO order: nested sub-dialogs close before this modal)
  useEscapeKey(true, onClose);
  useEscapeKey(Boolean(creditNoteTarget), () => setCreditNoteTarget(null));
  useEscapeKey(isReopenModalOpen, () => setIsReopenModalOpen(false));

  const STAGES: JobCardStatus[] = [
    'Vehicle Check-in',
    'Bay Assigned (In Progress)',
    'Awaiting Spares',
    'Quality Check',
    'Ready for Billing',
    'Delivered'
  ];

  const isLocked = currentJobCard.isLocked;
  const isAdmin = currentUser.role === 'Admin';
  const isFreeService = currentJobCard.serviceBillingType === 'Free Service';

  const jobCardEditLock = useWorkspaceRecordLock({
    recordType: 'job_card',
    recordId: currentJobCard.id,
    recordLabel: `Job Card ${currentJobCard.jobCardNumber} (${currentJobCard.vehicle.registrationNumber})`,
    enabled: !isLocked,
  });

  // Linked Invoices (Regular Tax Invoices vs Credit Notes)
  const jcRegularInvoices = (invoices || []).filter(
    (inv) =>
      !isCreditNoteInvoice(inv) &&
      ((inv.jobCardId && inv.jobCardId === currentJobCard.id) ||
        (inv.jobCardNumber && inv.jobCardNumber === currentJobCard.jobCardNumber) ||
        (currentJobCard.invoiceId && inv.id === currentJobCard.invoiceId) ||
        (currentJobCard.invoiceNumber && inv.invoiceNumber === currentJobCard.invoiceNumber))
  );
  const latestInvoice = jcRegularInvoices[0] || null;
  const hasPaidInvoice = jcRegularInvoices.some((inv) => inv.status === 'Paid');

  const billedLaborSet = new Set(currentJobCard.billedLaborIds || []);
  const billedPartSet = new Set(currentJobCard.billedPartIds || []);
  const unbilledLaborItems = (currentJobCard.laborItems || []).filter((l) => !billedLaborSet.has(l.id));
  const unbilledPartItems = (currentJobCard.partsRequested || []).filter((p) => !billedPartSet.has(p.id));
  const hasUnbilledAdditions = unbilledLaborItems.length > 0 || unbilledPartItems.length > 0;

  // Filtered Labor Search Results (shown below Search bar when searched)
  const laborSearchResults = (() => {
    if (!hasSearchedLabor) return [];
    const q = laborSearchTerm.trim().toLowerCase();
    if (!q) return servicePrices || [];
    return (servicePrices || []).filter(
      (s) =>
        (s.code || '').toLowerCase().includes(q) ||
        (s.name || '').toLowerCase().includes(q) ||
        (s.category || '').toLowerCase().includes(q)
    );
  })();

  // Filtered Spare Parts Search Results (shown below Search bar when searched)
  const partSearchResults = (() => {
    if (!hasSearchedParts) return [];
    const q = partSearchTerm.trim().toLowerCase();
    if (!q) return availableParts || [];
    return (availableParts || []).filter(
      (p) =>
        (p.sku || '').toLowerCase().includes(q) ||
        (p.partNumber || '').toLowerCase().includes(q) ||
        (p.name || '').toLowerCase().includes(q) ||
        (p.barcode || '').toLowerCase().includes(q) ||
        (p.category || '').toLowerCase().includes(q)
    );
  })();

  // Automatically sync Workshop Bay status with Job Card lifecycle stage (never override Maintenance bays)
  const syncBayForStatus = (jc: JobCard, status: JobCardStatus) => {
    if (!bays || !onUpdateBay || !jc.bayNumber) return;
    const targetBay = bays.find(
      (b) =>
        b.name === jc.bayNumber ||
        b.bayNumber === jc.bayNumber ||
        (b.name && jc.bayNumber.toLowerCase().includes(b.name.toLowerCase()))
    );
    if (!targetBay) return;
    if (targetBay.status === 'Maintenance') return;

    if (status === 'Ready for Billing' || status === 'Delivered') {
      onUpdateBay({
        ...targetBay,
        status: 'Available',
        currentJobCardId: undefined,
        currentVehicleReg: undefined
      });
    } else if (
      status === 'Bay Assigned (In Progress)' ||
      status === 'Awaiting Spares' ||
      status === 'Quality Check'
    ) {
      onUpdateBay({
        ...targetBay,
        status: 'Occupied',
        currentJobCardId: jc.id,
        currentVehicleReg: jc.vehicle.registrationNumber
      });
    }
  };

  const modalBayOptions = useMemo(() => {
    const sourceBays = Array.isArray(bays) ? bays.filter(Boolean) : [];
    const curLabelLower = (currentJobCard.bayNumber || '').trim().toLowerCase();
    return sourceBays.map((b) => {
      const label = b.name || b.bayNumber || b.id;
      const bNameLower = (b.name || '').trim().toLowerCase();
      const bNumLower = (b.bayNumber || '').trim().toLowerCase();
      const isCurrentBay =
        Boolean(curLabelLower) &&
        (curLabelLower === bNameLower ||
          curLabelLower === bNumLower ||
          b.currentJobCardId === currentJobCard.id);

      const otherOccupant = (allJobCards || []).find((jc) => {
        if (!jc || jc.id === currentJobCard.id) return false;
        if (jc.status === 'Delivered' || jc.status === 'Ready for Billing') return false;
        if (b.currentJobCardId && jc.id === b.currentJobCardId) return true;
        const jcBayLower = (jc.bayNumber || '').trim().toLowerCase();
        return Boolean(jcBayLower) && (jcBayLower === bNameLower || jcBayLower === bNumLower);
      });

      const isMaintenance = b.status === 'Maintenance';
      const isOccupiedByOther = !isMaintenance && !isCurrentBay && (b.status === 'Occupied' || Boolean(otherOccupant));
      const effectiveStatus: 'Available' | 'Occupied' | 'Maintenance' | 'Current' = isMaintenance
        ? 'Maintenance'
        : isCurrentBay
        ? 'Current'
        : isOccupiedByOther
        ? 'Occupied'
        : 'Available';

      return { bay: b, label, isCurrentBay, effectiveStatus };
    });
  }, [bays, allJobCards, currentJobCard.id, currentJobCard.bayNumber]);

  const handleReassignBay = (nextBayLabel: string) => {
    if (isLocked || !nextBayLabel || nextBayLabel === currentJobCard.bayNumber) return;
    const target = modalBayOptions.find((x) => x.label === nextBayLabel);
    if (target && (target.effectiveStatus === 'Maintenance' || target.effectiveStatus === 'Occupied')) {
      return;
    }
    const updated: JobCard = { ...currentJobCard, bayNumber: nextBayLabel };
    setCurrentJobCard(updated);
    onUpdateJobCard(updated);
  };

  const buildReadyPickupSmsText = (jc: JobCard) => {
    const workshopName = profile?.name || 'Continental Auto Kraft';
    const workshopPhone = profile?.contactNumber || '+977-1-4378920';
    return `Vehicle Ready for Pickup: ${jc.vehicle.registrationNumber} (${jc.vehicle.brand || jc.vehicle.make || ''} ${jc.vehicle.model}) [${jc.jobCardNumber}] is Ready for Billing & Pickup at ${workshopName}. Customer: ${jc.customerName}. Contact: ${workshopPhone}.`;
  };

  const handleStageChange = (newStatus: JobCardStatus) => {
    if (isLocked) return;
    const hasInvoice = jcRegularInvoices.length > 0 || Boolean(currentJobCard.invoiceId || currentJobCard.invoiceNumber);

    // Automatically close & lock the Job Card once marked Delivered AND an invoice is generated
    if (newStatus === 'Delivered' && hasInvoice) {
      const lockHash =
        currentJobCard.lockHash ||
        `NPL-JC-${currentJobCard.jobCardNumber}-${Date.now().toString(36).toUpperCase()}-${Math.random()
          .toString(36)
          .substring(2, 8)
          .toUpperCase()}`;
      const closedJc: JobCard = {
        ...currentJobCard,
        status: 'Delivered',
        isLocked: true,
        lockedAt: new Date().toISOString(),
        lockedBy: currentUser.name,
        lockHash,
        reopenedByAdmin: false,
      };
      setCurrentJobCard(closedJc);
      syncBayForStatus(closedJc, 'Delivered');
      onUpdateJobCard(closedJc);
      onClose();
      return;
    }

    const updated: JobCard = { ...currentJobCard, status: newStatus };
    setCurrentJobCard(updated);
    onUpdateJobCard(updated);
    syncBayForStatus(updated, newStatus);
  };

  // Auto-update workflow stage to Ready for Billing -> release bay -> THEN ONLY send Vehicle Ready SMS -> open Tax Invoice modal
  const handleProceedToTaxInvoice = (onlyUnbilled: boolean) => {
    const targetStatus: JobCardStatus =
      currentJobCard.status === 'Delivered' ? 'Delivered' : 'Ready for Billing';
    const updated: JobCard = {
      ...currentJobCard,
      status: targetStatus,
      readyNotificationSentAt: new Date().toISOString(),
    };
    setCurrentJobCard(updated);
    onUpdateJobCard(updated);
    syncBayForStatus(updated, targetStatus);
    setReadyBannerMsg(
      `Stage updated to Ready for Billing, ${updated.bayNumber || 'assigned bay'} released, and Vehicle Ready SMS triggered for ${updated.customerName}.`
    );
    onTriggerReadyNotification?.(updated);
    setInvoiceOnlyUnbilled(onlyUnbilled);
    setIsGenerateInvoiceOpen(true);
  };

  const handleToggleServiceBillingType = (newType: 'Paid Service' | 'Free Service') => {
    if (isLocked) return;
    setEditServiceBillingType(newType);
    // Re-price ONLY unbilled Periodic Maintenance Service (PMS) - 45-Point Checkup rows; keep all other labor charges unchanged
    const updatedLaborItems = (currentJobCard.laborItems || []).map((item) => {
      if (billedLaborSet.has(item.id)) return item;
      if (!isFreeServicePmsLabor(item.code, item.description)) return item;
      if (newType === 'Free Service') {
        return { ...item, ratePerHour: 0, totalAmount: 0 };
      }
      const catalogMatch = (servicePrices || []).find(
        (s) => s.code === item.code || isFreeServicePmsLabor(s.code, s.name)
      );
      const standardRate = catalogMatch?.fixedPrice ?? catalogMatch?.baseLaborRate ?? 2500;
      return { ...item, ratePerHour: standardRate, totalAmount: standardRate };
    });

    const updated: JobCard = {
      ...currentJobCard,
      serviceBillingType: newType,
      laborItems: updatedLaborItems,
    };
    setCurrentJobCard(updated);
    onUpdateJobCard(updated);
  };

  const handleLockJobCard = () => {
    if (isLocked) return;
    if (!confirmSealStep) {
      setConfirmSealStep(true);
      return;
    }

    const lockHash = `NPL-JC-${currentJobCard.jobCardNumber}-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).substring(2, 8).toUpperCase()}`;
    const updated: JobCard = {
      ...currentJobCard,
      isLocked: true,
      lockedAt: new Date().toISOString(),
      lockedBy: currentUser.name,
      lockHash,
      reopenedByAdmin: false,
    };

    setConfirmSealStep(false);
    setCurrentJobCard(updated);
    onUpdateJobCard(updated);
  };

  const handleAdminReopenJobCard = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;

    // Preserve already-billed labor & part IDs so previously Paid invoices stay untouched
    // and any newly added items after re-opening generate a separate supplementary Tax Invoice
    const existingBilledLaborIds =
      currentJobCard.billedLaborIds && currentJobCard.billedLaborIds.length > 0
        ? currentJobCard.billedLaborIds
        : jcRegularInvoices.length > 0
          ? (currentJobCard.laborItems || []).map((l) => l.id)
          : [];
    const existingBilledPartIds =
      currentJobCard.billedPartIds && currentJobCard.billedPartIds.length > 0
        ? currentJobCard.billedPartIds
        : jcRegularInvoices.length > 0
          ? (currentJobCard.partsRequested || []).map((p) => p.id)
          : [];

    const updated: JobCard = {
      ...currentJobCard,
      isLocked: false,
      reopenedByAdmin: true,
      reopenedBy: currentUser.name,
      reopenedAt: new Date().toISOString(),
      reopenReason: reopenReason.trim() || 'Administrative adjustment authorized',
      status: currentJobCard.status === 'Delivered' ? 'Ready for Billing' : currentJobCard.status,
      billedLaborIds: existingBilledLaborIds,
      billedPartIds: existingBilledPartIds
    };

    setCurrentJobCard(updated);
    onUpdateJobCard(updated);
    setIsReopenModalOpen(false);
  };

  const handleSaveInspection = (e: React.FormEvent) => {
    e.preventDefault();
    if (isLocked) return;

    const updated: JobCard = {
      ...currentJobCard,
      customerName: editCustomerName.trim() || currentJobCard.customerName,
      customerPhone: editCustomerPhone.trim() || currentJobCard.customerPhone,
      arrivalDate: editArrivalDate,
      entryTime: editEntryTime,
      serviceBillingType: editServiceBillingType,
      couponNumber: editCouponNumber.trim() || undefined,
      couponNotes: editCouponNotes.trim() || undefined,
      vehicle: {
        ...currentJobCard.vehicle,
        registrationNumber: editReg.trim().toUpperCase() || currentJobCard.vehicle.registrationNumber,
        brand: editBrand.trim() || currentJobCard.vehicle.brand,
        make: editBrand.trim() || currentJobCard.vehicle.make,
        model: editModel.trim() || currentJobCard.vehicle.model,
        vinNumber: editVin.trim().toUpperCase(),
        chassisNumber: editVin.trim().toUpperCase(),
        engineNumber: editEngineNo.trim().toUpperCase(),
        odometerReading: editOdo
      },
      inspection: {
        ...currentJobCard.inspection,
        fuelLevel: editFuel,
        odometer: editOdo,
        generalRemarks: editRemarks
      }
    };

    setCurrentJobCard(updated);
    onUpdateJobCard(updated);
    setIsEditingInspection(false);
  };

  const handleSearchLabor = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setLaborSearchTerm(laborSearchInput.trim());
    setHasSearchedLabor(true);
  };

  const handleAddLaborFromResult = (srv: ServicePriceItem) => {
    if (isLocked) return;
    const tech = technicians.find((t) => t.id === newLaborTechId);
    // Free Service waives labor ONLY for Periodic Maintenance Service (PMS) - 45-Point Checkup
    const isWaivedPms = isFreeService && isFreeServicePmsLabor(srv.code, srv.name);
    const charge = isWaivedPms ? 0 : (srv.fixedPrice ?? srv.baseLaborRate);
    const newItem: JobCardLaborItem = {
      id: `LBR-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      code: srv.code,
      description: srv.name,
      hours: 1,
      hoursEstimated: 1,
      ratePerHour: charge,
      vatRate: 13,
      totalAmount: charge,
      technicianId: newLaborTechId,
      technicianName: tech?.name,
      status: 'In Progress'
    };

    const nextStatus: JobCardStatus =
      currentJobCard.status === 'Vehicle Check-in' || currentJobCard.status === 'Appointment / Intake'
        ? 'Bay Assigned (In Progress)'
        : currentJobCard.status;

    const updated: JobCard = {
      ...currentJobCard,
      status: nextStatus,
      laborItems: [...(currentJobCard.laborItems || []), newItem]
    };
    setCurrentJobCard(updated);
    onUpdateJobCard(updated);
    if (nextStatus !== currentJobCard.status) {
      syncBayForStatus(updated, nextStatus);
    }
  };

  const handleAddCustomLabor = (e: React.FormEvent) => {
    e.preventDefault();
    if (isLocked || !customLaborDesc.trim()) return;
    const tech = technicians.find((t) => t.id === newLaborTechId);
    const isWaivedPms = isFreeService && isFreeServicePmsLabor(customLaborCode, customLaborDesc);
    const charge = isWaivedPms ? 0 : Math.max(0, Number(customLaborRate) || 0);
    const newItem: JobCardLaborItem = {
      id: `LBR-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      code: customLaborCode.trim().toUpperCase() || 'SRV-CUS',
      description: customLaborDesc.trim(),
      hours: 1,
      hoursEstimated: 1,
      ratePerHour: charge,
      vatRate: 13,
      totalAmount: charge,
      technicianId: newLaborTechId,
      technicianName: tech?.name,
      status: 'In Progress'
    };

    const nextStatus: JobCardStatus =
      currentJobCard.status === 'Vehicle Check-in' || currentJobCard.status === 'Appointment / Intake'
        ? 'Bay Assigned (In Progress)'
        : currentJobCard.status;

    const updated: JobCard = {
      ...currentJobCard,
      status: nextStatus,
      laborItems: [...(currentJobCard.laborItems || []), newItem]
    };
    setCurrentJobCard(updated);
    onUpdateJobCard(updated);
    if (nextStatus !== currentJobCard.status) {
      syncBayForStatus(updated, nextStatus);
    }
    setCustomLaborCode('');
    setCustomLaborDesc('');
    setCustomLaborRate(0);
    setShowCustomLaborForm(false);
  };

  const handleRemoveLabor = (id: string) => {
    if (isLocked || billedLaborSet.has(id)) return;
    const updated = {
      ...currentJobCard,
      laborItems: (currentJobCard.laborItems || []).filter((l) => l.id !== id)
    };
    setCurrentJobCard(updated);
    onUpdateJobCard(updated);
  };

  const handleSearchParts = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setPartSearchTerm(partSearchInput.trim());
    setHasSearchedParts(true);
  };

  const handleIssuePartFromResult = (part: SparePart) => {
    if (isLocked) return;
    const qty = Math.max(1, partQtyById[part.id] || 1);
    if (part.currentStock < qty) return;

    // 1. Deduct requested quantity from Spare Parts Master
    const updatedStock = Math.max(0, part.currentStock - qty);
    if (onUpdatePart) {
      onUpdatePart({
        ...part,
        currentStock: updatedStock
      });
    }

    // 2. Add issued part to Job Card
    const newItem: JobCardPartItem = {
      id: `JCP-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      partId: part.id,
      partNumber: part.partNumber,
      name: part.name,
      partName: part.name,
      quantity: qty,
      unitPrice: part.sellingPrice,
      totalAmount: part.sellingPrice * qty,
      vatRate: 13,
      discount: 0,
      isCoveredByInsurance: false,
      requisitionStatus: 'Issued'
    };

    // 3. Advance status smoothly as parts are issued (SMS & Ready for Billing trigger ONLY on Proceed to IRD Tax Invoice)
    const nextStatus: JobCardStatus =
      currentJobCard.status === 'Vehicle Check-in' ||
      currentJobCard.status === 'Appointment / Intake' ||
      currentJobCard.status === 'Awaiting Spares'
        ? 'Quality Check'
        : currentJobCard.status;

    const updated: JobCard = {
      ...currentJobCard,
      status: nextStatus,
      partsRequested: [...(currentJobCard.partsRequested || []), newItem]
    };

    // 4. Sync Workshop Bay status automatically with updated work progress
    syncBayForStatus(updated, nextStatus);

    setCurrentJobCard(updated);
    onUpdateJobCard(updated);
    setPartQtyById((prev) => ({ ...prev, [part.id]: 1 }));
  };

  const handleRemovePart = (id: string) => {
    if (isLocked || billedPartSet.has(id)) return;
    const removedItem = (currentJobCard.partsRequested || []).find((p) => p.id === id);
    if (removedItem && onUpdatePart) {
      const partToRestock = availableParts.find(
        (p) => p.id === removedItem.partId || p.partNumber === removedItem.partNumber
      );
      if (partToRestock) {
        onUpdatePart({
          ...partToRestock,
          currentStock: partToRestock.currentStock + removedItem.quantity
        });
      }
    }

    const updated = {
      ...currentJobCard,
      partsRequested: (currentJobCard.partsRequested || []).filter((p) => p.id !== id)
    };
    setCurrentJobCard(updated);
    onUpdateJobCard(updated);
  };

  const handleOpenCreditNoteModal = (inv: Invoice) => {
    setCreditNoteTarget(inv);
    setCnTaxable(Math.abs(Number(inv.taxableAmount ?? inv.subTotal ?? 0)));
    setCnReason(`Billing adjustment / return against ${inv.invoiceNumber}`);
    setCnMethod('Cash');
  };

  const handleSubmitCreditNote = (e: React.FormEvent) => {
    e.preventDefault();
    if (!creditNoteTarget || !onCreateCreditNote) return;
    const maxTaxable = Math.abs(Number(creditNoteTarget.taxableAmount ?? creditNoteTarget.subTotal ?? 0));
    const clean = round2(Math.min(Math.max(0, cnTaxable), maxTaxable));
    if (clean <= 0 || !cnReason.trim()) return;
    onCreateCreditNote(creditNoteTarget, clean, cnReason.trim(), cnMethod);
    setCnSuccessMsg(`Credit Note issued against Invoice ${creditNoteTarget.invoiceNumber} (Taxable Rs. ${formatAccountingNPR(clean)} + 13% VAT).`);
    setCreditNoteTarget(null);
  };

  const totalLabor = (currentJobCard.laborItems || []).reduce((acc, l) => acc + (l.totalAmount || 0), 0);
  const totalParts = (currentJobCard.partsRequested || []).reduce((acc, p) => acc + (p.totalAmount || 0), 0);
  const subTotal = totalLabor + totalParts;
  const estimatedVat = subTotal * 0.13;
  const grandTotal = subTotal + estimatedVat;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/40 backdrop-blur-[2px] p-3 sm:p-6 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl shadow-[0_24px_64px_-16px_rgba(16,24,40,0.18)] max-w-5xl w-full max-h-[92vh] flex flex-col border border-[#E8EBF0] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Header Bar */}
        <div className="bg-white border-b border-[#ECEEF2] px-6 py-4 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center space-x-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[#EEF2FF] border border-[#C7D2FE] text-[#2450e6] flex items-center justify-center shrink-0">
              <Wrench className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-[16px] font-bold text-[#111827] tracking-tight">
                  Job Card: <span className="font-mono text-[#2450e6]">{currentJobCard.jobCardNumber}</span>
                </h3>
                <span
                  className={`px-2 py-0.5 rounded-lg text-[10px] font-semibold border ${
                    isFreeService
                      ? 'bg-[#ECFDF3] text-[#15803D] border-[#BBF7D0]'
                      : 'bg-[#EEF2FF] text-[#2450e6] border-[#C7D2FE]'
                  }`}
                >
                  {isFreeService ? 'Free Service' : 'Paid Service'}
                </span>
                {isLocked ? (
                  <span className="px-2.5 py-0.5 rounded-lg text-[10px] font-bold bg-[#FEF2F2] text-[#DC2626] border border-[#FECACA] flex items-center space-x-1">
                    <Lock className="w-3 h-3" />
                    <span>Closed &amp; Locked</span>
                  </span>
                ) : (
                  <span className="px-2.5 py-0.5 rounded-lg text-[10px] font-semibold bg-[#ECFDF3] text-[#15803D] border border-[#BBF7D0]">
                    {currentJobCard.status}
                  </span>
                )}
              </div>
              <p className="text-xs text-[#6B7280] mt-0.5 truncate">
                {currentJobCard.vehicle.registrationNumber} • {currentJobCard.vehicle.brand} {currentJobCard.vehicle.model} • {currentJobCard.customerName}
              </p>
            </div>
          </div>

          <div className="flex items-center space-x-2 shrink-0">
            <button
              type="button"
              onClick={() => setIsPrintModalOpen(true)}
              className="h-9 px-3.5 bg-[#EEF2FF] hover:bg-[#EDE9FE] text-[#2450e6] border border-[#C7D2FE] rounded-xl text-xs font-semibold flex items-center space-x-1.5 transition whitespace-nowrap cursor-pointer"
              title="Print standard A4 Job Card & Estimate"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print A4 Job Card</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="w-9 h-9 rounded-xl border border-[#E5E7EB] bg-white hover:bg-[#F8F9FB] text-[#6B7280] hover:text-[#111827] flex items-center justify-center transition cursor-pointer"
              aria-label="Close job card modal"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Live Concurrent Edit Presence Banner */}
        {!isLocked && jobCardEditLock.isLockedByOther && (
          <div className="px-6 py-2.5 bg-white border-b border-[#ECEEF2] shrink-0">
            <RecordLockBanner
              isLockedByOther={jobCardEditLock.isLockedByOther}
              lockHolder={jobCardEditLock.lockHolder}
              canTakeOver={jobCardEditLock.canTakeOver}
              onTakeOver={jobCardEditLock.takeOverLock}
            />
          </div>
        )}

        {/* Immutability / Auto-Closed / Admin Re-Open Seal Banner */}
        {isLocked ? (
          <div className="bg-amber-50 border-b border-amber-200 px-6 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900">
            <div className="flex items-center space-x-2">
              <ShieldAlert className="w-4 h-4 text-amber-700 flex-shrink-0" />
              <span>
                <strong>Job Card Closed &amp; Locked:</strong>{' '}
                {latestInvoice
                  ? `Vehicle marked Delivered and IRD Tax Invoice ${latestInvoice.invoiceNumber} generated.`
                  : 'Line items and inspection are sealed.'}{' '}
                {isAdmin
                  ? 'Only an Administrator can re-open this closed Job Card.'
                  : 'Read-only — only an Admin can re-open this closed Job Card.'}
              </span>
            </div>
            <div className="flex items-center space-x-2">
              <div className="font-mono text-[10px] text-amber-800 bg-amber-100 px-2 py-0.5 rounded border border-amber-200">
                Seal: {currentJobCard.lockHash || 'SEALED-NPL'}
              </div>
              {isAdmin ? (
                <button
                  type="button"
                  onClick={() => setIsReopenModalOpen(true)}
                  className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white font-bold rounded-lg text-xs flex items-center space-x-1.5 transition whitespace-nowrap"
                >
                  <Unlock className="w-3.5 h-3.5" />
                  <span>Re-Open Job Card (Admin)</span>
                </button>
              ) : (
                <span className="px-2.5 py-1 bg-white border border-amber-300 text-amber-800 font-bold rounded-lg text-[11px] inline-flex items-center space-x-1">
                  <Lock className="w-3 h-3" />
                  <span>Admin Only to Re-Open</span>
                </span>
              )}
            </div>
          </div>
        ) : currentJobCard.reopenedByAdmin ? (
          <div className="bg-emerald-50 border-b border-emerald-200 px-6 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-900">
            <div className="flex items-center space-x-2">
              <RotateCcw className="w-4 h-4 text-emerald-600 flex-shrink-0" />
              <span>
                <strong>Re-Opened by Admin ({currentJobCard.reopenedBy} on {currentJobCard.reopenedAt ? new Date(currentJobCard.reopenedAt).toLocaleDateString() : 'Today'}):</strong>{' '}
                {currentJobCard.reopenReason || 'Authorized for modifications.'} Marking Delivered or generating a new invoice will automatically close &amp; lock this Job Card again.
              </span>
            </div>
            {latestInvoice && (
              <button
                type="button"
                onClick={() => handleStageChange('Delivered')}
                className="px-3 py-1.5 bg-[#2450e6] hover:bg-[#1735a3] text-white font-bold rounded-lg text-[11px] flex items-center space-x-1.5 transition whitespace-nowrap"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>Mark Delivered &amp; Close</span>
              </button>
            )}
          </div>
        ) : currentJobCard.status === 'Delivered' && !latestInvoice ? (
          <div className="bg-sky-50 border-b border-sky-200 px-6 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#2450e6]">
            <div className="flex items-center space-x-2">
              <CheckCircle2 className="w-4 h-4 text-[#0284C7] flex-shrink-0" />
              <span>
                <strong>Vehicle Marked Delivered:</strong> Generate the IRD Tax Invoice below to automatically close &amp; lock this Job Card (Admin-only reopen).
              </span>
            </div>
          </div>
        ) : null}

        {/* Sub Navigation Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-6 py-2.5 bg-slate-50 text-xs font-bold">
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { id: 'inspection', label: 'Vehicle & Inspection' },
              { id: 'parts', label: `Parts (${(currentJobCard.partsRequested || []).length})` },
              { id: 'labor', label: `Labor (${(currentJobCard.laborItems || []).length})` },
              { id: 'status', label: 'Bay & Status Lifecycle' }
            ].map(tab => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id as any)}
                className={`px-3.5 py-1.5 rounded-lg transition whitespace-nowrap ${
                  activeTab === tab.id
                    ? 'bg-[#2450e6] text-white'
                    : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex items-center space-x-2">
            {isLocked && isAdmin && (
              <button
                type="button"
                onClick={() => setIsReopenModalOpen(true)}
                className="px-3.5 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-bold flex items-center space-x-1.5 transition whitespace-nowrap"
              >
                <Unlock className="w-3.5 h-3.5" />
                <span>Re-Open (Admin)</span>
              </button>
            )}
            {!isLocked && (
              confirmSealStep ? (
                <div className="flex items-center space-x-1.5">
                  <button
                    type="button"
                    onClick={handleLockJobCard}
                    className="px-3 py-1.5 bg-[#DC2626] hover:bg-red-700 text-white rounded-lg text-xs font-bold flex items-center space-x-1.5 transition whitespace-nowrap"
                  >
                    <Lock className="w-3.5 h-3.5" />
                    <span>Confirm Close &amp; Lock</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmSealStep(false)}
                    className="px-2.5 py-1.5 bg-white border border-slate-200 text-slate-600 hover:bg-slate-100 rounded-lg text-xs font-semibold transition whitespace-nowrap"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={handleLockJobCard}
                  className="px-3.5 py-1.5 bg-[#DC2626] hover:bg-red-700 text-white rounded-lg text-xs font-bold flex items-center space-x-1.5 transition whitespace-nowrap"
                  title="Locks this job card so other users cannot edit it. Only Admin can re-open."
                >
                  <Lock className="w-3.5 h-3.5" />
                  <span>Seal &amp; Lock Job Card</span>
                </button>
              )
            )}
          </div>
        </div>

        {/* Modal Body Content */}
        <div className="p-6 overflow-y-auto flex-1 space-y-4 text-xs">
          {/* Inline Ready-for-Billing / Customer SMS Dispatch Banner */}
          {readyBannerMsg && (
            <div className="p-3.5 bg-[#F0FDF4] border border-[#BBF7D0] rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start space-x-2.5 text-[#14532D]">
                <CheckCircle2 className="w-4 h-4 text-[#16A34A] flex-shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold text-xs">{readyBannerMsg}</p>
                  <p className="text-[11px] text-[#166534] mt-0.5">
                    Pickup notification logged. Send instant SMS or WhatsApp to the customer contact entered on this Job Card:
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 flex-shrink-0">
                <a
                  href={`sms:${(currentJobCard.customerPhone || '').replace(/[^0-9+]/g, '')}?body=${encodeURIComponent(buildReadyPickupSmsText(currentJobCard))}`}
                  className="px-3 py-1.5 bg-[#2450e6] hover:bg-[#1d42c4] text-white rounded-lg text-[11px] font-bold inline-flex items-center space-x-1.5 transition"
                >
                  <Send className="w-3 h-3" />
                  <span>SMS Customer ({currentJobCard.customerPhone})</span>
                </a>
                <a
                  href={`https://wa.me/${(currentJobCard.customerPhone || '').replace(/[^0-9]/g, '')}?text=${encodeURIComponent(buildReadyPickupSmsText(currentJobCard))}`}
                  target="_blank"
                  rel="noreferrer"
                  className="px-2.5 py-1.5 bg-[#16A34A] hover:bg-[#15803D] text-white rounded-lg text-[11px] font-bold inline-flex items-center space-x-1 transition"
                >
                  <MessageSquare className="w-3 h-3" />
                  <span>WhatsApp</span>
                </a>
                <button
                  type="button"
                  onClick={() => setReadyBannerMsg(null)}
                  className="p-1 text-[#166534] hover:text-[#14532D]"
                  aria-label="Dismiss banner"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {cnSuccessMsg && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl flex items-center justify-between text-xs text-rose-900">
              <span className="font-semibold">{cnSuccessMsg}</span>
              <button type="button" onClick={() => setCnSuccessMsg(null)} className="text-rose-600 hover:text-rose-800">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* TAB 1: INSPECTION */}
          {activeTab === 'inspection' && (
            <div className="space-y-4">
              {/* Workshop Action Buttons Bar */}
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 p-3.5 bg-gradient-to-r from-indigo-50 to-purple-50 border border-indigo-200/80 rounded-xl shadow-xs">
                <div>
                  <h5 className="text-xs font-bold text-slate-900 flex items-center space-x-1.5">
                    <Wrench className="w-4 h-4 text-indigo-600" />
                    <span>Vehicle & Inspection Quick Operations</span>
                  </h5>
                  <p className="text-[11px] text-slate-600 mt-0.5">
                    View comprehensive multi-visit repair history or prepare accident repair quotations for customer appraisal.
                  </p>
                </div>
                <div className="flex items-center space-x-2 w-full sm:w-auto">
                  <button
                    type="button"
                    onClick={() => setIsServiceHistoryOpen(true)}
                    className="flex-1 sm:flex-initial px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold flex items-center justify-center space-x-1.5 shadow-sm transition"
                  >
                    <History className="w-4 h-4" />
                    <span>Display Service History</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsAccidentQuotationOpen(true)}
                    className="flex-1 sm:flex-initial px-3.5 py-2 bg-purple-600 hover:bg-purple-700 text-white rounded-xl text-xs font-bold flex items-center justify-center space-x-1.5 shadow-sm transition"
                  >
                    <FileSpreadsheet className="w-4 h-4" />
                    <span>Create Accident Quotation</span>
                  </button>
                </div>
              </div>

              {/* Primary Intake Specs Card */}
              <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-3">
                <div className="flex items-center justify-between pb-2 border-b border-slate-200">
                  <div className="flex items-center space-x-2">
                    <Car className="w-4 h-4 text-indigo-600" />
                    <span className="font-bold text-slate-900 text-sm">Vehicle Check-in & Technical Specs</span>
                  </div>
                  {!isLocked && (
                    <button
                      onClick={() => setIsEditingInspection(!isEditingInspection)}
                      className="px-2.5 py-1 bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 rounded-lg text-xs font-semibold flex items-center space-x-1 shadow-sm"
                    >
                      <Edit3 className="w-3.5 h-3.5 text-indigo-600" />
                      <span>{isEditingInspection ? 'Cancel Edit' : 'Edit All Details'}</span>
                    </button>
                  )}
                </div>

                {isEditingInspection && !isLocked ? (
                  <form onSubmit={handleSaveInspection} className="space-y-3 bg-white p-4 rounded-xl border border-indigo-200 shadow-sm">
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                      <div>
                        <label className="block text-[10px] font-bold text-slate-700 mb-1">Customer Full Name *</label>
                        <input
                          type="text"
                          value={editCustomerName}
                          onChange={e => setEditCustomerName(e.target.value)}
                          className="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs outline-none focus:ring-1 focus:ring-indigo-500"
                          required
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-700 mb-1">Customer Phone *</label>
                        <input
                          type="text"
                          value={editCustomerPhone}
                          onChange={e => setEditCustomerPhone(e.target.value)}
                          className="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs font-mono outline-none focus:ring-1 focus:ring-indigo-500"
                          required
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-700 mb-1">Registration Number *</label>
                        <input
                          type="text"
                          value={editReg}
                          onChange={e => setEditReg(e.target.value.toUpperCase())}
                          className="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs font-mono font-bold uppercase outline-none focus:ring-1 focus:ring-indigo-500"
                          required
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-700 mb-1">Make / Brand *</label>
                        <input
                          type="text"
                          value={editBrand}
                          onChange={e => setEditBrand(e.target.value)}
                          className="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs outline-none focus:ring-1 focus:ring-indigo-500"
                          required
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-700 mb-1">Vehicle Model *</label>
                        <input
                          type="text"
                          value={editModel}
                          onChange={e => setEditModel(e.target.value)}
                          className="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs outline-none focus:ring-1 focus:ring-indigo-500"
                          required
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <DualCalendarPicker
                          label="Arrival Date (B.S. & A.D. Synced) *"
                          valueAd={editArrivalDate}
                          onChangeAd={(ad) => setEditArrivalDate(ad)}
                          compact
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-700 mb-1">Service Billing Mode *</label>
                        <select
                          value={editServiceBillingType}
                          onChange={(e) => setEditServiceBillingType(e.target.value as 'Paid Service' | 'Free Service')}
                          className="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs font-bold outline-none focus:ring-1 focus:ring-[#2450e6]"
                        >
                          <option value="Paid Service">Paid Service</option>
                          <option value="Free Service">Free Service</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-700 mb-1">Entry Time *</label>
                        <input
                          type="text"
                          value={editEntryTime}
                          onChange={e => setEditEntryTime(e.target.value)}
                          placeholder="09:30 AM"
                          className="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs outline-none focus:ring-1 focus:ring-indigo-500"
                          required
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-700 mb-1">Odometer Reading (km) *</label>
                        <input
                          type="number"
                          value={editOdo}
                          onChange={e => setEditOdo(parseInt(e.target.value) || 0)}
                          className="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs font-mono outline-none focus:ring-1 focus:ring-indigo-500"
                          required
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-700 mb-1">VIN / Chassis Number *</label>
                        <input
                          type="text"
                          value={editVin}
                          onChange={e => setEditVin(e.target.value.toUpperCase())}
                          className="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs font-mono uppercase outline-none focus:ring-1 focus:ring-indigo-500"
                          required
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-700 mb-1">Engine Number *</label>
                        <input
                          type="text"
                          value={editEngineNo}
                          onChange={e => setEditEngineNo(e.target.value.toUpperCase())}
                          className="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs font-mono uppercase outline-none focus:ring-1 focus:ring-indigo-500"
                          required
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-700 mb-1">Fuel Level (%)</label>
                        <input
                          type="number"
                          min="0"
                          max="100"
                          value={editFuel}
                          onChange={e => setEditFuel(parseInt(e.target.value) || 0)}
                          className="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs outline-none focus:ring-1 focus:ring-indigo-500"
                          required
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-700 mb-1">Coupon / Promo Code</label>
                        <input
                          type="text"
                          value={editCouponNumber}
                          onChange={e => setEditCouponNumber(e.target.value.toUpperCase())}
                          placeholder="e.g. MONSOON2026, FESTIVE10"
                          className="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs font-mono font-bold uppercase outline-none focus:ring-1 focus:ring-indigo-500"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                      <div>
                        <label className="block text-[10px] font-bold text-slate-700 mb-1">Coupon Notes / Discount Terms</label>
                        <textarea
                          rows={2}
                          value={editCouponNotes}
                          onChange={e => setEditCouponNotes(e.target.value)}
                          placeholder="Optional terms for applied coupon (e.g. 10% off labor, free wash voucher)"
                          className="w-full border border-slate-300 rounded-lg p-2 text-xs outline-none focus:ring-1 focus:ring-indigo-500"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-700 mb-1">Customer Reported Complaints / Scope</label>
                        <textarea
                          rows={2}
                          value={editRemarks}
                          onChange={e => setEditRemarks(e.target.value)}
                          placeholder="Specific sounds, symptoms, or diagnostic scopes requested"
                          className="w-full border border-slate-300 rounded-lg p-2 text-xs outline-none focus:ring-1 focus:ring-indigo-500"
                        />
                      </div>
                    </div>

                    <div className="flex justify-end space-x-2 pt-2 border-t border-slate-100">
                      <button
                        type="button"
                        onClick={() => setIsEditingInspection(false)}
                        className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-lg text-xs"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        className="px-4 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-lg text-xs flex items-center space-x-1 shadow-sm"
                      >
                        <Save className="w-3.5 h-3.5" />
                        <span>Save All Details</span>
                      </button>
                    </div>
                  </form>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div>
                      <span className="text-slate-400 block text-[10px] font-bold uppercase">Customer</span>
                      <span className="font-bold text-slate-800">{currentJobCard.customerName}</span>
                      <span className="text-slate-500 block font-mono">{currentJobCard.customerPhone}</span>
                    </div>
                    <div>
                      <span className="text-slate-400 block text-[10px] font-bold uppercase">Vehicle & Reg</span>
                      <span className="font-mono font-bold text-slate-800">{currentJobCard.vehicle.registrationNumber}</span>
                      <span className="text-slate-500 block">{currentJobCard.vehicle.brand || currentJobCard.vehicle.make} {currentJobCard.vehicle.model}</span>
                    </div>
                    <div>
                      <span className="text-slate-400 block text-[10px] font-bold uppercase">Odometer & Fuel</span>
                      <span className="font-bold text-slate-800 font-mono">{(currentJobCard.vehicle?.odometerReading || 0).toLocaleString()} km</span>
                      <span className="text-slate-500 block">Fuel Level: {currentJobCard.inspection?.fuelLevel ?? 50}%</span>
                    </div>
                    <div>
                      <span className="text-slate-400 block text-[10px] font-bold uppercase">Arrival &amp; Entry</span>
                      <span className="font-bold text-slate-800">
                        {currentJobCard.arrivalDate || currentJobCard.createdAt.slice(0, 10)} (AD)
                      </span>
                      <span className="text-[#0284C7] block font-mono text-[10px] font-semibold">
                        B.S. {adToBs(currentJobCard.arrivalDate || currentJobCard.createdAt.slice(0, 10)).formatted} · {currentJobCard.entryTime || '09:30 AM'}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400 block text-[10px] font-bold uppercase">VIN / Chassis #</span>
                      <span className="font-mono font-bold text-slate-800">{currentJobCard.vehicle.vinNumber || currentJobCard.vehicle.chassisNumber || 'N/A'}</span>
                    </div>
                    <div>
                      <span className="text-slate-400 block text-[10px] font-bold uppercase">Engine Number</span>
                      <span className="font-mono font-bold text-slate-800">{currentJobCard.vehicle.engineNumber || 'N/A'}</span>
                    </div>
                    <div>
                      <span className="text-slate-400 block text-[10px] font-bold uppercase">Bay &amp; Tech</span>
                      {!isLocked && modalBayOptions.length > 0 ? (
                        <div className="space-y-1">
                          <select
                            value={currentJobCard.bayNumber || ''}
                            onChange={(e) => handleReassignBay(e.target.value)}
                            className="w-full max-w-[200px] border border-slate-300 rounded-md px-2 py-0.5 text-[11px] font-bold text-[#0284C7] bg-white focus:outline-none focus:ring-1 focus:ring-[#2450e6]"
                          >
                            {!modalBayOptions.some((o) => o.label === currentJobCard.bayNumber) && currentJobCard.bayNumber && (
                              <option value={currentJobCard.bayNumber}>{currentJobCard.bayNumber}</option>
                            )}
                            {modalBayOptions.map((o) => (
                              <option
                                key={o.bay.id}
                                value={o.label}
                                disabled={o.effectiveStatus === 'Maintenance' || o.effectiveStatus === 'Occupied'}
                              >
                                {o.label}
                                {o.effectiveStatus === 'Maintenance'
                                  ? ' (Maintenance)'
                                  : o.effectiveStatus === 'Occupied'
                                  ? ' (Occupied)'
                                  : o.effectiveStatus === 'Current'
                                  ? ' (Assigned)'
                                  : ' (Available)'}
                              </option>
                            ))}
                          </select>
                          {modalBayOptions.some((o) => o.isCurrentBay && o.effectiveStatus === 'Maintenance') && (
                            <span className="inline-block text-[10px] font-semibold text-rose-700 bg-rose-50 border border-rose-200 px-1.5 py-0.5 rounded">
                              Bay under maintenance — reassign to an available bay
                            </span>
                          )}
                        </div>
                      ) : (
                        <span className="font-bold text-[#0284C7]">{currentJobCard.bayNumber}</span>
                      )}
                      <span className="text-slate-500 block">{currentJobCard.assignedTechnicianName || 'Unassigned'}</span>
                    </div>
                    <div>
                      <span className="text-slate-400 block text-[10px] font-bold uppercase">Service Type &amp; Mode</span>
                      <span className="font-bold text-slate-800 block">{currentJobCard.serviceType}</span>
                      {!isLocked ? (
                        <div className="mt-1 inline-flex rounded border border-[#E2E8F0] overflow-hidden">
                          <button
                            type="button"
                            onClick={() => handleToggleServiceBillingType('Paid Service')}
                            className={`px-2 py-0.5 text-[10px] font-bold transition ${
                              !isFreeService ? 'bg-[#2450e6] text-white' : 'bg-white text-[#64748B] hover:bg-[#F1F5F9]'
                            }`}
                          >
                            Paid
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleServiceBillingType('Free Service')}
                            className={`px-2 py-0.5 text-[10px] font-bold transition ${
                              isFreeService ? 'bg-[#16A34A] text-white' : 'bg-white text-[#64748B] hover:bg-[#F1F5F9]'
                            }`}
                          >
                            Free
                          </button>
                        </div>
                      ) : (
                        <span className={`inline-block mt-1 px-2 py-0.5 rounded text-[10px] font-bold ${isFreeService ? 'bg-emerald-50 text-[#16A34A]' : 'bg-sky-50 text-[#0284C7]'}`}>
                          {currentJobCard.serviceBillingType || 'Paid Service'}
                        </span>
                      )}
                    </div>
                    {currentJobCard.couponNumber && (
                      <div className="col-span-2 bg-amber-50 border border-amber-200 rounded-lg p-2">
                        <span className="text-[10px] font-bold text-amber-800 uppercase flex items-center space-x-1">
                          <Tag className="w-3 h-3 text-amber-600" />
                          <span>Applied Coupon: {currentJobCard.couponNumber}</span>
                        </span>
                        {currentJobCard.couponNotes && (
                          <p className="text-[11px] text-amber-900 mt-0.5">{currentJobCard.couponNotes}</p>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Service History & Next Service Due Card */}
              <div className="bg-indigo-50/70 border border-indigo-200 rounded-xl p-4">
                <div className="flex items-center space-x-2 mb-2">
                  <History className="w-4 h-4 text-indigo-700" />
                  <h4 className="font-bold text-indigo-950 text-xs uppercase tracking-wide">Vehicle Service History & Next Due Status</h4>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="bg-white p-3 rounded-lg border border-indigo-100">
                    <span className="text-[10px] font-bold text-slate-400 uppercase block">Last Service Performed</span>
                    <p className="font-bold text-slate-800">
                      {currentJobCard.lastServiceDate ? `${currentJobCard.lastServiceDate} (${(currentJobCard.lastServiceKm || 0).toLocaleString()} km)` : 'First Recorded Intake at Workshop'}
                    </p>
                    <p className="text-slate-500 text-[11px] mt-0.5">
                      {currentJobCard.lastServiceSummary || 'Standard initial inspection and baseline service.'}
                    </p>
                  </div>
                  <div className="bg-white p-3 rounded-lg border border-indigo-100">
                    <span className="text-[10px] font-bold text-slate-400 uppercase block">Next Service Target</span>
                    <p className="font-bold text-indigo-900">
                      {currentJobCard.nextServiceDueDate ? `${currentJobCard.nextServiceDueDate} / ${(currentJobCard.nextServiceDueKm || 0).toLocaleString()} km` : '4 Months (120 Days) / 5,000 km after completion'}
                    </p>
                    <p className="text-emerald-700 text-[11px] font-semibold mt-0.5">
                      Recommended: Scheduled PMS with Synthetic Oil & Brake Inspection.
                    </p>
                  </div>
                </div>
              </div>

              {/* Complaints */}
              <div className="bg-white border border-slate-200 rounded-xl p-4">
                <h4 className="font-bold text-slate-900 mb-2">Customer Reported Complaints & Scope of Work:</h4>
                <div className="p-3 bg-slate-50 rounded-lg text-slate-700 font-medium leading-relaxed">
                  {currentJobCard.inspection?.generalRemarks || (currentJobCard.inspection?.customerVoiceComplaints || []).join('. ') || 'Standard maintenance service, engine oil replacement, brake inspection, suspension check, washing and interior vacuum.'}
                </div>
              </div>

              {/* Inventory belongings checklist */}
              <div className="bg-white border border-slate-200 rounded-xl p-4">
                <h4 className="font-bold text-slate-900 mb-2">Vehicle Belongings Checklist on Intake:</h4>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                  <div className="flex items-center space-x-1.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    <span>Spare Wheel Present</span>
                  </div>
                  <div className="flex items-center space-x-1.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    <span>Tool Kit & Jack</span>
                  </div>
                  <div className="flex items-center space-x-1.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    <span>Boot Mats & Stereo Face</span>
                  </div>
                  <div className="flex items-center space-x-1.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    <span>Blue Book / Registration Docs</span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: LABOR ITEMS */}
          {activeTab === 'labor' && (
            <div className="space-y-4">
              {!isLocked && (
                <div className="bg-[#F8FAFC] p-4 rounded-xl border border-[#E2E8F0] space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#E2E8F0]">
                    <span className="text-xs font-bold text-[#0F172A] flex items-center space-x-1.5">
                      <Wrench className="w-3.5 h-3.5 text-[#0EA5E9]" />
                      <span>Search Labor Tasks &amp; Fixed Price Book</span>
                    </span>
                    <div className="flex items-center space-x-2">
                      {isFreeService && (
                        <span className="text-[10px] font-bold text-[#16A34A] bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded">
                          Free Service: Only PMS 45-Point Waived (Other Labor Billable)
                        </span>
                      )}
                      <select
                        value={newLaborTechId}
                        onChange={(e) => setNewLaborTechId(e.target.value)}
                        className="bg-white border border-[#E2E8F0] rounded-lg px-2 py-1 text-[11px] font-medium text-[#0F172A]"
                        title="Assigned Technician for added labor tasks"
                      >
                        {technicians.map((t) => (
                          <option key={t.id} value={t.id}>
                            Tech: {t.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* Search Input + Explicit Search Button */}
                  <form onSubmit={handleSearchLabor} className="flex flex-col sm:flex-row gap-2">
                    <div className="relative flex-1">
                      <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={laborSearchInput}
                        onChange={(e) => setLaborSearchInput(e.target.value)}
                        placeholder="Enter Labor Task Code, Service Name, or Category (e.g. SRV-GEN-01, Brake, AC)..."
                        className="w-full bg-white border border-[#E2E8F0] rounded-lg pl-9 pr-3 py-2 text-xs font-medium text-[#0F172A] focus:ring-2 focus:ring-[#2450e6] outline-none"
                      />
                    </div>
                    <button
                      type="submit"
                      className="px-4 py-2 bg-[#2450e6] hover:bg-[#1d42c4] text-white rounded-lg font-bold text-xs flex items-center justify-center space-x-1.5 transition"
                    >
                      <Search className="w-3.5 h-3.5" />
                      <span>Search</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setLaborSearchInput('');
                        setLaborSearchTerm('');
                        setHasSearchedLabor(true);
                      }}
                      className="px-3 py-2 bg-white hover:bg-[#F1F5F9] text-[#0F172A] border border-[#E2E8F0] rounded-lg font-semibold text-xs transition"
                    >
                      Show All ({servicePrices.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowCustomLaborForm(!showCustomLaborForm)}
                      className="px-3 py-2 bg-white hover:bg-[#F1F5F9] text-[#2450e6] border border-[#E2E8F0] rounded-lg font-semibold text-xs transition"
                    >
                      {showCustomLaborForm ? 'Close Custom' : '+ Custom Task'}
                    </button>
                  </form>

                  {/* Optional Custom Labor Task Form */}
                  {showCustomLaborForm && (
                    <form onSubmit={handleAddCustomLabor} className="p-3 bg-white rounded-lg border border-[#E2E8F0] grid grid-cols-1 sm:grid-cols-4 gap-2">
                      <input
                        type="text"
                        value={customLaborCode}
                        onChange={(e) => setCustomLaborCode(e.target.value.toUpperCase())}
                        placeholder="Task Code (e.g. SRV-99)"
                        className="border border-[#E2E8F0] rounded-lg px-2.5 py-1.5 font-mono text-xs uppercase outline-none focus:ring-1 focus:ring-[#2450e6]"
                      />
                      <input
                        type="text"
                        value={customLaborDesc}
                        onChange={(e) => setCustomLaborDesc(e.target.value)}
                        placeholder="Custom Labor Description *"
                        className="sm:col-span-2 border border-[#E2E8F0] rounded-lg px-2.5 py-1.5 text-xs outline-none focus:ring-1 focus:ring-[#2450e6]"
                        required
                      />
                      <div className="flex gap-1.5">
                        <input
                          type="number"
                          min="0"
                          value={customLaborRate}
                          onChange={(e) => setCustomLaborRate(parseFloat(e.target.value) || 0)}
                          placeholder="NPR"
                          className="w-24 border border-[#E2E8F0] rounded-lg px-2 py-1.5 font-mono font-bold text-xs outline-none"
                        />
                        <button
                          type="submit"
                          className="flex-1 bg-[#2450e6] hover:bg-[#1d42c4] text-white rounded-lg font-bold text-xs px-2.5 py-1.5"
                        >
                          Add
                        </button>
                      </div>
                    </form>
                  )}

                  {/* Search Results Displayed Below with Add Button */}
                  {hasSearchedLabor && (
                    <div className="bg-white rounded-lg border border-[#E2E8F0] overflow-hidden">
                      <div className="px-3 py-2 bg-[#F1F5F9] border-b border-[#E2E8F0] flex items-center justify-between text-[11px]">
                        <span className="font-bold text-[#0F172A]">
                          Search Results ({laborSearchResults.length} labor tasks)
                        </span>
                        <button
                          type="button"
                          onClick={() => setHasSearchedLabor(false)}
                          className="text-[#64748B] hover:text-[#0F172A] font-semibold"
                        >
                          Clear Results
                        </button>
                      </div>
                      {laborSearchResults.length === 0 ? (
                        <div className="p-4 text-center text-[#64748B] text-xs">
                          No labor tasks found matching "{laborSearchTerm}". Try another code/name or click "+ Custom Task".
                        </div>
                      ) : (
                        <div className="max-h-56 overflow-y-auto divide-y divide-[#E2E8F0]">
                          {laborSearchResults.map((srv) => {
                            const standardPrice = srv.fixedPrice ?? srv.baseLaborRate;
                            const isWaivedPms = isFreeService && isFreeServicePmsLabor(srv.code, srv.name);
                            const effectivePrice = isWaivedPms ? 0 : standardPrice;
                            return (
                              <div
                                key={srv.id}
                                className="px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 hover:bg-[#F8FAFC] transition"
                              >
                                <div className="min-w-0">
                                  <div className="flex items-center space-x-2">
                                    <span className="font-mono font-bold text-[11px] px-1.5 py-0.5 rounded bg-sky-50 text-[#0284C7] border border-sky-200">
                                      {srv.code}
                                    </span>
                                    <span className="font-bold text-[#0F172A] text-xs">{srv.name}</span>
                                  </div>
                                  <span className="text-[10px] text-[#64748B]">{srv.category}</span>
                                </div>
                                <div className="flex items-center space-x-3">
                                  <div className="text-right">
                                    <span className="font-mono font-bold text-[#0F172A] block">
                                      Rs. {effectivePrice.toLocaleString()}
                                    </span>
                                    {isWaivedPms ? (
                                      <span className="text-[9px] text-[#16A34A] font-semibold">
                                        Free PMS Waiver <span className="line-through text-[#64748B]">Rs. {standardPrice.toLocaleString()}</span>
                                      </span>
                                    ) : isFreeService ? (
                                      <span className="text-[9px] text-[#64748B] font-medium">Billable Labor</span>
                                    ) : null}
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => handleAddLaborFromResult(srv)}
                                    className="px-3 py-1.5 bg-[#2450e6] hover:bg-[#1d42c4] text-white rounded-lg font-bold text-xs flex items-center space-x-1 transition"
                                  >
                                    <Plus className="w-3.5 h-3.5" />
                                    <span>Add</span>
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Assigned Labor Table */}
              <div className="bg-white rounded-xl border border-[#E2E8F0] overflow-hidden">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-[#F8FAFC] font-bold text-[#0F172A] border-b border-[#E2E8F0]">
                      <th className="p-3">Task Code</th>
                      <th className="p-3">Labor Task Name</th>
                      <th className="p-3">Assigned Tech</th>
                      <th className="p-3 text-right">Fixed Price (NPR)</th>
                      {!isLocked && <th className="p-3 text-center">Action</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0]">
                    {(currentJobCard.laborItems || []).length === 0 ? (
                      <tr>
                        <td colSpan={isLocked ? 4 : 5} className="p-6 text-center text-[#64748B]">
                          No labor tasks added yet. Search and add labor tasks from the price book above.
                        </td>
                      </tr>
                    ) : (
                      (currentJobCard.laborItems || []).map((l) => {
                        const isItemBilled = billedLaborSet.has(l.id);
                        return (
                          <tr key={l.id}>
                            <td className="p-3 font-mono font-bold text-[#0284C7]">{l.code || 'SRV'}</td>
                            <td className="p-3 font-semibold text-[#0F172A]">
                              <span>{l.description}</span>
                              {isItemBilled && (
                                <span className="ml-2 px-1.5 py-0.5 rounded text-[9px] font-bold bg-emerald-50 text-[#16A34A] border border-emerald-200">
                                  Already Billed
                                </span>
                              )}
                            </td>
                            <td className="p-3 text-[#64748B]">{l.technicianName || 'Workshop Tech'}</td>
                            <td className="p-3 text-right font-mono font-bold text-[#0F172A]">
                              Rs. {(l.totalAmount ?? l.ratePerHour ?? 0).toLocaleString()}
                            </td>
                            {!isLocked && (
                              <td className="p-3 text-center">
                                {isItemBilled ? (
                                  <span className="text-[10px] text-[#64748B] font-semibold">Locked</span>
                                ) : (
                                  <button
                                    onClick={() => handleRemoveLabor(l.id)}
                                    className="text-[#64748B] hover:text-[#DC2626] p-1"
                                    title="Remove unbilled labor task"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </td>
                            )}
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 3: SPARE PARTS REQUISITION */}
          {activeTab === 'parts' && (
            <div className="space-y-4">
              {!isLocked && (
                <div className="bg-[#F8FAFC] p-4 rounded-xl border border-[#E2E8F0] space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#E2E8F0]">
                    <span className="text-xs font-bold text-[#0F172A] flex items-center space-x-1.5">
                      <Package className="w-3.5 h-3.5 text-[#0EA5E9]" />
                      <span>Search Spare Parts by SKU, Part Number, or Name</span>
                    </span>
                    <span className="text-[10px] text-[#0284C7] bg-sky-50 font-bold px-2 py-0.5 rounded border border-sky-200">
                      Issuing Parts Auto-Deducts Spare Parts Master Stock
                    </span>
                  </div>

                  {/* Search Area + Explicit Search Button */}
                  <form onSubmit={handleSearchParts} className="flex flex-col sm:flex-row gap-2">
                    <div className="relative flex-1">
                      <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={partSearchInput}
                        onChange={(e) => setPartSearchInput(e.target.value)}
                        placeholder="Enter SKU, OEM Part Number, Barcode, or Part Name (e.g. HYU-FLT-01, Brake Pad)..."
                        className="w-full bg-white border border-[#E2E8F0] rounded-lg pl-9 pr-3 py-2 text-xs font-medium text-[#0F172A] focus:ring-2 focus:ring-[#2450e6] outline-none"
                      />
                    </div>
                    <button
                      type="submit"
                      className="px-4 py-2 bg-[#2450e6] hover:bg-[#1d42c4] text-white rounded-lg font-bold text-xs flex items-center justify-center space-x-1.5 transition"
                    >
                      <Search className="w-3.5 h-3.5" />
                      <span>Search</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPartSearchInput('');
                        setPartSearchTerm('');
                        setHasSearchedParts(true);
                      }}
                      className="px-3 py-2 bg-white hover:bg-[#F1F5F9] text-[#0F172A] border border-[#E2E8F0] rounded-lg font-semibold text-xs transition"
                    >
                      Show All ({availableParts.length})
                    </button>
                  </form>

                  {/* Search Results Displayed Below with Qty & Add Button */}
                  {hasSearchedParts && (
                    <div className="bg-white rounded-lg border border-[#E2E8F0] overflow-hidden">
                      <div className="px-3 py-2 bg-[#F1F5F9] border-b border-[#E2E8F0] flex items-center justify-between text-[11px]">
                        <span className="font-bold text-[#0F172A]">
                          Search Results ({partSearchResults.length} spare parts)
                        </span>
                        <button
                          type="button"
                          onClick={() => setHasSearchedParts(false)}
                          className="text-[#64748B] hover:text-[#0F172A] font-semibold"
                        >
                          Clear Results
                        </button>
                      </div>
                      {partSearchResults.length === 0 ? (
                        <div className="p-4 text-center text-[#64748B] text-xs">
                          No spare parts found matching "{partSearchTerm}". Check SKU or Part Number in Spare Parts Master.
                        </div>
                      ) : (
                        <div className="max-h-64 overflow-y-auto divide-y divide-[#E2E8F0]">
                          {partSearchResults.map((part) => {
                            const rowQty = partQtyById[part.id] || 1;
                            const outOfStock = part.currentStock <= 0 || part.currentStock < rowQty;
                            return (
                              <div
                                key={part.id}
                                className="px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 hover:bg-[#F8FAFC] transition"
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="font-mono font-bold text-[10px] px-1.5 py-0.5 rounded bg-sky-50 text-[#0284C7] border border-sky-200">
                                      SKU: {part.sku}
                                    </span>
                                    <span className="font-mono font-semibold text-[10px] px-1.5 py-0.5 rounded bg-[#F1F5F9] text-[#0F172A]">
                                      #{part.partNumber}
                                    </span>
                                    <span className="font-bold text-[#0F172A] text-xs">{part.name}</span>
                                  </div>
                                  <div className="flex flex-wrap items-center gap-2 mt-1 text-[10px] text-[#64748B]">
                                    <span>Rack: {part.rackLocation}</span>
                                    <span>·</span>
                                    <span
                                      className={`font-bold ${
                                        part.currentStock > 0 ? 'text-[#16A34A]' : 'text-[#DC2626]'
                                      }`}
                                    >
                                      Stock: {part.currentStock} {part.unit}
                                    </span>
                                  </div>
                                </div>

                                <div className="flex items-center space-x-2">
                                  <span className="font-mono font-bold text-[#0F172A] text-xs">
                                    Rs. {part.sellingPrice.toLocaleString()}
                                  </span>
                                  <input
                                    type="number"
                                    min="1"
                                    max={Math.max(1, part.currentStock)}
                                    value={rowQty}
                                    onChange={(e) =>
                                      setPartQtyById((prev) => ({
                                        ...prev,
                                        [part.id]: Math.max(1, parseInt(e.target.value) || 1)
                                      }))
                                    }
                                    className="w-14 bg-white border border-[#E2E8F0] rounded-lg px-2 py-1.5 font-mono font-bold text-xs text-center"
                                    title="Quantity to issue"
                                  />
                                  <button
                                    type="button"
                                    disabled={outOfStock}
                                    onClick={() => handleIssuePartFromResult(part)}
                                    className="px-3 py-1.5 bg-[#2450e6] hover:bg-[#1d42c4] disabled:bg-slate-300 disabled:cursor-not-allowed text-white rounded-lg font-bold text-xs flex items-center space-x-1 transition"
                                  >
                                    <Plus className="w-3.5 h-3.5" />
                                    <span>Add</span>
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Issued Parts Table */}
              <div className="bg-white rounded-xl border border-[#E2E8F0] overflow-hidden">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-[#F8FAFC] font-bold text-[#0F172A] border-b border-[#E2E8F0]">
                      <th className="p-3">SKU / Code</th>
                      <th className="p-3">Part Name</th>
                      <th className="p-3 text-center">Qty</th>
                      <th className="p-3 text-right">Unit Price</th>
                      <th className="p-3 text-right">Total (NPR)</th>
                      {!isLocked && <th className="p-3 text-center">Action</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0]">
                    {(currentJobCard.partsRequested || []).length === 0 ? (
                      <tr>
                        <td colSpan={isLocked ? 5 : 6} className="p-6 text-center text-[#64748B]">
                          No spare parts issued yet. Search above and click Add to issue parts &amp; update status to Ready for Billing.
                        </td>
                      </tr>
                    ) : (
                      (currentJobCard.partsRequested || []).map((p) => {
                        const isItemBilled = billedPartSet.has(p.id);
                        return (
                          <tr key={p.id}>
                            <td className="p-3 font-mono font-bold text-[#0284C7]">{p.partNumber}</td>
                            <td className="p-3 font-semibold text-[#0F172A]">
                              <span>{p.partName}</span>
                              {isItemBilled && (
                                <span className="ml-2 px-1.5 py-0.5 rounded text-[9px] font-bold bg-emerald-50 text-[#16A34A] border border-emerald-200">
                                  Already Billed
                                </span>
                              )}
                            </td>
                            <td className="p-3 text-center font-mono">{p.quantity}</td>
                            <td className="p-3 text-right font-mono">Rs. {p.unitPrice.toLocaleString()}</td>
                            <td className="p-3 text-right font-mono font-bold text-[#0F172A]">
                              Rs. {p.totalAmount.toLocaleString()}
                            </td>
                            {!isLocked && (
                              <td className="p-3 text-center">
                                {isItemBilled ? (
                                  <span className="text-[10px] text-[#64748B] font-semibold">Locked</span>
                                ) : (
                                  <button
                                    onClick={() => handleRemovePart(p.id)}
                                    className="text-[#64748B] hover:text-[#DC2626] p-1"
                                    title="Remove unbilled part & restore stock"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </td>
                            )}
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 4: BAY & STATUS LIFECYCLE + OWNER READY SMS NOTIFICATION */}
          {activeTab === 'status' && (
            <div className="space-y-4">
              <div>
                <h4 className="font-bold text-[#0F172A] mb-1">Automatic Bay &amp; Workflow Stage Lifecycle</h4>
                <p className="text-[#64748B] text-xs mb-3">
                  Once the vehicle is marked <strong>Delivered</strong> and an <strong>IRD Tax Invoice</strong> is generated, the Job Card automatically closes &amp; locks so only an Administrator can reopen it.
                </p>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {STAGES.map((st) => {
                    const isCurrent = currentJobCard.status === st;
                    return (
                      <button
                        key={st}
                        type="button"
                        disabled={isLocked}
                        onClick={() => handleStageChange(st)}
                        className={`p-3 rounded-xl border text-left font-bold transition flex items-center justify-between ${
                          isCurrent
                            ? 'bg-[#2450e6] text-white border-[#2450e6]'
                            : 'bg-white text-[#0F172A] border-[#E2E8F0] hover:bg-[#F1F5F9]'
                        } ${isLocked ? 'cursor-not-allowed opacity-60' : ''}`}
                      >
                        <span>{st}</span>
                        {isCurrent && <CheckCircle2 className="w-4 h-4 text-[#0EA5E9]" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="p-4 bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl flex flex-wrap items-center justify-between gap-3">
                <div>
                  <span className="font-bold text-[#0F172A] block">Current Bay Allocation</span>
                  <p className="text-[#0284C7] font-semibold mt-0.5">{currentJobCard.bayNumber || 'Unassigned'}</p>
                  <p className="text-[#64748B] text-[11px]">
                    Lead Technician: {currentJobCard.assignedTechnicianName || 'Workshop Lead'}
                  </p>
                </div>
                <span
                  className={`px-2.5 py-1 rounded text-[11px] font-bold border ${
                    currentJobCard.status === 'Ready for Billing' || currentJobCard.status === 'Delivered'
                      ? 'bg-emerald-50 text-[#16A34A] border-emerald-200'
                      : 'bg-sky-50 text-[#0284C7] border-sky-200'
                  }`}
                >
                  Bay Status:{' '}
                  {currentJobCard.status === 'Ready for Billing' || currentJobCard.status === 'Delivered'
                    ? 'Available (Released)'
                    : 'Occupied (Active Service)'}
                </span>
              </div>

              {/* Vehicle Ready & Pickup SMS / Message Dispatch Panel */}
              <div className="p-4 bg-white border border-[#E2E8F0] rounded-xl space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#E2E8F0]">
                  <div className="flex items-center space-x-2">
                    <Send className="w-4 h-4 text-[#0EA5E9]" />
                    <h5 className="font-bold text-[#0F172A]">Vehicle Ready &amp; Pickup SMS Notification</h5>
                  </div>
                  {currentJobCard.readyNotificationSentAt && (
                    <span className="text-[10px] font-semibold text-[#16A34A] bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded">
                      Last Notified: {new Date(currentJobCard.readyNotificationSentAt).toLocaleString()}
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[10px] font-bold text-[#64748B] uppercase mb-1">
                      Customer Name (From Job Card Entry)
                    </label>
                    <input
                      type="text"
                      value={currentJobCard.customerName}
                      readOnly
                      className="w-full bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg px-2.5 py-1.5 text-xs font-semibold text-[#0F172A]"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-[#64748B] uppercase mb-1">
                      Customer Contact Number (Synced with Job Card &amp; Garage)
                    </label>
                    <input
                      type="text"
                      value={currentJobCard.customerPhone}
                      readOnly
                      className="w-full bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg px-2.5 py-1.5 font-mono text-xs font-bold text-[#2450e6]"
                    />
                  </div>
                </div>

                <div className="p-2.5 bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg text-[11px] text-[#0F172A]">
                  <span className="block text-[10px] font-bold text-[#64748B] uppercase mb-1">SMS Message Preview</span>
                  {buildReadyPickupSmsText(currentJobCard)}
                </div>

                {smsSentConfirmation && (
                  <div className="p-2 bg-emerald-50 border border-emerald-200 rounded-lg text-[11px] font-semibold text-[#16A34A]">
                    {smsSentConfirmation}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onTriggerReadyNotification?.(currentJobCard);
                      setSmsSentConfirmation(
                        `Ready-for-pickup notification logged for ${currentJobCard.customerName} (${currentJobCard.customerPhone}).`
                      );
                    }}
                    className="px-3.5 py-2 bg-[#2450e6] hover:bg-[#1d42c4] text-white rounded-lg text-xs font-bold inline-flex items-center space-x-1.5 transition"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Send Ready Notification</span>
                  </button>
                  <a
                    href={`sms:${(currentJobCard.customerPhone || '').replace(/[^0-9+]/g, '')}?body=${encodeURIComponent(buildReadyPickupSmsText(currentJobCard))}`}
                    className="px-3.5 py-2 bg-[#2450e6] hover:bg-[#1d42c4] text-white rounded-lg text-xs font-bold inline-flex items-center space-x-1.5 transition"
                  >
                    <Phone className="w-3.5 h-3.5" />
                    <span>SMS Customer ({currentJobCard.customerPhone})</span>
                  </a>
                  <a
                    href={`https://wa.me/${(currentJobCard.customerPhone || '').replace(/[^0-9]/g, '')}?text=${encodeURIComponent(buildReadyPickupSmsText(currentJobCard))}`}
                    target="_blank"
                    rel="noreferrer"
                    className="px-3 py-2 bg-[#16A34A] hover:bg-[#15803D] text-white rounded-lg text-xs font-bold inline-flex items-center space-x-1.5 transition"
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    <span>WhatsApp Customer</span>
                  </a>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Bottom Financial & Action Bar */}
        <div className="bg-[#F8FAFC] border-t border-[#E2E8F0] px-6 py-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-5">
            <div>
              <span className="text-[10px] text-[#64748B] font-bold uppercase block">Spares Subtotal</span>
              <span className="font-mono font-bold text-[#0F172A]">Rs. {totalParts.toLocaleString()}</span>
            </div>
            <div>
              <span className="text-[10px] text-[#64748B] font-bold uppercase block">Labor Subtotal</span>
              <span className="font-mono font-bold text-[#0F172A]">Rs. {totalLabor.toLocaleString()}</span>
            </div>
            <div>
              <span className="text-[10px] text-[#0284C7] font-bold uppercase block">Nepal 13% VAT</span>
              <span className="font-mono font-bold text-[#0284C7]">Rs. {Math.round(estimatedVat).toLocaleString()}</span>
            </div>
            <div className="pl-4 border-l border-[#CBD5E1]">
              <span className="text-[10px] text-[#64748B] font-bold uppercase block">Estimated Gross Bill</span>
              <span className="font-mono font-black text-base text-[#0F172A]">
                Rs. {Math.round(grandTotal).toLocaleString()}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {latestInvoice ? (
              <>
                <div className="text-right hidden sm:block mr-1">
                  <span
                    className={`text-[10px] font-bold uppercase block ${
                      latestInvoice.status === 'Paid' ? 'text-[#16A34A]' : 'text-[#F59E0B]'
                    }`}
                  >
                    {latestInvoice.status === 'Paid' ? 'Paid & Settled Invoice' : `Invoice ${latestInvoice.status}`}
                    {jcRegularInvoices.length > 1 ? ` (${jcRegularInvoices.length} Bills)` : ''}
                  </span>
                  <span className="text-[11px] text-[#64748B] font-mono">
                    #{latestInvoice.invoiceNumber}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    if (onViewInvoice) {
                      onViewInvoice(latestInvoice);
                    }
                  }}
                  className="px-4 py-2 bg-[#16A34A] hover:bg-[#15803D] text-white rounded-xl text-xs font-bold transition flex items-center space-x-1.5"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>View Invoice ({latestInvoice.invoiceNumber})</span>
                </button>

                {onCreateCreditNote && (
                  <button
                    type="button"
                    onClick={() => handleOpenCreditNoteModal(latestInvoice)}
                    className="px-3.5 py-2 bg-rose-50 hover:bg-rose-100 text-[#DC2626] border border-rose-200 rounded-xl text-xs font-bold transition flex items-center space-x-1.5"
                    title="Issue a Sales Invoice Credit Note (separate from Purchase Orders)"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Add Credit Note</span>
                  </button>
                )}

                {hasPaidInvoice && !isLocked && hasUnbilledAdditions && (
                  <button
                    type="button"
                    onClick={() => handleProceedToTaxInvoice(true)}
                    className="px-4 py-2 bg-[#2450e6] hover:bg-[#1d42c4] text-white rounded-xl text-xs font-bold transition flex items-center space-x-1.5"
                    title="Previous paid invoice stays Paid; updates stage to Ready for Billing, sends Ready SMS, and generates a separate new invoice for newly added items"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>
                      Separate Invoice ({unbilledLaborItems.length + unbilledPartItems.length} New Items)
                    </span>
                  </button>
                )}
              </>
            ) : !isLocked ? (
              !isIrdMode ? (
                <button
                  type="button"
                  onClick={() => {
                    if (onPrepareEstimateBillAndGatePass) {
                      onPrepareEstimateBillAndGatePass(currentJobCard);
                    }
                  }}
                  className="px-5 py-2.5 bg-[#2450e6] hover:bg-[#1d42c4] text-white rounded-lg text-xs font-bold transition flex items-center space-x-1.5 whitespace-nowrap"
                  title="Non-IRD Mode: Prepare 13% VAT-Included Estimate Bill and Vehicle Gate Pass without generating an electronic IRD tax invoice"
                >
                  <FileText className="w-4 h-4 text-[#0EA5E9]" />
                  <span>Prepare Estimate Bill (VAT Incl.) &amp; Gate Pass</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => handleProceedToTaxInvoice(false)}
                  className="px-5 py-2.5 bg-[#2450e6] hover:bg-[#1d42c4] text-white rounded-lg text-xs font-bold transition flex items-center space-x-1.5 whitespace-nowrap"
                >
                  <FileText className="w-4 h-4" />
                  <span>Proceed to IRD Tax Invoice</span>
                </button>
              )
            ) : (
              <span className="px-3.5 py-2 bg-amber-50 border border-amber-200 text-amber-800 rounded-lg text-xs font-bold inline-flex items-center space-x-1.5">
                <Lock className="w-3.5 h-3.5" />
                <span>Closed &amp; Locked</span>
              </span>
            )}
          </div>
        </div>
      </div>

      {/* DIRECT SALES INVOICE CREDIT NOTE MODAL (DISTINCT FROM PURCHASE ORDERS) */}
      {creditNoteTarget && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-[#0F172A]/40 backdrop-blur-[2px] p-4"
          onClick={() => setCreditNoteTarget(null)}
        >
          <div
            className="bg-white rounded-2xl shadow-[0_24px_64px_-16px_rgba(16,24,40,0.18)] max-w-md w-full border border-[#E8EBF0] overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-white border-b border-[#ECEEF2] px-6 py-4 flex items-center justify-between gap-3">
              <div className="flex items-center space-x-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-[#DC2626] flex items-center justify-center shrink-0">
                  <RotateCcw className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h4 className="text-[15px] font-bold text-[#111827] tracking-tight truncate">Add Credit Note on Invoice</h4>
                  <p className="text-xs text-[#6B7280] mt-0.5 truncate">
                    Sales Invoice Credit Note · Ref #{creditNoteTarget.invoiceNumber}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setCreditNoteTarget(null)}
                aria-label="Close credit note dialog"
                className="w-9 h-9 rounded-xl border border-[#E5E7EB] bg-white hover:bg-[#F8F9FB] text-[#6B7280] hover:text-[#111827] flex items-center justify-center transition shrink-0 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSubmitCreditNote}>
              <div className="p-6 bg-[#F8F9FB] space-y-3.5 text-xs">
                <div className="p-3 bg-white border border-[#E8EBF0] rounded-xl flex items-center justify-between">
                  <span className="text-[#6B7280] font-medium">Original Taxable Value</span>
                  <span className="font-mono font-bold text-[#111827]">
                    NPR {formatAccountingNPR(Math.abs(Number(creditNoteTarget.taxableAmount ?? creditNoteTarget.subTotal ?? 0)))}
                  </span>
                </div>
                <div className="p-4 bg-white border border-[#E8EBF0] rounded-xl space-y-3.5">
                  <div>
                    <label className="block font-semibold text-[#374151] mb-1.5">Credit Note Taxable Amount (NPR) *</label>
                    <input
                      type="number"
                      min="1"
                      max={Math.abs(Number(creditNoteTarget.taxableAmount ?? creditNoteTarget.subTotal ?? 0))}
                      step="0.01"
                      value={cnTaxable}
                      onChange={(e) => setCnTaxable(parseFloat(e.target.value) || 0)}
                      className="w-full border border-[#E5E7EB] rounded-xl px-3 py-2 font-mono font-bold text-[#111827] bg-white focus:border-[#2450e6] focus:ring-2 focus:ring-[#2450e6]/15 outline-none"
                      required
                    />
                    <p className="text-[11px] text-[#6B7280] mt-1.5 font-mono">
                      13% VAT Reversal: NPR {formatAccountingNPR(round2(cnTaxable * 0.13))} · Gross Credit: NPR {formatAccountingNPR(round2(cnTaxable * 1.13))}
                    </p>
                  </div>
                  <div>
                    <label className="block font-semibold text-[#374151] mb-1.5">Refund / Adjustment Mode</label>
                    <select
                      value={cnMethod}
                      onChange={(e) => setCnMethod(e.target.value as NepalPaymentMethod)}
                      className="w-full border border-[#E5E7EB] rounded-xl px-3 py-2 bg-white text-[#111827] outline-none focus:border-[#2450e6] focus:ring-2 focus:ring-[#2450e6]/15"
                    >
                      <option value="Cash">Cash Refund</option>
                      <option value="Fonepay">Fonepay</option>
                      <option value="ConnectIPS">ConnectIPS</option>
                      <option value="Bank Transfer">Bank Transfer</option>
                      <option value="eSewa">eSewa</option>
                      <option value="Khalti">Khalti</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-[#374151] mb-1.5">Reason for Credit Note *</label>
                    <textarea
                      rows={2}
                      value={cnReason}
                      onChange={(e) => setCnReason(e.target.value)}
                      className="w-full border border-[#E5E7EB] rounded-xl px-3 py-2 bg-white text-[#111827] outline-none focus:border-[#2450e6] focus:ring-2 focus:ring-[#2450e6]/15"
                      required
                    />
                  </div>
                </div>
              </div>
              <div className="px-6 py-4 bg-white border-t border-[#ECEEF2] flex justify-end space-x-2.5">
                <button
                  type="button"
                  onClick={() => setCreditNoteTarget(null)}
                  className="h-9 px-4 border border-[#E5E7EB] bg-white rounded-xl text-xs font-semibold text-[#374151] hover:bg-[#F8F9FB] transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="h-9 px-5 bg-[#DC2626] hover:bg-[#B91C1C] text-white rounded-xl text-xs font-semibold shadow-xs transition cursor-pointer"
                >
                  Issue Sales Credit Note
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ADMIN RE-OPEN MODAL */}
      {isReopenModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/40 backdrop-blur-[2px] p-4"
          onClick={() => setIsReopenModalOpen(false)}
        >
          <div
            className="bg-white rounded-2xl shadow-[0_24px_64px_-16px_rgba(16,24,40,0.18)] max-w-md w-full border border-[#E8EBF0] overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 bg-white border-b border-[#ECEEF2] flex items-center justify-between gap-3">
              <div className="flex items-center space-x-3">
                <div className="w-10 h-10 rounded-xl bg-[#FFFBEB] border border-[#FDE68A] text-[#D97706] flex items-center justify-center shrink-0">
                  <Unlock className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-[15px] font-bold text-[#111827] tracking-tight">Re-Open Job Card (Admin Override)</h4>
                  <p className="text-xs text-[#6B7280] mt-0.5">Authorized Administrator: {currentUser.name}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsReopenModalOpen(false)}
                aria-label="Close reopen modal"
                className="w-9 h-9 rounded-xl border border-[#E5E7EB] bg-white hover:bg-[#F8F9FB] text-[#6B7280] hover:text-[#111827] flex items-center justify-center transition cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleAdminReopenJobCard}>
              <div className="p-6 bg-[#F8F9FB] space-y-4 text-xs">
                <div className="bg-white rounded-xl border border-[#E8EBF0] p-4 space-y-3.5">
                  <p className="text-[#4B5563] leading-relaxed">
                    As an <strong className="text-[#111827]">Administrator</strong>, you have the permission to unlock this sealed Job Card. All line items, labor, parts, and inspection notes will become editable.
                  </p>

                  <div>
                    <label className="block font-semibold text-[#374151] mb-1.5">Reason for Re-Opening *</label>
                    <textarea
                      rows={3}
                      value={reopenReason}
                      onChange={e => setReopenReason(e.target.value)}
                      placeholder="e.g., Customer requested additional brake rotor skim; labor hours revised."
                      className="w-full border border-[#E5E7EB] rounded-xl p-3 bg-white text-[#111827] outline-none focus:border-[#2450e6] focus:ring-2 focus:ring-[#2450e6]/15 font-medium"
                      required
                    />
                  </div>

                  {/* Quick reason suggestions */}
                  <div className="space-y-1.5">
                    <span className="text-[11px] font-semibold text-[#6B7280]">Quick Audit Justifications</span>
                    <div className="flex flex-wrap gap-1.5">
                      {[
                        'Additional labor requested by owner',
                        'Parts price or quantity correction',
                        'Supplementary diagnostic finding',
                        'Billing dispute resolution'
                      ].map((preset, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => setReopenReason(preset)}
                          className="text-[11px] px-2.5 py-1 bg-[#F8F9FB] hover:bg-[#FFFBEB] text-[#374151] hover:text-[#B45309] rounded-lg border border-[#E5E7EB] hover:border-[#FDE68A] transition cursor-pointer"
                        >
                          {preset}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              <div className="px-6 py-4 bg-white border-t border-[#ECEEF2] flex justify-end space-x-2.5">
                <button
                  type="button"
                  onClick={() => setIsReopenModalOpen(false)}
                  className="h-9 px-4 border border-[#E5E7EB] bg-white hover:bg-[#F8F9FB] text-[#374151] text-xs font-semibold rounded-xl transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="h-9 px-5 bg-[#D97706] hover:bg-[#B45309] text-white text-xs font-semibold rounded-xl flex items-center space-x-1.5 shadow-xs transition cursor-pointer"
                >
                  <Unlock className="w-3.5 h-3.5" />
                  <span>Confirm Re-Open</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* VEHICLE SERVICE HISTORY MODAL */}
      {isServiceHistoryOpen && (
        <VehicleServiceHistoryModal
          vehicleReg={currentJobCard.vehicle.registrationNumber}
          vehicleChassis={currentJobCard.vehicle.vinNumber || currentJobCard.vehicle.chassisNumber}
          customerName={currentJobCard.customerName}
          customerPhone={currentJobCard.customerPhone}
          jobCards={allJobCards.length > 0 ? allJobCards : [currentJobCard]}
          invoices={invoices}
          gatePasses={gatePasses}
          onClose={() => setIsServiceHistoryOpen(false)}
          onSelectJobCard={(jc) => {
            setIsServiceHistoryOpen(false);
            setCurrentJobCard(jc);
          }}
        />
      )}

      {/* ACCIDENT QUOTATION MODAL */}
      {isAccidentQuotationOpen && (
        <AccidentQuotationModal
          jobCard={currentJobCard}
          availableParts={availableParts}
          servicePrices={servicePrices}
          profile={profile}
          onClose={() => setIsAccidentQuotationOpen(false)}
          onSaveQuotation={(quotation) => {
            if (onCreateQuotation) {
              onCreateQuotation(quotation);
            }
            setIsAccidentQuotationOpen(false);
          }}
        />
      )}

      {/* PRINT A4 JOB CARD MODAL */}
      {isPrintModalOpen && (
        <PrintJobCardModal
          jobCard={currentJobCard}
          profile={profile}
          onClose={() => setIsPrintModalOpen(false)}
        />
      )}

      {/* GENERATE IRD TAX INVOICE MODAL (INDIVIDUAL OR COMPANY BILLING) */}
      <GenerateTaxInvoiceModal
        isOpen={isGenerateInvoiceOpen}
        jobCard={currentJobCard}
        customer={customers.find(
          (c) =>
            (currentJobCard.customerId && c.id === currentJobCard.customerId) ||
            c.name.trim().toLowerCase() === (currentJobCard.customerName || '').trim().toLowerCase()
        )}
        onlyUnbilledItems={invoiceOnlyUnbilled}
        previousPaidInvoiceNumber={latestInvoice?.status === 'Paid' ? latestInvoice.invoiceNumber : undefined}
        onClose={() => {
          setIsGenerateInvoiceOpen(false);
          setInvoiceOnlyUnbilled(false);
        }}
        onConfirm={(jc, options) => {
          setIsGenerateInvoiceOpen(false);
          setInvoiceOnlyUnbilled(false);
          onConvertToInvoice(jc, { ...options, onlyUnbilledItems: invoiceOnlyUnbilled });
        }}
      />
    </div>
  );
};
