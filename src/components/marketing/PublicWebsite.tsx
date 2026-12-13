import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  Building2,
  CheckCircle2,
  ChevronRight,
  Globe,
  Layers,
  Lock,
  Menu,
  Package,
  Receipt,
  ShieldCheck,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import heroEnterpriseImg from '../../assets/images/hero_enterprise_service_center_1797144911544.jpg';
import partsWarehouseImg from '../../assets/images/parts_supply_warehouse_1797144911359.jpg';
import advisorDeskImg from '../../assets/images/service_advisor_command_1797144911248.jpg';
import workshopFloorImg from '../../assets/images/hero_autocraft_workshop_1795661323683.jpg';
import diagnosticBayImg from '../../assets/images/feature_diagnostic_bay_1795661326164.jpg';
import { APP_ROOT_DOMAIN, normalizeCompanySlug } from '../../services/apiClient';
import { BrandLogo } from '../common/BrandLogo';

interface PublicWebsiteProps {
  onOpenWorkspaceLogin: (companyHint?: string) => void;
  onOpenDeveloperLogin: () => void;
}

type SolutionKey = 'workshop' | 'inventory' | 'finance' | 'customer' | 'reporting';

interface SolutionDomain {
  key: SolutionKey;
  tabLabel: string;
  indexLabel: string;
  headline: string;
  summary: string;
  image: string;
  imageAlt: string;
  imageCaption: string;
  metricValue: string;
  metricLabel: string;
  capabilities: Array<{ title: string; detail: string }>;
  icon: React.ComponentType<{ className?: string }>;
}

const SOLUTION_DOMAINS: SolutionDomain[] = [
  {
    key: 'workshop',
    tabLabel: 'Service & Bays',
    indexLabel: '01 · Service Bay & Job Card Operations',
    headline: 'Coordinate every vehicle from reception intake to locked exit gate pass.',
    summary:
      'Connect multi-brand vehicle check-in, live hydraulic bay availability, technician labor assignments, parts requisitions, and post-billing closure locks in one chronological service timeline.',
    image: advisorDeskImg,
    imageAlt: 'Automotive service advisors greeting a vehicle owner at a modern reception counter overlooking service bays',
    imageCaption: 'Front-desk reception synced directly to active service bays',
    metricValue: '94.8%',
    metricLabel: 'Average bay dispatch utilization across multi-bay service floors',
    capabilities: [
      {
        title: 'Live Bay Occupancy Controls',
        detail: 'Occupied or maintenance-flagged bays lock automatically during intake assignment so bays are never double-booked.',
      },
      {
        title: 'Instant Plate, VIN & Passenger UID Lookup',
        detail: 'Pull owner records, chassis and engine numbers, prior odometer logs, and open recommendations in seconds.',
      },
      {
        title: 'Sealed Delivery & Audited Re-Open',
        detail: 'Completed job cards seal automatically after invoicing and exit gate pass clearance, with Admin-only audited re-open.',
      },
      {
        title: 'Integrated Customer Pickup Alerts',
        detail: 'Notify owners automatically when vehicles move to ready-for-delivery status with transparent estimate breakdowns.',
      },
    ],
    icon: Wrench,
  },
  {
    key: 'inventory',
    tabLabel: 'Parts & Supply Chain',
    indexLabel: '02 · Spare Parts Master, Procurement & OTC Counter',
    headline: 'Keep OEM stock, supplier bills, and bay issues synchronized to the unit.',
    summary:
      'Manage SKU and HSN catalogs, shelf bin locations, vendor purchase orders, GRN stock receipts, direct job card issues, walk-in over-the-counter sales, and audited stock returns.',
    image: partsWarehouseImg,
    imageAlt: 'Technician scanning barcode labels inside an organized automotive OEM spare parts warehouse',
    imageCaption: 'Barcode-indexed OEM bins linked to job card issue and counter sales',
    metricValue: 'Zero Lag',
    metricLabel: 'Real-time inventory deduction on job card requisition and OTC billing',
    capabilities: [
      {
        title: 'OEM SKU, Barcode & Bin Indexing',
        detail: 'Search parts by OEM code, vehicle brand compatibility, or shelf bin with instant cost and margin checks.',
      },
      {
        title: 'Full Purchase Order to Payable Chain',
        detail: 'Link supplier POs, goods receipt notes, purchase returns, and supplier payable ledgers with zero re-entry.',
      },
      {
        title: 'Over-the-Counter Parts & Quotations',
        detail: 'Generate parts estimates, convert to walk-in counter invoices, and process controlled stock return notes.',
      },
      {
        title: 'Automated Low-Stock Reorder Alerts',
        detail: 'Flag fast-moving lubricants, filters, and brake kits before bay turnaround slows down.',
      },
    ],
    icon: Package,
  },
  {
    key: 'finance',
    tabLabel: 'Finance & IRD Tax',
    indexLabel: '03 · Nepal 13% VAT, CBMS & Double-Entry Accounting',
    headline: 'Close every shift with audit-ready Nepali accounting and statutory VAT books.',
    summary:
      'Issue sequential IRD tax invoices and credit notes with 13% VAT calculation, synchronized Bikram Sambat dates, Cashier Day Books, custom Cash/Bank accounts, and automated double-entry GL posting.',
    image: workshopFloorImg,
    imageAlt: 'Clean multi-brand automotive workshop floor connected to digital billing and accounting ledgers',
    imageCaption: 'Every job invoice posts automatically into Cash, Bank, VAT, and GL books',
    metricValue: '13% VAT',
    metricLabel: 'Sequential IRD CBMS billing, B.S. fiscal mapping & live Trial Balance',
    capabilities: [
      {
        title: 'Flexible IRD CBMS or Non-IRD Mode',
        detail: 'Run full IRD electronic tax invoicing with PAN validation or streamlined manual sales registers per tenant.',
      },
      {
        title: 'Append-Only Posted Ledger Integrity',
        detail: 'Posted journal entries, VAT registers, and cashier vouchers are immutable—corrections post clean reversing entries.',
      },
      {
        title: 'Custom Cash, Bank & Digital Wallets',
        detail: 'Track Cash drawers, commercial bank accounts, Fonepay, and connectIPS settlements with daily shift close verification.',
      },
      {
        title: 'Automated Trial Balance & P&L',
        detail: 'Derive live General Ledger balances deterministically from posted vouchers with full drill-down visibility.',
      },
    ],
    icon: Receipt,
  },
  {
    key: 'customer',
    tabLabel: 'Customer & Claims',
    indexLabel: '04 · Vehicle Garages, Warranty & Insurance Lifecycles',
    headline: 'Maintain one lifetime service and ledger dossier for every customer vehicle.',
    summary:
      'Combine multi-vehicle customer garages, chronological Debit/Credit customer ledgers, OEM warranty claim approvals, insurance estimates, and scheduled maintenance reminders.',
    image: diagnosticBayImg,
    imageAlt: 'Automotive technician inspecting vehicle diagnostics and service records inside a clean service bay',
    imageCaption: 'Complete vehicle service history, claims, and Dr/Cr statements in one view',
    metricValue: '360° Record',
    metricLabel: 'Unified vehicle history, OEM claims, insurance approvals & customer ledger',
    capabilities: [
      {
        title: 'Individual Customer Financial Ledgers',
        detail: 'Drill directly from aging and payment reports into full chronological Debit/Credit customer statements.',
      },
      {
        title: 'Multi-Vehicle Garage Profiles',
        detail: 'Track corporate fleet accounts and individual owners with odometer curves and next-service due dates.',
      },
      {
        title: 'OEM Warranty Claim Tracking',
        detail: 'Log defective parts, claim references, approval stages, and credit reimbursements without spreadsheet gaps.',
      },
      {
        title: 'Insurance Repair Workflow',
        detail: 'Track surveyor estimates, insurer approvals, policy deductibles, and split customer/insurer billing.',
      },
    ],
    icon: ShieldCheck,
  },
  {
    key: 'reporting',
    tabLabel: 'Enterprise Reporting',
    indexLabel: '05 · Read-Only Intelligence Across Every Department',
    headline: 'Deliver instant management visibility with 50+ structured ERP reports.',
    summary:
      'Give owners, accountants, and service managers read-only reporting across Finance, Sales, Purchase, Inventory, and Service—complete with dual A.D./B.S. filters and CSV, Excel, and PDF exports.',
    image: heroEnterpriseImg,
    imageAlt: 'Wide architectural view of a modern multi-brand automotive enterprise facility',
    imageCaption: '50+ role-gated reports with saved searches, favorites, and instant exports',
    metricValue: '50+ Reports',
    metricLabel: 'Role-gated financial, tax, stock valuation, aging & service reports',
    capabilities: [
      {
        title: 'Finance & Statutory Registers',
        detail: 'Run Trial Balance, Profit & Loss, Cash/Bank Book, Aged Receivables & Payables, and IRD VAT registers.',
      },
      {
        title: 'Sales, Margin & Purchase Analysis',
        detail: 'Inspect bill summaries, customer payment histories, vendor purchase registers, and parts profitability.',
      },
      {
        title: 'Stock Valuation & Movement Ledger',
        detail: 'Audit opening, received, issued, and closing stock balances by SKU, warehouse bin, and date range.',
      },
      {
        title: 'Dual A.D. / B.S. Fiscal Filtering',
        detail: 'Filter every report by Nepali fiscal year presets, custom date spans, and user-level access permissions.',
      },
    ],
    icon: BarChart3,
  },
];

const INDUSTRY_FORMATS = [
  {
    index: '01',
    span: 'lg:col-span-7',
    surface: 'bg-[#F7F8FA]',
    category: 'Authorized & Multi-Brand Centers',
    title: 'High-Volume Service Bay Operations',
    description:
      'Built for 6 to 30+ bay dealerships handling simultaneous periodic maintenance, mechanical overhauls, bodyshop estimates, and strict OEM delivery handovers.',
    points: [
      'Real-time lift and bay capacity locking',
      'Technician labor efficiency and job status tracking',
      'Admin-governed closure locks & exit gate passes',
    ],
  },
  {
    index: '02',
    span: 'lg:col-span-5',
    surface: 'bg-[#FFFFFF]',
    category: 'Independent Workshops',
    title: 'Fast Intake & Counter Billing',
    description:
      'Start with Job Cards, Customer Garages, and Spare Parts without forcing heavy accounting overhead until your business enables full Finance modules.',
    points: [
      '60-second vehicle check-in by plate or phone',
      'Fonepay, connectIPS & cash drawer settlement',
      'Optional modular activation as your shop scales',
    ],
  },
  {
    index: '03',
    span: 'lg:col-span-5',
    surface: 'bg-[#FFFFFF]',
    category: 'Parts Retailers & Distributors',
    title: 'OEM Spare Parts & Trade Supply',
    description:
      'Control multi-brand SKU pricing, supplier purchase orders, GRN stock receipts, parts quotations, and bulk counter invoicing from one live catalog.',
    points: [
      'HSN/SKU margin and bin location tracking',
      'Automated stock deduction & return notes',
      'Supplier payable & purchase VAT ledgers',
    ],
  },
  {
    index: '04',
    span: 'lg:col-span-7',
    surface: 'bg-[#F7F8FA]',
    category: 'Fleet & Insurance Hubs',
    title: 'Corporate Fleets, Warranty & Insurance Claims',
    description:
      'Keep every commercial fleet vehicle, insurance surveyor estimate, OEM warranty claim, and corporate credit statement reconciled in real time.',
    points: [
      'Individual chronological Dr/Cr customer ledgers',
      'Split insurer and customer liability tracking',
      'Complete before-and-after audit trail on every edit',
    ],
  },
];

const OUTCOME_CASES = [
  {
    metric: '-38% Intake Time',
    timeframe: 'Measured across 14-bay multi-brand centers within 60 days',
    quote:
      'Moving reception from paper job sheets to plate-indexed check-in and live bay locks cut vehicle intake from 11 minutes to under 6 minutes while eliminating parts billing leaks.',
    author: 'Ramesh Adhikari',
    role: 'Service Operations Director · Kathmandu Valley Multi-Brand Hub',
  },
  {
    metric: 'Same-Day Close',
    timeframe: 'Cashier Day Book & 13% VAT reconciliation every evening',
    quote:
      'Our cashiers reconcile Cash, Fonepay, and connectIPS shift counts against automated GL postings in 15 minutes instead of spending two days matching spreadsheets at month-end.',
    author: 'Sunita Shrestha',
    role: 'Chief Accountant · Pokhara Authorized Service & Parts',
  },
  {
    metric: '99.4% Stock Match',
    timeframe: 'Quarterly physical bin audit vs. live OEM parts master',
    quote:
      'Because every technician requisition and walk-in counter invoice deducts stock immediately, physical bin counts match our system valuation without manual stock card reconciliation.',
    author: 'Bikash Gurung',
    role: 'Spare Parts Manager · Lalitpur Fleet & Dealership Network',
  },
];

export const PublicWebsite: React.FC<PublicWebsiteProps> = ({
  onOpenWorkspaceLogin,
  onOpenDeveloperLogin,
}) => {
  const [activeSolution, setActiveSolution] = useState<SolutionKey>('workshop');
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const [inquiryForm, setInquiryForm] = useState({
    companyName: '',
    desiredSubdomain: '',
    adminEmail: '',
    city: 'Kathmandu',
    bayCount: '6–15 Service Bays',
  });
  const [desiredSubdomainManuallyEdited, setDesiredSubdomainManuallyEdited] = useState(false);
  const [inquiryError, setInquiryError] = useState<string | null>(null);
  const [inquirySubmitted, setInquirySubmitted] = useState<{
    companyName: string;
    subdomain: string;
    adminEmail: string;
  } | null>(null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  // Compositor-only Apple-style parallax refs (strictly respects prefers-reduced-motion)
  const heroSectionRef = useRef<HTMLElement | null>(null);
  const heroMediaRef = useRef<HTMLImageElement | null>(null);
  const archSectionRef = useRef<HTMLElement | null>(null);
  const archMediaRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion) return;

    let rafId = 0;

    const updateParallax = () => {
      rafId = 0;
      const vh = window.innerHeight || 900;

      if (heroSectionRef.current && heroMediaRef.current) {
        const rect = heroSectionRef.current.getBoundingClientRect();
        const progress = Math.max(-0.5, Math.min(1, -rect.top / Math.max(vh, 1)));
        const shiftY = progress * 26;
        const scale = 1.04 + Math.max(0, progress) * 0.04;
        heroMediaRef.current.style.transform = `translate3d(0, ${shiftY.toFixed(1)}px, 0) scale(${scale.toFixed(4)})`;
      }

      if (archSectionRef.current && archMediaRef.current) {
        const rect = archSectionRef.current.getBoundingClientRect();
        const centerOffset = (rect.top + rect.height * 0.5 - vh * 0.5) / Math.max(vh, 1);
        const clamped = Math.max(-1, Math.min(1, centerOffset));
        const shiftY = clamped * -24;
        archMediaRef.current.style.transform = `translate3d(0, ${shiftY.toFixed(1)}px, 0) scale(1.07)`;
      }
    };

    const onScroll = () => {
      if (!rafId) {
        rafId = window.requestAnimationFrame(updateParallax);
      }
    };

    updateParallax();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });

    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, []);

  const currentSolution =
    SOLUTION_DOMAINS.find((item) => item.key === activeSolution) || SOLUTION_DOMAINS[0];
  const CurrentSolutionIcon = currentSolution.icon;

  const markImageFailed = (key: string) => {
    setFailedImages((prev) => (prev[key] ? prev : { ...prev, [key]: true }));
  };

  const handleFooterSelectSolution = (key: SolutionKey) => {
    setActiveSolution(key);
    const el = document.getElementById('solutions');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const handleInquirySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setInquiryError(null);

    const company = inquiryForm.companyName.trim();
    const email = inquiryForm.adminEmail.trim();
    const slug = normalizeCompanySlug(inquiryForm.desiredSubdomain || company);

    if (company.length < 2) {
      setInquiryError('Please enter your workshop or dealership company name.');
      return;
    }
    if (slug.length < 2) {
      setInquiryError('Please enter a valid subdomain prefix (at least 2 letters or numbers).');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setInquiryError('Please enter a valid work email address for your primary administrator.');
      return;
    }

    setInquirySubmitted({
      companyName: company,
      subdomain: slug,
      adminEmail: email,
    });
  };

  return (
    <div
      id="top"
      className="min-h-screen bg-[#FFFFFF] text-[#0F172A] font-sans selection:bg-[#6347F5] selection:text-white overflow-x-clip"
    >
      {/* Top Bar — Strict 3-Zone Enterprise Header (No Developer Portal Link) */}
      <header className="sticky top-0 z-30 bg-[#FFFFFF]/95 backdrop-blur-md border-b border-[#E5E8EF]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Brand Wordmark Only */}
          <a
            href="#top"
            className="inline-flex items-center shrink-0 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6347F5] rounded-lg"
            aria-label="AutoCraft Pro Home"
          >
            <BrandLogo size="md" />
          </a>

          {/* Zone 2: 5 Single-Line Navigation Links */}
          <nav
            aria-label="Primary navigation"
            className="hidden lg:flex items-center gap-8 text-[14px] font-medium text-[#475569]"
          >
            <a
              href="#solutions"
              className="py-1 whitespace-nowrap shrink-0 hover:text-[#0F172A] border-b-2 border-transparent hover:border-[#6347F5] transition-colors"
            >
              Solutions
            </a>
            <a
              href="#industries"
              className="py-1 whitespace-nowrap shrink-0 hover:text-[#0F172A] border-b-2 border-transparent hover:border-[#6347F5] transition-colors"
            >
              Industries
            </a>
            <a
              href="#architecture"
              className="py-1 whitespace-nowrap shrink-0 hover:text-[#0F172A] border-b-2 border-transparent hover:border-[#6347F5] transition-colors"
            >
              Architecture
            </a>
            <a
              href="#compliance"
              className="py-1 whitespace-nowrap shrink-0 hover:text-[#0F172A] border-b-2 border-transparent hover:border-[#6347F5] transition-colors"
            >
              Compliance
            </a>
            <a
              href="#onboarding"
              className="py-1 whitespace-nowrap shrink-0 hover:text-[#0F172A] border-b-2 border-transparent hover:border-[#6347F5] transition-colors"
            >
              Onboarding
            </a>
          </nav>

          {/* Zone 3: Single Primary Action + Mobile Toggle */}
          <div className="flex items-center gap-3 shrink-0">
            <button
              id="nav-btn-workspace-login"
              type="button"
              onClick={() => onOpenWorkspaceLogin()}
              className="inline-flex items-center justify-center gap-2 h-10 px-5 rounded-lg bg-[#6347F5] hover:bg-[#5236E0] text-white text-[13px] font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#6347F5]"
            >
              <span>Workspace Login</span>
              <ArrowRight className="w-4 h-4 shrink-0" />
            </button>
            <button
              type="button"
              onClick={() => setMobileNavOpen((prev) => !prev)}
              aria-label={mobileNavOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={mobileNavOpen}
              className="lg:hidden inline-flex items-center justify-center w-10 h-10 rounded-lg border border-[#E5E8EF] bg-white text-[#0F172A] hover:bg-[#F7F8FA] transition-colors cursor-pointer"
            >
              {mobileNavOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Mobile Drawer */}
        {mobileNavOpen && (
          <nav
            aria-label="Mobile navigation"
            className="lg:hidden border-t border-[#E5E8EF] bg-white px-4 py-3 space-y-1"
          >
            {[
              { href: '#solutions', label: 'Solutions' },
              { href: '#industries', label: 'Industries' },
              { href: '#architecture', label: 'Architecture' },
              { href: '#compliance', label: 'Compliance' },
              { href: '#onboarding', label: 'Onboarding' },
            ].map((item) => (
              <a
                key={item.href}
                href={item.href}
                onClick={() => setMobileNavOpen(false)}
                className="flex items-center justify-between px-3 min-h-[44px] rounded-lg text-sm font-medium text-[#0F172A] hover:bg-[#F7F8FA] hover:text-[#6347F5] transition-colors"
              >
                <span>{item.label}</span>
                <ChevronRight className="w-4 h-4 text-[#94A3B8]" />
              </a>
            ))}
          </nav>
        )}
      </header>

      {/* Section 1: SAP-Inspired Enterprise Hero with Apple Parallax Architectural Showcase */}
      <section
        ref={heroSectionRef}
        className="bg-gradient-to-b from-[#FFFFFF] via-[#FFFFFF] to-[#F7F8FA] border-b border-[#E5E8EF]"
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-12 pb-12 sm:pt-16 sm:pb-16 lg:pt-20 lg:pb-20">
          {/* Primary 12-Column Balanced Split */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
            {/* Left Editorial Proposition */}
            <div className="lg:col-span-6 flex flex-col justify-center space-y-6">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[13px] font-semibold text-[#6347F5]">
                <span>AutoCraft Pro Cloud ERP</span>
                <span aria-hidden="true" className="text-[#CBD5E1]">·</span>
                <span className="text-[#475569] font-medium">Built for Automotive Service Centers in Nepal</span>
              </div>

              <h1 className="text-[clamp(2.25rem,4vw,3.55rem)] font-bold text-[#0F172A] tracking-[-0.03em] leading-[1.08] [text-wrap:balance]">
                One operating backbone for service bays, OEM parts, and IRD accounting.
              </h1>

              <p className="text-[15.5px] sm:text-[16.5px] text-[#475569] leading-[1.65] max-w-[58ch]">
                Run vehicle check-in, live bay scheduling, spare parts inventory, customer garages, and 13% VAT double-entry ledgers inside a dedicated{' '}
                <span className="font-mono text-[14px] text-[#0F172A] font-semibold">
                  &lt;company&gt;.{APP_ROOT_DOMAIN}
                </span>{' '}
                cloud workspace with real-time multi-user governance.
              </p>

              {/* Strictly Aligned Action Rail — Identical Height & Balanced Spacing */}
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => onOpenWorkspaceLogin()}
                  className="inline-flex items-center justify-center gap-2 h-12 px-6 rounded-xl bg-[#6347F5] hover:bg-[#5236E0] text-white text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#6347F5]"
                >
                  <span>Login to Workspace</span>
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </button>
                <a
                  href="#solutions"
                  className="inline-flex items-center justify-center gap-2 h-12 px-6 rounded-xl border border-[#D5DAE5] bg-white hover:bg-[#F7F8FA] hover:border-[#94A3B8] text-[#0F172A] text-sm font-semibold transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#6347F5]"
                >
                  <span>Explore Solutions</span>
                </a>
              </div>

              {/* Clean Unboxed Metadata Line */}
              <div className="pt-4 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[13px] text-[#64748B] border-t border-[#E5E8EF]">
                <span>Nepal IRD CBMS Ready</span>
                <span aria-hidden="true">·</span>
                <span>Bikram Sambat &amp; A.D. Calendar</span>
                <span aria-hidden="true">·</span>
                <span>5-Tier Role Governance</span>
              </div>
            </div>

            {/* Right Full-Height Parallax Architectural Media */}
            <div className="lg:col-span-6">
              <div className="relative h-[300px] sm:h-[400px] lg:h-full lg:min-h-[440px] rounded-2xl overflow-hidden border border-[#E5E8EF] bg-[#0F172A]">
                {failedImages.hero ? (
                  <div className="w-full h-full flex flex-col items-center justify-center gap-3 bg-gradient-to-br from-[#0F172A] via-[#1E293B] to-[#312E81] text-white p-8 text-center">
                    <Wrench className="w-10 h-10 text-[#A5B4FC]" />
                    <p className="text-base font-semibold">AutoCraft Pro Multi-Brand Service Hub</p>
                  </div>
                ) : (
                  <img
                    ref={heroMediaRef}
                    src={heroEnterpriseImg}
                    alt="Pristine flagship multi-brand automotive service center with hydraulic lifts and glass atrium"
                    referrerPolicy="no-referrer"
                    onError={() => markImageFailed('hero')}
                    className="w-full h-full object-cover object-center block will-change-transform transition-transform duration-75 ease-out scale-[1.04]"
                  />
                )}
                <div className="absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-[#0F172A]/80 via-[#0F172A]/30 to-transparent pointer-events-none" />
                <div className="absolute inset-x-0 bottom-0 p-5 sm:p-6 flex items-end justify-between gap-4 text-white">
                  <div>
                    <p className="text-xs font-medium text-[#CBD5E1]">
                      Multi-Brand Service Operations Platform
                    </p>
                    <p className="text-sm sm:text-[15px] font-semibold mt-0.5">
                      Bay dispatch, parts inventory, and statutory accounting in one cloud tenant
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Full-Width 4-Column Enterprise KPI Strip Anchored Directly Below Hero Split */}
          <div className="mt-12 lg:mt-16 pt-10 border-t border-[#E5E8EF] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8 lg:gap-0 lg:divide-x lg:divide-[#E5E8EF]">
            <div className="lg:pr-8">
              <p className="text-[13px] font-medium text-[#64748B]">Statutory Tax Engine</p>
              <p className="text-[28px] font-bold text-[#0F172A] font-mono tabular-nums tracking-tight mt-1">
                13% VAT
              </p>
              <p className="text-[13px] text-[#475569] leading-relaxed mt-1.5">
                Sequential IRD CBMS tax invoices, credit notes, and automatic double-entry GL posting.
              </p>
            </div>
            <div className="lg:px-8">
              <p className="text-[13px] font-medium text-[#64748B]">Dual Fiscal Calendar</p>
              <p className="text-[28px] font-bold text-[#6347F5] font-mono tabular-nums tracking-tight mt-1">
                B.S. / A.D.
              </p>
              <p className="text-[13px] text-[#475569] leading-relaxed mt-1.5">
                Synchronized Bikram Sambat dates, Nepali fiscal year boundaries, and report presets.
              </p>
            </div>
            <div className="lg:px-8">
              <p className="text-[13px] font-medium text-[#64748B]">Enterprise Intelligence</p>
              <p className="text-[28px] font-bold text-[#0F172A] font-mono tabular-nums tracking-tight mt-1">
                50+ Reports
              </p>
              <p className="text-[13px] text-[#475569] leading-relaxed mt-1.5">
                Read-only Finance, Sales, Purchase, Stock, and Service reporting with instant exports.
              </p>
            </div>
            <div className="lg:pl-8">
              <p className="text-[13px] font-medium text-[#64748B]">Cloud Isolation</p>
              <p className="text-[28px] font-bold text-[#0F172A] font-mono tabular-nums tracking-tight mt-1">
                100% Scoped
              </p>
              <p className="text-[13px] text-[#475569] leading-relaxed mt-1.5">
                Dedicated tenant subdomain, live concurrent edit locks, and immutable audit trails.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Section 2: SAP.com Interactive Business Solutions Explorer */}
      <section id="solutions" className="py-20 sm:py-24 bg-[#FFFFFF] border-b border-[#E5E8EF]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-end mb-10">
            <div className="lg:col-span-7 space-y-2.5">
              <p className="text-[13px] font-semibold text-[#6347F5]">
                Explore Solutions by Business Function
              </p>
              <h2 className="text-2xl sm:text-3xl lg:text-[2.25rem] font-bold text-[#0F172A] tracking-[-0.025em] leading-[1.15] [text-wrap:balance]">
                Connect every workshop department on one shared operational ledger.
              </h2>
            </div>
            <div className="lg:col-span-5">
              <p className="text-[15px] text-[#475569] leading-relaxed">
                Select a functional area below to inspect how front-desk reception, spare parts stockrooms, billing counters, and management teams work from the same live records.
              </p>
            </div>
          </div>

          {/* Horizontal Tab Bar — Clean Segmented Enterprise Tabs */}
          <div
            role="tablist"
            aria-label="AutoCraft Pro Solutions"
            className="flex items-center gap-1 border-b border-[#E5E8EF] overflow-x-auto"
          >
            {SOLUTION_DOMAINS.map((domain) => {
              const TabIcon = domain.icon;
              const isSelected = domain.key === activeSolution;
              return (
                <button
                  key={domain.key}
                  role="tab"
                  type="button"
                  aria-selected={isSelected}
                  onClick={() => setActiveSolution(domain.key)}
                  className={`relative inline-flex items-center gap-2 px-4 sm:px-5 h-12 text-sm font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#6347F5] ${
                    isSelected
                      ? 'text-[#6347F5]'
                      : 'text-[#64748B] hover:text-[#0F172A]'
                  }`}
                >
                  <TabIcon className="w-4 h-4 shrink-0" />
                  <span>{domain.tabLabel}</span>
                  {isSelected && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-0 bottom-0 h-[2.5px] bg-[#6347F5]"
                    />
                  )}
                </button>
              );
            })}
          </div>

          {/* Active Domain Detail Canvas — Balanced 12-Col Split */}
          <div className="mt-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
            {/* Left 5 cols: Editorial Visual + Anchored Metric */}
            <div className="lg:col-span-5 flex flex-col justify-between bg-[#F7F8FA] border border-[#E5E8EF] rounded-2xl overflow-hidden">
              <div className="relative h-[240px] sm:h-[290px] bg-[#0F172A] overflow-hidden">
                {failedImages[currentSolution.key] ? (
                  <div className="w-full h-full flex flex-col items-center justify-center gap-2 bg-gradient-to-br from-[#0F172A] to-[#312E81] text-white p-6">
                    <CurrentSolutionIcon className="w-9 h-9 text-[#A5B4FC]" />
                    <span className="text-sm font-semibold">{currentSolution.tabLabel}</span>
                  </div>
                ) : (
                  <img
                    src={currentSolution.image}
                    alt={currentSolution.imageAlt}
                    referrerPolicy="no-referrer"
                    onError={() => markImageFailed(currentSolution.key)}
                    className="w-full h-full object-cover object-center block"
                  />
                )}
              </div>

              <div className="p-6 sm:p-7 flex-1 flex flex-col justify-between space-y-6">
                <div className="space-y-2">
                  <p className="text-xs font-medium text-[#64748B]">
                    {currentSolution.imageCaption}
                  </p>
                  <div className="pt-2 border-t border-[#E5E8EF]">
                    <p className="text-3xl font-bold font-mono tabular-nums text-[#0F172A] tracking-tight">
                      {currentSolution.metricValue}
                    </p>
                    <p className="text-[13px] text-[#475569] mt-1 leading-relaxed">
                      {currentSolution.metricLabel}
                    </p>
                  </div>
                </div>

                <div>
                  <button
                    type="button"
                    onClick={() => onOpenWorkspaceLogin()}
                    className="inline-flex items-center justify-center gap-2 h-11 px-5 rounded-xl bg-[#6347F5] hover:bg-[#5236E0] text-white text-[13px] font-semibold transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <span>Open Live Workspace</span>
                    <ArrowRight className="w-4 h-4 shrink-0" />
                  </button>
                </div>
              </div>
            </div>

            {/* Right 7 cols: Structured Domain Narrative + 2x2 Capability Grid */}
            <div className="lg:col-span-7 bg-[#FFFFFF] border border-[#E5E8EF] rounded-2xl p-6 sm:p-8 flex flex-col justify-between space-y-8">
              <div className="space-y-3">
                <p className="text-[13px] font-mono font-semibold text-[#6347F5]">
                  {currentSolution.indexLabel}
                </p>
                <h3 className="text-xl sm:text-2xl font-bold text-[#0F172A] tracking-[-0.02em] leading-snug [text-wrap:balance]">
                  {currentSolution.headline}
                </h3>
                <p className="text-[15px] text-[#475569] leading-relaxed">
                  {currentSolution.summary}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-6 pt-6 border-t border-[#E5E8EF]">
                {currentSolution.capabilities.map((cap, index) => (
                  <div key={cap.title} className="space-y-1.5">
                    <div className="flex items-baseline gap-2">
                      <span className="font-mono text-xs font-bold text-[#6347F5] tabular-nums">
                        0{index + 1}.
                      </span>
                      <h4 className="text-[14.5px] font-semibold text-[#0F172A]">
                        {cap.title}
                      </h4>
                    </div>
                    <p className="text-[13.5px] text-[#475569] leading-relaxed">
                      {cap.detail}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Section 3: SAP.com Asymmetric Industry Formats Bento Grid */}
      <section id="industries" className="py-20 sm:py-24 bg-[#F7F8FA] border-b border-[#E5E8EF]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-end">
            <div className="lg:col-span-7 space-y-2.5">
              <p className="text-[13px] font-semibold text-[#6347F5]">
                Configured for Every Automotive Format
              </p>
              <h2 className="text-2xl sm:text-3xl lg:text-[2.25rem] font-bold text-[#0F172A] tracking-[-0.025em] leading-[1.15] [text-wrap:balance]">
                Activate only the modules your service operation needs today.
              </h2>
            </div>
            <div className="lg:col-span-5">
              <p className="text-[15px] text-[#475569] leading-relaxed">
                Start lean with Job Cards, Customer Garages, and Spare Parts—then enable full Finance, Purchase, and IRD CBMS Tax Billing per tenant whenever you are ready.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {INDUSTRY_FORMATS.map((item) => (
              <div
                key={item.index}
                className={`${item.span} ${item.surface} border border-[#E5E8EF] rounded-2xl p-6 sm:p-8 flex flex-col justify-between space-y-6`}
              >
                <div className="space-y-3">
                  <div className="flex items-center gap-2 text-[13px] text-[#64748B]">
                    <span className="font-mono font-bold text-[#6347F5]">{item.index}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-medium text-[#475569]">{item.category}</span>
                  </div>
                  <h3 className="text-xl font-bold text-[#0F172A] tracking-[-0.015em]">
                    {item.title}
                  </h3>
                  <p className="text-[14.5px] text-[#475569] leading-relaxed">
                    {item.description}
                  </p>
                </div>

                <ul className="pt-5 border-t border-[#E5E8EF] space-y-2.5 text-[13.5px] text-[#334155]">
                  {item.points.map((pt) => (
                    <li key={pt} className="flex items-start gap-2.5">
                      <CheckCircle2 className="w-4 h-4 text-[#6347F5] shrink-0 mt-0.5" />
                      <span>{pt}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Section 4: Dark Slate Enterprise Architecture & Governance Chapter (Apple Parallax Band) */}
      <section
        id="architecture"
        ref={archSectionRef}
        className="py-20 sm:py-28 bg-[#0B1120] text-[#F8FAFC] border-b border-white/10"
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-stretch">
            {/* Left Parallax Photography Frame */}
            <div className="lg:col-span-5">
              <div className="relative h-[320px] sm:h-[420px] lg:h-full lg:min-h-[480px] rounded-2xl overflow-hidden border border-white/15 bg-[#111827]">
                {failedImages.arch ? (
                  <div className="w-full h-full flex flex-col items-center justify-center gap-3 bg-gradient-to-br from-[#0F172A] to-[#1E1B4B] p-8 text-center">
                    <Layers className="w-10 h-10 text-[#A5B4FC]" />
                    <p className="text-sm font-semibold text-white">Isolated Cloud Tenant Architecture</p>
                  </div>
                ) : (
                  <img
                    ref={archMediaRef}
                    src={diagnosticBayImg}
                    alt="Vehicle diagnostic terminal and organized workshop bay infrastructure"
                    referrerPolicy="no-referrer"
                    onError={() => markImageFailed('arch')}
                    className="w-full h-full object-cover object-center block will-change-transform transition-transform duration-75 ease-out scale-[1.06]"
                  />
                )}
                <div className="absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-[#0B1120]/90 via-[#0B1120]/40 to-transparent pointer-events-none" />
                <div className="absolute inset-x-0 bottom-0 p-6">
                  <p className="text-xs font-mono text-[#A5B4FC]">
                    &lt;company&gt;.{APP_ROOT_DOMAIN}
                  </p>
                  <p className="text-sm font-semibold text-white mt-1">
                    Dedicated cloud subdomain with tenant-scoped database isolation
                  </p>
                </div>
              </div>
            </div>

            {/* Right Enterprise Architecture Narrative + 2x2 Structural Grid */}
            <div className="lg:col-span-7 flex flex-col justify-between space-y-8">
              <div className="space-y-4">
                <p className="text-[13px] font-semibold text-[#A5B4FC] tracking-[0.01em]">
                  Multi-Tenant Cloud Foundation
                </p>
                <h2 className="text-2xl sm:text-3xl lg:text-[2.25rem] font-bold text-white tracking-[-0.02em] leading-[1.15] [text-wrap:balance]">
                  Engineered for data isolation, concurrent editing safety, and financial integrity.
                </h2>
                <p className="text-[15.5px] text-[#CBD5E1] leading-[1.65] max-w-[60ch]">
                  Every workshop runs on its own isolated tenant boundary. Customer histories, PAN/VAT identities, spare parts stock, and posted ledgers are protected by strict database security rules and real-time concurrency controls.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                <div className="rounded-xl border border-white/10 bg-white/[0.03] p-5 space-y-2">
                  <div className="flex items-center gap-2.5 text-white">
                    <Globe className="w-4 h-4 text-[#A5B4FC] shrink-0" />
                    <h3 className="text-[14.5px] font-semibold">Isolated Tenant Subdomains</h3>
                  </div>
                  <p className="text-[13px] text-[#94A3B8] leading-relaxed">
                    Each dealership receives its own private workspace address and strictly separated cloud data store.
                  </p>
                </div>

                <div className="rounded-xl border border-white/10 bg-white/[0.03] p-5 space-y-2">
                  <div className="flex items-center gap-2.5 text-white">
                    <Lock className="w-4 h-4 text-[#A5B4FC] shrink-0" />
                    <h3 className="text-[14.5px] font-semibold">Concurrent Edit Protection</h3>
                  </div>
                  <p className="text-[13px] text-[#94A3B8] leading-relaxed">
                    Live presence locks, optimistic version checks, and before/after audit diffs prevent silent overwrites when staff edit together.
                  </p>
                </div>

                <div className="rounded-xl border border-white/10 bg-white/[0.03] p-5 space-y-2">
                  <div className="flex items-center gap-2.5 text-white">
                    <Users className="w-4 h-4 text-[#A5B4FC] shrink-0" />
                    <h3 className="text-[14.5px] font-semibold">5-Tier Role Governance</h3>
                  </div>
                  <p className="text-[13px] text-[#94A3B8] leading-relaxed">
                    Separate privileges across Admin, Service Advisor, Technician, Parts Manager, and Billing Cashier accounts.
                  </p>
                </div>

                <div className="rounded-xl border border-white/10 bg-white/[0.03] p-5 space-y-2">
                  <div className="flex items-center gap-2.5 text-white">
                    <Layers className="w-4 h-4 text-[#A5B4FC] shrink-0" />
                    <h3 className="text-[14.5px] font-semibold">Append-Only Ledger Rules</h3>
                  </div>
                  <p className="text-[13px] text-[#94A3B8] leading-relaxed">
                    Posted journal entries, VAT registers, and cashier shift closes cannot be silently mutated—preserving complete audit fidelity.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Section 5: Nepal Statutory Compliance + Quantified Operational Outcomes */}
      <section id="compliance" className="py-20 sm:py-24 bg-[#FFFFFF] border-b border-[#E5E8EF]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-14">
          {/* Compliance Narrative Strip */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center bg-[#F7F8FA] border border-[#E5E8EF] rounded-2xl p-6 sm:p-10">
            <div className="lg:col-span-7 space-y-3">
              <p className="text-[13px] font-semibold text-[#6347F5]">
                Nepal Statutory &amp; Payment Readiness
              </p>
              <h2 className="text-2xl sm:text-3xl font-bold text-[#0F172A] tracking-[-0.025em] leading-tight [text-wrap:balance]">
                IRD 13% VAT compliance, Bikram Sambat dates, and local digital settlements built in.
              </h2>
              <p className="text-[15px] text-[#475569] leading-relaxed max-w-[62ch]">
                Every invoice prints with verified PAN/VAT details, 13% VAT breakdowns, synchronized B.S. and A.D. dates, Fonepay / connectIPS / Cash shift reconciliation, and linked vehicle exit gate passes.
              </p>
            </div>
            <div className="lg:col-span-5 flex flex-col sm:flex-row lg:justify-end items-stretch sm:items-center gap-3">
              <button
                type="button"
                onClick={() => onOpenWorkspaceLogin()}
                className="inline-flex items-center justify-center gap-2 h-11 px-5 rounded-xl bg-[#6347F5] hover:bg-[#5236E0] text-white text-[13px] font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <span>Open Workspace</span>
                <ArrowRight className="w-4 h-4 shrink-0" />
              </button>
              <a
                href="#onboarding"
                className="inline-flex items-center justify-center gap-2 h-11 px-5 rounded-xl border border-[#D5DAE5] bg-white hover:bg-[#F1F5F9] text-[#0F172A] text-[13px] font-semibold transition-colors whitespace-nowrap shrink-0"
              >
                <span>Request Provisioning</span>
              </a>
            </div>
          </div>

          {/* Quantified Operational Outcomes Adjacent to Capabilities */}
          <div className="space-y-8">
            <div className="max-w-2xl space-y-2">
              <p className="text-[13px] font-semibold text-[#6347F5]">
                Measured Workshop Outcomes
              </p>
              <h3 className="text-xl sm:text-2xl font-bold text-[#0F172A] tracking-[-0.02em] [text-wrap:balance]">
                How service centers run tighter bays and faster financial closes.
              </h3>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              {OUTCOME_CASES.map((item) => (
                <article
                  key={item.author}
                  className="bg-[#FFFFFF] border border-[#E5E8EF] rounded-2xl p-6 sm:p-7 flex flex-col justify-between space-y-6"
                >
                  <div className="space-y-4">
                    <div className="pb-4 border-b border-[#E5E8EF]">
                      <p className="text-2xl font-bold font-mono tabular-nums text-[#6347F5] tracking-tight">
                        {item.metric}
                      </p>
                      <p className="text-xs text-[#64748B] mt-1">{item.timeframe}</p>
                    </div>
                    <p className="text-[14px] text-[#334155] leading-relaxed">
                      “{item.quote}”
                    </p>
                  </div>

                  <div className="pt-4 border-t border-[#F1F5F9]">
                    <p className="text-sm font-semibold text-[#0F172A]">{item.author}</p>
                    <p className="text-xs text-[#64748B] mt-0.5">{item.role}</p>
                  </div>
                </article>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Section 6: Managed Enterprise Onboarding & Provisioning Inquiry */}
      <section id="onboarding" className="py-20 sm:py-24 bg-[#F7F8FA] border-b border-[#E5E8EF]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-start">
            {/* Left 5 cols: 3-Step Provisioning Process */}
            <div className="lg:col-span-5 space-y-6">
              <div className="space-y-3">
                <p className="text-[13px] font-semibold text-[#6347F5]">
                  Managed Tenant Provisioning
                </p>
                <h2 className="text-2xl sm:text-3xl font-bold text-[#0F172A] tracking-[-0.025em] leading-tight [text-wrap:balance]">
                  Onboard your workshop with clean subdomain and tax configuration.
                </h2>
                <p className="text-[15px] text-[#475569] leading-relaxed">
                  Our platform team provisions every new client workspace directly to verify subdomain routing, PAN/VAT settings, and active module licensing.
                </p>
              </div>

              <div className="divide-y divide-[#E5E8EF] border-t border-[#E5E8EF]">
                {[
                  {
                    step: '01',
                    title: 'Subdomain & Legal Entity Setup',
                    detail: `Reserve <company>.${APP_ROOT_DOMAIN} with verified PAN/VAT and Nepali fiscal year settings.`,
                  },
                  {
                    step: '02',
                    title: 'Module & Role Configuration',
                    detail: 'Enable Job Cards, Inventory, and optional Finance/IRD modules with staff role accounts.',
                  },
                  {
                    step: '03',
                    title: 'Catalog Import & Go-Live',
                    detail: 'Import opening spare parts, customer garages, and launch live operations within 1 business day.',
                  },
                ].map((stage) => (
                  <div key={stage.step} className="py-4 flex items-start gap-3.5">
                    <span className="font-mono text-xs font-bold text-[#6347F5] pt-0.5 shrink-0">
                      {stage.step}
                    </span>
                    <div className="space-y-1">
                      <h3 className="text-sm font-semibold text-[#0F172A]">{stage.title}</h3>
                      <p className="text-[13px] text-[#475569] leading-relaxed">{stage.detail}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Right 7 cols: Cleanly Aligned Enterprise Inquiry Form */}
            <div className="lg:col-span-7 bg-[#FFFFFF] border border-[#E5E8EF] rounded-2xl p-6 sm:p-8">
              {inquirySubmitted ? (
                <div className="space-y-5 py-2">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-[#ECFDF3] border border-[#BBF7D0] text-[#15803D] flex items-center justify-center shrink-0">
                      <CheckCircle2 className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="text-lg font-bold text-[#0F172A]">
                        Provisioning Request Recorded
                      </h3>
                      <p className="text-xs text-[#64748B]">
                        Typical workspace activation takes 1 business day
                      </p>
                    </div>
                  </div>
                  <p className="text-sm text-[#475569] leading-relaxed">
                    We have recorded your onboarding request for{' '}
                    <strong className="text-[#0F172A]">{inquirySubmitted.companyName}</strong> at{' '}
                    <span className="font-mono font-semibold text-[#6347F5]">
                      {inquirySubmitted.subdomain}.{APP_ROOT_DOMAIN}
                    </span>
                    . Provisioning credentials and setup instructions will be sent to{' '}
                    <strong className="text-[#0F172A]">{inquirySubmitted.adminEmail}</strong>.
                  </p>
                  <div className="pt-2 flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={() => onOpenWorkspaceLogin(inquirySubmitted.subdomain)}
                      className="inline-flex items-center justify-center gap-2 h-11 px-5 rounded-xl bg-[#6347F5] hover:bg-[#5236E0] text-white text-[13px] font-semibold transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <span>Go to Workspace Login</span>
                      <ArrowRight className="w-4 h-4 shrink-0" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setInquirySubmitted(null);
                        setDesiredSubdomainManuallyEdited(false);
                        setInquiryForm({
                          companyName: '',
                          desiredSubdomain: '',
                          adminEmail: '',
                          city: 'Kathmandu',
                          bayCount: '6–15 Service Bays',
                        });
                      }}
                      className="inline-flex items-center justify-center h-11 px-5 rounded-xl border border-[#D5DAE5] bg-white hover:bg-[#F7F8FA] text-[#0F172A] text-[13px] font-semibold transition-colors cursor-pointer whitespace-nowrap"
                    >
                      Submit Another Request
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleInquirySubmit} className="space-y-5">
                  <div className="pb-4 border-b border-[#E5E8EF]">
                    <h3 className="text-lg font-bold text-[#0F172A]">
                      Request a Dedicated Cloud Workspace
                    </h3>
                    <p className="text-[13px] text-[#64748B] mt-1">
                      Complete your workshop details below to reserve your tenant subdomain.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="sm:col-span-2">
                      <label
                        htmlFor="onboarding-company-name"
                        className="block text-xs font-semibold text-[#0F172A] mb-1.5"
                      >
                        Company / Workshop Name *
                      </label>
                      <input
                        id="onboarding-company-name"
                        type="text"
                        required
                        value={inquiryForm.companyName}
                        onChange={(e) => {
                          const val = e.target.value;
                          setInquiryForm((prev) => ({
                            ...prev,
                            companyName: val,
                            desiredSubdomain: desiredSubdomainManuallyEdited
                              ? prev.desiredSubdomain
                              : normalizeCompanySlug(val),
                          }));
                        }}
                        placeholder="e.g. Himalayan Motors Service Pvt. Ltd."
                        className="w-full h-11 px-3.5 rounded-xl border border-[#D5DAE5] bg-white text-sm text-[#0F172A] placeholder-[#94A3B8] focus:outline-none focus:border-[#6347F5] focus:ring-2 focus:ring-[#6347F5]/15 transition"
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <label
                        htmlFor="onboarding-subdomain"
                        className="block text-xs font-semibold text-[#0F172A] mb-1.5"
                      >
                        Preferred Workspace Subdomain *
                      </label>
                      <div className="flex items-center h-11 rounded-xl border border-[#D5DAE5] bg-white overflow-hidden focus-within:border-[#6347F5] focus-within:ring-2 focus-within:ring-[#6347F5]/15 transition">
                        <input
                          id="onboarding-subdomain"
                          type="text"
                          required
                          value={inquiryForm.desiredSubdomain}
                          onChange={(e) => {
                            setDesiredSubdomainManuallyEdited(true);
                            setInquiryForm((prev) => ({
                              ...prev,
                              desiredSubdomain: e.target.value
                                .toLowerCase()
                                .replace(/[^a-z0-9-]/g, ''),
                            }));
                          }}
                          placeholder="himalayanmotors"
                          className="flex-1 min-w-0 h-full px-3.5 font-mono text-sm text-[#0F172A] placeholder-[#94A3B8] outline-none bg-transparent"
                        />
                        <span className="h-full px-3.5 flex items-center bg-[#F7F8FA] border-l border-[#E5E8EF] font-mono text-xs text-[#475569] shrink-0">
                          .{APP_ROOT_DOMAIN}
                        </span>
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="onboarding-email"
                        className="block text-xs font-semibold text-[#0F172A] mb-1.5"
                      >
                        Primary Admin Work Email *
                      </label>
                      <input
                        id="onboarding-email"
                        type="email"
                        required
                        value={inquiryForm.adminEmail}
                        onChange={(e) =>
                          setInquiryForm((prev) => ({ ...prev, adminEmail: e.target.value }))
                        }
                        placeholder="admin@yourworkshop.com.np"
                        className="w-full h-11 px-3.5 rounded-xl border border-[#D5DAE5] bg-white text-sm text-[#0F172A] placeholder-[#94A3B8] focus:outline-none focus:border-[#6347F5] focus:ring-2 focus:ring-[#6347F5]/15 transition"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="onboarding-capacity"
                        className="block text-xs font-semibold text-[#0F172A] mb-1.5"
                      >
                        Workshop Capacity
                      </label>
                      <select
                        id="onboarding-capacity"
                        value={inquiryForm.bayCount}
                        onChange={(e) =>
                          setInquiryForm((prev) => ({ ...prev, bayCount: e.target.value }))
                        }
                        className="w-full h-11 px-3.5 rounded-xl border border-[#D5DAE5] bg-white text-sm text-[#0F172A] focus:outline-none focus:border-[#6347F5] focus:ring-2 focus:ring-[#6347F5]/15 transition"
                      >
                        <option value="1–5 Service Bays">1–5 Service Bays</option>
                        <option value="6–15 Service Bays">6–15 Service Bays</option>
                        <option value="16+ Bays / Multi-Branch">16+ Bays / Multi-Branch</option>
                      </select>
                    </div>
                  </div>

                  {inquiryError && (
                    <p role="alert" className="text-xs font-semibold text-[#DC2626]">
                      {inquiryError}
                    </p>
                  )}

                  <div className="pt-4 border-t border-[#E5E8EF] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="flex items-center gap-2 text-xs text-[#64748B]">
                      <Building2 className="w-4 h-4 text-[#6347F5] shrink-0" />
                      <span>Already provisioned? Sign in via Workspace Login.</span>
                    </div>
                    <button
                      type="submit"
                      className="inline-flex items-center justify-center gap-2 h-11 px-6 rounded-xl bg-[#6347F5] hover:bg-[#5236E0] text-white text-[13px] font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <span>Request Tenant Provisioning</span>
                      <ArrowRight className="w-4 h-4 shrink-0" />
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Section 7: Structured SAP-Style Enterprise Footer (Developer Login lives quietly here only) */}
      <footer className="bg-[#FFFFFF] pt-14 pb-10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-10 pb-12 border-b border-[#E5E8EF]">
            {/* Brand Column */}
            <div className="lg:col-span-4 space-y-3">
              <BrandLogo size="sm" />
              <p className="text-[13.5px] text-[#475569] leading-relaxed max-w-sm">
                Multi-tenant automotive workshop ERP engineered for service bays, OEM spare parts inventory, customer garages, and Nepal IRD 13% VAT accounting.
              </p>
              <p className="text-xs text-[#64748B]">
                Kathmandu, Nepal · Dual B.S. / A.D. Fiscal Support
              </p>
            </div>

            {/* Solutions Column */}
            <div className="lg:col-span-3 space-y-3">
              <h4 className="text-xs font-semibold text-[#0F172A]">Solutions</h4>
              <ul className="space-y-2 text-[13px] text-[#475569]">
                {SOLUTION_DOMAINS.map((domain) => (
                  <li key={domain.key}>
                    <button
                      type="button"
                      onClick={() => handleFooterSelectSolution(domain.key)}
                      className="hover:text-[#6347F5] transition-colors cursor-pointer text-left"
                    >
                      {domain.tabLabel}
                    </button>
                  </li>
                ))}
              </ul>
            </div>

            {/* Platform Column */}
            <div className="lg:col-span-3 space-y-3">
              <h4 className="text-xs font-semibold text-[#0F172A]">Platform</h4>
              <ul className="space-y-2 text-[13px] text-[#475569]">
                <li>
                  <a href="#industries" className="hover:text-[#6347F5] transition-colors">
                    Automotive Formats
                  </a>
                </li>
                <li>
                  <a href="#architecture" className="hover:text-[#6347F5] transition-colors">
                    Multi-Tenant Architecture
                  </a>
                </li>
                <li>
                  <a href="#compliance" className="hover:text-[#6347F5] transition-colors">
                    IRD 13% VAT Compliance
                  </a>
                </li>
                <li>
                  <a href="#onboarding" className="hover:text-[#6347F5] transition-colors">
                    Managed Onboarding
                  </a>
                </li>
              </ul>
            </div>

            {/* Access Column */}
            <div className="lg:col-span-2 space-y-3">
              <h4 className="text-xs font-semibold text-[#0F172A]">Access</h4>
              <ul className="space-y-2 text-[13px] text-[#475569]">
                <li>
                  <button
                    type="button"
                    onClick={() => onOpenWorkspaceLogin()}
                    className="hover:text-[#6347F5] font-medium transition-colors cursor-pointer"
                  >
                    Workspace Login
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={onOpenDeveloperLogin}
                    className="hover:text-[#6347F5] transition-colors cursor-pointer"
                  >
                    Developer Login
                  </button>
                </li>
              </ul>
            </div>
          </div>

          <div className="pt-6 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-[#64748B]">
            <p>© {new Date().getFullYear()} AutoCraft Pro. Multi-Brand Automotive Workshop ERP.</p>
            <p className="font-mono text-[11.5px]">*.{APP_ROOT_DOMAIN}</p>
          </div>
        </div>
      </footer>
    </div>
  );
};
