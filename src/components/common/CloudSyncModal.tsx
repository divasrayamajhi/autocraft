import React, { useState } from 'react';
import { Cloud, RefreshCw, Download, Upload, RotateCcw, CheckCircle2, AlertCircle, HardDrive, X } from 'lucide-react';
import { storage, AppDatabase } from '../../services/storageService';
import { useEscapeKey } from '../../hooks/useKeyboardShortcuts';

interface CloudSyncModalProps {
  isOpen: boolean;
  onClose: () => void;
  onDataUpdated: () => void;
  lastCloudSync: string;
}

export const CloudSyncModal: React.FC<CloudSyncModalProps> = ({
  isOpen,
  onClose,
  onDataUpdated,
  lastCloudSync
}) => {
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncStatus, setSyncStatus] = useState<'idle' | 'success' | 'error'>('idle');
  const [importError, setImportError] = useState<string | null>(null);

  useEscapeKey(Boolean(isOpen), onClose);

  if (!isOpen) return null;

  const handleCloudSync = async () => {
    setIsSyncing(true);
    setSyncStatus('idle');
    try {
      await storage.syncCloud();
      setSyncStatus('success');
      onDataUpdated();
      setTimeout(() => {
        setSyncStatus('idle');
      }, 3000);
    } catch (err) {
      setSyncStatus('error');
    } finally {
      setIsSyncing(false);
    }
  };

  const handleExportBackup = () => {
    const jsonStr = storage.exportBackupJson();
    const blob = new Blob([jsonStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `autocraft_pro_backup_${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleImportBackup = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const content = event.target?.result as string;
        const success = storage.importBackupJson(content);
        if (success) {
          setImportError(null);
          onDataUpdated();
          alert('Database successfully restored from JSON backup!');
          onClose();
        } else {
          setImportError('Invalid backup file structure.');
        }
      } catch (err) {
        setImportError('Failed to read or parse JSON file.');
      }
    };
    reader.readAsText(file);
  };

  const handleResetDemo = () => {
    if (confirm('Are you sure you want to reset all AutoCraft Pro records back to default demo data? All custom records will be replaced.')) {
      storage.resetToDemo();
      onDataUpdated();
      alert('AutoCraft Pro database restored to demo state.');
      onClose();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/40 backdrop-blur-[2px] p-4"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl shadow-[0_24px_64px_-16px_rgba(16,24,40,0.18)] max-w-lg w-full border border-[#E8EBF0] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-6 py-4 bg-white border-b border-[#ECEEF2]">
          <div className="flex items-center space-x-3">
            <div className="w-10 h-10 rounded-xl bg-[#F4F2FF] border border-[#E4DEFF] text-[#6347F5] flex items-center justify-center shrink-0">
              <Cloud className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-[16px] font-bold text-[#111827] tracking-tight">Cloud Sync &amp; Data Storage</h3>
              <p className="text-xs text-[#6B7280] mt-0.5">Local-First Storage with Cloud Replication</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close cloud sync modal"
            className="w-9 h-9 rounded-xl border border-[#E5E7EB] bg-white hover:bg-[#F8F9FB] text-[#6B7280] hover:text-[#111827] flex items-center justify-center transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 bg-[#F8F9FB] space-y-4 text-sm">
          {/* Active status */}
          <div className="p-4 rounded-xl bg-white border border-[#E8EBF0] flex items-center justify-between gap-3">
            <div>
              <div className="flex items-center space-x-2">
                <span className="w-2.5 h-2.5 rounded-full bg-[#16A34A] animate-pulse"></span>
                <span className="font-semibold text-[#111827] text-xs">Local Storage Active</span>
              </div>
              <p className="text-xs text-[#6B7280] mt-1">
                Last Cloud Sync: <span className="font-mono text-[#374151]">{new Date(lastCloudSync).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span>
              </p>
            </div>
            <button
              type="button"
              onClick={handleCloudSync}
              disabled={isSyncing}
              className="inline-flex items-center space-x-1.5 h-9 px-4 bg-[#6347F5] hover:bg-[#5236E0] disabled:opacity-50 text-white rounded-xl text-xs font-semibold shadow-xs transition cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
              <span>{isSyncing ? 'Syncing...' : 'Sync Now'}</span>
            </button>
          </div>

          {syncStatus === 'success' && (
            <div className="p-3 bg-[#ECFDF3] border border-[#BBF7D0] rounded-xl text-[#15803D] text-xs flex items-center space-x-2">
              <CheckCircle2 className="w-4 h-4 text-[#16A34A] shrink-0" />
              <span>Cloud replica synced successfully with all workshop tables.</span>
            </div>
          )}

          {importError && (
            <div className="p-3 bg-[#FEF2F2] border border-[#FECACA] rounded-xl text-[#B91C1C] text-xs flex items-center space-x-2">
              <AlertCircle className="w-4 h-4 text-[#DC2626] shrink-0" />
              <span>{importError}</span>
            </div>
          )}

          {/* Backup & Restore controls */}
          <div className="bg-white rounded-xl border border-[#E8EBF0] p-4 space-y-3">
            <h4 className="text-xs font-semibold text-[#374151]">
              Data Portability &amp; Backup
            </h4>

            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={handleExportBackup}
                className="flex items-center justify-center space-x-2 h-10 px-3 bg-white hover:bg-[#F8F9FB] border border-[#E5E7EB] hover:border-[#6347F5]/50 rounded-xl text-xs font-semibold text-[#374151] transition cursor-pointer"
              >
                <Download className="w-4 h-4 text-[#6347F5]" />
                <span>Export JSON</span>
              </button>

              <label className="flex items-center justify-center space-x-2 h-10 px-3 bg-white hover:bg-[#F8F9FB] border border-[#E5E7EB] hover:border-[#6347F5]/50 rounded-xl text-xs font-semibold text-[#374151] transition cursor-pointer">
                <Upload className="w-4 h-4 text-[#6347F5]" />
                <span>Restore JSON</span>
                <input
                  type="file"
                  accept=".json"
                  onChange={handleImportBackup}
                  className="hidden"
                />
              </label>
            </div>

            <div className="pt-1">
              <button
                type="button"
                onClick={handleResetDemo}
                className="w-full flex items-center justify-center space-x-2 h-9 px-3 text-xs font-semibold text-[#DC2626] hover:bg-[#FEF2F2] border border-transparent hover:border-[#FECACA] rounded-xl transition cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset to Factory Demo Workshop Records</span>
              </button>
            </div>
          </div>
        </div>

        <div className="px-6 py-4 bg-white border-t border-[#ECEEF2] flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="h-9 px-4 border border-[#E5E7EB] bg-white hover:bg-[#F8F9FB] text-[#374151] text-xs font-semibold rounded-xl transition cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
