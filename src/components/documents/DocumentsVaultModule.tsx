import React, { useMemo, useRef, useState } from 'react';
import {
  Cloud,
  Download,
  Eye,
  FileText,
  FolderArchive,
  HardDrive,
  Paperclip,
  RotateCcw,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { AutoBackupSnapshot, DocumentAttachment } from '../../types';
import { generateUniqueId } from '../../utils/accountingEngine';

interface DocumentsVaultModuleProps {
  initialView?: 'vault' | 'backups';
  documents: DocumentAttachment[];
  backupSnapshots: AutoBackupSnapshot[];
  currentUserName: string;
  onAddDocument: (doc: DocumentAttachment) => void;
  onUpdateDocument: (doc: DocumentAttachment) => void;
  onCreateManualBackup: () => void;
  onExportFullBackupJson: () => void;
  onImportFullBackupJson: (rawJson: string) => { ok: boolean; message: string };
}

const ENTITY_TYPES: DocumentAttachment['entityType'][] = [
  'Invoice',
  'Purchase Bill',
  'Expense',
  'Loan',
  'Fixed Asset',
  'Payroll',
  'Tax Filing',
  'General',
];

const formatBytes = (bytes: number): string => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
};

export const DocumentsVaultModule: React.FC<DocumentsVaultModuleProps> = ({
  initialView = 'vault',
  documents,
  backupSnapshots,
  currentUserName,
  onAddDocument,
  onUpdateDocument,
  onCreateManualBackup,
  onExportFullBackupJson,
  onImportFullBackupJson,
}) => {
  const [viewMode, setViewMode] = useState<'vault' | 'trash' | 'backups'>(initialView);
  React.useEffect(() => {
    setViewMode(initialView);
  }, [initialView]);
  const [search, setSearch] = useState('');
  const [entityFilter, setEntityFilter] = useState<string>('ALL');
  const [showAttachModal, setShowAttachModal] = useState(false);
  const [previewDoc, setPreviewDoc] = useState<DocumentAttachment | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const restoreInputRef = useRef<HTMLInputElement>(null);

  const [attachForm, setAttachForm] = useState({
    title: '',
    entityType: 'Purchase Bill' as DocumentAttachment['entityType'],
    entityRef: '',
    fileName: '',
    mimeType: '',
    sizeBytes: 0,
    dataUrl: '',
  });

  const filteredDocs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return documents.filter((d) => {
      if (viewMode === 'trash' && !d.isTrashed) return false;
      if (viewMode === 'vault' && d.isTrashed) return false;
      if (entityFilter !== 'ALL' && d.entityType !== entityFilter) return false;
      if (!q) return true;
      return (
        d.title.toLowerCase().includes(q) ||
        d.fileName.toLowerCase().includes(q) ||
        d.entityRef.toLowerCase().includes(q) ||
        d.entityType.toLowerCase().includes(q)
      );
    });
  }, [documents, viewMode, entityFilter, search]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 350 * 1024) {
      setBanner({
        type: 'error',
        text: 'File exceeds 350 KB inline vault limit. Please upload a compressed scan/PDF or photo under 350 KB.',
      });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setAttachForm((prev) => ({
        ...prev,
        title: prev.title || file.name.replace(/\.[^.]+$/, ''),
        fileName: file.name,
        mimeType: file.type || 'application/octet-stream',
        sizeBytes: file.size,
        dataUrl: String(reader.result || ''),
      }));
    };
    reader.readAsDataURL(file);
  };

  const handleAttachSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!attachForm.dataUrl || !attachForm.title.trim()) return;
    const doc: DocumentAttachment = {
      id: generateUniqueId('DOC'),
      title: attachForm.title.trim(),
      fileName: attachForm.fileName,
      mimeType: attachForm.mimeType,
      sizeBytes: attachForm.sizeBytes,
      entityType: attachForm.entityType,
      entityId: attachForm.entityRef.trim() || 'GENERAL',
      entityRef: attachForm.entityRef.trim() || 'General Vault',
      dataUrl: attachForm.dataUrl,
      uploadedBy: currentUserName,
      uploadedAt: new Date().toISOString(),
      isTrashed: false,
    };
    onAddDocument(doc);
    setShowAttachModal(false);
    setAttachForm({
      title: '',
      entityType: 'Purchase Bill',
      entityRef: '',
      fileName: '',
      mimeType: '',
      sizeBytes: 0,
      dataUrl: '',
    });
    setBanner({
      type: 'success',
      text: `Attached "${doc.title}" to ${doc.entityType} (${doc.entityRef}) without altering any locked invoice records.`,
    });
  };

  const handleRestoreFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const res = onImportFullBackupJson(String(reader.result || ''));
      setBanner({ type: res.ok ? 'success' : 'error', text: res.message });
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const trashedCount = documents.filter((d) => d.isTrashed).length;
  const activeCount = documents.filter((d) => !d.isTrashed).length;

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-slate-200 pb-3">
        <div>
          <h2 className="text-lg font-bold text-[#111827] tracking-tight">Documents Vault &amp; Backups</h2>
          <p className="text-xs text-[#6B7280] mt-0.5 leading-snug">
            Attach scans, PDFs &amp; photos to any bill, expense, loan or asset · Automatic daily backups &amp; 1-click full restore
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setShowAttachModal(true)}
            className="h-9 inline-flex items-center gap-1.5 px-3.5 rounded-lg bg-[#2450e6] text-white text-xs font-semibold hover:bg-[#1d42c4]"
          >
            <Paperclip className="w-3.5 h-3.5" />
            Attach Document
          </button>
        </div>
      </div>

      {banner && (
        <div
          className={`flex items-center justify-between px-3.5 py-2.5 rounded-lg border text-xs ${
            banner.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <span>{banner.text}</span>
          <button onClick={() => setBanner(null)}><X className="w-3.5 h-3.5" /></button>
        </div>
      )}

      {/* Sub-tabs */}
      <div className="flex items-center gap-1 border-b border-[#E8EBF0] overflow-x-auto">
        {(
          [
            { id: 'vault', label: `Documents Vault (${activeCount})`, icon: FolderArchive },
            { id: 'trash', label: `Trash (${trashedCount})`, icon: Trash2 },
            { id: 'backups', label: `Auto Backups & Restore (${backupSnapshots.length})`, icon: HardDrive },
          ] as const
        ).map((t) => {
          const Icon = t.icon;
          const active = viewMode === t.id;
          return (
            <button
              key={t.id}
              onClick={() => setViewMode(t.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border-b-2 whitespace-nowrap transition-colors ${
                active
                  ? 'border-[#2450e6] text-[#2450e6]'
                  : 'border-transparent text-[#6B7280] hover:text-[#111827] hover:border-slate-300'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* VAULT & TRASH VIEWS */}
      {(viewMode === 'vault' || viewMode === 'trash') && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search title, file name, or bill ref…"
                  className="pl-9 pr-3 py-2 border border-slate-300 rounded-lg text-xs w-64"
                />
              </div>
              <select
                value={entityFilter}
                onChange={(e) => setEntityFilter(e.target.value)}
                className="px-3 py-2 border border-slate-300 rounded-lg text-xs bg-white"
              >
                <option value="ALL">All Document Types</option>
                {ENTITY_TYPES.map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
            </div>
            <div className="text-xs text-slate-500">
              Attachments are stored independently from IRD invoices so adding scans never unlocks or mutates issued bills.
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            {filteredDocs.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                {viewMode === 'trash'
                  ? 'Trash is empty.'
                  : 'No documents attached yet. Click Attach Document to store supplier bills, tax vouchers, loan agreements, or receipts.'}
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {filteredDocs.map((doc) => (
                  <div key={doc.id} className="px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70">
                    <div className="flex items-start gap-3">
                      <div className="w-9 h-9 rounded-lg bg-blue-50 text-[#2450e6] flex items-center justify-center shrink-0">
                        <FileText className="w-4 h-4" />
                      </div>
                      <div>
                        {renamingId === doc.id ? (
                          <div className="flex items-center gap-2">
                            <input
                              value={renameText}
                              onChange={(e) => setRenameText(e.target.value)}
                              className="px-2 py-1 border border-slate-300 rounded text-xs"
                            />
                            <button
                              onClick={() => {
                                if (renameText.trim()) onUpdateDocument({ ...doc, title: renameText.trim() });
                                setRenamingId(null);
                              }}
                              className="text-xs font-semibold text-[#2450e6]"
                            >
                              Save
                            </button>
                          </div>
                        ) : (
                          <div className="font-semibold text-xs text-slate-900">{doc.title}</div>
                        )}
                        <div className="text-xs text-slate-500 mt-0.5">
                          {doc.entityType} · Ref {doc.entityRef} · {doc.fileName} · {formatBytes(doc.sizeBytes)} · Uploaded by {doc.uploadedBy}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-3 text-xs">
                      <button
                        onClick={() => setPreviewDoc(doc)}
                        className="inline-flex items-center gap-1 font-semibold text-[#2450e6] hover:underline"
                      >
                        <Eye className="w-3.5 h-3.5" /> Preview
                      </button>
                      {!doc.isTrashed ? (
                        <>
                          <button
                            onClick={() => {
                              setRenamingId(doc.id);
                              setRenameText(doc.title);
                            }}
                            className="font-semibold text-slate-600 hover:underline"
                          >
                            Rename
                          </button>
                          <button
                            onClick={() =>
                              onUpdateDocument({ ...doc, isTrashed: true, trashedAt: new Date().toISOString() })
                            }
                            className="font-semibold text-rose-600 hover:underline"
                          >
                            Trash
                          </button>
                        </>
                      ) : (
                        <button
                          onClick={() => onUpdateDocument({ ...doc, isTrashed: false, trashedAt: undefined })}
                          className="inline-flex items-center gap-1 font-semibold text-emerald-700 hover:underline"
                        >
                          <RotateCcw className="w-3.5 h-3.5" /> Restore
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* AUTOMATIC DAILY BACKUPS & RESTORE */}
      {viewMode === 'backups' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
              <div className="flex items-center gap-2">
                <HardDrive className="w-4 h-4 text-[#2450e6]" />
                <h3 className="text-sm font-bold text-slate-900">Your Data, Your Computer (Full Backup &amp; Restore)</h3>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Automatic daily snapshots are taken locally on this device, and you can export or restore a complete portable JSON bundle containing every ledger, bill, payroll run, fixed asset, loan, and attached document.
              </p>
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  onClick={() => {
                    onCreateManualBackup();
                    setBanner({ type: 'success', text: 'Created local backup snapshot.' });
                  }}
                  className="h-9 inline-flex items-center gap-1.5 px-3 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <HardDrive className="w-3.5 h-3.5" />
                  Take Snapshot Now
                </button>
                <button
                  onClick={onExportFullBackupJson}
                  className="h-9 inline-flex items-center gap-1.5 px-3.5 rounded-lg bg-[#2450e6] text-white text-xs font-semibold hover:bg-[#1d42c4]"
                >
                  <Download className="w-3.5 h-3.5" />
                  Export Full Backup (.json)
                </button>
                <button
                  onClick={() => restoreInputRef.current?.click()}
                  className="h-9 inline-flex items-center gap-1.5 px-3 rounded-lg border border-[#2450e6] text-[#2450e6] text-xs font-semibold hover:bg-blue-50"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Restore from Backup File
                </button>
                <input
                  ref={restoreInputRef}
                  type="file"
                  accept="application/json,.json"
                  onChange={handleRestoreFileChange}
                  className="hidden"
                />
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
              <div className="flex items-center gap-2">
                <Cloud className="w-4 h-4 text-[#2450e6]" />
                <h3 className="text-sm font-bold text-slate-900">Cloud Sync &amp; Google Drive Backup</h3>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                All ERP data automatically persists to your secured cloud database in real time and snapshots daily in browser storage. Want scheduled exports directly into your personal Google Drive folder? Ask anytime to enable live Google Drive OAuth sync.
              </p>
              <div className="text-xs text-emerald-700 font-semibold">
                Active: Real-time Cloud Database Sync + Automatic Daily Local Snapshots
              </div>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-700">
              Snapshot History ({backupSnapshots.length})
            </div>
            {backupSnapshots.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                No snapshots taken yet. Daily automatic snapshots appear here automatically.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 text-xs">
                {backupSnapshots.map((snap) => (
                  <div key={snap.id} className="px-4 py-3 flex items-center justify-between">
                    <div>
                      <div className="font-semibold text-slate-900">
                        {snap.backupDate} · {snap.trigger}
                      </div>
                      <div className="text-slate-500">
                        {snap.recordCount} records · {snap.documentCount} documents · {formatBytes(snap.sizeBytes)}
                      </div>
                    </div>
                    <span className="text-slate-500 font-mono">{snap.createdAt.slice(0, 19).replace('T', ' ')}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ATTACH DOCUMENT MODAL */}
      {showAttachModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-md shadow-xl">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">Attach Scan / PDF / Photo</h3>
              <button onClick={() => setShowAttachModal(false)}><X className="w-5 h-5 text-slate-400" /></button>
            </div>
            <form onSubmit={handleAttachSubmit} className="p-5 space-y-3 text-xs">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Attach To</label>
                <select value={attachForm.entityType} onChange={(e) => setAttachForm({ ...attachForm, entityType: e.target.value as DocumentAttachment['entityType'] })} className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white">
                  {ENTITY_TYPES.map((t) => (
                    <option key={t} value={t}>{t}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Reference # (Invoice / Bill / Loan / Asset Code)</label>
                <input value={attachForm.entityRef} onChange={(e) => setAttachForm({ ...attachForm, entityRef: e.target.value })} placeholder="e.g. PB-2083-0014" className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Document Title *</label>
                <input required value={attachForm.title} onChange={(e) => setAttachForm({ ...attachForm, title: e.target.value })} placeholder="e.g. Supplier Tax Invoice Scan" className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Select File (Image or PDF, max 350 KB) *</label>
                <input type="file" required accept="image/*,application/pdf" onChange={handleFileChange} className="w-full text-xs" />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowAttachModal(false)} className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold">Cancel</button>
                <button type="submit" disabled={!attachForm.dataUrl} className="px-4 py-2 rounded-lg bg-[#2450e6] text-white text-xs font-semibold disabled:opacity-40">Attach</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* PREVIEW DOCUMENT MODAL */}
      {previewDoc && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-2xl shadow-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <div className="text-sm font-bold text-slate-900">
                {previewDoc.title} <span className="text-xs font-normal text-slate-500">({previewDoc.fileName})</span>
              </div>
              <button onClick={() => setPreviewDoc(null)}><X className="w-5 h-5 text-slate-400" /></button>
            </div>
            <div className="p-4 max-h-[70vh] overflow-auto flex justify-center bg-slate-50">
              {previewDoc.mimeType.startsWith('image/') ? (
                <img src={previewDoc.dataUrl} alt={previewDoc.title} className="max-w-full rounded border border-slate-200" />
              ) : (
                <iframe src={previewDoc.dataUrl} title={previewDoc.title} className="w-full h-[60vh] border border-slate-200 rounded bg-white" />
              )}
            </div>
            <div className="px-5 py-3 bg-white border-t border-slate-200 flex justify-end gap-2">
              <a
                href={previewDoc.dataUrl}
                download={previewDoc.fileName}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#2450e6] text-white text-xs font-semibold"
              >
                <Download className="w-3.5 h-3.5" /> Download
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
