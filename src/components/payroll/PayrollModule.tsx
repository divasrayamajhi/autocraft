import React, { useEffect, useMemo, useState } from 'react';
import {
  Building2,
  Calculator,
  CheckCircle2,
  Download,
  Edit3,
  FileSpreadsheet,
  Plus,
  Printer,
  RotateCcw,
  Save,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type {
  FinancialAccount,
  PayrollEmployee,
  PayrollPayslipLine,
  PayrollRun,
  PayrollTaxSlab,
  WorkshopProfile,
} from '../../types';
import { adToBs, BS_MONTH_NAMES } from '../../utils/nepaliDate';
import { generateUniqueId, round2 } from '../../utils/accountingEngine';
import { formatNepaliDecimal, NEPAL_FISCAL_YEARS } from '../../utils/fixedAssetsEngine';
import {
  buildConnectIpsSalaryCsv,
  computeEmployeeMonthlyPayslip,
  DEFAULT_NEPAL_2083_84_TAX_SLABS,
  getFyMonthIndexFromBsKey,
} from '../../utils/payrollEngine';

export type PayrollSubTab = 'run' | 'staff' | 'history' | 'slabs';

interface PayrollModuleProps {
  initialTab?: PayrollSubTab;
  workshopProfile: WorkshopProfile;
  employees: PayrollEmployee[];
  payrollRuns: PayrollRun[];
  taxSlabs: PayrollTaxSlab[];
  financialAccounts: FinancialAccount[];
  currentUserName: string;
  onSaveEmployee: (emp: PayrollEmployee) => void;
  onPostPayrollRun: (run: PayrollRun, paymentAccountId?: string) => void;
  onSaveTaxSlabs: (slabs: PayrollTaxSlab[]) => void;
}

const FY_MONTH_ORDER = [4, 5, 6, 7, 8, 9, 10, 11, 12, 1, 2, 3];

export const PayrollModule: React.FC<PayrollModuleProps> = ({
  initialTab = 'run',
  workshopProfile,
  employees,
  payrollRuns,
  taxSlabs,
  financialAccounts,
  currentUserName,
  onSaveEmployee,
  onPostPayrollRun,
  onSaveTaxSlabs,
}) => {
  const [activeTab, setActiveTab] = useState<PayrollSubTab>(initialTab);
  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  const todayAd = new Date().toISOString().slice(0, 10);
  const todayBs = adToBs(todayAd);
  const defaultFy =
    todayBs.month >= 4
      ? `${todayBs.year}/${String((todayBs.year + 1) % 1000).padStart(3, '0')}`
      : `${todayBs.year - 1}/${String(todayBs.year % 1000).padStart(3, '0')}`;

  const [selectedFy, setSelectedFy] = useState<string>(
    NEPAL_FISCAL_YEARS.includes(defaultFy) ? defaultFy : '2083/084'
  );
  const [selectedBsMonth, setSelectedBsMonth] = useState<number>(todayBs.month || 4);
  const [paymentAccountId, setPaymentAccountId] = useState<string>(
    financialAccounts.find((a) => a.accountType === 'bank' && a.isActive)?.id ||
      financialAccounts[0]?.id ||
      ''
  );

  // Per-staff monthly adjustments (Bonus & Advance recovery)
  const [adjustments, setAdjustments] = useState<
    Record<string, { bonus: number; advanceDeduction: number }>
  >({});

  // Staff modal
  const [showStaffModal, setShowStaffModal] = useState(false);
  const [editingStaff, setEditingStaff] = useState<PayrollEmployee | null>(null);
  const [staffForm, setStaffForm] = useState({
    employeeCode: '',
    fullName: '',
    designation: '',
    department: 'Operations',
    panNumber: '',
    maritalStatus: 'Single' as 'Single' | 'Married',
    isResidentWomanRebate: false,
    fundScheme: 'SSF' as 'SSF' | 'PF_CIT' | 'None',
    basicSalary: 35000,
    allowances: 5000,
    employeePfPct: 10,
    employerPfPct: 10,
    monthlyCitAmount: 0,
    bankName: '',
    bankAccountNumber: '',
    joinDateBs: todayBs.formatted,
    isActive: true,
  });

  // Printable payslip preview modal
  const [payslipPreview, setPayslipPreview] = useState<{
    run: PayrollRun;
    line: PayrollPayslipLine;
  } | null>(null);

  // Editable slabs local state
  const activeSlabs = taxSlabs.length > 0 ? taxSlabs : DEFAULT_NEPAL_2083_84_TAX_SLABS;
  const [editableSlabs, setEditableSlabs] = useState<PayrollTaxSlab[]>(activeSlabs);
  useEffect(() => {
    setEditableSlabs(taxSlabs.length > 0 ? taxSlabs : DEFAULT_NEPAL_2083_84_TAX_SLABS);
  }, [taxSlabs]);

  const [bannerMsg, setBannerMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const fyStartYear = parseInt(selectedFy.slice(0, 4), 10) || 2083;
  const bsYearForMonth = selectedBsMonth >= 4 ? fyStartYear : fyStartYear + 1;
  const bsMonthKey = `${bsYearForMonth}-${String(selectedBsMonth).padStart(2, '0')}`;
  const bsMonthLabel = `${BS_MONTH_NAMES[selectedBsMonth - 1]} ${bsYearForMonth}`;
  const fyMonthIdx = getFyMonthIndexFromBsKey(bsMonthKey);

  const alreadyPostedForMonth = useMemo(
    () => payrollRuns.find((r) => r.bsMonthKey === bsMonthKey),
    [payrollRuns, bsMonthKey]
  );

  const activeEmployees = useMemo(() => employees.filter((e) => e.isActive), [employees]);

  const priorRunsThisFy = useMemo(
    () =>
      payrollRuns.filter(
        (r) =>
          r.fiscalYear === selectedFy &&
          getFyMonthIndexFromBsKey(r.bsMonthKey) < fyMonthIdx
      ),
    [payrollRuns, selectedFy, fyMonthIdx]
  );

  const previewLines: PayrollPayslipLine[] = useMemo(
    () =>
      activeEmployees.map((emp) =>
        computeEmployeeMonthlyPayslip(
          emp,
          fyMonthIdx,
          priorRunsThisFy,
          adjustments[emp.id] || { bonus: 0, advanceDeduction: 0 },
          activeSlabs
        )
      ),
    [activeEmployees, fyMonthIdx, priorRunsThisFy, adjustments, activeSlabs]
  );

  const previewTotals = useMemo(() => {
    return previewLines.reduce(
      (acc, l) => ({
        gross: round2(acc.gross + l.grossEarnings),
        ssfEmp: round2(acc.ssfEmp + l.ssfEmployee),
        ssfEmpr: round2(acc.ssfEmpr + l.ssfEmployer),
        pfEmp: round2(acc.pfEmp + l.pfEmployee),
        pfEmpr: round2(acc.pfEmpr + l.pfEmployer),
        cit: round2(acc.cit + l.citDeduction),
        tds: round2(acc.tds + l.monthlySalaryTds),
        sst: round2(acc.sst + l.monthlySst),
        net: round2(acc.net + l.netPayable),
      }),
      { gross: 0, ssfEmp: 0, ssfEmpr: 0, pfEmp: 0, pfEmpr: 0, cit: 0, tds: 0, sst: 0, net: 0 }
    );
  }, [previewLines]);

  const openNewStaffModal = () => {
    setEditingStaff(null);
    setStaffForm({
      employeeCode: `EMP-${String(employees.length + 1).padStart(3, '0')}`,
      fullName: '',
      designation: '',
      department: 'Operations',
      panNumber: '',
      maritalStatus: 'Single',
      isResidentWomanRebate: false,
      fundScheme: 'SSF',
      basicSalary: 35000,
      allowances: 5000,
      employeePfPct: 10,
      employerPfPct: 10,
      monthlyCitAmount: 0,
      bankName: '',
      bankAccountNumber: '',
      joinDateBs: todayBs.formatted,
      isActive: true,
    });
    setShowStaffModal(true);
  };

  const openEditStaffModal = (emp: PayrollEmployee) => {
    setEditingStaff(emp);
    setStaffForm({
      employeeCode: emp.employeeCode,
      fullName: emp.fullName,
      designation: emp.designation,
      department: emp.department || 'Operations',
      panNumber: emp.panNumber || '',
      maritalStatus: emp.maritalStatus,
      isResidentWomanRebate: emp.isResidentWomanRebate,
      fundScheme: emp.fundScheme,
      basicSalary: emp.basicSalary,
      allowances: emp.allowances,
      employeePfPct: emp.employeePfPct ?? 10,
      employerPfPct: emp.employerPfPct ?? 10,
      monthlyCitAmount: emp.monthlyCitAmount ?? 0,
      bankName: emp.bankName || '',
      bankAccountNumber: emp.bankAccountNumber || '',
      joinDateBs: emp.joinDateBs || todayBs.formatted,
      isActive: emp.isActive,
    });
    setShowStaffModal(true);
  };

  const handleSaveStaffSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!staffForm.fullName.trim()) return;
    const emp: PayrollEmployee = {
      id: editingStaff?.id || generateUniqueId('EMP'),
      employeeCode: staffForm.employeeCode.trim() || `EMP-${String(employees.length + 1).padStart(3, '0')}`,
      fullName: staffForm.fullName.trim(),
      designation: staffForm.designation.trim() || 'Staff',
      department: staffForm.department.trim() || 'Operations',
      panNumber: staffForm.panNumber.trim() || undefined,
      maritalStatus: staffForm.maritalStatus,
      isResidentWomanRebate: staffForm.isResidentWomanRebate,
      fundScheme: staffForm.fundScheme,
      basicSalary: Math.max(0, Number(staffForm.basicSalary) || 0),
      allowances: Math.max(0, Number(staffForm.allowances) || 0),
      employeePfPct: staffForm.fundScheme === 'PF_CIT' ? Number(staffForm.employeePfPct) || 0 : 0,
      employerPfPct: staffForm.fundScheme === 'PF_CIT' ? Number(staffForm.employerPfPct) || 0 : 0,
      monthlyCitAmount: staffForm.fundScheme === 'PF_CIT' ? Number(staffForm.monthlyCitAmount) || 0 : 0,
      bankName: staffForm.bankName.trim() || undefined,
      bankAccountNumber: staffForm.bankAccountNumber.trim() || undefined,
      joinDateBs: staffForm.joinDateBs,
      joinDateAd: editingStaff?.joinDateAd || todayAd,
      isActive: staffForm.isActive,
      createdAt: editingStaff?.createdAt || new Date().toISOString(),
    };
    onSaveEmployee(emp);
    setShowStaffModal(false);
    setBannerMsg({ type: 'success', text: `Saved employee profile for ${emp.fullName}.` });
  };

  const handlePostRun = () => {
    if (activeEmployees.length === 0) {
      setBannerMsg({ type: 'error', text: 'Add at least one active employee before posting payroll.' });
      return;
    }
    if (alreadyPostedForMonth) {
      setBannerMsg({ type: 'error', text: `Payroll for ${bsMonthLabel} is already posted (${alreadyPostedForMonth.runNumber}).` });
      return;
    }
    const nowIso = new Date().toISOString();
    const run: PayrollRun = {
      id: generateUniqueId('PRUN'),
      runNumber: `PAY-${bsMonthKey.replace('-', '')}-${String(payrollRuns.length + 1).padStart(3, '0')}`,
      fiscalYear: selectedFy,
      bsMonthKey,
      bsMonthLabel,
      runDateAd: todayAd,
      runDateBs: todayBs.formatted,
      monthIndexInFy: fyMonthIdx,
      status: 'Posted',
      lines: previewLines,
      totalGross: previewTotals.gross,
      totalSsfEmployee: previewTotals.ssfEmp,
      totalSsfEmployer: previewTotals.ssfEmpr,
      totalPfEmployee: previewTotals.pfEmp,
      totalPfEmployer: previewTotals.pfEmpr,
      totalCit: previewTotals.cit,
      totalTds: previewTotals.tds,
      totalSst: previewTotals.sst,
      totalNetPay: previewTotals.net,
      paymentAccountId: paymentAccountId || undefined,
      postedBy: currentUserName,
      postedAt: nowIso,
      createdAt: nowIso,
    };
    onPostPayrollRun(run, paymentAccountId || undefined);
    setAdjustments({});
    setBannerMsg({
      type: 'success',
      text: `Posted ${run.runNumber} (${bsMonthLabel}): GL journal created and Salary TDS/SST added to monthly TDS ledger.`,
    });
    setActiveTab('history');
  };

  const handleDownloadConnectIpsCsv = (run: PayrollRun) => {
    const csv = '\uFEFF' + buildConnectIpsSalaryCsv(run);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ConnectIPS_Salary_${run.bsMonthKey}_${run.runNumber}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handlePrintPayslip = (run: PayrollRun, line: PayrollPayslipLine) => {
    const html = `<!DOCTYPE html><html><head><meta charset="utf-8"/><title>Payslip ${line.employeeName}</title>
      <style>
        body { font-family: Arial, sans-serif; color:#0f172a; margin: 28px; }
        .hdr { border-bottom: 2px solid #2450e6; padding-bottom: 10px; margin-bottom: 16px; display:flex; justify-content:space-between; }
        h1 { margin:0; font-size:18px; color:#2450e6; }
        .meta { font-size:12px; color:#475569; margin-top:4px; }
        table { width:100%; border-collapse:collapse; margin-top:12px; font-size:12px; }
        th, td { border:1px solid #cbd5e1; padding:7px 10px; text-align:left; }
        th { background:#f8fafc; font-weight:600; }
        .num { text-align:right; font-variant-numeric: tabular-nums; }
        .net { background:#eef2ff; font-weight:700; font-size:14px; }
      </style></head><body>
      <div class="hdr">
        <div>
          <h1>${workshopProfile.name}</h1>
          <div class="meta">${workshopProfile.address || ''} · PAN/VAT: ${workshopProfile.panVatNumber || 'N/A'}</div>
        </div>
        <div style="text-align:right;">
          <div style="font-weight:700;font-size:15px;">SALARY PAYSLIP</div>
          <div class="meta">${run.bsMonthLabel} · FY ${run.fiscalYear}</div>
          <div class="meta">Run #: ${run.runNumber}</div>
        </div>
      </div>
      <table>
        <tr><th>Employee</th><td>${line.employeeName} (${line.employeeCode})</td><th>Designation</th><td>${line.designation}</td></tr>
        <tr><th>PAN</th><td>${line.panNumber || 'Not Provided'}</td><th>Bank</th><td>${line.bankName || '-'} ${line.bankAccountNumber || ''}</td></tr>
      </table>
      <table>
        <thead><tr><th>Earnings</th><th class="num">Amount (Rs)</th><th>Deductions</th><th class="num">Amount (Rs)</th></tr></thead>
        <tbody>
          <tr><td>Basic Salary</td><td class="num">${formatNepaliDecimal(line.basicSalary)}</td><td>SSF Employee (11%)</td><td class="num">${formatNepaliDecimal(line.ssfEmployee)}</td></tr>
          <tr><td>Allowances</td><td class="num">${formatNepaliDecimal(line.allowances)}</td><td>EPF / CIT Deduction</td><td class="num">${formatNepaliDecimal(line.pfEmployee + line.citDeduction)}</td></tr>
          <tr><td>Bonus / Incentives</td><td class="num">${formatNepaliDecimal(line.bonus)}</td><td>Salary Income Tax (TDS)</td><td class="num">${formatNepaliDecimal(line.monthlySalaryTds)}</td></tr>
          <tr><td></td><td></td><td>Social Security Tax (1% SST)${line.sstWaivedForSsf ? ' — Waived (SSF)' : ''}</td><td class="num">${formatNepaliDecimal(line.monthlySst)}</td></tr>
          <tr><td></td><td></td><td>Advance Recovery</td><td class="num">${formatNepaliDecimal(line.advanceDeduction)}</td></tr>
          <tr><th>Gross Earnings</th><th class="num">${formatNepaliDecimal(line.grossEarnings)}</th><th>Total Deductions</th><th class="num">${formatNepaliDecimal(line.totalDeductions)}</th></tr>
          <tr class="net"><td colspan="3">NET SALARY PAYABLE</td><td class="num">Rs. ${formatNepaliDecimal(line.netPayable)}</td></tr>
        </tbody>
      </table>
      <p class="meta" style="margin-top:16px;">Employer Contribution: SSF Rs. ${formatNepaliDecimal(line.ssfEmployer)} · EPF Rs. ${formatNepaliDecimal(line.pfEmployer)} · Projected Annual Taxable Income Rs. ${formatNepaliDecimal(line.annualTaxableIncome)}${line.womanRebateAmount > 0 ? ` · 10% Resident Woman Rebate Rs. ${formatNepaliDecimal(line.womanRebateAmount)}/yr` : ''}</p>
      </body></html>`;

    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);
    const doc = iframe.contentWindow?.document;
    if (doc) {
      doc.open();
      doc.write(html);
      doc.close();
      setTimeout(() => {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
        setTimeout(() => {
          if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
        }, 1500);
      }, 200);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-slate-200 pb-3">
        <div>
          <h2 className="text-lg font-bold text-[#111827] tracking-tight">Payroll &amp; Salary TDS</h2>
          <p className="text-xs text-[#6B7280] mt-0.5 leading-snug">
            Nepal FY 2083/84 tax slabs · 10% resident-woman rebate · SSF (11%+20% waiving 1% SST) · ConnectIPS CSV
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={openNewStaffModal}
            className="h-9 inline-flex items-center gap-1.5 px-3.5 rounded-lg bg-[#2450e6] text-white text-xs font-semibold hover:bg-[#1d42c4] transition-colors"
          >
            <UserPlus className="w-3.5 h-3.5" />
            Add Employee
          </button>
        </div>
      </div>

      {bannerMsg && (
        <div
          className={`flex items-center justify-between px-3.5 py-2.5 rounded-lg border text-xs ${
            bannerMsg.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <span>{bannerMsg.text}</span>
          <button onClick={() => setBannerMsg(null)} className="p-1 hover:opacity-70">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Sub-navigation */}
      <div className="flex items-center gap-1 border-b border-[#E8EBF0] overflow-x-auto">
        {(
          [
            { id: 'run', label: 'Monthly Salary Run', icon: Calculator },
            { id: 'staff', label: `Staff Master (${employees.length})`, icon: Users },
            { id: 'history', label: `Posted Runs (${payrollRuns.length})`, icon: FileSpreadsheet },
            { id: 'slabs', label: '2083/84 Tax Slabs', icon: Edit3 },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border-b-2 whitespace-nowrap transition-colors ${
                isActive
                  ? 'border-[#2450e6] text-[#2450e6]'
                  : 'border-transparent text-[#6B7280] hover:text-[#111827] hover:border-slate-300'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: MONTHLY SALARY RUN */}
      {activeTab === 'run' && (
        <div className="space-y-4">
          {/* Period & Account Selector Bar */}
          <div className="bg-white border border-slate-200 rounded-xl p-3.5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Fiscal Year (BS)</label>
              <select
                value={selectedFy}
                onChange={(e) => setSelectedFy(e.target.value)}
                className="h-9 w-full px-2.5 border border-slate-300 rounded-lg text-xs bg-white"
              >
                {NEPAL_FISCAL_YEARS.map((fy) => (
                  <option key={fy} value={fy}>
                    {fy}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Bikram Sambat Month</label>
              <select
                value={selectedBsMonth}
                onChange={(e) => setSelectedBsMonth(Number(e.target.value))}
                className="h-9 w-full px-2.5 border border-slate-300 rounded-lg text-xs bg-white"
              >
                {FY_MONTH_ORDER.map((m) => (
                  <option key={m} value={m}>
                    {BS_MONTH_NAMES[m - 1]} ({m >= 4 ? fyStartYear : fyStartYear + 1})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Disbursement Bank / Cash</label>
              <select
                value={paymentAccountId}
                onChange={(e) => setPaymentAccountId(e.target.value)}
                className="h-9 w-full px-2.5 border border-slate-300 rounded-lg text-xs bg-white"
              >
                {financialAccounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.displayName} ({acc.glAccountCode})
                  </option>
                ))}
              </select>
            </div>
            <div className="flex justify-end">
              <button
                onClick={handlePostRun}
                disabled={activeEmployees.length === 0 || Boolean(alreadyPostedForMonth)}
                className="h-9 w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 rounded-lg bg-[#2450e6] text-white text-xs font-semibold hover:bg-[#1d42c4] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                {alreadyPostedForMonth ? 'Already Posted' : `Post ${bsMonthLabel} Payroll`}
              </button>
            </div>
          </div>

          {/* KPI Summary */}
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            {[
              { label: 'Gross Payroll', value: previewTotals.gross },
              { label: 'Employee SSF/PF/CIT', value: round2(previewTotals.ssfEmp + previewTotals.pfEmp + previewTotals.cit) },
              { label: 'Employer SSF/PF', value: round2(previewTotals.ssfEmpr + previewTotals.pfEmpr) },
              { label: 'Salary TDS + 1% SST', value: round2(previewTotals.tds + previewTotals.sst) },
              { label: 'Net Bank Transfer', value: previewTotals.net, accent: true },
            ].map((kpi) => (
              <div key={kpi.label} className="bg-white border border-slate-200 rounded-xl p-3.5">
                <div className="text-[11px] font-medium text-slate-500">{kpi.label}</div>
                <div
                  className={`text-base font-bold font-mono mt-0.5 tabular-nums ${
                    kpi.accent ? 'text-[#2450e6]' : 'text-slate-900'
                  }`}
                >
                  Rs. {formatNepaliDecimal(kpi.value)}
                </div>
              </div>
            ))}
          </div>

          {/* Live Calculation Table */}
          {activeEmployees.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-8 text-center">
              <Users className="w-8 h-8 text-slate-300 mx-auto mb-2.5" />
              <h3 className="text-sm font-semibold text-slate-900">No employees added yet</h3>
              <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
                Add your staff with salary structure, marital status, SSF/PF/CIT scheme, and bank details to run monthly payroll with automatic Nepal 2083/84 tax calculations.
              </p>
              <button
                onClick={openNewStaffModal}
                className="mt-3.5 h-9 inline-flex items-center gap-1.5 px-3.5 rounded-lg bg-[#2450e6] text-white text-xs font-semibold hover:bg-[#1d42c4]"
              >
                <Plus className="w-3.5 h-3.5" />
                Add First Employee
              </button>
            </div>
          ) : (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-[11px] text-slate-600">
                    <tr>
                      <th className="text-left px-3.5 py-2.5 font-semibold">Employee</th>
                      <th className="text-right px-3 py-2.5 font-semibold">Basic + Allow</th>
                      <th className="text-right px-3 py-2.5 font-semibold">Bonus (Rs)</th>
                      <th className="text-right px-3 py-2.5 font-semibold">Advance (Rs)</th>
                      <th className="text-right px-3 py-2.5 font-semibold">SSF/PF/CIT</th>
                      <th className="text-right px-3 py-2.5 font-semibold">TDS + SST</th>
                      <th className="text-right px-3.5 py-2.5 font-semibold">Net Pay</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {previewLines.map((line) => {
                      const emp = activeEmployees.find((e) => e.id === line.employeeId);
                      const adj = adjustments[line.employeeId] || { bonus: 0, advanceDeduction: 0 };
                      return (
                        <tr key={line.employeeId} className="hover:bg-slate-50/70">
                          <td className="px-3.5 py-2.5">
                            <div className="font-semibold text-slate-900">{line.employeeName}</div>
                            <div className="text-[11px] text-slate-500">
                              {line.employeeCode} · {emp?.maritalStatus} · {emp?.fundScheme}
                              {emp?.isResidentWomanRebate ? ' · 10% Woman Rebate' : ''}
                            </div>
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums text-slate-700">
                            {formatNepaliDecimal(line.basicSalary + line.allowances)}
                          </td>
                          <td className="px-3 py-2.5 text-right">
                            <input
                              type="number"
                              min={0}
                              value={adj.bonus || ''}
                              placeholder="0"
                              onChange={(e) =>
                                setAdjustments((prev) => ({
                                  ...prev,
                                  [line.employeeId]: {
                                    ...adj,
                                    bonus: Math.max(0, Number(e.target.value) || 0),
                                  },
                                }))
                              }
                              className="w-24 px-2 py-1 text-right border border-slate-200 rounded text-xs tabular-nums"
                            />
                          </td>
                          <td className="px-3 py-2.5 text-right">
                            <input
                              type="number"
                              min={0}
                              value={adj.advanceDeduction || ''}
                              placeholder="0"
                              onChange={(e) =>
                                setAdjustments((prev) => ({
                                  ...prev,
                                  [line.employeeId]: {
                                    ...adj,
                                    advanceDeduction: Math.max(0, Number(e.target.value) || 0),
                                  },
                                }))
                              }
                              className="w-24 px-2 py-1 text-right border border-slate-200 rounded text-xs tabular-nums"
                            />
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums text-slate-700">
                            {formatNepaliDecimal(line.ssfEmployee + line.pfEmployee + line.citDeduction)}
                            {line.ssfEmployer + line.pfEmployer > 0 && (
                              <div className="text-[10px] text-slate-400">
                                Empr +{formatNepaliDecimal(line.ssfEmployer + line.pfEmployer)}
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums text-slate-700">
                            {formatNepaliDecimal(line.monthlySalaryTds + line.monthlySst)}
                            <div className="text-[10px] text-slate-400">
                              {line.sstWaivedForSsf ? 'SST waived (SSF)' : `SST ${formatNepaliDecimal(line.monthlySst)}`}
                            </div>
                          </td>
                          <td className="px-3.5 py-2.5 text-right font-bold tabular-nums text-slate-900">
                            Rs. {formatNepaliDecimal(line.netPayable)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div className="px-3.5 py-2.5 bg-slate-50 border-t border-slate-200 text-[11px] text-slate-600">
                Mid-year bonuses &amp; salary raises automatically recalculate projected annual taxable income and spread catch-up tax across remaining months of FY {selectedFy}. Posting creates one GL journal entry and pushes all Salary TDS &amp; 1% SST into the monthly TDS deposit &amp; ETDS register.
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: STAFF MASTER */}
      {activeTab === 'staff' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {employees.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              No employees configured yet. Click <span className="font-semibold text-slate-700">Add Employee</span> above to begin.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-[11px] text-slate-600">
                  <tr>
                    <th className="text-left px-3.5 py-2.5 font-semibold">Employee</th>
                    <th className="text-left px-3 py-2.5 font-semibold">PAN &amp; Tax Profile</th>
                    <th className="text-left px-3 py-2.5 font-semibold">Fund Scheme</th>
                    <th className="text-right px-3 py-2.5 font-semibold">Monthly Gross</th>
                    <th className="text-left px-3 py-2.5 font-semibold">Bank Account</th>
                    <th className="text-right px-3.5 py-2.5 font-semibold">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {employees.map((emp) => (
                    <tr key={emp.id} className="hover:bg-slate-50/70">
                      <td className="px-3.5 py-2.5">
                        <div className="font-semibold text-slate-900">
                          {emp.fullName}{' '}
                          {!emp.isActive && <span className="text-[11px] text-rose-600 font-normal">(Inactive)</span>}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {emp.employeeCode} · {emp.designation} · Joined {emp.joinDateBs}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-slate-700">
                        <div>PAN: {emp.panNumber || 'Not set'}</div>
                        <div className="text-[11px] text-slate-500">
                          {emp.maritalStatus}
                          {emp.isResidentWomanRebate ? ' · 10% Woman Rebate' : ''}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-slate-700">
                        {emp.fundScheme === 'SSF'
                          ? 'SSF (11% + 20%, 1% SST waived)'
                          : emp.fundScheme === 'PF_CIT'
                            ? `PF (${emp.employeePfPct || 10}%+${emp.employerPfPct || 10}%) · CIT Rs.${emp.monthlyCitAmount || 0}`
                            : 'None'}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums font-medium text-slate-900">
                        Rs. {formatNepaliDecimal(emp.basicSalary + emp.allowances)}
                      </td>
                      <td className="px-3 py-2.5 text-slate-600">
                        <div>{emp.bankName || '—'}</div>
                        <div className="font-mono text-[11px]">{emp.bankAccountNumber || ''}</div>
                      </td>
                      <td className="px-3.5 py-2.5 text-right">
                        <button
                          onClick={() => openEditStaffModal(emp)}
                          className="text-xs font-semibold text-[#2450e6] hover:underline"
                        >
                          Edit
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: POSTED PAYROLL RUNS HISTORY */}
      {activeTab === 'history' && (
        <div className="space-y-4">
          {payrollRuns.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-xs text-slate-500">
              No monthly payroll runs posted yet.
            </div>
          ) : (
            payrollRuns.map((run) => (
              <div key={run.id} className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-3.5 py-3 bg-slate-50 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
                  <div>
                    <div className="text-xs font-semibold text-slate-900">
                      {run.bsMonthLabel} · <span className="font-mono text-[11px] text-slate-600">{run.runNumber}</span>
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      FY {run.fiscalYear} · {run.lines.length} staff · Posted {run.runDateBs} BS
                      {run.journalEntryNumber ? ` · GL ${run.journalEntryNumber}` : ''}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-bold font-mono tabular-nums text-slate-900 mr-2">
                      Net Rs. {formatNepaliDecimal(run.totalNetPay)}
                    </span>
                    <button
                      onClick={() => handleDownloadConnectIpsCsv(run)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <Download className="w-3.5 h-3.5" />
                      ConnectIPS Bank CSV
                    </button>
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="border-b border-slate-200 text-[11px] text-slate-500">
                      <tr>
                        <th className="text-left px-3.5 py-2 font-semibold">Employee</th>
                        <th className="text-right px-3 py-2 font-semibold">Gross</th>
                        <th className="text-right px-3 py-2 font-semibold">SSF/PF/CIT</th>
                        <th className="text-right px-3 py-2 font-semibold">TDS + SST</th>
                        <th className="text-right px-3 py-2 font-semibold">Net Pay</th>
                        <th className="text-right px-3.5 py-2 font-semibold">Payslip</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {run.lines.map((line) => (
                        <tr key={line.employeeId}>
                          <td className="px-3.5 py-2 font-medium text-slate-800">
                            {line.employeeName} <span className="text-slate-400">({line.employeeCode})</span>
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums">{formatNepaliDecimal(line.grossEarnings)}</td>
                          <td className="px-3 py-2 text-right tabular-nums">
                            {formatNepaliDecimal(line.ssfEmployee + line.pfEmployee + line.citDeduction)}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums">
                            {formatNepaliDecimal(line.monthlySalaryTds + line.monthlySst)}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums font-semibold text-slate-900">
                            {formatNepaliDecimal(line.netPayable)}
                          </td>
                          <td className="px-3.5 py-2 text-right">
                            <button
                              onClick={() => setPayslipPreview({ run, line })}
                              className="inline-flex items-center gap-1 text-[#2450e6] font-semibold hover:underline"
                            >
                              <Printer className="w-3.5 h-3.5" />
                              Payslip
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* TAB 4: EDITABLE 2083/84 SALARY TAX SLABS */}
      {activeTab === 'slabs' && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Nepal Income Tax Slabs (FY 2083/84)</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Edit band ceilings or rates anytime a new Finance Act takes effect. First slab (1% SST) is automatically waived for SSF members.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setEditableSlabs(DEFAULT_NEPAL_2083_84_TAX_SLABS)}
                className="h-9 inline-flex items-center gap-1.5 px-3 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset 2083/84 Defaults
              </button>
              <button
                onClick={() => {
                  onSaveTaxSlabs(editableSlabs);
                  setBannerMsg({ type: 'success', text: 'Saved custom Nepal salary tax slabs.' });
                }}
                className="h-9 inline-flex items-center gap-1.5 px-3.5 rounded-lg bg-[#2450e6] text-white text-xs font-semibold hover:bg-[#1d42c4]"
              >
                <Save className="w-3.5 h-3.5" />
                Save Slabs
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {(['Single', 'Married'] as const).map((status) => (
              <div key={status} className="border border-slate-200 rounded-lg overflow-hidden">
                <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-700">
                  {status === 'Single' ? 'Individual (Single)' : 'Couple (Married)'}
                </div>
                <table className="w-full text-xs">
                  <thead className="border-b border-slate-100 text-slate-500">
                    <tr>
                      <th className="text-left px-3 py-2">Band</th>
                      <th className="text-right px-3 py-2">Up To (Rs/yr)</th>
                      <th className="text-right px-3 py-2">Rate (%)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {editableSlabs
                      .filter((s) => s.maritalStatus === status)
                      .map((slab) => (
                        <tr key={slab.id}>
                          <td className="px-3 py-2 font-medium text-slate-700">{slab.bandLabel}</td>
                          <td className="px-3 py-2 text-right">
                            {slab.upToAmount === null ? (
                              <span className="text-slate-400">Unlimited</span>
                            ) : (
                              <input
                                type="number"
                                value={slab.upToAmount}
                                onChange={(e) =>
                                  setEditableSlabs((prev) =>
                                    prev.map((x) =>
                                      x.id === slab.id
                                        ? { ...x, upToAmount: Math.max(0, Number(e.target.value) || 0) }
                                        : x
                                    )
                                  )
                                }
                                className="w-28 px-2 py-1 text-right border border-slate-200 rounded tabular-nums"
                              />
                            )}
                          </td>
                          <td className="px-3 py-2 text-right">
                            <input
                              type="number"
                              step="0.5"
                              value={slab.ratePct}
                              onChange={(e) =>
                                setEditableSlabs((prev) =>
                                  prev.map((x) =>
                                    x.id === slab.id
                                      ? { ...x, ratePct: Math.max(0, Number(e.target.value) || 0) }
                                      : x
                                  )
                                )
                              }
                              className="w-16 px-2 py-1 text-right border border-slate-200 rounded tabular-nums"
                            />
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ADD / EDIT EMPLOYEE MODAL */}
      {showStaffModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-2xl shadow-xl my-8">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">
                {editingStaff ? 'Edit Employee' : 'Add Employee'}
              </h3>
              <button onClick={() => setShowStaffModal(false)} className="text-slate-400 hover:text-slate-700">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveStaffSubmit} className="p-5 space-y-3.5 text-xs max-h-[80vh] overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Full Name *</label>
                  <input
                    required
                    value={staffForm.fullName}
                    onChange={(e) => setStaffForm({ ...staffForm, fullName: e.target.value })}
                    placeholder="e.g. Sita Gurung"
                    className="h-9 w-full px-3 border border-slate-300 rounded-lg text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Employee Code</label>
                  <input
                    value={staffForm.employeeCode}
                    onChange={(e) => setStaffForm({ ...staffForm, employeeCode: e.target.value })}
                    className="h-9 w-full px-3 border border-slate-300 rounded-lg text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Designation</label>
                  <input
                    value={staffForm.designation}
                    onChange={(e) => setStaffForm({ ...staffForm, designation: e.target.value })}
                    placeholder="e.g. Senior Technician"
                    className="h-9 w-full px-3 border border-slate-300 rounded-lg text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Personal PAN (9 digits)</label>
                  <input
                    value={staffForm.panNumber}
                    onChange={(e) => setStaffForm({ ...staffForm, panNumber: e.target.value })}
                    placeholder="e.g. 123456789"
                    className="h-9 w-full px-3 border border-slate-300 rounded-lg text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Monthly Basic Salary (Rs) *</label>
                  <input
                    type="number"
                    min={0}
                    required
                    value={staffForm.basicSalary}
                    onChange={(e) => setStaffForm({ ...staffForm, basicSalary: Number(e.target.value) || 0 })}
                    className="h-9 w-full px-3 border border-slate-300 rounded-lg text-xs tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Monthly Allowances (Rs)</label>
                  <input
                    type="number"
                    min={0}
                    value={staffForm.allowances}
                    onChange={(e) => setStaffForm({ ...staffForm, allowances: Number(e.target.value) || 0 })}
                    className="h-9 w-full px-3 border border-slate-300 rounded-lg text-xs tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Tax Assessment Status</label>
                  <select
                    value={staffForm.maritalStatus}
                    onChange={(e) =>
                      setStaffForm({ ...staffForm, maritalStatus: e.target.value as 'Single' | 'Married' })
                    }
                    className="h-9 w-full px-3 border border-slate-300 rounded-lg text-xs bg-white"
                  >
                    <option value="Single">Single (Individual)</option>
                    <option value="Married">Married (Couple)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Retirement Fund Scheme</label>
                  <select
                    value={staffForm.fundScheme}
                    onChange={(e) =>
                      setStaffForm({ ...staffForm, fundScheme: e.target.value as 'SSF' | 'PF_CIT' | 'None' })
                    }
                    className="h-9 w-full px-3 border border-slate-300 rounded-lg text-xs bg-white"
                  >
                    <option value="SSF">SSF (11% Emp + 20% Empr · Waives 1% SST)</option>
                    <option value="PF_CIT">EPF / PF &amp; CIT</option>
                    <option value="None">None (1% SST applies)</option>
                  </select>
                </div>
              </div>

              {staffForm.fundScheme === 'PF_CIT' && (
                <div className="grid grid-cols-3 gap-3 p-3 bg-slate-50 border border-slate-200 rounded-lg">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">Emp PF (%)</label>
                    <input
                      type="number"
                      value={staffForm.employeePfPct}
                      onChange={(e) => setStaffForm({ ...staffForm, employeePfPct: Number(e.target.value) || 0 })}
                      className="h-8 w-full px-2 border border-slate-300 rounded text-xs bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">Empr PF (%)</label>
                    <input
                      type="number"
                      value={staffForm.employerPfPct}
                      onChange={(e) => setStaffForm({ ...staffForm, employerPfPct: Number(e.target.value) || 0 })}
                      className="h-8 w-full px-2 border border-slate-300 rounded text-xs bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">CIT (Rs/mo)</label>
                    <input
                      type="number"
                      value={staffForm.monthlyCitAmount}
                      onChange={(e) => setStaffForm({ ...staffForm, monthlyCitAmount: Number(e.target.value) || 0 })}
                      className="h-8 w-full px-2 border border-slate-300 rounded text-xs bg-white"
                    />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Bank Name (for ConnectIPS)</label>
                  <input
                    value={staffForm.bankName}
                    onChange={(e) => setStaffForm({ ...staffForm, bankName: e.target.value })}
                    placeholder="e.g. Nabil Bank"
                    className="h-9 w-full px-3 border border-slate-300 rounded-lg text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Bank Account Number</label>
                  <input
                    value={staffForm.bankAccountNumber}
                    onChange={(e) => setStaffForm({ ...staffForm, bankAccountNumber: e.target.value })}
                    placeholder="Account #"
                    className="h-9 w-full px-3 border border-slate-300 rounded-lg text-xs font-mono"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-5 pt-1">
                <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={staffForm.isResidentWomanRebate}
                    onChange={(e) => setStaffForm({ ...staffForm, isResidentWomanRebate: e.target.checked })}
                    className="rounded border-slate-300 text-[#2450e6]"
                  />
                  Apply 10% Resident Woman Tax Rebate
                </label>
                <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={staffForm.isActive}
                    onChange={(e) => setStaffForm({ ...staffForm, isActive: e.target.checked })}
                    className="rounded border-slate-300 text-[#2450e6]"
                  />
                  Active on Payroll
                </label>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setShowStaffModal(false)}
                  className="h-9 px-3.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="h-9 px-4 rounded-lg bg-[#2450e6] text-white text-xs font-semibold hover:bg-[#1d42c4]"
                >
                  Save Employee
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* PRINTABLE PAYSLIP MODAL */}
      {payslipPreview && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-lg shadow-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Building2 className="w-4 h-4 text-[#2450e6]" />
                <h3 className="text-sm font-bold text-slate-900">
                  Payslip · {payslipPreview.line.employeeName} ({payslipPreview.run.bsMonthLabel})
                </h3>
              </div>
              <button onClick={() => setPayslipPreview(null)} className="text-slate-400 hover:text-slate-700">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-2.5 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-500">Basic + Allowances + Bonus</span>
                <span className="font-semibold tabular-nums">Rs. {formatNepaliDecimal(payslipPreview.line.grossEarnings)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">SSF / EPF / CIT (Employee)</span>
                <span className="tabular-nums text-rose-700">
                  - Rs. {formatNepaliDecimal(payslipPreview.line.ssfEmployee + payslipPreview.line.pfEmployee + payslipPreview.line.citDeduction)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Salary TDS + 1% SST</span>
                <span className="tabular-nums text-rose-700">
                  - Rs. {formatNepaliDecimal(payslipPreview.line.monthlySalaryTds + payslipPreview.line.monthlySst)}
                </span>
              </div>
              {payslipPreview.line.advanceDeduction > 0 && (
                <div className="flex justify-between">
                  <span className="text-slate-500">Advance Recovery</span>
                  <span className="tabular-nums text-rose-700">
                    - Rs. {formatNepaliDecimal(payslipPreview.line.advanceDeduction)}
                  </span>
                </div>
              )}
              <div className="pt-2.5 border-t border-slate-200 flex justify-between text-sm font-bold">
                <span>Net Payable</span>
                <span className="text-[#2450e6] font-mono tabular-nums">Rs. {formatNepaliDecimal(payslipPreview.line.netPayable)}</span>
              </div>
            </div>
            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
              <button
                onClick={() => setPayslipPreview(null)}
                className="px-3.5 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700"
              >
                Close
              </button>
              <button
                onClick={() => handlePrintPayslip(payslipPreview.run, payslipPreview.line)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#2450e6] text-white text-xs font-semibold hover:bg-[#1d42c4]"
              >
                <Printer className="w-3.5 h-3.5" />
                Print / Save PDF
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
