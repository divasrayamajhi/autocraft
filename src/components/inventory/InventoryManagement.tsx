import React, { useState, useRef, useEffect, useCallback } from 'react';
import { printElement } from '../../utils/printDocument';
import { 
  Package, 
  Plus, 
  Search, 
  AlertTriangle, 
  TrendingUp, 
  CheckCircle2, 
  QrCode, 
  Barcode, 
  RotateCcw, 
  ArrowRight, 
  Truck, 
  FileText, 
  DollarSign, 
  Tag, 
  Edit3, 
  X, 
  Printer, 
  Layers, 
  Filter,
  Sparkles,
  ShieldCheck,
  ChevronRight,
  Eye,
  ShoppingBag,
  ShoppingCart,
  ArrowDownCircle,
  Clock,
  Wrench,
  Camera,
  Check
} from 'lucide-react';
import { DraggableTabBar } from '../common/DraggableTabBar';
import { PaginationBar } from '../common/PaginationBar';
import {
  generateUniqueId,
  getNepalFiscalYear,
  getNextSequentialDocNumber,
  round2,
} from '../../utils/accountingEngine';
import { 
  SparePart, 
  PartSupplier,
  PartsQuotation, 
  PartsSalesOrder, 
  PartsSalesReturn, 
  Customer,
  PurchaseOrder,
  UserRole,
  WorkshopProfile,
  Invoice
} from '../../types';
import { OtcOrderModal } from './OtcOrderModal';
import { SalesReturnModal } from './SalesReturnModal';
import { InventoryDocSlipModal } from './InventoryDocSlipModal';
import { PurchaseOrderModal } from './PurchaseOrderModal';
import { PrintPurchaseOrderModal } from './PrintPurchaseOrderModal';
import {
  loadPartSuppliers,
  savePartSuppliers,
  SupplierDirectoryTable,
} from './SupplierDirectoryTable';

interface InventoryManagementProps {
  parts: SparePart[];
  customers?: Customer[];
  quotations?: PartsQuotation[];
  salesOrders?: PartsSalesOrder[];
  salesReturns?: PartsSalesReturn[];
  purchaseOrders?: PurchaseOrder[];
  invoices?: Invoice[];
  profile?: WorkshopProfile;
  userRole: UserRole;
  onAddPart: (part: SparePart) => void;
  onUpdatePart: (part: SparePart) => void;
  onCreatePurchaseOrder?: (po: PurchaseOrder) => void;
  onUpdatePurchaseOrder?: (po: PurchaseOrder) => void;
  onReceivePurchaseOrder?: (po: PurchaseOrder) => void;
  onCreateQuotation?: (quotation: PartsQuotation) => void;
  onCreateSalesOrder?: (order: PartsSalesOrder) => void;
  onDispatchOrder?: (orderId: string, isPartial: boolean) => void;
  onCreateSalesReturn?: (returnData: PartsSalesReturn) => void;
  onViewJobCard?: (jcNumber: string, jcId?: string) => void;
  onViewInvoice?: (invoice: Invoice) => void;
  onGenerateOtcInvoice?: (order: PartsSalesOrder) => void;
  isIrdMode?: boolean;
  onOpenOtcEstimateBill?: (order: PartsSalesOrder) => void;
  externalSubTab?: string;
  onSubTabChange?: (subTab: string) => void;
}

type InventorySubTab = 'master' | 'suppliers' | 'purchase_orders' | 'replenishment' | 'fms_abc' | 'otc_sales' | 'quotations' | 'substitutes' | 'returns';

const VALID_INVENTORY_SUBTABS: InventorySubTab[] = [
  'master',
  'suppliers',
  'purchase_orders',
  'replenishment',
  'fms_abc',
  'otc_sales',
  'quotations',
  'substitutes',
  'returns',
];

export const InventoryManagement: React.FC<InventoryManagementProps> = ({
  parts = [],
  customers = [],
  quotations = [],
  salesOrders = [],
  salesReturns = [],
  purchaseOrders = [],
  invoices = [],
  profile,
  userRole,
  onAddPart,
  onUpdatePart,
  onCreatePurchaseOrder,
  onUpdatePurchaseOrder,
  onReceivePurchaseOrder,
  onCreateQuotation,
  onCreateSalesOrder,
  onDispatchOrder,
  onCreateSalesReturn,
  onViewJobCard,
  onViewInvoice,
  onGenerateOtcInvoice,
  isIrdMode = true,
  onOpenOtcEstimateBill,
  externalSubTab,
  onSubTabChange
}) => {
  const [activeSubTab, setActiveSubTab] = useState<InventorySubTab>(() =>
    externalSubTab && VALID_INVENTORY_SUBTABS.includes(externalSubTab as InventorySubTab)
      ? (externalSubTab as InventorySubTab)
      : 'master'
  );

  useEffect(() => {
    if (externalSubTab && VALID_INVENTORY_SUBTABS.includes(externalSubTab as InventorySubTab)) {
      setActiveSubTab((prev) =>
        prev === externalSubTab ? prev : (externalSubTab as InventorySubTab)
      );
    }
  }, [externalSubTab]);

  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [fmsFilter, setFmsFilter] = useState('All');
  const [abcFilter, setAbcFilter] = useState('All');

  // Purchase Order State
  const [isPOModalOpen, setIsPOModalOpen] = useState(false);
  const [selectedPO, setSelectedPO] = useState<PurchaseOrder | null>(null);
  const [isPrintPOOpen, setIsPrintPOOpen] = useState(false);
  const [printPO, setPrintPO] = useState<PurchaseOrder | null>(null);
  const [poSearchQuery, setPoSearchQuery] = useState('');
  const [poStatusFilter, setPoStatusFilter] = useState('All');
  const [poPage, setPoPage] = useState(1);
  const [poPageSize, setPoPageSize] = useState(25);
  const [otcPage, setOtcPage] = useState(1);
  const [otcPageSize, setOtcPageSize] = useState(25);
  const [quotPage, setQuotPage] = useState(1);
  const [quotPageSize, setQuotPageSize] = useState(25);

  // Barcode / QR inspection modal
  const [barcodeModalPart, setBarcodeModalPart] = useState<SparePart | null>(null);
  const barcodePrintRef = useRef<HTMLDivElement>(null);

  // IoT Barcode Scanner & Auto-Fill State
  const [isIoTScannerOpen, setIsIoTScannerOpen] = useState(false);
  const [iotScanInput, setIotScanInput] = useState('');
  const [iotMatchedPart, setIotMatchedPart] = useState<SparePart | null>(null);
  const [iotStockMode, setIotStockMode] = useState<'set' | 'add'>('set');
  const [iotStockValue, setIotStockValue] = useState<string>('');
  const [iotScannerStatus, setIotScannerStatus] = useState<string | null>(null);
  const [iotCameraActive, setIotCameraActive] = useState(false);
  const [iotCameraError, setIotCameraError] = useState<string | null>(null);
  const [scannedBarcodePrefill, setScannedBarcodePrefill] = useState<string>('');
  const iotScanInputRef = useRef<HTMLInputElement>(null);
  const iotVideoRef = useRef<HTMLVideoElement>(null);
  const iotStreamRef = useRef<MediaStream | null>(null);
  const iotRafRef = useRef<number | null>(null);

  // Edit / Add part modal & Supplier Information Directory
  const [isAddPartModalOpen, setIsAddPartModalOpen] = useState(false);
  const [editingPart, setEditingPart] = useState<SparePart | null>(null);
  const [suppliers, setSuppliers] = useState<PartSupplier[]>(() => loadPartSuppliers(parts));
  const [modalPreferredVendor, setModalPreferredVendor] = useState('Laxmi Intercontinental Spares');
  const [modalLeadTimeDays, setModalLeadTimeDays] = useState(3);

  const handleChangeSuppliers = (next: PartSupplier[]) => {
    setSuppliers(next);
    savePartSuppliers(next);
  };

  const stopIoTCamera = useCallback(() => {
    if (iotRafRef.current !== null) {
      cancelAnimationFrame(iotRafRef.current);
      iotRafRef.current = null;
    }
    if (iotStreamRef.current) {
      iotStreamRef.current.getTracks().forEach((track) => track.stop());
      iotStreamRef.current = null;
    }
    if (iotVideoRef.current) {
      iotVideoRef.current.srcObject = null;
    }
    setIotCameraActive(false);
  }, []);

  useEffect(() => {
    return () => {
      stopIoTCamera();
    };
  }, [stopIoTCamera]);

  useEffect(() => {
    if (isIoTScannerOpen && !iotMatchedPart) {
      const timer = setTimeout(() => {
        iotScanInputRef.current?.focus();
      }, 60);
      return () => clearTimeout(timer);
    }
  }, [isIoTScannerOpen, iotMatchedPart]);

  const openPartModal = (part: SparePart | null, prefillBarcode = '') => {
    setEditingPart(part);
    setScannedBarcodePrefill(part ? '' : prefillBarcode);
    setModalPreferredVendor(
      part?.preferredVendor || suppliers[0]?.name || 'Authorized Importers Nepal'
    );
    setModalLeadTimeDays(part?.leadTimeDays || suppliers[0]?.leadTimeDays || 3);
    setIsAddPartModalOpen(true);
  };

  const openIoTScannerModal = () => {
    setIotScanInput('');
    setIotMatchedPart(null);
    setIotStockMode('set');
    setIotStockValue('');
    setIotScannerStatus(null);
    setIotCameraError(null);
    setIsIoTScannerOpen(true);
  };

  const closeIoTScannerModal = () => {
    stopIoTCamera();
    setIsIoTScannerOpen(false);
    setIotMatchedPart(null);
    setIotScanInput('');
    setIotScannerStatus(null);
    setIotCameraError(null);
  };

  const performIoTBarcodeLookup = useCallback(
    (rawBarcode: string) => {
      const cleaned = rawBarcode.trim();
      if (!cleaned) return;
      const needle = cleaned.toLowerCase();
      const matched = (parts || []).find((p) => {
        const b = (p.barcode || '').trim().toLowerCase();
        const s = (p.sku || '').trim().toLowerCase();
        const pn = (p.partNumber || '').trim().toLowerCase();
        return (b && b === needle) || (s && s === needle) || (pn && pn === needle);
      });

      stopIoTCamera();

      if (matched) {
        setIotMatchedPart(matched);
        setIotStockMode('set');
        setIotStockValue(String(matched.currentStock));
        setIotScannerStatus(
          `Existing product found (${matched.sku}). Verify details and update available stock quantity only.`
        );
      } else {
        // New barcode not found -> open Add Master Spare Part SKU form with barcode pre-populated
        setIsIoTScannerOpen(false);
        setIotMatchedPart(null);
        setIotScanInput('');
        setIotScannerStatus(null);
        openPartModal(null, cleaned);
      }
    },
    [parts, stopIoTCamera]
  );

  const startIoTCameraScan = async () => {
    setIotCameraError(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setIotCameraError('Camera access is not available in this browser. Use a connected USB/Bluetooth IoT scanner or type the barcode.');
      return;
    }
    const BarcodeDetectorCtor = (window as unknown as { BarcodeDetector?: new (opts?: { formats?: string[] }) => { detect: (source: HTMLVideoElement) => Promise<Array<{ rawValue?: string }>> } }).BarcodeDetector;
    if (!BarcodeDetectorCtor) {
      setIotCameraError('Live camera barcode decoding is not supported in this browser. Connect your USB/Bluetooth IoT scanner (HID mode) and scan directly into the field above.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
      });
      iotStreamRef.current = stream;
      setIotCameraActive(true);
      const detector = new BarcodeDetectorCtor({
        formats: ['ean_13', 'ean_8', 'code_128', 'code_39', 'upc_a', 'upc_e', 'qr_code'],
      });
      requestAnimationFrame(() => {
        if (iotVideoRef.current) {
          iotVideoRef.current.srcObject = stream;
          void iotVideoRef.current.play();
        }
      });

      const scanFrame = async () => {
        if (!iotStreamRef.current || !iotVideoRef.current) return;
        try {
          if (iotVideoRef.current.readyState >= 2) {
            const barcodes = await detector.detect(iotVideoRef.current);
            const firstCode = barcodes.find((b) => b.rawValue && b.rawValue.trim())?.rawValue;
            if (firstCode) {
              setIotScanInput(firstCode.trim());
              performIoTBarcodeLookup(firstCode.trim());
              return;
            }
          }
        } catch {
          // Ignore single frame detection error
        }
        iotRafRef.current = requestAnimationFrame(() => {
          void scanFrame();
        });
      };
      iotRafRef.current = requestAnimationFrame(() => {
        void scanFrame();
      });
    } catch (err) {
      stopIoTCamera();
      setIotCameraError(
        err instanceof Error
          ? `Unable to access camera: ${err.message}`
          : 'Unable to access camera. You can still scan with a USB/Bluetooth IoT scanner.'
      );
    }
  };

  const handleSaveIoTStockUpdate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!iotMatchedPart) return;
    const parsedQty = parseInt(iotStockValue, 10);
    if (Number.isNaN(parsedQty) || parsedQty < 0) {
      setIotScannerStatus('Please enter a valid non-negative stock quantity.');
      return;
    }
    const nextStock =
      iotStockMode === 'add'
        ? Math.max(0, iotMatchedPart.currentStock + parsedQty)
        : Math.max(0, parsedQty);

    const updatedPart: SparePart = {
      ...iotMatchedPart,
      currentStock: nextStock,
      lastRestockedDate: new Date().toISOString().slice(0, 10),
    };
    onUpdatePart(updatedPart);
    notify(
      `Stock updated for ${updatedPart.sku} (${updatedPart.name}): ${iotMatchedPart.currentStock} → ${nextStock} ${updatedPart.unit} (no duplicate created)`
    );
    setIotMatchedPart(null);
    setIotScanInput('');
    setIotStockValue('');
    setIotScannerStatus(`Saved! Available stock for ${updatedPart.sku} is now ${nextStock} ${updatedPart.unit}. Ready for next scan.`);
    setTimeout(() => iotScanInputRef.current?.focus(), 60);
  };

  // Over the Counter Sale & Return Modals
  const [isNewOrderModal, setIsNewOrderModal] = useState(false);
  const [isNewReturnModal, setIsNewReturnModal] = useState(false);

  // Document Slip Preview Modals
  const [viewQuotation, setViewQuotation] = useState<PartsQuotation | null>(null);
  const [viewSalesOrder, setViewSalesOrder] = useState<PartsSalesOrder | null>(null);
  const [viewSalesReturn, setViewSalesReturn] = useState<PartsSalesReturn | null>(null);

  const [notification, setNotification] = useState<string | null>(null);

  const notify = (msg: string) => {
    setNotification(msg);
    setTimeout(() => setNotification(null), 3500);
  };

  const handleSavePO = (po: PurchaseOrder) => {
    const exists = (purchaseOrders || []).some(p => p.id === po.id);
    if (exists && onUpdatePurchaseOrder) {
      onUpdatePurchaseOrder(po);
      notify(`Purchase Order ${po.poNumber} updated successfully.`);
    } else if (onCreatePurchaseOrder) {
      onCreatePurchaseOrder(po);
      notify(`Purchase Order ${po.poNumber} saved. Stock remains unchanged until received.`);
    }
  };

  const handleReceivePO = (po: PurchaseOrder) => {
    if (onReceivePurchaseOrder) {
      onReceivePurchaseOrder(po);
      notify(`Purchase Order ${po.poNumber} marked as Received. Inventory stock updated successfully!`);
    } else if (onUpdatePurchaseOrder) {
      onUpdatePurchaseOrder({ ...po, status: 'Received' });
      notify(`Purchase Order ${po.poNumber} marked as Received.`);
    }
  };

  const handlePrintPOModal = (po: PurchaseOrder) => {
    setPrintPO(po);
    setIsPrintPOOpen(true);
  };

  const filteredParts = (parts || []).filter(p => {
    const matchesSearch = 
      p.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      p.sku.toLowerCase().includes(searchQuery.toLowerCase()) ||
      p.partNumber.toLowerCase().includes(searchQuery.toLowerCase()) ||
      p.oemNumber.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (p.compatibleModels || []).some(m => m.toLowerCase().includes(searchQuery.toLowerCase()));
    
    const matchesCat = categoryFilter === 'All' || p.category === categoryFilter;
    const matchesFms = fmsFilter === 'All' || p.fmsClass === fmsFilter;
    const matchesAbc = abcFilter === 'All' || p.abcClass === abcFilter;

    return matchesSearch && matchesCat && matchesFms && matchesAbc;
  });

  const lowStockParts = parts.filter(p => p.currentStock <= p.minReorderLevel);

  // Purchase Orders & Filtering
  const safePOs = purchaseOrders || [];
  const pendingPOsCount = safePOs.filter(po => po.status === 'Pending' || po.status === 'Pending Approval' || po.status === 'Ordered').length;

  const filteredPOs = safePOs.filter(po => {
    const q = poSearchQuery.toLowerCase().trim();
    const matchesQuery = !q || (
      (po.poNumber && po.poNumber.toLowerCase().includes(q)) ||
      (po.supplierName && po.supplierName.toLowerCase().includes(q)) ||
      (po.supplierPanVat && po.supplierPanVat.toLowerCase().includes(q)) ||
      (po.items && po.items.some(item => 
        (item.partName && item.partName.toLowerCase().includes(q)) ||
        (item.partNumber && item.partNumber.toLowerCase().includes(q))
      ))
    );

    const matchesStatus = poStatusFilter === 'All' || (
      poStatusFilter === 'Received' ? (po.status === 'Received' || po.status === 'Fully Received') :
      poStatusFilter === 'Pending' ? (po.status === 'Pending' || po.status === 'Pending Approval') :
      po.status === poStatusFilter
    );

    return matchesQuery && matchesStatus;
  });

  // Total inventory valuation (NPR)
  const totalValuationCost = round2(parts.reduce((acc, p) => acc + (p.currentStock * p.costPrice), 0));
  const totalValuationSelling = round2(parts.reduce((acc, p) => acc + (p.currentStock * p.sellingPrice), 0));
  const paginatedPOs = filteredPOs.slice((poPage - 1) * poPageSize, poPage * poPageSize);
  const paginatedSalesOrders = salesOrders.slice((otcPage - 1) * otcPageSize, otcPage * otcPageSize);
  const paginatedQuotations = quotations.slice((quotPage - 1) * quotPageSize, quotPage * quotPageSize);

  // Fast lookup linking each OTC Sales Order to its IRD Tax Invoice
  const findLinkedOtcInvoice = (order: PartsSalesOrder): Invoice | undefined => {
    return (invoices || []).find(
      (inv) =>
        (order.invoiceId && inv.id === order.invoiceId) ||
        (order.invoiceNumber && inv.invoiceNumber === order.invoiceNumber) ||
        inv.salesOrderId === order.id ||
        inv.salesOrderNumber === order.orderNumber ||
        inv.jobCardNumber === order.orderNumber ||
        inv.paymentReference === order.orderNumber
    );
  };

  return (
    <div className="space-y-6">
      {/* Compact Active Sub-Tab Header & Actions */}
      <div className="bg-[#FFFFFF] px-4 py-3 rounded-xl border border-[#E2E8F0] flex flex-col md:flex-row items-start md:items-center justify-between gap-3">
        <h2 className="text-base font-bold text-[#0F172A] tracking-tight">
          {
            (
              {
                master: 'Parts Master & Barcodes',
                suppliers: `Supplier Information (${suppliers.length})`,
                purchase_orders: `Purchase Orders (${pendingPOsCount} Pending)`,
                replenishment: `Replenishment & Alerts (${lowStockParts.length})`,
                fms_abc: 'FMS & ABC Classification',
                otc_sales: `OTC Spares Sales (${salesOrders.length})`,
                quotations: `Quotations (${quotations.length})`,
                substitutes: 'Cross-References & Substitutes',
                returns: isIrdMode ? 'Sales Returns (Credit Notes)' : 'Sales Returns & Adjustments',
              } as Record<InventorySubTab, string>
            )[activeSubTab]
          }
        </h2>

        <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
          <button
            type="button"
            onClick={openIoTScannerModal}
            className="flex-1 sm:flex-none inline-flex items-center justify-center space-x-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-semibold transition cursor-pointer"
          >
            <Barcode className="w-3.5 h-3.5" />
            <span>Scan Barcode</span>
          </button>
          <button
            type="button"
            onClick={() => setIsNewOrderModal(true)}
            className="flex-1 sm:flex-none inline-flex items-center justify-center space-x-1.5 px-3 py-1.5 bg-[#2450e6] hover:bg-[#1735a3] text-white rounded-lg text-xs font-semibold transition text-center cursor-pointer"
          >
            <ShoppingBag className="w-3.5 h-3.5 text-[#0EA5E9]" />
            <span>OTC Sale</span>
          </button>
          <button
            type="button"
            onClick={() => openPartModal(null)}
            className="flex-1 sm:flex-none inline-flex items-center justify-center space-x-1.5 px-3.5 py-1.5 bg-[#2450e6] hover:bg-[#1d42c4] text-white rounded-lg text-xs font-semibold transition cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Master SKU</span>
          </button>
        </div>
      </div>

      {notification && (
        <div className="bg-emerald-50 border border-emerald-200 text-[#16A34A] px-4 py-3 rounded-xl text-xs flex items-center space-x-2">
          <CheckCircle2 className="w-4 h-4 text-[#16A34A] flex-shrink-0" />
          <span className="font-semibold">{notification}</span>
        </div>
      )}

      {/* KPI Stats Bar */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-[#FFFFFF] p-3.5 sm:p-4 rounded-xl border border-[#E2E8F0] min-w-0">
          <span className="text-[10px] sm:text-[11px] font-semibold text-[#64748B] uppercase tracking-wider block truncate">
            Total SKUs in Master
          </span>
          <div className="text-base sm:text-xl font-bold text-[#0F172A] font-mono tabular-nums mt-0.5 truncate">
            {parts.length} Items
          </div>
          <span className="text-[11px] text-[#0284C7] font-medium block truncate">Active Catalog</span>
        </div>

        <div className="bg-[#FFFFFF] p-3.5 sm:p-4 rounded-xl border border-[#E2E8F0] min-w-0">
          <span className="text-[10px] sm:text-[11px] font-semibold text-[#64748B] uppercase tracking-wider block truncate">
            Stock Valuation (Cost)
          </span>
          <div className="text-base sm:text-xl font-bold text-[#0F172A] font-mono tabular-nums mt-0.5 truncate">
            Rs. {totalValuationCost.toLocaleString()}
          </div>
          <span className="text-[11px] text-[#64748B] block truncate">
            Retail: Rs. {totalValuationSelling.toLocaleString()}
          </span>
        </div>

        <div className="bg-[#FFFFFF] p-3.5 sm:p-4 rounded-xl border border-[#E2E8F0] min-w-0">
          <span className="text-[10px] sm:text-[11px] font-semibold text-[#64748B] uppercase tracking-wider block truncate">
            Reorder Alerts
          </span>
          <div className="text-base sm:text-xl font-bold text-[#F59E0B] font-mono tabular-nums mt-0.5 truncate">
            {lowStockParts.length} SKUs
          </div>
          <span className="text-[11px] text-[#64748B] block truncate">At or below min level</span>
        </div>

        <div className="bg-[#FFFFFF] p-3.5 sm:p-4 rounded-xl border border-[#E2E8F0] min-w-0">
          <span className="text-[10px] sm:text-[11px] font-semibold text-[#64748B] uppercase tracking-wider block truncate">
            {isIrdMode ? 'Nepal IRD VAT Rate' : 'Standard VAT Rate'}
          </span>
          <div className="text-base sm:text-xl font-bold text-[#0284C7] font-mono tabular-nums mt-0.5 truncate">
            13% Standard
          </div>
          <span className="text-[11px] text-[#64748B] block truncate">
            {isIrdMode ? 'Auto-applied on billing' : 'Included in estimates'}
          </span>
        </div>
      </div>



      {/* SUBTAB 1: PARTS MASTER & BARCODE TRACKING */}
      {activeSubTab === 'master' && (
        <div className="space-y-4">
          {/* Search & Filter Strip (Stacks cleanly on mobile without overflow) */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 bg-[#FFFFFF] p-3.5 rounded-xl border border-[#E2E8F0]">
            <div className="relative w-full lg:flex-1">
              <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Search SKU, OEM #, Part Name, or Vehicle Model..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-9 pr-8 py-2 bg-[#F1F5F9] border border-[#E2E8F0] rounded-lg text-xs text-[#0F172A] placeholder:text-[#64748B] focus:bg-[#FFFFFF] focus:ring-2 focus:ring-[#2450e6] outline-none"
              />
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#64748B] hover:text-[#0F172A]"
                  aria-label="Clear search"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 lg:flex items-center gap-2 w-full lg:w-auto">
              <select
                aria-label="Filter Parts by Category"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="w-full lg:w-auto bg-[#F1F5F9] border border-[#E2E8F0] rounded-lg px-2.5 py-2 text-xs text-[#0F172A] outline-none font-medium"
              >
                <option value="All">All Categories</option>
                <option value="Filters & Fluids">Filters &amp; Fluids</option>
                <option value="Brakes">Brakes</option>
                <option value="Transmission">Transmission</option>
                <option value="Engine">Engine</option>
                <option value="Suspension & Steering">Suspension &amp; Steering</option>
                <option value="Electrical">Electrical</option>
              </select>

              <select
                aria-label="Filter Parts by FMS Class"
                value={fmsFilter}
                onChange={(e) => setFmsFilter(e.target.value)}
                className="w-full lg:w-auto bg-[#F1F5F9] border border-[#E2E8F0] rounded-lg px-2.5 py-2 text-xs text-[#0F172A] outline-none font-medium"
              >
                <option value="All">All FMS</option>
                <option value="Fast">Fast Moving</option>
                <option value="Medium">Medium Moving</option>
                <option value="Slow">Slow Moving</option>
              </select>

              <select
                aria-label="Filter Parts by ABC Class"
                value={abcFilter}
                onChange={(e) => setAbcFilter(e.target.value)}
                className="w-full lg:w-auto bg-[#F1F5F9] border border-[#E2E8F0] rounded-lg px-2.5 py-2 text-xs text-[#0F172A] outline-none font-medium"
              >
                <option value="All">All ABC</option>
                <option value="A">Class A (High Value)</option>
                <option value="B">Class B (Medium)</option>
                <option value="C">Class C (Bulk)</option>
              </select>
            </div>
          </div>

          {/* Mobile & Tablet Card View (< lg) — zero clipping, clear Barcode & Edit actions */}
          <div className="block lg:hidden space-y-3">
            {filteredParts.length === 0 ? (
              <div className="bg-[#FFFFFF] rounded-xl border border-[#E2E8F0] p-8 text-center text-xs text-[#64748B]">
                No spare parts match your current search or filter criteria.
              </div>
            ) : (
              filteredParts.map((part) => {
                const isLow = part.currentStock <= part.minReorderLevel;
                return (
                  <div
                    key={part.id}
                    className="bg-[#FFFFFF] rounded-xl border border-[#E2E8F0] p-4 space-y-3"
                  >
                    {/* Card Header: Part Name, SKU & Stock Badge */}
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="min-w-0 flex-1">
                        <div className="font-bold text-sm text-[#0F172A] leading-snug break-words">
                          {part.name}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-1 text-[11px] font-mono">
                          <span className="font-bold text-[#0284C7]">{part.sku}</span>
                          <span className="text-[#CBD5E1]">•</span>
                          <span className="text-[#64748B]">{part.partNumber}</span>
                        </div>
                      </div>
                      <span
                        className={`flex-shrink-0 px-2.5 py-1 rounded-lg font-mono font-bold text-xs border ${
                          isLow
                            ? 'bg-red-50 text-[#DC2626] border-red-200'
                            : 'bg-emerald-50 text-[#16A34A] border-emerald-200'
                        }`}
                      >
                        {part.currentStock} {part.unit}
                      </span>
                    </div>

                    {/* Metadata Grid: OEM, Bin, FMS/ABC, Category */}
                    <div className="grid grid-cols-2 gap-2 bg-[#F8FAFC] p-2.5 rounded-lg border border-[#E2E8F0] text-[11px]">
                      <div className="min-w-0">
                        <span className="text-[#64748B] block text-[10px]">OEM Number</span>
                        <span className="font-mono font-semibold text-[#0F172A] block truncate">
                          {part.oemNumber || '—'}
                        </span>
                      </div>
                      <div className="min-w-0">
                        <span className="text-[#64748B] block text-[10px]">Bin / Rack Location</span>
                        <span className="font-mono font-semibold text-[#2450e6] block truncate">
                          {part.rackLocation}
                        </span>
                      </div>
                      <div className="min-w-0">
                        <span className="text-[#64748B] block text-[10px]">Barcode / EAN</span>
                        <span className="font-mono text-[#0F172A] block truncate">
                          {part.barcode || '—'}
                        </span>
                      </div>
                      <div className="flex items-end space-x-1.5">
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                            part.fmsClass === 'Fast'
                              ? 'bg-emerald-100 text-[#16A34A]'
                              : part.fmsClass === 'Medium'
                              ? 'bg-sky-100 text-[#0284C7]'
                              : 'bg-[#E2E8F0] text-[#64748B]'
                          }`}
                        >
                          FMS: {part.fmsClass}
                        </span>
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-[#F1F5F9] text-[#2450e6] border border-[#E2E8F0]">
                          ABC: {part.abcClass}
                        </span>
                      </div>
                    </div>

                    {/* Compatible Models */}
                    {(part.compatibleModels || []).length > 0 && (
                      <div className="flex flex-wrap items-center gap-1">
                        <span className="text-[10px] font-semibold text-[#64748B] mr-1">Fits:</span>
                        {(part.compatibleModels || []).map((m, idx) => (
                          <span
                            key={idx}
                            className="px-1.5 py-0.5 rounded text-[10px] bg-[#F1F5F9] text-[#0F172A] border border-[#E2E8F0] font-medium"
                          >
                            {m}
                          </span>
                        ))}
                      </div>
                    )}

                    {/* Pricing & Actions Footer */}
                    <div className="pt-2.5 border-t border-[#E2E8F0] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                      <div className="flex items-center space-x-4 text-xs">
                        <div>
                          <span className="text-[10px] text-[#64748B] block">Cost (NPR)</span>
                          <span className="font-mono tabular-nums font-semibold text-[#64748B]">
                            Rs. {part.costPrice.toLocaleString()}
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] text-[#64748B] block">Selling (NPR)</span>
                          <span className="font-mono tabular-nums font-bold text-[#0F172A]">
                            Rs. {part.sellingPrice.toLocaleString()}
                          </span>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center">
                        <button
                          onClick={() => setBarcodeModalPart(part)}
                          className="px-3 py-2 bg-[#2450e6] hover:bg-[#1d42c4] text-white rounded-lg text-xs font-semibold flex items-center justify-center space-x-1.5 transition"
                        >
                          <Barcode className="w-3.5 h-3.5" />
                          <span>Barcode</span>
                        </button>
                        <button
                          onClick={() => openPartModal(part)}
                          className="px-3 py-2 bg-[#F1F5F9] hover:bg-[#E2E8F0] text-[#0F172A] border border-[#E2E8F0] rounded-lg text-xs font-semibold flex items-center justify-center space-x-1.5 transition"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          <span>Edit SKU</span>
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Desktop Parts Master Table (>= lg) */}
          <div className="hidden lg:block bg-[#FFFFFF] rounded-xl border border-[#E2E8F0] overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#F8FAFC] text-[#64748B] uppercase text-[11px] font-semibold tracking-wider border-b border-[#E2E8F0]">
                    <th className="p-3.5">SKU &amp; Part #</th>
                    <th className="p-3.5">Description &amp; OEM #</th>
                    <th className="p-3.5">Bin Location</th>
                    <th className="p-3.5">Compatible Models</th>
                    <th className="p-3.5 text-center">FMS / ABC</th>
                    <th className="p-3.5 text-center">Stock</th>
                    <th className="p-3.5 text-right">Cost (NPR)</th>
                    <th className="p-3.5 text-right">Selling (NPR)</th>
                    <th className="p-3.5 text-center">Barcode</th>
                    <th className="p-3.5 text-center">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {filteredParts.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="p-8 text-center text-[#64748B]">
                        No spare parts match your current search or filter criteria.
                      </td>
                    </tr>
                  ) : (
                    filteredParts.map((part) => {
                      const isLow = part.currentStock <= part.minReorderLevel;
                      return (
                        <tr key={part.id} className="hover:bg-[#F8FAFC] transition">
                          <td className="p-3.5 whitespace-nowrap">
                            <div className="font-mono font-bold text-[#0284C7]">{part.sku}</div>
                            <div className="text-[10px] text-[#64748B] font-mono">{part.partNumber}</div>
                          </td>

                          <td className="p-3.5">
                            <div className="font-semibold text-[#0F172A]">{part.name}</div>
                            <div className="text-[10px] text-[#64748B] font-mono">OEM: {part.oemNumber}</div>
                          </td>

                          <td className="p-3.5 whitespace-nowrap">
                            <span className="px-2 py-0.5 rounded font-mono text-[11px] font-semibold bg-[#F1F5F9] text-[#2450e6] border border-[#E2E8F0]">
                              {part.rackLocation}
                            </span>
                          </td>

                          <td className="p-3.5 max-w-[200px]">
                            <div className="flex flex-wrap gap-1">
                              {(part.compatibleModels || []).map((m, idx) => (
                                <span key={idx} className="px-1.5 py-0.5 rounded text-[10px] bg-[#F1F5F9] text-[#0F172A] font-medium">
                                  {m}
                                </span>
                              ))}
                            </div>
                          </td>

                          <td className="p-3.5 text-center whitespace-nowrap">
                            <div className="flex items-center justify-center space-x-1">
                              <span
                                className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                  part.fmsClass === 'Fast'
                                    ? 'bg-emerald-100 text-[#16A34A]'
                                    : part.fmsClass === 'Medium'
                                    ? 'bg-sky-100 text-[#0284C7]'
                                    : 'bg-[#E2E8F0] text-[#64748B]'
                                }`}
                              >
                                {part.fmsClass}
                              </span>
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-[#F1F5F9] text-[#2450e6] border border-[#E2E8F0]">
                                {part.abcClass}
                              </span>
                            </div>
                          </td>

                          <td className="p-3.5 text-center whitespace-nowrap">
                            <span
                              className={`inline-block px-2.5 py-0.5 rounded-lg font-mono font-bold text-xs border ${
                                isLow
                                  ? 'bg-red-50 text-[#DC2626] border-red-200'
                                  : 'bg-emerald-50 text-[#16A34A] border-emerald-200'
                              }`}
                            >
                              {part.currentStock} {part.unit}
                            </span>
                          </td>

                          <td className="p-3.5 text-right font-mono tabular-nums text-[#64748B] whitespace-nowrap">
                            Rs. {part.costPrice.toLocaleString()}
                          </td>

                          <td className="p-3.5 text-right font-mono tabular-nums font-bold text-[#0F172A] whitespace-nowrap">
                            Rs. {part.sellingPrice.toLocaleString()}
                          </td>

                          <td className="p-3.5 text-center">
                            <button
                              onClick={() => setBarcodeModalPart(part)}
                              className="p-1.5 text-[#2450e6] hover:bg-[#F1F5F9] rounded-lg border border-transparent hover:border-[#E2E8F0] transition"
                              title="Print / Scan Barcode"
                            >
                              <Barcode className="w-4 h-4" />
                            </button>
                          </td>

                          <td className="p-3.5 text-center">
                            <button
                              onClick={() => openPartModal(part)}
                              className="p-1.5 text-[#0284C7] hover:bg-sky-50 rounded-lg transition"
                              title="Edit Part Master"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* SUBTAB: SUPPLIER INFORMATION DIRECTORY */}
      {activeSubTab === 'suppliers' && (
        <div className="space-y-4">
          <SupplierDirectoryTable
            suppliers={suppliers}
            onChangeSuppliers={handleChangeSuppliers}
            onNotify={notify}
          />
        </div>
      )}

      {/* SUBTAB: PURCHASE ORDERS (PO) */}
      {activeSubTab === 'purchase_orders' && (
        <div className="space-y-4">
          {/* Header Strip & Metrics */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="flex items-center space-x-2">
                  <h3 className="text-sm font-bold text-slate-900">Spares Purchase Orders</h3>
                  <span className="text-[11px] font-medium text-slate-500">
                    &middot; Operational Stock Procurement (Non-IRD)
                  </span>
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  Manage vendor stock replenishment: Draft &rarr; Pending &rarr; Ordered &rarr; Received.{' '}
                  <strong className="text-slate-800">
                    Stock Purchase Orders are NOT IRD-linked.
                  </strong>{' '}
                  Receiving a PO updates inventory stock only &mdash; to claim 13% Input VAT credit, enter the supplier&apos;s tax bill in <strong>Purchase &rarr; Purchase Bills</strong>.
                </p>
              </div>

              <button
                onClick={() => {
                  setSelectedPO(null);
                  setIsPOModalOpen(true);
                }}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold shadow-sm flex items-center justify-center space-x-1.5 shrink-0 transition-colors"
              >
                <Plus className="w-4 h-4" />
                <span>Create Purchase Order</span>
              </button>
            </div>

            {/* Quick Metrics */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl">
                <span className="text-[11px] text-slate-500 block">Total Purchase Orders</span>
                <span className="text-base font-extrabold text-slate-900 font-mono">{safePOs.length}</span>
                <span className="text-[10px] text-slate-400 block font-semibold">Registered in System</span>
              </div>
              <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl">
                <span className="text-[11px] text-amber-800 block font-semibold">Pending / Ordered</span>
                <span className="text-base font-extrabold text-amber-900 font-mono">{pendingPOsCount}</span>
                <span className="text-[10px] text-amber-700 block font-semibold">Awaiting Delivery</span>
              </div>
              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl">
                <span className="text-[11px] text-emerald-800 block font-semibold">Received & Verified</span>
                <span className="text-base font-extrabold text-emerald-900 font-mono">
                  {safePOs.filter(po => po.status === 'Received' || po.status === 'Fully Received').length}
                </span>
                <span className="text-[10px] text-emerald-700 block font-semibold">Stock In Hand Updated</span>
              </div>
              <div className="p-3 bg-indigo-50 border border-indigo-200 rounded-xl">
                <span className="text-[11px] text-indigo-800 block font-semibold">Procurement Value</span>
                <span className="text-base font-extrabold text-indigo-900 font-mono">
                  Rs. {safePOs.reduce((acc, po) => acc + (po.totalAmount || 0), 0).toLocaleString()}
                </span>
                <span className="text-[10px] text-indigo-600 block font-semibold">Incl. 13% Nepal VAT</span>
              </div>
            </div>

            {/* Search and Filters */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
              <div className="relative flex-1 min-w-[240px]">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Search by PO number, supplier name, PAN, or part description..."
                  value={poSearchQuery}
                  onChange={(e) => {
                    setPoSearchQuery(e.target.value);
                    setPoPage(1);
                  }}
                  className="w-full pl-8 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:ring-2 focus:ring-indigo-500 outline-none"
                />
              </div>

              <div className="flex items-center space-x-2">
                <select
                  value={poStatusFilter}
                  onChange={(e) => {
                    setPoStatusFilter(e.target.value);
                    setPoPage(1);
                  }}
                  className="bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5 text-xs text-slate-700 outline-none font-semibold"
                >
                  <option value="All">All Statuses</option>
                  <option value="Draft">Draft</option>
                  <option value="Pending">Pending</option>
                  <option value="Ordered">Ordered</option>
                  <option value="Received">Received (Stock Added)</option>
                  <option value="Cancelled">Cancelled</option>
                </select>
              </div>
            </div>
          </div>

          {/* Table */}
          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-700 font-bold text-xs">
                    <th className="p-3.5">PO Number</th>
                    <th className="p-3.5">Supplier / Vendor</th>
                    <th className="p-3.5">Order Date</th>
                    <th className="p-3.5">Expected Delivery</th>
                    <th className="p-3.5 text-center">Items</th>
                    <th className="p-3.5 text-right">Total (NPR)</th>
                    <th className="p-3.5 text-center">Status</th>
                    <th className="p-3.5 text-center">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {filteredPOs.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="p-8 text-center text-slate-400">
                        No purchase orders matching your search and filter criteria.
                      </td>
                    </tr>
                  ) : (
                    paginatedPOs.map((po) => {
                      const isReceived = po.status === 'Received' || po.status === 'Fully Received';
                      return (
                        <tr key={po.id} className="hover:bg-slate-50/80 transition">
                          <td className="p-3.5">
                            <span className="font-mono font-bold text-indigo-700 block">{po.poNumber}</span>
                            <span className="text-[10px] text-slate-400">{po.paymentTerms || 'Standard Terms'}</span>
                          </td>
                          <td className="p-3.5">
                            <span className="font-semibold text-slate-900 block">{po.supplierName || po.vendorName}</span>
                            {po.supplierPanVat && (
                              <span className="text-[11px] font-mono text-slate-500">PAN: {po.supplierPanVat}</span>
                            )}
                          </td>
                          <td className="p-3.5 text-slate-600">{po.date}</td>
                          <td className="p-3.5 text-slate-600">{po.expectedDeliveryDate || '—'}</td>
                          <td className="p-3.5 text-center">
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700">
                              {po.items?.length || 0} Spares
                            </span>
                          </td>
                          <td className="p-3.5 text-right font-mono font-bold text-slate-900">
                            Rs. {(po.totalAmount || 0).toLocaleString()}
                          </td>
                          <td className="p-3.5 text-center">
                            <span className={`inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                              isReceived
                                ? 'bg-emerald-100 text-emerald-800'
                                : po.status === 'Ordered'
                                  ? 'bg-blue-100 text-blue-800'
                                  : po.status === 'Cancelled'
                                    ? 'bg-rose-100 text-rose-800'
                                    : 'bg-amber-100 text-amber-800'
                            }`}>
                              {isReceived && <CheckCircle2 className="w-3 h-3 text-emerald-600 mr-0.5 inline" />}
                              <span>{po.status}</span>
                            </span>
                          </td>
                          <td className="p-3.5 text-center">
                            <div className="flex items-center justify-center space-x-1.5">
                              {/* Receive Stock Button (Only if not already received) */}
                              {!isReceived && po.status !== 'Cancelled' && (
                                <button
                                  onClick={() => {
                                    const confirmed = window.confirm(
                                      `Mark PO ${po.poNumber} as Received?\n\nThis will increase current inventory stock for ${po.items?.length || 0} spare parts.`
                                    );
                                    if (confirmed) {
                                      handleReceivePO(po);
                                    }
                                  }}
                                  className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[10px] font-bold flex items-center space-x-1 transition shadow-2xs"
                                  title="Receive parts and update stock in inventory"
                                >
                                  <ArrowDownCircle className="w-3 h-3" />
                                  <span>Receive</span>
                                </button>
                              )}

                              {/* View / Edit PO */}
                              <button
                                onClick={() => {
                                  setSelectedPO(po);
                                  setIsPOModalOpen(true);
                                }}
                                className="p-1.5 text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition"
                                title="View & Edit Purchase Order"
                              >
                                <Eye className="w-3.5 h-3.5" />
                              </button>

                              {/* Print A4 PO */}
                              <button
                                onClick={() => handlePrintPOModal(po)}
                                className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition"
                                title="Print Standard A4 Purchase Order"
                              >
                                <Printer className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
            <PaginationBar
              totalItems={filteredPOs.length}
              currentPage={poPage}
              pageSize={poPageSize}
              onPageChange={setPoPage}
              onPageSizeChange={(size) => {
                setPoPageSize(size);
                setPoPage(1);
              }}
              itemLabel="purchase orders"
            />
          </div>
        </div>
      )}

      {/* SUBTAB 2: REPLENISHMENT PLANNING & ALERTS */}
      {activeSubTab === 'replenishment' && (
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
            <h3 className="text-sm font-bold text-slate-900 mb-1">Automated Stock Replenishment Planning</h3>
            <p className="text-xs text-slate-500 mb-4">
              Alerts generated when current stock hits Safety Stock or Minimum Reorder point based on lead time and monthly consumption in Nepal.
            </p>

            <div className="divide-y divide-slate-100">
              {lowStockParts.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-500">
                  All spare parts are currently above minimum safety reorder thresholds.
                </div>
              ) : (
                lowStockParts.map((part) => (
                  <div key={part.id} className="py-3 flex items-center justify-between">
                    <div>
                      <div className="flex items-center space-x-2">
                        <span className="font-mono font-bold text-xs text-teal-700">{part.sku}</span>
                        <span className="text-xs font-bold text-slate-900">{part.name}</span>
                        <span className="px-2 py-0.2 rounded-full text-[10px] font-bold bg-rose-100 text-rose-800">
                          Critical Replenishment
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Current: <strong className="text-rose-700">{part.currentStock}</strong> | Min Level: {part.minReorderLevel} | Safety Stock: {part.safetyStock} | Monthly Consumption: {part.monthlyConsumption} {part.unit}
                      </p>
                      <p className="text-[11px] text-slate-400">Vendor: {part.preferredVendor} (Lead Time: {part.leadTimeDays} days)</p>
                    </div>

                    <div className="flex items-center space-x-2">
                      <button
                        onClick={() => {
                          const orderQty = Math.max(5, (part.maxStockLevel || 10) - part.currentStock);
                          const cost = part.purchasePrice || part.costPrice || 500;
                          const taxable = round2(orderQty * cost);
                          const vat = round2(taxable * 0.13);
                          const todayAd = new Date().toISOString().slice(0, 10);
                          const poFy = getNepalFiscalYear(todayAd).replace('/', '-');
                          setSelectedPO({
                            id: generateUniqueId('PO'),
                            poNumber: getNextSequentialDocNumber(
                              safePOs.map((p) => p.poNumber),
                              'PO',
                              poFy,
                              5
                            ),
                            date: todayAd,
                            expectedDeliveryDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
                            supplierName: part.preferredVendor || 'Sipradi Trading Pvt. Ltd.',
                            supplierPanVat: '300049211',
                            supplierContact: '+977-1-4240000',
                            supplierAddress: 'Kathmandu, Nepal',
                            paymentTerms: 'Net 30 Days (Credit)',
                            status: 'Pending',
                            items: [{
                              partId: part.id,
                              partNumber: part.partNumber || part.sku,
                              partName: part.name,
                              currentStock: part.currentStock,
                              orderedQuantity: orderQty,
                              unitCost: cost,
                              vatRate: 13,
                              vatAmount: vat,
                              lineTotal: taxable + vat,
                              quantity: orderQty,
                              unitPrice: cost,
                              total: taxable + vat
                            }],
                            subtotal: taxable,
                            taxableAmount: taxable,
                            vatTotal: vat,
                            totalAmount: taxable + vat,
                            notes: `Auto-replenishment for low safety stock (${part.currentStock}/${part.minReorderLevel})`
                          });
                          setIsPOModalOpen(true);
                        }}
                        className="px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold shadow-sm flex items-center space-x-1.5"
                      >
                        <ShoppingCart className="w-3.5 h-3.5" />
                        <span>Create PO ({Math.max(5, (part.maxStockLevel || 10) - part.currentStock)} {part.unit})</span>
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* SUBTAB 3: FMS & ABC CLASSIFICATION */}
      {activeSubTab === 'fms_abc' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* FMS Classification */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-3">
            <div>
              <span className="text-xs font-bold text-indigo-700 uppercase tracking-wider">Velocity Analysis</span>
              <h3 className="text-base font-bold text-slate-900">FMS (Fast, Medium, Slow) Matrix</h3>
              <p className="text-xs text-slate-500">Based on consumption frequency and repair job turnaround.</p>
            </div>

            <div className="space-y-2 text-xs">
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 flex justify-between items-center">
                <div>
                  <span className="font-bold text-emerald-950 block">Fast Moving (F)</span>
                  <span className="text-emerald-700 text-[11px]">Oil filters, brake pads, air filters, wiper blades</span>
                </div>
                <span className="font-mono font-bold text-emerald-900">{parts.filter(p => p.fmsClass === 'Fast').length} SKUs</span>
              </div>

              <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 flex justify-between items-center">
                <div>
                  <span className="font-bold text-blue-950 block">Medium Moving (M)</span>
                  <span className="text-blue-700 text-[11px]">Clutch plates, spark plugs, drive belts, tie-rod ends</span>
                </div>
                <span className="font-mono font-bold text-blue-900">{parts.filter(p => p.fmsClass === 'Medium').length} SKUs</span>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex justify-between items-center">
                <div>
                  <span className="font-bold text-slate-900 block">Slow Moving (S)</span>
                  <span className="text-slate-600 text-[11px]">Steering racks, ECM modules, radiators, body panels</span>
                </div>
                <span className="font-mono font-bold text-slate-800">{parts.filter(p => p.fmsClass === 'Slow').length} SKUs</span>
              </div>
            </div>
          </div>

          {/* ABC Classification */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-3">
            <div>
              <span className="text-xs font-bold text-purple-700 uppercase tracking-wider">Valuation Analysis</span>
              <h3 className="text-base font-bold text-slate-900">ABC Inventory Valuation</h3>
              <p className="text-xs text-slate-500">Pareto 80/20 rule classification of inventory capital.</p>
            </div>

            <div className="space-y-2 text-xs">
              <div className="p-3 rounded-xl bg-purple-50 border border-purple-200 flex justify-between items-center">
                <div>
                  <span className="font-bold text-purple-950 block">Category A (High Value, 70% Capital)</span>
                  <span className="text-purple-700 text-[11px]">Strict perpetual audit, low buffer, high security</span>
                </div>
                <span className="font-mono font-bold text-purple-900">{parts.filter(p => p.abcClass === 'A').length} SKUs</span>
              </div>

              <div className="p-3 rounded-xl bg-indigo-50 border border-indigo-200 flex justify-between items-center">
                <div>
                  <span className="font-bold text-indigo-950 block">Category B (Medium Value, 20% Capital)</span>
                  <span className="text-indigo-700 text-[11px]">Regular periodic reordering and lead time monitoring</span>
                </div>
                <span className="font-mono font-bold text-indigo-900">{parts.filter(p => p.abcClass === 'B').length} SKUs</span>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex justify-between items-center">
                <div>
                  <span className="font-bold text-slate-900 block">Category C (Bulk Volume, 10% Capital)</span>
                  <span className="text-slate-600 text-[11px]">Two-bin system, bulk replenishment, nuts & washers</span>
                </div>
                <span className="font-mono font-bold text-slate-800">{parts.filter(p => p.abcClass === 'C').length} SKUs</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SUBTAB 4: OTC SPARES SALES & DISPATCH */}
      {activeSubTab === 'otc_sales' && (
        <div className="space-y-4">
          {/* Header */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Over-the-Counter (OTC) Spares Sales & Dispatch</h3>
                <p className="text-xs text-slate-500">Issue over-the-counter spare parts sales orders, verify live stock availability, dispatch inventory, and calculate 13% Nepal VAT.</p>
              </div>
              <button
                onClick={() => setIsNewOrderModal(true)}
                className="px-4 py-2 bg-[#2450e6] hover:bg-[#1d42c4] text-white rounded-xl text-xs font-bold shadow-sm flex items-center justify-center space-x-1.5 shrink-0 transition-colors"
              >
                <ShoppingBag className="w-4 h-4" />
                <span>Over the Counter Sale</span>
              </button>
            </div>

            {/* OTC Metrics */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl">
                <span className="text-[11px] text-slate-500 block">Total OTC Orders</span>
                <span className="text-base font-extrabold text-slate-900 font-mono">{salesOrders.length}</span>
                <span className="text-[10px] text-[#0284C7] block font-semibold">
                  NPR {salesOrders.reduce((sum, o) => sum + o.grandTotal, 0).toLocaleString()}
                </span>
              </div>
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl">
                <span className="text-[11px] text-slate-500 block">Dispatched Orders</span>
                <span className="text-base font-extrabold text-emerald-700 font-mono">
                  {salesOrders.filter(o => o.dispatchStatus === 'Fully Dispatched').length}
                </span>
                <span className="text-[10px] text-slate-400 block font-semibold">Stock issued from shelves</span>
              </div>
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl">
                <span className="text-[11px] text-slate-500 block">Pending Dispatch</span>
                <span className="text-base font-extrabold text-amber-600 font-mono">
                  {salesOrders.filter(o => o.dispatchStatus !== 'Fully Dispatched').length}
                </span>
                <span className="text-[10px] text-slate-400 block font-semibold">Awaiting warehouse pickup</span>
              </div>
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl">
                <span className="text-[11px] text-slate-500 block">VAT (13%)</span>
                <span className="text-base font-extrabold text-[#2450e6] font-mono">
                  NPR {salesOrders.reduce((sum, o) => sum + o.vatAmount, 0).toLocaleString()}
                </span>
                <span className="text-[10px] text-slate-400 block font-semibold">
                  {isIrdMode ? 'IRD Tax Ledger Ready' : 'Included in Estimate Bill'}
                </span>
              </div>
            </div>

            {/* Discount & Auto-Deduction Info Strip */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-xs">
              <div className="flex items-center space-x-1.5 text-[11px] text-slate-500">
                <span className="font-semibold text-[#2450e6]">OTC Billing:</span>
                <span>
                  {isIrdMode
                    ? 'Supports custom Percent (%) or Amount (NPR) discounts with automatic 13% IRD VAT calculation'
                    : 'Non-IRD Mode: Generates 13% VAT-included Estimate Bill & Gate Pass (log physical bills in Sales & Billing)'}
                </span>
              </div>
              <span className="text-[11px] text-slate-400">Stock levels deduct automatically on dispatch</span>
            </div>
          </div>

          {/* OTC Sales Orders Table */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center space-x-2">
                <ShoppingBag className="w-4 h-4 text-[#2450e6]" />
                <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wide">
                  OTC Sales Orders & Dispatches ({salesOrders.length})
                </h4>
              </div>
            </div>

            {salesOrders.length === 0 ? (
              <div className="text-center py-8 text-xs text-slate-400 border border-dashed border-slate-200 rounded-xl">
                No OTC sales orders recorded yet. Click "Over the Counter Sale" above to create and dispatch an order.
              </div>
            ) : (
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 font-semibold text-slate-600">
                    <tr>
                      <th className="p-3">Order # & Date</th>
                      <th className="p-3">Customer</th>
                      <th className="p-3">Items Summary</th>
                      <th className="p-3 text-right">Grand Total</th>
                      <th className="p-3 text-center">Dispatch Status</th>
                      <th className="p-3 text-center">Invoice</th>
                      <th className="p-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {paginatedSalesOrders.map(order => {
                      const linkedInvoice = findLinkedOtcInvoice(order);
                      return (
                      <tr key={order.id} className="hover:bg-slate-50/70">
                        <td className="p-3">
                          <span className="font-bold font-mono text-slate-900 block">{order.orderNumber}</span>
                          <span className="text-[11px] text-slate-400">{order.date}</span>
                        </td>
                        <td className="p-3 font-semibold text-slate-800">
                          <div>{order.customerName}</div>
                          {order.customerPhone && (
                            <span className="text-[10px] font-mono text-slate-400">{order.customerPhone}</span>
                          )}
                        </td>
                        <td className="p-3">
                          <div className="max-w-xs truncate text-[11px] text-slate-600">
                            {order.items.map(item => `${item.quantity}x ${item.partName}`).join(', ')}
                          </div>
                          <span className="text-[10px] text-slate-400 font-mono">({order.items.length} unique parts)</span>
                        </td>
                        <td className="p-3 text-right">
                          <span className="font-mono font-bold text-slate-900 block">
                            NPR {order.grandTotal.toLocaleString()}
                          </span>
                          <span className="text-[10px] text-slate-400 font-mono">
                            (VAT: NPR {order.vatAmount.toLocaleString()})
                          </span>
                        </td>
                        <td className="p-3 text-center">
                          <span className={`px-2.5 py-1 rounded-full text-[10px] font-bold ${
                            order.dispatchStatus === 'Fully Dispatched'
                              ? 'bg-emerald-100 text-emerald-800'
                              : order.dispatchStatus === 'Partially Dispatched'
                              ? 'bg-sky-100 text-sky-800'
                              : 'bg-amber-100 text-amber-800'
                          }`}>
                            {order.dispatchStatus}
                          </span>
                        </td>
                        <td className="p-3 text-center">
                          {isIrdMode && linkedInvoice ? (
                            <button
                              type="button"
                              onClick={() => onViewInvoice && onViewInvoice(linkedInvoice)}
                              className="inline-flex flex-col items-center group"
                              title="Open & Print IRD Tax Invoice"
                            >
                              <span className="font-mono font-bold text-[11px] text-[#0284C7] group-hover:underline">
                                {linkedInvoice.invoiceNumber}
                              </span>
                              <span className={`mt-0.5 px-1.5 py-0.5 rounded text-[9px] font-bold ${
                                linkedInvoice.status === 'Paid'
                                  ? 'bg-emerald-100 text-[#16A34A]'
                                  : 'bg-amber-100 text-[#B45309]'
                              }`}>
                                {linkedInvoice.status}
                              </span>
                            </button>
                          ) : !isIrdMode ? (
                            <div className="inline-flex flex-col items-center">
                              <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                                {order.estimateNumber || 'Estimate (VAT Incl.)'}
                              </span>
                              {order.gatePassNumber && (
                                <span className="text-[9px] font-mono text-sky-700 mt-0.5">
                                  GP: {order.gatePassNumber}
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                              order.invoiceStatus === 'Invoiced'
                                ? 'bg-sky-100 text-sky-800'
                                : 'bg-slate-100 text-slate-600'
                            }`}>
                              {order.invoiceStatus}
                            </span>
                          )}
                        </td>
                        <td className="p-3 text-right">
                          <div className="flex items-center justify-end space-x-1.5">
                            {order.dispatchStatus !== 'Fully Dispatched' && onDispatchOrder && (
                              <button
                                onClick={() => {
                                  onDispatchOrder(order.id, false);
                                  notify(`Stock dispatched for order ${order.orderNumber}! Shelves updated.`);
                                }}
                                className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[11px] font-bold shadow-xs transition-colors"
                              >
                                Dispatch
                              </button>
                            )}
                            {!isIrdMode && onOpenOtcEstimateBill ? (
                              <button
                                type="button"
                                onClick={() => onOpenOtcEstimateBill(order)}
                                className="px-2.5 py-1 bg-[#2450e6] hover:bg-[#1735a3] text-white rounded-lg text-[11px] font-semibold flex items-center space-x-1 transition-colors"
                                title="View & Print VAT-Included Estimate Bill & Gate Pass"
                              >
                                <Printer className="w-3 h-3 text-[#0EA5E9]" />
                                <span>Estimate &amp; Gate Pass</span>
                              </button>
                            ) : (isIrdMode && linkedInvoice && onViewInvoice) ? (
                              <button
                                type="button"
                                onClick={() => onViewInvoice(linkedInvoice)}
                                className="px-2.5 py-1 bg-[#2450e6] hover:bg-[#1d42c4] text-white rounded-lg text-[11px] font-semibold flex items-center space-x-1 transition-colors"
                                title="View & Print A4 Nepal IRD 13% VAT Tax Invoice"
                              >
                                <Printer className="w-3 h-3" />
                                <span>Tax Invoice</span>
                              </button>
                            ) : (isIrdMode && onGenerateOtcInvoice) ? (
                              <button
                                type="button"
                                onClick={() => {
                                  onGenerateOtcInvoice(order);
                                  notify(`IRD Tax Invoice generated for OTC order ${order.orderNumber}.`);
                                }}
                                className="px-2.5 py-1 bg-[#2450e6] hover:bg-[#1735a3] text-white rounded-lg text-[11px] font-semibold flex items-center space-x-1 transition-colors"
                                title="Generate & Print Nepal IRD 13% VAT Tax Invoice"
                              >
                                <FileText className="w-3 h-3 text-[#0EA5E9]" />
                                <span>Generate Invoice</span>
                              </button>
                            ) : null}
                            <button
                              type="button"
                              onClick={() => setViewSalesOrder(order)}
                              className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-[11px] font-semibold flex items-center space-x-1 transition-colors"
                            >
                              <Eye className="w-3 h-3" />
                              <span>Challan</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                      );
                    })}
                  </tbody>
                </table>
                <PaginationBar
                  totalItems={salesOrders.length}
                  currentPage={otcPage}
                  pageSize={otcPageSize}
                  onPageChange={setOtcPage}
                  onPageSizeChange={(size) => {
                    setOtcPageSize(size);
                    setOtcPage(1);
                  }}
                  itemLabel="OTC sales orders"
                />
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUBTAB 5: QUOTATIONS REGISTER */}
      {activeSubTab === 'quotations' && (
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center space-x-2.5">
                <div className="w-9 h-9 rounded-xl bg-sky-50 border border-sky-200 flex items-center justify-center shrink-0">
                  <FileText className="w-4 h-4 text-[#0284C7]" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Customer Repair Estimates & Quotations</h3>
                  <p className="text-xs text-slate-500">
                    Preliminary cost estimates for vehicle repairs and spare parts generated from Job Cards.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-3 text-xs">
                <div className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl">
                  <span className="text-[10px] text-slate-500 block">Total Quotations</span>
                  <span className="font-mono font-extrabold text-slate-900 text-sm">{quotations.length}</span>
                </div>
                <div className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl">
                  <span className="text-[10px] text-slate-500 block">Estimated Value</span>
                  <span className="font-mono font-extrabold text-[#0284C7] text-sm">
                    NPR {quotations.reduce((sum, q) => sum + q.grandTotal, 0).toLocaleString()}
                  </span>
                </div>
              </div>
            </div>

            {quotations.length === 0 ? (
              <div className="text-center py-8 text-xs text-slate-400 border border-dashed border-slate-200 rounded-xl">
                No quotations recorded yet. Repair quotations generated from Job Cards will appear here.
              </div>
            ) : (
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 font-semibold text-slate-600">
                    <tr>
                      <th className="p-3">Quotation # & Date</th>
                      <th className="p-3">Customer & Vehicle</th>
                      <th className="p-3">Validity Expiry</th>
                      <th className="p-3">Items Count</th>
                      <th className="p-3 text-right">Grand Total (Inc VAT)</th>
                      <th className="p-3 text-center">Status</th>
                      <th className="p-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {paginatedQuotations.map(quot => (
                      <tr key={quot.id} className="hover:bg-slate-50/70">
                        <td className="p-3">
                          <span className="font-bold font-mono text-slate-900 block">{quot.quotationNumber}</span>
                          <span className="text-[11px] text-slate-400 block">{quot.date}</span>
                          {quot.jobCardNumber && (
                            <div className="mt-1 flex flex-wrap gap-1">
                              <span className="px-1.5 py-0.5 rounded bg-sky-100 text-[#2450e6] text-[10px] font-bold font-mono">
                                JC: {quot.jobCardNumber}
                              </span>
                            </div>
                          )}
                        </td>
                        <td className="p-3 font-semibold text-slate-800">
                          <div>{quot.customerName}</div>
                          {quot.vehicleReg && (
                            <div className="text-[11px] text-slate-500 font-mono">
                              {quot.vehicleReg} {quot.vehicleModel ? `• ${quot.vehicleModel}` : ''}
                            </div>
                          )}
                        </td>
                        <td className="p-3 font-mono text-[11px] text-slate-600">{quot.expiryDate || '—'}</td>
                        <td className="p-3 font-mono text-[11px] text-slate-600">
                          {quot.items.length} parts{quot.laborItems && quot.laborItems.length > 0 ? ` · ${quot.laborItems.length} labor` : ''}
                        </td>
                        <td className="p-3 text-right">
                          <span className="font-mono font-bold text-slate-900 block">
                            NPR {quot.grandTotal.toLocaleString()}
                          </span>
                          <span className="text-[10px] text-slate-400 font-mono">
                            (Subtotal: NPR {quot.subtotal.toLocaleString()})
                          </span>
                        </td>
                        <td className="p-3 text-center">
                          <span className={`px-2.5 py-1 rounded-full text-[10px] font-bold ${
                            quot.status === 'Converted to Order'
                              ? 'bg-emerald-100 text-emerald-800'
                              : quot.status === 'Sent'
                              ? 'bg-sky-100 text-sky-800'
                              : quot.status === 'Expired'
                              ? 'bg-rose-100 text-rose-800'
                              : 'bg-slate-100 text-slate-700'
                          }`}>
                            {quot.status}
                          </span>
                        </td>
                        <td className="p-3 text-right">
                          <div className="flex items-center justify-end space-x-1.5">
                            {(quot.jobCardNumber || quot.jobCardId) && onViewJobCard && (
                              <button
                                type="button"
                                onClick={() => onViewJobCard(quot.jobCardNumber || '', quot.jobCardId)}
                                className="px-2.5 py-1 bg-sky-100 hover:bg-sky-200 text-[#2450e6] rounded-lg text-[11px] font-bold flex items-center space-x-1 transition-colors"
                                title="Open the linked Job Card from which this quotation was generated"
                              >
                                <Wrench className="w-3 h-3" />
                                <span>Job Card</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setViewQuotation(quot)}
                              className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-[11px] font-semibold flex items-center space-x-1 transition-colors"
                            >
                              <Eye className="w-3 h-3" />
                              <span>Slip</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <PaginationBar
                  totalItems={quotations.length}
                  currentPage={quotPage}
                  pageSize={quotPageSize}
                  onPageChange={setQuotPage}
                  onPageSizeChange={(size) => {
                    setQuotPageSize(size);
                    setQuotPage(1);
                  }}
                  itemLabel="quotations"
                />
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUBTAB 5: CROSS-REFERENCES & SUBSTITUTES */}
      {activeSubTab === 'substitutes' && (
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
            <h3 className="text-sm font-bold text-slate-900 mb-1">Alternative & Substitute Item Cross-References</h3>
            <p className="text-xs text-slate-500 mb-4">
              Allows technicians and storekeepers to safely substitute OEM items with high-grade aftermarket alternatives (e.g. Bosch, Minda, Mann-Filter) during stockouts.
            </p>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-xs">
                <div className="flex justify-between font-bold">
                  <span className="text-slate-900">Hyundai Oil Filter 26300-35505</span>
                  <span className="text-teal-700 font-mono">PART-01</span>
                </div>
                <div className="text-slate-500 text-[11px]">Primary OEM application: Creta, Seltos, Venue, i20</div>
                <div className="pt-2 border-t border-slate-200 flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-700">Verified Substitute:</span>
                  <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 font-mono font-bold">
                    Bosch 0986AF0059 (PART-05)
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SUBTAB 6: SALES RETURNS & CREDIT NOTES */}
      {activeSubTab === 'returns' && (
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Sales Return & Restocking Management</h3>
                <p className="text-xs text-slate-500">
                  {isIrdMode
                    ? 'Process returned parts, verify seal integrity, replenish inventory counts, and issue IRD-compliant Credit Notes.'
                    : 'Process returned parts, replenish inventory counts, and sync manual return / credit adjustment records to Sales & Billing.'}
                </p>
              </div>
              <button
                onClick={() => setIsNewReturnModal(true)}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold shadow-sm flex items-center justify-center space-x-1.5 shrink-0 transition-colors"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Process Return</span>
              </button>
            </div>

            {/* Metrics */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl">
                <span className="text-[11px] text-slate-500 block">Returns Processed</span>
                <span className="text-base font-extrabold text-slate-900 font-mono">{salesReturns.length}</span>
                <span className="text-[10px] text-rose-600 block font-semibold">Authorized Cases</span>
              </div>
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl">
                <span className="text-[11px] text-slate-500 block">Total Credit Value</span>
                <span className="text-base font-extrabold text-rose-700 font-mono">
                  NPR {salesReturns.reduce((sum, r) => sum + r.totalRefundAmount, 0).toLocaleString()}
                </span>
                <span className="text-[10px] text-slate-400 block font-semibold">Refunded / Credited</span>
              </div>
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl">
                <span className="text-[11px] text-slate-500 block">Restocked Parts</span>
                <span className="text-base font-extrabold text-emerald-700 font-mono">
                  {salesReturns.reduce((sum, r) => sum + r.items.reduce((acc, it) => acc + it.quantity, 0), 0)} pcs
                </span>
                <span className="text-[10px] text-emerald-600 block font-semibold">Added to Shelves</span>
              </div>
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl">
                <span className="text-[11px] text-slate-500 block">
                  {isIrdMode ? 'IRD Credit Notes' : 'Manual Credit Notes'}
                </span>
                <span className="text-base font-extrabold text-slate-800 font-mono">{salesReturns.length}</span>
                <span className="text-[10px] text-slate-400 block font-semibold">
                  {isIrdMode ? 'Synced with IRD VAT Portal' : 'Synced to Sales & Billing'}
                </span>
              </div>
            </div>
          </div>

          {/* Returns Table */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-3">
            <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wide">
              Authorized Returns & Credit Note Ledger ({salesReturns.length})
            </h4>

            {salesReturns.length === 0 ? (
              <div className="text-center py-8 text-xs text-slate-400 border border-dashed border-slate-200 rounded-xl">
                No sales return claims logged for current period. Click "Process Return" above to register a return and restock parts.
              </div>
            ) : (
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 font-semibold text-slate-600">
                    <tr>
                      <th className="p-3">Credit Note # & Date</th>
                      <th className="p-3">Customer & Original Inv</th>
                      <th className="p-3">Returned Item(s)</th>
                      <th className="p-3">Inspection Reason</th>
                      <th className="p-3 text-right">Credit Amount</th>
                      <th className="p-3 text-center">Status</th>
                      <th className="p-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {salesReturns.map(ret => (
                      <tr key={ret.id} className="hover:bg-slate-50/70">
                        <td className="p-3">
                          <span className="font-bold font-mono text-rose-700 block">{ret.creditNoteNumber}</span>
                          <span className="text-[10px] font-mono text-slate-400">{ret.returnNumber} • {ret.date}</span>
                        </td>
                        <td className="p-3">
                          <span className="font-bold text-slate-800 block">{ret.customerName}</span>
                          <span className="text-[10px] font-mono text-slate-400">Ref: {ret.originalInvoiceNumber}</span>
                        </td>
                        <td className="p-3">
                          {ret.items.map((item, idx) => (
                            <div key={idx} className="text-[11px] text-slate-700 font-medium">
                              <span className="font-bold text-slate-900 font-mono">{item.quantity}x</span> {item.partName}
                            </div>
                          ))}
                        </td>
                        <td className="p-3 max-w-xs text-[11px] text-slate-600">
                          {ret.reason}
                        </td>
                        <td className="p-3 text-right">
                          <span className="font-mono font-bold text-rose-700 text-sm block">
                            NPR {ret.totalRefundAmount.toLocaleString()}
                          </span>
                          <span className="text-[10px] text-slate-400 font-mono">13% VAT Reversed</span>
                        </td>
                        <td className="p-3 text-center">
                          <span className={`px-2.5 py-1 rounded-full text-[10px] font-bold ${
                            ret.status === 'Restocked'
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-blue-100 text-blue-800'
                          }`}>
                            {ret.status}
                          </span>
                        </td>
                        <td className="p-3 text-right">
                          <button
                            onClick={() => setViewSalesReturn(ret)}
                            className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-[11px] font-semibold flex items-center space-x-1 ml-auto transition-colors"
                          >
                            <Eye className="w-3 h-3" />
                            <span>Credit Note</span>
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODAL: BARCODE / QR CODE LABEL */}
      {barcodeModalPart && (
        <div className="print-modal-root fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/40 backdrop-blur-[2px] p-4">
          <div className="bg-white rounded-2xl shadow-[0_24px_64px_-16px_rgba(16,24,40,0.18)] max-w-md w-full border border-[#E8EBF0] text-center overflow-hidden">
            <div className="print:hidden flex items-center justify-between px-6 py-4 bg-white border-b border-[#ECEEF2] text-left">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-[#EEF2FF] border border-[#C7D2FE] text-[#2450e6] flex items-center justify-center shrink-0">
                  <Barcode className="w-4 h-4" />
                </div>
                <div>
                  <h4 className="text-[15px] font-bold text-[#111827] tracking-tight">Bin Barcode Label</h4>
                  <p className="text-[11px] text-[#6B7280]">{barcodeModalPart.sku}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setBarcodeModalPart(null)}
                aria-label="Close barcode label modal"
                className="w-8 h-8 rounded-xl border border-[#E5E7EB] bg-white hover:bg-[#F8F9FB] text-[#6B7280] hover:text-[#111827] flex items-center justify-center transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 bg-[#F8F9FB]">
              <div ref={barcodePrintRef} className="p-5 border-2 border-dashed border-[#D1D5DB] rounded-xl bg-white space-y-3">
                <div className="text-xs font-bold text-[#2450e6] tracking-tight uppercase">
                  {profile?.name || 'CONTINENTAL AUTO KRAFT'}
                </div>
                <div className="text-xs font-bold text-[#111827]">{barcodeModalPart.name}</div>
                <div className="text-xs font-mono text-[#2450e6] font-bold">{barcodeModalPart.sku}</div>

                {/* Barcode graphic visualization */}
                <div className="bg-white p-3 rounded-lg border border-[#E8EBF0] inline-block mx-auto">
                  <div className="flex items-center justify-center space-x-0.5 h-10">
                    {[3,1,2,4,1,3,2,1,4,2,3,1,2,3,1,4,2,1,3,2,4,1].map((w, i) => (
                      <div
                        key={i}
                        className="bg-[#111827] h-full"
                        style={{ width: `${w * 1.5}px` }}
                      />
                    ))}
                  </div>
                  <div className="font-mono text-[10px] text-[#6B7280] mt-1 tracking-widest">
                    {barcodeModalPart.barcode}
                  </div>
                </div>

                <div className="flex justify-between text-[11px] font-mono font-bold text-[#111827] pt-2 border-t border-[#ECEEF2]">
                  <span>Rack: {barcodeModalPart.rackLocation}</span>
                  <span>Rs. {barcodeModalPart.sellingPrice} + 13% VAT</span>
                </div>
              </div>
            </div>

            <div className="print:hidden px-6 py-4 bg-white border-t border-[#ECEEF2] flex justify-end gap-2 text-xs">
              <button
                type="button"
                onClick={() => setBarcodeModalPart(null)}
                className="h-9 px-4 border border-[#E5E7EB] bg-white text-[#374151] hover:bg-[#F8F9FB] rounded-xl font-semibold transition cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => printElement(barcodePrintRef.current, `Barcode-${barcodeModalPart.sku}`)}
                className="h-9 px-4 bg-[#2450e6] hover:bg-[#1d42c4] text-white rounded-xl font-semibold flex items-center gap-1.5 shadow-xs transition cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Print Label Tag</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: IOT BARCODE SCANNER & AUTOMATIC PRODUCT LOOKUP */}
      {isIoTScannerOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/40 backdrop-blur-[2px] p-3 sm:p-6">
          <div className="bg-white rounded-2xl shadow-[0_24px_64px_-16px_rgba(16,24,40,0.18)] max-w-3xl w-full border border-[#E8EBF0] max-h-[92vh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 bg-white border-b border-[#ECEEF2] shrink-0">
              <div className="flex items-center gap-3.5">
                <div className="w-10 h-10 rounded-xl bg-[#EEF2FF] border border-[#C7D2FE] text-[#2450e6] flex items-center justify-center shrink-0">
                  <Barcode className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-[16px] font-bold text-[#111827] tracking-tight">IoT Barcode Scanner — Spare Parts Lookup &amp; Stock Sync</h4>
                  <p className="text-xs text-[#6B7280] mt-0.5">
                    Scan with USB/Bluetooth IoT scanner or camera to auto-fill existing SKU stock or register a new Master SKU
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeIoTScannerModal}
                className="w-9 h-9 rounded-xl border border-[#E5E7EB] bg-white hover:bg-[#F8F9FB] text-[#6B7280] hover:text-[#111827] flex items-center justify-center transition cursor-pointer"
                aria-label="Close barcode scanner"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 bg-[#F8F9FB] space-y-4 overflow-y-auto flex-1 text-xs">
              {/* Scanner Capture Bar */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  performIoTBarcodeLookup(iotScanInput);
                }}
                className="p-5 rounded-xl bg-white border border-[#E8EBF0] space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#15803D] bg-[#ECFDF3] border border-[#BBF7D0] px-2.5 py-1 rounded-md">
                    <span className="w-2 h-2 rounded-full bg-[#16A34A]" />
                    IoT HID Scanner Ready — Scan Barcode &amp; Press Enter
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      if (iotCameraActive) {
                        stopIoTCamera();
                      } else {
                        void startIoTCameraScan();
                      }
                    }}
                    className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-xl text-[11px] font-semibold border cursor-pointer transition ${
                      iotCameraActive
                        ? 'bg-[#FEF2F2] border-[#FECACA] text-[#DC2626] hover:bg-[#FEE2E2]'
                        : 'bg-white border-[#E5E7EB] text-[#374151] hover:bg-[#F8F9FB]'
                    }`}
                  >
                    <Camera className="w-3.5 h-3.5" />
                    <span>{iotCameraActive ? 'Stop Camera Scan' : 'Use Camera Scanner'}</span>
                  </button>
                </div>

                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <Barcode className="w-4 h-4 text-[#2450e6] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      ref={iotScanInputRef}
                      type="text"
                      value={iotScanInput}
                      onChange={(e) => setIotScanInput(e.target.value)}
                      placeholder="Point IoT scanner here or type Barcode / SKU / Part #..."
                      className="w-full pl-9 pr-3 py-2 bg-white border border-[#E5E7EB] rounded-xl font-mono text-xs font-semibold text-[#111827] focus:border-[#2450e6] focus:ring-2 focus:ring-[#2450e6]/15 outline-none"
                      autoFocus
                    />
                  </div>
                  <button
                    type="submit"
                    className="h-9 px-4 bg-[#2450e6] hover:bg-[#1d42c4] text-white rounded-xl font-semibold whitespace-nowrap cursor-pointer transition shadow-xs"
                  >
                    Lookup SKU
                  </button>
                </div>

                {iotCameraActive && (
                  <div className="relative rounded-xl overflow-hidden border border-slate-300 bg-black aspect-[16/9]">
                    <video
                      ref={iotVideoRef}
                      muted
                      playsInline
                      className="w-full h-full object-cover"
                    />
                    <div className="absolute inset-x-8 top-1/2 -translate-y-1/2 h-0.5 bg-emerald-400/80 shadow-[0_0_8px_#34d399]" />
                    <span className="absolute bottom-2 left-2 px-2 py-0.5 rounded bg-black/70 text-white text-[10px] font-mono">
                      Align spare part barcode inside frame
                    </span>
                  </div>
                )}

                {iotCameraError && (
                  <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                    {iotCameraError}
                  </p>
                )}

                {iotScannerStatus && (
                  <div className="flex items-center gap-2 text-[11px] font-medium text-[#2450e6] bg-[#EEF2FF] border border-[#C7D2FE] rounded-lg px-3 py-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0 text-[#2450e6]" />
                    <span>{iotScannerStatus}</span>
                  </div>
                )}
              </form>

              {/* Existing Product Found -> Read-Only Details + Stock Quantity Only Update */}
              {iotMatchedPart ? (
                <form onSubmit={handleSaveIoTStockUpdate} className="space-y-4">
                  <div className="p-4 rounded-xl border border-emerald-200 bg-emerald-50/50 space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold uppercase">
                          <Check className="w-3 h-3" />
                          Existing Product Verified — Stock Update Only
                        </span>
                        <h5 className="text-sm font-bold text-slate-900 mt-1.5">
                          {iotMatchedPart.name}
                        </h5>
                        <p className="text-[11px] text-slate-500 font-mono">
                          SKU: {iotMatchedPart.sku} · Barcode: {iotMatchedPart.barcode || 'N/A'}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <span className="text-[10px] uppercase font-semibold text-slate-500 block">
                          Current Stock
                        </span>
                        <span className="text-lg font-mono font-bold text-emerald-700">
                          {iotMatchedPart.currentStock} {iotMatchedPart.unit}
                        </span>
                      </div>
                    </div>

                    {/* Verified Read-Only Master Metadata */}
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 bg-white p-3 rounded-lg border border-emerald-200/80 text-[11px]">
                      <div>
                        <span className="text-slate-400 block text-[10px]">Part Number</span>
                        <span className="font-mono font-semibold text-slate-800">{iotMatchedPart.partNumber}</span>
                      </div>
                      <div>
                        <span className="text-slate-400 block text-[10px]">OEM Number</span>
                        <span className="font-mono font-semibold text-slate-800">{iotMatchedPart.oemNumber}</span>
                      </div>
                      <div>
                        <span className="text-slate-400 block text-[10px]">Category</span>
                        <span className="font-semibold text-slate-800">{iotMatchedPart.category}</span>
                      </div>
                      <div>
                        <span className="text-slate-400 block text-[10px]">Bin / Rack Location</span>
                        <span className="font-mono font-semibold text-[#2450e6]">{iotMatchedPart.rackLocation}</span>
                      </div>
                      <div>
                        <span className="text-slate-400 block text-[10px]">Cost Price (NPR)</span>
                        <span className="font-mono font-semibold text-slate-800">Rs. {iotMatchedPart.costPrice.toLocaleString()}</span>
                      </div>
                      <div>
                        <span className="text-slate-400 block text-[10px]">Selling Price (NPR)</span>
                        <span className="font-mono font-bold text-slate-900">Rs. {iotMatchedPart.sellingPrice.toLocaleString()}</span>
                      </div>
                      <div>
                        <span className="text-slate-400 block text-[10px]">Min / Max Threshold</span>
                        <span className="font-mono text-slate-700">
                          {iotMatchedPart.minReorderLevel} / {iotMatchedPart.maxStockLevel} {iotMatchedPart.unit}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-400 block text-[10px]">FMS / ABC Class</span>
                        <span className="font-semibold text-slate-800">
                          {iotMatchedPart.fmsClass} · Class {iotMatchedPart.abcClass}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-400 block text-[10px]">Preferred Supplier</span>
                        <span className="font-medium text-slate-800 truncate block">{iotMatchedPart.preferredVendor}</span>
                      </div>
                    </div>

                    {/* Editable Stock Quantity ONLY */}
                    <div className="p-3.5 rounded-xl bg-white border border-slate-200 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="font-bold text-slate-900 text-xs">
                          Update Available Stock Quantity ({iotMatchedPart.unit})
                        </label>
                        <div className="inline-flex rounded-lg border border-slate-200 p-0.5 bg-slate-50">
                          <button
                            type="button"
                            onClick={() => {
                              setIotStockMode('set');
                              setIotStockValue(String(iotMatchedPart.currentStock));
                            }}
                            className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                              iotStockMode === 'set'
                                ? 'bg-[#2450e6] text-white'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            Set Available Stock
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setIotStockMode('add');
                              setIotStockValue('1');
                            }}
                            className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                              iotStockMode === 'add'
                                ? 'bg-[#2450e6] text-white'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            Add Stock (+Qty)
                          </button>
                        </div>
                      </div>

                      <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                        <input
                          type="number"
                          min={0}
                          required
                          value={iotStockValue}
                          onChange={(e) => setIotStockValue(e.target.value)}
                          className="w-full sm:w-44 font-mono font-bold text-sm border border-[#2450e6] rounded-xl px-3.5 py-2 outline-none focus:ring-2 focus:ring-[#2450e6]"
                        />
                        <div className="text-[11px] text-slate-600">
                          New Stock After Save:{' '}
                          <span className="font-mono font-bold text-emerald-700 text-xs">
                            {(() => {
                              const n = parseInt(iotStockValue, 10);
                              if (Number.isNaN(n) || n < 0) return '—';
                              return iotStockMode === 'add'
                                ? `${iotMatchedPart.currentStock + n} ${iotMatchedPart.unit}`
                                : `${n} ${iotMatchedPart.unit}`;
                            })()}
                          </span>
                          <span className="block text-[10px] text-slate-400">
                            All other master SKU fields remain locked to prevent duplicate or accidental edits.
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-col-reverse sm:flex-row sm:justify-between gap-2 pt-3 border-t border-[#ECEEF2]">
                    <button
                      type="button"
                      onClick={() => {
                        setIotMatchedPart(null);
                        setIotScanInput('');
                        setIotScannerStatus(null);
                        setTimeout(() => iotScanInputRef.current?.focus(), 40);
                      }}
                      className="h-9 px-4 border border-[#E5E7EB] bg-white rounded-xl font-semibold text-[#374151] hover:bg-[#F8F9FB] transition cursor-pointer"
                    >
                      Scan Different Barcode
                    </button>
                    <button
                      type="submit"
                      className="h-9 px-5 bg-[#2450e6] hover:bg-[#1d42c4] text-white rounded-xl font-semibold flex items-center justify-center gap-1.5 shadow-xs transition cursor-pointer"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Save Updated Stock</span>
                    </button>
                  </div>
                </form>
              ) : (
                <div className="p-4 rounded-xl border border-dashed border-slate-300 bg-slate-50/70 text-slate-600 space-y-2">
                  <p className="font-semibold text-slate-800">How Automatic Barcode Lookup Works:</p>
                  <ul className="list-disc pl-4 space-y-1 text-[11px]">
                    <li>
                      <strong>Existing Product Found:</strong> Automatically retrieves all master product information for verification and allows updating <strong>only the available stock quantity</strong> without creating a duplicate SKU.
                    </li>
                    <li>
                      <strong>New Product Not Found:</strong> Automatically opens the <strong>Add Master Spare Part SKU</strong> form with the scanned barcode pre-populated so you can enter the remaining product details and initial stock.
                    </li>
                  </ul>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL: ADD / EDIT PART MASTER WITH SUPPLIER INFORMATION TABLE */}
      {isAddPartModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/40 backdrop-blur-[2px] p-3 sm:p-6">
          <div className="bg-white rounded-2xl shadow-[0_24px_64px_-16px_rgba(16,24,40,0.18)] max-w-4xl w-full border border-[#E8EBF0] max-h-[92vh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between gap-3 px-6 py-4 bg-white border-b border-[#ECEEF2] shrink-0">
              <div className="flex items-center gap-3.5">
                <div className="w-10 h-10 rounded-xl bg-[#EEF2FF] border border-[#C7D2FE] text-[#2450e6] flex items-center justify-center shrink-0">
                  <Package className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-[16px] font-bold text-[#111827] tracking-tight">
                    {editingPart ? `Edit SKU: ${editingPart.sku}` : 'Add Master Spare Part SKU'}
                  </h4>
                  <p className="text-xs text-[#6B7280] mt-0.5">
                    Configure SKU pricing, stock thresholds, and manage preferred suppliers below
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {!editingPart && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsAddPartModalOpen(false);
                      openIoTScannerModal();
                    }}
                    className="inline-flex items-center gap-1.5 h-9 px-3.5 bg-[#ECFDF3] hover:bg-[#DCFCE7] text-[#15803D] border border-[#BBF7D0] rounded-xl text-xs font-semibold cursor-pointer transition"
                  >
                    <Barcode className="w-3.5 h-3.5" />
                    <span>Scan Barcode (IoT)</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setIsAddPartModalOpen(false);
                    setScannedBarcodePrefill('');
                  }}
                  className="w-9 h-9 rounded-xl border border-[#E5E7EB] bg-white hover:bg-[#F8F9FB] text-[#6B7280] hover:text-[#111827] flex items-center justify-center transition cursor-pointer"
                  aria-label="Close modal"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {!editingPart && scannedBarcodePrefill && (
              <div className="mx-6 mt-4 px-4 py-2.5 rounded-xl bg-[#ECFDF3] border border-[#BBF7D0] text-[#14532D] text-[11px] flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Barcode className="w-4 h-4 text-[#16A34A] shrink-0" />
                  <span>
                    New barcode <strong className="font-mono">{scannedBarcodePrefill}</strong> captured via IoT Scanner — pre-populated below. Enter remaining product details and initial stock.
                  </span>
                </div>
              </div>
            )}

            <form
              key={editingPart?.id || `new-${scannedBarcodePrefill || 'manual'}`}
              onSubmit={(e) => {
                e.preventDefault();
                const form = e.currentTarget;
                const getVal = (name: string, fallback = '') =>
                  ((form.elements.namedItem(name) as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement)?.value || fallback).trim();
                const getNum = (name: string, fallback = 0) =>
                  parseFloat((form.elements.namedItem(name) as HTMLInputElement)?.value || '') || fallback;
                const getInt = (name: string, fallback = 0) =>
                  parseInt((form.elements.namedItem(name) as HTMLInputElement)?.value || '', 10) || fallback;

                const enteredSku = getVal('sku', `SKU-PART-${Math.floor(100 + Math.random()*900)}`);
                const enteredBarcode = getVal('barcode', scannedBarcodePrefill || ('8901234' + Math.floor(10000 + Math.random()*90000)));

                // Prevent duplicate SKU/Barcode when adding a new master part: redirect straight to stock-only update
                if (!editingPart) {
                  const duplicate = (parts || []).find((p) => {
                    const bMatch = enteredBarcode && (p.barcode || '').trim().toLowerCase() === enteredBarcode.toLowerCase();
                    const sMatch = enteredSku && (p.sku || '').trim().toLowerCase() === enteredSku.toLowerCase();
                    return Boolean(bMatch || sMatch);
                  });
                  if (duplicate) {
                    setIsAddPartModalOpen(false);
                    setScannedBarcodePrefill('');
                    setIotScanInput(enteredBarcode || enteredSku);
                    setIotMatchedPart(duplicate);
                    setIotStockMode('set');
                    setIotStockValue(String(duplicate.currentStock));
                    setIotScannerStatus(
                      `Product "${duplicate.name}" (${duplicate.sku}) already exists. Update available stock quantity only to avoid duplicate SKUs.`
                    );
                    setIsIoTScannerOpen(true);
                    return;
                  }
                }

                const cost = getNum('cost', 0);
                const selling = getNum('selling', 0);
                const modelsStr = getVal('models', 'Creta, Seltos, Venue');
                const models = modelsStr.split(',').map(m => m.trim()).filter(Boolean);

                const partObj: SparePart = {
                  id: editingPart?.id || `PART-${Date.now().toString().slice(-4)}`,
                  sku: enteredSku,
                  partNumber: getVal('partNumber', 'GEN-PART'),
                  oemNumber: getVal('oemNumber', 'OEM-PART'),
                  name: getVal('name', 'Spare Part'),
                  category: (getVal('category', 'Filters & Fluids') as any),
                  compatibleModels: models.length > 0 ? models : ['Universal'],
                  rackLocation: getVal('rack', 'Bin-A1-01'),
                  barcode: enteredBarcode,
                  costPrice: cost,
                  sellingPrice: selling,
                  vatRate: 13,
                  hsnSacCode: getVal('hsn', '87083000'),
                  currentStock: getInt('stock', 10),
                  minReorderLevel: getInt('minLevel', 5),
                  maxStockLevel: getInt('maxLevel', 50),
                  safetyStock: 5,
                  monthlyConsumption: 20,
                  unit: (getVal('unit', 'pcs') as any),
                  fmsClass: (getVal('fms', 'Fast') as any),
                  abcClass: (getVal('abc', 'B') as any),
                  substitutePartIds: [],
                  leadTimeDays: Math.max(0, modalLeadTimeDays || 3),
                  lastRestockedDate: new Date().toISOString().slice(0, 10),
                  preferredVendor: modalPreferredVendor.trim() || getVal('vendor', 'Authorized Nepal Distributor')
                };

                if (editingPart) {
                  onUpdatePart(partObj);
                  notify(`Part ${partObj.sku} updated successfully`);
                } else {
                  onAddPart(partObj);
                  notify(`New Master Part ${partObj.sku} registered`);
                }
                setScannedBarcodePrefill('');
                setIsAddPartModalOpen(false);
              }}
              className="p-4 sm:p-6 space-y-3.5 text-xs overflow-y-auto flex-1"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">SKU Code</label>
                  <input name="sku" defaultValue={editingPart?.sku || `SKU-PART-${Math.floor(100 + Math.random()*900)}`} className="w-full font-mono font-bold border border-slate-300 rounded-xl px-3 py-2 outline-none" required />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Part Number</label>
                  <input name="partNumber" defaultValue={editingPart?.partNumber || ''} className="w-full font-mono border border-slate-300 rounded-xl px-3 py-2 outline-none" required />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">OEM Number</label>
                  <input name="oemNumber" defaultValue={editingPart?.oemNumber || ''} className="w-full font-mono border border-slate-300 rounded-xl px-3 py-2 outline-none" required />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Category</label>
                  <select name="category" defaultValue={editingPart?.category || 'Filters & Fluids'} className="w-full border border-slate-300 rounded-xl px-3 py-2 outline-none bg-white font-medium">
                    <option value="Filters & Fluids">Filters &amp; Fluids</option>
                    <option value="Brakes">Brakes</option>
                    <option value="Transmission">Transmission</option>
                    <option value="Engine">Engine</option>
                    <option value="Suspension & Steering">Suspension &amp; Steering</option>
                    <option value="Electrical">Electrical</option>
                    <option value="Body & Glass">Body &amp; Glass</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Description / Part Name</label>
                <input name="name" defaultValue={editingPart?.name || ''} className="w-full border border-slate-300 rounded-xl px-3 py-2 outline-none font-semibold" required />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Compatible Models (Comma-separated)</label>
                <input name="models" defaultValue={editingPart?.compatibleModels.join(', ') || 'Creta, Seltos, Venue'} className="w-full border border-slate-300 rounded-xl px-3 py-2 outline-none" required />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block font-semibold text-[#0F172A] mb-1">Bin / Rack Location</label>
                  <input name="rack" defaultValue={editingPart?.rackLocation || 'Bin-A1-01'} className="w-full font-mono border border-[#E2E8F0] rounded-lg px-3 py-2 outline-none" required />
                </div>
                <div>
                  <label className="block font-semibold text-[#0F172A] mb-1">FMS Class</label>
                  <select name="fms" defaultValue={editingPart?.fmsClass || 'Fast'} className="w-full border border-[#E2E8F0] rounded-lg px-3 py-2 outline-none bg-[#FFFFFF] font-semibold">
                    <option value="Fast">Fast Moving</option>
                    <option value="Medium">Medium Moving</option>
                    <option value="Slow">Slow Moving</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-[#0F172A] mb-1">ABC Class</label>
                  <select name="abc" defaultValue={editingPart?.abcClass || 'B'} className="w-full border border-[#E2E8F0] rounded-lg px-3 py-2 outline-none bg-[#FFFFFF] font-semibold">
                    <option value="A">Class A</option>
                    <option value="B">Class B</option>
                    <option value="C">Class C</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-semibold text-[#0F172A] mb-1">Purchase Cost (NPR, excl. VAT)</label>
                  <input name="cost" type="number" defaultValue={editingPart?.costPrice || 1000} className="w-full font-mono font-bold border border-[#E2E8F0] rounded-lg px-3 py-2 outline-none" required />
                </div>
                <div>
                  <label className="block font-semibold text-[#0F172A] mb-1">Selling Price (NPR, excl. VAT)</label>
                  <input name="selling" type="number" defaultValue={editingPart?.sellingPrice || 1500} className="w-full font-mono font-bold border border-[#E2E8F0] rounded-lg px-3 py-2 outline-none" required />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div>
                  <label className="block font-semibold text-[#0F172A] mb-1">Initial Stock</label>
                  <input name="stock" type="number" defaultValue={editingPart?.currentStock || 10} className="w-full font-mono border border-[#E2E8F0] rounded-lg px-3 py-2 outline-none" required />
                </div>
                <div>
                  <label className="block font-semibold text-[#0F172A] mb-1">Min Reorder</label>
                  <input name="minLevel" type="number" defaultValue={editingPart?.minReorderLevel || 5} className="w-full font-mono border border-[#E2E8F0] rounded-lg px-3 py-2 outline-none" required />
                </div>
                <div>
                  <label className="block font-semibold text-[#0F172A] mb-1">Max Level</label>
                  <input name="maxLevel" type="number" defaultValue={editingPart?.maxStockLevel || 50} className="w-full font-mono border border-[#E2E8F0] rounded-lg px-3 py-2 outline-none" required />
                </div>
                <div>
                  <label className="block font-semibold text-[#0F172A] mb-1">Unit</label>
                  <select name="unit" defaultValue={editingPart?.unit || 'pcs'} className="w-full border border-[#E2E8F0] rounded-lg px-3 py-2 outline-none bg-[#FFFFFF]">
                    <option value="pcs">pcs</option>
                    <option value="sets">sets</option>
                    <option value="liters">liters</option>
                    <option value="bottles">bottles</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                <div>
                  <label className="block font-semibold text-[#0F172A] mb-1">Nepal HSN / HS Code</label>
                  <input name="hsn" defaultValue={editingPart?.hsnSacCode || '87083000'} className="w-full font-mono border border-[#E2E8F0] rounded-lg px-3 py-2 outline-none" required />
                </div>
                <div>
                  <label className="block font-semibold text-[#0F172A] mb-1">Barcode / EAN</label>
                  <input
                    name="barcode"
                    defaultValue={editingPart?.barcode || scannedBarcodePrefill || ''}
                    placeholder="890..."
                    className={`w-full font-mono border rounded-lg px-3 py-2 outline-none ${
                      !editingPart && scannedBarcodePrefill
                        ? 'border-emerald-400 bg-emerald-50/50 font-bold text-emerald-900'
                        : 'border-[#E2E8F0]'
                    }`}
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#0F172A] mb-1">Preferred Supplier</label>
                  <input
                    name="vendor"
                    value={modalPreferredVendor}
                    onChange={(e) => setModalPreferredVendor(e.target.value)}
                    placeholder="Select from table below"
                    className="w-full border border-[#E2E8F0] rounded-lg px-3 py-2 outline-none font-semibold text-[#2450e6]"
                    required
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#0F172A] mb-1">Lead Time (Days)</label>
                  <input
                    type="number"
                    min={0}
                    value={modalLeadTimeDays}
                    onChange={(e) => setModalLeadTimeDays(parseInt(e.target.value, 10) || 0)}
                    className="w-full font-mono border border-[#E2E8F0] rounded-lg px-3 py-2 outline-none"
                  />
                </div>
              </div>

              {/* Embedded Supplier Information Table (Add New & Edit Existing Supplier Details) */}
              <div className="pt-1">
                <SupplierDirectoryTable
                  compact
                  suppliers={suppliers}
                  onChangeSuppliers={handleChangeSuppliers}
                  selectedSupplierName={modalPreferredVendor}
                  onSelectSupplier={(sup) => {
                    setModalPreferredVendor(sup.name);
                    setModalLeadTimeDays(sup.leadTimeDays);
                  }}
                  onNotify={notify}
                />
              </div>

              <div className="pt-4 mt-4 border-t border-[#ECEEF2] flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setIsAddPartModalOpen(false);
                    setScannedBarcodePrefill('');
                  }}
                  className="h-9 px-4 border border-[#E5E7EB] bg-white rounded-xl font-semibold text-[#374151] hover:bg-[#F8F9FB] transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="h-9 px-5 bg-[#2450e6] hover:bg-[#1d42c4] text-white rounded-xl font-semibold shadow-xs transition cursor-pointer"
                >
                  Save Master SKU
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: NEW OTC SPARES SALES ORDER & DISPATCH */}
      <OtcOrderModal
        isOpen={isNewOrderModal}
        onClose={() => setIsNewOrderModal(false)}
        parts={parts}
        customers={customers}
        existingOrderNumbers={salesOrders.map((o) => o.orderNumber)}
        onCreateSalesOrder={onCreateSalesOrder}
        onNotify={notify}
        isIrdMode={isIrdMode}
      />

      {/* MODAL: PROCESS SALES RETURN & CREDIT NOTE */}
      <SalesReturnModal
        isOpen={isNewReturnModal}
        onClose={() => setIsNewReturnModal(false)}
        parts={parts}
        customers={customers}
        salesOrders={salesOrders}
        invoices={isIrdMode ? invoices : []}
        onCreateSalesReturn={onCreateSalesReturn}
        onNotify={notify}
        isIrdMode={isIrdMode}
      />

      {/* MODAL: PRINT / VIEW DOCUMENT SLIP */}
      <InventoryDocSlipModal
        isOpen={Boolean(viewQuotation || viewSalesOrder || viewSalesReturn)}
        onClose={() => {
          setViewQuotation(null);
          setViewSalesOrder(null);
          setViewSalesReturn(null);
        }}
        quotation={viewQuotation}
        salesOrder={viewSalesOrder}
        salesReturn={viewSalesReturn}
        profile={profile}
        isIrdMode={isIrdMode}
      />

      {/* MODAL: CREATE / EDIT / RECEIVE PURCHASE ORDER */}
      <PurchaseOrderModal
        isOpen={isPOModalOpen}
        onClose={() => {
          setIsPOModalOpen(false);
          setSelectedPO(null);
        }}
        parts={parts}
        existingPO={selectedPO}
        profile={profile}
        onSavePO={handleSavePO}
        onReceivePO={handleReceivePO}
        onPrintPO={handlePrintPOModal}
        isIrdMode={isIrdMode}
      />

      {/* MODAL: PRINT STANDARD A4 PURCHASE ORDER */}
      <PrintPurchaseOrderModal
        isOpen={isPrintPOOpen}
        onClose={() => {
          setIsPrintPOOpen(false);
          setPrintPO(null);
        }}
        purchaseOrder={printPO}
        profile={profile}
      />
    </div>
  );
};
