import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  FileSpreadsheet,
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
import advisorDeskImg from '../../assets/images/service_advisor_command_1797144911248.jpg';
import partsWarehouseImg from '../../assets/images/parts_supply_warehouse_1797144911359.jpg';
import heroEnterpriseImg from '../../assets/images/hero_enterprise_service_center_1797144911544.jpg';
import { APP_ROOT_DOMAIN, normalizeCompanySlug } from '../../services/apiClient';
import { BrandLogo } from '../common/BrandLogo';

interface PublicWebsiteProps {
  onOpenWorkspaceLogin: (companyHint?: string) => void;
  onOpenDeveloperLogin: () => void;
}

type FlowPreviewKey = 'invoice' | 'inventory' | 'daybook';

interface FlowPreviewData {
  key: FlowPreviewKey;
  tabLabel: string;
  docTitle: string;
  category: string;
  reference: string;
  summary: string;
  lines: Array<{ label: string; value: string }>;
  footerTag: string;
}

interface ParallaxState {
  scrollProgress: number;
  heroShift: number;
  flowShift: number;
  featuresShift: number;
  workshopsShift: number;
  editionsShift: number;
  enabled: boolean;
}

const INITIAL_PARALLAX: ParallaxState = {
  scrollProgress: 0,
  heroShift: 0,
  flowShift: 0,
  featuresShift: 0,
  workshopsShift: 0,
  editionsShift: 0,
  enabled: false,
};

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/**
 * Computes a normalized signed progress (-1 to +1) representing where an element
 * sits relative to the viewport center: -1 below center, 0 centered, +1 above center.
 */
const getSectionCenterOffset = (el: HTMLElement | null, vh: number): number => {
  if (!el || vh <= 0) return 0;
  const rect = el.getBoundingClientRect();
  const elementCenter = rect.top + rect.height * 0.5;
  const viewportCenter = vh * 0.5;
  const travel = vh * 0.75 + rect.height * 0.35;
  return clamp((viewportCenter - elementCenter) / Math.max(travel, 1), -1, 1);
};

const FLOW_PREVIEWS: FlowPreviewData[] = [
  {
    key: 'invoice',
    tabLabel: 'Job Card → IRD Invoice',
    docTitle: 'Tax Invoice & Exit Gate Pass #INV-82-1094',
    category: 'Finance & 13% VAT',
    reference: 'JC-2082-0418 · Bay 04 · Ba 21 Cha 4820',
    summary:
      'Advisor closed periodic maintenance and front brake assembly. 13% VAT calculated automatically, Fonepay payment reconciled, and job card sealed with exit gate pass.',
    lines: [
      { label: 'Taxable Subtotal', value: 'NPR 43,000.00' },
      { label: 'Nepal IRD VAT (13%)', value: 'NPR 5,590.00' },
      { label: 'Posted Ledger Total', value: 'NPR 48,590.00' },
    ],
    footerTag: 'Auto-posted to Sales, VAT & GL',
  },
  {
    key: 'inventory',
    tabLabel: 'Requisition → Live Stock',
    docTitle: 'OEM Parts Issue & Valuation Update',
    category: 'Inventory & Supply',
    reference: 'REQ-0912 · Bin A12-4 · 6 SKUs',
    summary:
      'Technician parts requisition deducted synthetic oil, OEM brake pads, and cabin filter directly from bin balances while flagging 2 low-stock reorder alerts.',
    lines: [
      { label: 'SKUs Issued to Bay 04', value: '6 Units' },
      { label: 'Stock Variance', value: '0.0%' },
      { label: 'Reorder Queue Triggered', value: '2 Parts' },
    ],
    footerTag: 'Synced with Parts Master & POs',
  },
  {
    key: 'daybook',
    tabLabel: 'Shift → Cashier Day Book',
    docTitle: 'Daily Shift Close & Bank Reconciliation',
    category: 'Accounting & Controls',
    reference: '2082-08-27 B.S. · Shift Counter 01',
    summary:
      'Evening cashier balanced physical cash drawer, Fonepay QR transfers, and connectIPS settlements into an immutable append-only General Ledger voucher.',
    lines: [
      { label: 'Cash + Fonepay + connectIPS', value: 'NPR 2,84,650.00' },
      { label: 'Unreconciled Variance', value: 'NPR 0.00' },
      { label: 'Ledger Integrity', value: 'Append-Only' },
    ],
    footerTag: 'Locked & Auditable in Trial Balance',
  },
];

const CLARITY_PILLARS = [
  {
    number: '01',
    title: 'Service Bays & Job Cards',
    summary:
      'Lock occupied or maintenance bays automatically, look up vehicles by plate or VIN, assign technicians, and seal delivered jobs with gate passes.',
    metric: '94.8% bay dispatch rate',
    icon: Wrench,
  },
  {
    number: '02',
    title: 'OEM Spare Parts & Supply',
    summary:
      'Index parts by OEM SKU, HSN, and bin location. Connect supplier purchase orders, GRN stock receipts, bay requisitions, and walk-in OTC sales.',
    metric: 'Zero-lag bin deduction',
    icon: Package,
  },
  {
    number: '03',
    title: 'Nepal IRD 13% VAT & GL',
    summary:
      'Generate sequential CBMS tax invoices or manual registers with dual B.S./A.D. dates, Cashier Day Books, and append-only Trial Balance & P&L.',
    metric: '13% VAT & B.S. native',
    icon: Receipt,
  },
  {
    number: '04',
    title: '50+ Enterprise Reports',
    summary:
      'Filter read-only Finance, Sales, Purchase, Inventory, and Service reports by Nepali fiscal year and export clean CSV, Excel, or PDF statements.',
    metric: 'Role-gated BI exports',
    icon: BarChart3,
  },
];

const FAQ_ITEMS = [
  {
    question: 'Does every workshop get its own isolated cloud subdomain?',
    answer: `Yes. Every onboarded company is provisioned at <company>.${APP_ROOT_DOMAIN} with strictly isolated tenant data rules, independent PAN/VAT registration, custom staff accounts, and separate financial ledgers.`,
  },
  {
    question: 'Can we start without IRD CBMS tax billing and enable it later?',
    answer:
      'Yes. You can start with the Operations & Service Suite (Job Cards, Customer Garages, Spare Parts, and clean non-IRD manual registers) and activate full IRD 13% VAT CBMS invoicing and Double-Entry GL per tenant at any time.',
  },
  {
    question: 'What happens if two staff members edit the same invoice or job card?',
    answer:
      'AutoCraft Pro includes live edit presence locks, versioned optimistic conflict protection, and before-and-after field audit logs so staff never silently overwrite each other’s changes.',
  },
  {
    question: 'How long does managed tenant onboarding take?',
    answer:
      'Standard workspace provisioning—including subdomain routing, PAN/VAT setup, module licensing, and primary Admin activation—is completed within one business day.',
  },
];

/**
 * Custom crisp blueprint line-art illustration styled in AutoCraft Pro's #2450e6
 * primary royal cobalt palette — depicting a modern vehicle on a 2-post hydraulic lift.
 */
const ServiceBayBlueprintSvg: React.FC = () => (
  <svg
    viewBox="0 0 360 185"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className="w-full h-full"
    aria-hidden="true"
  >
    <defs>
      <pattern id="bayGrid" width="24" height="24" patternUnits="userSpaceOnUse">
        <path d="M 24 0 L 0 0 0 24" fill="none" stroke="#DDE6FA" strokeWidth="0.7" />
      </pattern>
    </defs>
    <rect width="360" height="185" fill="#F8FAFF" />
    <rect width="360" height="185" fill="url(#bayGrid)" />

    {/* Architectural overhead bay trusses & lighting */}
    <line x1="20" y1="24" x2="340" y2="24" stroke="#A5B4FC" strokeWidth="1.2" />
    <rect x="64" y="24" width="62" height="5" rx="2" stroke="#2450e6" strokeWidth="1.1" fill="#EEF2FF" />
    <rect x="234" y="24" width="62" height="5" rx="2" stroke="#2450e6" strokeWidth="1.1" fill="#EEF2FF" />

    {/* Hydraulic 2-post service lift */}
    <rect x="76" y="42" width="12" height="114" rx="2" stroke="#2450e6" strokeWidth="1.4" fill="#FFFFFF" />
    <rect x="272" y="42" width="12" height="114" rx="2" stroke="#2450e6" strokeWidth="1.4" fill="#FFFFFF" />
    <line x1="88" y1="120" x2="272" y2="120" stroke="#2450e6" strokeWidth="1.8" />
    <line x1="106" y1="120" x2="106" y2="128" stroke="#2450e6" strokeWidth="1.5" />
    <line x1="254" y1="120" x2="254" y2="128" stroke="#2450e6" strokeWidth="1.5" />

    {/* Clean architectural sedan silhouette on lift */}
    <path
      d="M104 114 L108 98 C110 92 117 88 128 87 L150 70 C158 64 169 62 186 62 L212 62 C226 62 237 68 246 84 L264 89 C272 91 276 97 276 105 L276 114 Z"
      fill="#FFFFFF"
      stroke="#1734a3"
      strokeWidth="1.5"
      strokeLinejoin="round"
    />
    {/* Car cabin window line */}
    <path
      d="M153 72 L134 86 L239 86 L229 72 C224 68 218 67 209 67 L168 67 C161 67 156 69 153 72 Z"
      fill="#EEF2FF"
      stroke="#3b67f0"
      strokeWidth="1.2"
    />
    <line x1="186" y1="67" x2="186" y2="86" stroke="#3b67f0" strokeWidth="1.1" />
    {/* Wheels */}
    <circle cx="136" cy="114" r="13" fill="#FFFFFF" stroke="#1734a3" strokeWidth="1.5" />
    <circle cx="136" cy="114" r="6" fill="#EEF2FF" stroke="#2450e6" strokeWidth="1.1" />
    <circle cx="242" cy="114" r="13" fill="#FFFFFF" stroke="#1734a3" strokeWidth="1.5" />
    <circle cx="242" cy="114" r="6" fill="#EEF2FF" stroke="#2450e6" strokeWidth="1.1" />

    {/* Diagnostic workstation cart on left */}
    <rect x="26" y="102" width="32" height="54" rx="3" fill="#FFFFFF" stroke="#6384f5" strokeWidth="1.2" />
    <rect x="31" y="108" width="22" height="14" rx="1.5" fill="#EEF2FF" stroke="#2450e6" strokeWidth="1" />
    <line x1="31" y1="130" x2="53" y2="130" stroke="#A5B4FC" strokeWidth="1.2" />
    <line x1="31" y1="139" x2="53" y2="139" stroke="#A5B4FC" strokeWidth="1.2" />

    {/* Parts shelving rack on right */}
    <rect x="302" y="88" width="34" height="68" rx="3" fill="#FFFFFF" stroke="#6384f5" strokeWidth="1.2" />
    <line x1="302" y1="106" x2="336" y2="106" stroke="#A5B4FC" strokeWidth="1.1" />
    <line x1="302" y1="124" x2="336" y2="124" stroke="#A5B4FC" strokeWidth="1.1" />
    <line x1="302" y1="142" x2="336" y2="142" stroke="#A5B4FC" strokeWidth="1.1" />
    <rect x="308" y="93" width="10" height="9" rx="1" stroke="#2450e6" strokeWidth="1" fill="#EEF2FF" />
    <rect x="321" y="111" width="10" height="9" rx="1" stroke="#2450e6" strokeWidth="1" fill="#EEF2FF" />

    {/* Floor baseline */}
    <line x1="16" y1="156" x2="344" y2="156" stroke="#2450e6" strokeWidth="1.3" />
    <text x="26" y="172" fill="#64748B" fontSize="9.5" fontFamily="monospace">
      BAY 04 · LIFT LOCKED · PERIODIC SERVICE + BRAKE OVERHAUL
    </text>
  </svg>
);

export const PublicWebsite: React.FC<PublicWebsiteProps> = ({
  onOpenWorkspaceLogin,
  onOpenDeveloperLogin,
}) => {
  const [activeFlow, setActiveFlow] = useState<FlowPreviewKey>('invoice');
  const [openFaqIdx, setOpenFaqIdx] = useState<number>(0);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const [parallax, setParallax] = useState<ParallaxState>(INITIAL_PARALLAX);

  const heroSectionRef = useRef<HTMLElement | null>(null);
  const flowSectionRef = useRef<HTMLElement | null>(null);
  const featuresSectionRef = useRef<HTMLElement | null>(null);
  const workshopsSectionRef = useRef<HTMLElement | null>(null);
  const editionsSectionRef = useRef<HTMLElement | null>(null);

  const [inquiryForm, setInquiryForm] = useState({
    companyName: '',
    desiredSubdomain: '',
    adminEmail: '',
    bayCount: '6–15 Service Bays',
    edition: 'Full Enterprise & IRD CBMS',
  });
  const [desiredSubdomainManuallyEdited, setDesiredSubdomainManuallyEdited] = useState(false);
  const [inquiryError, setInquiryError] = useState<string | null>(null);
  const [inquirySubmitted, setInquirySubmitted] = useState<{
    companyName: string;
    subdomain: string;
    adminEmail: string;
  } | null>(null);

  // Smooth GPU-composited scroll parallax (honors prefers-reduced-motion)
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    let rafId: number | null = null;

    const computeParallax = () => {
      rafId = null;
      const reduceMotion = motionQuery.matches;
      const isDesktop = window.innerWidth >= 768;
      const scrollY = window.scrollY || 0;
      const vh = window.innerHeight || 900;
      const docHeight = Math.max(
        document.documentElement.scrollHeight - vh,
        1
      );
      const scrollProgress = clamp(scrollY / docHeight, 0, 1);

      if (reduceMotion) {
        setParallax({ ...INITIAL_PARALLAX, scrollProgress, enabled: false });
        return;
      }

      const heroRatio = clamp(scrollY / Math.max(vh * 0.9, 1), 0, 1.25);
      const scaleFactor = isDesktop ? 1 : 0.42;

      setParallax({
        scrollProgress,
        heroShift: heroRatio * scaleFactor,
        flowShift: getSectionCenterOffset(flowSectionRef.current, vh) * scaleFactor,
        featuresShift: getSectionCenterOffset(featuresSectionRef.current, vh) * scaleFactor,
        workshopsShift: getSectionCenterOffset(workshopsSectionRef.current, vh) * scaleFactor,
        editionsShift: getSectionCenterOffset(editionsSectionRef.current, vh) * scaleFactor,
        enabled: true,
      });
    };

    const schedule = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(computeParallax);
    };

    computeParallax();
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule, { passive: true });
    motionQuery.addEventListener?.('change', schedule);

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      motionQuery.removeEventListener?.('change', schedule);
    };
  }, []);

  const currentFlow = FLOW_PREVIEWS.find((f) => f.key === activeFlow) || FLOW_PREVIEWS[0];

  const markImageFailed = (key: string) => {
    setFailedImages((prev) => (prev[key] ? prev : { ...prev, [key]: true }));
  };

  const handleInquirySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setInquiryError(null);

    const company = inquiryForm.companyName.trim();
    const email = inquiryForm.adminEmail.trim();
    const slug = normalizeCompanySlug(inquiryForm.desiredSubdomain || company);

    if (company.length < 2) {
      setInquiryError('Please enter your workshop or service center name.');
      return;
    }
    if (slug.length < 2) {
      setInquiryError('Please provide a valid subdomain prefix (at least 2 letters or numbers).');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setInquiryError('Please enter a valid primary administrator work email.');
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
      className="min-h-screen bg-[#FFFFFF] text-[#111827] font-sans selection:bg-[#2450e6] selection:text-white overflow-x-clip"
    >
      {/* Top Navigation Bar — Clean 3-Zone Reference Header (No Developer Portal Link) */}
      <header className="sticky top-0 z-30 bg-[#FFFFFF]/95 backdrop-blur-md border-b border-[#E8EDF5]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Brand Wordmark */}
          <a
            href="#top"
            className="inline-flex items-center shrink-0 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2450e6] rounded-lg"
            aria-label="AutoCraft Pro Home"
          >
            <BrandLogo size="md" />
          </a>

          {/* Zone 2: 5 Clean Single-Line Nav Links */}
          <nav
            aria-label="Primary navigation"
            className="hidden lg:flex items-center gap-2 text-[14px] font-medium text-[#475569]"
          >
            {[
              { href: '#how-it-works', label: 'How It Works' },
              { href: '#features', label: 'Key Features' },
              { href: '#for-workshops', label: 'For Workshops' },
              { href: '#editions', label: 'Editions' },
              { href: '#faq', label: 'FAQ' },
            ].map((item) => (
              <a
                key={item.href}
                href={item.href}
                className="px-3.5 py-2 rounded-lg whitespace-nowrap shrink-0 hover:bg-[#EEF2FF] hover:text-[#2450e6] transition-colors"
              >
                {item.label}
              </a>
            ))}
          </nav>

          {/* Zone 3: Single Primary #2450e6 Action + Mobile Menu Toggle */}
          <div className="flex items-center gap-3 shrink-0">
            <button
              id="nav-btn-workspace-login"
              type="button"
              onClick={() => onOpenWorkspaceLogin()}
              className="inline-flex items-center justify-center gap-2 h-10 px-5 rounded-lg bg-[#2450e6] hover:bg-[#1d42c4] text-white text-[13.5px] font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 shadow-[0_2px_8px_rgba(36,80,230,0.24)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#2450e6]"
            >
              <span>Workspace Login</span>
              <ArrowRight className="w-4 h-4 shrink-0" />
            </button>
            <button
              type="button"
              onClick={() => setMobileNavOpen((prev) => !prev)}
              aria-label={mobileNavOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={mobileNavOpen}
              className="lg:hidden inline-flex items-center justify-center w-10 h-10 rounded-lg border border-[#E2E8F0] bg-white text-[#111827] hover:bg-[#F8FAFC] transition-colors cursor-pointer"
            >
              {mobileNavOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Continuous Subtle Scroll Progress Hairline */}
        <div
          aria-hidden="true"
          className="h-[2px] w-full bg-transparent overflow-hidden pointer-events-none"
        >
          <div
            className="h-full w-full bg-[#2450e6] origin-left will-change-transform"
            style={{
              transform: `scaleX(${parallax.scrollProgress.toFixed(4)})`,
            }}
          />
        </div>

        {/* Mobile Drawer */}
        {mobileNavOpen && (
          <nav
            aria-label="Mobile navigation"
            className="lg:hidden border-t border-[#E8EDF5] bg-white px-4 py-3 space-y-1"
          >
            {[
              { href: '#how-it-works', label: 'How It Works' },
              { href: '#features', label: 'Key Features' },
              { href: '#for-workshops', label: 'For Workshops' },
              { href: '#editions', label: 'Editions' },
              { href: '#faq', label: 'FAQ' },
              { href: '#onboarding', label: 'Request Onboarding' },
            ].map((item) => (
              <a
                key={item.href}
                href={item.href}
                onClick={() => setMobileNavOpen(false)}
                className="flex items-center justify-between px-3 min-h-[44px] rounded-lg text-sm font-medium text-[#111827] hover:bg-[#EEF2FF] hover:text-[#2450e6] transition-colors"
              >
                <span>{item.label}</span>
                <ChevronRight className="w-4 h-4 text-[#94A3B8]" />
              </a>
            ))}
          </nav>
        )}
      </header>

      {/* Section 1: Centered Reference Hero + Signature 3-Column Parallax Transformation Diagram */}
      <section
        ref={heroSectionRef}
        className="relative bg-gradient-to-b from-[#FFFFFF] via-[#F9FBFF] to-[#EEF2FF]/75 border-b border-[#E6ECF5] overflow-hidden"
      >
        {/* Multi-Depth Concentric Architectural Parallax Rings */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute left-1/2 top-[56%] w-[820px] h-[820px] rounded-full border border-[#D4E0FA]/80 will-change-transform"
          style={{
            transform: `translate3d(-50%, calc(-50% + ${(parallax.heroShift * 34).toFixed(1)}px), 0) scale(${(1 + parallax.heroShift * 0.05).toFixed(3)})`,
          }}
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute left-1/2 top-[56%] w-[540px] h-[540px] rounded-full border border-dashed border-[#C7D2FE] will-change-transform"
          style={{
            transform: `translate3d(-50%, calc(-50% + ${(parallax.heroShift * 20).toFixed(1)}px), 0) rotate(${(parallax.heroShift * 14).toFixed(1)}deg)`,
          }}
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute left-1/2 top-[56%] w-[300px] h-[300px] rounded-full border border-[#D4E0FA]/90 will-change-transform"
          style={{
            transform: `translate3d(-50%, calc(-50% + ${(parallax.heroShift * 10).toFixed(1)}px), 0) scale(${(1 - parallax.heroShift * 0.03).toFixed(3)})`,
          }}
        />

        <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-14 pb-16 sm:pt-20 sm:pb-24">
          {/* Quiet Centered Proof Metadata Line (Clean Unboxed Typography) */}
          <div
            className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-[13px] font-medium text-[#334155] will-change-transform"
            style={{
              transform: `translate3d(0, ${(parallax.heroShift * -10).toFixed(1)}px, 0)`,
            }}
          >
            <span className="inline-flex items-center gap-1.5 text-[#2450e6]">
              <Receipt className="w-3.5 h-3.5 shrink-0" />
              <span>Nepal IRD 13% VAT Ready</span>
            </span>
            <span aria-hidden="true" className="text-[#CBD5E1]">·</span>
            <span className="inline-flex items-center gap-1.5 text-[#2450e6]">
              <Lock className="w-3.5 h-3.5 shrink-0" />
              <span>Isolated Tenant Subdomains</span>
            </span>
            <span aria-hidden="true" className="text-[#CBD5E1]">·</span>
            <span className="inline-flex items-center gap-1.5 text-[#2450e6]">
              <BarChart3 className="w-3.5 h-3.5 shrink-0" />
              <span>50+ Audit-Ready Reports</span>
            </span>
          </div>

          {/* Centered Display Headline */}
          <div
            className="mt-6 max-w-3xl mx-auto text-center space-y-4 will-change-transform"
            style={{
              transform: `translate3d(0, ${(parallax.heroShift * -14).toFixed(1)}px, 0)`,
            }}
          >
            <h1 className="text-[clamp(2.35rem,4.4vw,3.75rem)] font-bold text-[#111827] tracking-[-0.032em] leading-[1.08] [text-wrap:balance]">
              Make workshop operations understandable and accountable
            </h1>
            <p className="text-[15.5px] sm:text-[17px] text-[#475569] leading-[1.6] max-w-xl mx-auto">
              Whether you run a 4-bay neighborhood garage or a 30-bay multi-brand service center — AutoCraft Pro keeps bays, spare parts, and IRD accounts synchronized in real time.
            </p>
          </div>

          {/* Centered Dual CTA Pair */}
          <div
            className="mt-8 flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3 will-change-transform"
            style={{
              transform: `translate3d(0, ${(parallax.heroShift * -8).toFixed(1)}px, 0)`,
            }}
          >
            <button
              type="button"
              onClick={() => onOpenWorkspaceLogin()}
              className="inline-flex items-center justify-center gap-2 h-11 px-6 rounded-lg bg-[#2450e6] hover:bg-[#1d42c4] text-white text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shadow-[0_3px_12px_rgba(36,80,230,0.28)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#2450e6]"
            >
              <span>Login to Workspace</span>
              <ArrowRight className="w-4 h-4 shrink-0" />
            </button>
            <a
              href="#onboarding"
              className="inline-flex items-center justify-center gap-2 h-11 px-6 rounded-lg bg-[#EFF2F7] hover:bg-[#E2E8F0] text-[#111827] text-sm font-semibold transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#2450e6]"
            >
              <span>Reserve Your Subdomain</span>
            </a>
          </div>

          {/* Signature 3-Column Layered Parallax Transformation Showcase */}
          <div className="mt-14 lg:mt-16 grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-4 items-center">
            {/* Left Column: Layered Blueprint Bay Cards with Depth Separation */}
            <div className="lg:col-span-5 relative pb-10">
              {/* Background stacked second card — moves slower for depth separation */}
              <div
                className="hidden sm:flex items-center justify-between absolute left-5 right-0 bottom-0 bg-[#FFFFFF] border border-[#E5ECF6] rounded-2xl px-5 py-3.5 shadow-[0_10px_30px_rgba(15,23,42,0.05)] will-change-transform"
                style={{
                  transform: `translate3d(0, ${(parallax.heroShift * 14).toFixed(1)}px, 0)`,
                }}
              >
                <span className="text-[13.5px] font-medium text-[#475569]">
                  OEM Spare Parts Requisition
                </span>
                <span className="text-xs font-mono tabular-nums text-[#2450e6] font-semibold">
                  6 SKUs
                </span>
              </div>

              {/* Foreground primary blueprint card — rises gently on scroll */}
              <div
                className="relative bg-[#FFFFFF] border border-[#DCE5F7] rounded-2xl p-3.5 shadow-[0_18px_45px_rgba(36,80,230,0.08)] will-change-transform"
                style={{
                  transform: `translate3d(0, ${(parallax.heroShift * -16).toFixed(1)}px, 0)`,
                }}
              >
                <div className="relative h-[185px] sm:h-[205px] rounded-xl overflow-hidden border border-[#E4ECFA]">
                  <ServiceBayBlueprintSvg />
                </div>
                <div className="pt-3.5 px-1.5 flex items-center justify-between gap-3">
                  <span className="text-[14px] font-semibold text-[#111827]">
                    Active Service Job Card #JC-0418
                  </span>
                  <span className="text-xs font-mono tabular-nums text-[#64748B] shrink-0">
                    2h 15m
                  </span>
                </div>
              </div>
            </div>

            {/* Center Column: Sweeping Cobalt Loop Arrows + AutoCraft ERP Hub */}
            <div
              className="lg:col-span-2 flex flex-col items-center justify-center py-2 will-change-transform"
              style={{
                transform: `translate3d(0, ${(parallax.heroShift * -6).toFixed(1)}px, 0)`,
              }}
            >
              <svg
                viewBox="0 0 180 180"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
                className="w-40 h-40 sm:w-44 sm:h-44"
                aria-label="AutoCraft Pro live synchronization flow"
              >
                {/* Top sweeping royal cobalt loop arrow */}
                <path
                  d="M20 42 C52 42, 62 14, 78 24 C92 33, 64 56, 86 58 C108 60, 126 52, 152 52"
                  stroke="#2450e6"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                />
                <path
                  d="M144 45 L154 52 L144 59"
                  stroke="#2450e6"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />

                {/* Central pure white hub circle */}
                <circle
                  cx="90"
                  cy="92"
                  r="31"
                  fill="#FFFFFF"
                  stroke="#C7D2FE"
                  strokeWidth="1.5"
                />
                {/* Rotating geometric hub reticle synced with scroll */}
                <g
                  style={{
                    transformOrigin: '90px 92px',
                    transform: `rotate(${(parallax.heroShift * 36).toFixed(1)}deg)`,
                  }}
                >
                  <circle cx="90" cy="92" r="7" fill="#111827" />
                  <line x1="90" y1="73" x2="90" y2="82" stroke="#111827" strokeWidth="2.4" strokeLinecap="round" />
                  <line x1="90" y1="102" x2="90" y2="111" stroke="#111827" strokeWidth="2.4" strokeLinecap="round" />
                  <line x1="71" y1="92" x2="80" y2="92" stroke="#111827" strokeWidth="2.4" strokeLinecap="round" />
                  <line x1="100" y1="92" x2="109" y2="92" stroke="#111827" strokeWidth="2.4" strokeLinecap="round" />
                  <line x1="76.5" y1="78.5" x2="83" y2="85" stroke="#2450e6" strokeWidth="2.2" strokeLinecap="round" />
                  <line x1="97" y1="99" x2="103.5" y2="105.5" stroke="#3b67f0" strokeWidth="2.2" strokeLinecap="round" />
                </g>

                {/* Primary #2450e6 ERP emblem circle */}
                <circle cx="114" cy="112" r="14" fill="#2450e6" />
                <text
                  x="114"
                  y="116"
                  textAnchor="middle"
                  fill="#FFFFFF"
                  fontSize="9.5"
                  fontWeight="700"
                  fontFamily="sans-serif"
                >
                  ERP
                </text>

                {/* Bottom sweeping light-cobalt loop arrow */}
                <path
                  d="M24 146 C54 146, 62 168, 78 162 C92 156, 68 134, 92 136 C116 138, 130 144, 154 142"
                  stroke="#3b67f0"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                />
                <path
                  d="M146 135 L156 142 L146 149"
                  stroke="#3b67f0"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </div>

            {/* Right Column: Layered Structured Output Summary Cards */}
            <div className="lg:col-span-5 relative pb-10">
              {/* Background stacked second card — counter-depth glide */}
              <div
                className="hidden sm:flex items-center justify-between absolute left-5 right-0 bottom-0 bg-[#FFFFFF] border border-[#E5ECF6] rounded-2xl px-5 py-3.5 shadow-[0_10px_30px_rgba(15,23,42,0.05)] will-change-transform"
                style={{
                  transform: `translate3d(0, ${(parallax.heroShift * 16).toFixed(1)}px, 0)`,
                }}
              >
                <span className="inline-flex items-center gap-2 text-[13.5px] font-semibold text-[#2450e6]">
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                  <span>Vehicle Garage &amp; Warranty Log</span>
                </span>
                <span className="text-xs font-mono text-[#64748B]">Synced</span>
              </div>

              {/* Foreground primary structured output card */}
              <div
                className="relative bg-[#FFFFFF] border border-[#DCE5F7] rounded-2xl p-5 sm:p-6 shadow-[0_18px_45px_rgba(36,80,230,0.08)] space-y-4 will-change-transform"
                style={{
                  transform: `translate3d(0, ${(parallax.heroShift * -20).toFixed(1)}px, 0)`,
                }}
              >
                <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#EEF2F7]">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#2450e6]">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>Instant Ledger Summary</span>
                  </span>
                  <span className="text-xs font-mono text-[#64748B] tabular-nums">
                    FY 2081/82
                  </span>
                </div>

                <div className="space-y-2.5 text-[13px]">
                  <div className="flex items-center justify-between py-2 px-3 rounded-lg bg-[#F8FAFC]">
                    <span className="text-[#475569]">IRD Tax Invoice (13% VAT)</span>
                    <span className="font-mono font-semibold text-[#111827] tabular-nums">
                      NPR 48,590.00
                    </span>
                  </div>
                  <div className="flex items-center justify-between py-2 px-3 rounded-lg bg-[#F8FAFC]">
                    <span className="text-[#475569]">OEM Parts Deducted</span>
                    <span className="font-mono font-semibold text-[#2450e6] tabular-nums">
                      6 Units · Bin A12
                    </span>
                  </div>
                  <div className="flex items-center justify-between py-2 px-3 rounded-lg bg-[#F8FAFC]">
                    <span className="text-[#475569]">Cashier &amp; GL Posting</span>
                    <span className="font-semibold text-[#16A34A]">
                      Reconciled · Sealed
                    </span>
                  </div>
                </div>

                <div className="pt-2 flex items-center justify-between gap-3">
                  <span className="inline-flex items-center gap-2 text-[13.5px] font-semibold text-[#2450e6]">
                    <Receipt className="w-4 h-4 shrink-0" />
                    <span>Posted Invoice &amp; Gate Pass</span>
                  </span>
                  <span className="text-xs font-semibold text-[#111827]">
                    AutoCraft Pro
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Section 2: "How It Works" Interactive Flow Diagram with Converging Parallax */}
      <section
        id="how-it-works"
        ref={flowSectionRef}
        className="py-20 sm:py-24 bg-[#FFFFFF] border-b border-[#E8EDF5]"
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
          {/* Multi-Tone Editorial Header */}
          <div className="space-y-4">
            <p className="text-xs font-semibold tracking-[0.06em] text-[#64748B]">
              HOW IT WORKS
            </p>
            <h2 className="text-3xl sm:text-4xl lg:text-[2.65rem] font-bold tracking-[-0.03em] leading-[1.12] max-w-3xl [text-wrap:balance]">
              <span className="text-[#111827]">One platform that turns </span>
              <span className="text-[#64748B]">daily workshop activity</span>
              <span className="text-[#111827]"> into </span>
              <span className="text-[#2450e6]">audit-ready books</span>
            </h2>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-2">
              <p className="text-[15px] text-[#475569] leading-relaxed max-w-xl">
                AutoCraft Pro connects vehicle reception, technician labor, spare parts bins, and cashier counters automatically — so financial statements are always up to date without manual re-entry.
              </p>
              <button
                type="button"
                onClick={() => onOpenWorkspaceLogin()}
                className="inline-flex items-center justify-center gap-2 h-11 px-5 rounded-lg bg-[#2450e6] hover:bg-[#1d42c4] text-white text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 self-start sm:self-auto shadow-[0_2px_8px_rgba(36,80,230,0.22)]"
              >
                <span>Open Live Workspace</span>
                <ArrowRight className="w-4 h-4 shrink-0" />
              </button>
            </div>
          </div>

          {/* Interactive Flow Tabs */}
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            {FLOW_PREVIEWS.map((flow) => {
              const active = flow.key === activeFlow;
              return (
                <button
                  key={flow.key}
                  type="button"
                  onClick={() => setActiveFlow(flow.key)}
                  className={`h-10 px-4 rounded-lg text-[13px] font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#2450e6] text-white shadow-[0_2px_8px_rgba(36,80,230,0.22)]'
                      : 'bg-[#F8FAFC] text-[#475569] border border-[#E5ECF6] hover:text-[#2450e6] hover:border-[#C7D2FE]'
                  }`}
                >
                  {flow.tabLabel}
                </button>
              );
            })}
          </div>

          {/* Wide Ice-Blue Architectural Flow Canvas */}
          <div className="rounded-3xl bg-gradient-to-br from-[#EEF2FF] via-[#F6F8FF] to-[#EEF4FF] border border-[#D8E2FA] p-6 sm:p-8 lg:p-10 overflow-hidden">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-center">
              {/* Left 4 cols: 4 Operational Source Nodes with Gentle Depth Glide */}
              <div
                className="lg:col-span-4 grid grid-cols-2 gap-3.5 will-change-transform"
                style={{
                  transform: `translate3d(0, ${(parallax.flowShift * 14).toFixed(1)}px, 0)`,
                }}
              >
                {[
                  { title: 'Bay Check-In', sub: 'Plate, VIN & Lift', icon: Wrench },
                  { title: 'Parts Issue', sub: 'OEM SKU & Bin', icon: Package },
                  { title: 'Shift Cashier', sub: 'Cash & Fonepay', icon: Receipt },
                  { title: 'Staff Governance', sub: '5-Tier Roles', icon: Users },
                ].map((node) => {
                  const NodeIcon = node.icon;
                  return (
                    <div
                      key={node.title}
                      className="bg-[#FFFFFF] border border-[#E0E7FF] rounded-2xl p-4 shadow-[0_6px_18px_rgba(36,80,230,0.05)] space-y-2.5"
                    >
                      <div className="w-8 h-8 rounded-lg bg-[#EEF2FF] text-[#2450e6] flex items-center justify-center">
                        <NodeIcon className="w-4 h-4" />
                      </div>
                      <div>
                        <p className="text-[13px] font-semibold text-[#111827]">{node.title}</p>
                        <p className="text-[11.5px] text-[#64748B] mt-0.5">{node.sub}</p>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Center 3 cols: Validation & Sync Bridge */}
              <div className="lg:col-span-3 flex flex-col items-center justify-center text-center space-y-3 py-2">
                <div className="w-full bg-[#FFFFFF] border border-[#C7D2FE] rounded-2xl px-4 py-3.5 shadow-[0_8px_24px_rgba(36,80,230,0.10)] flex items-center justify-center gap-2.5">
                  <Layers className="w-4 h-4 text-[#2450e6] shrink-0" />
                  <span className="text-[13px] font-semibold text-[#111827] whitespace-nowrap">
                    Validates &amp; Posts Live
                  </span>
                </div>
                <p className="text-xs text-[#475569] leading-relaxed max-w-[210px]">
                  Version checks, presence locks, 13% VAT math, and Bikram Sambat mapping run automatically.
                </p>
              </div>

              {/* Right 5 cols: Structured Interactive Output Document Card with Counter-Parallax */}
              <div
                className="lg:col-span-5 bg-[#FFFFFF] border border-[#D8E2FA] rounded-2xl p-5 sm:p-6 shadow-[0_14px_34px_rgba(36,80,230,0.07)] space-y-4 will-change-transform"
                style={{
                  transform: `translate3d(0, ${(parallax.flowShift * -14).toFixed(1)}px, 0)`,
                }}
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold text-[#2450e6]">{currentFlow.category}</p>
                    <h3 className="text-[15.5px] font-bold text-[#111827] mt-0.5">
                      {currentFlow.docTitle}
                    </h3>
                    <p className="text-xs font-mono text-[#64748B] mt-0.5">
                      {currentFlow.reference}
                    </p>
                  </div>
                </div>

                <p className="text-[13px] text-[#475569] leading-relaxed">
                  {currentFlow.summary}
                </p>

                <div className="space-y-2 pt-3 border-t border-[#EEF2F7]">
                  {currentFlow.lines.map((line) => (
                    <div
                      key={line.label}
                      className="flex items-center justify-between text-[13px]"
                    >
                      <span className="text-[#64748B]">{line.label}</span>
                      <span className="font-mono font-semibold text-[#111827] tabular-nums">
                        {line.value}
                      </span>
                    </div>
                  ))}
                </div>

                <div className="pt-3 border-t border-[#EEF2F7] flex items-center justify-between text-xs">
                  <span className="font-medium text-[#2450e6]">{currentFlow.footerTag}</span>
                  <span className="font-mono text-[#16A34A] font-semibold">Verified</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Section 3: "Key Features" 4-Card Clarity Row with Staggered Depth Parallax */}
      <section
        id="features"
        ref={featuresSectionRef}
        className="py-20 sm:py-24 bg-[#F8FAFC] border-b border-[#E8EDF5]"
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
          <div className="max-w-2xl mx-auto text-center space-y-3">
            <h2 className="text-2xl sm:text-3xl lg:text-[2.15rem] font-bold text-[#111827] tracking-[-0.025em] [text-wrap:balance]">
              Workshop-wide clarity. Zero spreadsheets. Complete control.
            </h2>
            <p className="text-[15px] text-[#475569] leading-relaxed">
              Every department works from one verified cloud workspace — eliminating manual reconciliation between bays, stockrooms, and accounts.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {CLARITY_PILLARS.map((pillar, idx) => {
              const Icon = pillar.icon;
              const parallaxOffset = (idx % 2 === 0 ? -1 : 1) * parallax.featuresShift * 10;
              return (
                <div
                  key={pillar.number}
                  className="bg-[#FFFFFF] border border-[#E5ECF5] rounded-2xl p-6 flex flex-col justify-between space-y-6 shadow-[0_6px_20px_rgba(15,23,42,0.03)] will-change-transform"
                  style={{
                    transform: `translate3d(0, ${parallaxOffset.toFixed(1)}px, 0)`,
                  }}
                >
                  <div className="space-y-4">
                    <div className="flex items-center justify-between">
                      <div className="w-10 h-10 rounded-xl bg-[#EEF2FF] text-[#2450e6] flex items-center justify-center">
                        <Icon className="w-5 h-5" />
                      </div>
                      <span className="font-mono text-xs font-semibold text-[#94A3B8]">
                        {pillar.number}
                      </span>
                    </div>
                    <h3 className="text-[16px] font-bold text-[#111827] tracking-[-0.015em]">
                      {pillar.title}
                    </h3>
                    <p className="text-[13.5px] text-[#475569] leading-relaxed">
                      {pillar.summary}
                    </p>
                  </div>

                  <div className="pt-4 border-t border-[#F1F5F9] flex items-center justify-between text-xs font-semibold">
                    <span className="text-[#2450e6]">{pillar.metric}</span>
                    <ChevronRight className="w-4 h-4 text-[#94A3B8]" />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Section 4: "For Workshops" Split Editorial Feature with Apple-Style Windowed Photo Parallax */}
      <section
        id="for-workshops"
        ref={workshopsSectionRef}
        className="py-20 sm:py-24 bg-[#FFFFFF] border-b border-[#E8EDF5]"
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-center">
            {/* Left 6 cols: Editorial Proposition */}
            <div className="lg:col-span-6 space-y-6">
              <p className="text-xs font-semibold tracking-[0.06em] text-[#64748B]">
                FOR MULTI-BRAND WORKSHOPS &amp; DEALERSHIPS
              </p>
              <h2 className="text-3xl sm:text-4xl font-bold tracking-[-0.03em] leading-[1.12] [text-wrap:balance]">
                <span className="text-[#111827]">Bring </span>
                <span className="text-[#2450e6]">true accountability</span>
                <span className="text-[#111827]"> to every service bay</span>
              </h2>
              <p className="text-[15.5px] text-[#475569] leading-[1.65] max-w-xl">
                Give service advisors, parts managers, technicians, and cashiers role-scoped access to the exact workflows they own — protected by live concurrent edit locks and immutable financial ledgers.
              </p>

              <ul className="space-y-3 text-[14px] text-[#334155] pt-1">
                {[
                  'Dedicated cloud URL at <company>.' + APP_ROOT_DOMAIN + ' with isolated tenant rules',
                  'Live edit presence locks & version conflict checks prevent silent overwrites',
                  'Complete customer garages, OEM warranty claims, and insurance approvals',
                ].map((line) => (
                  <li key={line} className="flex items-start gap-2.5">
                    <Check className="w-4 h-4 text-[#2450e6] shrink-0 mt-0.5" />
                    <span>{line}</span>
                  </li>
                ))}
              </ul>

              <div className="pt-2 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => onOpenWorkspaceLogin()}
                  className="inline-flex items-center justify-center gap-2 h-11 px-6 rounded-lg bg-[#2450e6] hover:bg-[#1d42c4] text-white text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shadow-[0_2px_10px_rgba(36,80,230,0.24)]"
                >
                  <span>Login to Workspace</span>
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </button>
                <a
                  href="#editions"
                  className="inline-flex items-center justify-center h-11 px-5 rounded-lg bg-[#EFF2F7] hover:bg-[#E2E8F0] text-[#111827] text-sm font-semibold transition-colors whitespace-nowrap"
                >
                  Compare Editions
                </a>
              </div>
            </div>

            {/* Right 6 cols: Windowed Parallax Photo + Counter-Parallax Floating White Card */}
            <div className="lg:col-span-6 relative pb-10 sm:pl-6">
              <div className="relative h-[300px] sm:h-[400px] rounded-2xl overflow-hidden border border-[#E2E9F5] bg-[#F1F5F9]">
                {failedImages.advisor ? (
                  <div className="w-full h-full flex flex-col items-center justify-center gap-2 bg-gradient-to-br from-[#EEF2FF] to-[#F8FAFC] text-[#111827] p-8">
                    <Building2 className="w-10 h-10 text-[#2450e6]" />
                    <p className="text-sm font-semibold">Modern Service Reception &amp; Bay Floor</p>
                  </div>
                ) : (
                  <img
                    src={advisorDeskImg}
                    alt="Service advisors coordinating vehicle intake at a glass-walled automotive reception counter"
                    referrerPolicy="no-referrer"
                    onError={() => markImageFailed('advisor')}
                    className="w-full h-full object-cover object-center block will-change-transform"
                    style={{
                      transform: `scale(1.14) translate3d(0, ${(parallax.workshopsShift * 26).toFixed(1)}px, 0)`,
                    }}
                  />
                )}
              </div>

              {/* Floating White Operational Card moving in smooth counter-parallax */}
              <div
                className="sm:absolute sm:left-0 sm:bottom-0 mt-4 sm:mt-0 sm:max-w-[330px] bg-[#FFFFFF] border border-[#DCE5F7] rounded-2xl p-5 shadow-[0_20px_48px_rgba(15,23,42,0.11)] space-y-2.5 will-change-transform"
                style={{
                  transform: `translate3d(0, ${(parallax.workshopsShift * -22).toFixed(1)}px, 0)`,
                }}
              >
                <div className="flex items-center gap-2 text-[#2450e6]">
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                  <span className="text-[13px] font-bold text-[#111827]">
                    Vehicle Intake &amp; Billing Seal
                  </span>
                </div>
                <p className="text-xs text-[#64748B]">
                  Category: <span className="font-semibold text-[#2450e6]">Service Governance</span>
                </p>
                <p className="text-[12.5px] text-[#475569] leading-relaxed">
                  Job Card #JC-0418 approved with 6 OEM parts issued from Bin A12, 13% IRD VAT invoice posted, and exit gate pass cleared.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Section 5: "Two Tailored Editions" with Inner-Frame Photo Parallax */}
      <section
        id="editions"
        ref={editionsSectionRef}
        className="py-20 sm:py-24 bg-[#F8FAFC] border-b border-[#E8EDF5]"
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
          <div className="max-w-2xl mx-auto text-center space-y-3">
            <h2 className="text-2xl sm:text-3xl lg:text-[2.15rem] font-bold text-[#111827] tracking-[-0.025em] [text-wrap:balance]">
              Two focused cloud editions built for every workshop stage
            </h2>
            <p className="text-[15px] text-[#475569] leading-relaxed">
              Activate only the modules your service floor needs today — with seamless upgrades inside the same isolated tenant workspace.
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
            {/* Edition 1: Operations & Service Suite */}
            <div className="bg-[#FFFFFF] border border-[#E2E9F5] rounded-2xl p-7 sm:p-9 flex flex-col justify-between space-y-8 shadow-[0_8px_28px_rgba(15,23,42,0.04)]">
              <div className="space-y-5">
                <div className="flex items-center justify-between gap-4">
                  <div className="w-12 h-12 rounded-2xl bg-[#EEF2FF] border border-[#C7D2FE] text-[#2450e6] flex items-center justify-center">
                    <Wrench className="w-6 h-6" />
                  </div>
                  <span className="text-xs font-semibold text-[#475569]">
                    For Growing Workshops
                  </span>
                </div>
                <div className="space-y-2">
                  <h3 className="text-xl font-bold text-[#111827]">
                    Operations &amp; Parts Edition
                  </h3>
                  <p className="text-[14.5px] text-[#475569] leading-relaxed">
                    Designed for independent garages and quick-service centers replacing paper job sheets with fast digital intake, stock control, and clean non-IRD billing.
                  </p>
                </div>

                {/* Windowed Parallax Thumbnail */}
                <div className="h-[175px] rounded-xl overflow-hidden border border-[#E5ECF6] bg-[#F1F5F9]">
                  {failedImages.parts ? (
                    <div className="w-full h-full flex items-center justify-center bg-[#EEF2FF] text-[#2450e6]">
                      <Package className="w-8 h-8" />
                    </div>
                  ) : (
                    <img
                      src={partsWarehouseImg}
                      alt="Organized automotive OEM spare parts bins with barcode scanner"
                      referrerPolicy="no-referrer"
                      onError={() => markImageFailed('parts')}
                      className="w-full h-full object-cover object-center block will-change-transform"
                      style={{
                        transform: `scale(1.12) translate3d(0, ${(parallax.editionsShift * 18).toFixed(1)}px, 0)`,
                      }}
                    />
                  )}
                </div>

                <ul className="space-y-2.5 text-[13.5px] text-[#334155]">
                  {[
                    'Multi-brand Job Cards, live bay locks & exit gate passes',
                    'Customer Vehicle Garages with odometer & service reminders',
                    'Spare Parts Master with instant issue & walk-in OTC counter',
                    'Clean Manual Sales Registers & Fonepay/Cash tracking',
                  ].map((feat) => (
                    <li key={feat} className="flex items-start gap-2.5">
                      <CheckCircle2 className="w-4 h-4 text-[#2450e6] shrink-0 mt-0.5" />
                      <span>{feat}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="pt-5 border-t border-[#EEF2F7]">
                <a
                  href="#onboarding"
                  onClick={() =>
                    setInquiryForm((prev) => ({ ...prev, edition: 'Operations & Parts Edition' }))
                  }
                  className="inline-flex items-center justify-center gap-2 h-11 px-5 rounded-lg bg-[#EFF2F7] hover:bg-[#E2E8F0] text-[#111827] text-sm font-semibold transition-colors whitespace-nowrap"
                >
                  <span>Request Operations Edition</span>
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </a>
              </div>
            </div>

            {/* Edition 2: Full Enterprise & IRD CBMS Suite */}
            <div className="bg-[#FFFFFF] border border-[#C7D2FE] rounded-2xl p-7 sm:p-9 flex flex-col justify-between space-y-8 shadow-[0_14px_38px_rgba(36,80,230,0.09)]">
              <div className="space-y-5">
                <div className="flex items-center justify-between gap-4">
                  <div className="w-12 h-12 rounded-2xl bg-[#EEF2FF] border border-[#C7D2FE] text-[#2450e6] flex items-center justify-center">
                    <FileSpreadsheet className="w-6 h-6" />
                  </div>
                  <span className="text-xs font-semibold text-[#2450e6]">
                    Complete Dealership ERP
                  </span>
                </div>
                <div className="space-y-2">
                  <h3 className="text-xl font-bold text-[#111827]">
                    Full Enterprise &amp; IRD CBMS Edition
                  </h3>
                  <p className="text-[14.5px] text-[#475569] leading-relaxed">
                    Built for multi-bay authorized service centers and dealerships requiring sequential 13% VAT IRD invoicing, Bikram Sambat Double-Entry GL, and full audit governance.
                  </p>
                </div>

                {/* Windowed Parallax Thumbnail */}
                <div className="h-[175px] rounded-xl overflow-hidden border border-[#DCE5F7] bg-[#F1F5F9]">
                  {failedImages.enterprise ? (
                    <div className="w-full h-full flex items-center justify-center bg-[#EEF2FF] text-[#2450e6]">
                      <Building2 className="w-8 h-8" />
                    </div>
                  ) : (
                    <img
                      src={heroEnterpriseImg}
                      alt="Flagship multi-brand automotive service center with hydraulic lifts"
                      referrerPolicy="no-referrer"
                      onError={() => markImageFailed('enterprise')}
                      className="w-full h-full object-cover object-center block will-change-transform"
                      style={{
                        transform: `scale(1.12) translate3d(0, ${(parallax.editionsShift * 18).toFixed(1)}px, 0)`,
                      }}
                    />
                  )}
                </div>

                <ul className="space-y-2.5 text-[13.5px] text-[#334155]">
                  {[
                    'Everything in Operations & Parts Edition plus full Finance & Purchase',
                    'Sequential Nepal IRD 13% VAT CBMS invoicing & Credit Notes',
                    'Append-only Double-Entry GL, Trial Balance, P&L & Cashier Day Book',
                    'OEM Warranty Claims, Insurance Approvals & 50+ Enterprise Reports',
                  ].map((feat) => (
                    <li key={feat} className="flex items-start gap-2.5">
                      <CheckCircle2 className="w-4 h-4 text-[#2450e6] shrink-0 mt-0.5" />
                      <span>{feat}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="pt-5 border-t border-[#EEF2F7]">
                <a
                  href="#onboarding"
                  onClick={() =>
                    setInquiryForm((prev) => ({
                      ...prev,
                      edition: 'Full Enterprise & IRD CBMS',
                    }))
                  }
                  className="inline-flex items-center justify-center gap-2 h-11 px-5 rounded-lg bg-[#2450e6] hover:bg-[#1d42c4] text-white text-sm font-semibold transition-colors whitespace-nowrap shadow-[0_2px_10px_rgba(36,80,230,0.24)]"
                >
                  <span>Request Full Enterprise Edition</span>
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </a>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Section 6: FAQ + Managed Subdomain Provisioning */}
      <section id="onboarding" className="py-20 sm:py-24 bg-[#FFFFFF] border-b border-[#E8EDF5]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-start">
            {/* Left 5 cols: Interactive FAQ Accordion */}
            <div id="faq" className="lg:col-span-5 space-y-6">
              <div className="space-y-2.5">
                <p className="text-xs font-semibold tracking-[0.06em] text-[#64748B]">
                  FREQUENTLY ASKED QUESTIONS
                </p>
                <h2 className="text-2xl sm:text-3xl font-bold text-[#111827] tracking-[-0.025em] [text-wrap:balance]">
                  Clear answers before you onboard
                </h2>
                <p className="text-[14.5px] text-[#475569] leading-relaxed">
                  Every tenant is provisioned by our engineering team with verified subdomain routing and tax defaults.
                </p>
              </div>

              <div className="divide-y divide-[#E8EDF5] border-y border-[#E8EDF5]">
                {FAQ_ITEMS.map((item, idx) => {
                  const isOpen = openFaqIdx === idx;
                  return (
                    <div key={item.question} className="py-4">
                      <button
                        type="button"
                        aria-expanded={isOpen}
                        onClick={() => setOpenFaqIdx(isOpen ? -1 : idx)}
                        className="w-full flex items-center justify-between gap-4 text-left text-[14.5px] font-semibold text-[#111827] hover:text-[#2450e6] transition-colors cursor-pointer"
                      >
                        <span>{item.question}</span>
                        <ChevronDown
                          className={`w-4 h-4 text-[#64748B] shrink-0 transition-transform duration-200 ${
                            isOpen ? 'rotate-180 text-[#2450e6]' : ''
                          }`}
                        />
                      </button>
                      {isOpen && (
                        <p className="mt-2.5 text-[13.5px] text-[#475569] leading-relaxed pr-6">
                          {item.answer}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Right 7 cols: Clean Subdomain Onboarding Form Card */}
            <div className="lg:col-span-7 bg-[#F8FAFC] border border-[#E2E9F5] rounded-2xl p-6 sm:p-8">
              {inquirySubmitted ? (
                <div className="space-y-5 py-2">
                  <div className="flex items-center gap-3">
                    <div className="w-11 h-11 rounded-xl bg-[#EEF2FF] border border-[#C7D2FE] text-[#2450e6] flex items-center justify-center shrink-0">
                      <CheckCircle2 className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="text-lg font-bold text-[#111827]">
                        Onboarding Request Recorded
                      </h3>
                      <p className="text-xs text-[#64748B]">
                        Provisioning typically completes within 1 business day
                      </p>
                    </div>
                  </div>
                  <p className="text-sm text-[#475569] leading-relaxed">
                    We have logged your workspace reservation for{' '}
                    <strong className="text-[#111827]">{inquirySubmitted.companyName}</strong> at{' '}
                    <span className="font-mono font-semibold text-[#2450e6]">
                      {inquirySubmitted.subdomain}.{APP_ROOT_DOMAIN}
                    </span>
                    . Activation credentials will be sent to{' '}
                    <strong className="text-[#111827]">{inquirySubmitted.adminEmail}</strong>.
                  </p>
                  <div className="pt-2 flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={() => onOpenWorkspaceLogin(inquirySubmitted.subdomain)}
                      className="inline-flex items-center justify-center gap-2 h-11 px-5 rounded-lg bg-[#2450e6] hover:bg-[#1d42c4] text-white text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shadow-[0_2px_8px_rgba(36,80,230,0.22)]"
                    >
                      <span>Open Workspace Login</span>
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
                          bayCount: '6–15 Service Bays',
                          edition: 'Full Enterprise & IRD CBMS',
                        });
                      }}
                      className="inline-flex items-center justify-center h-11 px-5 rounded-lg bg-[#FFFFFF] border border-[#D8E1EE] hover:bg-[#F1F5F9] text-[#111827] text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
                    >
                      Submit Another Request
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleInquirySubmit} className="space-y-5">
                  <div className="pb-4 border-b border-[#E5ECF5]">
                    <h3 className="text-xl font-bold text-[#111827]">
                      Reserve your workshop cloud subdomain
                    </h3>
                    <p className="text-[13.5px] text-[#475569] mt-1">
                      Tell us about your service center to provision an isolated AutoCraft Pro tenant.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="sm:col-span-2">
                      <label
                        htmlFor="aware-company-name"
                        className="block text-xs font-semibold text-[#111827] mb-1.5"
                      >
                        Company / Workshop Name *
                      </label>
                      <input
                        id="aware-company-name"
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
                        className="w-full h-11 px-3.5 rounded-lg border border-[#D6DFEC] bg-white text-sm text-[#111827] placeholder-[#94A3B8] focus:outline-none focus:border-[#2450e6] focus:ring-2 focus:ring-[#2450e6]/15 transition"
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <label
                        htmlFor="aware-subdomain"
                        className="block text-xs font-semibold text-[#111827] mb-1.5"
                      >
                        Preferred Workspace URL *
                      </label>
                      <div className="flex items-center h-11 rounded-lg border border-[#D6DFEC] bg-white overflow-hidden focus-within:border-[#2450e6] focus-within:ring-2 focus-within:ring-[#2450e6]/15 transition">
                        <input
                          id="aware-subdomain"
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
                          className="flex-1 min-w-0 h-full px-3.5 font-mono text-sm text-[#111827] placeholder-[#94A3B8] outline-none bg-transparent"
                        />
                        <span className="h-full px-3.5 flex items-center bg-[#F1F5F9] border-l border-[#E2E8F0] font-mono text-xs text-[#475569] shrink-0">
                          .{APP_ROOT_DOMAIN}
                        </span>
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="aware-email"
                        className="block text-xs font-semibold text-[#111827] mb-1.5"
                      >
                        Primary Admin Work Email *
                      </label>
                      <input
                        id="aware-email"
                        type="email"
                        required
                        value={inquiryForm.adminEmail}
                        onChange={(e) =>
                          setInquiryForm((prev) => ({ ...prev, adminEmail: e.target.value }))
                        }
                        placeholder="admin@yourworkshop.com.np"
                        className="w-full h-11 px-3.5 rounded-lg border border-[#D6DFEC] bg-white text-sm text-[#111827] placeholder-[#94A3B8] focus:outline-none focus:border-[#2450e6] focus:ring-2 focus:ring-[#2450e6]/15 transition"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="aware-edition"
                        className="block text-xs font-semibold text-[#111827] mb-1.5"
                      >
                        Preferred Edition
                      </label>
                      <select
                        id="aware-edition"
                        value={inquiryForm.edition}
                        onChange={(e) =>
                          setInquiryForm((prev) => ({ ...prev, edition: e.target.value }))
                        }
                        className="w-full h-11 px-3.5 rounded-lg border border-[#D6DFEC] bg-white text-sm text-[#111827] focus:outline-none focus:border-[#2450e6] focus:ring-2 focus:ring-[#2450e6]/15 transition"
                      >
                        <option value="Full Enterprise & IRD CBMS">Full Enterprise &amp; IRD CBMS</option>
                        <option value="Operations & Parts Edition">Operations &amp; Parts Edition</option>
                      </select>
                    </div>
                  </div>

                  {inquiryError && (
                    <p role="alert" className="text-xs font-semibold text-[#DC2626]">
                      {inquiryError}
                    </p>
                  )}

                  <div className="pt-4 border-t border-[#E5ECF5] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="flex items-center gap-2 text-xs text-[#64748B]">
                      <Globe className="w-4 h-4 text-[#2450e6] shrink-0" />
                      <span>Already provisioned? Sign in with Workspace Login.</span>
                    </div>
                    <button
                      type="submit"
                      className="inline-flex items-center justify-center gap-2 h-11 px-6 rounded-lg bg-[#2450e6] hover:bg-[#1d42c4] text-white text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 shadow-[0_2px_10px_rgba(36,80,230,0.24)]"
                    >
                      <span>Request Provisioning</span>
                      <ArrowRight className="w-4 h-4 shrink-0" />
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Section 7: Clean Multi-Column Footer (Developer Login lives quietly here only) */}
      <footer className="bg-[#FFFFFF] pt-14 pb-10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-10 pb-12 border-b border-[#E8EDF5]">
            <div className="lg:col-span-5 space-y-3">
              <BrandLogo size="sm" />
              <p className="text-[13.5px] text-[#475569] leading-relaxed max-w-sm">
                Multi-tenant automotive workshop ERP connecting service bays, OEM spare parts inventory, customer garages, and Nepal IRD 13% VAT accounting.
              </p>
              <p className="text-xs text-[#64748B]">
                Kathmandu, Nepal · Dual Bikram Sambat &amp; A.D. Calendar
              </p>
            </div>

            <div className="lg:col-span-2 space-y-3">
              <h4 className="text-xs font-semibold text-[#111827]">Product</h4>
              <ul className="space-y-2 text-[13px] text-[#475569]">
                <li>
                  <a href="#how-it-works" className="hover:text-[#2450e6] transition-colors">
                    How It Works
                  </a>
                </li>
                <li>
                  <a href="#features" className="hover:text-[#2450e6] transition-colors">
                    Key Features
                  </a>
                </li>
                <li>
                  <a href="#editions" className="hover:text-[#2450e6] transition-colors">
                    Editions
                  </a>
                </li>
              </ul>
            </div>

            <div className="lg:col-span-3 space-y-3">
              <h4 className="text-xs font-semibold text-[#111827]">Workshops</h4>
              <ul className="space-y-2 text-[13px] text-[#475569]">
                <li>
                  <a href="#for-workshops" className="hover:text-[#2450e6] transition-colors">
                    Multi-Brand Service Centers
                  </a>
                </li>
                <li>
                  <a href="#faq" className="hover:text-[#2450e6] transition-colors">
                    Frequently Asked Questions
                  </a>
                </li>
                <li>
                  <a href="#onboarding" className="hover:text-[#2450e6] transition-colors">
                    Reserve a Subdomain
                  </a>
                </li>
              </ul>
            </div>

            <div className="lg:col-span-2 space-y-3">
              <h4 className="text-xs font-semibold text-[#111827]">Access</h4>
              <ul className="space-y-2 text-[13px] text-[#475569]">
                <li>
                  <button
                    type="button"
                    onClick={() => onOpenWorkspaceLogin()}
                    className="hover:text-[#2450e6] font-medium transition-colors cursor-pointer"
                  >
                    Workspace Login
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={onOpenDeveloperLogin}
                    className="hover:text-[#2450e6] transition-colors cursor-pointer"
                  >
                    Developer Login
                  </button>
                </li>
              </ul>
            </div>
          </div>

          <div className="pt-6 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-[#64748B]">
            <p>© {new Date().getFullYear()} AutoCraft Pro. Automotive Workshop ERP.</p>
            <p className="font-mono text-[11.5px]">*.{APP_ROOT_DOMAIN}</p>
          </div>
        </div>
      </footer>
    </div>
  );
};
