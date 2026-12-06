import React, { useState } from 'react';
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  FileSpreadsheet,
  Globe,
  Layers,
  Lock,
  Menu,
  Package,
  Receipt,
  ShieldCheck,
  Wrench,
  X,
} from 'lucide-react';
import heroWorkshopImg from '../../assets/images/hero_autocraft_workshop_1795661323683.jpg';
import diagnosticBayImg from '../../assets/images/feature_diagnostic_bay_1795661326164.jpg';
import { APP_ROOT_DOMAIN, normalizeCompanySlug } from '../../services/apiClient';
import { BrandLogo } from '../common/BrandLogo';

interface PublicWebsiteProps {
  onOpenWorkspaceLogin: (companyHint?: string) => void;
  onOpenDeveloperLogin: () => void;
}

export const PublicWebsite: React.FC<PublicWebsiteProps> = ({
  onOpenWorkspaceLogin,
  onOpenDeveloperLogin,
}) => {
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
      setInquiryError('Please provide a valid subdomain prefix (at least 2 letters or digits).');
      return;
    }
    if (!email.includes('@') || email.length < 5) {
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
    <div className="min-h-screen bg-[#FFFFFF] text-[#0F172A] font-sans selection:bg-[#2450e6] selection:text-white overflow-x-clip">
      {/* Top Navigation Bar — Pure White 3-Zone Enterprise Header */}
      <header className="sticky top-0 z-30 bg-[#FFFFFF] border-b border-[#E2E8F0]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4 lg:gap-8">
          {/* Zone 1: Brand Logo Only */}
          <a
            href="#top"
            className="flex items-center min-w-0 shrink-0 focus:outline-none"
            aria-label="Autocraft Pro Home"
          >
            <BrandLogo size="md" />
          </a>

          {/* Zone 2: Primary Website Navigation */}
          <nav className="hidden lg:flex items-center gap-7 text-sm font-medium text-[#475569]">
            <a
              href="#modules"
              className="hover:text-[#2450e6] transition-colors whitespace-nowrap shrink-0 py-1"
            >
              Modules
            </a>
            <a
              href="#architecture"
              className="hover:text-[#2450e6] transition-colors whitespace-nowrap shrink-0 py-1"
            >
              Architecture
            </a>
            <a
              href="#compliance"
              className="hover:text-[#2450e6] transition-colors whitespace-nowrap shrink-0 py-1"
            >
              IRD Compliance
            </a>
            <a
              href="#onboarding"
              className="hover:text-[#2450e6] transition-colors whitespace-nowrap shrink-0 py-1"
            >
              Onboarding
            </a>
          </nav>

          {/* Zone 3: Primary CTA + Mobile Menu Toggle */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              id="nav-btn-workspace-login"
              type="button"
              onClick={() => onOpenWorkspaceLogin()}
              className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[40px] rounded-lg bg-[#2450e6] hover:bg-[#1d42c4] text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <span>Workspace Login</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setMobileNavOpen((prev) => !prev)}
              aria-label={mobileNavOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={mobileNavOpen}
              className="lg:hidden inline-flex items-center justify-center min-w-[40px] min-h-[40px] rounded-lg border border-[#E2E8F0] bg-white text-[#0F172A] hover:bg-[#F4F6F9] transition-colors"
            >
              {mobileNavOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Mobile / Tablet Navigation Drawer */}
        {mobileNavOpen && (
          <nav className="lg:hidden border-t border-[#E2E8F0] bg-white px-4 py-3 space-y-1">
            {[
              { href: '#modules', label: 'Modules' },
              { href: '#architecture', label: 'Architecture' },
              { href: '#compliance', label: 'IRD Compliance' },
              { href: '#onboarding', label: 'Onboarding' },
            ].map((item) => (
              <a
                key={item.href}
                href={item.href}
                onClick={() => setMobileNavOpen(false)}
                className="flex items-center justify-between px-3 py-2.5 min-h-[44px] rounded-lg text-sm font-medium text-[#0F172A] hover:bg-[#F4F6F9] hover:text-[#2450e6] transition-colors"
              >
                <span>{item.label}</span>
                <ArrowRight className="w-3.5 h-3.5 text-[#64748B]" />
              </a>
            ))}
          </nav>
        )}
      </header>

      {/* Hero Section — Clean Enterprise ERP Split */}
      <section id="top" className="bg-[#F4F6F9] border-b border-[#E2E8F0]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16 lg:py-20">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-stretch">
            {/* Value Proposition Copy (6 columns) */}
            <div className="lg:col-span-6 flex flex-col justify-center space-y-6">
              <p className="text-xs font-semibold text-[#2450e6] tracking-wide">
                Multi-Brand Service Center ERP · Built for Nepal
              </p>

              <h1 className="text-3xl sm:text-4xl lg:text-[2.75rem] font-bold text-[#0F172A] tracking-tight leading-[1.15] [text-wrap:balance]">
                Every service bay, spare part, and IRD tax invoice in one unified ERP.
              </h1>

              <p className="text-sm sm:text-base text-[#475569] leading-relaxed max-w-xl">
                Deliver structured workshop control from vehicle intake to gate exit. Each dealership runs on a dedicated{' '}
                <span className="font-mono text-xs sm:text-sm text-[#2450e6] font-semibold">
                  &lt;company&gt;.{APP_ROOT_DOMAIN}
                </span>{' '}
                workspace linking job cards, inventory, customer garages, and Bikram Sambat accounting.
              </p>

              <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => onOpenWorkspaceLogin()}
                  className="inline-flex items-center justify-center gap-2 px-5 py-3 min-h-[44px] rounded-lg bg-[#2450e6] hover:bg-[#1d42c4] text-white text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
                >
                  <span>Login to Your Workspace</span>
                  <ArrowRight className="w-4 h-4" />
                </button>

                <a
                  href="#onboarding"
                  className="inline-flex items-center justify-center gap-2 px-5 py-3 min-h-[44px] rounded-lg border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-[#0F172A] text-sm font-semibold transition-colors whitespace-nowrap"
                >
                  <span>Request Onboarding</span>
                </a>
              </div>

              <div className="pt-2 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-[#475569] border-t border-[#E2E8F0]">
                <span>13% Nepal IRD VAT &amp; CBMS Ready</span>
                <span aria-hidden="true" className="text-[#CBD5E1]">·</span>
                <span>Isolated Cloud Subdomain</span>
                <span aria-hidden="true" className="text-[#CBD5E1]">·</span>
                <span>Role-Based Access Control</span>
              </div>
            </div>

            {/* Enterprise Workshop Visual (6 columns) */}
            <div className="lg:col-span-6">
              <div className="h-full rounded-xl overflow-hidden border border-[#E2E8F0] bg-white">
                <img
                  src={heroWorkshopImg}
                  alt="Modern multi-brand automotive service center bay running AutoCraft Pro operations"
                  referrerPolicy="no-referrer"
                  className="w-full h-[240px] sm:h-[360px] lg:h-full lg:min-h-[410px] object-cover object-center block"
                />
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Quantified Proof Strip (Full-Width 4-Column ERP Metrics) */}
      <section className="bg-[#FFFFFF] border-b border-[#E2E8F0]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-8 lg:divide-x lg:divide-[#E2E8F0]">
            <div className="lg:pr-6">
              <p className="text-2xl sm:text-3xl font-bold text-[#2450e6] font-mono tabular-nums">
                13% VAT
              </p>
              <p className="text-xs text-[#64748B] mt-1.5 leading-relaxed">
                Sequential IRD tax invoices, credit notes, and automatic double-entry GL posting
              </p>
            </div>
            <div className="lg:px-6">
              <p className="text-2xl sm:text-3xl font-bold text-[#2450e6] font-mono tabular-nums">
                B.S. / A.D.
              </p>
              <p className="text-xs text-[#64748B] mt-1.5 leading-relaxed">
                Synchronized Nepali Bikram Sambat dates and fiscal year document numbering
              </p>
            </div>
            <div className="lg:px-6">
              <p className="text-2xl sm:text-3xl font-bold text-[#2450e6] font-mono tabular-nums">
                5 Roles
              </p>
              <p className="text-xs text-[#64748B] mt-1.5 leading-relaxed">
                Admin, Advisor, Technician, Parts Manager, and Billing Cashier permission tiers
              </p>
            </div>
            <div className="lg:pl-6">
              <p className="text-2xl sm:text-3xl font-bold text-[#2450e6] font-mono tabular-nums">
                100% Isolated
              </p>
              <p className="text-xs text-[#64748B] mt-1.5 leading-relaxed">
                Dedicated company subdomain with tenant-scoped database security rules
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Core Workshop Modules (01–04 Structured Grid) */}
      <section id="modules" className="py-16 sm:py-20 bg-[#FFFFFF]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
          <div className="max-w-2xl space-y-2.5">
            <p className="text-xs font-semibold text-[#2450e6]">
              Integrated Service Operations
            </p>
            <h2 className="text-2xl sm:text-3xl font-bold text-[#0F172A] tracking-tight [text-wrap:balance]">
              Structured ERP workflows from vehicle intake to gate exit.
            </h2>
            <p className="text-sm sm:text-base text-[#475569] leading-relaxed">
              Replace scattered spreadsheets across reception, spare parts counters, and accounts with one auditable operational ledger.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-5">
            {/* Module 01 */}
            <div className="lg:col-span-7 bg-[#F4F6F9] border border-[#E2E8F0] rounded-xl p-6 sm:p-7 flex flex-col justify-between space-y-6">
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-mono font-semibold text-[#2450e6]">01. Workshop Floor</span>
                  <Wrench className="w-5 h-5 text-[#2450e6]" />
                </div>
                <h3 className="text-lg font-semibold text-[#0F172A]">
                  Job Cards, Bay Allocation &amp; Vehicle Gate Passes
                </h3>
                <p className="text-sm text-[#475569] leading-relaxed">
                  Capture multi-brand vehicle intake, assign service bays and technicians, issue spare parts directly to active jobs, and lock delivered job cards once billing and exit gate passes are cleared.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-4 border-t border-[#E2E8F0] text-xs">
                <div>
                  <span className="font-semibold text-[#0F172A] block">Bay Dispatch</span>
                  <span className="text-[#64748B]">Live lift occupancy</span>
                </div>
                <div>
                  <span className="font-semibold text-[#0F172A] block">Closure Lock</span>
                  <span className="text-[#64748B]">Admin-only reopen</span>
                </div>
                <div>
                  <span className="font-semibold text-[#0F172A] block">Pickup Alerts</span>
                  <span className="text-[#64748B]">SMS &amp; WhatsApp ready</span>
                </div>
              </div>
            </div>

            {/* Module 02 */}
            <div className="lg:col-span-5 bg-[#FFFFFF] border border-[#E2E8F0] rounded-xl p-6 sm:p-7 flex flex-col justify-between space-y-6">
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-mono font-semibold text-[#2450e6]">02. Inventory Control</span>
                  <Package className="w-5 h-5 text-[#2450e6]" />
                </div>
                <h3 className="text-lg font-semibold text-[#0F172A]">
                  Spare Parts Master &amp; OTC Counter
                </h3>
                <p className="text-sm text-[#475569] leading-relaxed">
                  Track OEM SKUs with barcode lookup, supplier directories, vendor purchase orders, parts quotations, over-the-counter sales, and controlled stock returns.
                </p>
              </div>
              <div className="pt-4 border-t border-[#E2E8F0] text-xs text-[#64748B] flex flex-wrap items-center justify-between gap-2">
                <span>Real-time stock deduction on issue</span>
                <span className="font-mono font-semibold text-[#2450e6]">SKU + HSN</span>
              </div>
            </div>

            {/* Module 03 */}
            <div className="lg:col-span-5 bg-[#FFFFFF] border border-[#E2E8F0] rounded-xl p-6 sm:p-7 flex flex-col justify-between space-y-6">
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-mono font-semibold text-[#2450e6]">03. Finance &amp; Tax</span>
                  <Receipt className="w-5 h-5 text-[#2450e6]" />
                </div>
                <h3 className="text-lg font-semibold text-[#0F172A]">
                  IRD 13% VAT Invoicing &amp; Double-Entry GL
                </h3>
                <p className="text-sm text-[#475569] leading-relaxed">
                  Issue CBMS-ready tax invoices or flexible manual sales registers with Fonepay, connectIPS, and cash settlement tracking, VAT registers, and automated Profit &amp; Loss ledgers.
                </p>
              </div>
              <div className="pt-4 border-t border-[#E2E8F0] text-xs text-[#64748B] flex flex-wrap items-center justify-between gap-2">
                <span>Trial Balance, P&amp;L &amp; VAT Ledger</span>
                <span className="font-mono font-semibold text-[#2450e6]">FY 2081/82</span>
              </div>
            </div>

            {/* Module 04 */}
            <div className="lg:col-span-7 bg-[#F4F6F9] border border-[#E2E8F0] rounded-xl p-6 sm:p-7 flex flex-col justify-between space-y-6">
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-mono font-semibold text-[#2450e6]">04. Customer &amp; BI</span>
                  <ShieldCheck className="w-5 h-5 text-[#2450e6]" />
                </div>
                <h3 className="text-lg font-semibold text-[#0F172A]">
                  Customer Garages, Warranty Claims &amp; BI Analytics
                </h3>
                <p className="text-sm text-[#475569] leading-relaxed">
                  Maintain complete service history per registration plate, manage OEM warranty claims and insurance approvals, and monitor technician efficiency, parts margins, and daily revenue.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-4 border-t border-[#E2E8F0] text-xs">
                <div>
                  <span className="font-semibold text-[#0F172A] block">Vehicle History</span>
                  <span className="text-[#64748B]">Odometer &amp; reminders</span>
                </div>
                <div>
                  <span className="font-semibold text-[#0F172A] block">OEM Claims</span>
                  <span className="text-[#64748B]">Approval lifecycle</span>
                </div>
                <div>
                  <span className="font-semibold text-[#0F172A] block">Workshop BI</span>
                  <span className="text-[#64748B]">Revenue &amp; bay metrics</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Dedicated Subdomain Isolation & Architecture Showcase */}
      <section id="architecture" className="py-16 sm:py-20 bg-[#F4F6F9] border-y border-[#E2E8F0]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-stretch">
            <div className="lg:col-span-6">
              <div className="h-full rounded-xl overflow-hidden border border-[#E2E8F0] bg-white">
                <img
                  src={diagnosticBayImg}
                  alt="Organized spare parts management and vehicle diagnostic inspection terminal"
                  referrerPolicy="no-referrer"
                  className="w-full h-[240px] sm:h-[360px] lg:h-full lg:min-h-[400px] object-cover object-center block"
                />
              </div>
            </div>

            <div className="lg:col-span-6 flex flex-col justify-center space-y-6">
              <p className="text-xs font-semibold text-[#2450e6]">
                Multi-Tenant Subdomain Architecture
              </p>
              <h2 className="text-2xl sm:text-3xl font-bold text-[#0F172A] tracking-tight leading-tight [text-wrap:balance]">
                Every workshop operates on its own isolated cloud subdomain.
              </h2>
              <p className="text-sm sm:text-base text-[#475569] leading-relaxed">
                When your company is provisioned by our platform engineering team, you receive a private URL such as{' '}
                <span className="font-mono font-semibold text-[#2450e6]">
                  lavish.{APP_ROOT_DOMAIN}
                </span>
                . Your PAN/VAT identity, staff permissions, customer database, and financial ledgers remain strictly separated from every other workshop.
              </p>

              <div className="space-y-4 pt-2 border-t border-[#E2E8F0]">
                <div className="flex items-start gap-3.5 pt-2">
                  <div className="w-8 h-8 rounded-lg bg-[#2450e6] text-white flex items-center justify-center shrink-0 mt-0.5">
                    <Globe className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-semibold text-[#0F172A]">
                      Company-Scoped Workspace Sign-In
                    </h3>
                    <p className="text-xs text-[#64748B] mt-0.5 leading-relaxed">
                      Enter your Company Name, Work Email, and Password to launch directly into your dedicated tenant workspace.
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-3.5">
                  <div className="w-8 h-8 rounded-lg bg-[#2450e6] text-white flex items-center justify-center shrink-0 mt-0.5">
                    <Lock className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-semibold text-[#0F172A]">
                      Tenant Admin Role &amp; Staff Governance
                    </h3>
                    <p className="text-xs text-[#64748B] mt-0.5 leading-relaxed">
                      Your assigned Workshop Admin configures staff accounts, role permissions, service rates, and bay setups inside Master Settings.
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-3.5">
                  <div className="w-8 h-8 rounded-lg bg-[#2450e6] text-white flex items-center justify-center shrink-0 mt-0.5">
                    <Layers className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-semibold text-[#0F172A]">
                      Monitored Cloud Storage &amp; Module Controls
                    </h3>
                    <p className="text-xs text-[#64748B] mt-0.5 leading-relaxed">
                      Real-time cloud synchronization with configurable ERP module licensing, storage quotas, and live technical support.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Nepal Compliance & Accounting Highlight — Primary #2450e6 Banner */}
      <section id="compliance" className="py-16 bg-[#2450e6] text-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            <div className="lg:col-span-7 space-y-3">
              <p className="text-xs font-semibold text-blue-100 tracking-wide">
                Engineered for Nepali Workshops
              </p>
              <h2 className="text-2xl sm:text-3xl font-bold tracking-tight [text-wrap:balance]">
                IRD CBMS Tax Invoicing, Bikram Sambat Calendar &amp; Local Digital Payments
              </h2>
              <p className="text-sm text-blue-100/90 leading-relaxed max-w-2xl">
                Every invoice prints with verified PAN/VAT registration, 13% VAT breakdown, synchronized B.S. &amp; A.D. dates, Fonepay / connectIPS / Cash settlement logs, and integrated vehicle exit gate passes.
              </p>
            </div>
            <div className="lg:col-span-5 flex flex-col sm:flex-row lg:justify-end gap-3">
              <button
                type="button"
                onClick={() => onOpenWorkspaceLogin()}
                className="inline-flex items-center justify-center gap-2 px-5 py-3 min-h-[44px] rounded-lg bg-white hover:bg-[#F4F6F9] text-[#2450e6] text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                <FileSpreadsheet className="w-4 h-4" />
                <span>Try Interactive Demo</span>
              </button>
              <a
                href="#onboarding"
                className="inline-flex items-center justify-center gap-2 px-5 py-3 min-h-[44px] rounded-lg border border-white/35 hover:bg-white/10 text-white text-sm font-semibold transition-colors whitespace-nowrap"
              >
                <span>Onboard Your Workshop</span>
              </a>
            </div>
          </div>
        </div>
      </section>

      {/* Client Onboarding Inquiry Section */}
      <section id="onboarding" className="py-16 sm:py-20 bg-[#FFFFFF]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-start">
            <div className="lg:col-span-5 space-y-4">
              <p className="text-xs font-semibold text-[#2450e6]">
                Managed Provisioning
              </p>
              <h2 className="text-2xl sm:text-3xl font-bold text-[#0F172A] tracking-tight [text-wrap:balance]">
                Ready to onboard your service center?
              </h2>
              <p className="text-sm text-[#475569] leading-relaxed">
                New client workspaces are provisioned directly by our platform engineering team to guarantee clean subdomain routing, PAN/VAT setup, and isolated database quotas.
              </p>
              <div className="pt-3 space-y-2.5 text-xs text-[#475569] border-t border-[#E2E8F0]">
                <div className="flex items-center gap-2 pt-1">
                  <Building2 className="w-4 h-4 text-[#2450e6] shrink-0" />
                  <span>Typical workspace provisioning completed within 1 business day</span>
                </div>
                <div className="flex items-center gap-2">
                  <Globe className="w-4 h-4 text-[#2450e6] shrink-0" />
                  <span>
                    Includes dedicated <span className="font-mono font-medium text-[#2450e6]">&lt;company&gt;.{APP_ROOT_DOMAIN}</span> workspace URL
                  </span>
                </div>
              </div>
            </div>

            <div className="lg:col-span-7 bg-[#F4F6F9] border border-[#E2E8F0] rounded-xl p-6 sm:p-8">
              {inquirySubmitted ? (
                <div className="space-y-4 py-4">
                  <div className="w-11 h-11 rounded-lg bg-emerald-50 border border-emerald-200 text-[#16A34A] flex items-center justify-center">
                    <CheckCircle2 className="w-6 h-6" />
                  </div>
                  <h3 className="text-lg font-semibold text-[#0F172A]">
                    Onboarding Request Recorded
                  </h3>
                  <p className="text-sm text-[#475569] leading-relaxed">
                    We have logged your onboarding request for{' '}
                    <strong className="text-[#0F172A]">{inquirySubmitted.companyName}</strong> at{' '}
                    <span className="font-mono font-semibold text-[#2450e6]">
                      {inquirySubmitted.subdomain}.{APP_ROOT_DOMAIN}
                    </span>
                    . Our platform team will provision your tenant and notify{' '}
                    <strong className="text-[#0F172A]">{inquirySubmitted.adminEmail}</strong>.
                  </p>
                  <div className="flex flex-wrap items-center gap-3 pt-2">
                    <button
                      type="button"
                      onClick={() => onOpenWorkspaceLogin()}
                      className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#2450e6] hover:bg-[#1d42c4] text-white text-xs font-semibold transition-colors cursor-pointer"
                    >
                      <span>Open Workspace Login</span>
                      <ArrowRight className="w-3.5 h-3.5" />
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
                      className="px-4 py-2.5 rounded-lg border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-xs font-semibold text-[#0F172A] cursor-pointer"
                    >
                      Submit Another Inquiry
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleInquirySubmit} className="space-y-4 text-xs">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="sm:col-span-2">
                      <label className="block font-semibold text-[#0F172A] mb-1.5">
                        Company / Workshop Name *
                      </label>
                      <input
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
                        placeholder="e.g. Lavish Mobility Pvt. Ltd."
                        className="w-full px-3.5 py-2.5 min-h-[42px] rounded-lg border border-[#CBD5E1] bg-white text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#2450e6]"
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <label className="block font-semibold text-[#0F172A] mb-1.5">
                        Preferred Workspace Subdomain *
                      </label>
                      <div className="flex items-center rounded-lg border border-[#CBD5E1] bg-white overflow-hidden focus-within:ring-2 focus-within:ring-[#2450e6]">
                        <input
                          type="text"
                          required
                          value={inquiryForm.desiredSubdomain}
                          onChange={(e) => {
                            setDesiredSubdomainManuallyEdited(true);
                            setInquiryForm((prev) => ({
                              ...prev,
                              desiredSubdomain: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''),
                            }));
                          }}
                          placeholder="lavish"
                          className="flex-1 min-w-0 px-3 sm:px-3.5 py-2.5 min-h-[42px] font-mono text-[#0F172A] outline-none bg-transparent"
                        />
                        <span className="px-2.5 sm:px-3 py-2.5 min-h-[42px] flex items-center bg-[#F4F6F9] border-l border-[#CBD5E1] font-mono text-[10px] sm:text-xs text-[#64748B] shrink-0">
                          .{APP_ROOT_DOMAIN}
                        </span>
                      </div>
                    </div>

                    <div>
                      <label className="block font-semibold text-[#0F172A] mb-1.5">
                        Primary Admin Work Email *
                      </label>
                      <input
                        type="email"
                        required
                        value={inquiryForm.adminEmail}
                        onChange={(e) =>
                          setInquiryForm((prev) => ({ ...prev, adminEmail: e.target.value }))
                        }
                        placeholder="admin@yourworkshop.com.np"
                        className="w-full px-3.5 py-2.5 min-h-[42px] rounded-lg border border-[#CBD5E1] bg-white text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#2450e6]"
                      />
                    </div>

                    <div>
                      <label className="block font-semibold text-[#0F172A] mb-1.5">
                        City / Service Capacity
                      </label>
                      <select
                        value={inquiryForm.bayCount}
                        onChange={(e) =>
                          setInquiryForm((prev) => ({ ...prev, bayCount: e.target.value }))
                        }
                        className="w-full px-3.5 py-2.5 min-h-[42px] rounded-lg border border-[#CBD5E1] bg-white text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#2450e6]"
                      >
                        <option value="1–5 Service Bays">1–5 Service Bays</option>
                        <option value="6–15 Service Bays">6–15 Service Bays</option>
                        <option value="16+ Bays / Multi-Branch">16+ Bays / Multi-Branch</option>
                      </select>
                    </div>
                  </div>

                  {inquiryError && (
                    <p className="text-xs font-semibold text-[#DC2626]">{inquiryError}</p>
                  )}

                  <div className="pt-2 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <span className="text-[11px] text-[#64748B]">
                      Already onboarded? Use Workspace Login in the top bar.
                    </span>
                    <button
                      type="submit"
                      className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 min-h-[42px] rounded-lg bg-[#2450e6] hover:bg-[#1d42c4] text-white text-xs font-semibold transition-colors cursor-pointer"
                    >
                      <span>Request Tenant Provisioning</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Pure White Quiet Platform Footer */}
      <footer className="bg-[#FFFFFF] border-t border-[#E2E8F0] py-7 sm:py-8">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[#64748B]">
          <div className="flex items-center justify-center sm:justify-start">
            <BrandLogo size="sm" />
          </div>

          <div className="flex items-center gap-6">
            <button
              type="button"
              onClick={() => onOpenWorkspaceLogin()}
              className="py-1.5 min-h-[36px] hover:text-[#2450e6] font-medium transition-colors cursor-pointer whitespace-nowrap"
            >
              Workspace Login
            </button>
            <button
              type="button"
              onClick={onOpenDeveloperLogin}
              className="py-1.5 min-h-[36px] hover:text-[#2450e6] font-medium transition-colors cursor-pointer whitespace-nowrap"
            >
              Developer Login
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
};
