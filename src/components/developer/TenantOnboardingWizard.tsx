import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  MailCheck,
  Plus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  ALL_TENANT_MODULES,
  APP_ROOT_DOMAIN,
  CreateTenantPayload,
  DEFAULT_ENABLED_MODULES,
  enforceModuleDependencies,
  normalizeCompanySlug,
  ONBOARDING_DEFAULT_MODULES,
  TenantModuleKey,
  toggleTenantModuleWithDependencies,
} from '../../services/apiClient';
import {
  AUTOMOTIVE_BRAND_CATALOG,
  FEATURE_FLAG_PRESETS,
  TenantOnboardingProfile,
} from '../../services/developerPortalStore';

interface TenantOnboardingWizardProps {
  isOpen: boolean;
  isSaving: boolean;
  onClose: () => void;
  onProvisionTenant: (
    payload: CreateTenantPayload,
    onboardingProfile: TenantOnboardingProfile
  ) => Promise<void>;
  onValidationError: (msg: string) => void;
}

function generateStrongPassword(length = 14): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#$%&*';
  const all = upper + lower + digits + symbols;
  const pick = (pool: string) => {
    if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
      const arr = new Uint32Array(1);
      window.crypto.getRandomValues(arr);
      return pool[arr[0] % pool.length];
    }
    return pool[Math.floor(Math.random() * pool.length)];
  };
  const chars = [pick(upper), pick(lower), pick(digits), pick(symbols)];
  while (chars.length < length) chars.push(pick(all));
  for (let i = chars.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

const WIZARD_STEPS = [
  { id: 1, label: '1. Workshop & Tenant' },
  { id: 2, label: '2. Brands & Branches' },
  { id: 3, label: '3. Users & Roles' },
  { id: 4, label: '4. Financial Settings' },
  { id: 5, label: '5. Modules & Checklist' },
] as const;

export const TenantOnboardingWizard: React.FC<TenantOnboardingWizardProps> = ({
  isOpen,
  isSaving,
  onClose,
  onProvisionTenant,
  onValidationError,
}) => {
  const [step, setStep] = useState<number>(1);
  const [subdomainManuallyEdited, setSubdomainManuallyEdited] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [confirmPassword, setConfirmPassword] = useState('');

  // Step 1: Register Workshop & Tenant
  const [companyName, setCompanyName] = useState('');
  const [subdomain, setSubdomain] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [city, setCity] = useState('Kathmandu');
  const [address, setAddress] = useState('');
  const [contactNumber, setContactNumber] = useState('');

  // Step 2: Automotive Brands & Branches
  const [assignedBrands, setAssignedBrands] = useState<string[]>([
    'Hyundai',
    'Toyota',
    'Multi-Brand Universal',
  ]);
  const [branches, setBranches] = useState<TenantOnboardingProfile['branches']>([
    {
      id: 'br_main',
      name: 'Main Service Centre',
      city: 'Kathmandu',
      bayCount: 8,
      managerName: 'Workshop Manager',
    },
  ]);

  // Step 3: Users & Permissions
  const [maxStaffUsers, setMaxStaffUsers] = useState<number>(25);
  const [initialStaff, setInitialStaff] = useState<TenantOnboardingProfile['initialStaff']>([
    {
      id: 'st_advisor',
      name: 'Primary Service Advisor',
      email: '',
      role: 'Service Advisor',
      permissionsSummary: 'Job cards, vehicle intake, customer garages',
    },
    {
      id: 'st_parts',
      name: 'Parts Store In-Charge',
      email: '',
      role: 'Parts Manager',
      permissionsSummary: 'Spare parts inventory, POs & OTC counter sales',
    },
  ]);

  // Step 4: Financial Settings & Quotas
  const [panVatNumber, setPanVatNumber] = useState('');
  const [fiscalYear, setFiscalYear] = useState('2081/2082');
  const [defaultVatRate, setDefaultVatRate] = useState<number>(13);
  const [invoicePrefix, setInvoicePrefix] = useState('TAX-');
  const [coaPreset, setCoaPreset] = useState<
    'Nepal IRD Standard' | 'Multi-Branch Consolidated' | 'EV & Dealership'
  >('Nepal IRD Standard');
  const [storageQuotaMb, setStorageQuotaMb] = useState<number>(2048);
  const [bandwidthQuotaGb, setBandwidthQuotaGb] = useState<number>(100);

  // Step 5: Modules & Internal Notes
  const [enabledModules, setEnabledModules] = useState<TenantModuleKey[]>([
    ...ONBOARDING_DEFAULT_MODULES,
  ]);
  const [notes, setNotes] = useState('');

  const checklistItems = useMemo(() => {
    const hasWorkshop = companyName.trim().length >= 2 && subdomain.trim().length >= 2;
    const hasAdminCreds =
      adminEmail.includes('@') && adminPassword.length >= 8 && adminPassword === confirmPassword;
    const hasBrands = assignedBrands.length > 0;
    const hasBranches = branches.length > 0 && branches.every((b) => b.name.trim().length > 0);
    const hasFinancials = fiscalYear.trim().length > 0 && defaultVatRate >= 0;
    const hasModules = enabledModules.length > 0;

    return [
      { id: 'chk_1', label: 'Register new workshop legal identity & contact details', completed: hasWorkshop },
      { id: 'chk_2', label: 'Create isolated workshop tenant subdomain & credentials', completed: hasWorkshop && hasAdminCreds },
      { id: 'chk_3', label: 'Assign automotive brands for service & spare parts catalog', completed: hasBrands },
      { id: 'chk_4', label: 'Configure workshop branches & service bay capacity', completed: hasBranches },
      { id: 'chk_5', label: 'Set up Tenant Admin, staff roster & RBAC permissions', completed: hasAdminCreds && maxStaffUsers >= 1 },
      { id: 'chk_6', label: 'Configure financial settings (PAN/VAT, Nepal 13% VAT, Fiscal Year, CoA)', completed: hasFinancials },
      { id: 'chk_7', label: 'Activate tenant ERP modules & feature flags', completed: hasModules },
      { id: 'chk_8', label: 'Post-launch: Complete legacy DMS data migration (optional)', completed: false },
    ];
  }, [
    companyName,
    subdomain,
    adminEmail,
    adminPassword,
    confirmPassword,
    assignedBrands,
    branches,
    maxStaffUsers,
    fiscalYear,
    defaultVatRate,
    enabledModules,
  ]);

  const completedChecklistCount = checklistItems.filter((c) => c.completed).length;
  const readinessPct = Math.round((completedChecklistCount / checklistItems.length) * 100);

  if (!isOpen) return null;

  const toggleBrand = (brand: string) => {
    setAssignedBrands((prev) =>
      prev.includes(brand) ? prev.filter((b) => b !== brand) : [...prev, brand]
    );
  };

  const toggleModule = (modKey: TenantModuleKey) => {
    setEnabledModules((prev) => toggleTenantModuleWithDependencies(prev, modKey));
  };

  const validateStep1 = (): boolean => {
    if (companyName.trim().length < 2) {
      onValidationError('Please enter a Company / Workshop Name (at least 2 characters).');
      return false;
    }
    if (subdomain.trim().length < 2) {
      onValidationError('Please provide a valid workspace subdomain.');
      return false;
    }
    if (!adminEmail.includes('@')) {
      onValidationError('Please provide a valid Tenant Admin Work Email.');
      return false;
    }
    if (adminPassword.length < 8) {
      onValidationError('Tenant Admin password must be at least 8 characters long.');
      return false;
    }
    if (adminPassword !== confirmPassword) {
      onValidationError('Tenant Admin password and Confirm Password do not match.');
      return false;
    }
    return true;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validateStep1()) {
      setStep(1);
      return;
    }
    const cleanSub = subdomain.trim().toLowerCase().replace(/[^a-z0-9-]/g, '');
    const nowIso = new Date().toISOString();

    const summaryNote = [
      notes.trim(),
      `Brands: ${assignedBrands.slice(0, 6).join(', ')}`,
      `Branches: ${branches.map((b) => `${b.name} (${b.bayCount} bays)`).join('; ')}`,
      `CoA: ${coaPreset} | Prefix: ${invoicePrefix} | VAT: ${defaultVatRate}%`,
    ]
      .filter(Boolean)
      .join(' · ')
      .slice(0, 490);

    const payload: CreateTenantPayload = {
      companyName: companyName.trim(),
      subdomain: cleanSub,
      adminEmail: adminEmail.trim().toLowerCase(),
      adminPassword,
      panVatNumber: panVatNumber.trim(),
      city: city.trim() || 'Kathmandu',
      address: address.trim(),
      contactNumber: contactNumber.trim(),
      fiscalYear: fiscalYear.trim() || '2081/2082',
      storageQuotaMb,
      bandwidthQuotaGb,
      maxStaffUsers,
      enabledModules: enforceModuleDependencies(enabledModules),
      notes: summaryNote,
    };

    const onboardingProfile: TenantOnboardingProfile = {
      subdomain: cleanSub,
      assignedBrands,
      branches,
      initialStaff: [
        {
          id: 'st_admin_primary',
          name: `${companyName.trim()} Admin`,
          email: adminEmail.trim().toLowerCase(),
          role: 'Admin',
          permissionsSummary: 'Full workspace control & staff provisioning',
        },
        ...initialStaff.filter((s) => s.name.trim().length > 0),
      ],
      financialConfig: {
        currency: 'NPR',
        defaultVatRate,
        invoicePrefix: invoicePrefix.trim() || 'TAX-',
        fiscalYear: fiscalYear.trim() || '2081/2082',
        panVatNumber: panVatNumber.trim(),
        coaPreset,
      },
      checklist: checklistItems.map((c) => ({
        ...c,
        completedAt: c.completed ? nowIso : undefined,
      })),
      updatedAt: nowIso,
    };

    await onProvisionTenant(payload, onboardingProfile);
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#0F172A]/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-3xl bg-white rounded-2xl shadow-2xl border border-[#E2E8F0] overflow-hidden max-h-[92vh] flex flex-col">
        {/* Header */}
        <div className="bg-[#0F3D5E] text-white px-5 py-4 flex items-center justify-between shrink-0">
          <div className="flex items-center space-x-2.5">
            <Building2 className="w-4 h-4 text-[#0EA5E9]" />
            <div>
              <h3 className="text-sm font-bold">New Workshop Onboarding &amp; Tenant Provisioning</h3>
              <p className="text-[11px] text-sky-200/90">
                End-to-end launch wizard — subdomain, brands, branches, staff roles, financial rules &amp; module flags
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-sky-200 hover:text-white p-1 cursor-pointer"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Step Navigation Bar */}
        <div className="px-5 py-3 bg-[#F8FAFC] border-b border-[#E2E8F0] flex items-center justify-between gap-2 overflow-x-auto shrink-0">
          <div className="flex items-center gap-1.5">
            {WIZARD_STEPS.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setStep(s.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition whitespace-nowrap cursor-pointer ${
                  step === s.id
                    ? 'bg-[#0F3D5E] text-white'
                    : 'bg-white border border-[#E2E8F0] text-[#475569] hover:text-[#0F172A]'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>
          <span className="text-[11px] font-mono font-semibold text-[#0284C7] whitespace-nowrap tabular-nums">
            {readinessPct}% ready
          </span>
        </div>

        {/* Body */}
        <form onSubmit={handleSubmit} className="p-5 space-y-5 text-xs overflow-y-auto flex-1">
          {/* STEP 1: REGISTER NEW WORKSHOP & CREATE TENANT */}
          {step === 1 && (
            <div className="space-y-4">
              <div className="p-3 rounded-xl bg-sky-50 border border-sky-200 text-[#0F3D5E] flex items-start space-x-2.5">
                <MailCheck className="w-4 h-4 text-[#0284C7] shrink-0 mt-0.5" />
                <p className="text-[11px] leading-relaxed">
                  Provisions an isolated tenant workspace on <strong>.{APP_ROOT_DOMAIN}</strong> with a password-protected Tenant Admin account and automatic email verification dispatch.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="sm:col-span-2">
                  <label className="block font-semibold text-[#0F172A] mb-1">
                    Company / Workshop Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={companyName}
                    onChange={(e) => {
                      const val = e.target.value;
                      setCompanyName(val);
                      if (!subdomainManuallyEdited) {
                        setSubdomain(normalizeCompanySlug(val));
                      }
                    }}
                    placeholder="e.g. Pokhara EV Service Centre"
                    className="w-full px-3 py-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0EA5E9]"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block font-semibold text-[#0F172A] mb-1">
                    Workspace Subdomain *
                  </label>
                  <div className="flex items-center rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] overflow-hidden focus-within:ring-2 focus-within:ring-[#0EA5E9] focus-within:bg-white">
                    <input
                      type="text"
                      required
                      value={subdomain}
                      onChange={(e) => {
                        setSubdomainManuallyEdited(true);
                        setSubdomain(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''));
                      }}
                      placeholder="pokhara-ev"
                      className="flex-1 px-3 py-2 bg-transparent font-mono outline-none"
                    />
                    <span className="px-3 py-2 bg-[#F1F5F9] border-l border-[#E2E8F0] font-mono text-[#64748B]">
                      .{APP_ROOT_DOMAIN}
                    </span>
                  </div>
                </div>

                <div className="sm:col-span-2">
                  <label className="block font-semibold text-[#0F172A] mb-1">
                    Tenant Admin Work Email *
                  </label>
                  <input
                    type="email"
                    required
                    value={adminEmail}
                    onChange={(e) => setAdminEmail(e.target.value)}
                    placeholder="admin@pokharaev.com.np"
                    className="w-full px-3 py-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0EA5E9]"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block font-semibold text-[#0F172A]">
                      Tenant Admin Password *
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        const pwd = generateStrongPassword(14);
                        setAdminPassword(pwd);
                        setConfirmPassword(pwd);
                        setShowPassword(true);
                      }}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0284C7] hover:text-[#0F3D5E] cursor-pointer"
                    >
                      <Sparkles className="w-3 h-3" />
                      <span>Generate</span>
                    </button>
                  </div>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={8}
                      value={adminPassword}
                      onChange={(e) => setAdminPassword(e.target.value)}
                      placeholder="Minimum 8 characters"
                      autoComplete="new-password"
                      className="w-full px-3 pr-9 py-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0EA5E9] font-mono"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#64748B] hover:text-[#0F172A] p-0.5 cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block font-semibold text-[#0F172A] mb-1">
                    Confirm Admin Password *
                  </label>
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={8}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter password"
                    autoComplete="new-password"
                    className="w-full px-3 py-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0EA5E9] font-mono"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-[#0F172A] mb-1">Primary City</label>
                  <input
                    type="text"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    placeholder="Kathmandu"
                    className="w-full px-3 py-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0EA5E9]"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-[#0F172A] mb-1">Contact Phone</label>
                  <input
                    type="text"
                    value={contactNumber}
                    onChange={(e) => setContactNumber(e.target.value)}
                    placeholder="+977-1-4378912"
                    className="w-full px-3 py-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0EA5E9]"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block font-semibold text-[#0F172A] mb-1">Street Address</label>
                  <input
                    type="text"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="Ring Road, Sukedhara-04"
                    className="w-full px-3 py-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0EA5E9]"
                  />
                </div>
              </div>
            </div>
          )}

          {/* STEP 2: ASSIGN AUTOMOTIVE BRANDS & CONFIGURE BRANCHES */}
          {step === 2 && (
            <div className="space-y-5">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h4 className="font-bold text-[#0F172A]">
                    Assign Automotive Brands ({assignedBrands.length} selected)
                  </h4>
                  <button
                    type="button"
                    onClick={() => setAssignedBrands([...AUTOMOTIVE_BRAND_CATALOG])}
                    className="text-[11px] font-semibold text-[#0284C7] hover:underline cursor-pointer"
                  >
                    Select All Brands
                  </button>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2">
                  {AUTOMOTIVE_BRAND_CATALOG.map((brand) => {
                    const active = assignedBrands.includes(brand);
                    return (
                      <button
                        key={brand}
                        type="button"
                        onClick={() => toggleBrand(brand)}
                        className={`px-2.5 py-2 rounded-lg border text-xs font-medium text-left transition cursor-pointer truncate ${
                          active
                            ? 'bg-[#0F3D5E] text-white border-[#0F3D5E]'
                            : 'bg-[#F8FAFC] text-[#475569] border-[#E2E8F0] hover:bg-white'
                        }`}
                      >
                        {brand}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-3 pt-3 border-t border-[#E2E8F0]">
                <div className="flex items-center justify-between">
                  <h4 className="font-bold text-[#0F172A]">
                    Configure Workshop Branches ({branches.length})
                  </h4>
                  <button
                    type="button"
                    onClick={() =>
                      setBranches((prev) => [
                        ...prev,
                        {
                          id: `br_${Date.now()}`,
                          name: `Branch ${prev.length + 1}`,
                          city: city || 'Kathmandu',
                          bayCount: 6,
                          managerName: '',
                        },
                      ])
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-[11px] font-semibold text-[#0F3D5E] cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Branch</span>
                  </button>
                </div>

                <div className="space-y-2.5">
                  {branches.map((br, idx) => (
                    <div
                      key={br.id}
                      className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 p-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC]"
                    >
                      <div className="sm:col-span-4">
                        <label className="block text-[10px] font-semibold text-[#64748B] mb-1">
                          Branch Name
                        </label>
                        <input
                          type="text"
                          value={br.name}
                          onChange={(e) =>
                            setBranches((prev) =>
                              prev.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x))
                            )
                          }
                          className="w-full px-2.5 py-1.5 rounded-md border border-[#CBD5E1] bg-white"
                        />
                      </div>
                      <div className="sm:col-span-3">
                        <label className="block text-[10px] font-semibold text-[#64748B] mb-1">
                          City
                        </label>
                        <input
                          type="text"
                          value={br.city}
                          onChange={(e) =>
                            setBranches((prev) =>
                              prev.map((x, i) => (i === idx ? { ...x, city: e.target.value } : x))
                            )
                          }
                          className="w-full px-2.5 py-1.5 rounded-md border border-[#CBD5E1] bg-white"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-[10px] font-semibold text-[#64748B] mb-1">
                          Service Bays
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={100}
                          value={br.bayCount}
                          onChange={(e) =>
                            setBranches((prev) =>
                              prev.map((x, i) =>
                                i === idx ? { ...x, bayCount: Math.max(1, Number(e.target.value) || 1) } : x
                              )
                            )
                          }
                          className="w-full px-2.5 py-1.5 rounded-md border border-[#CBD5E1] bg-white font-mono"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-[10px] font-semibold text-[#64748B] mb-1">
                          Manager
                        </label>
                        <input
                          type="text"
                          value={br.managerName}
                          onChange={(e) =>
                            setBranches((prev) =>
                              prev.map((x, i) =>
                                i === idx ? { ...x, managerName: e.target.value } : x
                              )
                            )
                          }
                          placeholder="Name"
                          className="w-full px-2.5 py-1.5 rounded-md border border-[#CBD5E1] bg-white"
                        />
                      </div>
                      <div className="sm:col-span-1 flex items-end justify-end">
                        {branches.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setBranches((prev) => prev.filter((_, i) => i !== idx))}
                            className="p-1.5 rounded-md text-[#DC2626] hover:bg-red-50 cursor-pointer"
                            title="Remove branch"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* STEP 3: SET UP USERS & PERMISSIONS */}
          {step === 3 && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h4 className="font-bold text-[#0F172A]">Initial Workshop Users &amp; RBAC Seat Limit</h4>
                  <p className="text-[11px] text-[#64748B] mt-0.5">
                    The Tenant Admin ({adminEmail || 'not set yet'}) receives full administrative control and can manage additional staff inside Master Settings.
                  </p>
                </div>
                <div className="w-40">
                  <label className="block text-[10px] font-semibold text-[#64748B] mb-1">
                    Max Staff Accounts
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={500}
                    value={maxStaffUsers}
                    onChange={(e) => setMaxStaffUsers(Math.max(1, Number(e.target.value) || 25))}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-[#CBD5E1] font-mono"
                  />
                </div>
              </div>

              <div className="space-y-2.5">
                {initialStaff.map((st, idx) => (
                  <div
                    key={st.id}
                    className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 p-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC]"
                  >
                    <div className="sm:col-span-3">
                      <label className="block text-[10px] font-semibold text-[#64748B] mb-1">
                        Staff Name
                      </label>
                      <input
                        type="text"
                        value={st.name}
                        onChange={(e) =>
                          setInitialStaff((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x))
                          )
                        }
                        className="w-full px-2.5 py-1.5 rounded-md border border-[#CBD5E1] bg-white"
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <label className="block text-[10px] font-semibold text-[#64748B] mb-1">
                        Work Email
                      </label>
                      <input
                        type="email"
                        value={st.email}
                        onChange={(e) =>
                          setInitialStaff((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, email: e.target.value } : x))
                          )
                        }
                        placeholder="staff@workshop.com.np"
                        className="w-full px-2.5 py-1.5 rounded-md border border-[#CBD5E1] bg-white"
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <label className="block text-[10px] font-semibold text-[#64748B] mb-1">
                        RBAC Role
                      </label>
                      <select
                        value={st.role}
                        onChange={(e) =>
                          setInitialStaff((prev) =>
                            prev.map((x, i) =>
                              i === idx
                                ? {
                                    ...x,
                                    role: e.target.value as TenantOnboardingProfile['initialStaff'][0]['role'],
                                  }
                                : x
                            )
                          )
                        }
                        className="w-full px-2.5 py-1.5 rounded-md border border-[#CBD5E1] bg-white"
                      >
                        <option value="Service Advisor">Service Advisor</option>
                        <option value="Parts Manager">Parts Manager</option>
                        <option value="Billing Cashier">Billing Cashier</option>
                        <option value="Technician">Technician</option>
                        <option value="Admin">Co-Admin</option>
                      </select>
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-[10px] font-semibold text-[#64748B] mb-1">
                        Scope
                      </label>
                      <input
                        type="text"
                        value={st.permissionsSummary}
                        onChange={(e) =>
                          setInitialStaff((prev) =>
                            prev.map((x, i) =>
                              i === idx ? { ...x, permissionsSummary: e.target.value } : x
                            )
                          )
                        }
                        className="w-full px-2.5 py-1.5 rounded-md border border-[#CBD5E1] bg-white"
                      />
                    </div>
                    <div className="sm:col-span-1 flex items-end justify-end">
                      <button
                        type="button"
                        onClick={() => setInitialStaff((prev) => prev.filter((_, i) => i !== idx))}
                        className="p-1.5 rounded-md text-[#DC2626] hover:bg-red-50 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}

                <button
                  type="button"
                  onClick={() =>
                    setInitialStaff((prev) => [
                      ...prev,
                      {
                        id: `st_${Date.now()}`,
                        name: '',
                        email: '',
                        role: 'Billing Cashier',
                        permissionsSummary: 'IRD tax invoicing & cashier daybook',
                      },
                    ])
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-dashed border-[#CBD5E1] text-xs font-semibold text-[#0F3D5E] hover:bg-[#F8FAFC] cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Initial Staff Account</span>
                </button>
              </div>
            </div>
          )}

          {/* STEP 4: FINANCIAL SETTINGS & INFRASTRUCTURE QUOTAS */}
          {step === 4 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block font-semibold text-[#0F172A] mb-1">
                  Nepal PAN / VAT Registration No.
                </label>
                <input
                  type="text"
                  value={panVatNumber}
                  onChange={(e) => setPanVatNumber(e.target.value)}
                  placeholder="609812453"
                  className="w-full px-3 py-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] focus:bg-white font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-[#0F172A] mb-1">Nepal Fiscal Year</label>
                <input
                  type="text"
                  value={fiscalYear}
                  onChange={(e) => setFiscalYear(e.target.value)}
                  placeholder="2081/2082"
                  className="w-full px-3 py-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] focus:bg-white font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-[#0F172A] mb-1">
                  Default VAT Rate (%)
                </label>
                <input
                  type="number"
                  min={0}
                  max={30}
                  value={defaultVatRate}
                  onChange={(e) => setDefaultVatRate(Number(e.target.value) || 0)}
                  className="w-full px-3 py-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] focus:bg-white font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-[#0F172A] mb-1">
                  IRD Tax Invoice Number Prefix
                </label>
                <input
                  type="text"
                  value={invoicePrefix}
                  onChange={(e) => setInvoicePrefix(e.target.value.toUpperCase())}
                  placeholder="TAX-"
                  className="w-full px-3 py-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] focus:bg-white font-mono"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-semibold text-[#0F172A] mb-1">
                  Chart of Accounts (GL) Preset
                </label>
                <select
                  value={coaPreset}
                  onChange={(e) =>
                    setCoaPreset(
                      e.target.value as
                        | 'Nepal IRD Standard'
                        | 'Multi-Branch Consolidated'
                        | 'EV & Dealership'
                    )
                  }
                  className="w-full px-3 py-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] focus:bg-white"
                >
                  <option value="Nepal IRD Standard">Nepal IRD Standard (13% VAT + Parts/Labor Split)</option>
                  <option value="Multi-Branch Consolidated">Multi-Branch Consolidated GL</option>
                  <option value="EV & Dealership">EV &amp; Authorized Dealership GL</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-[#0F172A] mb-1">Storage Quota (MB)</label>
                <input
                  type="number"
                  min={64}
                  max={102400}
                  value={storageQuotaMb}
                  onChange={(e) => setStorageQuotaMb(Number(e.target.value) || 2048)}
                  className="w-full px-3 py-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] focus:bg-white font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-[#0F172A] mb-1">
                  Bandwidth Quota (GB / mo)
                </label>
                <input
                  type="number"
                  min={5}
                  max={10240}
                  value={bandwidthQuotaGb}
                  onChange={(e) => setBandwidthQuotaGb(Number(e.target.value) || 100)}
                  className="w-full px-3 py-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] focus:bg-white font-mono"
                />
              </div>
            </div>
          )}

          {/* STEP 5: ACTIVATE MODULES & ONBOARDING CHECKLIST */}
          {step === 5 && (
            <div className="space-y-5">
              {/* Quick Module Presets */}
              <div className="space-y-2">
                <p className="font-bold text-[#0F172A]">Quick Module Activation Presets</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {FEATURE_FLAG_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => setEnabledModules(enforceModuleDependencies(preset.modules))}
                      className="p-2.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] hover:bg-sky-50/60 hover:border-[#0EA5E9] text-left transition cursor-pointer"
                    >
                      <p className="font-semibold text-[#0F172A]">{preset.name}</p>
                      <p className="text-[10px] text-[#64748B] mt-0.5">{preset.description}</p>
                    </button>
                  ))}
                </div>
              </div>

              {/* Granular Module Checkboxes */}
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-bold text-[#0F172A]">
                      Modules Checklist ({enabledModules.length} / {ALL_TENANT_MODULES.length})
                    </p>
                    <p className="text-[11px] text-[#64748B]">
                      Job Cards &amp; Bays is mandatory by default. Selecting Invoicing &amp; IRD Tax automatically enables GL &amp; VAT Ledger.
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => setEnabledModules([...ONBOARDING_DEFAULT_MODULES])}
                      className="text-[11px] font-semibold text-[#64748B] hover:text-[#0F172A] hover:underline cursor-pointer"
                    >
                      Default Only
                    </button>
                    <button
                      type="button"
                      onClick={() => setEnabledModules([...DEFAULT_ENABLED_MODULES])}
                      className="text-[11px] font-semibold text-[#0284C7] hover:underline cursor-pointer"
                    >
                      Enable All
                    </button>
                  </div>
                </div>

                {/* Live Billing Architecture Indicator */}
                {enabledModules.includes('billing') ? (
                  <div className="p-3 rounded-lg border border-sky-200 bg-sky-50/80 text-[11px] text-[#0F3D5E]">
                    <p className="font-bold">CBMS / IRD Tax Invoicing + GL &amp; VAT Ledger Mode</p>
                    <p className="text-[#475569] mt-0.5">
                      Electronic 13% Nepal VAT IRD Tax Invoices, CBMS sync, and GL &amp; VAT Ledger are active for this tenant.
                    </p>
                  </div>
                ) : (
                  <div className="p-3 rounded-lg border border-amber-200 bg-amber-50/80 text-[11px] text-[#92400E]">
                    <p className="font-bold">Non-IRD Mode · Sales &amp; Billing Module Activated Automatically</p>
                    <p className="mt-0.5">
                      Not CBMS/IRD linked. Job Cards &amp; Spare Parts OTC will issue <strong>VAT-included Estimate Bills &amp; Gate Passes</strong> (no unapproved electronic tax invoices), and the tenant receives the <strong>Sales &amp; Billing</strong> module (Estimates, Manual Invoice Register, Sales Register, Payment Collection &amp; Sales Returns).
                    </p>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {ALL_TENANT_MODULES.map((mod) => {
                    const checked = enabledModules.includes(mod.key);
                    const isMandatory = Boolean(mod.isMandatory);
                    const isAutoLockedGl =
                      mod.key === 'accounting' && enabledModules.includes('billing');
                    const isLockedChecked = isMandatory || isAutoLockedGl;

                    return (
                      <label
                        key={mod.key}
                        className={`flex items-start space-x-2.5 p-2.5 rounded-lg border transition ${
                          isLockedChecked ? 'cursor-default' : 'cursor-pointer'
                        } ${
                          checked ? 'border-[#0EA5E9] bg-sky-50/50' : 'border-[#E2E8F0] bg-[#F8FAFC]'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={isLockedChecked}
                          onChange={() => toggleModule(mod.key)}
                          className="mt-0.5 rounded border-[#CBD5E1] disabled:opacity-75"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="font-semibold text-[#0F172A]">{mod.label}</p>
                            {isMandatory ? (
                              <span className="px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider bg-[#0F3D5E] text-white">
                                Default · Mandatory
                              </span>
                            ) : isAutoLockedGl ? (
                              <span className="px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider bg-sky-100 text-[#0369A1] border border-sky-200">
                                Auto-Enabled (IRD)
                              </span>
                            ) : (
                              <span className="px-1.5 py-0.5 rounded text-[9px] font-semibold uppercase tracking-wider bg-[#E2E8F0] text-[#475569]">
                                Optional
                              </span>
                            )}
                          </div>
                          <p className="text-[10px] text-[#64748B] mt-0.5">{mod.description}</p>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* Live Onboarding Checklist & Completion Status */}
              <div className="p-4 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-[#0F172A]">
                    Onboarding Checklist &amp; Launch Readiness
                  </span>
                  <span className="font-mono font-bold text-[#0F3D5E] tabular-nums">
                    {completedChecklistCount} / {checklistItems.length} ({readinessPct}%)
                  </span>
                </div>
                <div className="w-full h-1.5 bg-[#E2E8F0] rounded-full overflow-hidden">
                  <div
                    className="h-full bg-[#16A34A] transition-all"
                    style={{ width: `${readinessPct}%` }}
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1">
                  {checklistItems.map((chk) => (
                    <div key={chk.id} className="flex items-center gap-2 text-[11px]">
                      <CheckCircle2
                        className={`w-3.5 h-3.5 shrink-0 ${
                          chk.completed ? 'text-[#16A34A]' : 'text-[#CBD5E1]'
                        }`}
                      />
                      <span className={chk.completed ? 'text-[#0F172A]' : 'text-[#64748B]'}>
                        {chk.label}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <label className="block font-semibold text-[#0F172A] mb-1">
                  Developer Onboarding Notes (Optional)
                </label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Special SLA contact, legacy DMS migration schedule, or launch instructions..."
                  className="w-full px-3 py-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] focus:bg-white"
                />
              </div>
            </div>
          )}

          {/* Footer Navigation */}
          <div className="flex items-center justify-between pt-3 border-t border-[#E2E8F0]">
            <div>
              {step > 1 ? (
                <button
                  type="button"
                  onClick={() => setStep((s) => Math.max(1, s - 1))}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#E2E8F0] text-[#475569] hover:text-[#0F172A] font-semibold cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Previous</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-lg border border-[#E2E8F0] text-[#64748B] hover:text-[#0F172A] font-semibold cursor-pointer"
                >
                  Cancel
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              {step < 5 ? (
                <button
                  type="button"
                  onClick={() => {
                    if (step === 1 && !validateStep1()) return;
                    setStep((s) => Math.min(5, s + 1));
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0F3D5E] hover:bg-[#0c314c] text-white font-semibold cursor-pointer"
                >
                  <span>Next Step</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={isSaving}
                  className="px-4 py-2 rounded-lg bg-[#0F3D5E] hover:bg-[#0c314c] text-white font-semibold inline-flex items-center space-x-2 disabled:opacity-60 cursor-pointer"
                >
                  {isSaving && <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0EA5E9]" />}
                  <span>Provision Tenant &amp; Send Verification</span>
                </button>
              )}
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
