import React, { useState, useMemo, useEffect, useRef } from 'react';
import { 
  JobCard, 
  Appointment, 
  Customer, 
  Vehicle,
  Technician, 
  SparePart, 
  JobCardStatus,
  UserAccount,
  Invoice,
  GatePass,
  PartsQuotation,
  WorkshopProfile,
  NepalPaymentMethod
} from '../../types';
import { 
  Wrench, 
  Plus, 
  Search, 
  Calendar, 
  Clock, 
  User, 
  Car, 
  ShieldCheck, 
  Layers, 
  CheckCircle2, 
  AlertCircle, 
  Filter,
  ArrowRight,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  GripVertical,
  Lock,
  FileText,
  History,
  Sparkles,
  Check,
  RotateCcw,
  Tag,
  Hash,
  X,
  Users,
  Share2,
  Copy,
  MessageSquare,
  Fingerprint
} from 'lucide-react';
import { JobCardDetailModal } from './JobCardDetailModal';
import { ServicePriceItem, WorkshopBay } from '../../types';
import { DualCalendarPicker } from '../common/DualCalendarPicker';
import { PaginationBar } from '../common/PaginationBar';
import { adToBs } from '../../utils/nepaliDate';
import { useEscapeKey } from '../../hooks/useKeyboardShortcuts';
import {
  generateUniqueId,
  getNepalFiscalYear,
  getNextSequentialDocNumber,
} from '../../utils/accountingEngine';
import { ensureCustomerUid, generatePassengerUid } from '../../utils/customerUid';

interface JobCardManagementProps {
  jobCards: JobCard[];
  appointments: Appointment[];
  customers: Customer[];
  technicians: Technician[];
  availableParts: SparePart[];
  currentUser: UserAccount;
  profile?: WorkshopProfile;
  invoices?: Invoice[];
  gatePasses?: GatePass[];
  bays?: any[];
  servicePrices?: ServicePriceItem[];
  onUpdatePart?: (part: SparePart) => void;
  onUpdateBay?: (bay: any) => void;
  onCreateJobCard: (newJc: JobCard) => void;
  onUpdateJobCard: (updatedJc: JobCard) => void;
  onCreateAppointment: (newApt: Appointment) => void;
  onConvertToInvoice: (jc: JobCard, options?: import('../billing/GenerateTaxInvoiceModal').TaxInvoiceGenerationOptions) => void;
  onAddCustomer?: (customer: Customer) => void;
  onUpdateCustomer?: (customer: Customer) => void;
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
  openIntakeTrigger?: number;
  initialOpenJobCardRef?: { jobCardId?: string; jobCardNumber?: string; nonce: number } | null;
  onConsumeInitialOpenJobCard?: () => void;
  externalSubTab?: string;
  onSubTabChange?: (subTab: string) => void;
}

const KANBAN_COLUMNS: { id: JobCardStatus; title: string; accent: string; badgeBg: string }[] = [
  { id: 'Vehicle Check-in', title: 'Vehicle Check-in', accent: '#64748B', badgeBg: 'bg-[#F1F5F9] text-[#0F172A]' },
  { id: 'Bay Assigned (In Progress)', title: 'In Bay (Repairs)', accent: '#0EA5E9', badgeBg: 'bg-sky-50 text-[#0284C7]' },
  { id: 'Awaiting Spares', title: 'Awaiting Spares', accent: '#F59E0B', badgeBg: 'bg-amber-50 text-[#B45309]' },
  { id: 'Quality Check', title: 'Quality Check', accent: '#0284C7', badgeBg: 'bg-sky-50 text-[#2450e6]' },
  { id: 'Ready for Billing', title: 'Ready for Billing', accent: '#16A34A', badgeBg: 'bg-green-50 text-[#16A34A]' },
  { id: 'Delivered', title: 'Delivered', accent: '#2450e6', badgeBg: 'bg-[#F1F5F9] text-[#2450e6]' }
];

export const JobCardManagement: React.FC<JobCardManagementProps> = ({
  jobCards = [],
  appointments = [],
  customers = [],
  technicians = [],
  availableParts = [],
  currentUser,
  profile,
  invoices = [],
  gatePasses = [],
  bays = [],
  servicePrices = [],
  onUpdatePart,
  onUpdateBay,
  onCreateJobCard,
  onUpdateJobCard,
  onCreateAppointment,
  onConvertToInvoice,
  onAddCustomer,
  onUpdateCustomer,
  onViewInvoice,
  onCreateQuotation,
  onCreateCreditNote,
  onTriggerReadyNotification,
  isIrdMode = true,
  onPrepareEstimateBillAndGatePass,
  openIntakeTrigger,
  initialOpenJobCardRef,
  onConsumeInitialOpenJobCard,
  externalSubTab,
  onSubTabChange
}) => {
  const safeJobCards = jobCards || [];
  const safeAppointments = appointments || [];
  const safeCustomers = useMemo(
    () => (customers || []).map((c) => ensureCustomerUid(c)),
    [customers]
  );
  const safeTechnicians = technicians || [];
  const safeAvailableParts = availableParts || [];

  const [activeSubTab, setActiveSubTab] = useState<'kanban' | 'list' | 'appointments'>(() =>
    externalSubTab === 'kanban' || externalSubTab === 'list' || externalSubTab === 'appointments'
      ? externalSubTab
      : 'kanban'
  );

  useEffect(() => {
    if (externalSubTab === 'kanban' || externalSubTab === 'list' || externalSubTab === 'appointments') {
      setActiveSubTab((prev) => (prev === externalSubTab ? prev : externalSubTab));
    }
  }, [externalSubTab]);

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedJobCard, setSelectedJobCard] = useState<JobCard | null>(null);
  const kanbanScrollRef = useRef<HTMLDivElement>(null);
  const [draggedCardId, setDraggedCardId] = useState<string | null>(null);
  const [dragOverColumn, setDragOverColumn] = useState<JobCardStatus | null>(null);
  const [columnLimits, setColumnLimits] = useState<Record<string, number>>({});
  const [listPage, setListPage] = useState(1);
  const [listPageSize, setListPageSize] = useState(50);
  const [intakeError, setIntakeError] = useState<string | null>(null);

  // Enhanced Filter States for Job Cards & Appointments
  const [showFilters, setShowFilters] = useState(false);
  const [filterDate, setFilterDate] = useState<'all' | 'today' | 'yesterday' | 'this_week' | 'this_month' | 'custom'>('all');
  const [filterStartDate, setFilterStartDate] = useState('');
  const [filterEndDate, setFilterEndDate] = useState('');
  const [filterStatus, setFilterStatus] = useState<'all' | JobCardStatus>('all');
  const [filterTech, setFilterTech] = useState<'all' | string>('all');
  const [filterServiceType, setFilterServiceType] = useState<'all' | string>('all');
  const [aptFilterDate, setAptFilterDate] = useState<'all' | 'today' | 'upcoming' | 'past'>('all');

  // New Job Card Intake Modal State (kept blank by default so unmatched searches never display stale/fake data)
  const [isIntakeModalOpen, setIsIntakeModalOpen] = useState(false);
  const [intakeCustomerUidQuery, setIntakeCustomerUidQuery] = useState('');
  const [intakeUidLookupMsg, setIntakeUidLookupMsg] = useState<{ type: 'success' | 'warn'; text: string } | null>(null);
  const [intakeReg, setIntakeReg] = useState('');
  const [intakeBrand, setIntakeBrand] = useState('');
  const [intakeModel, setIntakeModel] = useState('');
  const [intakeCustName, setIntakeCustName] = useState('');
  const [intakeCustPhone, setIntakeCustPhone] = useState('');
  const [intakeServiceType, setIntakeServiceType] = useState<JobCard['serviceType']>('Periodic Maintenance Service');
  const [intakeServiceBillingType, setIntakeServiceBillingType] = useState<'Paid Service' | 'Free Service'>('Paid Service');
  const [intakeOdo, setIntakeOdo] = useState<number>(0);
  const [intakeFuel, setIntakeFuel] = useState<number>(50);
  const [intakeComplaints, setIntakeComplaints] = useState('');
  const [intakeBay, setIntakeBay] = useState('');
  const [intakeTechId, setIntakeTechId] = useState(safeTechnicians[0]?.id || '');
  const [intakeCouponNumber, setIntakeCouponNumber] = useState('');

  // Mandatory check-in tracking fields
  const [intakeArrivalDate, setIntakeArrivalDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [intakeEntryTime, setIntakeEntryTime] = useState<string>(() => {
    return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true });
  });
  const [intakeVin, setIntakeVin] = useState('');
  const [intakeEngineNo, setIntakeEngineNo] = useState('');

  // Live Workshop Bay availability computed from real bay master + active job cards
  const liveBayAvailability = useMemo(() => {
    const sourceBays: any[] =
      Array.isArray(bays) && bays.length > 0
        ? bays.filter(Boolean)
        : [
            { id: 'BAY-01', bayNumber: 'Bay 1', name: 'Bay 1 (Mechanical Lift)', type: 'Two-Post Hydraulic', status: 'Available' },
            { id: 'BAY-02', bayNumber: 'Bay 2', name: 'Bay 2 (Express Service)', type: 'Scissor Lift', status: 'Available' },
            { id: 'BAY-03', bayNumber: 'Bay 3', name: 'Bay 3 (3D Wheel Alignment)', type: 'Four-Post Aligner', status: 'Available' },
            { id: 'BAY-04', bayNumber: 'Bay 4', name: 'Bay 4 (Diagnostics)', type: 'OBD-II Scan Station', status: 'Available' },
            { id: 'BAY-05', bayNumber: 'Bay 5', name: 'Bay 5 (Body & Paint)', type: 'Tinkering / Spray', status: 'Available' },
            { id: 'BAY-06', bayNumber: 'Bay 6', name: 'Bay 6 (Wash & Detailing)', type: 'High-Pressure Wash', status: 'Available' },
          ];

    return sourceBays.map((b) => {
      const label = b.name || b.bayNumber || b.id;
      const bNameLower = (b.name || '').trim().toLowerCase();
      const bNumLower = (b.bayNumber || '').trim().toLowerCase();
      const activeOccupant = safeJobCards.find((jc) => {
        if (!jc || jc.status === 'Delivered' || jc.status === 'Ready for Billing') return false;
        if (b.currentJobCardId && jc.id === b.currentJobCardId) return true;
        const jcBayLower = (jc.bayNumber || '').trim().toLowerCase();
        if (!jcBayLower) return false;
        return (
          jcBayLower === bNameLower ||
          jcBayLower === bNumLower ||
          (bNameLower.length > 0 && jcBayLower.includes(bNameLower))
        );
      });

      const isMaintenance = b.status === 'Maintenance';
      const isOccupied = !isMaintenance && (b.status === 'Occupied' || Boolean(activeOccupant));
      const effectiveStatus: 'Available' | 'Occupied' | 'Maintenance' = isMaintenance
        ? 'Maintenance'
        : isOccupied
        ? 'Occupied'
        : 'Available';

      return {
        bay: b,
        label,
        effectiveStatus,
        occupantReg: activeOccupant?.vehicle?.registrationNumber || b.currentVehicleReg || '',
      };
    });
  }, [bays, safeJobCards]);

  const firstAvailableBayLabel = useMemo(
    () => liveBayAvailability.find((x) => x.effectiveStatus === 'Available')?.label || '',
    [liveBayAvailability]
  );

  // Keep intakeBay synced to an available bay whenever the modal opens or bay availability changes
  useEffect(() => {
    if (!isIntakeModalOpen) return;
    const currentSelected = liveBayAvailability.find((x) => x.label === intakeBay);
    if (!currentSelected || currentSelected.effectiveStatus !== 'Available') {
      setIntakeBay(firstAvailableBayLabel);
    }
  }, [isIntakeModalOpen, liveBayAvailability, intakeBay, firstAvailableBayLabel]);

  const normalizeRegNumber = (val?: string) =>
    (val || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');

  // Strict exact-match lookup ONLY across Customer Garage vehicles and Job Card history
  const matchedServiceHistory = useMemo(() => {
    const cleanReg = normalizeRegNumber(intakeReg);
    if (!cleanReg) return null;

    // 1. Exact match in Job Card history (sorted latest first)
    const matchingCards = safeJobCards
      .filter((jc) => normalizeRegNumber(jc.vehicle?.registrationNumber) === cleanReg)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    // 2. Exact match in Customer Garage vehicles
    let matchedCustomer: Customer | undefined;
    let matchedCustomerVeh: any = null;
    for (const c of safeCustomers) {
      const foundVeh = (c.vehicles || []).find((v: any) => {
        const regStr = typeof v === 'string' ? v : v?.registrationNumber || '';
        return normalizeRegNumber(regStr) === cleanReg;
      });
      if (foundVeh) {
        matchedCustomer = c;
        matchedCustomerVeh = foundVeh;
        break;
      }
    }

    if (matchingCards.length === 0 && !matchedCustomer) {
      return null;
    }

    const latestCard = matchingCards[0];
    const vehObj =
      typeof matchedCustomerVeh === 'object' && matchedCustomerVeh !== null
        ? matchedCustomerVeh
        : null;

    const previousKm =
      Math.max(
        latestCard?.vehicle?.odometerReading || 0,
        vehObj?.odometerReading || 0
      );
    const lastServiceDate =
      latestCard?.createdAt?.slice(0, 10) || vehObj?.lastServiceDate || '';
    const lastDateObj = lastServiceDate ? new Date(lastServiceDate) : new Date();
    const nextDueDate = new Date(lastDateObj.getTime() + 120 * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);

    const sources: string[] = [];
    if (matchedCustomer) sources.push('Customer Garage');
    if (matchingCards.length > 0) sources.push('Job Card History');

    return {
      source: sources.join(' & '),
      matchReason: 'Exact Registration Match',
      registrationNumber:
        (typeof matchedCustomerVeh === 'string'
          ? matchedCustomerVeh
          : vehObj?.registrationNumber) ||
        latestCard?.vehicle?.registrationNumber ||
        intakeReg.trim().toUpperCase(),
      customerName: matchedCustomer?.name || latestCard?.customerName || '',
      customerPhone: matchedCustomer?.phone || latestCard?.customerPhone || '',
      brand:
        vehObj?.brand ||
        vehObj?.make ||
        latestCard?.vehicle?.brand ||
        latestCard?.vehicle?.make ||
        '',
      model: vehObj?.model || latestCard?.vehicle?.model || '',
      vinNumber:
        latestCard?.vehicle?.vinNumber ||
        latestCard?.vehicle?.chassisNumber ||
        vehObj?.vinNumber ||
        vehObj?.chassisNumber ||
        '',
      engineNumber:
        latestCard?.vehicle?.engineNumber || vehObj?.engineNumber || '',
      couponNumber: latestCard?.couponNumber || '',
      lastOdometer: previousKm,
      lastServiceDate,
      lastServiceType:
        latestCard?.serviceType || vehObj?.lastServiceType || 'Periodic Maintenance Service',
      lastComplaints:
        latestCard?.inspection?.generalRemarks ||
        (latestCard?.inspection?.customerVoiceComplaints || []).join(', ') ||
        '',
      visitCount: Math.max(matchingCards.length, vehObj?.totalServiceCount || 0, 1),
      nextServiceDueKm: previousKm > 0 ? previousKm + 5000 : 5000,
      nextServiceDueDate: nextDueDate,
    };
  }, [intakeReg, safeJobCards, safeCustomers]);

  // Dedicated vehicle registration search state
  const [regSearchResult, setRegSearchResult] = useState<{
    searched: boolean;
    found: boolean;
    source?: string;
    customerName?: string;
    customerPhone?: string;
    brand?: string;
    model?: string;
    vinNumber?: string;
    engineNumber?: string;
    lastOdometer?: number;
    lastServiceDate?: string;
    visitCount?: number;
    query?: string;
    errorMsg?: string;
  } | null>(null);

  // Strictly search ONLY Customer Garage vehicles and Job Card history for an EXACT registration match
  const handleSearchRegistration = (targetReg?: string) => {
    const rawQuery = (targetReg !== undefined ? targetReg : intakeReg).trim().toUpperCase();
    const cleanReg = normalizeRegNumber(rawQuery);
    if (!cleanReg) {
      setRegSearchResult({
        searched: true,
        found: false,
        query: rawQuery,
        errorMsg: 'Please enter a full Vehicle Registration Number before searching.'
      });
      return;
    }

    // 1. Search ONLY Customer Garage vehicles for EXACT normalized registration match
    let matchedCustomer: Customer | undefined;
    let matchedCustomerVeh: any = null;
    for (const c of safeCustomers) {
      const exactVeh = (c.vehicles || []).find((v: any) => {
        const regStr = typeof v === 'string' ? v : v?.registrationNumber || '';
        return normalizeRegNumber(regStr) === cleanReg;
      });
      if (exactVeh) {
        matchedCustomer = c;
        matchedCustomerVeh = exactVeh;
        break;
      }
    }

    // 2. Search ONLY Job Card history for EXACT normalized registration match (sorted latest first)
    const matchingJobCards = safeJobCards
      .filter((jc) => normalizeRegNumber(jc.vehicle?.registrationNumber) === cleanReg)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    const latestJobCard = matchingJobCards[0];

    // If matched in Customer Garage and/or Job Card History -> autofill ALL sections
    if (matchedCustomer || latestJobCard) {
      const vehObj =
        typeof matchedCustomerVeh === 'object' && matchedCustomerVeh !== null
          ? matchedCustomerVeh
          : null;

      const canonicalReg =
        (typeof matchedCustomerVeh === 'string'
          ? matchedCustomerVeh
          : vehObj?.registrationNumber) ||
        latestJobCard?.vehicle?.registrationNumber ||
        rawQuery;

      const cName = matchedCustomer?.name || latestJobCard?.customerName || '';
      const cPhone = matchedCustomer?.phone || latestJobCard?.customerPhone || '';
      const cBrand =
        vehObj?.brand ||
        vehObj?.make ||
        latestJobCard?.vehicle?.brand ||
        latestJobCard?.vehicle?.make ||
        '';
      const cModel = vehObj?.model || latestJobCard?.vehicle?.model || '';
      const cVin =
        latestJobCard?.vehicle?.vinNumber ||
        latestJobCard?.vehicle?.chassisNumber ||
        vehObj?.vinNumber ||
        vehObj?.chassisNumber ||
        '';
      const cEngine =
        latestJobCard?.vehicle?.engineNumber || vehObj?.engineNumber || '';
      const cOdo = Math.max(
        latestJobCard?.vehicle?.odometerReading || 0,
        vehObj?.odometerReading || 0
      );
      const cLastDate =
        latestJobCard?.createdAt?.slice(0, 10) || vehObj?.lastServiceDate || '';
      const cVisitCount = Math.max(
        matchingJobCards.length,
        vehObj?.totalServiceCount || 0,
        1
      );
      const cServiceType =
        latestJobCard?.serviceType || 'Periodic Maintenance Service';
      const cComplaints =
        latestJobCard?.inspection?.generalRemarks ||
        (latestJobCard?.inspection?.customerVoiceComplaints || []).join(', ') ||
        '';
      const cCoupon = latestJobCard?.couponNumber || '';

      const sources: string[] = [];
      if (matchedCustomer) sources.push('Customer Garage');
      if (latestJobCard) sources.push('Job Card History');

      // Autofill all sections ONLY because exact registration number matched
      setIntakeReg(canonicalReg);
      setIntakeCustName(cName);
      setIntakeCustPhone(cPhone);
      if (cBrand && cBrand !== 'Generic' && cBrand !== 'Vehicle') setIntakeBrand(cBrand);
      if (cModel && cModel !== 'Model') setIntakeModel(cModel);
      if (cVin) setIntakeVin(cVin);
      if (cEngine) setIntakeEngineNo(cEngine);
      if (cOdo > 0) setIntakeOdo(cOdo);
      if (cServiceType) setIntakeServiceType(cServiceType as JobCard['serviceType']);
      if (cComplaints) setIntakeComplaints(cComplaints);
      if (cCoupon) setIntakeCouponNumber(cCoupon);

      setRegSearchResult({
        searched: true,
        found: true,
        source: sources.join(' + '),
        customerName: cName,
        customerPhone: cPhone,
        brand: cBrand,
        model: cModel,
        vinNumber: cVin,
        engineNumber: cEngine,
        lastOdometer: cOdo,
        lastServiceDate: cLastDate,
        visitCount: cVisitCount,
        query: canonicalReg
      });
    } else {
      // STRICT RULE: NOT MATCHED -> do NOT autofill or modify any other form fields
      setRegSearchResult({
        searched: true,
        found: false,
        query: rawQuery
      });
    }
  };

  // Appointment Modal State
  const [isNewAptModalOpen, setIsNewAptModalOpen] = useState(false);
  const [aptName, setAptName] = useState('');
  const [aptPhone, setAptPhone] = useState('+977-98');
  const [aptReg, setAptReg] = useState('');
  const [aptMake, setAptMake] = useState('Toyota');
  const [aptModel, setAptModel] = useState('RAV4 Hybrid');
  const [aptDate, setAptDate] = useState(new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 16));
  const [aptService, setAptService] = useState('Periodic Maintenance Service');
  const [aptComplaints, setAptComplaints] = useState('');

  // ESC closes Intake / Appointment dialogs cleanly
  useEscapeKey(isIntakeModalOpen, () => setIsIntakeModalOpen(false));
  useEscapeKey(isNewAptModalOpen, () => setIsNewAptModalOpen(false));

  // Allow global Alt+N shortcut to open Vehicle Intake directly
  const prevIntakeTriggerRef = useRef<number | undefined>(openIntakeTrigger);
  useEffect(() => {
    if (
      openIntakeTrigger !== undefined &&
      openIntakeTrigger > 0 &&
      openIntakeTrigger !== prevIntakeTriggerRef.current
    ) {
      prevIntakeTriggerRef.current = openIntakeTrigger;
      resetIntakeForm();
      setIsIntakeModalOpen(true);
    }
  }, [openIntakeTrigger]);

  // Open a specific Job Card directly when requested from another view (e.g., Quotations tab)
  useEffect(() => {
    if (!initialOpenJobCardRef) return;
    const { jobCardId, jobCardNumber } = initialOpenJobCardRef;
    const matched = safeJobCards.find(
      (jc) =>
        (jobCardId && jc.id === jobCardId) ||
        (jobCardNumber && jc.jobCardNumber === jobCardNumber)
    );
    if (matched) {
      setSelectedJobCard(matched);
      onConsumeInitialOpenJobCard?.();
    } else if (safeJobCards.length > 0) {
      onConsumeInitialOpenJobCard?.();
    }
  }, [initialOpenJobCardRef, safeJobCards, onConsumeInitialOpenJobCard]);

  // Generate official appointment confirmation message for SMS/WhatsApp
  const getAppointmentShareText = (apt: Appointment) => {
    const workshopName = profile?.name || 'Continental Auto Kraft';
    const workshopPhone = profile?.contactNumber || '+977-1-4378920';
    const workshopAddress = profile?.address || 'Kathmandu, Nepal';
    const formattedDate = apt.dateTime ? new Date(apt.dateTime).toLocaleString() : (apt.scheduledDate || 'Scheduled Date');

    return `Namaste ${apt.customerName} ji,\n\nYour service appointment has been confirmed at ${workshopName}.\n\n📅 Date & Time: ${formattedDate}\n🚗 Vehicle: ${apt.brand || apt.make || ''} ${apt.model} (${apt.vehicleReg})\n🔧 Service: ${apt.serviceType}\n📋 Booking Ref: ${apt.appointmentNumber || apt.id}\n📍 Location: ${workshopAddress}\n📞 Workshop Contact: ${workshopPhone}\n\nPlease arrive 10 minutes prior to your time slot. Thank you!`;
  };

  const handleShareAppointmentWhatsApp = (apt: Appointment) => {
    const text = getAppointmentShareText(apt);
    const cleanPhone = (apt.customerPhone || '').replace(/[^0-9]/g, '');
    const url = `https://wa.me/${cleanPhone}?text=${encodeURIComponent(text)}`;
    window.open(url, '_blank');
  };

  const handleCopyAppointmentText = (apt: Appointment) => {
    const text = getAppointmentShareText(apt);
    if (navigator?.clipboard) {
      navigator.clipboard.writeText(text);
      alert('Appointment details copied to clipboard! You can paste and send via text/SMS to the customer.');
    } else {
      prompt('Copy appointment message:', text);
    }
  };

  const handleCreateAppointmentSubmit = (e?: React.FormEvent, shareMode?: 'whatsapp' | 'copy' | 'save') => {
    if (e) e.preventDefault();
    if (!aptName.trim() || !aptReg.trim() || !aptPhone.trim()) {
      alert('Please fill in Customer Name, Phone Number, and Vehicle Registration.');
      return;
    }

    const newApt: Appointment = {
      id: `APT-${Date.now().toString().slice(-4)}`,
      appointmentNumber: `APT-81-${Math.floor(100 + Math.random() * 900)}`,
      customerName: aptName.trim(),
      customerPhone: aptPhone.trim(),
      vehicleReg: aptReg.trim().toUpperCase(),
      make: aptMake.trim(),
      brand: aptMake.trim(),
      model: aptModel.trim(),
      dateTime: aptDate,
      scheduledDate: aptDate.slice(0, 10),
      serviceType: aptService,
      complaintsSummary: aptComplaints.trim() || 'Scheduled workshop service',
      pickupRequired: false,
      status: 'Scheduled'
    };

    onCreateAppointment(newApt);
    setIsNewAptModalOpen(false);

    if (shareMode === 'whatsapp') {
      handleShareAppointmentWhatsApp(newApt);
    } else if (shareMode === 'copy') {
      handleCopyAppointmentText(newApt);
    }

    // Reset appointment fields
    setAptName('');
    setAptPhone('+977-98');
    setAptReg('');
    setAptComplaints('');
  };

  // Filter job cards with enhanced search & multi-dimensional filters
  const filteredCards = useMemo(() => {
    return safeJobCards.filter((jc) => {
      const q = searchQuery.toLowerCase().trim();
      const matchesSearch = !q || 
        jc.jobCardNumber.toLowerCase().includes(q) ||
        (jc.vehicle?.registrationNumber || '').toLowerCase().includes(q) ||
        (jc.vehicle?.brand || '').toLowerCase().includes(q) ||
        (jc.vehicle?.model || '').toLowerCase().includes(q) ||
        (jc.vehicle?.vinNumber || jc.vehicle?.chassisNumber || '').toLowerCase().includes(q) ||
        (jc.vehicle?.engineNumber || '').toLowerCase().includes(q) ||
        jc.customerName.toLowerCase().includes(q) ||
        jc.customerPhone.includes(q) ||
        (jc.couponNumber || '').toLowerCase().includes(q);

      if (!matchesSearch) return false;

      // Status filter
      if (filterStatus !== 'all' && jc.status !== filterStatus) return false;

      // Service type filter
      if (filterServiceType !== 'all' && jc.serviceType !== filterServiceType) return false;

      // Technician filter
      if (filterTech !== 'all' && jc.technicianId !== filterTech && jc.assignedTechnicianId !== filterTech) return false;

      // Date filter
      if (filterDate !== 'all') {
        const jcDate = new Date(jc.arrivalDate || jc.createdAt);
        const today = new Date();
        today.setHours(0, 0, 0, 0);

        if (filterDate === 'today') {
          const check = new Date(jcDate);
          check.setHours(0, 0, 0, 0);
          if (check.getTime() !== today.getTime()) return false;
        } else if (filterDate === 'yesterday') {
          const yesterday = new Date(today);
          yesterday.setDate(yesterday.getDate() - 1);
          const check = new Date(jcDate);
          check.setHours(0, 0, 0, 0);
          if (check.getTime() !== yesterday.getTime()) return false;
        } else if (filterDate === 'this_week') {
          const weekAgo = new Date(today);
          weekAgo.setDate(weekAgo.getDate() - 7);
          if (jcDate < weekAgo) return false;
        } else if (filterDate === 'this_month') {
          if (jcDate.getMonth() !== today.getMonth() || jcDate.getFullYear() !== today.getFullYear()) return false;
        } else if (filterDate === 'custom') {
          if (filterStartDate && (jc.arrivalDate || jc.createdAt.slice(0, 10)) < filterStartDate) return false;
          if (filterEndDate && (jc.arrivalDate || jc.createdAt.slice(0, 10)) > filterEndDate) return false;
        }
      }

      return true;
    });
  }, [safeJobCards, searchQuery, filterStatus, filterServiceType, filterTech, filterDate, filterStartDate, filterEndDate]);

  useEffect(() => {
    setListPage(1);
  }, [searchQuery, filterStatus, filterServiceType, filterTech, filterDate, filterStartDate, filterEndDate]);

  // Single O(N) pass to group filtered job cards into Kanban columns & compute stage value totals
  const kanbanColumnData = useMemo(() => {
    const map = new Map<JobCardStatus, { cards: JobCard[]; total: number }>();
    for (const col of KANBAN_COLUMNS) {
      map.set(col.id, { cards: [], total: 0 });
    }
    for (const jc of filteredCards) {
      const bucket = map.get(jc.status);
      if (!bucket) continue;
      bucket.cards.push(jc);
      const lSum = (jc.laborItems || []).reduce((acc, l) => acc + (l.totalAmount || 0), 0);
      const pList = jc.partsRequested || jc.partsItems || [];
      const pSum = pList.reduce(
        (acc, p) => acc + (p.totalAmount ?? ((p.quantity || 1) * (p.unitPrice || 0) - (p.discount || 0))),
        0
      );
      bucket.total += lSum + pSum;
    }
    return map;
  }, [filteredCards]);

  const paginatedListCards = useMemo(() => {
    const start = (listPage - 1) * listPageSize;
    return filteredCards.slice(start, start + listPageSize);
  }, [filteredCards, listPage, listPageSize]);

  // Filter appointments
  const filteredAppointments = useMemo(() => {
    return safeAppointments.filter((apt) => {
      const q = searchQuery.toLowerCase().trim();
      const matchesSearch = !q ||
        apt.id.toLowerCase().includes(q) ||
        apt.customerName.toLowerCase().includes(q) ||
        apt.customerPhone.includes(q) ||
        apt.vehicleReg.toLowerCase().includes(q) ||
        (apt.brand || '').toLowerCase().includes(q) ||
        (apt.model || '').toLowerCase().includes(q);

      if (!matchesSearch) return false;

      if (aptFilterDate !== 'all') {
        const aptDate = new Date(apt.scheduledDate);
        const today = new Date();
        today.setHours(0, 0, 0, 0);

        if (aptFilterDate === 'today') {
          const check = new Date(aptDate);
          check.setHours(0, 0, 0, 0);
          if (check.getTime() !== today.getTime()) return false;
        } else if (aptFilterDate === 'upcoming') {
          if (aptDate < today) return false;
        } else if (aptFilterDate === 'past') {
          if (aptDate >= today) return false;
        }
      }

      return true;
    });
  }, [safeAppointments, searchQuery, aptFilterDate]);

  // Reset all active filters
  const handleResetFilters = () => {
    setSearchQuery('');
    setFilterDate('all');
    setFilterStartDate('');
    setFilterEndDate('');
    setFilterStatus('all');
    setFilterTech('all');
    setFilterServiceType('all');
    setAptFilterDate('all');
  };

  const hasActiveFilters = searchQuery !== '' || filterDate !== 'all' || filterStatus !== 'all' || filterTech !== 'all' || filterServiceType !== 'all' || aptFilterDate !== 'all';

  // Handle New Job Card Submit with Mandatory Validations & Auto-Customer Creation
  const handleCreateJobCardSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    // 1. Mandatory Fields Validation (inline error banner — no browser alert)
    setIntakeError(null);
    if (!intakeArrivalDate?.trim()) {
      setIntakeError('Arrival Date is mandatory for vehicle check-in.');
      return;
    }
    if (!intakeEntryTime?.trim()) {
      setIntakeError('Entry / Arrival Time is mandatory for vehicle check-in.');
      return;
    }
    if (!intakeReg?.trim()) {
      setIntakeError('Vehicle Registration Number is mandatory.');
      return;
    }
    if (!intakeBrand?.trim()) {
      setIntakeError('Vehicle Make is mandatory.');
      return;
    }
    if (!intakeModel?.trim()) {
      setIntakeError('Vehicle Model is mandatory.');
      return;
    }
    if (!intakeVin?.trim()) {
      setIntakeError('VIN / Chassis Number is mandatory.');
      return;
    }
    if (!intakeEngineNo?.trim()) {
      setIntakeError('Engine Number is mandatory.');
      return;
    }
    if (!intakeOdo || Number(intakeOdo) <= 0) {
      setIntakeError('A valid Odometer Reading (KM) is mandatory.');
      return;
    }
    if (!intakeCustName?.trim()) {
      setIntakeError('Customer Full Name is mandatory.');
      return;
    }
    if (!intakeCustPhone?.trim() || intakeCustPhone.trim() === '+977-98') {
      setIntakeError('Customer Phone Number is mandatory.');
      return;
    }

    // Strict Workshop Bay availability check: block assigning Occupied or Under Maintenance bays
    if (!intakeBay) {
      setIntakeError('No vacant workshop bay is currently available. Free a bay or clear maintenance status before assigning.');
      return;
    }
    const chosenBayInfo = liveBayAvailability.find((b) => b.label === intakeBay);
    if (chosenBayInfo && chosenBayInfo.effectiveStatus !== 'Available') {
      setIntakeError(
        chosenBayInfo.effectiveStatus === 'Maintenance'
          ? `${chosenBayInfo.label} is currently under maintenance and cannot be assigned.`
          : `${chosenBayInfo.label} is currently occupied and cannot be assigned.`
      );
      return;
    }

    const tech = safeTechnicians.find(t => t.id === intakeTechId);
    const cleanReg = intakeReg.trim().toUpperCase();
    const cleanVin = intakeVin.trim().toUpperCase();
    const cleanEngine = intakeEngineNo.trim().toUpperCase();

    // 2. Automated Customer Directory & Customer Garage Registration / Update
    const cleanPhone = intakeCustPhone.replace(/[^0-9]/g, '');
    const cleanCustName = intakeCustName.trim();
    const existingCustomer = safeCustomers.find(c => {
      const cPhone = (c.phone || '').replace(/[^0-9]/g, '');
      const matchesPhone = Boolean(
        cleanPhone.length >= 7 &&
        cPhone.length >= 7 &&
        (cPhone === cleanPhone || cPhone.endsWith(cleanPhone) || cleanPhone.endsWith(cPhone))
      );
      const matchesVehicle = (c.vehicles || []).some((v: any) => {
        const regStr = typeof v === 'string' ? v : v.registrationNumber || '';
        const normReg = regStr.toUpperCase().replace(/[^A-Z0-9]/g, '');
        const targetReg = cleanReg.replace(/[^A-Z0-9]/g, '');
        const regMatch = Boolean(targetReg && normReg && normReg === targetReg);
        const vinStr = typeof v !== 'string' ? (v.vinNumber || v.chassisNumber || '') : '';
        const normVin = vinStr.toUpperCase().replace(/[^A-Z0-9]/g, '');
        const targetVin = cleanVin.replace(/[^A-Z0-9]/g, '');
        const vinMatch = Boolean(targetVin && normVin && normVin === targetVin);
        return regMatch || vinMatch;
      });
      const matchesNameWithoutPhoneConflict = Boolean(
        cleanCustName &&
        c.name.trim().toLowerCase() === cleanCustName.toLowerCase() &&
        (!cleanPhone || !cPhone || matchesPhone)
      );
      return matchesPhone || matchesVehicle || matchesNameWithoutPhoneConflict;
    });

    const serviceBaseDate = intakeArrivalDate || new Date().toISOString().slice(0, 10);
    const jcFy = getNepalFiscalYear(serviceBaseDate).replace('/', '-');
    const newJcNumber = getNextSequentialDocNumber(
      safeJobCards.map((jc) => jc.jobCardNumber),
      'JC',
      jcFy,
      5
    );

    // Query all past workshop service history / job cards for this vehicle
    const vehiclePastJobCards = safeJobCards.filter(jc => {
      const jcReg = (jc.vehicle?.registrationNumber || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      const jcVin = (jc.vehicle?.vinNumber || jc.vehicle?.chassisNumber || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      const cleanR = cleanReg.replace(/[^A-Z0-9]/g, '');
      const cleanV = cleanVin.replace(/[^A-Z0-9]/g, '');
      return (cleanR && jcReg === cleanR) || (cleanV && jcVin === cleanV);
    });

    // Query all past invoices / service bills for this vehicle
    const vehiclePastInvoices = (invoices || []).filter(inv => {
      const invReg = (inv.vehicleReg || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      const cleanR = cleanReg.replace(/[^A-Z0-9]/g, '');
      const isJcMatch = vehiclePastJobCards.some(jc => jc.id === inv.jobCardId || jc.jobCardNumber === inv.jobCardNumber);
      return (cleanR && invReg === cleanR) || isJcMatch;
    });

    const vehicleTotalBilledAmount = vehiclePastInvoices.reduce((sum, inv) => sum + (inv.grandTotal || 0), 0);
    const vehicleTotalServiceCount = vehiclePastJobCards.length + 1; // including this intake

    const cleanCustPhone = intakeCustPhone.trim();
    const serviceBaseTime = new Date(serviceBaseDate).getTime();
    const computedNextDueDate = new Date(
      (isNaN(serviceBaseTime) ? Date.now() : serviceBaseTime) + 120 * 24 * 60 * 60 * 1000
    ).toISOString().slice(0, 10);
    const computedNextDueKm = Number(intakeOdo) + 5000;
    const isPmsIntake = intakeServiceType === 'Periodic Maintenance Service';

    const vehicleId = generateUniqueId('VEH');
    const vehicleRecord: Vehicle = {
      id: vehicleId,
      registrationNumber: cleanReg,
      make: intakeBrand.trim(),
      brand: intakeBrand.trim(),
      model: intakeModel.trim(),
      year: new Date().getFullYear(),
      fuelType: 'Petrol',
      color: 'Standard',
      odometerReading: Number(intakeOdo),
      vinNumber: cleanVin,
      chassisNumber: cleanVin,
      engineNumber: cleanEngine,
      customerName: cleanCustName,
      totalServiceCount: vehicleTotalServiceCount,
      totalBilledAmount: vehicleTotalBilledAmount,
      lastServiceDate: serviceBaseDate,
      nextServiceDueDate: computedNextDueDate,
      nextServiceDueKm: computedNextDueKm,
      lastServiceType: intakeServiceType,
      lastJobCardNumber: newJcNumber
    };

    let assignedCustomerId = existingCustomer?.id;

    if (!existingCustomer && onAddCustomer) {
      // Completely new customer and vehicle: automatically register in Customer Directory with a unique Passenger UID
      assignedCustomerId = generateUniqueId('CUST');
      const newCustomer: Customer = {
        id: assignedCustomerId,
        customerUid: generatePassengerUid(safeCustomers),
        name: cleanCustName,
        phone: cleanCustPhone,
        email: `${cleanCustName.toLowerCase().replace(/\s+/g, '.')}@nepalmail.com`,
        address: 'Kathmandu, Nepal',
        customerType: 'Individual',
        createdAt: new Date().toISOString().slice(0, 10),
        lastVisit: serviceBaseDate,
        totalSpent: vehicleTotalBilledAmount,
        outstandingBalance: 0,
        vehicles: [vehicleRecord]
      };
      onAddCustomer(newCustomer);
    } else if (existingCustomer && onUpdateCustomer) {
      // Existing customer brings a vehicle: sync latest contact phone & update garage vehicle record
      const existingVehIndex = (existingCustomer.vehicles || []).findIndex((v: any) => {
        const regStr = typeof v === 'string' ? v : v.registrationNumber || '';
        const regMatch = regStr.toUpperCase().replace(/[^A-Z0-9]/g, '') === cleanReg.replace(/[^A-Z0-9]/g, '');
        const vinStr = typeof v !== 'string' ? (v.vinNumber || v.chassisNumber || '') : '';
        const vinMatch = cleanVin && vinStr.toUpperCase().replace(/[^A-Z0-9]/g, '') === cleanVin.replace(/[^A-Z0-9]/g, '');
        return regMatch || vinMatch;
      });

      if (existingVehIndex === -1) {
        // Existing customer brings a NEW vehicle:
        // Update customer garage with all past service history, synced phone, and the bill amount
        const updatedVehicles = [...(existingCustomer.vehicles || []), vehicleRecord];
        const updatedTotalSpent = (existingCustomer.totalSpent || 0) + vehicleTotalBilledAmount;

        onUpdateCustomer({
          ...existingCustomer,
          name: cleanCustName || existingCustomer.name,
          phone: cleanCustPhone || existingCustomer.phone,
          lastVisit: serviceBaseDate,
          totalSpent: updatedTotalSpent,
          vehicles: updatedVehicles
        });
      } else {
        // Existing vehicle in garage: update garage entry with fresh odometer, contact, service date and upcoming PMS due schedule
        const currentVeh = existingCustomer.vehicles[existingVehIndex];
        const updatedVeh: Vehicle = {
          ...(typeof currentVeh === 'object' ? currentVeh : {}),
          id: typeof currentVeh === 'object' && currentVeh.id ? currentVeh.id : vehicleId,
          registrationNumber: cleanReg,
          make: intakeBrand.trim() || (typeof currentVeh === 'object' ? currentVeh.make : '') || 'Generic',
          brand: intakeBrand.trim() || (typeof currentVeh === 'object' ? currentVeh.brand : '') || 'Generic',
          model: intakeModel.trim() || (typeof currentVeh === 'object' ? currentVeh.model : '') || 'Model',
          year: typeof currentVeh === 'object' && currentVeh.year ? currentVeh.year : new Date().getFullYear(),
          fuelType: typeof currentVeh === 'object' && currentVeh.fuelType ? currentVeh.fuelType : 'Petrol',
          color: typeof currentVeh === 'object' && currentVeh.color ? currentVeh.color : 'Standard',
          odometerReading: Number(intakeOdo),
          vinNumber: cleanVin || (typeof currentVeh === 'object' ? currentVeh.vinNumber || currentVeh.chassisNumber : ''),
          chassisNumber: cleanVin || (typeof currentVeh === 'object' ? currentVeh.chassisNumber || currentVeh.vinNumber : ''),
          engineNumber: cleanEngine || (typeof currentVeh === 'object' ? currentVeh.engineNumber : ''),
          customerName: cleanCustName || existingCustomer.name,
          totalServiceCount: ((typeof currentVeh === 'object' && currentVeh.totalServiceCount) || vehiclePastJobCards.length) + 1,
          totalBilledAmount: vehicleTotalBilledAmount,
          lastServiceDate: serviceBaseDate,
          nextServiceDueDate: isPmsIntake
            ? computedNextDueDate
            : (typeof currentVeh === 'object' && currentVeh.nextServiceDueDate) || computedNextDueDate,
          nextServiceDueKm: isPmsIntake
            ? computedNextDueKm
            : (typeof currentVeh === 'object' && currentVeh.nextServiceDueKm) || computedNextDueKm,
          lastServiceType: intakeServiceType,
          lastJobCardNumber: newJcNumber
        };
        const updatedVehicles = [...existingCustomer.vehicles];
        updatedVehicles[existingVehIndex] = updatedVeh;

        onUpdateCustomer({
          ...existingCustomer,
          name: cleanCustName || existingCustomer.name,
          phone: cleanCustPhone || existingCustomer.phone,
          lastVisit: serviceBaseDate,
          vehicles: updatedVehicles
        });
      }
    }

    // 3. Construct the comprehensive Job Card
    const newJc: JobCard = {
      id: generateUniqueId('JC'),
      jobCardNumber: newJcNumber,
      customerId: assignedCustomerId || generateUniqueId('CUST'),
      customerName: cleanCustName,
      customerPhone: cleanCustPhone,
      arrivalDate: serviceBaseDate,
      entryTime: intakeEntryTime,
      couponNumber: intakeCouponNumber.trim() || undefined,
      lastServiceDate: matchedServiceHistory?.lastServiceDate,
      lastServiceKm: matchedServiceHistory?.lastOdometer,
      lastServiceSummary: matchedServiceHistory ? `${matchedServiceHistory.lastServiceType}: ${matchedServiceHistory.lastComplaints}` : undefined,
      nextServiceDueDate: isPmsIntake
        ? computedNextDueDate
        : matchedServiceHistory?.nextServiceDueDate || computedNextDueDate,
      nextServiceDueKm: computedNextDueKm,
      vehicle: {
        id: vehicleId,
        registrationNumber: cleanReg,
        make: intakeBrand.trim(),
        brand: intakeBrand.trim(),
        model: intakeModel.trim(),
        fuelType: 'Petrol',
        year: 2022,
        vinNumber: cleanVin,
        chassisNumber: cleanVin,
        engineNumber: cleanEngine,
        odometerReading: Number(intakeOdo),
        color: 'Pearl White'
      },
      serviceType: intakeServiceType,
      serviceBillingType: intakeServiceBillingType,
      assignedTechnicianId: intakeTechId,
      assignedTechnicianName: tech?.name,
      bayNumber: intakeBay,
      status: 'Bay Assigned (In Progress)',
      createdAt: new Date().toISOString(),
      estimatedCompletionTime: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString(),
      isInsuranceClaim: false,
      isWarrantyClaim: false,
      isLocked: false,
      inspection: {
        fuelLevel: Number(intakeFuel),
        odometer: Number(intakeOdo),
        inventoryBelongings: {
          spareWheel: true,
          toolKit: true,
          jack: true,
          mats: true,
          stereo: true,
          penDriveOrCd: false
        },
        damages: [],
        customerVoiceComplaints: intakeComplaints.split('.').filter(s => s.trim().length > 0),
        advisorsObservations: ['Vehicle admitted via express check-in. Standard safety checks initiated.', intakeComplaints]
      },
      // Do NOT add any labor charges automatically on check-in
      laborItems: [],
      partsRequested: []
    };

    onCreateJobCard(newJc);
    syncBayForStage(newJc, newJc.status);
    setIsIntakeModalOpen(false);
    setIntakeCouponNumber('');
  };

  const resetIntakeForm = () => {
    setIntakeReg('');
    setIntakeBrand('');
    setIntakeModel('');
    setIntakeCustName('');
    setIntakeCustPhone('');
    setIntakeVin('');
    setIntakeEngineNo('');
    setIntakeOdo(0);
    setIntakeFuel(50);
    setIntakeServiceType('Periodic Maintenance Service');
    setIntakeServiceBillingType('Paid Service');
    setIntakeComplaints('');
    setIntakeCouponNumber('');
    setIntakeArrivalDate(new Date().toISOString().slice(0, 10));
    setIntakeEntryTime(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true }));
    setIntakeBay(firstAvailableBayLabel);
    setIntakeError(null);
    setRegSearchResult(null);
  };

  // Automatically sync Workshop Bay status with Job Card lifecycle stage (never override Maintenance bays)
  const syncBayForStage = (jc: JobCard, stage: JobCardStatus) => {
    if (!bays || !onUpdateBay || !jc.bayNumber) return;
    const targetBay = bays.find(
      (b: any) =>
        b.name === jc.bayNumber ||
        b.bayNumber === jc.bayNumber ||
        (b.name && jc.bayNumber.toLowerCase().includes(b.name.toLowerCase()))
    );
    if (!targetBay) return;
    if (targetBay.status === 'Maintenance') return;

    if (stage === 'Ready for Billing' || stage === 'Delivered') {
      onUpdateBay({
        ...targetBay,
        status: 'Available',
        currentJobCardId: undefined,
        currentVehicleReg: undefined
      });
    } else if (
      stage === 'Bay Assigned (In Progress)' ||
      stage === 'Awaiting Spares' ||
      stage === 'Quality Check'
    ) {
      onUpdateBay({
        ...targetBay,
        status: 'Occupied',
        currentJobCardId: jc.id,
        currentVehicleReg: jc.vehicle?.registrationNumber
      });
    }
  };

  // Convert Appointment to Job Card
  const handleConvertAppointment = (apt: Appointment) => {
    resetIntakeForm();
    setIntakeReg(apt.vehicleReg);
    setIntakeBrand(apt.brand || apt.make || '');
    setIntakeModel(apt.model || '');
    setIntakeCustName(apt.customerName || '');
    setIntakeCustPhone(apt.customerPhone || '');
    setIntakeComplaints(apt.complaintsSummary || '');
    setIsIntakeModalOpen(true);
  };

  // Move Job Card to any target stage (supports drag-and-drop + prev/next buttons)
  const handleMoveToStage = (jc: JobCard, targetStage: JobCardStatus, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (jc.isLocked || jc.status === targetStage) return;

    const hasLinkedInvoice =
      Boolean(jc.invoiceId || jc.invoiceNumber) ||
      (invoices || []).some(
        (inv) =>
          inv.invoiceType !== 'Credit Note' &&
          !String(inv.invoiceNumber || '').toUpperCase().startsWith('CN-') &&
          ((inv.jobCardId && inv.jobCardId === jc.id) ||
            (inv.jobCardNumber && inv.jobCardNumber === jc.jobCardNumber))
      );

    // Automatically close & lock if marked Delivered AND an invoice is already generated
    const updatedJc: JobCard =
      targetStage === 'Delivered' && hasLinkedInvoice
        ? {
            ...jc,
            status: 'Delivered',
            isLocked: true,
            lockedAt: new Date().toISOString(),
            lockedBy: currentUser?.name || 'System Auto-Close',
            lockHash:
              jc.lockHash ||
              `NPL-JC-${jc.jobCardNumber}-${Date.now().toString(36).toUpperCase()}-${Math.random()
                .toString(36)
                .substring(2, 8)
                .toUpperCase()}`,
            reopenedByAdmin: false,
          }
        : { ...jc, status: targetStage };

    onUpdateJobCard(updatedJc);
    syncBayForStage(updatedJc, targetStage);
  };

  // Advance Stage in Kanban
  const handleAdvanceStage = (jc: JobCard, e: React.MouseEvent) => {
    e.stopPropagation();
    if (jc.isLocked) return;

    const stages = KANBAN_COLUMNS.map(c => c.id);
    const currentIdx = stages.indexOf(jc.status);
    if (currentIdx < stages.length - 1) {
      handleMoveToStage(jc, stages[currentIdx + 1]);
    }
  };

  const handleRetreatStage = (jc: JobCard, e: React.MouseEvent) => {
    e.stopPropagation();
    if (jc.isLocked) return;

    const stages = KANBAN_COLUMNS.map(c => c.id);
    const currentIdx = stages.indexOf(jc.status);
    if (currentIdx > 0) {
      handleMoveToStage(jc, stages[currentIdx - 1]);
    }
  };

  const scrollKanban = (direction: 'left' | 'right') => {
    if (!kanbanScrollRef.current) return;
    kanbanScrollRef.current.scrollBy({
      left: direction === 'left' ? -320 : 320,
      behavior: 'smooth'
    });
  };

  return (
    <div className="space-y-5">
      {/* Compact Sub-Tab Header & Actions */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-[#FFFFFF] px-4 py-3 rounded-xl border border-[#E2E8F0]">
        <h2 className="text-base font-bold text-[#0F172A] tracking-tight">
          {activeSubTab === 'kanban'
            ? 'Agile Kanban Board'
            : activeSubTab === 'list'
            ? `Job Card Register (${safeJobCards.length})`
            : `Appointments (${safeAppointments.length})`}
        </h2>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 sm:flex-none">
            <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search Reg, Job Card, Customer..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-9 pr-7 py-2 text-xs bg-[#F1F5F9] border border-[#E2E8F0] text-[#0F172A] placeholder:text-[#64748B] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2450e6] focus:bg-[#FFFFFF] w-full sm:w-60 transition"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#64748B] hover:text-[#0F172A]"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <button
            onClick={() => setShowFilters(!showFilters)}
            className={`px-3 py-2 rounded-lg text-xs font-semibold flex items-center space-x-1.5 border transition ${
              hasActiveFilters || showFilters
                ? 'bg-sky-50 border-[#0EA5E9] text-[#0284C7]'
                : 'bg-[#FFFFFF] border-[#E2E8F0] text-[#0F172A] hover:bg-[#F1F5F9]'
            }`}
            title="Filter by Date, Status, Technician, and Service Type"
          >
            <Filter className="w-3.5 h-3.5" />
            <span>Filters</span>
            {hasActiveFilters && (
              <span className="w-1.5 h-1.5 rounded-full bg-[#0EA5E9]" />
            )}
          </button>

          {activeSubTab === 'appointments' ? (
            <button
              onClick={() => setIsNewAptModalOpen(true)}
              className="px-4 py-2 bg-[#2450e6] hover:bg-[#1d42c4] text-white rounded-lg text-xs font-semibold flex items-center space-x-1.5 transition"
            >
              <Plus className="w-4 h-4" />
              <span>Book Appointment</span>
            </button>
          ) : (
            <button
              onClick={() => {
                resetIntakeForm();
                setIsIntakeModalOpen(true);
              }}
              className="px-4 py-2 bg-[#2450e6] hover:bg-[#1d42c4] text-white rounded-lg text-xs font-semibold flex items-center space-x-1.5 transition"
            >
              <Plus className="w-4 h-4" />
              <span>Create Job Card</span>
            </button>
          )}
        </div>
      </div>

      {/* EXPANDABLE FILTER TOOLBAR */}
      {showFilters && (
        <div className="bg-slate-50/90 border border-slate-200/90 rounded-2xl p-4 text-xs space-y-3 shadow-sm transition">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-200">
            <div className="flex items-center space-x-2">
              <span className="font-bold text-slate-800 flex items-center space-x-1.5">
                <Filter className="w-3.5 h-3.5 text-indigo-600" />
                <span>Search & Filter Engine</span>
              </span>
              <span className="text-[11px] text-slate-500">
                Showing {activeSubTab === 'appointments' ? filteredAppointments.length : filteredCards.length} matching records
              </span>
            </div>
            {hasActiveFilters && (
              <button
                onClick={handleResetFilters}
                className="text-[11px] font-semibold text-rose-600 hover:text-rose-800 flex items-center space-x-1 hover:underline"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Clear All Filters</span>
              </button>
            )}
          </div>

          {activeSubTab === 'appointments' ? (
            <div className="flex flex-wrap gap-3 items-center">
              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Appointment Timing</label>
                <div className="flex flex-wrap gap-1.5">
                  {[
                    { id: 'all', label: 'All Dates' },
                    { id: 'today', label: 'Today' },
                    { id: 'upcoming', label: 'Upcoming' },
                    { id: 'past', label: 'Past Bookings' }
                  ].map(t => (
                    <button
                      key={t.id}
                      onClick={() => setAptFilterDate(t.id as any)}
                      className={`px-3 py-1 rounded-lg text-xs font-semibold transition ${
                        aptFilterDate === t.id
                          ? 'bg-indigo-600 text-white'
                          : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
              {/* Date Filter */}
              <div>
                <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">Date Created / Arrival</label>
                <select
                  value={filterDate}
                  onChange={e => setFilterDate(e.target.value as any)}
                  className="w-full bg-white border border-slate-300 rounded-xl px-2.5 py-1.5 outline-none font-medium"
                >
                  <option value="all">All Dates</option>
                  <option value="today">Today</option>
                  <option value="yesterday">Yesterday</option>
                  <option value="this_week">Past 7 Days</option>
                  <option value="this_month">This Month</option>
                  <option value="custom">Custom Date Range</option>
                </select>

                {filterDate === 'custom' && (
                  <div className="flex items-center space-x-1 mt-1.5">
                    <input
                      type="date"
                      value={filterStartDate}
                      onChange={e => setFilterStartDate(e.target.value)}
                      className="w-1/2 bg-white border border-slate-300 rounded-lg px-2 py-1 text-[11px]"
                      placeholder="Start"
                    />
                    <input
                      type="date"
                      value={filterEndDate}
                      onChange={e => setFilterEndDate(e.target.value)}
                      className="w-1/2 bg-white border border-slate-300 rounded-lg px-2 py-1 text-[11px]"
                      placeholder="End"
                    />
                  </div>
                )}
              </div>

              {/* Status Filter */}
              <div>
                <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">Repair Stage / Status</label>
                <select
                  value={filterStatus}
                  onChange={e => setFilterStatus(e.target.value as any)}
                  className="w-full bg-white border border-slate-300 rounded-xl px-2.5 py-1.5 outline-none font-medium"
                >
                  <option value="all">All Stages ({safeJobCards.length})</option>
                  {KANBAN_COLUMNS.map(col => (
                    <option key={col.id} value={col.id}>
                      {col.title} ({safeJobCards.filter(c => c.status === col.id).length})
                    </option>
                  ))}
                </select>
              </div>

              {/* Technician Filter */}
              <div>
                <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">Assigned Technician</label>
                <select
                  value={filterTech}
                  onChange={e => setFilterTech(e.target.value)}
                  className="w-full bg-white border border-slate-300 rounded-xl px-2.5 py-1.5 outline-none font-medium"
                >
                  <option value="all">All Technicians</option>
                  {safeTechnicians.map(t => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.specialization})
                    </option>
                  ))}
                </select>
              </div>

              {/* Service Type Filter */}
              <div>
                <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">Service Type</label>
                <select
                  value={filterServiceType}
                  onChange={e => setFilterServiceType(e.target.value)}
                  className="w-full bg-white border border-slate-300 rounded-xl px-2.5 py-1.5 outline-none font-medium"
                >
                  <option value="all">All Service Types</option>
                  <option value="Periodic Maintenance Service">Periodic Maintenance Service</option>
                  <option value="Running Repair">Running Repair</option>
                  <option value="Brake & Suspension Overhaul">Brake & Suspension Overhaul</option>
                  <option value="Engine Diagnostics & Tuning">Engine Diagnostics & Tuning</option>
                  <option value="Accidental Repair">Accidental Repair</option>
                </select>
              </div>
            </div>
          )}
        </div>
      )}

      {/* SUBTAB 1: AGILE KANBAN BOARD */}
      {activeSubTab === 'kanban' && (
        <div className="space-y-3">
          {/* Board Navigation & Summary Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-1">
            <div className="flex items-center space-x-3 text-xs text-[#64748B]">
              <span className="font-semibold text-[#0F172A]">
                {filteredCards.filter(c => c.status !== 'Delivered').length} Active Vehicles
              </span>
              <span>·</span>
              <span>{filteredCards.length} Total Displayed</span>
              <span className="hidden md:inline">·</span>
              <span className="hidden md:inline">Drag cards between stages or click a card to open details</span>
            </div>

            <div className="flex items-center space-x-1.5">
              <button
                type="button"
                onClick={() => scrollKanban('left')}
                className="inline-flex items-center space-x-1 px-2.5 py-1.5 rounded-lg bg-[#FFFFFF] border border-[#E2E8F0] text-xs font-medium text-[#0F172A] hover:bg-[#F1F5F9] transition"
                title="Scroll board left"
              >
                <ChevronLeft className="w-3.5 h-3.5 text-[#64748B]" />
                <span>Left</span>
              </button>
              <button
                type="button"
                onClick={() => scrollKanban('right')}
                className="inline-flex items-center space-x-1 px-2.5 py-1.5 rounded-lg bg-[#FFFFFF] border border-[#E2E8F0] text-xs font-medium text-[#0F172A] hover:bg-[#F1F5F9] transition"
                title="Scroll board right"
              >
                <span>Right</span>
                <ChevronRight className="w-3.5 h-3.5 text-[#64748B]" />
              </button>
            </div>
          </div>

          {/* Horizontal Scrollable Lanes */}
          <div
            ref={kanbanScrollRef}
            className="flex items-stretch gap-4 overflow-x-auto pb-4 scrollbar-clean"
          >
            {KANBAN_COLUMNS.map((col, colIdx) => {
              const colGroup = kanbanColumnData.get(col.id) || { cards: [], total: 0 };
              const columnCards = colGroup.cards;
              const columnTotal = colGroup.total;
              const laneLimit = columnLimits[col.id] || 30;
              const visibleColumnCards = columnCards.slice(0, laneLimit);
              const remainingInLane = Math.max(0, columnCards.length - visibleColumnCards.length);
              const isDropTarget = dragOverColumn === col.id;

              return (
                <div
                  key={col.id}
                  onDragOver={(e) => {
                    e.preventDefault();
                    if (dragOverColumn !== col.id) setDragOverColumn(col.id);
                  }}
                  onDragLeave={() => {
                    if (dragOverColumn === col.id) setDragOverColumn(null);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragOverColumn(null);
                    const cardId = e.dataTransfer.getData('text/plain') || draggedCardId;
                    setDraggedCardId(null);
                    if (!cardId) return;
                    const card = safeJobCards.find(c => c.id === cardId);
                    if (card && !card.isLocked) {
                      handleMoveToStage(card, col.id);
                    }
                  }}
                  className={`w-[295px] shrink-0 rounded-xl border flex flex-col max-h-[calc(100vh-270px)] min-h-[500px] overflow-hidden transition-colors ${
                    isDropTarget
                      ? 'bg-sky-50/70 border-[#0EA5E9] ring-2 ring-[#0EA5E9]/20'
                      : 'bg-[#F8FAFC] border-[#E2E8F0]'
                  }`}
                >
                  {/* Stage Top Color Accent Bar */}
                  <div className="h-1 w-full" style={{ backgroundColor: col.accent }} />

                  {/* Column Header */}
                  <div className="px-3.5 py-3 bg-[#FFFFFF] border-b border-[#E2E8F0]">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-xs font-bold text-[#0F172A] tracking-tight truncate">
                        {col.title}
                      </h3>
                      <span className={`text-[11px] font-mono font-bold px-2 py-0.5 rounded-md ${col.badgeBg}`}>
                        {columnCards.length}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center justify-between text-[11px] text-[#64748B]">
                      <span>Stage Value</span>
                      <span className="font-mono font-semibold text-[#2450e6] tabular-nums">
                        Rs. {columnTotal.toLocaleString('en-IN')}
                      </span>
                    </div>
                  </div>

                  {/* Cards Stack */}
                  <div className="p-3 space-y-2.5 overflow-y-auto flex-1 scrollbar-clean">
                    {columnCards.length === 0 ? (
                      <div className="h-28 rounded-lg border border-dashed border-[#CBD5E1] flex flex-col items-center justify-center text-center px-4 text-[#64748B]">
                        <span className="text-[11px] font-medium">No vehicles in stage</span>
                        <span className="text-[10px] mt-0.5 text-[#94A3B8]">Drop a job card here</span>
                      </div>
                    ) : (
                      <>
                      {visibleColumnCards.map((jc) => {
                        const totalLabor = (jc.laborItems || []).reduce((acc, l) => acc + (l.totalAmount || 0), 0);
                        const partsList = jc.partsRequested || jc.partsItems || [];
                        const totalParts = partsList.reduce((acc, p) => acc + (p.totalAmount ?? ((p.quantity || 1) * (p.unitPrice || 0) - (p.discount || 0))), 0);
                        const totalEstimate = totalLabor + totalParts;
                        const isDragging = draggedCardId === jc.id;

                        return (
                          <div
                            key={jc.id}
                            draggable={!jc.isLocked}
                            onDragStart={(e) => {
                              if (jc.isLocked) {
                                e.preventDefault();
                                return;
                              }
                              setDraggedCardId(jc.id);
                              e.dataTransfer.setData('text/plain', jc.id);
                              e.dataTransfer.effectAllowed = 'move';
                            }}
                            onDragEnd={() => {
                              setDraggedCardId(null);
                              setDragOverColumn(null);
                            }}
                            onClick={() => setSelectedJobCard(jc)}
                            className={`bg-[#FFFFFF] rounded-xl p-3.5 border transition-colors duration-150 cursor-pointer group ${
                              isDragging
                                ? 'opacity-50 border-[#0EA5E9] shadow-lg'
                                : jc.isLocked
                                  ? 'border-amber-300 bg-amber-50/35 hover:border-amber-400 shadow-xs hover:shadow-md'
                                  : 'border-[#E2E8F0] hover:border-[#2450e6] shadow-xs hover:shadow-md'
                            }`}
                          >
                            {/* Row 1: Job Card # & Lock/Drag */}
                            <div className="flex items-center justify-between gap-2 mb-1.5">
                              <div className="flex items-center space-x-1.5 min-w-0">
                                {!jc.isLocked && (
                                  <GripVertical className="w-3.5 h-3.5 text-[#CBD5E1] group-hover:text-[#64748B] flex-shrink-0 cursor-grab" />
                                )}
                                <span className="font-mono text-[11px] font-bold text-[#2450e6] truncate">
                                  {jc.jobCardNumber}
                                </span>
                              </div>

                              <div className="flex items-center space-x-1 flex-shrink-0">
                                <span
                                  className={`text-[9px] font-bold px-1.5 py-0.5 rounded border ${
                                    jc.serviceBillingType === 'Free Service'
                                      ? 'bg-emerald-50 text-[#16A34A] border-emerald-200'
                                      : 'bg-sky-50 text-[#0284C7] border-sky-200'
                                  }`}
                                >
                                  {jc.serviceBillingType === 'Free Service' ? 'FREE' : 'PAID'}
                                </span>
                                {jc.isLocked && (
                                  <span
                                    title={currentUser.role === 'Admin' ? 'Closed & Locked — Admin can reopen' : 'Closed & Locked — Only Admin can reopen'}
                                    className="text-[10px] font-semibold text-[#B45309] bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded inline-flex items-center space-x-1"
                                  >
                                    <Lock className="w-2.5 h-2.5" />
                                    <span>Closed</span>
                                  </span>
                                )}
                              </div>
                            </div>

                            {/* Row 2: Vehicle Reg + Make/Model */}
                            <div className="text-sm font-mono font-bold text-[#0F172A] tracking-tight truncate">
                              {jc.vehicle.registrationNumber}
                            </div>
                            <div className="text-[11px] text-[#64748B] truncate mt-0.5">
                              {jc.vehicle.brand} {jc.vehicle.model}
                            </div>

                            {/* Row 3: Customer & Tech Metadata */}
                            <div className="mt-2.5 text-[11px] text-[#64748B] truncate flex items-center space-x-1.5">
                              <User className="w-3 h-3 text-[#94A3B8] flex-shrink-0" />
                              <span className="text-[#0F172A] font-medium truncate">{jc.customerName}</span>
                              {jc.assignedTechnicianName && (
                                <>
                                  <span>·</span>
                                  <span className="truncate">{jc.assignedTechnicianName.split(' ')[0]}</span>
                                </>
                              )}
                            </div>

                            {/* Row 4: Bay & Estimate */}
                            <div className="mt-3 pt-2.5 border-t border-[#E2E8F0] flex items-center justify-between text-[11px]">
                              <span className="font-semibold text-[#0284C7] bg-sky-50 px-2 py-0.5 rounded text-[10px]">
                                {jc.bayNumber || 'Unassigned'}
                              </span>
                              <span className="font-mono font-bold text-[#0F172A] tabular-nums">
                                Rs. {totalEstimate.toLocaleString('en-IN')}
                              </span>
                            </div>

                            {/* Row 5: Stage Controls */}
                            {!jc.isLocked && (
                              <div className="mt-2.5 pt-2 border-t border-[#F1F5F9] flex items-center justify-between">
                                {colIdx > 0 ? (
                                  <button
                                    type="button"
                                    onClick={(e) => handleRetreatStage(jc, e)}
                                    className="text-[11px] font-medium text-[#64748B] hover:text-[#0F172A] hover:bg-[#F1F5F9] px-1.5 py-1 rounded inline-flex items-center space-x-1 transition"
                                    title="Move to previous stage"
                                  >
                                    <ArrowLeft className="w-3 h-3" />
                                    <span>Prev</span>
                                  </button>
                                ) : (
                                  <span />
                                )}

                                {colIdx < KANBAN_COLUMNS.length - 1 && (
                                  <button
                                    type="button"
                                    onClick={(e) => handleAdvanceStage(jc, e)}
                                    className="text-[11px] font-semibold text-[#0EA5E9] hover:text-[#0284C7] hover:bg-sky-50 px-2 py-1 rounded inline-flex items-center space-x-1 transition"
                                    title="Advance to next repair stage"
                                  >
                                    <span>Next Stage</span>
                                    <ArrowRight className="w-3 h-3" />
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                      {remainingInLane > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            setColumnLimits((prev) => ({
                              ...prev,
                              [col.id]: (prev[col.id] || 30) + 30,
                            }))
                          }
                          className="w-full py-2 px-3 rounded-lg bg-[#FFFFFF] border border-[#E2E8F0] hover:border-[#0EA5E9] hover:bg-sky-50 text-[11px] font-semibold text-[#2450e6] transition text-center"
                        >
                          Show 30 more ({remainingInLane.toLocaleString()} remaining)
                        </button>
                      )}
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* SUBTAB 2: LIST VIEW */}
      {activeSubTab === 'list' && (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 text-slate-700 font-bold border-b border-slate-200">
                <th className="p-3.5">Job Card #</th>
                <th className="p-3.5">Vehicle Reg & Model</th>
                <th className="p-3.5">Customer Details</th>
                <th className="p-3.5">Bay & Lead Tech</th>
                <th className="p-3.5 text-center">Status</th>
                <th className="p-3.5 text-center">Record Lock</th>
                <th className="p-3.5 text-right">Estimate (NPR)</th>
                <th className="p-3.5 text-center">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {paginatedListCards.map((jc) => {
                const totalLabor = (jc.laborItems || []).reduce((acc, l) => acc + (l.totalAmount || 0), 0);
                const partsList = jc.partsRequested || jc.partsItems || [];
                const totalParts = partsList.reduce((acc, p) => acc + (p.totalAmount ?? ((p.quantity || 1) * (p.unitPrice || 0) - (p.discount || 0))), 0);
                const totalEstimate = totalLabor + totalParts;

                return (
                  <tr key={jc.id} className="hover:bg-slate-50/80 transition">
                    <td className="p-3.5 font-mono font-bold text-[#2450e6]">
                      <div>{jc.jobCardNumber}</div>
                      <span
                        className={`inline-block mt-1 px-1.5 py-0.5 rounded text-[9px] font-bold border ${
                          jc.serviceBillingType === 'Free Service'
                            ? 'bg-emerald-50 text-[#16A34A] border-emerald-200'
                            : 'bg-sky-50 text-[#0284C7] border-sky-200'
                        }`}
                      >
                        {jc.serviceBillingType || 'Paid Service'}
                      </span>
                    </td>
                    <td className="p-3.5">
                      <div className="font-mono font-bold text-slate-900">{jc.vehicle.registrationNumber}</div>
                      <div className="text-[11px] text-slate-500">{jc.vehicle.brand} {jc.vehicle.model}</div>
                    </td>
                    <td className="p-3.5">
                      <div className="font-semibold text-slate-800">{jc.customerName}</div>
                      <div className="text-[11px] text-slate-500 font-mono">{jc.customerPhone}</div>
                    </td>
                    <td className="p-3.5">
                      <div className="font-semibold text-slate-700">{jc.bayNumber}</div>
                      <div className="text-[11px] text-slate-500">{jc.assignedTechnicianName || 'Unassigned'}</div>
                    </td>
                    <td className="p-3.5 text-center">
                      <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700">
                        {jc.status}
                      </span>
                    </td>
                    <td className="p-3.5 text-center">
                      {jc.isLocked ? (
                        <span
                          title="Closed & Locked — Only Admin can reopen"
                          className="px-2.5 py-0.5 rounded-md text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-300 inline-flex items-center space-x-1"
                        >
                          <Lock className="w-3 h-3" />
                          <span>Closed &amp; Locked</span>
                        </span>
                      ) : (
                        <span className="text-[11px] font-medium text-[#16A34A]">Open</span>
                      )}
                    </td>
                    <td className="p-3.5 text-right font-mono font-bold text-slate-900">
                      Rs. {totalEstimate.toLocaleString()}
                    </td>
                    <td className="p-3.5 text-center">
                      <button
                        type="button"
                        onClick={() => setSelectedJobCard(jc)}
                        className={`px-3 py-1.5 font-semibold rounded-lg transition whitespace-nowrap ${
                          jc.isLocked
                            ? currentUser.role === 'Admin'
                              ? 'bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200'
                              : 'bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200'
                            : 'bg-sky-50 hover:bg-sky-100 text-[#0284C7] border border-sky-200'
                        }`}
                      >
                        {jc.isLocked
                          ? currentUser.role === 'Admin'
                            ? 'View / Re-Open'
                            : 'View (Locked)'
                          : 'Inspect & Edit'}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <PaginationBar
            totalItems={filteredCards.length}
            currentPage={listPage}
            pageSize={listPageSize}
            onPageChange={setListPage}
            onPageSizeChange={(size) => {
              setListPageSize(size);
              setListPage(1);
            }}
            itemLabel="job cards"
          />
        </div>
      )}

      {/* SUBTAB 3: APPOINTMENTS */}
      {activeSubTab === 'appointments' && (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 text-slate-700 font-bold border-b border-slate-200">
                <th className="p-3.5">Booking ID</th>
                <th className="p-3.5">Customer & Phone</th>
                <th className="p-3.5">Vehicle Reg & Model</th>
                <th className="p-3.5">Scheduled Date & Time</th>
                <th className="p-3.5">Service Requested</th>
                <th className="p-3.5 text-center">Share & Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredAppointments.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-slate-400">
                    No appointments matching the selected filter criteria.
                  </td>
                </tr>
              ) : (
                filteredAppointments.map((apt) => (
                  <tr key={apt.id} className="hover:bg-slate-50 transition">
                    <td className="p-3.5 font-mono font-bold text-indigo-700">{apt.id}</td>
                    <td className="p-3.5">
                      <div className="font-semibold text-slate-900">{apt.customerName}</div>
                      <div className="text-[11px] text-slate-500 font-mono">{apt.customerPhone}</div>
                    </td>
                    <td className="p-3.5">
                      <div className="font-mono font-bold text-slate-800">{apt.vehicleReg}</div>
                      <div className="text-[11px] text-slate-500">{apt.brand} {apt.model}</div>
                    </td>
                    <td className="p-3.5 text-slate-700">
                      {apt.dateTime ? new Date(apt.dateTime).toLocaleString() : (apt.scheduledDate || 'Scheduled')}
                    </td>
                    <td className="p-3.5 text-slate-600">{apt.serviceType}</td>
                    <td className="p-3.5 text-center">
                      <div className="flex items-center justify-center space-x-1.5">
                        <button
                          type="button"
                          onClick={() => handleShareAppointmentWhatsApp(apt)}
                          className="px-2.5 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-300 rounded-lg font-bold text-xs flex items-center space-x-1 transition"
                          title="Share appointment details via WhatsApp"
                        >
                          <Share2 className="w-3.5 h-3.5" />
                          <span>WhatsApp</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleCopyAppointmentText(apt)}
                          className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 rounded-lg font-bold text-xs flex items-center space-x-1 transition"
                          title="Copy SMS / Text appointment message"
                        >
                          <Copy className="w-3.5 h-3.5" />
                          <span>SMS / Text</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleConvertAppointment(apt)}
                          className="px-3 py-1 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg font-bold text-xs shadow-sm transition"
                        >
                          Convert to Job Card
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* MODAL: DETAIL INSPECTION */}
      {selectedJobCard && (
        <JobCardDetailModal
          jobCard={selectedJobCard}
          allJobCards={safeJobCards}
          invoices={invoices}
          gatePasses={gatePasses}
          availableParts={availableParts}
          technicians={technicians}
          customers={safeCustomers}
          currentUser={currentUser}
          profile={profile}
          servicePrices={servicePrices}
          bays={bays}
          onUpdatePart={onUpdatePart}
          onUpdateBay={onUpdateBay}
          onClose={() => setSelectedJobCard(null)}
          onUpdateJobCard={(upd) => {
            onUpdateJobCard(upd);
            setSelectedJobCard(upd);
          }}
          onConvertToInvoice={(jc, options) => {
            setSelectedJobCard(null);
            onConvertToInvoice(jc, options);
          }}
          onViewInvoice={onViewInvoice}
          onCreateQuotation={onCreateQuotation}
          onCreateCreditNote={onCreateCreditNote}
          onTriggerReadyNotification={onTriggerReadyNotification}
          isIrdMode={isIrdMode}
          onPrepareEstimateBillAndGatePass={(jc) => {
            setSelectedJobCard(null);
            if (onPrepareEstimateBillAndGatePass) {
              onPrepareEstimateBillAndGatePass(jc);
            }
          }}
        />
      )}

      {/* MODAL: INTAKE JOB CARD — Vantus/NexaERP Light SaaS Dialog */}
      {isIntakeModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/40 backdrop-blur-[2px] p-3 sm:p-6"
          onClick={() => setIsIntakeModalOpen(false)}
        >
          <div
            className="bg-white rounded-2xl shadow-[0_24px_64px_-16px_rgba(16,24,40,0.18)] max-w-5xl w-full max-h-[92vh] flex flex-col border border-[#E8EBF0] overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Pure White Header */}
            <div className="bg-white border-b border-[#ECEEF2] px-6 py-4 flex items-center justify-between gap-4 shrink-0">
              <div className="flex items-center space-x-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-[#F4F2FF] border border-[#E4DEFF] text-[#6347F5] flex items-center justify-center shrink-0">
                  <Car className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h4 className="text-[16px] font-bold text-[#111827] tracking-tight truncate">
                    Vehicle Check-in &amp; Job Card Intake
                  </h4>
                  <p className="text-xs text-[#6B7280] mt-0.5 truncate">
                    Record arrival date, entry time, odometer, VIN, engine number, bay allocation &amp; service scope
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsIntakeModalOpen(false)}
                className="w-9 h-9 rounded-xl border border-[#E5E7EB] bg-white hover:bg-[#F8F9FB] text-[#6B7280] hover:text-[#111827] flex items-center justify-center transition cursor-pointer shrink-0"
                aria-label="Close check-in dialog"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateJobCardSubmit} className="flex flex-col flex-1 min-h-0 text-xs">
              <div className="p-6 bg-[#F8F9FB] space-y-5 overflow-y-auto flex-1">
                {intakeError && (
                  <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-[#DC2626] text-xs font-semibold flex items-center justify-between gap-3">
                    <span>{intakeError}</span>
                    <button
                      type="button"
                      onClick={() => setIntakeError(null)}
                      className="text-[#DC2626] hover:opacity-75 p-1 cursor-pointer shrink-0"
                      aria-label="Dismiss error"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                )}

                {/* Row 1: Check-in Date & Service Billing Mode side-by-side */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  {/* Check-in Arrival Date (B.S. & A.D. Synced) & Entry Time */}
                  <div className="p-4 bg-white rounded-xl border border-[#E8EBF0] space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#374151]">
                        Check-in Date &amp; Entry Time *
                      </span>
                      <span className="text-[11px] text-[#6347F5] font-mono font-semibold bg-[#F4F2FF] px-2 py-0.5 rounded-lg border border-[#E4DEFF]">
                        B.S. {adToBs(intakeArrivalDate).formatted}
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                      <DualCalendarPicker
                        label="Arrival Date *"
                        valueAd={intakeArrivalDate}
                        onChangeAd={(ad) => setIntakeArrivalDate(ad)}
                        compact
                      />
                      <div>
                        <label className="block font-semibold text-[#374151] mb-1">Arrival / Entry Time *</label>
                        <input
                          type="text"
                          value={intakeEntryTime}
                          onChange={e => setIntakeEntryTime(e.target.value)}
                          placeholder="e.g. 09:30 AM"
                          className="w-full h-[38px] border border-[#E5E7EB] rounded-xl px-3 outline-none bg-white font-medium font-mono text-[#111827] focus:border-[#6347F5] focus:ring-2 focus:ring-[#6347F5]/15"
                          required
                        />
                      </div>
                    </div>
                  </div>

                  {/* Free Service / Paid Service Selection */}
                  <div className="p-4 bg-white rounded-xl border border-[#E8EBF0] flex flex-col justify-between space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-xs font-semibold text-[#374151]">
                        Service Billing Mode *
                      </label>
                      <span className="text-[11px] text-[#6B7280]">
                        No labor charges added automatically
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        onClick={() => setIntakeServiceBillingType('Paid Service')}
                        className={`py-2.5 px-3 rounded-xl border text-xs font-semibold transition text-center cursor-pointer ${
                          intakeServiceBillingType === 'Paid Service'
                            ? 'bg-[#6347F5] text-white border-[#6347F5] shadow-xs'
                            : 'bg-white text-[#374151] border-[#E5E7EB] hover:bg-[#F8F9FB]'
                        }`}
                      >
                        Paid Service (Standard)
                      </button>
                      <button
                        type="button"
                        onClick={() => setIntakeServiceBillingType('Free Service')}
                        className={`py-2.5 px-3 rounded-xl border text-xs font-semibold transition text-center cursor-pointer ${
                          intakeServiceBillingType === 'Free Service'
                            ? 'bg-[#16A34A] text-white border-[#16A34A] shadow-xs'
                            : 'bg-white text-[#374151] border-[#E5E7EB] hover:bg-[#F8F9FB]'
                        }`}
                      >
                        Free Service (Warranty / Coupon)
                      </button>
                    </div>
                    {intakeServiceBillingType === 'Free Service' ? (
                      <p className="text-[11px] text-[#15803D] font-medium">
                        Free Service waives labor only for Periodic Maintenance Service (PMS) - 45-Point Checkup. Other labor tasks &amp; spare parts remain billable.
                      </p>
                    ) : (
                      <p className="text-[11px] text-[#6B7280]">
                        Standard taxable service job card with full labor and spare parts billing.
                      </p>
                    )}
                  </div>
                </div>

                {/* Row 2: Quick Lookup (UID + Vehicle Registration side-by-side) */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  {/* Quick Lookup by Passenger UID */}
                  <div className="p-4 rounded-xl bg-white border border-[#E4DEFF] space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-xs font-semibold text-[#6347F5] flex items-center gap-1.5">
                        <Fingerprint className="w-3.5 h-3.5" />
                        <span>Lookup Passenger / Customer by UID</span>
                      </label>
                      <span className="text-[10px] text-[#6B7280]">Auto-generated if new</span>
                    </div>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={intakeCustomerUidQuery}
                        onChange={(e) => {
                          setIntakeCustomerUidQuery(e.target.value);
                          if (intakeUidLookupMsg) setIntakeUidLookupMsg(null);
                        }}
                        placeholder="e.g. ACP-UID-482910"
                        className="flex-1 font-mono uppercase text-xs border border-[#DCD5FE] bg-white rounded-xl px-3 py-2 outline-none focus:border-[#6347F5] focus:ring-2 focus:ring-[#6347F5]/15"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const q = intakeCustomerUidQuery.trim().toUpperCase();
                          if (!q) {
                            setIntakeUidLookupMsg({ type: 'warn', text: 'Enter a Passenger UID to fetch details.' });
                            return;
                          }
                          const found = safeCustomers.find(
                            (c) =>
                              (c.customerUid || '').toUpperCase() === q ||
                              (c.customerUid || '').toUpperCase().includes(q)
                          );
                          if (!found) {
                            setIntakeUidLookupMsg({
                              type: 'warn',
                              text: `No customer found for UID "${q}". Complete the form below to generate a new UID.`,
                            });
                            return;
                          }
                          setIntakeCustName(found.name || '');
                          setIntakeCustPhone(found.phone || '');
                          const primaryVeh = Array.isArray(found.vehicles) ? found.vehicles[0] : undefined;
                          if (primaryVeh && typeof primaryVeh === 'object') {
                            setIntakeReg(primaryVeh.registrationNumber || '');
                            setIntakeBrand(primaryVeh.brand || primaryVeh.make || '');
                            setIntakeModel(primaryVeh.model || '');
                            if (primaryVeh.vinNumber || primaryVeh.chassisNumber) {
                              setIntakeVin(primaryVeh.vinNumber || primaryVeh.chassisNumber || '');
                            }
                            if (primaryVeh.engineNumber) {
                              setIntakeEngineNo(primaryVeh.engineNumber);
                            }
                            if (primaryVeh.odometerReading) {
                              setIntakeOdo(Number(primaryVeh.odometerReading) || 0);
                            }
                          }
                          setIntakeUidLookupMsg({
                            type: 'success',
                            text: `Auto-filled personal & vehicle details from ${found.customerUid} (${found.name}).`,
                          });
                        }}
                        className="px-4 py-2 bg-[#6347F5] hover:bg-[#5236E0] text-white rounded-xl text-xs font-semibold whitespace-nowrap cursor-pointer"
                      >
                        Fetch UID
                      </button>
                    </div>
                    {intakeUidLookupMsg && (
                      <p
                        className={`text-[11px] font-medium ${
                          intakeUidLookupMsg.type === 'success' ? 'text-emerald-700' : 'text-amber-700'
                        }`}
                      >
                        {intakeUidLookupMsg.text}
                      </p>
                    )}
                  </div>

                  {/* Vehicle Registration with Search Button */}
                  <div className="p-4 rounded-xl bg-white border border-[#E8EBF0] space-y-2.5">
                    <label className="block text-xs font-semibold text-[#374151]">
                      Vehicle Registration Number *
                    </label>
                    <div className="flex gap-2">
                      <input
                        value={intakeReg}
                        onChange={e => {
                          setIntakeReg(e.target.value);
                          if (regSearchResult) setRegSearchResult(null);
                        }}
                        onKeyDown={e => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleSearchRegistration();
                          }
                        }}
                        placeholder="e.g. BA 02 CHA 8892"
                        className="flex-1 font-mono font-bold uppercase border border-[#E5E7EB] rounded-xl px-3 py-2 outline-none focus:border-[#6347F5] focus:ring-2 focus:ring-[#6347F5]/15 bg-white"
                        required
                      />
                      <button
                        type="button"
                        onClick={() => handleSearchRegistration()}
                        className="px-4 py-2 bg-[#6347F5] hover:bg-[#5236E0] text-white font-semibold rounded-xl text-xs inline-flex items-center space-x-1.5 transition whitespace-nowrap cursor-pointer"
                      >
                        <Search className="w-3.5 h-3.5" />
                        <span>Search Vehicle</span>
                      </button>
                    </div>

                    {/* Search Match Result Display */}
                    {regSearchResult && regSearchResult.found && (
                      <div className="p-2.5 bg-[#ECFDF3] border border-[#BBF7D0] rounded-lg text-xs space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center space-x-1.5 text-[#14532D] font-bold">
                            <CheckCircle2 className="w-3.5 h-3.5 text-[#16A34A] shrink-0" />
                            <span>Match: {regSearchResult.customerName} ({regSearchResult.customerPhone})</span>
                          </div>
                          {regSearchResult.source && (
                            <span className="text-[10px] font-semibold text-[#15803D] bg-white px-2 py-0.5 rounded border border-[#BBF7D0] whitespace-nowrap">
                              {regSearchResult.source}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-[#166534]">
                          <strong>{regSearchResult.brand} {regSearchResult.model}</strong>
                          {regSearchResult.lastOdometer ? ` · ${regSearchResult.lastOdometer.toLocaleString()} km` : ''}
                          {regSearchResult.visitCount ? ` · ${regSearchResult.visitCount} visit(s)` : ''}
                        </p>
                      </div>
                    )}

                    {regSearchResult && !regSearchResult.found && (
                      <div className="p-2.5 bg-[#FFFBEB] border border-[#FDE68A] rounded-lg text-xs space-y-0.5">
                        <div className="flex items-center space-x-1.5 text-[#92400E] font-bold">
                          <AlertCircle className="w-3.5 h-3.5 text-[#F59E0B] shrink-0" />
                          <span>
                            {regSearchResult.errorMsg || `No Exact Match Found for "${regSearchResult.query}"`}
                          </span>
                        </div>
                        {!regSearchResult.errorMsg && (
                          <p className="text-[11px] text-[#B45309]">
                            Enter details below to register a new customer and vehicle.
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {/* Row 3: Vehicle & Customer Core Details (Structured 2-to-4 Column Grid) */}
                <div className="p-5 bg-white rounded-xl border border-[#E8EBF0] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <div>
                    <label className="block font-semibold text-[#111827] mb-1.5">Vehicle Make / Brand *</label>
                    <input
                      value={intakeBrand}
                      onChange={e => setIntakeBrand(e.target.value)}
                      placeholder="e.g. Hyundai, Toyota"
                      className="w-full border border-[#E5E7EB] rounded-xl px-3 py-2.5 outline-none font-medium bg-white focus:border-[#6347F5] focus:ring-2 focus:ring-[#6347F5]/15"
                      required
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[#111827] mb-1.5">Vehicle Model *</label>
                    <input
                      value={intakeModel}
                      onChange={e => setIntakeModel(e.target.value)}
                      placeholder="e.g. Creta SX, RAV4"
                      className="w-full border border-[#E5E7EB] rounded-xl px-3 py-2.5 outline-none font-medium bg-white focus:border-[#6347F5] focus:ring-2 focus:ring-[#6347F5]/15"
                      required
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[#111827] mb-1.5">VIN / Chassis Number *</label>
                    <input
                      value={intakeVin}
                      onChange={e => setIntakeVin(e.target.value.toUpperCase())}
                      placeholder="MALBB51BLMM123456"
                      className="w-full font-mono uppercase border border-[#E5E7EB] rounded-xl px-3 py-2.5 outline-none bg-white focus:border-[#6347F5] focus:ring-2 focus:ring-[#6347F5]/15"
                      required
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[#111827] mb-1.5">Engine Number *</label>
                    <input
                      value={intakeEngineNo}
                      onChange={e => setIntakeEngineNo(e.target.value.toUpperCase())}
                      placeholder="G4LA-KM99812"
                      className="w-full font-mono uppercase border border-[#E5E7EB] rounded-xl px-3 py-2.5 outline-none bg-white focus:border-[#6347F5] focus:ring-2 focus:ring-[#6347F5]/15"
                      required
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-[#111827] mb-1.5">Customer Full Name *</label>
                    <input
                      value={intakeCustName}
                      onChange={e => setIntakeCustName(e.target.value)}
                      placeholder="e.g. Ram Chandra Shrestha"
                      className="w-full border border-[#E5E7EB] rounded-xl px-3 py-2.5 outline-none font-medium bg-white focus:border-[#6347F5] focus:ring-2 focus:ring-[#6347F5]/15"
                      required
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[#111827] mb-1.5">Phone Number *</label>
                    <input
                      value={intakeCustPhone}
                      onChange={e => setIntakeCustPhone(e.target.value)}
                      placeholder="+977-9841234567"
                      className="w-full border border-[#E5E7EB] rounded-xl px-3 py-2.5 outline-none font-mono font-medium bg-white focus:border-[#6347F5] focus:ring-2 focus:ring-[#6347F5]/15"
                      required
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[#111827] mb-1.5">Odometer (KM) *</label>
                    <input
                      type="number"
                      min="1"
                      value={intakeOdo}
                      onChange={e => setIntakeOdo(parseInt(e.target.value) || 0)}
                      className="w-full font-mono font-bold border border-[#E5E7EB] rounded-xl px-3 py-2.5 outline-none bg-white focus:border-[#6347F5] focus:ring-2 focus:ring-[#6347F5]/15"
                      required
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[#111827] mb-1.5">Intake Fuel Level (%)</label>
                    <input
                      type="number"
                      min="0"
                      max="100"
                      value={intakeFuel}
                      onChange={e => setIntakeFuel(parseInt(e.target.value) || 0)}
                      className="w-full font-mono border border-[#E5E7EB] rounded-xl px-3 py-2.5 outline-none bg-white focus:border-[#6347F5] focus:ring-2 focus:ring-[#6347F5]/15"
                      required
                    />
                  </div>
                </div>

                {/* Row 4: Workshop Dispatch Allocation (3 Columns) */}
                <div className="p-5 bg-white rounded-xl border border-[#E8EBF0] grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <label className="block font-semibold text-[#111827] mb-1.5">Assign Workshop Bay *</label>
                    <select
                      value={intakeBay}
                      onChange={e => {
                        setIntakeBay(e.target.value);
                        if (intakeError) setIntakeError(null);
                      }}
                      className="w-full border border-[#E5E7EB] rounded-xl px-3 py-2.5 outline-none bg-white font-medium"
                      required
                    >
                      {!firstAvailableBayLabel && (
                        <option value="">No vacant bay available</option>
                      )}
                      {liveBayAvailability.map(({ bay, label, effectiveStatus, occupantReg }) => {
                        const isDisabled = effectiveStatus !== 'Available';
                        const suffix =
                          effectiveStatus === 'Maintenance'
                            ? ' — Under Maintenance (Unavailable)'
                            : effectiveStatus === 'Occupied'
                            ? ` — Occupied${occupantReg ? ` (${occupantReg})` : ''} (Unavailable)`
                            : ' — Available';
                        return (
                          <option key={bay.id} value={label} disabled={isDisabled}>
                            {label}{suffix}
                          </option>
                        );
                      })}
                    </select>
                    {!firstAvailableBayLabel && (
                      <p className="text-[11px] text-rose-600 font-medium mt-1">
                        All bays are currently occupied or under maintenance. Update bay status in Master Settings or complete an active job.
                      </p>
                    )}
                  </div>
                  <div>
                    <label className="block font-semibold text-[#111827] mb-1.5">Lead Technician</label>
                    <select
                      value={intakeTechId}
                      onChange={e => setIntakeTechId(e.target.value)}
                      className="w-full border border-[#E5E7EB] rounded-xl px-3 py-2.5 outline-none bg-white font-medium"
                    >
                      {safeTechnicians.map(t => (
                        <option key={t.id} value={t.id}>{t.name} ({t.specialization})</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-[#111827] mb-1.5">Service Type</label>
                    <select
                      value={intakeServiceType}
                      onChange={e => setIntakeServiceType(e.target.value as any)}
                      className="w-full border border-[#E5E7EB] rounded-xl px-3 py-2.5 outline-none bg-white font-medium"
                    >
                      <option value="Periodic Maintenance Service">Periodic Maintenance Service</option>
                      <option value="Running Repair">Running Repair</option>
                      <option value="Brake & Suspension Overhaul">Brake & Suspension Overhaul</option>
                      <option value="Engine Diagnostics & Tuning">Engine Diagnostics & Tuning</option>
                      <option value="Accidental Repair">Accidental Repair</option>
                    </select>
                  </div>
                </div>

                {/* Row 5: Customer Complaints + Promotional Voucher side-by-side */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <div className="p-4 bg-white rounded-xl border border-[#E8EBF0]">
                    <label className="block font-semibold text-[#374151] mb-1.5">
                      Customer Reported Complaints / Scope *
                    </label>
                    <textarea
                      value={intakeComplaints}
                      onChange={e => setIntakeComplaints(e.target.value)}
                      rows={3}
                      placeholder="Describe reported issues, periodic service items, or customer instructions..."
                      className="w-full border border-[#E5E7EB] rounded-xl px-3.5 py-2.5 outline-none bg-white text-[#111827] focus:border-[#6347F5] focus:ring-2 focus:ring-[#6347F5]/15"
                      required
                    />
                  </div>

                  {/* Coupon Number / Voucher Code */}
                  <div className="p-4 bg-white rounded-xl border border-[#FDE68A] space-y-1.5">
                    <label className="block font-semibold text-[#92400E] flex items-center space-x-1.5">
                      <Tag className="w-3.5 h-3.5 text-[#D97706]" />
                      <span>Coupon Number / Promotional Voucher</span>
                    </label>
                    <textarea
                      value={intakeCouponNumber}
                      onChange={e => setIntakeCouponNumber(e.target.value)}
                      placeholder="Enter coupon code (e.g., FESTIVE10, DASH-2025-VOUCHER, VIP-SERVICE)"
                      rows={2}
                      className="w-full border border-[#FDE68A] rounded-xl px-3 py-2 outline-none font-mono text-xs bg-[#FFFBEB]/40 text-[#111827] focus:border-[#D97706] focus:ring-2 focus:ring-[#D97706]/15"
                    />
                    <p className="text-[11px] text-[#B45309]">
                      Attached permanently to this Job Card and applied automatically upon invoice billing.
                    </p>
                  </div>
                </div>
              </div>

              {/* Pinned Bottom Footer */}
              <div className="px-6 py-4 bg-white border-t border-[#ECEEF2] flex items-center justify-between gap-3 shrink-0">
                <span className="text-[11px] text-[#6B7280] hidden sm:inline">
                  All fields marked with * are required for job card issuance.
                </span>
                <div className="flex items-center space-x-2.5 ml-auto">
                  <button
                    type="button"
                    onClick={() => setIsIntakeModalOpen(false)}
                    className="h-9 px-4 border border-[#E5E7EB] bg-white text-[#374151] hover:bg-[#F8F9FB] rounded-xl font-semibold transition cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="h-9 px-5 bg-[#6347F5] hover:bg-[#5236E0] text-white rounded-xl font-semibold inline-flex items-center space-x-1.5 shadow-xs transition cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Generate Job Card</span>
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: BOOK APPOINTMENT — Vantus/NexaERP Light SaaS Dialog */}
      {isNewAptModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/40 backdrop-blur-[2px] p-3 sm:p-6"
          onClick={() => setIsNewAptModalOpen(false)}
        >
          <div
            className="bg-white rounded-2xl shadow-[0_24px_64px_-16px_rgba(16,24,40,0.18)] max-w-3xl w-full max-h-[92vh] flex flex-col border border-[#E8EBF0] overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-white border-b border-[#ECEEF2] px-6 py-4 flex items-center justify-between gap-4 shrink-0">
              <div className="flex items-center space-x-3">
                <div className="w-10 h-10 rounded-xl bg-[#F4F2FF] border border-[#E4DEFF] text-[#6347F5] flex items-center justify-center shrink-0">
                  <Calendar className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-[16px] text-[#111827] tracking-tight leading-tight">
                    Book Service Appointment
                  </h3>
                  <p className="text-xs text-[#6B7280] mt-0.5">
                    Schedule customer arrival slot &amp; share booking confirmation
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsNewAptModalOpen(false)}
                className="w-9 h-9 rounded-xl border border-[#E5E7EB] bg-white hover:bg-[#F8F9FB] text-[#6B7280] hover:text-[#111827] flex items-center justify-center transition cursor-pointer shrink-0"
                aria-label="Close appointment dialog"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={(e) => handleCreateAppointmentSubmit(e, 'save')}
              className="flex flex-col flex-1 min-h-0 text-xs"
            >
              <div className="p-6 bg-[#F8F9FB] space-y-4 overflow-y-auto flex-1">
                <div className="bg-white rounded-xl border border-[#E8EBF0] p-5 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block font-semibold text-[#111827] mb-1.5">Customer Full Name *</label>
                    <input
                      value={aptName}
                      onChange={e => setAptName(e.target.value)}
                      placeholder="e.g. Ramesh Thapa"
                      className="w-full border border-[#E5E7EB] rounded-xl px-3.5 py-2.5 outline-none font-medium bg-white focus:border-[#6347F5] focus:ring-2 focus:ring-[#6347F5]/15"
                      required
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[#111827] mb-1.5">Phone Number *</label>
                    <input
                      value={aptPhone}
                      onChange={e => setAptPhone(e.target.value)}
                      placeholder="+977-9841234567"
                      className="w-full border border-[#E5E7EB] rounded-xl px-3.5 py-2.5 outline-none font-mono font-medium bg-white focus:border-[#6347F5] focus:ring-2 focus:ring-[#6347F5]/15"
                      required
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label className="block font-semibold text-[#111827] mb-1.5">Vehicle Reg # *</label>
                    <input
                      value={aptReg}
                      onChange={e => setAptReg(e.target.value.toUpperCase())}
                      placeholder="BA 02 CHA 8892"
                      className="w-full font-mono uppercase font-bold border border-[#E5E7EB] rounded-xl px-3.5 py-2.5 outline-none bg-white focus:border-[#6347F5] focus:ring-2 focus:ring-[#6347F5]/15"
                      required
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[#111827] mb-1.5">Make / Brand *</label>
                    <input
                      value={aptMake}
                      onChange={e => setAptMake(e.target.value)}
                      placeholder="e.g. Toyota, Hyundai"
                      className="w-full border border-[#E5E7EB] rounded-xl px-3.5 py-2.5 outline-none font-medium bg-white focus:border-[#6347F5] focus:ring-2 focus:ring-[#6347F5]/15"
                      required
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[#111827] mb-1.5">Model *</label>
                    <input
                      value={aptModel}
                      onChange={e => setAptModel(e.target.value)}
                      placeholder="e.g. RAV4, Creta"
                      className="w-full border border-[#E5E7EB] rounded-xl px-3.5 py-2.5 outline-none font-medium bg-white focus:border-[#6347F5] focus:ring-2 focus:ring-[#6347F5]/15"
                      required
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block font-semibold text-[#111827] mb-1.5">Scheduled Date &amp; Time *</label>
                    <input
                      type="datetime-local"
                      value={aptDate}
                      onChange={e => setAptDate(e.target.value)}
                      className="w-full border border-[#E5E7EB] rounded-xl px-3.5 py-2.5 outline-none font-medium bg-white focus:border-[#6347F5] focus:ring-2 focus:ring-[#6347F5]/15"
                      required
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[#111827] mb-1.5">Service Type *</label>
                    <select
                      value={aptService}
                      onChange={e => setAptService(e.target.value)}
                      className="w-full border border-[#E5E7EB] rounded-xl px-3.5 py-2.5 outline-none bg-white font-medium"
                    >
                      <option value="Periodic Maintenance Service">Periodic Maintenance Service</option>
                      <option value="Running Repair">Running Repair</option>
                      <option value="Brake & Suspension Overhaul">Brake & Suspension Overhaul</option>
                      <option value="Engine Diagnostics & Tuning">Engine Diagnostics & Tuning</option>
                      <option value="Accidental Repair">Accidental Repair</option>
                      <option value="Wash & Detailing">Wash & Detailing</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block font-semibold text-[#111827] mb-1.5">
                    Customer Reported Complaints / Scope
                  </label>
                  <textarea
                    value={aptComplaints}
                    onChange={e => setAptComplaints(e.target.value)}
                    placeholder="e.g. 40,000 km general service, check front suspension rattle, AC cooling inspection..."
                    rows={3}
                    className="w-full border border-[#E5E7EB] rounded-xl px-3.5 py-2.5 outline-none bg-white focus:border-[#6347F5] focus:ring-2 focus:ring-[#6347F5]/15"
                  />
                </div>
                </div>
              </div>

              <div className="px-6 py-4 bg-white border-t border-[#ECEEF2] flex flex-wrap items-center justify-between gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setIsNewAptModalOpen(false)}
                  className="h-9 px-4 border border-[#E5E7EB] bg-white text-[#374151] hover:bg-[#F8F9FB] text-xs font-semibold rounded-xl transition cursor-pointer"
                >
                  Cancel
                </button>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={(e) => handleCreateAppointmentSubmit(e, 'whatsapp')}
                    className="h-9 px-3.5 bg-white hover:bg-[#ECFDF3] text-[#15803D] border border-[#BBF7D0] rounded-xl text-xs font-semibold inline-flex items-center space-x-1.5 transition cursor-pointer"
                    title="Save and open prefilled WhatsApp message"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                    <span>Book &amp; WhatsApp</span>
                  </button>
                  <button
                    type="button"
                    onClick={(e) => handleCreateAppointmentSubmit(e, 'copy')}
                    className="h-9 px-3.5 bg-white hover:bg-[#F8F9FB] text-[#111827] border border-[#E5E7EB] rounded-xl text-xs font-semibold inline-flex items-center space-x-1.5 transition cursor-pointer"
                    title="Save and copy SMS message to clipboard"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>Book &amp; Copy SMS</span>
                  </button>
                  <button
                    type="submit"
                    className="h-9 px-5 bg-[#6347F5] hover:bg-[#5236E0] text-white rounded-xl text-xs font-semibold shadow-xs transition cursor-pointer"
                  >
                    Book Appointment
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
