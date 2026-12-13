import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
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
  Plus,
  RotateCcw,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Star,
  UserCheck,
  X,
} from 'lucide-react';
import { APP_ROOT_DOMAIN, TenantRecord } from '../../services/apiClient';
import {
  generateSupportTicketRef,
  readSupportFilesToAttachments,
  RemoteSessionAuditEntry,
  RemoteSessionRequest,
  SLA_MINUTES_BY_PRIORITY,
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
import { useEscapeKey } from '../../hooks/useKeyboardShortcuts';

interface LiveSupportDeskProps {
  tenants: TenantRecord[];
  tickets: SupportTicket[];
  remoteSessionLogs: RemoteSessionAuditEntry[];
  supportAppointments: SupportAppointment[];
  developerName: string;
  developerEmail: string;
  onCreateTicket: (ticket: SupportTicket) => void;
  onMutateTicket: (ticketId: string, updater: (t: SupportTicket) => SupportTicket) => void;
  onMutateTicketAndLog: (
    ticketId: string,
    updater: (t: SupportTicket) => SupportTicket,
    auditEntry: RemoteSessionAuditEntry
  ) => void;
  onUpdateAppointment: (
    aptId: string,
    updater: (a: SupportAppointment) => SupportAppointment
  ) => void;
  onAuditEvent: (action: string, targetId: string, summary: string) => void;
  onNotify: (type: 'success' | 'error', text: string) => void;
}

const DEV_TEAMS = [
  'Core ERP & Billing Engineering',
  'Data & Migration Engineering',
  'Platform Infrastructure & Auth',
  'Integrations & IRD Compliance',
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

function formatSlaLabel(minutes: number): string {
  if (minutes < 60) return `${minutes}m SLA`;
  if (minutes < 1440) return `${Math.round(minutes / 60)}h SLA`;
  return `${Math.round(minutes / 1440)}d SLA`;
}

function getSlaCountdown(ticket: SupportTicket): { text: string; breached: boolean } {
  if (ticket.status === 'Resolved' || ticket.status === 'Closed') {
    return { text: 'Met & Closed', breached: false };
  }
  const diffMin = Math.round((Date.parse(ticket.slaDueAt) - Date.now()) / 60_000);
  if (diffMin < 0) {
    return { text: `Overdue ${Math.abs(diffMin)}m`, breached: true };
  }
  if (diffMin < 60) {
    return { text: `${diffMin}m left`, breached: false };
  }
  const hrs = Math.floor(diffMin / 60);
  const mins = diffMin % 60;
  return { text: `${hrs}h ${mins}m left`, breached: false };
}

function priorityStyle(priority: SupportPriority): string {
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

function statusStyle(status: SupportStatus): string {
  switch (status) {
    case 'Open':
      return 'text-[#0284C7] bg-sky-50 border-sky-200';
    case 'Assigned':
      return 'text-[#2450e6] bg-slate-100 border-slate-300';
    case 'In Progress':
      return 'text-amber-800 bg-amber-50 border-amber-200';
    case 'Waiting for Workshop':
      return 'text-orange-800 bg-orange-50 border-orange-200';
    case 'Resolved':
      return 'text-[#16A34A] bg-emerald-50 border-emerald-200';
    case 'Closed':
      return 'text-[#475569] bg-slate-100 border-slate-200';
  }
}

function remoteStatusStyle(status: RemoteSessionRequest['status']): string {
  switch (status) {
    case 'Pending Admin Consent':
      return 'text-amber-800 bg-amber-50 border-amber-200';
    case 'Consent Granted (Active)':
      return 'text-[#16A34A] bg-emerald-50 border-emerald-200';
    case 'Consent Denied':
      return 'text-[#DC2626] bg-red-50 border-red-200';
    case 'Ended':
      return 'text-[#475569] bg-slate-100 border-slate-200';
  }
}

export const LiveSupportDesk: React.FC<LiveSupportDeskProps> = ({
  tenants,
  tickets,
  remoteSessionLogs,
  supportAppointments,
  developerName,
  developerEmail,
  onCreateTicket,
  onMutateTicket,
  onMutateTicketAndLog,
  onUpdateAppointment,
  onAuditEvent,
  onNotify,
}) => {
  const [deskTab, setDeskTab] = useState<'tickets' | 'remote_logs' | 'appointments'>('tickets');
  const [searchQuery, setSearchQuery] = useState('');
  const [tenantFilter, setTenantFilter] = useState<string>('all');
  const [priorityFilter, setPriorityFilter] = useState<'all' | SupportPriority>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | SupportStatus>('all');
  const [selectedTicketId, setSelectedTicketId] = useState<string>(tickets[0]?.id || '');

  // Live SLA clock tick (every 30s)
  const [slaTick, setSlaTick] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setSlaTick((n) => n + 1), 30_000);
    return () => window.clearInterval(id);
  }, []);

  // Live Chat Reply State
  const [replyText, setReplyText] = useState('');
  const [isInternalNote, setIsInternalNote] = useState(false);
  const [pendingReplyAttachments, setPendingReplyAttachments] = useState<SupportAttachment[]>([]);
  const replyFileRef = useRef<HTMLInputElement | null>(null);
  const chatScrollContainerRef = useRef<HTMLDivElement | null>(null);
  const detailPanelRef = useRef<HTMLDivElement | null>(null);

  // Escalation, Resolution & Image Preview State
  const [selectedDevTeam, setSelectedDevTeam] = useState(DEV_TEAMS[0]);
  const [resolutionDraft, setResolutionDraft] = useState('');
  const [remoteScopeDraft, setRemoteScopeDraft] = useState('');
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [previewImage, setPreviewImage] = useState<{ src: string; name: string } | null>(null);

  // New Ticket Modal State
  const [isNewModalOpen, setIsNewModalOpen] = useState(false);
  const [newTenantSubdomain, setNewTenantSubdomain] = useState(tenants[0]?.subdomain || 'lavish');
  const [newSubject, setNewSubject] = useState('');
  const [newCategory, setNewCategory] = useState<SupportCategory>('Technical issue');
  const [newPriority, setNewPriority] = useState<SupportPriority>('High');
  const [newDescription, setNewDescription] = useState('');
  const [newAttachments, setNewAttachments] = useState<SupportAttachment[]>([]);
  const newTicketFileRef = useRef<HTMLInputElement | null>(null);

  useEscapeKey(isNewModalOpen, () => setIsNewModalOpen(false));
  useEscapeKey(Boolean(previewImage), () => setPreviewImage(null));

  // Keep new ticket tenant dropdown synced if tenants load asynchronously
  useEffect(() => {
    if (tenants.length > 0 && !tenants.some((t) => t.subdomain === newTenantSubdomain)) {
      setNewTenantSubdomain(tenants[0].subdomain);
    }
  }, [tenants, newTenantSubdomain]);

  const tenantFilterOptions = useMemo(() => {
    const map = new Map<string, string>();
    tenants.forEach((t) => map.set(t.subdomain.toLowerCase(), t.companyName));
    tickets.forEach((t) => {
      const sub = t.tenantSubdomain.toLowerCase();
      if (!map.has(sub)) map.set(sub, t.tenantName);
    });
    return Array.from(map.entries()).map(([subdomain, name]) => ({ subdomain, name }));
  }, [tenants, tickets]);

  const filteredTickets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return [...tickets]
      .filter((t) => {
        if (tenantFilter !== 'all' && t.tenantSubdomain.toLowerCase() !== tenantFilter) return false;
        if (priorityFilter !== 'all' && t.priority !== priorityFilter) return false;
        if (statusFilter !== 'all' && t.status !== statusFilter) return false;
        if (!q) return true;
        return (
          t.referenceNumber.toLowerCase().includes(q) ||
          t.subject.toLowerCase().includes(q) ||
          t.tenantName.toLowerCase().includes(q) ||
          t.tenantSubdomain.toLowerCase().includes(q) ||
          t.category.toLowerCase().includes(q) ||
          t.assignedTo.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0));
  }, [tickets, searchQuery, tenantFilter, priorityFilter, statusFilter]);

  const selectedTicket = useMemo(
    () => filteredTickets.find((t) => t.id === selectedTicketId) || filteredTickets[0] || null,
    [filteredTickets, selectedTicketId]
  );

  // Clear per-ticket drafts whenever active ticket switches
  useEffect(() => {
    setReplyText('');
    setPendingReplyAttachments([]);
    setIsInternalNote(false);
    setResolutionDraft('');
    setRemoteScopeDraft('');
  }, [selectedTicket?.id]);

  // Auto-scroll live chat thread to newest message on ticket switch or incoming reply
  const activeMessageCount = selectedTicket?.messages.length || 0;
  useEffect(() => {
    const el = chatScrollContainerRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [selectedTicket?.id, activeMessageCount]);

  const summaryStats = useMemo(() => {
    const open = tickets.filter((t) => t.status !== 'Resolved' && t.status !== 'Closed').length;
    const critical = tickets.filter(
      (t) => t.priority === 'Critical' && t.status !== 'Resolved' && t.status !== 'Closed'
    ).length;
    const escalated = tickets.filter((t) => Boolean(t.escalatedToDevTeam)).length;
    const resolved = tickets.filter(
      (t) => t.status === 'Resolved' || t.status === 'Closed'
    ).length;
    return { open, critical, escalated, resolved };
  }, [tickets]);

  const handleAttachReplyFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const uploaded = await readSupportFilesToAttachments(e.target.files);
    if (uploaded.length > 0) {
      setPendingReplyAttachments((prev) => [...prev, ...uploaded]);
    }
    if (replyFileRef.current) replyFileRef.current.value = '';
  };

  const handleAttachNewTicketFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const uploaded = await readSupportFilesToAttachments(e.target.files);
    if (uploaded.length > 0) {
      setNewAttachments((prev) => [...prev, ...uploaded]);
    }
    if (newTicketFileRef.current) newTicketFileRef.current.value = '';
  };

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
      onNotify('error', 'Please enter a ticket subject and issue description.');
      return;
    }
    const targetTenant = tenants.find((t) => t.subdomain === newTenantSubdomain) || tenants[0];
    const now = new Date();
    const slaMinutes = SLA_MINUTES_BY_PRIORITY[newPriority];
    const refNumber = generateSupportTicketRef(tickets);
    const strippedTopAttachments = newAttachments.map((a) => ({ ...a, previewDataUrl: undefined }));
    const newTicket: SupportTicket = {
      id: `tkt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      referenceNumber: refNumber,
      tenantSubdomain: targetTenant?.subdomain || newTenantSubdomain,
      tenantName: targetTenant?.companyName || newTenantSubdomain,
      subject: newSubject.trim(),
      issueType: 'Technical Support',
      category: newCategory,
      priority: newPriority,
      status: 'Assigned',
      slaResponseMinutes: slaMinutes,
      slaDueAt: new Date(now.getTime() + slaMinutes * 60_000).toISOString(),
      assignedTo: developerName || 'AutoCraft Platform Ops',
      createdBy: targetTenant?.adminEmail || developerEmail,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
      attachments: strippedTopAttachments,
      messages: [
        {
          id: `msg_${Date.now()}`,
          senderName: developerName || 'AutoCraft Support',
          senderRole: 'Support Engineer',
          text: newDescription.trim(),
          attachments: newAttachments.length > 0 ? newAttachments : undefined,
          createdAt: now.toISOString(),
        },
      ],
    };

    onCreateTicket(newTicket);
    setSelectedTicketId(newTicket.id);
    setTenantFilter('all');
    setStatusFilter('all');
    setPriorityFilter('all');
    setIsNewModalOpen(false);
    setNewSubject('');
    setNewDescription('');
    setNewAttachments([]);
    onAuditEvent(
      'SUPPORT_TICKET_CREATED',
      newTicket.referenceNumber,
      `Opened ${newTicket.priority} ticket ${newTicket.referenceNumber} for ${newTicket.tenantName} (${formatSlaLabel(slaMinutes)}).`
    );
    onNotify('success', `Created support ticket ${newTicket.referenceNumber} (${formatSlaLabel(slaMinutes)}).`);
  };

  const handleChangeTicketStatus = (nextStatus: SupportStatus) => {
    if (!selectedTicket || selectedTicket.status === nextStatus) return;
    const nowIso = new Date().toISOString();
    onMutateTicket(selectedTicket.id, (t) => ({
      ...t,
      status: nextStatus,
      assignedTo:
        nextStatus === 'Assigned' && t.assignedTo === 'AutoCraft Support Queue'
          ? developerName
          : t.assignedTo,
      updatedAt: nowIso,
      messages: [
        ...t.messages,
        {
          id: `msg_st_${Date.now()}`,
          senderName: developerName,
          senderRole: 'System',
          text: `Ticket status updated to "${nextStatus}" by ${developerName} (synced live to workshop).`,
          createdAt: nowIso,
        },
      ],
    }));
    onAuditEvent(
      'SUPPORT_STATUS_CHANGED',
      selectedTicket.referenceNumber,
      `Moved ${selectedTicket.referenceNumber} to ${nextStatus}.`
    );
    onNotify('success', `Updated ${selectedTicket.referenceNumber} status to ${nextStatus}.`);
  };

  const handleAssignToMe = () => {
    if (!selectedTicket) return;
    const nowIso = new Date().toISOString();
    onMutateTicket(selectedTicket.id, (t) => ({
      ...t,
      assignedTo: developerName || developerEmail,
      status: t.status === 'Open' ? 'Assigned' : t.status,
      updatedAt: nowIso,
      messages: [
        ...t.messages,
        {
          id: `msg_asg_${Date.now()}`,
          senderName: developerName,
          senderRole: 'System',
          text: `Assigned ticket to support engineer ${developerName}.`,
          createdAt: nowIso,
        },
      ],
    }));
    onNotify('success', `Assigned ${selectedTicket.referenceNumber} to ${developerName}.`);
  };

  const submitChatReply = () => {
    if (!selectedTicket) return;
    if (!replyText.trim() && pendingReplyAttachments.length === 0) return;

    const nowIso = new Date().toISOString();
    const newMsg: SupportChatMessage = {
      id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      senderName: developerName || 'Support Engineer',
      senderRole: selectedTicket.escalatedToDevTeam ? 'Dev Team' : 'Support Engineer',
      text: replyText.trim() || '(Attached diagnostic files)',
      isInternalNote,
      attachments: pendingReplyAttachments.length > 0 ? pendingReplyAttachments : undefined,
      createdAt: nowIso,
    };
    const topMetaAttachments = pendingReplyAttachments.map((a) => ({
      ...a,
      previewDataUrl: undefined,
    }));

    onMutateTicket(selectedTicket.id, (t) => ({
      ...t,
      status:
        t.status === 'Open' || t.status === 'Assigned'
          ? 'In Progress'
          : t.status,
      assignedTo: t.assignedTo === 'AutoCraft Support Queue' ? developerName : t.assignedTo,
      firstRespondedAt: t.firstRespondedAt || nowIso,
      updatedAt: nowIso,
      attachments: [...(t.attachments || []), ...topMetaAttachments],
      messages: [...t.messages, newMsg],
    }));
    setReplyText('');
    setPendingReplyAttachments([]);
    setIsInternalNote(false);
  };

  const handleSendMessage = (e: React.FormEvent) => {
    e.preventDefault();
    submitChatReply();
  };

  const handleEscalateToDev = () => {
    if (!selectedTicket) return;
    const nowIso = new Date().toISOString();
    onMutateTicket(selectedTicket.id, (t) => ({
      ...t,
      status: t.status === 'Open' || t.status === 'Assigned' ? 'In Progress' : t.status,
      escalatedToDevTeam: selectedDevTeam,
      escalatedAt: nowIso,
      updatedAt: nowIso,
      escalationNotifications: [
        {
          id: `esc_ntf_${Date.now()}`,
          title: `Escalated to ${selectedDevTeam}`,
          message: `Ticket ${t.referenceNumber} has been escalated to ${selectedDevTeam} for engineering resolution.`,
          createdAt: nowIso,
          readByTenant: false,
        },
        ...(t.escalationNotifications || []),
      ],
      messages: [
        ...t.messages,
        {
          id: `msg_esc_${Date.now()}`,
          senderName: developerName,
          senderRole: 'System',
          text: `Escalated ticket ${t.referenceNumber} to ${selectedDevTeam}. Workshop notified.`,
          createdAt: nowIso,
        },
      ],
    }));
    onAuditEvent(
      'SUPPORT_ESCALATED_TO_DEV',
      selectedTicket.referenceNumber,
      `Escalated ${selectedTicket.referenceNumber} (${selectedTicket.tenantSubdomain}) to ${selectedDevTeam}.`
    );
    onNotify('success', `Escalated ${selectedTicket.referenceNumber} to ${selectedDevTeam} and notified workshop.`);
  };

  const handleRemoteSessionAction = (nextAction: 'request' | 'end') => {
    if (!selectedTicket) return;
    const now = new Date();
    const nowIso = now.toISOString();

    if (nextAction === 'request') {
      const code = `REM-${selectedTicket.tenantSubdomain.slice(0, 3).toUpperCase()}-${Math.floor(1000 + Math.random() * 9000)}`;
      const scope = remoteScopeDraft.trim() || `Live diagnostics for ${selectedTicket.referenceNumber}`;
      const session: RemoteSessionRequest = {
        sessionCode: code,
        status: 'Pending Admin Consent',
        consentRequired: true,
        requestedBy: developerName,
        requestedByRole: 'Support Engineer',
        requestedAt: nowIso,
        expiresAt: new Date(now.getTime() + 60 * 60_000).toISOString(),
        targetSubdomain: selectedTicket.tenantSubdomain,
        scope,
      };
      const auditEntry: RemoteSessionAuditEntry = {
        id: `remlog_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        sessionCode: code,
        ticketReference: selectedTicket.referenceNumber,
        tenantSubdomain: selectedTicket.tenantSubdomain,
        tenantName: selectedTicket.tenantName,
        action: 'SESSION_REQUESTED',
        actorName: developerName,
        actorRole: 'Support Engineer',
        scope,
        timestamp: nowIso,
      };
      onMutateTicketAndLog(
        selectedTicket.id,
        (t) => ({
          ...t,
          status: t.status === 'Open' || t.status === 'Assigned' ? 'Waiting for Workshop' : t.status,
          updatedAt: nowIso,
          remoteSession: session,
          escalationNotifications: [
            {
              id: `esc_rem_${Date.now()}`,
              title: 'Remote Assistance Consent Requested',
              message: `AutoCraftPro Support requested remote access (${code}) for "${scope}". Workshop Administrator explicit consent is required.`,
              createdAt: nowIso,
              readByTenant: false,
            },
            ...(t.escalationNotifications || []),
          ],
          messages: [
            ...t.messages,
            {
              id: `msg_rem_${Date.now()}`,
              senderName: developerName,
              senderRole: 'System',
              text: `Requested remote troubleshooting session (${code}) for ${t.tenantSubdomain}.${APP_ROOT_DOMAIN}. Waiting for explicit Workshop Administrator consent.`,
              createdAt: nowIso,
            },
          ],
        }),
        auditEntry
      );
      setRemoteScopeDraft('');
      onAuditEvent(
        'REMOTE_SESSION_REQUESTED',
        selectedTicket.referenceNumber,
        `Requested remote session ${code} (pending Workshop Admin consent) for ${selectedTicket.tenantSubdomain}.`
      );
      onNotify('success', `Remote session ${code} requested. Workshop Admin must grant explicit consent to connect.`);
      return;
    }

    if (!selectedTicket.remoteSession) return;
    const code = selectedTicket.remoteSession.sessionCode;
    const scope = selectedTicket.remoteSession.scope;
    const auditEntry: RemoteSessionAuditEntry = {
      id: `remlog_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      sessionCode: code,
      ticketReference: selectedTicket.referenceNumber,
      tenantSubdomain: selectedTicket.tenantSubdomain,
      tenantName: selectedTicket.tenantName,
      action: 'SESSION_ENDED',
      actorName: developerName,
      actorRole: 'Support Engineer',
      scope,
      timestamp: nowIso,
    };
    onMutateTicketAndLog(
      selectedTicket.id,
      (t) => ({
        ...t,
        updatedAt: nowIso,
        remoteSession: t.remoteSession
          ? { ...t.remoteSession, status: 'Ended', endedAt: nowIso, endedBy: developerName }
          : undefined,
        messages: [
          ...t.messages,
          {
            id: `msg_rem_${Date.now()}`,
            senderName: developerName,
            senderRole: 'System',
            text: `Remote troubleshooting session ${code} has ENDED and access token revoked.`,
            createdAt: nowIso,
          },
        ],
      }),
      auditEntry
    );
    onNotify('success', `Remote session ${code} terminated & logged.`);
  };

  const handleResolveTicket = () => {
    if (!selectedTicket) return;
    const notes = resolutionDraft.trim() || selectedTicket.resolutionNotes?.trim();
    if (!notes) {
      onNotify('error', 'Enter resolution notes before marking the ticket resolved.');
      return;
    }
    const nowIso = new Date().toISOString();
    onMutateTicket(selectedTicket.id, (t) => ({
      ...t,
      status: 'Resolved',
      resolutionNotes: notes,
      updatedAt: nowIso,
      remoteSession: t.remoteSession
        ? { ...t.remoteSession, status: 'Ended', endedAt: nowIso, endedBy: developerName }
        : undefined,
      messages: [
        ...t.messages,
        {
          id: `msg_res_${Date.now()}`,
          senderName: developerName,
          senderRole: 'System',
          text: `Ticket resolved. Resolution Notes: ${notes}. Workshop may now rate the resolution and close the ticket.`,
          createdAt: nowIso,
        },
      ],
    }));
    setResolutionDraft('');
    onAuditEvent(
      'SUPPORT_TICKET_RESOLVED',
      selectedTicket.referenceNumber,
      `Resolved ${selectedTicket.referenceNumber}: ${notes.slice(0, 120)}`
    );
    onNotify('success', `Resolved ticket ${selectedTicket.referenceNumber} (synced live to workshop).`);
  };

  const handleUpdateAppointmentStatus = (
    aptId: string,
    nextStatus: SupportAppointment['status']
  ) => {
    onUpdateAppointment(aptId, (a) => ({
      ...a,
      status: nextStatus,
      assignedAgent: developerName,
    }));
    onNotify('success', `Updated appointment status to ${nextStatus}.`);
  };

  const handleCopySessionCode = async (code: string) => {
    try {
      await navigator.clipboard?.writeText(code);
    } catch {
      // ignore clipboard errors
    }
    setCopiedCode(code);
    window.setTimeout(() => setCopiedCode((prev) => (prev === code ? null : prev)), 2000);
  };

  void slaTick;

  return (
    <div className="space-y-5 min-w-0">
      {/* Top KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white rounded-xl border border-[#E2E8F0] p-4">
          <p className="text-xs text-[#64748B] font-medium">Active Support Queue</p>
          <p className="text-2xl font-bold text-[#0F172A] font-mono tabular-nums mt-1">
            {summaryStats.open}
          </p>
          <p className="text-[11px] text-[#64748B] mt-0.5">Synced live with all workshops</p>
        </div>
        <div className="bg-white rounded-xl border border-[#E2E8F0] p-4">
          <p className="text-xs text-[#64748B] font-medium">Critical SLA (15m Target)</p>
          <p
            className={`text-2xl font-bold font-mono tabular-nums mt-1 ${
              summaryStats.critical > 0 ? 'text-[#DC2626]' : 'text-[#16A34A]'
            }`}
          >
            {summaryStats.critical}
          </p>
          <p className="text-[11px] text-[#64748B] mt-0.5">Immediate engineering response</p>
        </div>
        <div className="bg-white rounded-xl border border-[#E2E8F0] p-4">
          <p className="text-xs text-[#64748B] font-medium">Escalated to Dev Team</p>
          <p className="text-2xl font-bold text-[#2450e6] font-mono tabular-nums mt-1">
            {summaryStats.escalated}
          </p>
          <p className="text-[11px] text-[#64748B] mt-0.5">L2 / L3 engineering handoffs</p>
        </div>
        <div className="bg-white rounded-xl border border-[#E2E8F0] p-4">
          <p className="text-xs text-[#64748B] font-medium">Resolved &amp; Closed</p>
          <p className="text-2xl font-bold text-[#16A34A] font-mono tabular-nums mt-1">
            {summaryStats.resolved}
          </p>
          <p className="text-[11px] text-[#64748B] mt-0.5">
            {remoteSessionLogs.length} remote access audit logs
          </p>
        </div>
      </div>

      {/* Desk Mode Sub-Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 border-b border-[#E2E8F0]">
        {[
          { id: 'tickets' as const, label: 'Live Support Tickets & Chat', icon: Headphones, count: tickets.length },
          { id: 'remote_logs' as const, label: 'Remote Access Audit Log', icon: ShieldCheck, count: remoteSessionLogs.length },
          { id: 'appointments' as const, label: 'Scheduled Appointments', icon: Calendar, count: supportAppointments.length },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = deskTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setDeskTab(tab.id)}
              className={`min-h-[38px] inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold whitespace-nowrap border transition shrink-0 ${
                active
                  ? 'bg-[#2450e6] text-white border-[#2450e6]'
                  : 'bg-white text-[#475569] border-[#E2E8F0] hover:bg-[#F8FAFC]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
              <span
                className={`px-1.5 py-0.5 rounded text-[10px] font-mono ${
                  active ? 'bg-white/15 text-white' : 'bg-[#F1F5F9] text-[#2450e6]'
                }`}
              >
                {tab.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* =====================================================================
          TAB 1: TICKETS & LIVE CHAT
          ===================================================================== */}
      {deskTab === 'tickets' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left: Ticket Queue */}
          <div className="lg:col-span-4 bg-white rounded-xl border border-[#E2E8F0] overflow-hidden flex flex-col min-w-0">
            <div className="p-4 border-b border-[#E2E8F0] space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Headphones className="w-4 h-4 text-[#0284C7]" />
                  <h3 className="text-sm font-bold text-[#0F172A]">Support Tickets</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setIsNewModalOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#2450e6] hover:bg-[#1d42c4] text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5 text-[#0EA5E9]" />
                  <span>New Ticket</span>
                </button>
              </div>

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search ref #, workshop, or issue..."
                  className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-[#CBD5E1] text-xs focus:outline-none focus:ring-2 focus:ring-[#2450e6]/30"
                />
              </div>

              <select
                value={tenantFilter}
                onChange={(e) => setTenantFilter(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg border border-[#CBD5E1] bg-white text-xs text-[#0F172A]"
              >
                <option value="all">All Workshops ({tenantFilterOptions.length})</option>
                {tenantFilterOptions.map((opt) => (
                  <option key={opt.subdomain} value={opt.subdomain}>
                    {opt.name} ({opt.subdomain})
                  </option>
                ))}
              </select>

              <div className="grid grid-cols-2 gap-2">
                <select
                  value={priorityFilter}
                  onChange={(e) => setPriorityFilter(e.target.value as 'all' | SupportPriority)}
                  className="px-2.5 py-1.5 rounded-lg border border-[#CBD5E1] bg-white text-xs text-[#0F172A]"
                >
                  <option value="all">All Priorities</option>
                  <option value="Critical">Critical (15m)</option>
                  <option value="High">High (1h)</option>
                  <option value="Medium">Medium (4h)</option>
                  <option value="Low">Low (24h)</option>
                </select>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as 'all' | SupportStatus)}
                  className="px-2.5 py-1.5 rounded-lg border border-[#CBD5E1] bg-white text-xs text-[#0F172A]"
                >
                  <option value="all">All Statuses</option>
                  {SUPPORT_TICKET_STATUS_FLOW.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="divide-y divide-[#E2E8F0] max-h-[600px] overflow-y-auto">
              {filteredTickets.length === 0 ? (
                <div className="p-8 text-center text-xs text-[#64748B]">
                  No support tickets match the active filters.
                </div>
              ) : (
                filteredTickets.map((ticket) => {
                  const active = selectedTicket?.id === ticket.id;
                  const sla = getSlaCountdown(ticket);
                  return (
                    <button
                      key={ticket.id}
                      type="button"
                      onClick={() => handleSelectTicket(ticket.id)}
                      className={`w-full text-left p-4 transition cursor-pointer ${
                        active ? 'bg-sky-50/70 border-l-2 border-l-[#0284C7]' : 'hover:bg-[#F8FAFC]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className="text-[11px] font-mono font-bold text-[#2450e6]">
                          {ticket.referenceNumber}
                        </span>
                        <span
                          className={`text-[10px] font-semibold px-2 py-0.5 rounded border ${priorityStyle(
                            ticket.priority
                          )}`}
                        >
                          {ticket.priority}
                        </span>
                      </div>
                      <p className="text-xs font-semibold text-[#0F172A] line-clamp-2 leading-snug">
                        {ticket.subject}
                      </p>
                      <div className="flex items-center justify-between gap-2 mt-2 text-[11px] text-[#64748B]">
                        <span className="truncate">{ticket.tenantName}</span>
                        <span
                          className={`font-mono tabular-nums whitespace-nowrap ${
                            sla.breached ? 'text-[#DC2626] font-semibold' : ''
                          }`}
                        >
                          {sla.text}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 mt-1.5 text-[10px] text-[#64748B]">
                        <span className="truncate">{ticket.category}</span>
                        <span
                          className={`px-1.5 py-0.5 rounded border font-medium whitespace-nowrap ${statusStyle(
                            ticket.status
                          )}`}
                        >
                          {ticket.status}
                        </span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Right: Active Ticket Live Chat, Status Sync, Remote Consent & Escalation */}
          <div ref={detailPanelRef} className="lg:col-span-8 space-y-4 min-w-0">
            {!selectedTicket ? (
              <div className="bg-white rounded-xl border border-[#E2E8F0] p-12 text-center text-xs text-[#64748B]">
                Select a support ticket from the queue or open a new ticket to begin live troubleshooting.
              </div>
            ) : (
              <>
                {/* Ticket Header, Real-Time 6-Stage Status Control & SLA */}
                <div className="bg-white rounded-xl border border-[#E2E8F0] p-4 sm:p-5 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-mono font-bold text-[#2450e6]">
                          {selectedTicket.referenceNumber}
                        </span>
                        <span
                          className={`text-[11px] font-semibold px-2 py-0.5 rounded border ${priorityStyle(
                            selectedTicket.priority
                          )}`}
                        >
                          {selectedTicket.priority} · {formatSlaLabel(selectedTicket.slaResponseMinutes)}
                        </span>
                        <span
                          className={`text-[11px] font-semibold px-2 py-0.5 rounded border ${statusStyle(
                            selectedTicket.status
                          )}`}
                        >
                          {selectedTicket.status}
                        </span>
                      </div>
                      <h3 className="text-base font-bold text-[#0F172A]">{selectedTicket.subject}</h3>
                      <p className="text-xs text-[#64748B]">
                        Workshop: <strong className="text-[#0F172A]">{selectedTicket.tenantName}</strong> (
                        <span className="font-mono">
                          {selectedTicket.tenantSubdomain}.{APP_ROOT_DOMAIN}
                        </span>
                        ) · Category: <strong className="text-[#0F172A]">{selectedTicket.category}</strong> ·
                        Assigned: <strong className="text-[#0F172A]">{selectedTicket.assignedTo}</strong>
                      </p>
                    </div>

                    <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg px-3 py-2 sm:text-right shrink-0">
                      <div className="flex items-center sm:justify-end gap-1.5 text-[11px] text-[#64748B]">
                        <Clock className="w-3.5 h-3.5 text-[#0284C7]" />
                        <span>SLA Response Window</span>
                      </div>
                      <p
                        className={`text-sm font-bold font-mono tabular-nums mt-0.5 ${
                          getSlaCountdown(selectedTicket).breached ? 'text-[#DC2626]' : 'text-[#0F172A]'
                        }`}
                      >
                        {getSlaCountdown(selectedTicket).text}
                      </p>
                      <p className="text-[10px] text-[#64748B] font-mono">
                        Due: {formatTimestamp(selectedTicket.slaDueAt)}
                      </p>
                    </div>
                  </div>

                  {/* Interactive Real-Time 6-Stage Status Switcher + Assign */}
                  <div className="pt-3 border-t border-[#E2E8F0] space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-[#64748B]">
                        Live Ticket Workflow Status (Syncs Instantly to Workshop):
                      </span>
                      <button
                        type="button"
                        onClick={handleAssignToMe}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0284C7] hover:underline"
                      >
                        <UserCheck className="w-3.5 h-3.5" />
                        <span>Assign to Me ({developerName})</span>
                      </button>
                    </div>
                    <div className="overflow-x-auto pb-1">
                      <div className="flex items-center gap-1.5 min-w-[540px]">
                        {SUPPORT_TICKET_STATUS_FLOW.map((st) => {
                          const isCurrent = selectedTicket.status === st;
                          return (
                            <button
                              key={st}
                              type="button"
                              onClick={() => handleChangeTicketStatus(st)}
                              className={`flex-1 px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold whitespace-nowrap transition ${
                                isCurrent
                                  ? 'bg-[#2450e6] text-white border-[#2450e6]'
                                  : 'bg-[#F8FAFC] text-[#475569] border-[#E2E8F0] hover:bg-white hover:border-[#0EA5E9]'
                              }`}
                            >
                              {st}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  {/* Operational Controls: Remote Session (Mandatory Workshop Admin Consent) + Escalation */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-3 border-t border-[#E2E8F0]">
                    {/* Remote Troubleshooting Session */}
                    <div className="p-3 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[#0F172A] flex items-center gap-1.5">
                          <Monitor className="w-3.5 h-3.5 text-[#0284C7]" />
                          <span>Remote Assistance Session</span>
                        </span>
                        {selectedTicket.remoteSession && (
                          <span
                            className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border ${remoteStatusStyle(
                              selectedTicket.remoteSession.status
                            )}`}
                          >
                            {selectedTicket.remoteSession.status}
                          </span>
                        )}
                      </div>

                      {selectedTicket.remoteSession &&
                      selectedTicket.remoteSession.status !== 'Ended' &&
                      selectedTicket.remoteSession.status !== 'Consent Denied' ? (
                        <div className="space-y-2">
                          <div className="flex items-center justify-between bg-white px-2.5 py-1.5 rounded border border-[#CBD5E1]">
                            <span className="font-mono text-xs font-bold text-[#2450e6]">
                              {selectedTicket.remoteSession.sessionCode}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                handleCopySessionCode(selectedTicket.remoteSession!.sessionCode)
                              }
                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0284C7] hover:underline cursor-pointer"
                            >
                              <Copy className="w-3 h-3" />
                              {copiedCode === selectedTicket.remoteSession.sessionCode
                                ? 'Copied'
                                : 'Copy Code'}
                            </button>
                          </div>
                          <p className="text-[11px] text-[#64748B]">
                            {selectedTicket.remoteSession.scope}
                          </p>
                          {selectedTicket.remoteSession.status === 'Pending Admin Consent' ? (
                            <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded px-2 py-1">
                              Locked until Workshop Administrator grants explicit consent in their Support &amp; Help Desk.
                            </p>
                          ) : (
                            <p className="text-[11px] text-[#16A34A] font-semibold">
                              Consented by {selectedTicket.remoteSession.consentedByAdminName} · Audited Active
                            </p>
                          )}
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => handleRemoteSessionAction('end')}
                              className="px-2.5 py-1 rounded border border-red-200 bg-red-50 text-[#DC2626] text-[11px] font-semibold cursor-pointer whitespace-nowrap"
                            >
                              End &amp; Revoke
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            value={remoteScopeDraft}
                            onChange={(e) => setRemoteScopeDraft(e.target.value)}
                            placeholder="Session scope (requires Admin consent)"
                            className="flex-1 min-w-0 px-2.5 py-1.5 rounded border border-[#CBD5E1] bg-white text-xs"
                          />
                          <button
                            type="button"
                            onClick={() => handleRemoteSessionAction('request')}
                            className="px-3 py-1.5 rounded bg-[#2450e6] hover:bg-[#1d42c4] text-white text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
                          >
                            Request Consent
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Escalate to Development Team */}
                    <div className="p-3 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-[#0F172A] flex items-center gap-1.5">
                          <ShieldAlert className="w-3.5 h-3.5 text-[#2450e6]" />
                          <span>Escalation to Development Team</span>
                        </span>
                        {selectedTicket.escalatedToDevTeam && (
                          <span className="text-[10px] font-semibold text-[#2450e6]">Escalated</span>
                        )}
                      </div>
                      {selectedTicket.escalatedToDevTeam ? (
                        <div className="text-xs text-[#475569] space-y-1">
                          <p>
                            Assigned Engineering Squad:{' '}
                            <strong className="text-[#0F172A]">
                              {selectedTicket.escalatedToDevTeam}
                            </strong>
                          </p>
                          <p className="text-[11px] text-[#64748B]">
                            Escalated on {formatTimestamp(selectedTicket.escalatedAt)} · Workshop notified
                          </p>
                        </div>
                      ) : (
                        <div className="flex items-center gap-2">
                          <select
                            value={selectedDevTeam}
                            onChange={(e) => setSelectedDevTeam(e.target.value)}
                            className="flex-1 min-w-0 px-2.5 py-1.5 rounded border border-[#CBD5E1] bg-white text-xs text-[#0F172A]"
                          >
                            {DEV_TEAMS.map((team) => (
                              <option key={team} value={team}>
                                {team}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            onClick={handleEscalateToDev}
                            disabled={
                              selectedTicket.status === 'Resolved' ||
                              selectedTicket.status === 'Closed'
                            }
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-[#2450e6] hover:bg-[#1735a3] text-white text-xs font-semibold cursor-pointer whitespace-nowrap disabled:opacity-50 shrink-0"
                          >
                            <ArrowUpRight className="w-3.5 h-3.5 text-[#0EA5E9]" />
                            <span>Escalate</span>
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Shared Diagnostic Reports (if any attached by Workshop) */}
                  {selectedTicket.diagnosticReports && selectedTicket.diagnosticReports.length > 0 && (
                    <div className="pt-3 border-t border-[#E2E8F0] space-y-2">
                      <p className="text-[11px] font-bold text-[#0F172A] flex items-center gap-1.5">
                        <Cpu className="w-3.5 h-3.5 text-[#0284C7]" />
                        <span>
                          Shared Workshop Diagnostic Reports ({selectedTicket.diagnosticReports.length})
                        </span>
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {selectedTicket.diagnosticReports.slice(0, 2).map((diag) => (
                          <div
                            key={diag.id}
                            className="p-2.5 rounded-lg bg-sky-50/60 border border-sky-200 text-[11px] space-y-1"
                          >
                            <div className="flex items-center justify-between font-mono text-[10px] text-[#2450e6] font-bold">
                              <span>{diag.metrics.erpVersion}</span>
                              <span>{formatTimestamp(diag.generatedAt)}</span>
                            </div>
                            <p className="text-[#475569]">
                              Cloud: <strong>{diag.metrics.cloudSyncStatus}</strong> · Viewport:{' '}
                              <span className="font-mono">{diag.metrics.viewport}</span>
                            </p>
                            <p className="font-mono text-[10px] text-[#64748B]">
                              JC: {diag.metrics.jobCardsCount} · INV: {diag.metrics.invoicesCount} ·
                              SKU: {diag.metrics.partsCount} · CUST: {diag.metrics.customersCount}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Live Chat Thread */}
                <div className="bg-white rounded-xl border border-[#E2E8F0] overflow-hidden">
                  <div className="px-4 sm:px-5 py-3 border-b border-[#E2E8F0] flex items-center justify-between bg-[#F8FAFC]">
                    <span className="text-xs font-bold text-[#0F172A] flex items-center gap-2">
                      <MessageSquare className="w-4 h-4 text-[#0284C7]" />
                      <span>Live Technical Support Conversation ({selectedTicket.messages.length})</span>
                    </span>
                    <span className="text-[11px] text-[#64748B]">
                      Attachments: <strong className="font-mono">{selectedTicket.attachments.length}</strong>
                    </span>
                  </div>

                  <div
                    ref={chatScrollContainerRef}
                    className="p-4 sm:p-5 space-y-3 max-h-[380px] overflow-y-auto bg-[#F8FAFC]/40"
                  >
                    {selectedTicket.messages.map((msg) => {
                      const isSupport =
                        msg.senderRole === 'Support Engineer' || msg.senderRole === 'Dev Team';
                      const isSystem = msg.senderRole === 'System';
                      return (
                        <div
                          key={msg.id}
                          className={`p-3.5 rounded-xl border text-xs space-y-1.5 ${
                            msg.isInternalNote
                              ? 'bg-amber-50/70 border-amber-200'
                              : isSystem
                                ? 'bg-slate-50 border-[#E2E8F0] text-[#475569]'
                                : isSupport
                                  ? 'bg-sky-50/60 border-sky-200'
                                  : 'bg-white border-[#E2E8F0]'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-bold text-[#0F172A]">{msg.senderName}</span>
                              <span className="text-[10px] font-semibold uppercase tracking-wide text-[#64748B]">
                                {msg.senderRole}
                              </span>
                              {msg.isInternalNote && (
                                <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-amber-800">
                                  <Lock className="w-3 h-3" />
                                  Internal Dev Note
                                </span>
                              )}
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
                                  <div>
                                    <p className="font-medium text-[#0F172A] max-w-[180px] truncate">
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

                  {/* Chat Reply Composer */}
                  <form
                    onSubmit={handleSendMessage}
                    className="p-4 border-t border-[#E2E8F0] bg-white space-y-3"
                  >
                    {pendingReplyAttachments.length > 0 && (
                      <div className="flex flex-wrap gap-2">
                        {pendingReplyAttachments.map((att) => (
                          <span
                            key={att.id}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-sky-50 border border-sky-200 text-[11px] text-[#0F172A]"
                          >
                            <ImageIcon className="w-3 h-3 text-[#0284C7]" />
                            <span className="max-w-[160px] truncate">{att.name}</span>
                            <button
                              type="button"
                              onClick={() =>
                                setPendingReplyAttachments((prev) =>
                                  prev.filter((item) => item.id !== att.id)
                                )
                              }
                              className="text-[#64748B] hover:text-[#DC2626] cursor-pointer"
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
                          submitChatReply();
                        }
                      }}
                      placeholder={
                        isInternalNote
                          ? 'Write an internal engineering note (Enter to save, Shift+Enter for new line)...'
                          : 'Send a live support reply to the workshop (Enter to send, Shift+Enter for new line)...'
                      }
                      className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1] text-xs focus:outline-none focus:ring-2 focus:ring-[#2450e6]/30"
                    />

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-3">
                        <input
                          ref={replyFileRef}
                          type="file"
                          multiple
                          accept="image/*,video/*,.pdf,.csv,.json,.txt,.log"
                          onChange={handleAttachReplyFiles}
                          className="hidden"
                        />
                        <button
                          type="button"
                          onClick={() => replyFileRef.current?.click()}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#CBD5E1] hover:bg-[#F8FAFC] text-xs font-medium text-[#475569] cursor-pointer whitespace-nowrap"
                        >
                          <Paperclip className="w-3.5 h-3.5 text-[#0284C7]" />
                          <span>Attach File / Video</span>
                        </button>

                        <label className="inline-flex items-center gap-1.5 text-xs text-[#475569] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={isInternalNote}
                            onChange={(e) => setIsInternalNote(e.target.checked)}
                            className="rounded border-[#CBD5E1]"
                          />
                          <span>Internal Dev Note</span>
                        </label>
                      </div>

                      <button
                        type="submit"
                        disabled={!replyText.trim() && pendingReplyAttachments.length === 0}
                        className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-[#2450e6] hover:bg-[#1d42c4] text-white text-xs font-semibold cursor-pointer whitespace-nowrap disabled:opacity-50"
                      >
                        <Send className="w-3.5 h-3.5 text-[#0EA5E9]" />
                        <span>{isInternalNote ? 'Save Note' : 'Send Live Reply'}</span>
                      </button>
                    </div>
                  </form>
                </div>

                {/* Support History, Resolution Notes & Workshop Star Rating */}
                <div className="bg-white rounded-xl border border-[#E2E8F0] p-4 sm:p-5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-xs font-bold text-[#0F172A] flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 text-[#16A34A]" />
                      <span>Resolution Notes &amp; Workshop Satisfaction Rating</span>
                    </h4>
                    {(selectedTicket.status === 'Resolved' || selectedTicket.status === 'Closed') && (
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] font-semibold text-[#16A34A]">
                          {selectedTicket.status}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleChangeTicketStatus('In Progress')}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-[11px] font-semibold text-[#2450e6]"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>Reopen</span>
                        </button>
                      </div>
                    )}
                  </div>

                  {selectedTicket.rating && (
                    <div className="p-3 rounded-lg bg-amber-50/70 border border-amber-200 text-xs flex flex-wrap items-center justify-between gap-2">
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
                        <strong className="text-[#0F172A] ml-1">
                          Workshop Rating: {selectedTicket.rating.score}/5
                        </strong>
                        {selectedTicket.rating.feedback && (
                          <span className="text-[#475569]">
                            — &ldquo;{selectedTicket.rating.feedback}&rdquo;
                          </span>
                        )}
                      </div>
                      <span className="text-[10px] font-mono text-[#64748B]">
                        {selectedTicket.rating.ratedBy}
                      </span>
                    </div>
                  )}

                  {selectedTicket.status === 'Resolved' || selectedTicket.status === 'Closed' ? (
                    <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-[#0F172A]">
                      <p className="font-semibold text-[#16A34A] mb-1">Final Resolution Summary</p>
                      <p className="leading-relaxed">
                        {selectedTicket.resolutionNotes || 'Resolved by AutoCraftPro Support.'}
                      </p>
                    </div>
                  ) : (
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        value={resolutionDraft}
                        onChange={(e) => setResolutionDraft(e.target.value)}
                        placeholder="Document root cause & resolution steps before resolving..."
                        className="flex-1 px-3 py-2 rounded-lg border border-[#CBD5E1] text-xs"
                      />
                      <button
                        type="button"
                        onClick={handleResolveTicket}
                        className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-[#16A34A] hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Mark Resolved</span>
                      </button>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* =====================================================================
          TAB 2: REMOTE ACCESS CONSENT & SESSION AUDIT LOG
          ===================================================================== */}
      {deskTab === 'remote_logs' && (
        <div className="bg-white rounded-xl border border-[#E2E8F0] overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E2E8F0]">
            <h3 className="text-sm font-bold text-[#0F172A]">
              Fleet-Wide Remote Assistance Session Audit Log ({remoteSessionLogs.length})
            </h3>
            <p className="text-xs text-[#64748B] mt-0.5">
              Immutable compliance trail of every remote access request, Workshop Administrator explicit consent approval/denial, and termination.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[740px]">
              <thead>
                <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[11px] font-semibold text-[#64748B]">
                  <th className="py-3 px-4">Timestamp</th>
                  <th className="py-3 px-4">Workshop</th>
                  <th className="py-3 px-4">Session Code</th>
                  <th className="py-3 px-4">Event Action</th>
                  <th className="py-3 px-4">Actor &amp; Role</th>
                  <th className="py-3 px-4">Scope</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0] text-xs">
                {remoteSessionLogs.map((entry) => (
                  <tr key={entry.id} className="hover:bg-[#F8FAFC]">
                    <td className="py-3 px-4 whitespace-nowrap font-mono text-[11px] text-[#64748B]">
                      {formatTimestamp(entry.timestamp)}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <p className="font-semibold text-[#0F172A]">{entry.tenantName}</p>
                      <p className="text-[10px] font-mono text-[#64748B]">
                        {entry.tenantSubdomain}.{APP_ROOT_DOMAIN}
                      </p>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap font-mono font-bold text-[#2450e6]">
                      {entry.sessionCode}
                      {entry.ticketReference && (
                        <span className="block text-[10px] font-normal text-[#64748B]">
                          {entry.ticketReference}
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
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
                    <td className="py-3 px-4 whitespace-nowrap">
                      <p className="font-semibold text-[#0F172A]">{entry.actorName}</p>
                      <p className="text-[10px] text-[#64748B]">{entry.actorRole}</p>
                    </td>
                    <td className="py-3 px-4 text-[#475569] max-w-md">{entry.scope}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* =====================================================================
          TAB 3: SCHEDULED TECHNICAL SUPPORT APPOINTMENTS
          ===================================================================== */}
      {deskTab === 'appointments' && (
        <div className="bg-white rounded-xl border border-[#E2E8F0] overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E2E8F0]">
            <h3 className="text-sm font-bold text-[#0F172A]">
              Scheduled Workshop Technical Support Appointments ({supportAppointments.length})
            </h3>
            <p className="text-xs text-[#64748B] mt-0.5">
              Appointments booked by workshops in Support &amp; Help Desk appear here in real time.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[760px]">
              <thead>
                <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[11px] font-semibold text-[#64748B]">
                  <th className="py-3 px-4">Ref &amp; Date (NPT)</th>
                  <th className="py-3 px-4">Workshop &amp; Contact</th>
                  <th className="py-3 px-4">Topic &amp; Channel</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0] text-xs">
                {supportAppointments.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-[#64748B]">
                      No support appointments scheduled yet.
                    </td>
                  </tr>
                ) : (
                  supportAppointments.map((apt) => (
                    <tr key={apt.id} className="hover:bg-[#F8FAFC]">
                      <td className="py-3 px-4 whitespace-nowrap font-mono">
                        <p className="font-bold text-[#2450e6]">{apt.referenceNumber}</p>
                        <p className="text-[11px] text-[#0F172A]">{apt.scheduledDate}</p>
                        <p className="text-[10px] text-[#64748B]">{apt.timeSlotNpt}</p>
                      </td>
                      <td className="py-3 px-4">
                        <p className="font-semibold text-[#0F172A]">{apt.tenantName}</p>
                        <p className="text-[11px] text-[#64748B]">
                          {apt.contactName} · {apt.contactPhone}
                        </p>
                      </td>
                      <td className="py-3 px-4 max-w-sm">
                        <p className="font-semibold text-[#0F172A]">{apt.topic}</p>
                        <p className="text-[11px] text-[#64748B]">
                          {apt.category} · {apt.channel}
                        </p>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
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
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {apt.status === 'Scheduled' && (
                            <button
                              type="button"
                              onClick={() => handleUpdateAppointmentStatus(apt.id, 'Confirmed')}
                              className="px-2.5 py-1 rounded bg-[#2450e6] text-white text-[11px] font-semibold"
                            >
                              Confirm
                            </button>
                          )}
                          {apt.status === 'Confirmed' && (
                            <button
                              type="button"
                              onClick={() => handleUpdateAppointmentStatus(apt.id, 'Completed')}
                              className="px-2.5 py-1 rounded bg-[#16A34A] text-white text-[11px] font-semibold"
                            >
                              Mark Done
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Create New Support Ticket Modal */}
      {isNewModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-[#0F172A]/40 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-4"
          onClick={() => setIsNewModalOpen(false)}
        >
          <div
            className="bg-white rounded-2xl border border-[#E8EBF0] w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden shadow-[0_24px_64px_-16px_rgba(16,24,40,0.18)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-white px-6 py-4 border-b border-[#ECEEF2] flex items-center justify-between gap-4 shrink-0">
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-[#F4F2FF] border border-[#E4DEFF] text-[#6347F5] flex items-center justify-center shrink-0">
                  <Headphones className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-[16px] font-bold text-[#111827] tracking-tight leading-tight">
                    Create Technical Support Ticket
                  </h3>
                  <p className="text-xs text-[#6B7280] mt-0.5">
                    Generates a tracked reference number, SLA timer, and syncs live to the workshop
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsNewModalOpen(false)}
                className="w-9 h-9 rounded-xl border border-[#E5E7EB] bg-white hover:bg-[#F8F9FB] text-[#6B7280] hover:text-[#111827] flex items-center justify-center transition cursor-pointer shrink-0"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateTicket} className="flex flex-col flex-1 overflow-hidden text-xs">
              <div className="p-6 overflow-y-auto flex-1 bg-[#F8F9FB]">
                <div className="bg-white rounded-xl border border-[#E8EBF0] p-4 space-y-4">
                  <div>
                    <label className="block text-xs font-semibold text-[#374151] mb-1.5">Workshop Tenant</label>
                    <select
                      value={newTenantSubdomain}
                      onChange={(e) => setNewTenantSubdomain(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-[#E5E7EB] bg-white text-xs text-[#111827] outline-none focus:border-[#6347F5] focus:ring-2 focus:ring-[#6347F5]/15 transition"
                    >
                      {tenants.map((t) => (
                        <option key={t.id} value={t.subdomain}>
                          {t.companyName} ({t.subdomain}.{APP_ROOT_DOMAIN})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label className="block text-xs font-semibold text-[#374151] mb-1.5">Category</label>
                      <select
                        value={newCategory}
                        onChange={(e) => setNewCategory(e.target.value as SupportCategory)}
                        className="w-full px-3 py-2 rounded-xl border border-[#E5E7EB] bg-white text-xs text-[#111827] outline-none focus:border-[#6347F5] focus:ring-2 focus:ring-[#6347F5]/15 transition"
                      >
                        {SUPPORT_TICKET_CATEGORIES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#374151] mb-1.5">Priority &amp; SLA</label>
                      <select
                        value={newPriority}
                        onChange={(e) => setNewPriority(e.target.value as SupportPriority)}
                        className="w-full px-3 py-2 rounded-xl border border-[#E5E7EB] bg-white text-xs text-[#111827] outline-none focus:border-[#6347F5] focus:ring-2 focus:ring-[#6347F5]/15 transition"
                      >
                        <option value="Critical">Critical (15m SLA)</option>
                        <option value="High">High (1h SLA)</option>
                        <option value="Medium">Medium (4h SLA)</option>
                        <option value="Low">Low (24h SLA)</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#374151] mb-1.5">
                      Subject <span className="text-[#DC2626]">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      value={newSubject}
                      onChange={(e) => setNewSubject(e.target.value)}
                      placeholder="Concise summary of the technical issue..."
                      className="w-full px-3 py-2 rounded-xl border border-[#E5E7EB] bg-white text-xs text-[#111827] outline-none focus:border-[#6347F5] focus:ring-2 focus:ring-[#6347F5]/15 transition"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#374151] mb-1.5">
                      Issue Details <span className="text-[#DC2626]">*</span>
                    </label>
                    <textarea
                      rows={3}
                      required
                      value={newDescription}
                      onChange={(e) => setNewDescription(e.target.value)}
                      placeholder="Include error message, invoice/job card number, or reproduction steps..."
                      className="w-full px-3 py-2 rounded-xl border border-[#E5E7EB] bg-white text-xs text-[#111827] outline-none focus:border-[#6347F5] focus:ring-2 focus:ring-[#6347F5]/15 transition"
                    />
                  </div>

                  <div>
                    <input
                      ref={newTicketFileRef}
                      type="file"
                      multiple
                      accept="image/*,video/*,.pdf,.csv,.json,.txt,.log"
                      onChange={handleAttachNewTicketFiles}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => newTicketFileRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-dashed border-[#D1D5DB] bg-[#F8F9FB] text-[#4B5563] hover:border-[#6347F5] hover:text-[#6347F5] transition cursor-pointer"
                    >
                      <Paperclip className="w-3.5 h-3.5 text-[#6347F5]" />
                      <span>Attach Screenshots / Videos / Logs</span>
                    </button>
                    {newAttachments.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 mt-2">
                        {newAttachments.map((att) => (
                          <span
                            key={att.id}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#F4F2FF] border border-[#E4DEFF] text-[#6347F5] text-[11px] font-medium"
                          >
                            {att.name}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <div className="bg-white border-t border-[#ECEEF2] px-6 py-4 flex items-center justify-end gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setIsNewModalOpen(false)}
                  className="h-9 px-4 rounded-xl border border-[#E5E7EB] bg-white hover:bg-[#F8F9FB] text-[#374151] font-semibold transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="h-9 px-5 rounded-xl bg-[#6347F5] hover:bg-[#5236E0] text-white font-semibold shadow-xs transition cursor-pointer"
                >
                  Create Ticket
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Screenshot Lightbox Preview Modal */}
      {previewImage && (
        <div
          className="fixed inset-0 z-50 bg-[#0F172A]/40 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => setPreviewImage(null)}
        >
          <div
            className="bg-white rounded-2xl border border-[#E8EBF0] max-w-4xl w-full overflow-hidden shadow-[0_24px_64px_-16px_rgba(16,24,40,0.18)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-white px-6 py-4 border-b border-[#ECEEF2] flex items-center justify-between gap-4">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-[#F4F2FF] border border-[#E4DEFF] text-[#6347F5] flex items-center justify-center shrink-0">
                  <ImageIcon className="w-4 h-4" />
                </div>
                <span className="text-sm font-bold text-[#111827] truncate">
                  {previewImage.name}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setPreviewImage(null)}
                className="w-9 h-9 rounded-xl border border-[#E5E7EB] bg-white hover:bg-[#F8F9FB] text-[#6B7280] hover:text-[#111827] flex items-center justify-center transition cursor-pointer shrink-0"
                aria-label="Close preview"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 bg-[#F8F9FB] flex items-center justify-center max-h-[80vh] overflow-auto">
              <img
                src={previewImage.src}
                alt={previewImage.name}
                className="max-w-full max-h-[70vh] rounded-xl border border-[#E8EBF0] bg-white object-contain"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
