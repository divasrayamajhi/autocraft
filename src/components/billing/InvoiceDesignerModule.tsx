import React, { useMemo, useState } from 'react';
import { Check, Palette, RotateCcw, Save, Upload, X } from 'lucide-react';
import type {
  BillingTemplateConfig,
  InvoiceDesignerFont,
  InvoiceDesignerHeaderStyle,
  InvoiceDesignerLogoSize,
  WorkshopProfile,
} from '../../types';
import {
  DESIGNER_COLOR_SWATCHES,
  getDefaultInvoiceDesignerConfig,
  getDesignerFontClass,
  getDesignerLogoHeightClass,
  getReadableTextColor,
  HEADER_STYLE_META,
  INVOICE_LAYOUT_CATALOG,
  resolveInvoiceLayout,
} from '../../utils/invoiceDesignerCatalog';

interface InvoiceDesignerModuleProps {
  workshopProfile: WorkshopProfile;
  templateConfig?: BillingTemplateConfig;
  onSaveTemplateConfig: (config: BillingTemplateConfig) => void;
  embedded?: boolean;
}

export const renderInvoiceHeaderDecoration = (
  style: InvoiceDesignerHeaderStyle,
  primary: string,
  accent: string,
  variantIndex: number
) => {
  switch (style) {
    case 'colour_bands':
      return (
        <div
          className="h-3 w-full"
          style={{
            background:
              variantIndex % 2 === 0
                ? primary
                : `linear-gradient(90deg, ${primary} 0%, ${primary} 70%, ${accent} 70%, ${accent} 100%)`,
          }}
        />
      );
    case 'waves':
      return (
        <svg viewBox="0 0 600 44" className="w-full h-10 block" preserveAspectRatio="none">
          <path
            d={
              variantIndex % 2 === 0
                ? 'M0,0 L600,0 L600,26 Q450,46 300,24 T0,30 Z'
                : 'M0,0 L600,0 L600,32 Q420,8 240,30 T0,22 Z'
            }
            fill={primary}
          />
          <path d="M0,30 Q180,44 360,26 T600,32 L600,40 L0,40 Z" fill={accent} opacity="0.2" />
        </svg>
      );
    case 'curves':
      return (
        <svg viewBox="0 0 600 42" className="w-full h-10 block" preserveAspectRatio="none">
          <path
            d={
              variantIndex % 2 === 0
                ? 'M0,0 L600,0 L600,18 Q300,48 0,18 Z'
                : 'M0,0 L600,0 L600,34 C420,4 180,44 0,12 Z'
            }
            fill={primary}
          />
        </svg>
      );
    case 'circles':
      return (
        <div className="relative h-10 overflow-hidden" style={{ backgroundColor: `${primary}14` }}>
          <div
            className="absolute -top-8 -left-6 w-24 h-24 rounded-full"
            style={{ backgroundColor: primary, opacity: 0.9 }}
          />
          <div
            className="absolute -top-10 left-14 w-20 h-20 rounded-full"
            style={{ backgroundColor: accent, opacity: 0.35 }}
          />
          <div
            className="absolute -bottom-8 right-6 w-20 h-20 rounded-full"
            style={{ backgroundColor: primary, opacity: 0.2 }}
          />
        </div>
      );
    case 'dots':
      return (
        <div
          className="h-7 w-full"
          style={{
            backgroundImage: `radial-gradient(${primary} 1.8px, transparent 1.8px), radial-gradient(${accent} 1.4px, transparent 1.4px)`,
            backgroundSize: '14px 14px',
            backgroundPosition: '0 0, 7px 7px',
            opacity: 0.45,
          }}
        />
      );
    case 'stripes':
      return (
        <div
          className="h-4 w-full"
          style={{
            backgroundImage: `repeating-linear-gradient(-45deg, ${primary}, ${primary} 8px, ${accent} 8px, ${accent} 14px)`,
          }}
        />
      );
    case 'rounded_boxes':
      return (
        <div className="px-4 pt-3">
          <div
            className="h-2.5 rounded-full w-full"
            style={{ background: `linear-gradient(90deg, ${primary}, ${accent})` }}
          />
        </div>
      );
    case 'clean_lines':
    default:
      return (
        <div className="px-4 pt-2 space-y-1">
          <div className="h-[3px] w-full" style={{ backgroundColor: primary }} />
          {variantIndex % 2 === 1 && <div className="h-[1px] w-full" style={{ backgroundColor: accent, opacity: 0.5 }} />}
        </div>
      );
  }
};

export const InvoiceDesignerModule: React.FC<InvoiceDesignerModuleProps> = ({
  workshopProfile,
  templateConfig,
  onSaveTemplateConfig,
  embedded = false,
}) => {
  const initialCfg = useMemo(
    () => ({
      ...getDefaultInvoiceDesignerConfig(workshopProfile.name),
      ...(templateConfig || {}),
    }),
    [templateConfig, workshopProfile.name]
  );

  const [draft, setDraft] = useState<BillingTemplateConfig>(initialCfg);
  const [styleFilter, setStyleFilter] = useState<'all' | InvoiceDesignerHeaderStyle>('all');
  const [previewMode, setPreviewMode] = useState<'VAT' | 'PAN' | 'COPY'>('VAT');
  const [savedNotice, setSavedNotice] = useState(false);

  const activeLayout = useMemo(() => resolveInvoiceLayout(draft.layoutId), [draft.layoutId]);
  const primary = draft.primaryColor || '#2450e6';
  const accent = draft.accentColor || '#0f172a';
  const primaryText = getReadableTextColor(primary);
  const fontClass = getDesignerFontClass(draft.fontFamily);
  const logoSizeClass = getDesignerLogoHeightClass(draft.logoSize);

  const filteredLayouts = useMemo(
    () =>
      styleFilter === 'all'
        ? INVOICE_LAYOUT_CATALOG
        : INVOICE_LAYOUT_CATALOG.filter((l) => l.headerStyle === styleFilter),
    [styleFilter]
  );

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || file.size > 300 * 1024) return;
    const reader = new FileReader();
    reader.onload = () => {
      setDraft((prev) => ({ ...prev, logoDataUrl: String(reader.result || ''), showLogo: true }));
    };
    reader.readAsDataURL(file);
  };

  const handleSave = () => {
    onSaveTemplateConfig({
      ...draft,
      headerStyle: activeLayout.headerStyle,
    });
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 3000);
  };

  return (
    <div className="space-y-4">
      <div className={`flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 ${embedded ? 'bg-white border border-slate-200 rounded-xl px-4 py-3' : 'border-b border-slate-200 pb-3'}`}>
        <div>
          {embedded ? (
            <h3 className="text-sm font-bold text-[#111827] tracking-tight">60-Layout Invoice Designer</h3>
          ) : (
            <h2 className="text-lg font-bold text-[#111827] tracking-tight">60-Layout Invoice Designer</h2>
          )}
          <p className="text-xs text-[#6B7280] mt-0.5 leading-snug">
            Choose from 60 IRD-compliant layouts across 8 header styles · Live preview updates before saving · Always preserves IRD bill #, PAN, VAT &amp; QR code
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={() => setDraft(getDefaultInvoiceDesignerConfig(workshopProfile.name))}
            className="h-9 inline-flex items-center gap-1.5 px-3 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset Default
          </button>
          <button
            onClick={handleSave}
            className="h-9 inline-flex items-center gap-1.5 px-3.5 rounded-lg bg-[#2450e6] text-white text-xs font-semibold hover:bg-[#1d42c4] cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            Save Invoice Design
          </button>
        </div>
      </div>

      {savedNotice && (
        <div className="flex items-center justify-between px-3.5 py-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs">
          <span>Saved "{activeLayout.name}" as your live Tax Invoice &amp; PAN Bill design.</span>
          <button onClick={() => setSavedNotice(false)}><X className="w-3.5 h-3.5" /></button>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* LEFT CONTROLS (7 cols) */}
        <div className="xl:col-span-7 space-y-4">
          {/* 1. Layout Picker with 8 Header Style Filters */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wide">1. Select Layout ({filteredLayouts.length} shown of 60)</h3>
              <span className="text-xs font-semibold text-[#2450e6]">{activeLayout.name}</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <button
                onClick={() => setStyleFilter('all')}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors ${
                  styleFilter === 'all' ? 'bg-[#2450e6] text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                All (60)
              </button>
              {HEADER_STYLE_META.map((s) => (
                <button
                  key={s.id}
                  onClick={() => setStyleFilter(s.id)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors ${
                    styleFilter === s.id ? 'bg-[#2450e6] text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {s.label} ({s.count})
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5 max-h-72 overflow-y-auto pr-1">
              {filteredLayouts.map((layout) => {
                const selected = layout.id === activeLayout.id;
                return (
                  <button
                    key={layout.id}
                    type="button"
                    onClick={() =>
                      setDraft((p) => ({ ...p, layoutId: layout.id, headerStyle: layout.headerStyle }))
                    }
                    className={`text-left rounded-lg border overflow-hidden transition-all ${
                      selected
                        ? 'border-[#2450e6] ring-2 ring-[#2450e6]/25 bg-blue-50/30'
                        : 'border-slate-200 hover:border-slate-400 bg-white'
                    }`}
                  >
                    <div className="h-7 overflow-hidden bg-slate-50">
                      {renderInvoiceHeaderDecoration(layout.headerStyle, primary, accent, layout.variantIndex)}
                    </div>
                    <div className="p-2 flex items-center justify-between gap-1">
                      <div className="truncate">
                        <div className="text-[11px] font-bold text-slate-900 truncate">#{layout.index} {layout.headerStyleLabel}</div>
                        <div className="text-[10px] text-slate-500 capitalize">
                          {layout.alignment} · {layout.tableStyle}
                        </div>
                      </div>
                      {selected && <Check className="w-3.5 h-3.5 text-[#2450e6] shrink-0" />}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2. Colours, Logo, Typography & Footer */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3.5">
            <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wide flex items-center gap-1.5">
              <Palette className="w-3.5 h-3.5 text-[#2450e6]" />
              2. Brand Colours, Logo, Typography &amp; Footer
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Primary Brand Colour</label>
                <div className="flex flex-wrap gap-1.5 mb-2">
                  {DESIGNER_COLOR_SWATCHES.map((sw) => (
                    <button
                      key={sw.hex}
                      type="button"
                      title={sw.name}
                      onClick={() => setDraft((p) => ({ ...p, primaryColor: sw.hex }))}
                      className={`w-6 h-6 rounded-full border ${
                        primary.toLowerCase() === sw.hex.toLowerCase() ? 'ring-2 ring-offset-1 ring-slate-900' : 'border-slate-300'
                      }`}
                      style={{ backgroundColor: sw.hex }}
                    />
                  ))}
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={primary}
                    onChange={(e) => setDraft((p) => ({ ...p, primaryColor: e.target.value }))}
                    className="w-9 h-8 border border-slate-300 rounded cursor-pointer"
                  />
                  <input
                    value={primary}
                    onChange={(e) => setDraft((p) => ({ ...p, primaryColor: e.target.value }))}
                    className="w-28 px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Accent Colour</label>
                <div className="flex flex-wrap gap-1.5 mb-2">
                  {DESIGNER_COLOR_SWATCHES.map((sw) => (
                    <button
                      key={sw.hex}
                      type="button"
                      title={sw.name}
                      onClick={() => setDraft((p) => ({ ...p, accentColor: sw.hex }))}
                      className={`w-6 h-6 rounded-full border ${
                        accent.toLowerCase() === sw.hex.toLowerCase() ? 'ring-2 ring-offset-1 ring-slate-900' : 'border-slate-300'
                      }`}
                      style={{ backgroundColor: sw.hex }}
                    />
                  ))}
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={accent}
                    onChange={(e) => setDraft((p) => ({ ...p, accentColor: e.target.value }))}
                    className="w-9 h-8 border border-slate-300 rounded cursor-pointer"
                  />
                  <input
                    value={accent}
                    onChange={(e) => setDraft((p) => ({ ...p, accentColor: e.target.value }))}
                    className="w-28 px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs font-mono"
                  />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-slate-100">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Logo Size</label>
                <div className="grid grid-cols-3 gap-1">
                  {(['small', 'medium', 'large'] as InvoiceDesignerLogoSize[]).map((sz) => (
                    <button
                      key={sz}
                      type="button"
                      onClick={() => setDraft((p) => ({ ...p, logoSize: sz }))}
                      className={`py-1.5 rounded text-xs font-semibold capitalize border ${
                        (draft.logoSize || 'medium') === sz
                          ? 'bg-[#2450e6] text-white border-[#2450e6]'
                          : 'bg-white text-slate-700 border-slate-300'
                      }`}
                    >
                      {sz}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Font Style</label>
                <div className="grid grid-cols-3 gap-1">
                  {(['sans', 'serif', 'typewriter'] as InvoiceDesignerFont[]).map((ft) => (
                    <button
                      key={ft}
                      type="button"
                      onClick={() => setDraft((p) => ({ ...p, fontFamily: ft }))}
                      className={`py-1.5 rounded text-xs font-semibold capitalize border ${
                        (draft.fontFamily || 'sans') === ft
                          ? 'bg-[#2450e6] text-white border-[#2450e6]'
                          : 'bg-white text-slate-700 border-slate-300'
                      }`}
                    >
                      {ft}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Company Logo</label>
                <label className="inline-flex items-center justify-center gap-1.5 w-full py-1.5 px-3 rounded border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  {draft.logoDataUrl ? 'Change Logo' : 'Upload Logo'}
                  <input type="file" accept="image/*" onChange={handleLogoUpload} className="hidden" />
                </label>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-100 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Custom Footer Message</label>
                <input
                  value={draft.footerNote}
                  onChange={(e) => setDraft((p) => ({ ...p, footerNote: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Invoice Terms</label>
                <input
                  value={draft.termsText}
                  onChange={(e) => setDraft((p) => ({ ...p, termsText: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
            </div>
          </div>
        </div>

        {/* RIGHT LIVE PREVIEW (5 cols) */}
        <div className="xl:col-span-5 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-600 uppercase tracking-wider">Live Bill Preview</span>
            <div className="inline-flex rounded-lg border border-slate-300 overflow-hidden text-[11px]">
              {(
                [
                  { id: 'VAT', label: '13% VAT Tax Invoice' },
                  { id: 'PAN', label: 'PAN Bill (Non-VAT)' },
                  { id: 'COPY', label: 'Reprint Copy' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  onClick={() => setPreviewMode(m.id)}
                  className={`px-2.5 py-1 font-semibold ${
                    previewMode === m.id ? 'bg-[#2450e6] text-white' : 'bg-white text-slate-600'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          <div className={`bg-white border border-slate-300 rounded-xl shadow-sm overflow-hidden ${fontClass}`}>
            {renderInvoiceHeaderDecoration(activeLayout.headerStyle, primary, accent, activeLayout.variantIndex)}

            <div className="p-5 space-y-4">
              {previewMode === 'COPY' && (
                <div className="text-center py-1 rounded bg-amber-50 border border-amber-300 text-[11px] font-bold text-amber-900 tracking-wider">
                  COPY OF ORIGINAL (REPRINT #2)
                </div>
              )}

              {/* Header Row */}
              <div
                className={`flex gap-3 ${
                  activeLayout.alignment === 'center'
                    ? 'flex-col items-center text-center'
                    : activeLayout.alignment === 'left'
                      ? 'flex-col items-start'
                      : 'items-start justify-between'
                }`}
              >
                <div className={activeLayout.alignment === 'center' ? 'flex flex-col items-center' : ''}>
                  {draft.showLogo && draft.logoDataUrl && (
                    <img src={draft.logoDataUrl} alt="Logo" className={`${logoSizeClass} object-contain mb-1.5`} />
                  )}
                  <div className="text-base font-bold text-slate-900">{workshopProfile.name}</div>
                  <div className="text-[11px] text-slate-500">
                    {workshopProfile.address || 'Kathmandu, Nepal'} · PAN/VAT: {workshopProfile.panVatNumber || '601234567'}
                  </div>
                </div>
                <div className={activeLayout.alignment === 'split' ? 'text-right' : ''}>
                  <span
                    className="inline-block px-2.5 py-1 rounded text-[11px] font-bold tracking-wide"
                    style={{ backgroundColor: primary, color: primaryText }}
                  >
                    {previewMode === 'PAN' ? 'ABBREVIATED / PAN BILL' : 'TAX INVOICE'}
                  </span>
                  <div className="text-xs font-mono font-bold text-slate-900 mt-1">INV-2083/84-000142</div>
                  <div className="text-[11px] text-slate-500">Date: 2083-08-29 BS (2026-12-15)</div>
                </div>
              </div>

              {/* Buyer Info */}
              <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-[11px] flex justify-between">
                <div>
                  <div className="text-slate-500">Buyer:</div>
                  <div className="font-bold text-slate-900">Himalayan Motors Pvt. Ltd.</div>
                </div>
                <div className="text-right">
                  <div className="text-slate-500">Buyer PAN:</div>
                  <div className="font-mono font-semibold text-slate-900">609876543</div>
                </div>
              </div>

              {/* Line Items Table */}
              <table className="w-full text-[11px]">
                <thead>
                  <tr
                    style={
                      activeLayout.tableStyle === 'boxed' || activeLayout.tableStyle === 'striped'
                        ? { backgroundColor: primary, color: primaryText }
                        : { borderBottom: `2px solid ${primary}`, color: '#0f172a' }
                    }
                  >
                    <th className="text-left px-2 py-1.5 font-semibold">Description</th>
                    <th className="text-right px-2 py-1.5 font-semibold">Qty</th>
                    <th className="text-right px-2 py-1.5 font-semibold">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  <tr className={activeLayout.tableStyle === 'striped' ? 'bg-slate-50/70' : ''}>
                    <td className="px-2 py-2">
                      <div className="font-semibold text-slate-900">Synthetic Engine Oil 5W-30</div>
                      <div className="text-[10px] text-slate-500">Batch B2083-09 · Exp 2027-08-30</div>
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums">4</td>
                    <td className="px-2 py-2 text-right tabular-nums">6,000.00</td>
                  </tr>
                  <tr>
                    <td className="px-2 py-2">
                      <div className="font-semibold text-slate-900">AGM Battery 12V 70Ah</div>
                      <div className="text-[10px] text-slate-500">SN: BAT-998120 · Warranty till 2027-12-15</div>
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums">1</td>
                    <td className="px-2 py-2 text-right tabular-nums">14,000.00</td>
                  </tr>
                </tbody>
              </table>

              {/* Totals & QR */}
              <div className="flex items-end justify-between gap-3 pt-2 border-t border-slate-200">
                <div className="text-[10px] text-slate-500 space-y-1">
                  <div className="w-14 h-14 border border-slate-300 rounded flex items-center justify-center font-mono text-[9px] text-slate-600 bg-slate-50">
                    IRD QR
                  </div>
                  <div>CBMS Synced</div>
                </div>
                <div className="w-48 text-xs space-y-1">
                  <div className="flex justify-between">
                    <span className="text-slate-500">Taxable</span>
                    <span className="tabular-nums">20,000.00</span>
                  </div>
                  {previewMode !== 'PAN' && (
                    <div className="flex justify-between">
                      <span className="text-slate-500">13% VAT</span>
                      <span className="tabular-nums">2,600.00</span>
                    </div>
                  )}
                  <div
                    className="flex justify-between px-2 py-1.5 rounded font-bold tabular-nums"
                    style={{ backgroundColor: primary, color: primaryText }}
                  >
                    <span>Grand Total</span>
                    <span>Rs. {previewMode === 'PAN' ? '20,000.00' : '22,600.00'}</span>
                  </div>
                </div>
              </div>

              <div className="pt-2 border-t border-slate-100 text-[10px] text-slate-500">
                <div>{draft.footerNote}</div>
                {draft.showTerms && draft.termsText && <div className="mt-0.5 text-slate-400">{draft.termsText}</div>}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
