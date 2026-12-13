import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  Bug,
  Calendar,
  CheckCircle2,
  Clock,
  Copy,
  Cpu,
  FileText,
  Film,
  Headphones,
  Image as ImageIcon,
  Lock,
  MessageSquare,
  Monitor,
  Paperclip,
  PhoneCall,
  Plus,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Star,
  UserCheck,
  X,
} from 'lucide-react';
import { APP_ROOT_DOMAIN, TenantRecord } from '../../services/apiClient';
import { AppDatabase } from '../../services/storageService';
import {
  DeveloperPortalOpsState,
  DiagnosticReportSnapshot,
  generateSupportAppointmentRef,
  generateSupportTicketRef,
  loadDeveloperPortalOps,
  mutateDeveloperPortalOps,
  readSupportFilesToAttachments,
  RemoteSessionAuditEntry,
  RemoteSessionRequest,
  SLA_MINUTES_BY_PRIORITY,
  subscribeDeveloperPortalOps,
  SUPPORT_TICKET_CATEGORIES,
  SUPPORT_TICKET_STATUS_FLOW,
  SupportAppointment,
  SupportAttachment,
  SupportCategory,
  SupportChatMessage,
  SupportPriority,
  SupportStatus,
  SupportTicket,
} from '../../services/developerPortalStore';
import {
  syncRemoteSessionLogToCloud,
  syncSupportAppointmentToCloud,
  syncSupportTicketToCloud,
} from '../../services/supportRealtimeService';
import { useEscapeKey } from '../../hooks/useKeyboardShortcuts';
import { UserAccount, UserRole } from '../../types';

interface WorkshopSupportHubProps {
  activeTenant: TenantRecord | null;
  db: AppDatabase;
  currentUser: UserAccount;
  userRole: UserRole;
  isCloudSynced: boolean;
  ownerUid?: string;
  externalSubTab?: string;
  onSubTabChange?: (subTab: string) => void;
}

type SupportSubTab = 'tickets' | 'remote_diagnostics' | 'appointments';

const NPT_TIME_SLOTS = [
  '09:30 AM – 10:15 AM NPT',
  '11:00 AM – 11:45 AM NPT',
  '01:30 PM – 02:15 PM NPT',
  '03:30 PM – 04:15 PM NPT',
  '05:00 PM – 05:45 PM NPT',
];

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatTimestamp(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getNepalAvailabilityStatus(): {
  isOnline: boolean;
  label: string;
  nptClock: string;
  detail: string;
} {
  const now = new Date();
  // Nepal Time = UTC + 5:45
  const utcMs = now.getTime() + now.getTimezoneOffset() * 60_000;
  const nptDate = new Date(utcMs + (5 * 60 + 45) * 60_000);
  const day = nptDate.getDay(); // 0 = Sun, 6 = Sat
  const hour = nptDate.getHours();
  const min = nptDate.getMinutes();
  const hh = String(hour % 12 || 12).padStart(2, '0');
  const mm = String(min).padStart(2, '0');
  const ampm = hour >= 12 ? 'PM' : 'AM';
  const nptClock = `${hh}:${mm} ${ampm} NPT`;

  const isOnline = day === 6 ? hour >= 10 && hour < 17 : hour >= 8 && hour < 20;
  return {
    isOnline,
    label: isOnline ? 'Support Engineers Online' : 'After-Hours Critical On-Call',
    nptClock,
    detail: isOnline
      ? 'Live chat, remote assistance & ticketing active (Sun–Fri 08:00–20:00 NPT, Sat 10:00–17:00 NPT)'
      : 'Critical (P1) issues receive 15-min on-call response; standard tickets queue for 08:00 NPT.',
  };
}

function statusBadgeClass(status: SupportStatus): string {
  switch (status) {
    case 'Open':
      return 'bg-sky-50 text-[#0284C7] border-sky-200';
    case 'Assigned':
      return 'bg-slate-100 text-[#2450e6] border-slate-300';
    case 'In Progress':
      return 'bg-amber-50 text-amber-800 border-amber-200';
    case 'Waiting for Workshop':
      return 'bg-orange-50 text-orange-800 border-orange-200';
    case 'Resolved':
      return 'bg-emerald-50 text-[#16A34A] border-emerald-200';
    case 'Closed':
      return 'bg-slate-100 text-[#475569] border-slate-200';
  }
}

function priorityBadgeClass(priority: SupportPriority): string {
  switch (priority) {
    case 'Critical':
      return 'bg-red-50 text-[#DC2626] border-red-200';
    case 'High':
      return 'bg-amber-50 text-amber-800 border-amber-200';
    case 'Medium':
      return 'bg-sky-50 text-[#0284C7] border-sky-200';
    case 'Low':
      return 'bg-slate-100 text-[#475569] border-slate-200';
  }
}

function remoteStatusBadgeClass(status: RemoteSessionRequest['status']): string {
  switch (status) {
    case 'Pending Admin Consent':
      return 'bg-amber-50 text-amber-800 border-amber-200';
    case 'Consent Granted (Active)':
      return 'bg-emerald-50 text-[#16A34A] border-emerald-200';
    case 'Consent Denied':
      return 'bg-red-50 text-[#DC2626] border-red-200';
    case 'Ended':
      return 'bg-slate-100 text-[#475569] border-slate-200';
  }
}

export const WorkshopSupportHub: React.FC<WorkshopSupportHubProps> = ({
  activeTenant,
  db,
  currentUser,
  userRole,
  isCloudSynced,
  ownerUid,
  externalSubTab,
  onSubTabChange,
}) => {
  const tenantSubdomain = activeTenant?.subdomain || 'lavish';
  const tenantName = activeTenant?.companyName || db.profile.workshopName || 'Workshop Workspace';
  const isWorkshopAdmin = userRole === 'Admin';
  const cloudMeta = useMemo(
    () => ({
      ownerUid: ownerUid || activeTenant?.ownerUid,
      tenantAdminEmail: activeTenant?.adminEmail || currentUser.email,
      actorIsDeveloper: false,
    }),
    [ownerUid, activeTenant?.ownerUid, activeTenant?.adminEmail, currentUser.email]
  );

  const [opsState, setOpsState] = useState<DeveloperPortalOpsState>(() => loadDeveloperPortalOps());
  const [activeSubTab, setActiveSubTab] = useState<SupportSubTab>(() =>
    externalSubTab === 'tickets' ||
    externalSubTab === 'remote_diagnostics' ||
    externalSubTab === 'appointments'
      ? externalSubTab
      : 'tickets'
  );

  useEffect(() => {
    if (
      externalSubTab === 'tickets' ||
      externalSubTab === 'remote_diagnostics' ||
      externalSubTab === 'appointments'
    ) {
      setActiveSubTab((prev) => (prev === externalSubTab ? prev : externalSubTab));
    }
  }, [externalSubTab]);

  const selectSubTab = (tab: SupportSubTab) => {
    setActiveSubTab(tab);
    onSubTabChange?.(tab);
  };
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | SupportStatus>('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | SupportCategory>('all');
  const [selectedTicketId, setSelectedTicketId] = useState<string>('');
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [previewImage, setPreviewImage] = useState<{ src: string; name: string } | null>(null);

  // Live clock tick (every 30s) for NPT availability display
  const [clockTick, setClockTick] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setClockTick((n) => n + 1), 30_000);
    return () => window.clearInterval(id);
  }, []);

  // New Ticket Modal State
  const [isNewTicketOpen, setIsNewTicketOpen] = useState(false);
  const [newIssueType, setNewIssueType] = useState<
    'Technical Support' | 'ERP Bug' | 'Accounting / Operational Issue'
  >('Technical Support');
  const [newCategory, setNewCategory] = useState<SupportCategory>('Technical issue');
  const [newPriority, setNewPriority] = useState<SupportPriority>('High');
  const [newSubject, setNewSubject] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [newAttachments, setNewAttachments] = useState<SupportAttachment[]>([]);
  const newTicketFileRef = useRef<HTMLInputElement | null>(null);

  // Live Chat State
  const [replyText, setReplyText] = useState('');
  const [replyAttachments, setReplyAttachments] = useState<SupportAttachment[]>([]);
  const replyFileRef = useRef<HTMLInputElement | null>(null);
  const chatScrollContainerRef = useRef<HTMLDivElement | null>(null);
  const detailPanelRef = useRef<HTMLDivElement | null>(null);

  // Resolution Rating State
  const [ratingScore, setRatingScore] = useState<1 | 2 | 3 | 4 | 5>(5);
  const [ratingFeedback, setRatingFeedback] = useState('');

  // Remote Assistance Request & Admin Consent State
  const [remoteTargetTicketId, setRemoteTargetTicketId] = useState<string>('');
  const [remoteScope, setRemoteScope] = useState('');
  const [adminConsentChecked, setAdminConsentChecked] = useState<Record<string, boolean>>({});
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  // Appointment Form State
  const [aptDate, setAptDate] = useState(() => {
    const tomorrow = new Date(Date.now() + 86_400_000);
    return tomorrow.toISOString().slice(0, 10);
  });
  const [aptSlot, setAptSlot] = useState(NPT_TIME_SLOTS[1]);
  const [aptCategory, setAptCategory] = useState<SupportCategory>('Technical issue');
  const [aptChannel, setAptChannel] =
    useState<SupportAppointment['channel']>('Remote Assistance + Call');
  const [aptTopic, setAptTopic] = useState('');
  const [aptPhone, setAptPhone] = useState(db.profile.phone || '+977-98');
  const [aptNotes, setAptNotes] = useState('');

  useEscapeKey(isNewTicketOpen, () => setIsNewTicketOpen(false));
  useEscapeKey(Boolean(previewImage), () => setPreviewImage(null));

  // Subscribe in real time to Developer Portal & Cloud Firestore updates
  useEffect(() => {
    const unsub = subscribeDeveloperPortalOps((fresh) => {
      setOpsState(fresh);
    });
    return unsub;
  }, []);

  const notify = (type: 'success' | 'error', text: string) => {
    setToast({ type, text });
    window.setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 6000);
  };

  // Scope tickets, remote logs, and appointments strictly to this workshop tenant
  const tenantTickets = useMemo(() => {
    return opsState.supportTickets
      .filter((t) => t.tenantSubdomain.toLowerCase() === tenantSubdomain.toLowerCase())
      .sort((a, b) => (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0));
  }, [opsState.supportTickets, tenantSubdomain]);

  const filteredTickets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tenantTickets.filter((t) => {
      if (statusFilter !== 'all' && t.status !== statusFilter) return false;
      if (categoryFilter !== 'all' && t.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        t.referenceNumber.toLowerCase().includes(q) ||
        t.subject.toLowerCase().includes(q) ||
        t.category.toLowerCase().includes(q) ||
        t.assignedTo.toLowerCase().includes(q)
      );
    });
  }, [tenantTickets, searchQuery, statusFilter, categoryFilter]);

  const selectedTicket = useMemo(() => {
    return (
      filteredTickets.find((t) => t.id === selectedTicketId) ||
      filteredTickets[0] ||
      null
    );
  }, [filteredTickets, selectedTicketId]);

  // Clear draft when switching tickets
  useEffect(() => {
    setReplyText('');
    setReplyAttachments([]);
  }, [selectedTicket?.id]);

  // Auto-scroll live chat container to newest message
  const visibleMessageCount = useMemo(
    () => (selectedTicket?.messages || []).filter((m) => !m.isInternalNote).length,
    [selectedTicket?.messages]
  );
  useEffect(() => {
    const el = chatScrollContainerRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [selectedTicket?.id, visibleMessageCount]);

  const tenantRemoteLogs = useMemo(() => {
    return opsState.remoteSessionLogs
      .filter((l) => l.tenantSubdomain.toLowerCase() === tenantSubdomain.toLowerCase())
      .sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp));
  }, [opsState.remoteSessionLogs, tenantSubdomain]);

  const tenantAppointments = useMemo(() => {
    return opsState.supportAppointments
      .filter((a) => a.tenantSubdomain.toLowerCase() === tenantSubdomain.toLowerCase())
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  }, [opsState.supportAppointments, tenantSubdomain]);

  const unreadEscalations = useMemo(() => {
    const alerts: Array<{
      ticketId: string;
      ticketRef: string;
      id: string;
      title: string;
      message: string;
      createdAt: string;
    }> = [];
    tenantTickets.forEach((t) => {
      (t.escalationNotifications || []).forEach((n) => {
        if (!n.readByTenant) {
          alerts.push({
            ticketId: t.id,
            ticketRef: t.referenceNumber,
            ...n,
          });
        }
      });
    });
    return alerts.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  }, [tenantTickets]);

  const pendingConsentTickets = useMemo(
    () =>
      tenantTickets.filter(
        (t) => t.remoteSession && t.remoteSession.status === 'Pending Admin Consent'
      ),
    [tenantTickets]
  );

  const activeRemoteTickets = useMemo(
    () =>
      tenantTickets.filter(
        (t) => t.remoteSession && t.remoteSession.status === 'Consent Granted (Active)'
      ),
    [tenantTickets]
  );

  const summary = useMemo(() => {
    const active = tenantTickets.filter((t) => t.status !== 'Resolved' && t.status !== 'Closed').length;
    const waiting = tenantTickets.filter((t) => t.status === 'Waiting for Workshop').length;
    const escalated = tenantTickets.filter((t) => Boolean(t.escalatedToDevTeam)).length;
    const resolved = tenantTickets.filter((t) => t.status === 'Resolved' || t.status === 'Closed').length;
    return { active, waiting, escalated, resolved };
  }, [tenantTickets]);

  void clockTick;
  const availability = getNepalAvailabilityStatus();

  const handleSelectTicket = (ticketId: string) => {
    setSelectedTicketId(ticketId);
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      window.setTimeout(() => {
        detailPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 60);
    }
  };

  const handleCreateTicket = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSubject.trim() || !newDescription.trim()) {
      notify('error', 'Please enter both a subject and detailed description.');
      return;
    }
    const now = new Date();
    const slaMinutes = SLA_MINUTES_BY_PRIORITY[newPriority];
    const refNumber = generateSupportTicketRef(opsState.supportTickets);
    const strippedTopAttachments = newAttachments.map((a) => ({ ...a, previewDataUrl: undefined }));
    const ticket: SupportTicket = {
      id: `tkt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      referenceNumber: refNumber,
      tenantSubdomain,
      tenantName,
      subject: newSubject.trim(),
      issueType: newIssueType,
      category: newCategory,
      priority: newPriority,
      status: 'Open',
      slaResponseMinutes: slaMinutes,
      slaDueAt: new Date(now.getTime() + slaMinutes * 60_000).toISOString(),
      assignedTo: 'AutoCraft Support Queue',
      createdBy: currentUser.email,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
      attachments: strippedTopAttachments,
      messages: [
        {
          id: `msg_${Date.now()}`,
          senderName: `${currentUser.name} (${userRole})`,
          senderRole: 'Tenant',
          text: newDescription.trim(),
          attachments: newAttachments.length > 0 ? newAttachments : undefined,
          createdAt: now.toISOString(),
        },
      ],
    };

    const updated = mutateDeveloperPortalOps((prev) => ({
      ...prev,
      supportTickets: [ticket, ...prev.supportTickets],
    }));
    setOpsState(updated);
    void syncSupportTicketToCloud(ticket, cloudMeta);
    setStatusFilter('all');
    setCategoryFilter('all');
    setSearchQuery('');
    setSelectedTicketId(ticket.id);
    setIsNewTicketOpen(false);
    setNewSubject('');
    setNewDescription('');
    setNewAttachments([]);
    notify('success', `Ticket ${refNumber} created and synced in real time with AutoCraftPro Support.`);
  };

  const submitChatMessage = () => {
    if (!selectedTicket) return;
    if (!replyText.trim() && replyAttachments.length === 0) return;
    const nowIso = new Date().toISOString();
    const msg: SupportChatMessage = {
      id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      senderName: `${currentUser.name} (${userRole})`,
      senderRole: 'Tenant',
      text: replyText.trim() || '(Attached supporting files)',
      attachments: replyAttachments.length > 0 ? replyAttachments : undefined,
      createdAt: nowIso,
    };
    const topMetaAttachments = replyAttachments.map((a) => ({ ...a, previewDataUrl: undefined }));

    let mutatedTicket: SupportTicket | null = null;
    const updated = mutateDeveloperPortalOps((prev) => ({
      ...prev,
      supportTickets: prev.supportTickets.map((t) => {
        if (t.id !== selectedTicket.id) return t;
        mutatedTicket = {
          ...t,
          status:
            t.status === 'Waiting for Workshop' || t.status === 'Resolved'
              ? 'In Progress'
              : t.status,
          updatedAt: nowIso,
          attachments: [...(t.attachments || []), ...topMetaAttachments],
          messages: [...t.messages, msg],
        };
        return mutatedTicket;
      }),
    }));
    setOpsState(updated);
    if (mutatedTicket) {
      void syncSupportTicketToCloud(mutatedTicket, cloudMeta);
    }
    setReplyText('');
    setReplyAttachments([]);
  };

  const handleSendChatMessage = (e: React.FormEvent) => {
    e.preventDefault();
    submitChatMessage();
  };

  const handleDismissEscalation = (ticketId: string, notifId: string) => {
    const nowIso = new Date().toISOString();
    let mutatedTicket: SupportTicket | null = null;
    const updated = mutateDeveloperPortalOps((prev) => ({
      ...prev,
      supportTickets: prev.supportTickets.map((t) => {
        if (t.id !== ticketId) return t;
        mutatedTicket = {
          ...t,
          updatedAt: nowIso,
          escalationNotifications: (t.escalationNotifications || []).map((n) =>
            n.id === notifId ? { ...n, readByTenant: true } : n
          ),
        };
        return mutatedTicket;
      }),
    }));
    setOpsState(updated);
    if (mutatedTicket) {
      void syncSupportTicketToCloud(mutatedTicket, cloudMeta);
    }
  };

  const handleSubmitRating = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTicket) return;
    const nowIso = new Date().toISOString();
    let mutatedTicket: SupportTicket | null = null;
    const updated = mutateDeveloperPortalOps((prev) => ({
      ...prev,
      supportTickets: prev.supportTickets.map((t) => {
        if (t.id !== selectedTicket.id) return t;
        mutatedTicket = {
          ...t,
          status: 'Closed',
          updatedAt: nowIso,
          rating: {
            score: ratingScore,
            feedback: ratingFeedback.trim() || undefined,
            ratedAt: nowIso,
            ratedBy: `${currentUser.name} (${currentUser.email})`,
          },
          messages: [
            ...t.messages,
            {
              id: `msg_rate_${Date.now()}`,
              senderName: currentUser.name,
              senderRole: 'System',
              text: `Workshop rated support resolution ${ratingScore}/5 stars${
                ratingFeedback.trim() ? ` — "${ratingFeedback.trim()}"` : ''
              } and closed the ticket.`,
              createdAt: nowIso,
            },
          ],
        };
        return mutatedTicket;
      }),
    }));
    setOpsState(updated);
    if (mutatedTicket) {
      void syncSupportTicketToCloud(mutatedTicket, cloudMeta);
    }
    setRatingFeedback('');
    notify('success', `Thank you! Rated ${ratingScore}/5 and marked ${selectedTicket.referenceNumber} Closed.`);
  };

  const buildDiagnosticSnapshot = (): DiagnosticReportSnapshot => {
    return {
      id: `diag_${Date.now()}`,
      generatedAt: new Date().toISOString(),
      generatedBy: `${currentUser.name} (${currentUser.email})`,
      tenantSubdomain,
      summary: `Live ERP Snapshot for ${tenantName} (${tenantSubdomain}.${APP_ROOT_DOMAIN})`,
      metrics: {
        erpVersion: 'v3.8.2 (Nepal IRD Ready)',
        cloudSyncStatus: isCloudSynced ? 'Connected & Synced' : 'Local / Pending Sync',
        lastCloudSync: db.lastCloudSync || 'Not synced yet',
        jobCardsCount: (db.jobCards || []).length,
        invoicesCount: (db.invoices || []).length,
        partsCount: (db.parts || []).length,
        customersCount: (db.customers || []).length,
        viewport: typeof window !== 'undefined' ? `${window.innerWidth}×${window.innerHeight}px` : 'N/A',
        userAgent: typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 90) : 'Browser',
      },
    };
  };

  const handleShareDiagnosticReport = (targetTicket?: SupportTicket | null) => {
    const snap = buildDiagnosticSnapshot();
    const nowIso = snap.generatedAt;
    const ticketToAttach = targetTicket || selectedTicket;

    if (ticketToAttach) {
      let mutatedTicket: SupportTicket | null = null;
      const updated = mutateDeveloperPortalOps((prev) => ({
        ...prev,
        supportTickets: prev.supportTickets.map((t) => {
          if (t.id !== ticketToAttach.id) return t;
          mutatedTicket = {
            ...t,
            updatedAt: nowIso,
            diagnosticReports: [snap, ...(t.diagnosticReports || [])],
            messages: [
              ...t.messages,
              {
                id: `msg_diag_${Date.now()}`,
                senderName: `${currentUser.name} (Diagnostics)`,
                senderRole: 'Tenant',
                text: `Shared Live Diagnostic Report (${snap.id}):\n• Version: ${snap.metrics.erpVersion}\n• Cloud Sync: ${snap.metrics.cloudSyncStatus}\n• Records: ${snap.metrics.jobCardsCount} Job Cards, ${snap.metrics.invoicesCount} Invoices, ${snap.metrics.partsCount} Parts, ${snap.metrics.customersCount} Customers\n• Viewport: ${snap.metrics.viewport}`,
                createdAt: nowIso,
              },
            ],
          };
          return mutatedTicket;
        }),
      }));
      setOpsState(updated);
      if (mutatedTicket) {
        void syncSupportTicketToCloud(mutatedTicket, cloudMeta);
      }
      notify('success', `Diagnostic report shared to ticket ${ticketToAttach.referenceNumber}.`);
      return;
    }

    // Create a diagnostic support ticket if none exist yet
    const refNumber = generateSupportTicketRef(opsState.supportTickets);
    const created: SupportTicket = {
      id: `tkt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      referenceNumber: refNumber,
      tenantSubdomain,
      tenantName,
      subject: `Diagnostic Report — ${tenantName}`,
      issueType: 'Technical Support',
      category: 'Technical issue',
      priority: 'Medium',
      status: 'Open',
      slaResponseMinutes: SLA_MINUTES_BY_PRIORITY.Medium,
      slaDueAt: new Date(Date.now() + SLA_MINUTES_BY_PRIORITY.Medium * 60_000).toISOString(),
      assignedTo: 'AutoCraft Support Queue',
      createdBy: currentUser.email,
      createdAt: nowIso,
      updatedAt: nowIso,
      attachments: [],
      diagnosticReports: [snap],
      messages: [
        {
          id: `msg_diag_${Date.now()}`,
          senderName: currentUser.name,
          senderRole: 'Tenant',
          text: `Shared Live Diagnostic Report (${snap.id}) — ${snap.metrics.jobCardsCount} Job Cards, ${snap.metrics.invoicesCount} Invoices, Cloud Sync: ${snap.metrics.cloudSyncStatus}.`,
          createdAt: nowIso,
        },
      ],
    };
    const updated = mutateDeveloperPortalOps((prev) => ({
      ...prev,
      supportTickets: [created, ...prev.supportTickets],
    }));
    setOpsState(updated);
    void syncSupportTicketToCloud(created, cloudMeta);
    setSelectedTicketId(created.id);
    notify('success', `Diagnostic report sent to AutoCraftPro Support under ${refNumber}.`);
  };

  const handleRequestRemoteAssistance = (e: React.FormEvent) => {
    e.preventDefault();
    if (!remoteScope.trim()) {
      notify('error', 'Describe what you need assistance with before requesting remote access.');
      return;
    }
    const targetTicket =
      tenantTickets.find((t) => t.id === remoteTargetTicketId) || selectedTicket || tenantTickets[0];
    const now = new Date();
    const nowIso = now.toISOString();
    const code = `REM-${tenantSubdomain.slice(0, 3).toUpperCase()}-${Math.floor(1000 + Math.random() * 9000)}`;
    const session: RemoteSessionRequest = {
      sessionCode: code,
      status: 'Pending Admin Consent',
      consentRequired: true,
      requestedBy: `${currentUser.name} (${userRole})`,
      requestedByRole: 'Tenant',
      requestedAt: nowIso,
      expiresAt: new Date(now.getTime() + 60 * 60_000).toISOString(),
      targetSubdomain: tenantSubdomain,
      scope: remoteScope.trim(),
    };

    let auditEntry: RemoteSessionAuditEntry = {
      id: `remlog_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      sessionCode: code,
      ticketReference: targetTicket?.referenceNumber,
      tenantSubdomain,
      tenantName,
      action: 'SESSION_REQUESTED',
      actorName: currentUser.name,
      actorRole: `Workshop ${userRole}`,
      scope: session.scope,
      timestamp: nowIso,
    };

    let syncedTicket: SupportTicket | null = null;
    const updated = mutateDeveloperPortalOps((prev) => {
      if (targetTicket) {
        return {
          ...prev,
          remoteSessionLogs: [auditEntry, ...prev.remoteSessionLogs],
          supportTickets: prev.supportTickets.map((t) => {
            if (t.id !== targetTicket.id) return t;
            syncedTicket = {
              ...t,
              updatedAt: nowIso,
              remoteSession: session,
              messages: [
                ...t.messages,
                {
                  id: `msg_rem_${Date.now()}`,
                  senderName: currentUser.name,
                  senderRole: 'System',
                  text: `Remote assistance session ${code} requested (${session.scope}). Waiting for explicit Workshop Administrator consent before activation.`,
                  createdAt: nowIso,
                },
              ],
            };
            return syncedTicket;
          }),
        };
      }
      const refNumber = generateSupportTicketRef(prev.supportTickets);
      auditEntry = { ...auditEntry, ticketReference: refNumber };
      const newTicket: SupportTicket = {
        id: `tkt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        referenceNumber: refNumber,
        tenantSubdomain,
        tenantName,
        subject: `Remote Assistance Request: ${remoteScope.trim().slice(0, 60)}`,
        issueType: 'Technical Support',
        category: 'Technical issue',
        priority: 'High',
        status: 'Open',
        slaResponseMinutes: SLA_MINUTES_BY_PRIORITY.High,
        slaDueAt: new Date(now.getTime() + SLA_MINUTES_BY_PRIORITY.High * 60_000).toISOString(),
        assignedTo: 'AutoCraft Support Queue',
        createdBy: currentUser.email,
        createdAt: nowIso,
        updatedAt: nowIso,
        attachments: [],
        remoteSession: session,
        messages: [
          {
            id: `msg_rem_${Date.now()}`,
            senderName: currentUser.name,
            senderRole: 'System',
            text: `Remote assistance session ${code} requested (${session.scope}). Requires explicit Workshop Administrator consent.`,
            createdAt: nowIso,
          },
        ],
      };
      syncedTicket = newTicket;
      return {
        ...prev,
        remoteSessionLogs: [auditEntry, ...prev.remoteSessionLogs],
        supportTickets: [newTicket, ...prev.supportTickets],
      };
    });

    setOpsState(updated);
    if (syncedTicket) {
      void syncSupportTicketToCloud(syncedTicket, cloudMeta);
    }
    void syncRemoteSessionLogToCloud(auditEntry, cloudMeta);
    setRemoteScope('');
    notify(
      'success',
      `Remote session ${code} logged. Explicit Workshop Administrator consent is required to activate access.`
    );
  };

  const handleAdminConsentDecision = (
    ticket: SupportTicket,
    decision: 'grant' | 'deny' | 'end'
  ) => {
    if (!ticket.remoteSession) return;
    if ((decision === 'grant' || decision === 'deny') && !isWorkshopAdmin) {
      notify('error', 'Only the Workshop Administrator (Admin role) can grant or deny remote access consent.');
      return;
    }
    if (decision === 'grant' && !adminConsentChecked[ticket.id]) {
      notify('error', 'Please check the explicit consent confirmation box first.');
      return;
    }

    const nowIso = new Date().toISOString();
    const session = ticket.remoteSession;
    const nextStatus: RemoteSessionRequest['status'] =
      decision === 'grant'
        ? 'Consent Granted (Active)'
        : decision === 'deny'
          ? 'Consent Denied'
          : 'Ended';

    const action: RemoteSessionAuditEntry['action'] =
      decision === 'grant'
        ? 'ADMIN_CONSENT_GRANTED'
        : decision === 'deny'
          ? 'ADMIN_CONSENT_DENIED'
          : 'SESSION_ENDED';

    const auditEntry: RemoteSessionAuditEntry = {
      id: `remlog_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      sessionCode: session.sessionCode,
      ticketReference: ticket.referenceNumber,
      tenantSubdomain,
      tenantName,
      action,
      actorName: `${currentUser.name} (${currentUser.email})`,
      actorRole: `Workshop ${userRole}`,
      scope: session.scope,
      timestamp: nowIso,
    };

    let mutatedTicket: SupportTicket | null = null;
    const updated = mutateDeveloperPortalOps((prev) => ({
      ...prev,
      remoteSessionLogs: [auditEntry, ...prev.remoteSessionLogs],
      supportTickets: prev.supportTickets.map((t) => {
        if (t.id !== ticket.id || !t.remoteSession) return t;
        mutatedTicket = {
          ...t,
          status:
            decision === 'grant' && t.status === 'Waiting for Workshop'
              ? 'In Progress'
              : t.status,
          updatedAt: nowIso,
          remoteSession: {
            ...t.remoteSession,
            status: nextStatus,
            consentedByAdminName:
              decision === 'grant' ? currentUser.name : t.remoteSession.consentedByAdminName,
            consentedByAdminEmail:
              decision === 'grant' ? currentUser.email : t.remoteSession.consentedByAdminEmail,
            consentedAt: decision === 'grant' ? nowIso : t.remoteSession.consentedAt,
            endedAt: decision === 'end' ? nowIso : t.remoteSession.endedAt,
            endedBy: decision === 'end' ? currentUser.name : t.remoteSession.endedBy,
          },
          messages: [
            ...t.messages,
            {
              id: `msg_consent_${Date.now()}`,
              senderName: currentUser.name,
              senderRole: 'System',
              text:
                decision === 'grant'
                  ? `Workshop Admin ${currentUser.name} GRANTED explicit consent for remote session ${session.sessionCode}. Session is now ACTIVE and audited.`
                  : decision === 'deny'
                    ? `Workshop Admin ${currentUser.name} DENIED remote access request ${session.sessionCode}.`
                    : `Remote assistance session ${session.sessionCode} ENDED & access token revoked by ${currentUser.name}.`,
              createdAt: nowIso,
            },
          ],
        };
        return mutatedTicket;
      }),
    }));
    setOpsState(updated);
    if (mutatedTicket) {
      void syncSupportTicketToCloud(mutatedTicket, cloudMeta);
    }
    void syncRemoteSessionLogToCloud(auditEntry, cloudMeta);
    setAdminConsentChecked((prev) => ({ ...prev, [ticket.id]: false }));
    notify(
      'success',
      decision === 'grant'
        ? `Explicit admin consent logged. Remote session ${session.sessionCode} is now active.`
        : decision === 'deny'
          ? `Remote access request ${session.sessionCode} denied and logged.`
          : `Remote session ${session.sessionCode} terminated and logged.`
    );
  };

  const handleScheduleAppointment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!aptTopic.trim() || !aptDate) {
      notify('error', 'Please select a date and enter the technical support appointment topic.');
      return;
    }
    const nowIso = new Date().toISOString();
    const ref = generateSupportAppointmentRef(opsState.supportAppointments);
    const appointment: SupportAppointment = {
      id: `apt_sup_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      referenceNumber: ref,
      tenantSubdomain,
      tenantName,
      scheduledDate: aptDate,
      timeSlotNpt: aptSlot,
      topic: aptTopic.trim(),
      category: aptCategory,
      channel: aptChannel,
      contactName: currentUser.name,
      contactPhone: aptPhone.trim() || db.profile.phone || 'Not provided',
      contactEmail: currentUser.email,
      notes: aptNotes.trim() || undefined,
      status: 'Scheduled',
      assignedAgent: 'AutoCraft Support Engineer',
      createdAt: nowIso,
    };

    const updated = mutateDeveloperPortalOps((prev) => ({
      ...prev,
      supportAppointments: [appointment, ...prev.supportAppointments],
    }));
    setOpsState(updated);
    void syncSupportAppointmentToCloud(appointment, cloudMeta);
    setAptTopic('');
    setAptNotes('');
    notify('success', `Appointment ${ref} scheduled for ${aptDate} (${aptSlot}) and synced to Developer Portal.`);
  };

  const handleCancelAppointment = (aptId: string) => {
    let mutatedApt: SupportAppointment | null = null;
    const updated = mutateDeveloperPortalOps((prev) => ({
      ...prev,
      supportAppointments: prev.supportAppointments.map((a) => {
        if (a.id !== aptId) return a;
        mutatedApt = { ...a, status: 'Cancelled' };
        return mutatedApt;
      }),
    }));
    setOpsState(updated);
    if (mutatedApt) {
      void syncSupportAppointmentToCloud(mutatedApt, cloudMeta);
    }
    notify('success', 'Support appointment cancelled.');
  };

  const handleCopyCode = async (code: string) => {
    try {
      await navigator.clipboard?.writeText(code);
    } catch {
      // ignore clipboard errors
    }
    setCopiedCode(code);
    window.setTimeout(() => setCopiedCode((prev) => (prev === code ? null : prev)), 2000);
  };

  return (
    <div className="space-y-4 min-w-0">
      {/* Compact Active Sub-Tab Header & Actions */}
      <div className="bg-[#FFFFFF] px-4 py-3 rounded-xl border border-[#E2E8F0] flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <h2 className="text-base font-bold text-[#0F172A] tracking-tight">
            {activeSubTab === 'tickets'
              ? `Tickets & Live Chat (${summary.active} Active)`
              : activeSubTab === 'remote_diagnostics'
              ? 'Remote Assistance & Diagnostics'
              : 'Support Appointments'}
          </h2>
          <span className="text-[11px] font-mono text-[#0284C7] font-semibold">
            {tenantSubdomain}.{APP_ROOT_DOMAIN}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => handleShareDiagnosticReport(selectedTicket)}
            className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-xs font-semibold text-[#0F172A] whitespace-nowrap cursor-pointer"
          >
            <Cpu className="w-3.5 h-3.5 text-[#0284C7]" />
            <span>Share Diagnostics</span>
          </button>
          <button
            type="button"
            onClick={() => setIsNewTicketOpen(true)}
            className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#2450e6] hover:bg-[#1735a3] text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 text-[#0EA5E9]" />
            <span>Create Support Ticket</span>
          </button>
        </div>
      </div>

      {/* Feedback Toast */}
      {toast && (
        <div
          className={`px-4 py-3 rounded-xl border text-xs font-medium flex items-center justify-between gap-3 ${
            toast.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-[#16A34A]'
              : 'bg-red-50 border-red-200 text-[#DC2626]'
          }`}
        >
          <span>{toast.text}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="p-1 hover:opacity-75 shrink-0"
            aria-label="Dismiss message"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Escalation Notifications Banner */}
      {unreadEscalations.length > 0 && (
        <div className="bg-amber-50/80 border border-amber-200 rounded-xl p-3.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold text-amber-900">
              <Bell className="w-4 h-4 text-[#D97706] shrink-0" />
              <span>Escalation &amp; Support Notifications ({unreadEscalations.length})</span>
            </div>
          </div>
          <div className="space-y-1.5">
            {unreadEscalations.map((alert) => (
              <div
                key={alert.id}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-white rounded-lg border border-amber-200/80 px-3 py-2 text-xs"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-bold text-[#2450e6]">{alert.ticketRef}</span>
                    <span className="font-semibold text-[#0F172A]">{alert.title}</span>
                    <span className="text-[10px] font-mono text-[#64748B]">
                      {formatTimestamp(alert.createdAt)}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#475569] mt-0.5 leading-relaxed">{alert.message}</p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedTicketId(alert.ticketId);
                      selectSubTab('tickets');
                    }}
                    className="px-2.5 py-1.5 rounded-md bg-[#2450e6] text-white text-[11px] font-semibold whitespace-nowrap"
                  >
                    Open Ticket
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDismissEscalation(alert.ticketId, alert.id)}
                    className="p-1.5 rounded-md text-[#64748B] hover:text-[#0F172A] hover:bg-slate-100"
                    title="Mark as read"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white rounded-xl border border-[#E2E8F0] p-3.5 sm:p-4">
          <p className="text-[11px] font-semibold text-[#64748B] uppercase tracking-wider">
            Active Tickets
          </p>
          <p className="text-xl sm:text-2xl font-bold text-[#0F172A] font-mono tabular-nums mt-1">
            {summary.active}
          </p>
          <p className="text-[11px] text-[#64748B] mt-0.5">Synced live with Support</p>
        </div>
        <div className="bg-white rounded-xl border border-[#E2E8F0] p-3.5 sm:p-4">
          <p className="text-[11px] font-semibold text-[#64748B] uppercase tracking-wider">
            Waiting for Workshop
          </p>
          <p
            className={`text-xl sm:text-2xl font-bold font-mono tabular-nums mt-1 ${
              summary.waiting > 0 ? 'text-orange-700' : 'text-[#0F172A]'
            }`}
          >
            {summary.waiting}
          </p>
          <p className="text-[11px] text-[#64748B] mt-0.5">Reply or consent needed</p>
        </div>
        <div className="bg-white rounded-xl border border-[#E2E8F0] p-3.5 sm:p-4">
          <p className="text-[11px] font-semibold text-[#64748B] uppercase tracking-wider">
            Pending Admin Consent
          </p>
          <p
            className={`text-xl sm:text-2xl font-bold font-mono tabular-nums mt-1 ${
              pendingConsentTickets.length > 0 ? 'text-[#D97706]' : 'text-[#2450e6]'
            }`}
          >
            {pendingConsentTickets.length}
          </p>
          <p className="text-[11px] text-[#64748B] mt-0.5">
            {activeRemoteTickets.length} active remote session{activeRemoteTickets.length === 1 ? '' : 's'}
          </p>
        </div>
        <div className="bg-white rounded-xl border border-[#E2E8F0] p-3.5 sm:p-4">
          <p className="text-[11px] font-semibold text-[#64748B] uppercase tracking-wider">
            Resolved &amp; Closed
          </p>
          <p className="text-xl sm:text-2xl font-bold text-[#16A34A] font-mono tabular-nums mt-1">
            {summary.resolved}
          </p>
          <p className="text-[11px] text-[#64748B] mt-0.5">
            {availability.nptClock} · {availability.isOnline ? 'Online' : 'On-Call'}
          </p>
        </div>
      </div>



      {/* =====================================================================
          SUB-TAB 1: SUPPORT TICKETS & LIVE CHAT
          ===================================================================== */}
      {activeSubTab === 'tickets' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left: Ticket List */}
          <div className="lg:col-span-4 bg-white rounded-xl border border-[#E2E8F0] overflow-hidden flex flex-col min-w-0">
            <div className="p-3.5 border-b border-[#E2E8F0] space-y-2.5">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search ticket ref, subject, agent..."
                  className="w-full pl-8 pr-3 py-2 rounded-lg border border-[#CBD5E1] text-xs focus:outline-none focus:ring-2 focus:ring-[#2450e6]/30"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as 'all' | SupportStatus)}
                  className="px-2.5 py-2 rounded-lg border border-[#CBD5E1] bg-white text-xs text-[#0F172A]"
                >
                  <option value="all">All Statuses</option>
                  {SUPPORT_TICKET_STATUS_FLOW.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
                <select
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value as 'all' | SupportCategory)}
                  className="px-2.5 py-2 rounded-lg border border-[#CBD5E1] bg-white text-xs text-[#0F172A]"
                >
                  <option value="all">All Categories</option>
                  {SUPPORT_TICKET_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="divide-y divide-[#E2E8F0] max-h-[560px] overflow-y-auto">
              {filteredTickets.length === 0 ? (
                <div className="p-8 text-center text-xs text-[#64748B] space-y-2">
                  <p>No support tickets found for your workshop.</p>
                  <button
                    type="button"
                    onClick={() => setIsNewTicketOpen(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#2450e6] text-white text-xs font-semibold"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Open First Ticket</span>
                  </button>
                </div>
              ) : (
                filteredTickets.map((ticket) => {
                  const active = selectedTicket?.id === ticket.id;
                  return (
                    <button
                      key={ticket.id}
                      type="button"
                      onClick={() => handleSelectTicket(ticket.id)}
                      className={`w-full text-left p-3.5 transition cursor-pointer ${
                        active ? 'bg-sky-50/80 border-l-2 border-l-[#0284C7]' : 'hover:bg-[#F8FAFC]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className="text-[11px] font-mono font-bold text-[#2450e6]">
                          {ticket.referenceNumber}
                        </span>
                        <span
                          className={`text-[10px] font-semibold px-2 py-0.5 rounded border ${priorityBadgeClass(
                            ticket.priority
                          )}`}
                        >
                          {ticket.priority}
                        </span>
                      </div>
                      <p className="text-xs font-semibold text-[#0F172A] line-clamp-2 leading-snug">
                        {ticket.subject}
                      </p>
                      <div className="flex items-center justify-between gap-2 mt-2 text-[10px] text-[#64748B]">
                        <span className="truncate">{ticket.category}</span>
                        <span
                          className={`px-1.5 py-0.5 rounded border font-semibold whitespace-nowrap ${statusBadgeClass(
                            ticket.status
                          )}`}
                        >
                          {ticket.status}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 mt-1.5 text-[10px] text-[#64748B]">
                        <span className="truncate">Agent: {ticket.assignedTo}</span>
                        <span className="font-mono shrink-0">{formatTimestamp(ticket.updatedAt)}</span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Right: Ticket Details, 6-Stage Status Flow, Live Chat & Rating */}
          <div ref={detailPanelRef} className="lg:col-span-8 space-y-4 min-w-0">
            {!selectedTicket ? (
              <div className="bg-white rounded-xl border border-[#E2E8F0] p-10 text-center text-xs text-[#64748B]">
                Select a ticket on the left or click &ldquo;Create Support Ticket&rdquo; to contact AutoCraftPro Support.
              </div>
            ) : (
              <>
                {/* Ticket Header & Real-Time 6-Stage Status Flow */}
                <div className="bg-white rounded-xl border border-[#E2E8F0] p-4 sm:p-5 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-mono font-bold text-[#2450e6]">
                          {selectedTicket.referenceNumber}
                        </span>
                        <span
                          className={`text-[10px] font-semibold px-2 py-0.5 rounded border ${priorityBadgeClass(
                            selectedTicket.priority
                          )}`}
                        >
                          {selectedTicket.priority}
                        </span>
                        <span
                          className={`text-[10px] font-semibold px-2 py-0.5 rounded border ${statusBadgeClass(
                            selectedTicket.status
                          )}`}
                        >
                          {selectedTicket.status}
                        </span>
                        {selectedTicket.issueType && (
                          <span className="text-[11px] text-[#64748B] font-medium">
                            · {selectedTicket.issueType}
                          </span>
                        )}
                      </div>
                      <h3 className="text-sm sm:text-base font-bold text-[#0F172A] leading-snug">
                        {selectedTicket.subject}
                      </h3>
                      <p className="text-xs text-[#64748B]">
                        Category: <strong className="text-[#0F172A]">{selectedTicket.category}</strong> ·
                        Assigned Agent:{' '}
                        <strong className="text-[#0F172A]">{selectedTicket.assignedTo}</strong>
                        {selectedTicket.escalatedToDevTeam && (
                          <>
                            {' '}
                            · Escalated to:{' '}
                            <strong className="text-[#2450e6]">
                              {selectedTicket.escalatedToDevTeam}
                            </strong>
                          </>
                        )}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleShareDiagnosticReport(selectedTicket)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] hover:bg-white text-[11px] font-semibold text-[#0F172A] whitespace-nowrap"
                      >
                        <Cpu className="w-3.5 h-3.5 text-[#0284C7]" />
                        <span>Attach Diagnostics</span>
                      </button>
                    </div>
                  </div>

                  {/* 6-Stage Real-Time Synced Status Progress Bar */}
                  <div className="pt-2 border-t border-[#E2E8F0]">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-[#64748B] mb-2">
                      Real-Time Ticket Lifecycle (Synced with Developer Portal)
                    </p>
                    <div className="overflow-x-auto pb-1">
                      <div className="flex items-center gap-1.5 min-w-[540px]">
                        {SUPPORT_TICKET_STATUS_FLOW.map((step, idx) => {
                          const currentIdx = SUPPORT_TICKET_STATUS_FLOW.indexOf(selectedTicket.status);
                          const isDone = idx < currentIdx;
                          const isCurrent = idx === currentIdx;
                          return (
                            <React.Fragment key={step}>
                              <div
                                className={`flex-1 px-2 py-1.5 rounded-lg border text-center text-[10px] font-semibold whitespace-nowrap ${
                                  isCurrent
                                    ? 'bg-[#2450e6] text-white border-[#2450e6]'
                                    : isDone
                                      ? 'bg-emerald-50 text-[#16A34A] border-emerald-200'
                                      : 'bg-[#F8FAFC] text-[#64748B] border-[#E2E8F0]'
                                }`}
                              >
                                {step}
                              </div>
                              {idx < SUPPORT_TICKET_STATUS_FLOW.length - 1 && (
                                <span className="text-[#CBD5E1] text-xs shrink-0">→</span>
                              )}
                            </React.Fragment>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  {/* Inline Remote Session Alert inside Ticket if Active / Pending Consent */}
                  {selectedTicket.remoteSession &&
                    selectedTicket.remoteSession.status !== 'Ended' && (
                      <div className="p-3 rounded-lg bg-[#F8FAFC] border border-[#CBD5E1] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
                        <div className="space-y-0.5 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <Monitor className="w-3.5 h-3.5 text-[#0284C7] shrink-0" />
                            <span className="font-bold text-[#0F172A]">
                              Remote Session {selectedTicket.remoteSession.sessionCode}
                            </span>
                            <span
                              className={`text-[10px] font-semibold px-2 py-0.5 rounded border ${remoteStatusBadgeClass(
                                selectedTicket.remoteSession.status
                              )}`}
                            >
                              {selectedTicket.remoteSession.status}
                            </span>
                          </div>
                          <p className="text-[11px] text-[#475569] truncate">
                            {selectedTicket.remoteSession.scope}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => selectSubTab('remote_diagnostics')}
                          className="px-3 py-1.5 rounded-lg bg-[#2450e6] text-white text-[11px] font-semibold whitespace-nowrap shrink-0"
                        >
                          {selectedTicket.remoteSession.status === 'Pending Admin Consent'
                            ? 'Review Admin Consent'
                            : 'Manage Session'}
                        </button>
                      </div>
                    )}
                </div>

                {/* Conversation Thread (Tenant-Safe: Internal Dev Notes Automatically Hidden) */}
                <div className="bg-white rounded-xl border border-[#E2E8F0] overflow-hidden">
                  <div className="px-4 sm:px-5 py-3 border-b border-[#E2E8F0] bg-[#F8FAFC] flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#0F172A] flex items-center gap-2">
                      <Headphones className="w-4 h-4 text-[#0284C7]" />
                      <span>
                        Live Support Conversation (
                        {selectedTicket.messages.filter((m) => !m.isInternalNote).length})
                      </span>
                    </span>
                    <span className="text-[11px] text-[#64748B] font-mono">
                      {selectedTicket.attachments.length} attachment
                      {selectedTicket.attachments.length === 1 ? '' : 's'}
                    </span>
                  </div>

                  <div
                    ref={chatScrollContainerRef}
                    className="p-4 sm:p-5 space-y-3 max-h-[380px] overflow-y-auto bg-[#F8FAFC]/40"
                  >
                    {selectedTicket.messages
                      .filter((m) => !m.isInternalNote)
                      .map((msg) => {
                        const isSupport =
                          msg.senderRole === 'Support Engineer' || msg.senderRole === 'Dev Team';
                        const isSystem = msg.senderRole === 'System';
                        return (
                          <div
                            key={msg.id}
                            className={`p-3.5 rounded-xl border text-xs space-y-1.5 ${
                              isSystem
                                ? 'bg-slate-50 border-[#E2E8F0] text-[#475569]'
                                : isSupport
                                  ? 'bg-sky-50/70 border-sky-200'
                                  : 'bg-white border-[#E2E8F0]'
                            }`}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <span className="font-bold text-[#0F172A]">{msg.senderName}</span>
                                <span className="text-[10px] font-semibold uppercase tracking-wide text-[#64748B]">
                                  {msg.senderRole === 'Tenant' ? 'Workshop' : msg.senderRole}
                                </span>
                              </div>
                              <span className="text-[10px] font-mono text-[#64748B]">
                                {formatTimestamp(msg.createdAt)}
                              </span>
                            </div>
                            <p className="text-[#0F172A] leading-relaxed whitespace-pre-wrap">
                              {msg.text}
                            </p>
                            {msg.attachments && msg.attachments.length > 0 && (
                              <div className="flex flex-wrap gap-2 pt-1.5">
                                {msg.attachments.map((att) => (
                                  <div
                                    key={att.id}
                                    className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-white border border-[#CBD5E1] text-[11px]"
                                  >
                                    {att.previewDataUrl ? (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setPreviewImage({
                                            src: att.previewDataUrl!,
                                            name: att.name,
                                          })
                                        }
                                        className="shrink-0 rounded overflow-hidden border border-[#E2E8F0] hover:opacity-85 cursor-pointer"
                                        title="Click to enlarge screenshot"
                                      >
                                        <img
                                          src={att.previewDataUrl}
                                          alt={att.name}
                                          className="w-10 h-10 object-cover"
                                        />
                                      </button>
                                    ) : att.mimeType.startsWith('video/') ? (
                                      <Film className="w-4 h-4 text-[#0284C7]" />
                                    ) : (
                                      <FileText className="w-4 h-4 text-[#0284C7]" />
                                    )}
                                    <div className="min-w-0">
                                      <p className="font-medium text-[#0F172A] max-w-[160px] truncate">
                                        {att.name}
                                      </p>
                                      <p className="text-[10px] text-[#64748B] font-mono">
                                        {formatBytes(att.sizeBytes)}
                                      </p>
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })}
                  </div>

                  {/* Live Chat Reply Composer */}
                  {selectedTicket.status !== 'Closed' && (
                    <form
                      onSubmit={handleSendChatMessage}
                      className="p-3.5 sm:p-4 border-t border-[#E2E8F0] bg-white space-y-3"
                    >
                      {replyAttachments.length > 0 && (
                        <div className="flex flex-wrap gap-2">
                          {replyAttachments.map((att) => (
                            <span
                              key={att.id}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-sky-50 border border-sky-200 text-[11px] text-[#0F172A]"
                            >
                              {att.mimeType.startsWith('video/') ? (
                                <Film className="w-3 h-3 text-[#0284C7]" />
                              ) : (
                                <ImageIcon className="w-3 h-3 text-[#0284C7]" />
                              )}
                              <span className="max-w-[150px] truncate">{att.name}</span>
                              <button
                                type="button"
                                onClick={() =>
                                  setReplyAttachments((prev) => prev.filter((x) => x.id !== att.id))
                                }
                                className="text-[#64748B] hover:text-[#DC2626]"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </span>
                          ))}
                        </div>
                      )}

                      <textarea
                        rows={2}
                        value={replyText}
                        onChange={(e) => setReplyText(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !e.shiftKey) {
                            e.preventDefault();
                            submitChatMessage();
                          }
                        }}
                        placeholder="Send a live message to AutoCraftPro technical support (Enter to send, Shift+Enter for new line)..."
                        className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1] text-xs focus:outline-none focus:ring-2 focus:ring-[#2450e6]/30"
                      />

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <input
                            ref={replyFileRef}
                            type="file"
                            multiple
                            accept="image/*,video/*,.pdf,.csv,.json,.txt,.log,.doc,.docx,.xlsx"
                            onChange={async (e) => {
                              const items = await readSupportFilesToAttachments(e.target.files);
                              if (items.length > 0) setReplyAttachments((prev) => [...prev, ...items]);
                              if (replyFileRef.current) replyFileRef.current.value = '';
                            }}
                            className="hidden"
                          />
                          <button
                            type="button"
                            onClick={() => replyFileRef.current?.click()}
                            className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#CBD5E1] hover:bg-[#F8FAFC] text-xs font-medium text-[#475569] whitespace-nowrap"
                          >
                            <Paperclip className="w-3.5 h-3.5 text-[#0284C7]" />
                            <span>Attach Screenshot, Video or Doc</span>
                          </button>
                        </div>

                        <button
                          type="submit"
                          disabled={!replyText.trim() && replyAttachments.length === 0}
                          className="min-h-[38px] inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-[#2450e6] hover:bg-[#1735a3] text-white text-xs font-semibold whitespace-nowrap disabled:opacity-50"
                        >
                          <Send className="w-3.5 h-3.5 text-[#0EA5E9]" />
                          <span>Send Message</span>
                        </button>
                      </div>
                    </form>
                  )}
                </div>

                {/* Resolution Summary & Support Rating */}
                {(selectedTicket.status === 'Resolved' || selectedTicket.status === 'Closed') && (
                  <div className="bg-white rounded-xl border border-[#E2E8F0] p-4 sm:p-5 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="text-xs font-bold text-[#0F172A] flex items-center gap-1.5">
                        <CheckCircle2 className="w-4 h-4 text-[#16A34A]" />
                        <span>Support Resolution &amp; Satisfaction Rating</span>
                      </h4>
                      <span className="text-[11px] font-semibold text-[#16A34A]">
                        {selectedTicket.status}
                      </span>
                    </div>

                    {selectedTicket.resolutionNotes && (
                      <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-[#0F172A]">
                        <p className="font-semibold text-[#16A34A] mb-0.5">Resolution Summary</p>
                        <p className="leading-relaxed">{selectedTicket.resolutionNotes}</p>
                      </div>
                    )}

                    {selectedTicket.rating ? (
                      <div className="p-3 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] text-xs space-y-1">
                        <div className="flex items-center gap-1.5">
                          {[1, 2, 3, 4, 5].map((star) => (
                            <Star
                              key={star}
                              className={`w-4 h-4 ${
                                star <= selectedTicket.rating!.score
                                  ? 'fill-amber-400 text-amber-400'
                                  : 'text-slate-300'
                              }`}
                            />
                          ))}
                          <span className="font-bold text-[#0F172A] ml-1">
                            {selectedTicket.rating.score} / 5 Stars
                          </span>
                          <span className="text-[11px] text-[#64748B] ml-auto font-mono">
                            {formatTimestamp(selectedTicket.rating.ratedAt)}
                          </span>
                        </div>
                        {selectedTicket.rating.feedback && (
                          <p className="text-[#475569]">&ldquo;{selectedTicket.rating.feedback}&rdquo;</p>
                        )}
                      </div>
                    ) : (
                      <form onSubmit={handleSubmitRating} className="space-y-3 pt-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-semibold text-[#0F172A]">
                            Rate this support resolution:
                          </span>
                          <div className="flex items-center gap-1">
                            {([1, 2, 3, 4, 5] as const).map((star) => (
                              <button
                                key={star}
                                type="button"
                                onClick={() => setRatingScore(star)}
                                className="p-1.5 rounded hover:bg-amber-50"
                                aria-label={`Rate ${star} stars`}
                              >
                                <Star
                                  className={`w-5 h-5 ${
                                    star <= ratingScore
                                      ? 'fill-amber-400 text-amber-400'
                                      : 'text-slate-300'
                                  }`}
                                />
                              </button>
                            ))}
                          </div>
                          <span className="text-xs font-mono font-bold text-[#2450e6]">
                            {ratingScore}/5
                          </span>
                        </div>
                        <div className="flex flex-col sm:flex-row gap-2">
                          <input
                            type="text"
                            value={ratingFeedback}
                            onChange={(e) => setRatingFeedback(e.target.value)}
                            placeholder="Optional feedback on response speed & technical quality..."
                            className="flex-1 px-3 py-2 rounded-lg border border-[#CBD5E1] text-xs"
                          />
                          <button
                            type="submit"
                            className="min-h-[40px] px-4 py-2 rounded-lg bg-[#16A34A] hover:bg-emerald-700 text-white text-xs font-semibold whitespace-nowrap"
                          >
                            Submit Rating &amp; Close
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* =====================================================================
          SUB-TAB 2: LIVE SUPPORT, REMOTE ASSISTANCE (ADMIN CONSENT) & DIAGNOSTICS
          ===================================================================== */}
      {activeSubTab === 'remote_diagnostics' && (
        <div className="space-y-5">
          {/* Top 2-Column Strip: Support Availability + Live Diagnostics Share */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Support Availability Card */}
            <div className="bg-white rounded-xl border border-[#E2E8F0] p-4 sm:p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-[#0F172A] flex items-center gap-2">
                  <Clock className="w-4 h-4 text-[#0284C7]" />
                  <span>AutoCraftPro Support Availability</span>
                </h3>
                <span
                  className={`text-[11px] font-semibold px-2.5 py-0.5 rounded border ${
                    availability.isOnline
                      ? 'bg-emerald-50 text-[#16A34A] border-emerald-200'
                      : 'bg-amber-50 text-amber-800 border-amber-200'
                  }`}
                >
                  {availability.label}
                </span>
              </div>
              <p className="text-xs text-[#475569] leading-relaxed">{availability.detail}</p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
                {(
                  [
                    ['Critical (P1)', '15 min SLA'],
                    ['High (P2)', '1 hour SLA'],
                    ['Medium (P3)', '4 hours SLA'],
                    ['Low (P4)', '24 hours SLA'],
                  ] as const
                ).map(([lvl, target]) => (
                  <div
                    key={lvl}
                    className="p-2.5 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] text-center"
                  >
                    <p className="text-[10px] font-semibold text-[#64748B]">{lvl}</p>
                    <p className="text-xs font-bold font-mono text-[#2450e6] mt-0.5">{target}</p>
                  </div>
                ))}
              </div>
            </div>

            {/* Share Diagnostic Report Card */}
            <div className="bg-white rounded-xl border border-[#E2E8F0] p-4 sm:p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-[#0F172A] flex items-center gap-2">
                  <Cpu className="w-4 h-4 text-[#0284C7]" />
                  <span>Workshop Diagnostic Snapshot</span>
                </h3>
                <span className="text-[11px] font-mono text-[#64748B]">v3.8.2</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                <div className="p-2 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0]">
                  <span className="text-[10px] text-[#64748B] block">Job Cards</span>
                  <span className="font-mono font-bold text-[#0F172A]">
                    {(db.jobCards || []).length}
                  </span>
                </div>
                <div className="p-2 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0]">
                  <span className="text-[10px] text-[#64748B] block">IRD Invoices</span>
                  <span className="font-mono font-bold text-[#0F172A]">
                    {(db.invoices || []).length}
                  </span>
                </div>
                <div className="p-2 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0]">
                  <span className="text-[10px] text-[#64748B] block">Spare SKUs</span>
                  <span className="font-mono font-bold text-[#0F172A]">
                    {(db.parts || []).length}
                  </span>
                </div>
                <div className="p-2 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0]">
                  <span className="text-[10px] text-[#64748B] block">Cloud Sync</span>
                  <span
                    className={`font-semibold text-[11px] ${
                      isCloudSynced ? 'text-[#16A34A]' : 'text-amber-700'
                    }`}
                  >
                    {isCloudSynced ? 'Synced' : 'Local'}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleShareDiagnosticReport(selectedTicket)}
                className="w-full min-h-[40px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-[#2450e6] hover:bg-[#1735a3] text-white text-xs font-semibold"
              >
                <Cpu className="w-3.5 h-3.5 text-[#0EA5E9]" />
                <span>Generate &amp; Share Diagnostic Report with Support</span>
              </button>
            </div>
          </div>

          {/* Mandatory Admin Consent Policy & Request Form */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Request Remote Assistance Form */}
            <form
              onSubmit={handleRequestRemoteAssistance}
              className="lg:col-span-5 bg-white rounded-xl border border-[#E2E8F0] p-4 sm:p-5 space-y-3.5"
            >
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#0284C7]" />
                <h3 className="text-sm font-bold text-[#0F172A]">
                  Request Remote Assistance Session
                </h3>
              </div>

              <div className="p-3 rounded-lg bg-sky-50 border border-sky-200 text-[11px] text-[#2450e6] leading-relaxed flex items-start gap-2">
                <Lock className="w-4 h-4 text-[#0284C7] shrink-0 mt-0.5" />
                <span>
                  <strong>Security Policy:</strong> Remote access requires explicit consent from the{' '}
                  <strong>Workshop Administrator</strong> before support engineers can connect. Every
                  request, approval, denial, and termination is permanently logged below.
                </span>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                  Link to Support Ticket (Optional)
                </label>
                <select
                  value={remoteTargetTicketId}
                  onChange={(e) => setRemoteTargetTicketId(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1] bg-white text-xs text-[#0F172A]"
                >
                  <option value="">
                    {selectedTicket
                      ? `Current Ticket (${selectedTicket.referenceNumber})`
                      : 'Create new remote assistance ticket'}
                  </option>
                  {tenantTickets.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.referenceNumber} — {t.subject.slice(0, 48)}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                  Troubleshooting Scope &amp; Access Reason *
                </label>
                <textarea
                  rows={3}
                  required
                  value={remoteScope}
                  onChange={(e) => setRemoteScope(e.target.value)}
                  placeholder="e.g., Inspect IRD VAT posting on TAX-2082-0418 or verify barcode printer configuration..."
                  className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1] text-xs"
                />
              </div>

              <button
                type="submit"
                className="w-full min-h-[42px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-[#2450e6] hover:bg-[#1735a3] text-white text-xs font-semibold"
              >
                <Monitor className="w-4 h-4 text-[#0EA5E9]" />
                <span>Request Audited Remote Session</span>
              </button>
            </form>

            {/* Active & Pending Remote Consent Controls */}
            <div className="lg:col-span-7 bg-white rounded-xl border border-[#E2E8F0] p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-[#0F172A] flex items-center gap-2">
                  <UserCheck className="w-4 h-4 text-[#0284C7]" />
                  <span>Workshop Administrator Remote Access Consent Queue</span>
                </h3>
                <span className="text-[11px] font-semibold text-[#475569]">
                  Current Role: <strong className="text-[#2450e6]">{userRole}</strong>
                </span>
              </div>

              {pendingConsentTickets.length === 0 && activeRemoteTickets.length === 0 ? (
                <div className="p-6 rounded-lg bg-[#F8FAFC] border border-dashed border-[#CBD5E1] text-center text-xs text-[#64748B]">
                  No active or pending remote assistance sessions right now.
                </div>
              ) : (
                <div className="space-y-3">
                  {[...pendingConsentTickets, ...activeRemoteTickets].map((ticket) => {
                    const session = ticket.remoteSession!;
                    const isPending = session.status === 'Pending Admin Consent';
                    return (
                      <div
                        key={ticket.id}
                        className="p-4 rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] space-y-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs font-bold text-[#2450e6] bg-white px-2 py-0.5 rounded border border-[#CBD5E1]">
                              {session.sessionCode}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleCopyCode(session.sessionCode)}
                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0284C7] hover:underline"
                            >
                              <Copy className="w-3 h-3" />
                              <span>{copiedCode === session.sessionCode ? 'Copied' : 'Copy'}</span>
                            </button>
                            <span className="text-[11px] font-mono text-[#64748B]">
                              Ticket {ticket.referenceNumber}
                            </span>
                          </div>
                          <span
                            className={`text-[10px] font-semibold px-2 py-0.5 rounded border ${remoteStatusBadgeClass(
                              session.status
                            )}`}
                          >
                            {session.status}
                          </span>
                        </div>

                        <div className="text-xs text-[#0F172A] space-y-1">
                          <p>
                            <strong>Scope:</strong> {session.scope}
                          </p>
                          <p className="text-[11px] text-[#64748B]">
                            Requested by <strong>{session.requestedBy}</strong> on{' '}
                            {formatTimestamp(session.requestedAt)} · Expires{' '}
                            {formatTimestamp(session.expiresAt)}
                          </p>
                          {session.consentedByAdminName && (
                            <p className="text-[11px] text-[#16A34A] font-semibold">
                              Explicit Admin Consent granted by {session.consentedByAdminName} on{' '}
                              {formatTimestamp(session.consentedAt)}
                            </p>
                          )}
                        </div>

                        {isPending ? (
                          isWorkshopAdmin ? (
                            <div className="space-y-2.5 pt-2 border-t border-[#E2E8F0]">
                              <label className="flex items-start gap-2 text-xs text-[#0F172A] cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={Boolean(adminConsentChecked[ticket.id])}
                                  onChange={(e) =>
                                    setAdminConsentChecked((prev) => ({
                                      ...prev,
                                      [ticket.id]: e.target.checked,
                                    }))
                                  }
                                  className="mt-0.5 rounded border-[#CBD5E1]"
                                />
                                <span>
                                  As Workshop Administrator, I explicitly consent to temporary audited
                                  remote troubleshooting access for session{' '}
                                  <strong className="font-mono">{session.sessionCode}</strong>.
                                </span>
                              </label>
                              <div className="flex flex-wrap items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => handleAdminConsentDecision(ticket, 'grant')}
                                  disabled={!adminConsentChecked[ticket.id]}
                                  className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-[#16A34A] hover:bg-emerald-700 text-white text-xs font-semibold disabled:opacity-50"
                                >
                                  Grant Explicit Admin Consent
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleAdminConsentDecision(ticket, 'deny')}
                                  className="min-h-[38px] px-3.5 py-1.5 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-[#DC2626] text-xs font-semibold"
                                >
                                  Deny Remote Access
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-900 flex items-center gap-2">
                              <ShieldAlert className="w-4 h-4 text-[#D97706] shrink-0" />
                              <span>
                                Workshop Administrator (<strong>Admin</strong>) sign-in is required to
                                grant explicit consent for this remote session.
                              </span>
                            </div>
                          )
                        ) : (
                          <div className="pt-2 border-t border-[#E2E8F0] flex items-center justify-between gap-2">
                            <span className="text-[11px] text-[#16A34A] font-semibold">
                              Session Active &amp; Audited
                            </span>
                            <button
                              type="button"
                              onClick={() => handleAdminConsentDecision(ticket, 'end')}
                              className="min-h-[36px] px-3.5 py-1.5 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-[#DC2626] text-xs font-semibold"
                            >
                              End &amp; Revoke Remote Access
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Immutable Remote Access Session Audit Log */}
          <div className="bg-white rounded-xl border border-[#E2E8F0] overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-[#E2E8F0] flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-[#0F172A]">
                  Remote Assistance Session Audit Log ({tenantRemoteLogs.length})
                </h3>
                <p className="text-[11px] text-[#64748B]">
                  Every remote assistance request, Workshop Administrator consent decision, and termination is permanently logged.
                </p>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[680px]">
                <thead>
                  <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[11px] font-semibold text-[#64748B]">
                    <th className="py-2.5 px-4">Timestamp</th>
                    <th className="py-2.5 px-4">Session Code</th>
                    <th className="py-2.5 px-4">Event Action</th>
                    <th className="py-2.5 px-4">Actor &amp; Role</th>
                    <th className="py-2.5 px-4">Scope / Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0] text-xs">
                  {tenantRemoteLogs.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-[#64748B]">
                        No remote session events recorded for this workshop yet.
                      </td>
                    </tr>
                  ) : (
                    tenantRemoteLogs.map((entry) => (
                      <tr key={entry.id} className="hover:bg-[#F8FAFC]">
                        <td className="py-2.5 px-4 whitespace-nowrap font-mono text-[11px] text-[#64748B]">
                          {formatTimestamp(entry.timestamp)}
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap font-mono font-bold text-[#2450e6]">
                          {entry.sessionCode}
                          {entry.ticketReference && (
                            <span className="block text-[10px] font-normal text-[#64748B]">
                              {entry.ticketReference}
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          <span
                            className={`text-[10px] font-mono font-semibold px-2 py-0.5 rounded border ${
                              entry.action === 'ADMIN_CONSENT_GRANTED'
                                ? 'bg-emerald-50 text-[#16A34A] border-emerald-200'
                                : entry.action === 'ADMIN_CONSENT_DENIED'
                                  ? 'bg-red-50 text-[#DC2626] border-red-200'
                                  : 'bg-sky-50 text-[#0284C7] border-sky-200'
                            }`}
                          >
                            {entry.action}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          <p className="font-semibold text-[#0F172A]">{entry.actorName}</p>
                          <p className="text-[10px] text-[#64748B]">{entry.actorRole}</p>
                        </td>
                        <td className="py-2.5 px-4 text-[#475569] max-w-md">{entry.scope}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          SUB-TAB 3: SCHEDULE TECHNICAL SUPPORT APPOINTMENT
          ===================================================================== */}
      {activeSubTab === 'appointments' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Booking Form */}
          <form
            onSubmit={handleScheduleAppointment}
            className="lg:col-span-5 bg-white rounded-xl border border-[#E2E8F0] p-4 sm:p-5 space-y-3.5"
          >
            <div className="flex items-center gap-2">
              <Calendar className="w-4 h-4 text-[#0284C7]" />
              <h3 className="text-sm font-bold text-[#0F172A]">
                Schedule Technical Support Appointment
              </h3>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                  Preferred Date *
                </label>
                <input
                  type="date"
                  required
                  value={aptDate}
                  onChange={(e) => setAptDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1] text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                  Nepal Time Slot (NPT) *
                </label>
                <select
                  value={aptSlot}
                  onChange={(e) => setAptSlot(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1] bg-white text-xs"
                >
                  {NPT_TIME_SLOTS.map((slot) => (
                    <option key={slot} value={slot}>
                      {slot}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                  Topic Category
                </label>
                <select
                  value={aptCategory}
                  onChange={(e) => setAptCategory(e.target.value as SupportCategory)}
                  className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1] bg-white text-xs"
                >
                  {SUPPORT_TICKET_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                  Preferred Channel
                </label>
                <select
                  value={aptChannel}
                  onChange={(e) => setAptChannel(e.target.value as SupportAppointment['channel'])}
                  className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1] bg-white text-xs"
                >
                  <option value="Remote Assistance + Call">Remote Assistance + Call</option>
                  <option value="Google Meet">Google Meet Video Call</option>
                  <option value="Phone Callback">Phone Callback</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                Agenda / Discussion Topic *
              </label>
              <input
                type="text"
                required
                value={aptTopic}
                onChange={(e) => setAptTopic(e.target.value)}
                placeholder="e.g., IRD VAT ledger reconciliation or staff onboarding training"
                className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1] text-xs"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                Callback Phone Number
              </label>
              <input
                type="tel"
                value={aptPhone}
                onChange={(e) => setAptPhone(e.target.value)}
                placeholder="+977-98XXXXXXXX"
                className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1] text-xs font-mono"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                Additional Preparation Notes
              </label>
              <textarea
                rows={2}
                value={aptNotes}
                onChange={(e) => setAptNotes(e.target.value)}
                placeholder="Optional invoice numbers, modules, or questions to prepare..."
                className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1] text-xs"
              />
            </div>

            <button
              type="submit"
              className="w-full min-h-[42px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-[#2450e6] hover:bg-[#1735a3] text-white text-xs font-semibold"
            >
              <PhoneCall className="w-3.5 h-3.5 text-[#0EA5E9]" />
              <span>Book Technical Support Appointment</span>
            </button>
          </form>

          {/* Scheduled Appointments List */}
          <div className="lg:col-span-7 bg-white rounded-xl border border-[#E2E8F0] overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-[#E2E8F0]">
              <h3 className="text-sm font-bold text-[#0F172A]">
                Scheduled Technical Support Appointments ({tenantAppointments.length})
              </h3>
              <p className="text-[11px] text-[#64748B]">
                Synced in real time with the AutoCraftPro Developer Support Calendar.
              </p>
            </div>
            <div className="divide-y divide-[#E2E8F0]">
              {tenantAppointments.length === 0 ? (
                <div className="p-8 text-center text-xs text-[#64748B]">
                  No technical support appointments scheduled yet.
                </div>
              ) : (
                tenantAppointments.map((apt) => (
                  <div
                    key={apt.id}
                    className="p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-bold text-[#2450e6]">
                          {apt.referenceNumber}
                        </span>
                        <span
                          className={`text-[10px] font-semibold px-2 py-0.5 rounded border ${
                            apt.status === 'Confirmed' || apt.status === 'Completed'
                              ? 'bg-emerald-50 text-[#16A34A] border-emerald-200'
                              : apt.status === 'Cancelled'
                                ? 'bg-slate-100 text-[#64748B] border-slate-200'
                                : 'bg-sky-50 text-[#0284C7] border-sky-200'
                          }`}
                        >
                          {apt.status}
                        </span>
                        <span className="text-[11px] text-[#64748B]">{apt.category}</span>
                      </div>
                      <p className="text-xs font-bold text-[#0F172A]">{apt.topic}</p>
                      <p className="text-[11px] text-[#475569] font-mono">
                        {apt.scheduledDate} · {apt.timeSlotNpt} · {apt.channel}
                      </p>
                      <p className="text-[11px] text-[#64748B]">
                        Contact: {apt.contactName} ({apt.contactPhone}) · Assigned: {apt.assignedAgent}
                      </p>
                      {apt.notes && (
                        <p className="text-[11px] text-[#64748B] italic">{apt.notes}</p>
                      )}
                    </div>

                    {(apt.status === 'Scheduled' || apt.status === 'Confirmed') && (
                      <button
                        type="button"
                        onClick={() => handleCancelAppointment(apt.id)}
                        className="px-3 py-1.5 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-[#DC2626] text-[11px] font-semibold shrink-0 self-start"
                      >
                        Cancel
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          CREATE SUPPORT TICKET MODAL
          ===================================================================== */}
      {isNewTicketOpen && (
        <div
          className="fixed inset-0 z-50 bg-[#0F172A]/40 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-4"
          onClick={() => setIsNewTicketOpen(false)}
        >
          <div
            className="bg-white rounded-2xl border border-[#E8EBF0] w-full max-w-xl max-h-[92vh] flex flex-col overflow-hidden shadow-[0_24px_64px_-16px_rgba(16,24,40,0.18)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 bg-white border-b border-[#ECEEF2] flex items-center justify-between shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-[#EEF2FF] border border-[#C7D2FE] text-[#2450e6] flex items-center justify-center shrink-0">
                  <Bug className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-[16px] font-bold text-[#111827] tracking-tight">Create Support Ticket</h3>
                  <p className="text-xs text-[#6B7280] mt-0.5">
                    Syncs instantly to the AutoCraftPro Developer Support Desk
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsNewTicketOpen(false)}
                className="w-9 h-9 rounded-xl border border-[#E5E7EB] bg-white hover:bg-[#F8F9FB] text-[#6B7280] hover:text-[#111827] flex items-center justify-center transition cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={handleCreateTicket}
              className="flex flex-col flex-1 overflow-hidden"
            >
              <div className="p-6 bg-[#F8F9FB] space-y-4 overflow-y-auto flex-1 text-xs">
                <div className="bg-white rounded-xl border border-[#E8EBF0] p-4 space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {(
                      [
                        'Technical Support',
                        'ERP Bug',
                        'Accounting / Operational Issue',
                      ] as const
                    ).map((type) => (
                      <button
                        key={type}
                        type="button"
                        onClick={() => setNewIssueType(type)}
                        className={`min-h-[38px] px-3 py-2 rounded-xl border text-[11px] font-semibold transition cursor-pointer ${
                          newIssueType === type
                            ? 'bg-[#EEF2FF] text-[#2450e6] border-[#2450e6]'
                            : 'bg-white text-[#374151] border-[#E5E7EB] hover:bg-[#F8F9FB]'
                        }`}
                      >
                        {type}
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-[#374151] mb-1.5">
                        Ticket Category *
                      </label>
                      <select
                        value={newCategory}
                        onChange={(e) => setNewCategory(e.target.value as SupportCategory)}
                        className="w-full px-3 py-2 rounded-xl border border-[#E5E7EB] bg-white text-xs text-[#111827] outline-none focus:border-[#2450e6] focus:ring-2 focus:ring-[#2450e6]/15"
                      >
                        {SUPPORT_TICKET_CATEGORIES.map((cat) => (
                          <option key={cat} value={cat}>
                            {cat}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-[#374151] mb-1.5">
                        Priority &amp; SLA Target *
                      </label>
                      <select
                        value={newPriority}
                        onChange={(e) => setNewPriority(e.target.value as SupportPriority)}
                        className="w-full px-3 py-2 rounded-xl border border-[#E5E7EB] bg-white text-xs text-[#111827] outline-none focus:border-[#2450e6] focus:ring-2 focus:ring-[#2450e6]/15"
                      >
                        <option value="Critical">Critical (15 min SLA)</option>
                        <option value="High">High (1 hour SLA)</option>
                        <option value="Medium">Medium (4 hours SLA)</option>
                        <option value="Low">Low (24 hours SLA)</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#374151] mb-1.5">
                      Issue Subject *
                    </label>
                    <input
                      type="text"
                      required
                      value={newSubject}
                      onChange={(e) => setNewSubject(e.target.value)}
                      placeholder="Brief summary of the bug, accounting, inventory, or access issue..."
                      className="w-full px-3 py-2 rounded-xl border border-[#E5E7EB] bg-white text-xs text-[#111827] outline-none focus:border-[#2450e6] focus:ring-2 focus:ring-[#2450e6]/15"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#374151] mb-1.5">
                      Detailed Description &amp; Steps to Reproduce *
                    </label>
                    <textarea
                      rows={4}
                      required
                      value={newDescription}
                      onChange={(e) => setNewDescription(e.target.value)}
                      placeholder="Include job card #, invoice #, error message, or expected behavior..."
                      className="w-full px-3 py-2 rounded-xl border border-[#E5E7EB] bg-white text-xs text-[#111827] outline-none focus:border-[#2450e6] focus:ring-2 focus:ring-[#2450e6]/15"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#374151] mb-1.5">
                      Attach Screenshots, Screen-Recording Videos, or Documents
                    </label>
                    <input
                      ref={newTicketFileRef}
                      type="file"
                      multiple
                      accept="image/*,video/*,.pdf,.csv,.json,.txt,.log,.doc,.docx,.xlsx"
                      onChange={async (e) => {
                        const items = await readSupportFilesToAttachments(e.target.files);
                        if (items.length > 0) setNewAttachments((prev) => [...prev, ...items]);
                        if (newTicketFileRef.current) newTicketFileRef.current.value = '';
                      }}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => newTicketFileRef.current?.click()}
                      className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-dashed border-[#D1D5DB] hover:border-[#2450e6] bg-[#F8F9FB] hover:bg-[#EEF2FF]/40 text-xs font-medium text-[#374151] flex items-center justify-center gap-2 transition cursor-pointer"
                    >
                      <Paperclip className="w-4 h-4 text-[#2450e6]" />
                      <span>Upload Screenshots, Videos (MP4/WebM) or Documents (PDF/CSV/Logs)</span>
                    </button>
                    {newAttachments.length > 0 && (
                      <div className="flex flex-wrap gap-2 mt-2.5">
                        {newAttachments.map((att) => (
                          <span
                            key={att.id}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#EEF2FF] border border-[#C7D2FE] text-[11px] text-[#111827]"
                          >
                            {att.mimeType.startsWith('video/') ? (
                              <Film className="w-3 h-3 text-[#2450e6]" />
                            ) : (
                              <FileText className="w-3 h-3 text-[#2450e6]" />
                            )}
                            <span className="max-w-[160px] truncate">{att.name}</span>
                            <span className="font-mono text-[10px] text-[#6B7280]">
                              ({formatBytes(att.sizeBytes)})
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setNewAttachments((prev) => prev.filter((x) => x.id !== att.id))
                              }
                              className="text-[#6B7280] hover:text-[#DC2626] cursor-pointer"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <div className="px-6 py-4 bg-white border-t border-[#ECEEF2] flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setIsNewTicketOpen(false)}
                  className="h-9 px-4 rounded-xl border border-[#E5E7EB] bg-white text-xs font-semibold text-[#374151] hover:bg-[#F8F9FB] transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="h-9 px-5 rounded-xl bg-[#2450e6] hover:bg-[#1d42c4] text-white text-xs font-semibold shadow-xs transition cursor-pointer"
                >
                  Submit Support Ticket
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Screenshot Lightbox Preview Modal */}
      {previewImage && (
        <div
          className="fixed inset-0 z-50 bg-[#0F172A]/50 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => setPreviewImage(null)}
        >
          <div
            className="bg-white rounded-2xl border border-[#E8EBF0] max-w-3xl w-full overflow-hidden shadow-[0_24px_64px_-16px_rgba(16,24,40,0.22)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 bg-white border-b border-[#ECEEF2] flex items-center justify-between gap-3">
              <span className="text-sm font-bold text-[#111827] truncate">
                {previewImage.name}
              </span>
              <button
                type="button"
                onClick={() => setPreviewImage(null)}
                aria-label="Close image preview"
                className="w-9 h-9 rounded-xl border border-[#E5E7EB] bg-white hover:bg-[#F8F9FB] text-[#6B7280] hover:text-[#111827] flex items-center justify-center transition cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 bg-[#F8F9FB] flex items-center justify-center max-h-[80vh] overflow-auto">
              <img
                src={previewImage.src}
                alt={previewImage.name}
                className="max-w-full max-h-[70vh] rounded-xl border border-[#E8EBF0] object-contain bg-white"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
