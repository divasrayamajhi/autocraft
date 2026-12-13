import React from 'react';
import { Keyboard, X } from 'lucide-react';
import { useEscapeKey } from '../../hooks/useKeyboardShortcuts';

interface KeyboardShortcutsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const SHORTCUT_GROUPS = [
  {
    title: 'Dialogs & Printing',
    items: [
      { keys: ['Esc'], description: 'Close active dialog box, modal, or dropdown' },
      { keys: ['Ctrl / ⌘', 'P'], description: 'Print / Save PDF when Invoice or Job Card preview is open' },
      { keys: ['Shift', '?'], description: 'Open this Keyboard Shortcuts guide' },
      { keys: ['Alt', 'K'], description: 'Toggle Keyboard Shortcuts guide' },
    ],
  },
  {
    title: 'Quick Actions',
    items: [
      { keys: ['Alt', 'N'], description: 'New Vehicle Intake / Create Job Card' },
      { keys: ['/'], description: 'Focus search bar on the current page' },
    ],
  },
  {
    title: 'Module Navigation',
    items: [
      { keys: ['Alt', '1'], description: 'Workshop Pulse (Dashboard)' },
      { keys: ['Alt', '2'], description: 'Job Cards & Bays' },
      { keys: ['Alt', '3'], description: 'Customer Garages' },
      { keys: ['Alt', '4'], description: 'Spare Parts Master' },
      { keys: ['Alt', '5'], description: 'Invoicing & IRD Tax (Daybook)' },
      { keys: ['Alt', '6'], description: 'GL & VAT Ledger' },
      { keys: ['Alt', '7'], description: 'Warranty & Claims' },
      { keys: ['Alt', '8'], description: 'BI & Performance' },
      { keys: ['Alt', '9'], description: 'Master Settings' },
    ],
  },
];

export const KeyboardShortcutsModal: React.FC<KeyboardShortcutsModalProps> = ({
  isOpen,
  onClose,
}) => {
  useEscapeKey(isOpen, onClose);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-[#0F172A]/40 backdrop-blur-[2px] p-4"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl shadow-[0_24px_64px_-16px_rgba(16,24,40,0.18)] max-w-lg w-full border border-[#E8EBF0] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bg-white border-b border-[#ECEEF2] px-6 py-4 flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <div className="w-10 h-10 rounded-xl bg-[#F4F2FF] border border-[#E4DEFF] text-[#6347F5] flex items-center justify-center shrink-0">
              <Keyboard className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-[16px] font-bold text-[#111827] tracking-tight">Keyboard Shortcuts</h3>
              <p className="text-xs text-[#6B7280] mt-0.5">
                Press Esc anytime to close open dialogs
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close shortcuts dialog"
            className="w-9 h-9 rounded-xl border border-[#E5E7EB] bg-white hover:bg-[#F8F9FB] text-[#6B7280] hover:text-[#111827] flex items-center justify-center transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 bg-[#F8F9FB] max-h-[75vh] overflow-y-auto space-y-4 text-xs">
          {SHORTCUT_GROUPS.map((group) => (
            <div key={group.title} className="space-y-2">
              <h4 className="text-[11px] font-semibold text-[#6B7280]">
                {group.title}
              </h4>
              <div className="divide-y divide-[#ECEEF2] border border-[#E8EBF0] rounded-xl overflow-hidden bg-white">
                {group.items.map((item, idx) => (
                  <div
                    key={idx}
                    className="px-4 py-2.5 flex items-center justify-between gap-3 bg-white"
                  >
                    <span className="text-[#111827] font-medium">{item.description}</span>
                    <div className="flex items-center space-x-1 flex-shrink-0">
                      {item.keys.map((k, kIdx) => (
                        <React.Fragment key={kIdx}>
                          {kIdx > 0 && <span className="text-[#9CA3AF] text-[10px]">+</span>}
                          <kbd className="px-2 py-0.5 bg-[#F4F2FF] border border-[#E4DEFF] rounded-lg text-[11px] font-mono font-bold text-[#6347F5]">
                            {k}
                          </kbd>
                        </React.Fragment>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>

        <div className="px-6 py-4 bg-white border-t border-[#ECEEF2] flex items-center justify-between gap-3 text-[11px] text-[#6B7280]">
          <span>Shortcuts automatically pause while typing in text fields (except Esc).</span>
          <button
            type="button"
            onClick={onClose}
            className="h-9 px-5 bg-[#6347F5] hover:bg-[#5236E0] text-white text-xs font-semibold rounded-xl shadow-xs transition shrink-0 cursor-pointer"
          >
            Done (Esc)
          </button>
        </div>
      </div>
    </div>
  );
};
