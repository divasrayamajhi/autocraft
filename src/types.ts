// Nepal Workshop ERP & DMS Types
// Compliant with Nepal Government IRD (Inland Revenue Department) 13% VAT Laws

export type UserRole = 
  | 'Admin' 
  | 'Service Advisor' 
  | 'Technician' 
  | 'Inventory Manager' 
  | 'Cashier';

export type StaffVerificationStatus =
  | 'Verified'
  | 'Pending Developer Approval'
  | 'Rejected';

export interface UserAccount {
  id: string;
  name: string;
  username: string;
  email: string;
  phone: string;
  role: UserRole;
  password?: string;
  avatarUrl?: string;
  isActive: boolean;
  verificationStatus?: StaffVerificationStatus;
  requestedBy?: string;
  requestedAt?: string;
  approvedBy?: string;
  approvedAt?: string;
  rejectionReason?: string;
  permissions: {
    canEditMasters: boolean;
    canCreateJobCard: boolean;
    canEditJobCard: boolean;
    canIssueBill: boolean;
    canManageInventory: boolean;
    canViewFinancials: boolean;
    canManageWarranty: boolean;
    canManageFinancialAccounts?: boolean;
    canViewBankAccountNumber?: boolean;
  };
}

export function getDefaultPermissionsForRole(role: UserRole): UserAccount['permissions'] {
  switch (role) {
    case 'Admin':
      return {
        canEditMasters: true,
        canCreateJobCard: true,
        canEditJobCard: true,
        canIssueBill: true,
        canManageInventory: true,
        canViewFinancials: true,
        canManageWarranty: true,
        canManageFinancialAccounts: true,
        canViewBankAccountNumber: true
      };
    case 'Service Advisor':
      return {
        canEditMasters: false,
        canCreateJobCard: true,
        canEditJobCard: true,
        canIssueBill: false,
        canManageInventory: false,
        canViewFinancials: false,
        canManageWarranty: true
      };
    case 'Technician':
      return {
        canEditMasters: false,
        canCreateJobCard: false,
        canEditJobCard: false,
        canIssueBill: false,
        canManageInventory: false,
        canViewFinancials: false,
        canManageWarranty: false
      };
    case 'Inventory Manager':
      return {
        canEditMasters: false,
        canCreateJobCard: false,
        canEditJobCard: false,
        canIssueBill: false,
        canManageInventory: true,
        canViewFinancials: false,
        canManageWarranty: true
      };
    case 'Cashier':
      return {
        canEditMasters: false,
        canCreateJobCard: false,
        canEditJobCard: false,
        canIssueBill: true,
        canManageInventory: false,
        canViewFinancials: true,
        canManageWarranty: false,
        canManageFinancialAccounts: false,
        canViewBankAccountNumber: false
      };
    default:
      return {
        canEditMasters: false,
        canCreateJobCard: false,
        canEditJobCard: false,
        canIssueBill: false,
        canManageInventory: false,
        canViewFinancials: false,
        canManageWarranty: false
      };
  }
}

export interface WorkshopProfile {
  name: string;
  legalEntityName: string;
  panVatNumber: string; // 9-digit Nepal PAN/VAT
  address: string;
  city: string;
  district: string;
  province: string;
  contactNumber: string;
  email: string;
  website: string;
  fiscalYear: string; // e.g. "2081/2082"
  irdCbmsEnabled: boolean;
  irdApiUrl: string;
  irdUsername: string;
  irdCbmsEnvironment?: 'uat' | 'production';
  currencySymbol: string; // 'Rs.'
  currencyCode: string; // 'NPR'
  defaultVatRate: number; // 13%
  subdomain?: string;
}

export type NepalPaymentMethod = 
  | 'Cash'
  | 'Fonepay (Dynamic QR)'
  | 'NCHL NepalPay (Dynamic QR)'
  | 'eSewa Wallet'
  | 'Khalti Wallet'
  | 'connectIPS / Bank Transfer'
  | 'Credit / Cheque'
  | 'Cashless Insurance Settlement';

export interface ServicePriceItem {
  id: string;
  code: string; // e.g., "SRV-GEN-01"
  name: string;
  category: 'General Service' | 'Brake & Suspension' | 'Engine & Transmission' | 'Electrical & AC' | 'Dent & Paint' | 'Detailing';
  standardHours?: number;
  fixedPrice?: number; // Fixed price in NPR
  baseLaborRate: number; // Fixed labor price / base rate in NPR
  vatRate: number; // 13%
  isTaxable: boolean;
  description: string;
}

export interface WorkshopBay {
  id: string;
  bayNumber: string;
  name: string;
  type: '2-Post Electro-Hydraulic Lift' | 'Scissor Express Lift' | '3D Wheel Alignment Bay' | 'Diagnostics & Electrical' | 'Paint Booth & Oven' | 'Washing & Detailing Bay';
  currentJobCardId?: string;
  currentVehicleReg?: string;
  assignedTechnicianId?: string;
  status: 'Occupied' | 'Available' | 'Maintenance';
}

export interface Technician {
  id: string;
  name: string;
  phone: string;
  specialization: string;
  experienceYears: number;
  assignedBayId?: string;
  commissionPercentage: number;
  isActive: boolean;
  monthlyTargetHours: number;
  completedHoursThisMonth: number;
}

export interface Vehicle {
  id: string;
  registrationNumber: string; // Nepal Format: e.g., "BA 02 CHA 8892" or "02-031 PA 4455"
  chassisNumber?: string; // VIN
  vinNumber?: string;
  engineNumber: string;
  make: string; // e.g., Hyundai, Suzuki, Tata, Toyota, Mahindra, Kia, etc.
  brand?: string; // Alias for make
  model: string; // e.g., Creta, Brezza, Nexon, Scorpio, Hilux
  variant?: string;
  year: number;
  fuelType: 'Petrol' | 'Diesel' | 'EV' | 'Hybrid';
  color: string;
  odometerReading: number;
  customerName?: string;
  insuranceCompany?: string;
  insurancePolicyNumber?: string;
  totalServiceCount?: number;
  totalBilledAmount?: number;
  lastServiceDate?: string;
  lastServiceType?: string;
  lastJobCardNumber?: string;
  nextServiceDueDate?: string;
  nextServiceDueKm?: number;
  photoUrl?: string;
}

export interface Customer {
  id: string;
  customerUid?: string;
  name: string;
  phone: string;
  email: string;
  address: string;
  district?: string;
  panNumber?: string;
  panVatNumber?: string; // If corporate/fleet buyer in Nepal
  gstNumber?: string;
  customerType: 'Individual' | 'Corporate' | 'Fleet / Taxi' | 'Government / NGO' | 'Fleet / Corporate' | 'Insurance Co. Partner';
  pricingTier?: 'Retail' | 'Fleet' | 'Insurance' | 'Wholesale';
  vehicles: Vehicle[];
  totalSpent: number;
  outstandingBalance?: number;
  createdAt: string;
  lastVisit: string;
  version?: number;
  lastModifiedBy?: string;
  lastModifiedByRole?: string;
  lastModifiedAt?: string;
}

// End-to-End Spare Parts Lifecycle
export interface SparePart {
  id: string;
  sku: string; // SKU code
  partNumber: string;
  oemNumber: string;
  name: string;
  category: 'Engine' | 'Filters & Fluids' | 'Brakes' | 'Suspension & Steering' | 'Electrical' | 'Transmission' | 'Body & Glass' | 'Accessories';
  compatibleModels: string[]; // e.g. ["Hyundai Creta 1.5", "Kia Seltos"]
  rackLocation: string; // e.g. "Rack-B-04"
  barcode: string;
  costPrice: number; // NPR Purchase cost (excluding VAT)
  sellingPrice: number; // NPR Retail price (excluding VAT)
  vatRate: number; // 13%
  hsnSacCode: string; // Nepal Customs / HS Code
  currentStock: number;
  minReorderLevel: number;
  maxStockLevel: number;
  safetyStock: number;
  monthlyConsumption: number;
  unit: 'pcs' | 'sets' | 'liters' | 'meters' | 'bottles';
  fmsClass: 'Fast' | 'Medium' | 'Slow'; // FMS classification
  abcClass: 'A' | 'B' | 'C'; // ABC valuation classification
  substitutePartIds: string[]; // Cross-reference / substitute parts
  leadTimeDays: number;
  lastRestockedDate: string;
  preferredVendor: string;
  purchaseHistory?: {
    date: string;
    poNumber: string;
    supplierName: string;
    quantity: number;
    unitCost: number;
  }[];
  // Stock Tracking (Quantity-only, Batch+Expiry FEFO, or Serial/IMEI) & Schedule 13 Excise
  trackingMode?: 'quantity' | 'batch_expiry' | 'serial_imei';
  warrantyMonths?: number;
  exciseMode?: 'none' | 'percent' | 'per_unit';
  exciseRate?: number; // % when exciseMode === 'percent', NPR/unit when 'per_unit'
  version?: number;
  lastModifiedBy?: string;
  lastModifiedByRole?: string;
  lastModifiedAt?: string;
}

export interface PartSupplier {
  id: string;
  name: string;
  contactPerson: string;
  phone: string;
  email: string;
  panVatNumber: string;
  address: string;
  city: string;
  leadTimeDays: number;
  paymentTerms: string;
  notes?: string;
  updatedAt: string;
}

export interface PartsQuotationItem {
  partId: string;
  partName: string;
  sku: string;
  quantity: number;
  unitPrice: number;
  discount: number;
  vatRate: number;
  total: number;
}

export interface PartsQuotation {
  id: string;
  quotationNumber: string;
  customerId: string;
  customerName: string;
  customerPhone?: string;
  date: string;
  expiryDate: string;
  items: PartsQuotationItem[];
  subtotal: number;
  vatAmount: number;
  grandTotal: number;
  status: 'Draft' | 'Sent' | 'Approved' | 'Converted to Order' | 'Expired';
  gatePassId?: string;
  gatePassNumber?: string;
  isEstimateBill?: boolean;
  jobCardId?: string;
  jobCardNumber?: string;
  vehicleReg?: string;
  vehicleMake?: string;
  vehicleModel?: string;
  vinNumber?: string;
  engineNumber?: string;
  isAccidentInsuranceEstimate?: boolean;
  insuranceCompany?: string;
  claimNumber?: string;
  laborItems?: {
    id: string;
    description: string;
    hours: number;
    ratePerHour: number;
    totalAmount: number;
  }[];
  customerShareEstimated?: number;
  insuranceShareEstimated?: number;
  estimatedSalvageDeduction?: number;
  notes?: string;
}

export interface CompanyBillingDetails {
  isCompanyBill: boolean;
  companyName: string;
  panVatNumber: string;
  address: string;
  phone: string;
}

export interface PartsSalesOrder {
  id: string;
  orderNumber: string;
  quotationId?: string;
  customerId: string;
  customerName: string;
  customerPhone?: string;
  pricingTier?: 'Retail' | 'Fleet' | 'Wholesale';
  paymentMethod?: NepalPaymentMethod;
  paymentStatus?: 'Paid' | 'Unpaid';
  date: string;
  items: PartsQuotationItem[];
  grossSubtotal?: number;
  discountType?: 'percent' | 'amount';
  discountValue?: number;
  discountAmount?: number;
  subtotal: number;
  vatAmount: number;
  grandTotal: number;
  dispatchStatus: 'Pending' | 'Partially Dispatched' | 'Fully Dispatched';
  invoiceStatus: 'Not Invoiced' | 'Invoiced' | 'Estimate Issued';
  invoiceId?: string;
  invoiceNumber?: string;
  estimateNumber?: string;
  gatePassId?: string;
  gatePassNumber?: string;
  companyBilling?: CompanyBillingDetails;
}

export interface PartsSalesReturn {
  id: string;
  returnNumber: string;
  originalInvoiceNumber: string;
  customerId: string;
  customerName: string;
  date: string;
  reason: string;
  items: {
    partId: string;
    partName: string;
    quantity: number;
    unitPrice: number;
    vatAmount: number;
    refundAmount: number;
  }[];
  totalRefundAmount: number;
  creditNoteNumber: string;
  status: 'Approved' | 'Restocked';
}

export type JobCardStatus = 
  | 'Appointment / Intake'
  | 'Vehicle Check-in'
  | 'Bay In-Progress'
  | 'Bay Assigned (In Progress)'
  | 'Awaiting Spares'
  | 'Quality Check'
  | 'Ready for Billing'
  | 'Billed & Locked'
  | 'Delivered';

export interface JobCardLaborItem {
  id: string;
  serviceId?: string;
  code?: string;
  description: string;
  hoursEstimated?: number;
  hours?: number;
  ratePerHour: number;
  totalAmount?: number;
  vatRate: number; // 13%
  technicianId?: string;
  technicianName?: string;
  status?: 'Pending' | 'In Progress' | 'Completed';
}

export interface JobCardPartItem {
  id: string;
  partId: string;
  partNumber: string;
  name?: string;
  partName?: string;
  quantity: number;
  unitPrice: number;
  totalAmount?: number;
  vatRate: number; // 13%
  discount?: number;
  requisitionStatus?: string;
  isWarrantyCovered?: boolean;
  isInsuranceCovered?: boolean;
  isCoveredByInsurance?: boolean;
}

export interface JobCard {
  id: string;
  jobCardNumber: string; // e.g. "JC-81-0021"
  customerId: string;
  customerName: string;
  customerPhone: string;
  customerPan?: string;
  vehicle: Vehicle;
  serviceType: 'Periodic Maintenance Service' | 'Major Mechanical Repair' | 'Running Repair' | 'Accident & Dent Paint' | 'Electrical & AC' | 'Warranty Service' | string;
  serviceBillingType?: 'Paid Service' | 'Free Service';
  assignedTechnicianId?: string;
  assignedTechnicianName?: string;
  bayNumber: string;
  status: JobCardStatus;
  createdAt: string;
  estimatedCompletionTime: string;
  actualDeliveredTime?: string;
  isInsuranceClaim: boolean;
  insuranceCompanyName?: string;
  insuranceClaimNumber?: string;
  isWarrantyClaim: boolean;
  warrantyClaimId?: string;
  
  // Immutability Seal & Admin Re-open
  isLocked: boolean;
  lockedAt?: string;
  lockedBy?: string;
  lockHash?: string; // SHA/Cryptographic stamp
  reopenedByAdmin?: boolean;
  reopenedBy?: string;
  reopenedAt?: string;
  reopenReason?: string;

  // Vehicle Check-in Timestamps & Service History Context
  arrivalDate?: string;
  entryTime?: string;
  lastServiceDate?: string;
  lastServiceKm?: number;
  lastServiceSummary?: string;
  nextServiceDueDate?: string;
  nextServiceDueKm?: number;

  // Coupon / Promotional Voucher
  couponNumber?: string;
  couponNotes?: string;

  // Billing & IRD Tax Invoice Reference (supports separate supplementary invoices on re-opened paid job cards)
  invoiceId?: string;
  invoiceNumber?: string;
  billedLaborIds?: string[];
  billedPartIds?: string[];
  invoiceHistory?: {
    invoiceId: string;
    invoiceNumber: string;
    date: string;
    amount: number;
    status: string;
  }[];
  readyNotificationSentAt?: string;

  inspection: {
    fuelLevel: number; // 0 - 100%
    odometer: number;
    inventoryBelongings: {
      spareWheel: boolean;
      toolKit: boolean;
      jack: boolean;
      mats: boolean;
      stereo: boolean;
      penDriveOrCd?: boolean;
    };
    damages: {
      location: string;
      description: string;
      type: 'Scratch' | 'Dent' | 'Broken' | 'Paint Chip';
    }[];
    customerVoiceComplaints: string[];
    advisorsObservations: string[];
  };

  laborItems: JobCardLaborItem[];
  partsItems?: JobCardPartItem[];
  partsRequested?: JobCardPartItem[];
  version?: number;
  lastModifiedBy?: string;
  lastModifiedByRole?: string;
  lastModifiedAt?: string;
}

export interface Appointment {
  id: string;
  appointmentNumber: string;
  customerName: string;
  customerPhone: string;
  vehicleReg: string;
  make: string;
  brand?: string;
  model: string;
  dateTime: string;
  scheduledDate?: string;
  serviceType: string;
  complaintsSummary: string;
  pickupRequired: boolean;
  status: 'Scheduled' | 'Vehicle Arrived' | 'Converted to JobCard' | 'Cancelled';
}

// Nepal IRD E-Billing Compliant Invoice
export interface Invoice {
  id: string;
  invoiceNumber: string; // e.g. "INV-81/82-0194"
  fiscalYear?: string; // "2081/2082"
  jobCardId: string;
  jobCardNumber: string;
  salesOrderId?: string;
  salesOrderNumber?: string;
  pricingTier?: string;
  date?: string; // Gregorian date
  bsDate?: string; // Bikram Sambat Date e.g. "2081-05-28"
  customerId?: string;
  customerName: string;
  customerPhone: string;
  customerAddress?: string;
  customerPan?: string;
  customerPanVat?: string; // Buyer PAN
  // Corporate / Company Tax Invoice Billing Fields
  billedToType?: 'Individual' | 'Company';
  companyName?: string;
  companyAddress?: string;
  companyPhone?: string;
  buyerContactPerson?: string; // Original customer / vehicle owner name when billed to company
  vehicleReg: string;
  vehicleBrand?: string;
  vehicleModel: string;
  type: string; // 'Tax Invoice' | 'Cashless Insurance Invoice' | 'Warranty Claim Invoice' | 'Credit Note' | etc.
  originalInvoiceId?: string; // Linked Tax Invoice ID when type === 'Credit Note'
  originalInvoiceNumber?: string; // Linked Tax Invoice # when type === 'Credit Note'
  creditNoteReason?: string;
  
  // Tax Computations per Nepal IRD
  subTotal?: number;
  taxableAmount?: number;
  discountType?: 'percent' | 'amount';
  discountValue?: number;
  discountTotal?: number;
  vatRate?: number;
  vatAmount?: number;
  partsTaxableAmount?: number;
  partsVatAmount?: number; // 13%
  laborTaxableAmount?: number;
  laborVatAmount?: number; // 13%
  totalTaxableAmount?: number;
  totalNonTaxableAmount?: number;
  totalVatAmount?: number; // 13%
  totalDiscount?: number;
  roundOff?: number;
  billCategory?: 'VAT' | 'PAN'; // VAT = 13% VAT Tax Invoice, PAN = Non-VAT PAN Bill (0% VAT)
  exciseAmount?: number; // Schedule 13 Excise Duty (added before 13% VAT)
  customerTdsWithheld?: number; // Advance tax credit withheld by customer on receipt
  grandTotal: number; // In NPR
  
  paidAmount?: number;
  amountPaid?: number;
  balanceDue: number;
  status?: 'Paid' | 'Partially Paid' | 'Unpaid' | 'Voided';
  paymentStatus?: 'Paid' | 'Partially Paid' | 'Unpaid' | 'Voided';
  paymentMethod?: string;
  paymentReference?: string;
  createdAt?: string;
  enteredBy?: string;
  
  // IRD E-Billing Integration Fields
  irdCompliance?: {
    isTransmittedToCbms: boolean;
    cbmsSyncTimestamp?: string;
    irdAcknowledgementCode?: string;
    irdQrData?: string;
    fiscalYearTag: string;
    sellerPan: string; // Workshop PAN
  };
  irdSyncDetails?: {
    isSynced: boolean;
    syncedAt: string;
    cbmsAckNumber: string;
    fiscalYear: string;
  };
  isRealtimeSynced?: boolean;
  cbmsQueuedAt?: string;

  // IRD Electronic Invoice Procedure 2082 — Print / Copy Tracking (Materialised View)
  isPrinted?: boolean;
  printCount?: number;
  printedTime?: string;
  printedBy?: string;

  // IRD Cancellation / Void Metadata (kept permanently on record; never hard-deleted)
  isCancelled?: boolean;
  cancelledAt?: string;
  cancelledBy?: string;
  cancellationReason?: string;
  cancellationCreditNoteNumber?: string;

  // Immutability lock - Even Admin cannot edit once issued
  isLocked: boolean;
  lockedAt?: string;
  lockedBy?: string;
  cryptographicSignature?: string;

  payments?: {
    id: string;
    method: NepalPaymentMethod | string;
    amount: number;
    referenceNumber?: string;
    gatewayTransactionId?: string;
    date: string;
  }[];

  items?: {
    id: string;
    itemType: 'Part' | 'Labor' | 'Service';
    description: string;
    hsnSacCode?: string;
    quantity: number;
    unitPrice: number;
    taxableAmount: number;
    exciseAmount?: number;
    vatRate: number;
    vatAmount: number;
    totalAmount: number;
    batchNumber?: string;
    expiryDate?: string;
    serialNumbers?: string[];
    warrantyEndDate?: string;
  }[];
  dueDate?: string;
  documentStatus?: DocumentLifecycleStatus;
  cbmsStatus?: CbmsSubmissionStatus;
  financialAccountId?: string;
  currencyCode?: string;
  version?: number;
  lastModifiedBy?: string;
  lastModifiedByRole?: string;
  lastModifiedAt?: string;
}

export type BayArea = WorkshopBay;

export type PurchaseOrderStatus = 
  | 'Draft'
  | 'Pending'
  | 'Pending Approval'
  | 'Ordered'
  | 'Received'
  | 'Partially Received'
  | 'Fully Received'
  | 'Cancelled';

export interface PurchaseOrderItem {
  partId: string;
  partNumber: string;
  partName: string;
  currentStock?: number;
  orderedQuantity: number;
  receivedQuantity?: number;
  unitCost: number;
  discountPercent?: number;
  discountAmount?: number;
  vatRate?: number; // 13%
  vatAmount?: number;
  lineTotal: number;
  // For backwards compatibility
  quantity?: number;
  unitPrice?: number;
  total?: number;
}

export interface PurchaseOrder {
  id: string;
  poNumber: string;
  date: string;
  expectedDeliveryDate?: string;
  supplierName: string;
  supplierContact?: string;
  supplierAddress?: string;
  supplierPanVat?: string;
  paymentTerms?: string;
  notes?: string;
  status: PurchaseOrderStatus;
  items: PurchaseOrderItem[];
  subtotal: number;
  discountTotal?: number;
  taxableAmount?: number;
  vatTotal?: number;
  totalAmount: number;
  createdAt?: string;
  updatedAt?: string;
  vendorName?: string; // backwards compatibility
  supplierId?: string;
  billNumber?: string;
  dueDate?: string;
  paidAmount?: number;
  balanceDue?: number;
  paymentStatus?: 'Paid' | 'Partially Paid' | 'Unpaid';
  documentStatus?: DocumentLifecycleStatus;
  currencyCode?: string;
  // IRD Purchase Bill Separation: Stock Purchase Orders are operational (non-IRD).
  // ONLY explicitly entered Supplier Purchase Bills (isPurchaseBill: true) enter the IRD Purchase Book & ITC.
  isPurchaseBill?: boolean;
  isVatBill?: boolean; // True = 13% VAT Tax Invoice; False = Non-VAT / PAN bill
  linkedPoId?: string;
  linkedPoNumber?: string;
  purchaseBillEnteredAt?: string;
  purchaseBillEnteredBy?: string;
  paidByMethod?: PurchaseBillPaymentMethod;
  paidByFinancialAccountId?: string;
  paidByReference?: string;
  // Nepal VAT Ordinance (23 Mangsir 2083 B.S.) — 180-Day Unpaid Supplier ITC Rule & Advance Written Agreement Exception
  supplierInvoiceDate?: string; // Explicit supplier tax invoice date (YYYY-MM-DD); defaults to PO date
  writtenPaymentAgreement?: boolean; // Written agreement made in advance setting payment period > 180 days
  agreedPaymentTermDays?: number; // Contracted payment days (> 180 when writtenPaymentAgreement is true)
  agreementDate?: string; // Date written agreement was signed (must be <= supplier invoice date to qualify)
  agreementReference?: string; // Contract / MoU reference number
  vatInputClaimedPeriod?: string; // YYYY-MM period in which ITC was originally deducted
  vatReversalPosted?: boolean; // True once the 180-day add-back journal voucher is posted
  vatReversalJournalId?: string;
  vatReversalPeriod?: string; // Period in which 180 days (or agreed period) expired
  vatReversalAmount?: number;
  vatReversalPostedAt?: string;
  // TDS Withholding & Excise Input Credit on Supplier Purchase Bills
  tdsCategoryCode?: string;
  tdsRatePct?: number;
  tdsAmount?: number;
  netPayableAfterTds?: number;
  exciseAmount?: number;
  isCapitalAssetBill?: boolean;
}

export interface InsuranceClaim {
  id: string;
  claimNumber: string;
  jobCardId: string;
  jobCardNumber: string;
  insuranceCompany: string;
  surveyorName: string;
  surveyorPhone: string;
  accidentDate: string;
  totalClaimAmount: number;
  approvedAmount: number;
  customerLiabilityAmount: number;
  status: 'Intimated' | 'Survey Pending' | 'Under Repair' | 'Supplementary Raised' | 'Approval Received' | 'Invoice Submitted' | 'Settled';
  reconciliationNotes?: string;
}

// Warranty Management
export interface WarrantyRecord {
  id: string;
  warrantyCode: string; // e.g. "WAR-2081-089"
  partId?: string;
  partName: string;
  sku?: string;
  jobCardNumber: string;
  vehicleReg: string;
  customerName: string;
  customerPhone: string;
  startDate: string;
  expiryDate: string;
  durationMonths: number;
  oemManufacturer: string; // e.g. "Hyundai Genuine Parts", "Minda", "Bosch", "Exide"
  terms: string;
  status: 'Active' | 'Claim Initiated' | 'Expired' | 'Void';
}

export interface WarrantyClaim {
  id: string;
  claimNumber: string; // e.g. "WCLM-81-012"
  warrantyRecordId: string;
  jobCardId: string;
  jobCardNumber: string;
  vehicleReg: string;
  customerName: string;
  oemManufacturer: string;
  defectivePartName: string;
  defectivePartSku: string;
  serialNumber?: string;
  failureMileage: number;
  defectDescription: string;
  symptomType: 'Mechanical Failure' | 'Electrical Short' | 'Premature Wear' | 'Fluid Leakage' | 'Manufacturing Defect';
  claimLaborAmount: number;
  claimPartsAmount: number;
  totalClaimAmount: number;
  status: 'Draft' | 'Submitted to OEM' | 'OEM Inspection / Under Review' | 'Approved' | 'Rejected' | 'Settled & Reconciled';
  submissionDate: string;
  approvalDate?: string;
  oemApprovedAmount?: number;
  oemCreditNoteNumber?: string;
  customerZeroInvoiceGenerated: boolean;
  partDisposition: 'Pending Inspection' | 'Scrapped with Certificate' | 'Shipped to OEM Depot';
  reconciliationNotes?: string;
}

// Accounting & General Ledger (Business Central Standard)
export interface GLAccount {
  id?: string;
  accountCode: string; // e.g. "1010", "4010"
  accountName: string;
  category: 'Asset' | 'Liability' | 'Equity' | 'Revenue' | 'Expense';
  subCategory: string;
  currentBalance: number;
  version?: number;
  lastModifiedBy?: string;
  lastModifiedByRole?: string;
  lastModifiedAt?: string;
}

export interface GLJournalLine {
  accountCode: string;
  accountName: string;
  debit: number;
  credit: number;
}

export type AccountingDocumentSource =
  | 'manual_invoice'
  | 'ird_invoice'
  | 'ird_credit_note'
  | 'purchase_order'
  | 'purchase_bill'
  | 'purchase_return'
  | 'sales_return'
  | 'payment_receipt'
  | 'customer_refund'
  | 'supplier_payment'
  | 'supplier_refund'
  | 'cashier_voucher'
  | 'cashier_variance'
  | 'bank_voucher'
  | 'account_transfer'
  | 'expense'
  | 'inventory_adjustment'
  | 'manual_journal'
  | 'reversal';

export interface GLJournalEntry {
  id: string;
  entryNumber: string;
  date: string;
  sourceDocument: string; // e.g. Invoice #, Payment #, Purchase Order #
  documentSource?: AccountingDocumentSource;
  postingKey?: string; // Idempotency key to prevent duplicate accounting entries
  voucherType?:
    | 'Journal'
    | 'Cash Receipt'
    | 'Cash Payment'
    | 'Bank Receipt'
    | 'Bank Payment'
    | 'Transfer'
    | 'Sales'
    | 'Purchase'
    | 'Expense'
    | 'Credit Note'
    | 'Debit Note'
    | 'Reversal';
  narration: string;
  journalNote?: string;
  lines: GLJournalLine[];
  totalAmount: number;
  isLocked?: boolean;
  auditorLocked?: boolean;
  reversesEntryId?: string;
  isReversed?: boolean;
  financialAccountId?: string;
  createdBy?: string;
  createdAt?: string;
}

export interface VatLedgerEntry {
  id: string;
  invoiceNumber: string;
  documentSource?: 'manual_invoice' | 'ird_invoice' | 'purchase_order' | 'purchase_return' | 'sales_return';
  date: string;
  bsDate: string;
  partyName: string;
  partyPan?: string;
  transactionType: 'Sales' | 'Purchase';
  taxableAmount: number;
  vatAmount: number;
  exemptAmount: number;
}

// Nepal Workshop Vehicle Gate Pass & Security Exit Permit
export interface GatePass {
  id: string;
  passNumber: string; // e.g. "GP-81-0194"
  invoiceId: string;
  invoiceNumber: string;
  jobCardId?: string;
  jobCardNumber?: string;
  vehicleReg: string;
  vehicleMake?: string;
  vehicleModel: string;
  vinNumber?: string;
  engineNumber?: string;
  customerName: string;
  customerPhone: string;
  odometerReading: number;
  arrivalDate?: string;
  entryTime?: string;
  issueDate: string; // YYYY-MM-DD
  issueTime: string; // e.g. "14:35"
  exitDate?: string;
  exitTime?: string;
  status: 'Cleared for Exit' | 'Exited' | 'On Hold';
  securityOfficerName?: string;
  authorizedBy: string;
  remarks?: string;
  itemsDeliveredCount?: number;
  totalInvoiceAmount?: number;
  paymentStatus?: string;
}

// Daybook Register Types (Daily Financial Register)
export interface DaybookTransaction {
  id: string;
  time: string;
  date: string;
  bsDate?: string;
  type: 'Tax Invoice' | 'OTC Counter Sale' | 'Payment Receipt' | 'Cashless Insurance Invoice' | 'Credit Note';
  referenceNumber: string;
  particulars: string;
  customerName: string;
  customerPan?: string;
  vehicleReg?: string;
  jobCardNumber?: string;
  paymentMode: string;
  paymentReference?: string;
  taxableAmount: number;
  vatAmount: number;
  grossTotal: number;
  amountReceived: number;
  balanceDue: number;
  irdCbmsStatus: 'Synced' | 'Pending' | 'Exempt';
  cashierName?: string;
}

export type CashierVoucherType = 'Cash In' | 'Cash Out';

// Cashier Daybook Manual Cash Receipt (Cash In) & Cash Payment (Cash Out) Voucher
export interface CashierVoucher {
  id: string;
  transactionDate: string; // YYYY-MM-DD
  bsDate?: string;
  voucherNumber: string; // Unique transaction ID e.g. CRV-81-0001 / CPV-81-0001
  transactionType: CashierVoucherType;
  accountHead: string; // Sales, Expense, Advance, etc.
  glAccountCode?: string; // Mapped General Ledger account code
  particulars: string; // Description
  referenceNumber?: string; // Invoice or payment reference
  amount: number; // Positive NPR transaction amount
  paymentMode: 'Cash';
  financialAccountId?: string;
  partyName: string; // Received From (Cash In) / Paid To (Cash Out)
  remarks?: string; // Additional information
  createdBy: string; // Logged-in cashier
  approvedBy?: string; // Authorizing person, if required
  createdAt: string; // ISO timestamp
}

// Vehicle Ready & Pickup SMS / Message Notification Log
export interface ReadyNotificationLog {
  id: string;
  jobCardId: string;
  jobCardNumber: string;
  vehicleReg: string;
  vehicleLabel: string;
  customerName: string;
  recipientPhone: string;
  businessOwnerPhone?: string;
  channel: 'SMS & Message' | 'SMS' | 'WhatsApp';
  message: string;
  sentAt: string; // ISO timestamp
  bsDate: string;
  isRead: boolean;
}

// Master Settings Theme Customizer Types
export type ThemeColorPreset = 'indigo' | 'blue' | 'emerald' | 'crimson' | 'amber' | 'purple' | 'cyan' | 'slate';
export type ThemeMode = 'light' | 'dark' | 'slate' | 'warm';
export type ThemeFont = 'Plus Jakarta Sans' | 'Outfit' | 'Inter' | 'DM Sans' | 'JetBrains Mono' | 'Noto Sans Devanagari';
export type ThemeIconStyle = 'stroke' | 'badge' | 'minimal' | 'bold';
export type ThemeBorderRadius = 'rounded-md' | 'rounded-xl' | 'rounded-2xl';
export type ThemeSidebarStyle = 'slate-dark' | 'navy-dark' | 'charcoal-dark' | 'clean-light';

export interface AppThemeConfig {
  preset: string;
  primaryColor: ThemeColorPreset;
  mode: ThemeMode;
  fontFamily: ThemeFont;
  iconStyle: ThemeIconStyle;
  borderRadius: ThemeBorderRadius;
  sidebarStyle: ThemeSidebarStyle;
  fontSize: 'compact' | 'standard' | 'spacious';
}

// Non-IRD / Non-CBMS Sales & Billing Module Types
export type ManualInvoicePaymentStatus = 'Paid' | 'Partially Paid' | 'Unpaid';
export type ManualBillingSourceType = 'Job Card' | 'OTC Parts Sale' | 'Estimate' | 'Direct Sale';
export type SalesCollectionMethod = 'Cash' | 'Bank' | 'QR' | 'Credit';

export interface ManualInvoiceRecord {
  id: string;
  erpSalesId: string; // e.g. "SALE-000124"
  billingMethod: 'Manual';
  physicalInvoiceNumber: string; // e.g. "2083/0845"
  invoiceDate: string; // YYYY-MM-DD e.g. "2026-12-01"
  customerId?: string;
  customerName: string; // e.g. "Ram Sharma"
  customerPhone?: string;
  vehicleReg?: string;
  sourceType: ManualBillingSourceType;
  sourceRefId?: string;
  sourceRefNumber?: string; // e.g. Job Card #, OTC Order #, or Estimate #
  subtotal: number; // e.g. 6460.18
  vatRate: number; // 13
  vatAmount: number; // e.g. 839.82
  totalAmount: number; // e.g. 7300
  paidAmount: number;
  balanceDue: number;
  paymentStatus: ManualInvoicePaymentStatus;
  paymentMethod?: SalesCollectionMethod;
  financialAccountId?: string;
  dueDate?: string;
  documentStatus?: DocumentLifecycleStatus;
  currencyCode?: string;
  attachmentName?: string;
  attachmentMimeType?: string;
  attachmentDataUrl?: string; // Scanned physical invoice image/PDF preview
  gatePassId?: string;
  gatePassNumber?: string;
  notes?: string;
  createdBy?: string;
  createdAt: string;
  updatedAt: string;
  version?: number;
  lastModifiedBy?: string;
  lastModifiedByRole?: string;
  lastModifiedAt?: string;
}

export interface SalesPaymentReceipt {
  id: string;
  receiptNumber: string; // e.g. "RCPT-000042"
  erpSalesId: string;
  manualInvoiceId: string;
  invoiceId?: string;
  customerId?: string;
  physicalInvoiceNumber?: string;
  customerName: string;
  date: string; // YYYY-MM-DD
  amount: number;
  method: SalesCollectionMethod;
  financialAccountId?: string;
  isAdvance?: boolean;
  isRefund?: boolean;
  currencyCode?: string;
  referenceNumber?: string;
  notes?: string;
  recordedBy: string;
  createdAt: string;
}

export interface ManualSalesReturnRecord {
  id: string;
  returnNumber: string; // e.g. "SRET-000015"
  creditNoteNumber: string; // Non-IRD internal/manual credit note e.g. "MCN-000015"
  erpSalesId: string;
  manualInvoiceId?: string;
  physicalInvoiceNumber?: string;
  customerName: string;
  date: string; // YYYY-MM-DD
  returnType: 'Sales Return' | 'Cancellation' | 'Price Adjustment';
  sourceType: 'Service' | 'Spare Parts' | 'Combined';
  reason: string;
  subtotalAdjustment: number;
  vatAdjustment: number;
  totalAdjustment: number;
  refundMethod: SalesCollectionMethod;
  restockParts: boolean;
  items?: {
    partId?: string;
    description: string;
    quantity: number;
    unitPrice: number;
    total: number;
  }[];
  status: 'Approved' | 'Completed';
  recordedBy: string;
  createdAt: string;
}

// --- EXTENDED SALES & PURCHASE TYPES ---
export interface DeliveryChallan {
  id: string;
  challanNumber: string; // e.g. "DC-81-0001"
  date: string;
  partyType: 'Customer' | 'Supplier';
  partyName: string;
  partyPhone?: string;
  referenceOrderNumber?: string;
  vehicleNumber?: string;
  areaName?: string;
  agentName?: string;
  items: Array<{
    partId?: string;
    sku?: string;
    description: string;
    quantity: number;
    unitPrice: number;
    total: number;
  }>;
  totalAmount: number;
  status: 'Open' | 'Dispatched' | 'Delivered' | 'Converted to Invoice';
  remarks?: string;
  createdBy: string;
  createdAt: string;
}

export interface PurchaseReturnRecord {
  id: string;
  debitNoteNumber: string; // e.g. "PR-DN-81-0001"
  originalPoNumber: string;
  supplierName: string;
  supplierPanVat?: string;
  date: string;
  reason: string;
  subtotal: number;
  vatRate: number;
  vatAmount: number;
  totalAmount: number;
  deductStock: boolean;
  items: Array<{
    partId?: string;
    sku?: string;
    description: string;
    quantity: number;
    unitCost: number;
    total: number;
  }>;
  status: 'Approved' | 'Completed';
  recordedBy: string;
  createdAt: string;
}

export interface AreaAgentRecord {
  id: string;
  code: string;
  name: string;
  type: 'Area' | 'Sales Agent';
  region: string;
  contactPhone?: string;
  commissionRatePct?: number;
  assignedCustomersCount: number;
  active: boolean;
}

// --- EXTENDED FINANCIAL ACCOUNTING TYPES ---
export interface BankReconciliationEntry {
  id: string;
  bankAccountCode: string; // e.g. "1020"
  bankAccountName: string;
  statementDate: string;
  journalEntryId?: string;
  referenceNumber: string;
  description: string;
  bookAmount: number;
  bankAmount: number;
  reconciled: boolean;
  reconciledAt?: string;
  reconciledBy?: string;
}

// --- SECURITY, AUDIT & VAT TYPES ---
export interface VoucherLockConfig {
  voucherLockedBeforeDate?: string; // YYYY-MM-DD — prevents editing/creating vouchers on or before this date
  auditorLocked: boolean;
  auditorLockedAt?: string;
  auditorLockedBy?: string;
  fiscalYearSealed?: string;
  requireMakerCheckerForVouchers?: boolean;
}

export interface TenantAuditLogEntry {
  id: string;
  timestamp: string;
  actorId?: string;
  actorName: string;
  actorRole: string;
  module: string;
  action: string;
  entityType: string;
  entityRef: string;
  details: string;
  severity: 'Info' | 'Warning' | 'Critical';
  beforeSnapshot?: Record<string, unknown>;
  afterSnapshot?: Record<string, unknown>;
  changedFields?: string[];
  conflictDetected?: boolean;
}

// --- TRADE & REPORTS TYPES ---
export interface PostDatedCheque {
  id: string;
  chequeNumber: string;
  type: 'Receivable' | 'Payable';
  partyName: string;
  bankName: string;
  issueDate: string;
  maturityDate: string;
  amount: number;
  referenceDoc?: string;
  status: 'Pending' | 'Deposited' | 'Cleared' | 'Bounced' | 'Cancelled';
  clearedDate?: string;
  remarks?: string;
  createdAt: string;
}

export interface LetterOfCredit {
  id: string;
  lcNumber: string;
  supplierName: string;
  issuingBank: string;
  currency: 'USD' | 'INR' | 'EUR' | 'CNY' | 'NPR';
  foreignAmount: number;
  exchangeRate: number;
  nprEquivalent: number;
  openDate: string;
  expiryDate: string;
  status: 'Draft' | 'Opened' | 'Shipped' | 'Cleared' | 'Closed';
  remarks?: string;
}

export interface ImportCostingRecord {
  id: string;
  referenceNumber: string;
  lcNumber?: string;
  supplierName: string;
  date: string;
  fobValueNpr: number;
  freightAndInsuranceNpr: number;
  customsDutyNpr: number;
  exciseAndHandlingNpr: number;
  clearingChargesNpr: number;
  vatAtCustomsNpr: number;
  totalLandedCostNpr: number;
  totalQuantity: number;
  unitLandedCostNpr: number;
  notes?: string;
}

export type InvoiceDesignerHeaderStyle =
  | 'clean_lines'
  | 'colour_bands'
  | 'waves'
  | 'curves'
  | 'circles'
  | 'dots'
  | 'stripes'
  | 'rounded_boxes';

export type InvoiceDesignerFont = 'sans' | 'serif' | 'typewriter';
export type InvoiceDesignerLogoSize = 'small' | 'medium' | 'large';

export interface BillingTemplateConfig {
  headerTitle: string;
  footerNote: string;
  showLogo: boolean;
  showTerms: boolean;
  termsText: string;
  paperSize: 'A4' | 'A5' | 'Thermal-80mm';
  posQuickPrintEnabled: boolean;
  // 60-Layout Invoice Designer fields
  layoutId?: string; // e.g. 'layout_01' .. 'layout_60'
  headerStyle?: InvoiceDesignerHeaderStyle;
  primaryColor?: string; // Hex e.g. '#2450e6'
  accentColor?: string; // Hex e.g. '#0f172a'
  logoSize?: InvoiceDesignerLogoSize;
  logoDataUrl?: string;
  fontFamily?: InvoiceDesignerFont;
  updatedAt?: string;
}

// --- INVOICING & IRD TAX CBMS LOGS ---
export interface CbmsSubmissionLog {
  id: string;
  timestamp: string;
  invoiceId: string;
  invoiceNumber: string;
  documentType: 'Tax Invoice' | 'Credit Note';
  action: 'Submit' | 'Verify' | 'Sync' | 'Reconcile';
  status: 'Success' | 'Failed' | 'Pending Retry';
  cbmsAckNumber?: string;
  httpStatus?: number;
  errorCode?: string;
  message: string;
  endpoint?: '/api/bill' | '/api/billreturn' | '/api/health';
  environment?: 'uat' | 'production' | 'uat_validation';
  requestPayloadSummary?: string;
  rawResponseCode?: string;
}

// --- ENCRYPTED TENANT BACKUP & ZERO-LOSS MIGRATION TYPES ---
export type TenantBillingMode = 'non_ird' | 'ird_integrated';

export type BackupTriggerType =
  | 'automatic_pre_migration'
  | 'automatic_module_change'
  | 'scheduled'
  | 'manual';

export interface TenantBackupPolicy {
  autoBackupBeforeMigration: boolean;
  autoBackupBeforeModuleChange: boolean;
  scheduledFrequency: 'Daily' | 'Weekly' | 'Off';
  retentionDays: number;
  lastScheduledRunAt?: string;
}

export interface TenantBackupRecord {
  id: string;
  tenantId: string;
  tenantSubdomain: string;
  tenantName: string;
  backupType: BackupTriggerType;
  status: 'Completed' | 'Failed' | 'Restored';
  verificationStatus: 'Verified' | 'Pending' | 'Corrupted';
  encryptionAlgorithm: 'AES-256-GCM';
  checksumSha256: string;
  sizeBytes: number;
  createdBy: string;
  createdAt: string;
  retentionUntil: string;
  restoreAvailable: boolean;
  billingModeAtBackup: TenantBillingMode;
  enabledModulesAtBackup: string[];
  recordCounts: {
    customers: number;
    jobCards: number;
    parts: number;
    manualInvoices: number;
    irdInvoices: number;
    journalEntries: number;
    purchaseOrders: number;
  };
  notes?: string;
}

export interface TenantBackupLog {
  id: string;
  tenantId: string;
  tenantSubdomain: string;
  backupId: string;
  action: 'CREATED' | 'VERIFIED' | 'RESTORE_STARTED' | 'RESTORE_COMPLETED' | 'RESTORE_FAILED' | 'VERIFY_FAILED';
  status: 'Success' | 'Failed';
  actorEmail: string;
  timestamp: string;
  details: string;
}

export interface TenantModuleHistoryRecord {
  id: string;
  tenantId: string;
  tenantSubdomain: string;
  tenantName: string;
  previousBillingMode: TenantBillingMode;
  newBillingMode: TenantBillingMode;
  previousModules: string[];
  newModules: string[];
  backupId?: string;
  performedBy: string;
  performedAt: string;
  reason: string;
}

export interface TenantBillingMigrationRecord {
  id: string;
  tenantId: string;
  tenantSubdomain: string;
  tenantName: string;
  previousConfig: TenantBillingMode;
  newConfig: TenantBillingMode;
  previousModules: string[];
  newModules: string[];
  migrationDate: string;
  backupId: string;
  status: 'Completed' | 'Failed' | 'Rolled Back';
  performedBy: string;
  irdPanNumber?: string;
  irdInvoicePrefix?: string;
  irdStartingSequence?: number;
  preservedManualInvoicesCount: number;
  preservedJournalEntriesCount: number;
  errorLogs: string[];
  rollbackStatus: 'Not Required' | 'Rolled Back Cleanly' | 'Rollback Failed';
}

// ============================================================================
// CASH & BANK FINANCIAL ACCOUNTS, ALLOCATIONS, PURCHASE & CASHIER CLOSE TYPES
// ============================================================================

export type FinancialAccountType = 'cash' | 'bank';

export type BankAccountSubType = 'Savings' | 'Current' | 'Overdraft' | 'Call';

export const NEPAL_BANK_MASTER_LIST: string[] = [
  'Nabil Bank Limited',
  'Global IME Bank Limited',
  'NIC ASIA Bank Limited',
  'Nepal Investment Mega Bank Limited',
  'Himalayan Bank Limited',
  'Standard Chartered Bank Nepal Limited',
  'Everest Bank Limited',
  'Nepal SBI Bank Limited',
  'Sanima Bank Limited',
  'Siddhartha Bank Limited',
  'Prabhu Bank Limited',
  'Laxmi Sunrise Bank Limited',
  'Kumari Bank Limited',
  'Machhapuchchhre Bank Limited',
  'NMB Bank Limited',
  'Citizens Bank International Limited',
  'Prime Commercial Bank Limited',
  'Agricultural Development Bank Limited',
  'Rastriya Banijya Bank Limited',
  'Nepal Bank Limited',
  'Fonepay Settlement Clearing',
  'NCHL connectIPS / NepalPay Clearing',
];

export interface FinancialAccount {
  id: string;
  tenantId: string;
  accountType: FinancialAccountType;
  displayName: string;
  code: string;
  currencyCode: string;
  bankName?: string;
  accountName?: string;
  accountNumber?: string;
  bankAccountType?: BankAccountSubType;
  glAccountCode: string;
  glAccountName: string;
  isActive: boolean;
  hasTransactions: boolean;
  createdBy?: string;
  createdAt: string;
  updatedAt: string;
  version?: number;
  lastModifiedBy?: string;
  lastModifiedByRole?: string;
  lastModifiedAt?: string;
}

export type DocumentLifecycleStatus = 'Draft' | 'Posted' | 'Voided' | 'Reversed';

export type CbmsSubmissionStatus = 'Not Applicable' | 'Pending' | 'Synced' | 'Failed';

export type AllocationDirection = 'customer' | 'supplier';

export type AllocationTargetDocType =
  | 'manual_invoice'
  | 'ird_invoice'
  | 'purchase_bill'
  | 'credit_expense';

export interface PaymentAllocation {
  id: string;
  tenantId: string;
  direction: AllocationDirection;
  partyId: string;
  partyName: string;
  paymentId: string;
  targetDocType: AllocationTargetDocType;
  targetDocId: string;
  targetDocNumber: string;
  currencyCode: string;
  allocatedAmount: number;
  allocatedAt: string;
  allocatedBy: string;
  reversedAt?: string;
  reversedBy?: string;
  reversalReason?: string;
}

export interface SupplierRecord {
  id: string;
  tenantId?: string;
  code: string;
  name: string;
  contactPerson?: string;
  phone?: string;
  email?: string;
  address?: string;
  panVatNumber?: string;
  paymentTermsDays?: number;
  openingBalance?: number;
  isActive: boolean;
  notes?: string;
  createdAt: string;
}

export interface SupplierPaymentRecord {
  id: string;
  tenantId?: string;
  paymentNumber: string;
  supplierId: string;
  supplierName: string;
  date: string;
  amount: number;
  paymentMethod: 'Cash' | 'Bank' | 'Cheque' | 'QR' | 'Transfer';
  financialAccountId: string;
  isAdvance?: boolean;
  isRefund?: boolean;
  currencyCode?: string;
  referenceNumber?: string;
  notes?: string;
  recordedBy: string;
  createdAt: string;
}

export interface ExpenseRecord {
  id: string;
  tenantId?: string;
  expenseNumber: string;
  date: string;
  dueDate?: string;
  category: string;
  expenseGlCode: string;
  expenseGlName: string;
  supplierId?: string;
  supplierName?: string;
  description: string;
  paymentMode: 'Paid' | 'Credit';
  financialAccountId?: string;
  subtotal: number;
  vatRate: number;
  vatAmount: number;
  totalAmount: number;
  paidAmount: number;
  balanceDue: number;
  paymentStatus: 'Paid' | 'Partially Paid' | 'Unpaid';
  currencyCode?: string;
  referenceNumber?: string;
  notes?: string;
  // Supplier / Expense TDS Withholding
  supplierVatRegistered?: boolean;
  tdsCategoryCode?: string;
  tdsRatePct?: number;
  tdsAmount?: number;
  netPayableAfterTds?: number;
  createdBy: string;
  createdAt: string;
}

export interface CashierDayCloseRecord {
  id: string;
  tenantId?: string;
  businessDate: string;
  financialAccountId: string;
  financialAccountName: string;
  openingBalance: number;
  totalReceipts: number;
  totalPayments: number;
  expectedClosingBalance: number;
  actualClosingBalance: number;
  variance: number;
  varianceReason?: string;
  varianceJournalEntryId?: string;
  status: 'Open' | 'Closed' | 'Locked';
  closedBy: string;
  closedAt: string;
}

// ============================================================================
// MULTI-USER CONCURRENT EDIT PROTECTION TYPES
// ============================================================================

export type LockableRecordType =
  | 'financial_account'
  | 'invoice'
  | 'manual_invoice'
  | 'job_card'
  | 'cashier_day_close'
  | 'customer'
  | 'spare_part';

export interface RecordEditLock {
  id: string; // Deterministic `${recordType}__${sanitizedRecordId}`
  recordType: LockableRecordType;
  recordId: string;
  recordLabel: string;
  lockedById: string;
  lockedByName: string;
  lockedByRole: string;
  sessionId: string;
  acquiredAt: string; // ISO timestamp
  expiresAt: string; // ISO timestamp (rolling TTL)
}

export interface ConcurrencyConflict {
  id: string;
  collectionName: string;
  docId: string;
  recordLabel: string;
  localVersion: number;
  serverVersion: number;
  serverModifiedBy?: string;
  serverModifiedByRole?: string;
  detectedAt: string;
  serverData?: Record<string, unknown>;
}

// ============================================================================
// SUPPLIER PURCHASE BILL PAYMENT METHOD
// ============================================================================

export type PurchaseBillPaymentMethod =
  | 'Credit (Not Paid)'
  | 'Cash'
  | 'Bank Transfer'
  | 'Cheque'
  | 'eSewa'
  | 'Khalti'
  | 'connectIPS';

// ============================================================================
// FIXED ASSETS & NEPAL INCOME TAX ACT 2058 SCHEDULE 2 (ANNEX 5) TYPES
// ============================================================================

export type FixedAssetTaxPool = 'A' | 'B' | 'C' | 'D' | 'E';

export type FixedAssetOrigin = 'owned_before_app' | 'bought_in_app';

export type FixedAssetBookDepMethod = 'wdv' | 'straight_line';

export type FixedAssetStatus = 'in_use' | 'sold' | 'scrapped';

export interface FixedAsset {
  id: string;
  assetCode: string;
  name: string;
  taxPool: FixedAssetTaxPool; // A: 5%, B: 25%, C: 20%, D: 15%, E: Intangibles (SLM)
  usefulLifeYears?: number; // For Pool E (Intangible assets)
  origin: FixedAssetOrigin;
  datePutToUseBs: string; // YYYY-MM-DD BS
  datePutToUseAd: string; // YYYY-MM-DD AD
  costWithoutVat: number; // Cost in Rs, without VAT
  takeoverDateBs?: string; // Book value taken over on (BS)
  takeoverDateAd?: string; // AD mirror
  priorDepreciation: number; // Depreciation charged until takeover (Rs)
  purchasePaidBy?: PurchaseBillPaymentMethod | 'Hire Purchase / Loan';
  purchaseFinancialAccountId?: string;
  linkedPurchaseBillId?: string;
  bookDepMethod: FixedAssetBookDepMethod; // 'wdv' | 'straight_line'
  bookDepRatePct: number; // e.g. 25
  note?: string;
  status: FixedAssetStatus;
  disposalDateBs?: string;
  disposalDateAd?: string;
  saleProceeds?: number;
  disposalGainLoss?: number;
  disposalJournalNumber?: string;
  disposalNote?: string;
  createdBy?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface FixedAssetTaxPoolOpening {
  fiscalYear: string; // e.g. '2082/083'
  pool: FixedAssetTaxPool;
  openingWdv: number;
  setFromReturn: boolean;
  updatedAt: string;
  updatedBy?: string;
}

export interface PostedDepreciationRun {
  id: string;
  fiscalYear: string; // e.g. '2082/083'
  postingDateAd: string;
  postingDateBs: string;
  totalDepreciation: number;
  assetCount: number;
  journalEntryId: string;
  journalEntryNumber: string;
  postedBy: string;
  postedAt: string;
  isReversed?: boolean;
  reversalJournalNumber?: string;
  reversedAt?: string;
}

// ============================================================================
// LOANS, EMI AMORTIZATION, INTEREST TDS & NFRS SHORT/LONG-TERM SPLIT TYPES
// ============================================================================

export type LoanLenderCategory =
  | 'Bank or financial institution'
  | 'Finance company / Cooperative'
  | 'Hire purchase / Leasing company'
  | 'Individual / Director / Related party';

export type LoanFacilityType =
  | 'Term loan (EMI)'
  | 'Hire purchase'
  | 'Interest-only loan'
  | 'Overdraft / Working capital'
  | 'Loan from a person';

export type LoanOrigin = 'received_in_app' | 'taken_before_app';

export type LoanDisbursementTarget = 'our_account' | 'supplier_direct';

export interface LoanRateChange {
  id: string;
  effectiveDateAd: string;
  effectiveDateBs: string;
  previousRatePct: number;
  newRatePct: number;
  note?: string;
}

export interface LoanExtraRepayment {
  id: string;
  dateAd: string;
  dateBs: string;
  amount: number;
  financialAccountId?: string;
  reference?: string;
  journalEntryId?: string;
  journalEntryNumber?: string;
  note?: string;
}

export interface LoanInstallment {
  installmentNumber: number;
  dueDateBs: string; // YYYY-MM-DD BS
  dueDateAd: string; // YYYY-MM-DD AD
  openingPrincipal: number;
  emiAmount: number;
  principalComponent: number;
  interestComponent: number;
  tdsRatePct: number;
  tdsAmount: number;
  netPayableToLender: number;
  closingPrincipal: number;
  status: 'Upcoming' | 'Paid';
  paidDateAd?: string;
  paidDateBs?: string;
  paidFinancialAccountId?: string;
  paymentReference?: string;
  journalEntryNumber?: string;
}

export interface LoanAccount {
  id: string;
  loanNumber: string;
  lenderCategory: LoanLenderCategory;
  lenderName: string;
  loanType: LoanFacilityType;
  origin: LoanOrigin;
  loanAmount: number; // Original principal in Rs
  openingPrincipalBalance?: number; // When taken before using the app
  receivedDateBs: string; // YYYY-MM-DD BS
  receivedDateAd: string; // YYYY-MM-DD AD
  disbursementTarget: LoanDisbursementTarget;
  receivedFinancialAccountId?: string;
  receivedAccountLabel?: string;
  supplierDealerName?: string;
  processingFee: number;
  interestRateAnnualPct: number;
  tenureMonths: number;
  firstInstallmentDueBs: string; // YYYY-MM-DD BS
  firstInstallmentDueAd: string; // YYYY-MM-DD AD
  monthlyEmi: number;
  tdsRatePct: number; // 0% for licensed Nepal BFIs, 15% for non-BFI / person loans
  notes?: string;
  status: 'Active' | 'Closed';
  schedule: LoanInstallment[];
  rateChanges?: LoanRateChange[];
  extraRepayments?: LoanExtraRepayment[];
  disbursementJournalNumber?: string;
  createdBy?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface PostedLoanInterestRun {
  id: string;
  fiscalYear: string;
  postingDateAd: string;
  postingDateBs: string;
  totalAccruedInterest: number;
  totalTds: number;
  loanCount: number;
  journalEntryId: string;
  journalEntryNumber: string;
  postedBy: string;
  postedAt: string;
}

// ============================================================================
// ०१ DRAFT BILLS & PAN BILLING
// ============================================================================

export interface DraftInvoiceItem {
  id: string;
  partId?: string;
  sku?: string;
  description: string;
  quantity: number;
  unitPrice: number;
  exciseMode?: 'none' | 'percent' | 'per_unit';
  exciseRate?: number;
  batchNumber?: string;
  expiryDate?: string;
  serialNumbers?: string[];
}

export interface DraftInvoice {
  id: string;
  draftNumber: string;
  billCategory: 'VAT' | 'PAN';
  customerId?: string;
  customerName: string;
  customerPhone: string;
  customerPan?: string;
  customerAddress?: string;
  vehicleReg?: string;
  paymentMethod: NepalPaymentMethod;
  discountType: 'percent' | 'amount';
  discountValue: number;
  items: DraftInvoiceItem[];
  notes?: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

// ============================================================================
// ०९ PAYROLL & SALARY TDS (NEPAL FY 2083/84)
// ============================================================================

export interface PayrollTaxSlab {
  id: string;
  maritalStatus: 'Single' | 'Married';
  bandLabel: string;
  upToAmount: number | null; // null = infinity (top bracket)
  ratePct: number; // e.g. 1, 10, 20, 27, 29 (or 36/39 if amended)
}

export interface PayrollEmployee {
  id: string;
  employeeCode: string;
  fullName: string;
  designation: string;
  department: string;
  panNumber?: string;
  phone?: string;
  email?: string;
  joinDateBs: string;
  joinDateAd: string;
  maritalStatus: 'Single' | 'Married';
  isResidentWomanRebate: boolean; // 10% tax rebate on salary-only income
  fundScheme: 'SSF' | 'PF_CIT' | 'NONE';
  // SSF: 11% employee + 20% employer (waives 1% Social Security Tax)
  employeePfPct?: number; // default 10%
  employerPfPct?: number; // default 10%
  monthlyCitAmount?: number; // Citizen Investment Trust deduction
  basicSalary: number;
  allowances: number;
  bankName?: string;
  bankAccountNumber?: string;
  bankBranch?: string;
  connectIpsId?: string;
  isActive: boolean;
  createdAt: string;
  updatedAt?: string;
}

export interface PayrollPayslipLine {
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  designation: string;
  panNumber?: string;
  bankName?: string;
  bankAccountNumber?: string;
  basicSalary: number;
  allowances: number;
  bonus: number;
  advanceDeduction: number;
  grossEarnings: number;
  ssfEmployee: number;
  ssfEmployer: number;
  pfEmployee: number;
  pfEmployer: number;
  citDeduction: number;
  annualProjectedIncome: number;
  annualTaxableIncome: number;
  annualTaxBeforeRebate: number;
  womanRebateAmount: number;
  sstWaivedForSsf: boolean;
  monthlySalaryTds: number;
  monthlySst: number; // 1% social security tax (0 when SSF)
  totalDeductions: number;
  netPayable: number;
}

export interface PayrollRun {
  id: string;
  runNumber: string;
  fiscalYear: string; // e.g. '2083/84'
  bsMonthKey: string; // e.g. '2083-08'
  bsMonthLabel: string; // e.g. 'Mangsir 2083'
  runDateAd: string;
  runDateBs: string;
  monthIndexInFy: number; // 1 (Shrawan) .. 12 (Ashadh)
  status: 'Draft' | 'Posted';
  lines: PayrollPayslipLine[];
  totalGross: number;
  totalSsfEmployee?: number;
  totalSsfEmployer: number;
  totalPfEmployee?: number;
  totalPfEmployer: number;
  totalCit?: number;
  totalTds: number;
  totalSst: number;
  totalNetPay: number;
  paymentAccountId?: string;
  journalEntryId?: string;
  journalEntryNumber?: string;
  tdsPushedToLedger?: boolean;
  postedBy?: string;
  postedAt?: string;
  createdAt: string;
}

// ============================================================================
// ०८ TDS (SUPPLIER, EXPENSE, SALARY & LOAN INTEREST) & ETDS
// ============================================================================

export interface TdsRateConfig {
  code: string;
  label: string;
  section: string; // e.g. 'Sec 88', 'Sec 89'
  vatRegisteredRatePct: number; // e.g. 1.5%
  nonVatRatePct: number; // e.g. 15%
  thresholdNpr: number; // e.g. 50000 for contract
  revenueCode: string; // IRD ETDS revenue code e.g. '11111', '11122'
}

export interface TdsLedgerEntry {
  id: string;
  entryNumber: string;
  dateAd: string;
  dateBs: string;
  bsMonthKey: string; // YYYY-MM BS
  fiscalYear: string;
  sourceType: 'Purchase Bill' | 'Expense' | 'Supplier Payment' | 'Payroll Salary' | 'Loan Interest';
  sourceRefNumber: string;
  partyName: string;
  partyPan?: string;
  partyVatRegistered: boolean;
  tdsCategoryCode: string;
  tdsCategoryLabel: string;
  revenueCode: string;
  grossPaymentAmount: number;
  tdsRatePct: number;
  tdsAmount: number;
  netPaidToParty: number;
  dueDateBs: string; // 25th of next BS month
  status: 'Pending Deposit' | 'Deposited';
  depositVoucherId?: string;
  depositVoucherNo?: string;
  depositedDateAd?: string;
  createdBy: string;
  createdAt: string;
}

export interface TdsDepositVoucher {
  id: string;
  voucherNumber: string;
  bsMonthKey: string;
  fiscalYear: string;
  depositDateAd: string;
  depositDateBs: string;
  irdReceiptNo: string;
  revenueCode: string;
  totalAmount: number;
  entryIds: string[];
  financialAccountId?: string;
  journalEntryId?: string;
  journalEntryNumber?: string;
  recordedBy: string;
  createdAt: string;
}

// ============================================================================
// ०६ EXCISE DUTY (SCHEDULE 13 SELF-RELEASE)
// ============================================================================

export interface ExciseRateConfig {
  id: string;
  code: string;
  productCategory: string;
  hsnCode: string;
  mode: 'percent' | 'per_unit';
  rate: number; // % or NPR per unit
  unit: string;
  updatedAt: string;
}

export interface ExciseLedgerEntry {
  id: string;
  entryNumber: string;
  dateAd: string;
  dateBs: string;
  bsMonthKey: string;
  fiscalYear: string;
  direction: 'Output (Sale)' | 'Input (Domestic Material)' | 'Input (Import Customs)';
  refDocNumber: string;
  partyName: string;
  partyPan?: string;
  itemName: string;
  quantity: number;
  unit: string;
  baseValue: number;
  exciseMode: 'percent' | 'per_unit';
  exciseRate: number;
  exciseAmount: number;
  vatBaseAfterExcise: number;
  createdAt: string;
}

export interface ExciseReturnFiling {
  id: string;
  bsMonthKey: string;
  fiscalYear: string;
  filedAt: string;
  filedBy: string;
  outputExcise: number;
  inputExciseCredit: number;
  openingCredit: number;
  netPayable: number;
  closingCreditCarryForward: number;
  lastModifiedAfterFiling?: boolean;
  modifiedAfterFilingAt?: string;
}

// ============================================================================
// १० ADVANCE INCOME TAX (POUSH / CHAITRA / ASHADH)
// ============================================================================

export interface AdvanceTaxInstallment {
  id: string;
  fiscalYear: string;
  instalmentTerm: 'Poush (40%)' | 'Chaitra (70%)' | 'Ashadh (100%)';
  paymentDateAd: string;
  paymentDateBs: string;
  voucherNumber: string;
  amount: number;
  financialAccountId?: string;
  journalEntryId?: string;
  journalEntryNumber?: string;
  notes?: string;
  recordedBy: string;
  createdAt: string;
}

export interface CustomerTdsCredit {
  id: string;
  fiscalYear: string;
  dateAd: string;
  dateBs: string;
  customerName: string;
  customerPan?: string;
  invoiceNumber?: string;
  tdsCertificateNo: string;
  amount: number;
  recordedBy: string;
  createdAt: string;
}

// ============================================================================
// ०४ & ०५ MANUFACTURING (BOM + PRODUCTION), FIFO, BATCHES/EXPIRY & SERIALS/IMEI
// ============================================================================

export interface BomMaterialItem {
  partId: string;
  sku: string;
  partName: string;
  quantityPerUnit: number;
  unit: string;
}

export interface BillOfMaterial {
  id: string;
  bomCode: string;
  finishedPartId: string;
  finishedPartSku: string;
  finishedPartName: string;
  outputUnit: string;
  materials: BomMaterialItem[];
  overheadCostPerUnit: number;
  notes?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface ProductionRun {
  id: string;
  runNumber: string;
  dateAd: string;
  dateBs: string;
  bomId: string;
  bomCode: string;
  finishedPartId: string;
  finishedPartSku: string;
  finishedPartName: string;
  quantityProduced: number;
  outputBatchNumber?: string;
  outputExpiryDate?: string;
  materialsConsumed: {
    partId: string;
    sku: string;
    partName: string;
    quantityUsed: number;
    fifoUnitCost: number;
    totalCost: number;
    batchNumber?: string;
  }[];
  totalMaterialCost: number;
  totalOverheadCost: number;
  unitFinishedCost: number;
  totalFinishedCost: number;
  journalEntryId?: string;
  journalEntryNumber?: string;
  createdBy: string;
  createdAt: string;
}

export interface StockBatch {
  id: string;
  partId: string;
  sku: string;
  partName: string;
  batchNumber: string;
  mfgDate?: string;
  expiryDate: string; // YYYY-MM-DD AD
  expiryDateBs?: string;
  supplierName: string;
  sourceDocNumber: string;
  receivedDateAd: string;
  unitCost: number;
  initialQty: number;
  remainingQty: number;
  status: 'Active' | 'Depleted' | 'Expired' | 'Written Off' | 'Returned to Supplier';
  writeOffReason?: string;
  allocations: {
    id: string;
    dateAd: string;
    type: 'Sale' | 'Production' | 'Credit Note Return' | 'Write-Off' | 'Supplier Return';
    refNumber: string;
    partyName: string;
    quantity: number;
    reason?: string;
  }[];
  createdAt: string;
}

export interface SerialUnitMovement {
  id: string;
  dateAd: string;
  type: 'Purchased' | 'Sold' | 'Returned (Credit Note)' | 'Warranty Claim' | 'Supplier Return';
  refNumber: string;
  partyName: string;
  note?: string;
}

export interface SerialUnitRecord {
  id: string;
  serialNumber: string; // Unique IMEI or Serial #
  partId: string;
  sku: string;
  partName: string;
  supplierName: string;
  purchaseDocNumber: string;
  purchaseDateAd: string;
  unitCost: number;
  status: 'In Stock' | 'Sold' | 'Returned to Stock' | 'Returned to Supplier' | 'Scrapped';
  customerName?: string;
  saleInvoiceNumber?: string;
  saleDateAd?: string;
  warrantyMonths: number;
  warrantyEndDateAd?: string;
  movements: SerialUnitMovement[];
  createdAt: string;
}

// ============================================================================
// ०७, ११ & १२ OPENING BALANCES, VAT FILING LOCKS, YEAR-END & NFRS AUDIT REPORT
// ============================================================================

export interface OpeningBalanceLine {
  id: string;
  accountCode: string;
  accountName: string;
  accountType: 'Asset' | 'Liability' | 'Equity' | 'Customer AR' | 'Supplier AP' | 'VAT Credit Carry-Forward';
  partyName?: string;
  debit: number;
  credit: number;
  settledAmount?: number; // For customer/supplier opening balance receipts/payments
  settlementHistory?: {
    id: string;
    dateAd: string;
    amount: number;
    financialAccountId?: string;
    reference?: string;
    isReversed?: boolean;
    reversalReason?: string;
  }[];
}

export interface OpeningBalancesState {
  booksStartDateAd: string;
  booksStartDateBs: string;
  fiscalYear: string;
  priorVatCreditCarryForward: number;
  priorRetainedEarnings: number;
  lines: OpeningBalanceLine[];
  postedJournalNumber?: string;
  updatedAt: string;
  updatedBy?: string;
}

export interface VatPeriodFiling {
  id: string;
  bsMonthKey: string; // e.g. '2083-08'
  bsMonthLabel?: string;
  fiscalYear: string;
  filedOutputVat: number;
  filedInputVat: number;
  filedNetPayable: number;
  submissionNumber?: string;
  filedDateAd?: string;
  filedDateBs?: string;
  isLocked: boolean; // Blocks entering/changing/cancelling bills in this BS month
  lockedAt?: string;
  lockedBy?: string;
  filedBy?: string;
}

export interface AuditReportConfig {
  entityType: 'Private Limited Company' | 'Proprietorship Firm' | 'Partnership Firm';
  reportingStandard: 'NFRS for SMEs' | 'Full NFRS' | 'NAS for Micro Entities';
  corporateTaxRatePct: number;
  accountingPolicies: string;
  customNotes: string;
  directorSignatoryName: string;
  directorSignatoryTitle: string;
  auditorFirmName: string;
  auditorName: string;
  auditorMembershipNo: string;
  priorYearComparatives?: {
    revenue: number;
    cogs: number;
    operatingExpenses: number;
    netProfit: number;
    totalAssets: number;
    totalLiabilities: number;
    totalEquity: number;
    cashClosing: number;
  };
  updatedAt: string;
}

// ============================================================================
// १४ UNIVERSAL DOCUMENTS VAULT & AUTOMATIC DAILY BACKUPS
// ============================================================================

export interface DocumentAttachment {
  id: string;
  title: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  entityType: 'Invoice' | 'Purchase Bill' | 'Expense' | 'Loan' | 'Fixed Asset' | 'Payroll' | 'Tax Filing' | 'General';
  entityId: string;
  entityRef: string;
  dataUrl: string; // Base64 / data URL for scan/PDF/photo preview (size-guarded)
  uploadedBy: string;
  uploadedAt: string;
  isTrashed?: boolean;
  trashedAt?: string;
}

export interface AutoBackupSnapshot {
  id: string;
  backupDate: string; // YYYY-MM-DD
  createdAt: string;
  trigger: 'Auto Daily' | 'Manual';
  recordCount: number;
  documentCount: number;
  sizeBytes: number;
  notes?: string;
}


