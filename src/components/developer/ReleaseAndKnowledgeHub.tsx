import React, { useMemo, useState } from 'react';
import {
  BookOpen,
  CalendarClock,
  Check,
  CheckCircle2,
  Copy,
  FileCode2,
  GitBranch,
  Layers,
  Loader2,
  PlayCircle,
  Plus,
  Rocket,
  Search,
  Sparkles,
  Tag,
  ToggleLeft,
  ToggleRight,
  Wrench,
  X,
} from 'lucide-react';
import {
  ALL_TENANT_MODULES,
  APP_ROOT_DOMAIN,
  DEFAULT_ENABLED_MODULES,
  enforceModuleDependencies,
  TenantModuleKey,
  TenantRecord,
  toggleTenantModuleWithDependencies,
} from '../../services/apiClient';
import {
  FEATURE_FLAG_PRESETS,
  KnowledgeBaseArticle,
  MaintenanceScheduleItem,
  ReleaseVersionRecord,
  TenantRolloutState,
} from '../../services/developerPortalStore';

// ============================================================================
// MODULE 05: RELEASE & UPDATE MANAGEMENT
// ============================================================================

interface ReleaseManagementViewProps {
  tenants: TenantRecord[];
  releases: ReleaseVersionRecord[];
  maintenanceSchedules: MaintenanceScheduleItem[];
  tenantRollouts: Record<string, TenantRolloutState>;
  onUpdateMaintenance: (next: MaintenanceScheduleItem[]) => void;
  onUpdateRollouts: (next: Record<string, TenantRolloutState>) => void;
  onAuditEvent: (action: string, targetId: string, summary: string) => void;
  onNotify: (type: 'success' | 'error', text: string) => void;
}

export const ReleaseManagementView: React.FC<ReleaseManagementViewProps> = ({
  tenants,
  releases,
  maintenanceSchedules,
  tenantRollouts,
  onUpdateMaintenance,
  onUpdateRollouts,
  onAuditEvent,
  onNotify,
}) => {
  const [mntTitle, setMntTitle] = useState('');
  const [mntStart, setMntStart] = useState('2026-12-20T22:00');
  const [mntEnd, setMntEnd] = useState('2026-12-20T22:30');
  const [mntImpact, setMntImpact] = useState<MaintenanceScheduleItem['impact']>('Zero Downtime');
  const [mntScope, setMntScope] = useState('All Nepal Workshops (asia-east1)');

  const stableRelease = releases.find((r) => r.channel === 'Stable') || releases[0];
  const upcomingRelease = releases.find((r) => r.channel === 'Upcoming');

  const getRolloutForTenant = (subdomain: string): TenantRolloutState => {
    return (
      tenantRollouts[subdomain] || {
        subdomain,
        currentVersion: stableRelease?.version || 'v3.8.2',
        channel: 'Stable',
        rolloutStatus: 'Up to Date',
        lastUpdatedAt: new Date().toISOString(),
      }
    );
  };

  const handleUpdateTenantRollout = (
    tenant: TenantRecord,
    patch: Partial<TenantRolloutState>,
    logMsg: string
  ) => {
    const existing = getRolloutForTenant(tenant.subdomain);
    const updated: TenantRolloutState = {
      ...existing,
      ...patch,
      lastUpdatedAt: new Date().toISOString(),
    };
    onUpdateRollouts({
      ...tenantRollouts,
      [tenant.subdomain]: updated,
    });
    onAuditEvent('TENANT_RELEASE_ROLLOUT', tenant.subdomain, logMsg);
    onNotify('success', logMsg);
  };

  const handleAddMaintenance = (e: React.FormEvent) => {
    e.preventDefault();
    if (!mntTitle.trim()) {
      onNotify('error', 'Enter a maintenance window title.');
      return;
    }
    const item: MaintenanceScheduleItem = {
      id: `mnt_${Date.now()}`,
      title: mntTitle.trim(),
      windowStart: `${mntStart}:00+05:45`,
      windowEnd: `${mntEnd}:00+05:45`,
      impact: mntImpact,
      affectedScope: mntScope.trim() || 'All Workshops',
      status: 'Scheduled',
    };
    onUpdateMaintenance([item, ...maintenanceSchedules]);
    setMntTitle('');
    onAuditEvent('MAINTENANCE_SCHEDULED', item.id, `Scheduled maintenance window: ${item.title}`);
    onNotify('success', `Scheduled maintenance window "${item.title}".`);
  };

  return (
    <div className="space-y-5">
      {/* Current System Version Banner */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white rounded-xl border border-[#E2E8F0] p-5">
          <div className="flex items-center justify-between text-xs text-[#64748B]">
            <span className="font-medium">Current Production Release</span>
            <Rocket className="w-4 h-4 text-[#0284C7]" />
          </div>
          <p className="text-2xl font-bold text-[#0F172A] font-mono mt-1">{stableRelease?.version || 'v3.8.2'}</p>
          <p className="text-xs text-[#64748B] mt-1">{stableRelease?.title}</p>
        </div>

        <div className="bg-white rounded-xl border border-[#E2E8F0] p-5">
          <div className="flex items-center justify-between text-xs text-[#64748B]">
            <span className="font-medium">Upcoming Release Candidate</span>
            <GitBranch className="w-4 h-4 text-purple-600" />
          </div>
          <p className="text-2xl font-bold text-[#2450e6] font-mono mt-1">{upcomingRelease?.version || 'v3.9.0-rc1'}</p>
          <p className="text-xs text-[#64748B] mt-1">Target Date: {upcomingRelease?.releaseDate || 'TBD'}</p>
        </div>

        <div className="bg-white rounded-xl border border-[#E2E8F0] p-5">
          <div className="flex items-center justify-between text-xs text-[#64748B]">
            <span className="font-medium">Scheduled Maintenance</span>
            <CalendarClock className="w-4 h-4 text-amber-600" />
          </div>
          <p className="text-2xl font-bold text-[#0F172A] font-mono tabular-nums mt-1">
            {maintenanceSchedules.filter((m) => m.status === 'Scheduled').length}
          </p>
          <p className="text-xs text-[#64748B] mt-1">Planned Nepal off-peak NPT windows</p>
        </div>
      </div>

      {/* Workshop-Specific Rollout Status */}
      <div className="bg-white rounded-xl border border-[#E2E8F0] overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E2E8F0] flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-[#0F172A]">Workshop-Specific Rollout Status</h3>
            <p className="text-xs text-[#64748B]">
              Control release channel (Stable, Canary, LTS), promote versions, or pin mission-critical workshops
            </p>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#F8FAFC] text-[#64748B] border-b border-[#E2E8F0]">
              <tr>
                <th className="px-4 py-3 font-semibold">Workshop Tenant</th>
                <th className="px-4 py-3 font-semibold">Running Version</th>
                <th className="px-4 py-3 font-semibold">Release Channel</th>
                <th className="px-4 py-3 font-semibold">Rollout Status</th>
                <th className="px-4 py-3 font-semibold text-right">Rollout Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0]">
              {tenants.map((tenant) => {
                const state = getRolloutForTenant(tenant.subdomain);
                return (
                  <tr key={tenant.id} className="hover:bg-[#F8FAFC]">
                    <td className="px-4 py-3">
                      <p className="font-semibold text-[#0F172A]">{tenant.companyName}</p>
                      <p className="text-[11px] font-mono text-[#64748B]">
                        {tenant.subdomain}.{APP_ROOT_DOMAIN}
                      </p>
                    </td>
                    <td className="px-4 py-3 font-mono font-bold text-[#2450e6]">{state.currentVersion}</td>
                    <td className="px-4 py-3">
                      <select
                        value={state.channel}
                        onChange={(e) =>
                          handleUpdateTenantRollout(
                            tenant,
                            { channel: e.target.value as TenantRolloutState['channel'] },
                            `Switched ${tenant.companyName} to ${e.target.value} release channel.`
                          )
                        }
                        className="px-2.5 py-1 rounded border border-[#CBD5E1] bg-white text-xs font-medium"
                      >
                        <option value="Stable">Stable</option>
                        <option value="Canary">Canary</option>
                        <option value="LTS">LTS</option>
                      </select>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`text-[11px] font-semibold px-2 py-0.5 rounded border ${
                          state.rolloutStatus === 'Up to Date'
                            ? 'bg-emerald-50 text-[#16A34A] border-emerald-200'
                            : state.rolloutStatus === 'Pinned'
                              ? 'bg-slate-100 text-[#475569] border-slate-200'
                              : 'bg-amber-50 text-amber-800 border-amber-200'
                        }`}
                      >
                        {state.rolloutStatus}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap space-x-2">
                      {state.currentVersion !== (stableRelease?.version || 'v3.8.2') && (
                        <button
                          type="button"
                          onClick={() =>
                            handleUpdateTenantRollout(
                              tenant,
                              {
                                currentVersion: stableRelease?.version || 'v3.8.2',
                                rolloutStatus: 'Up to Date',
                              },
                              `Rolled out ${stableRelease?.version || 'v3.8.2'} to ${tenant.companyName}.`
                            )
                          }
                          className="px-2.5 py-1 rounded bg-[#2450e6] text-white text-[11px] font-semibold cursor-pointer"
                        >
                          Deploy {stableRelease?.version || 'v3.8.2'}
                        </button>
                      )}
                      {upcomingRelease && state.currentVersion !== upcomingRelease.version && (
                        <button
                          type="button"
                          onClick={() =>
                            handleUpdateTenantRollout(
                              tenant,
                              {
                                currentVersion: upcomingRelease.version,
                                channel: 'Canary',
                                rolloutStatus: 'Up to Date',
                              },
                              `Enrolled ${tenant.companyName} into Canary ${upcomingRelease.version}.`
                            )
                          }
                          className="px-2.5 py-1 rounded border border-purple-200 bg-purple-50 text-purple-700 text-[11px] font-semibold cursor-pointer"
                        >
                          Promote {upcomingRelease.version}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          handleUpdateTenantRollout(
                            tenant,
                            {
                              rolloutStatus: state.rolloutStatus === 'Pinned' ? 'Up to Date' : 'Pinned',
                            },
                            state.rolloutStatus === 'Pinned'
                              ? `Unpinned version lock for ${tenant.companyName}.`
                              : `Pinned ${tenant.companyName} to ${state.currentVersion}.`
                          )
                        }
                        className="px-2.5 py-1 rounded border border-[#CBD5E1] text-[11px] font-semibold text-[#475569] cursor-pointer"
                      >
                        {state.rolloutStatus === 'Pinned' ? 'Unpin' : 'Pin Version'}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Release Notes + Maintenance Schedules */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        <div className="xl:col-span-7 space-y-4">
          {releases.map((rel) => (
            <div key={rel.id} className="bg-white rounded-xl border border-[#E2E8F0] p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-sm font-bold text-[#2450e6]">{rel.version}</span>
                  <span
                    className={`text-[10px] font-semibold px-2 py-0.5 rounded border ${
                      rel.channel === 'Stable'
                        ? 'bg-emerald-50 text-[#16A34A] border-emerald-200'
                        : rel.channel === 'Upcoming'
                          ? 'bg-purple-50 text-purple-700 border-purple-200'
                          : 'bg-sky-50 text-[#0284C7] border-sky-200'
                    }`}
                  >
                    {rel.channel}
                  </span>
                </div>
                <span className="text-[11px] font-mono text-[#64748B]">
                  {rel.releaseDate} · Schema &gt;= v{rel.minSchemaVersion}
                </span>
              </div>

              <div>
                <h4 className="text-sm font-bold text-[#0F172A]">{rel.title}</h4>
                <p className="text-xs text-[#475569] mt-1 leading-relaxed">{rel.summary}</p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-[#E2E8F0] text-xs">
                <div>
                  <p className="font-semibold text-[#0F172A] mb-1.5 flex items-center gap-1">
                    <Sparkles className="w-3.5 h-3.5 text-[#0284C7]" />
                    Feature Announcements
                  </p>
                  <ul className="space-y-1 text-[#475569] list-disc pl-4">
                    {rel.features.map((f, i) => (
                      <li key={i}>{f}</li>
                    ))}
                  </ul>
                </div>
                <div>
                  <p className="font-semibold text-[#0F172A] mb-1.5 flex items-center gap-1">
                    <Wrench className="w-3.5 h-3.5 text-[#16A34A]" />
                    Bug Fixes & Compatibility
                  </p>
                  <ul className="space-y-1 text-[#475569] list-disc pl-4">
                    {rel.bugFixes.map((b, i) => (
                      <li key={i}>{b}</li>
                    ))}
                  </ul>
                  <p className="text-[11px] text-[#64748B] mt-2">{rel.compatibilityNotes}</p>
                </div>
              </div>
            </div>
          ))}
        </div>

        <div className="xl:col-span-5 space-y-4">
          <form onSubmit={handleAddMaintenance} className="bg-white rounded-xl border border-[#E2E8F0] p-5 space-y-3">
            <h4 className="text-sm font-bold text-[#0F172A]">Schedule Maintenance Window</h4>
            <input
              type="text"
              value={mntTitle}
              onChange={(e) => setMntTitle(e.target.value)}
              placeholder="e.g. Firestore Index Rebalance & IRD Cert Refresh"
              className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1] text-xs"
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-semibold text-[#475569] mb-1">Start (NPT)</label>
                <input
                  type="datetime-local"
                  value={mntStart}
                  onChange={(e) => setMntStart(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-[#CBD5E1] text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#475569] mb-1">End (NPT)</label>
                <input
                  type="datetime-local"
                  value={mntEnd}
                  onChange={(e) => setMntEnd(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-[#CBD5E1] text-xs font-mono"
                />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <select
                value={mntImpact}
                onChange={(e) => setMntImpact(e.target.value as MaintenanceScheduleItem['impact'])}
                className="px-2.5 py-1.5 rounded-lg border border-[#CBD5E1] bg-white text-xs"
              >
                <option value="Zero Downtime">Zero Downtime</option>
                <option value="Read-Only Window">Read-Only Window</option>
                <option value="Brief Restart (2 min)">Brief Restart (2 min)</option>
              </select>
              <input
                type="text"
                value={mntScope}
                onChange={(e) => setMntScope(e.target.value)}
                placeholder="Affected scope"
                className="px-2.5 py-1.5 rounded-lg border border-[#CBD5E1] text-xs"
              />
            </div>
            <button
              type="submit"
              className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-[#2450e6] hover:bg-[#1d42c4] text-white text-xs font-semibold cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5 text-[#0EA5E9]" />
              <span>Add Maintenance Window</span>
            </button>
          </form>

          <div className="bg-white rounded-xl border border-[#E2E8F0] divide-y divide-[#E2E8F0]">
            <div className="px-5 py-3.5">
              <h4 className="text-sm font-bold text-[#0F172A]">Planned & Recent Windows</h4>
            </div>
            {maintenanceSchedules.map((mnt) => (
              <div key={mnt.id} className="p-4 space-y-1.5 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <p className="font-bold text-[#0F172A]">{mnt.title}</p>
                  <span
                    className={`text-[10px] font-semibold px-2 py-0.5 rounded border whitespace-nowrap ${
                      mnt.status === 'Completed'
                        ? 'bg-emerald-50 text-[#16A34A] border-emerald-200'
                        : mnt.status === 'Cancelled'
                          ? 'bg-slate-100 text-[#64748B] border-slate-200'
                          : 'bg-sky-50 text-[#0284C7] border-sky-200'
                    }`}
                  >
                    {mnt.status}
                  </span>
                </div>
                <p className="text-[11px] font-mono text-[#64748B]">
                  {mnt.windowStart.replace('T', ' ').slice(0, 16)} → {mnt.windowEnd.slice(11, 16)} NPT
                </p>
                <p className="text-[11px] text-[#475569]">
                  Impact: <strong>{mnt.impact}</strong> · {mnt.affectedScope}
                </p>
                {mnt.status === 'Scheduled' && (
                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateMaintenance(
                          maintenanceSchedules.map((m) => (m.id === mnt.id ? { ...m, status: 'Completed' } : m))
                        )
                      }
                      className="text-[11px] font-semibold text-[#16A34A] hover:underline cursor-pointer"
                    >
                      Mark Completed
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateMaintenance(
                          maintenanceSchedules.map((m) => (m.id === mnt.id ? { ...m, status: 'Cancelled' } : m))
                        )
                      }
                      className="text-[11px] font-semibold text-[#DC2626] hover:underline cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// MODULE 06: KNOWLEDGE BASE & DOCUMENTATION
// ============================================================================

interface KnowledgeBaseViewProps {
  articles: KnowledgeBaseArticle[];
  onUpdateArticles: (next: KnowledgeBaseArticle[]) => void;
  onNotify: (type: 'success' | 'error', text: string) => void;
}

const KB_CATEGORIES: Array<'All' | KnowledgeBaseArticle['category']> = [
  'All',
  'Developer Guides',
  'API Documentation',
  'Database Schema',
  'Integration Guides',
  'Common Errors',
  'Workshop Configuration',
  'Video Tutorials',
  'FAQ',
];

export const KnowledgeBaseView: React.FC<KnowledgeBaseViewProps> = ({
  articles,
  onUpdateArticles,
  onNotify,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<'All' | KnowledgeBaseArticle['category']>('All');
  const [activeArticleId, setActiveArticleId] = useState<string>(articles[0]?.id || '');
  const [copiedSnippet, setCopiedSnippet] = useState(false);
  const [isAddOpen, setIsAddOpen] = useState(false);

  const [draftTitle, setDraftTitle] = useState('');
  const [draftCategory, setDraftCategory] = useState<KnowledgeBaseArticle['category']>('Developer Guides');
  const [draftSummary, setDraftSummary] = useState('');
  const [draftBody, setDraftBody] = useState('');
  const [draftCode, setDraftCode] = useState('');
  const [draftTags, setDraftTags] = useState('');

  const filteredArticles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return articles.filter((a) => {
      if (selectedCategory !== 'All' && a.category !== selectedCategory) return false;
      if (!q) return true;
      return (
        a.title.toLowerCase().includes(q) ||
        a.summary.toLowerCase().includes(q) ||
        a.body.toLowerCase().includes(q) ||
        a.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [articles, searchQuery, selectedCategory]);

  const activeArticle =
    articles.find((a) => a.id === activeArticleId) || filteredArticles[0] || null;

  const handleCopyCode = async (code: string) => {
    try {
      await navigator.clipboard?.writeText(code);
    } catch {
      // ignore
    }
    setCopiedSnippet(true);
    window.setTimeout(() => setCopiedSnippet(false), 2000);
  };

  const handleAddArticle = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draftTitle.trim() || !draftBody.trim()) {
      onNotify('error', 'Provide both an article title and documentation content.');
      return;
    }
    const created: KnowledgeBaseArticle = {
      id: `kb_${Date.now()}`,
      title: draftTitle.trim(),
      category: draftCategory,
      summary: draftSummary.trim() || draftBody.trim().slice(0, 140),
      readMinutes: Math.max(2, Math.ceil(draftBody.trim().split(/\s+/).length / 120)),
      updatedAt: new Date().toISOString().slice(0, 10),
      tags: draftTags
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean),
      body: draftBody.trim(),
      codeSnippet: draftCode.trim() || undefined,
    };
    onUpdateArticles([created, ...articles]);
    setActiveArticleId(created.id);
    setIsAddOpen(false);
    setDraftTitle('');
    setDraftSummary('');
    setDraftBody('');
    setDraftCode('');
    setDraftTags('');
    onNotify('success', `Published "${created.title}" to the Knowledge Base.`);
  };

  return (
    <div className="space-y-5">
      {/* Search & Category Filter Bar */}
      <div className="bg-white rounded-xl border border-[#E2E8F0] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[240px]">
            <Search className="w-4 h-4 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search developer guides, API docs, schema, error codes, or FAQs..."
              className="w-full pl-9 pr-3 py-2 rounded-lg border border-[#CBD5E1] text-xs focus:outline-none focus:ring-2 focus:ring-[#2450e6]/30"
            />
          </div>
          <button
            type="button"
            onClick={() => setIsAddOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#2450e6] hover:bg-[#1d42c4] text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5 text-[#0EA5E9]" />
            <span>Add Documentation</span>
          </button>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {KB_CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setSelectedCategory(cat)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                selectedCategory === cat
                  ? 'bg-[#2450e6] text-white'
                  : 'bg-[#F8FAFC] text-[#475569] border border-[#E2E8F0] hover:bg-[#F1F5F9]'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      {/* Article List + Reader */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        <div className="xl:col-span-5 bg-white rounded-xl border border-[#E2E8F0] divide-y divide-[#E2E8F0] max-h-[620px] overflow-y-auto">
          {filteredArticles.length === 0 ? (
            <div className="p-8 text-center text-xs text-[#64748B]">
              No documentation articles match "{searchQuery}".
            </div>
          ) : (
            filteredArticles.map((article) => {
              const active = activeArticle?.id === article.id;
              return (
                <button
                  key={article.id}
                  type="button"
                  onClick={() => setActiveArticleId(article.id)}
                  className={`w-full text-left p-4 transition cursor-pointer ${
                    active ? 'bg-sky-50/70' : 'hover:bg-[#F8FAFC]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-[11px] mb-1">
                    <span className="font-semibold text-[#0284C7]">{article.category}</span>
                    <span className="font-mono text-[#64748B]">
                      {article.videoDuration ? `Video ${article.videoDuration}` : `${article.readMinutes} min read`}
                    </span>
                  </div>
                  <h4 className="text-xs font-bold text-[#0F172A] leading-snug">{article.title}</h4>
                  <p className="text-[11px] text-[#64748B] mt-1 line-clamp-2">{article.summary}</p>
                </button>
              );
            })
          )}
        </div>

        <div className="xl:col-span-7 bg-white rounded-xl border border-[#E2E8F0] p-6 space-y-4">
          {!activeArticle ? (
            <div className="p-8 text-center text-xs text-[#64748B]">Select an article to read.</div>
          ) : (
            <>
              <div className="space-y-1.5 border-b border-[#E2E8F0] pb-4">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-[#0284C7] flex items-center gap-1.5">
                    <BookOpen className="w-3.5 h-3.5" />
                    {activeArticle.category}
                  </span>
                  <span className="font-mono text-[11px] text-[#64748B]">
                    Updated {activeArticle.updatedAt} · {activeArticle.readMinutes} min
                  </span>
                </div>
                <h3 className="text-lg font-bold text-[#0F172A]">{activeArticle.title}</h3>
                <p className="text-xs text-[#475569]">{activeArticle.summary}</p>
              </div>

              {activeArticle.videoChapters && activeArticle.videoChapters.length > 0 && (
                <div className="p-4 rounded-xl bg-[#2450e6] text-white space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold flex items-center gap-2">
                      <PlayCircle className="w-4 h-4 text-[#0EA5E9]" />
                      Guided Video Walkthrough ({activeArticle.videoDuration})
                    </span>
                    <span className="text-[11px] font-mono text-sky-200">
                      {activeArticle.videoChapters.length} chapters
                    </span>
                  </div>
                  <div className="space-y-1.5">
                    {activeArticle.videoChapters.map((ch) => (
                      <div
                        key={ch.time}
                        className="flex items-center gap-3 px-3 py-2 rounded-lg bg-white/10 text-xs"
                      >
                        <span className="font-mono text-[#0EA5E9] font-semibold">{ch.time}</span>
                        <span>{ch.title}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="text-xs text-[#0F172A] leading-relaxed whitespace-pre-wrap">
                {activeArticle.body}
              </div>

              {activeArticle.codeSnippet && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[#475569] flex items-center gap-1.5">
                      <FileCode2 className="w-3.5 h-3.5 text-[#0284C7]" />
                      Reference Snippet
                    </span>
                    <button
                      type="button"
                      onClick={() => handleCopyCode(activeArticle.codeSnippet!)}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0284C7] hover:underline cursor-pointer"
                    >
                      {copiedSnippet ? <Check className="w-3 h-3 text-[#16A34A]" /> : <Copy className="w-3 h-3" />}
                      <span>{copiedSnippet ? 'Copied' : 'Copy Code'}</span>
                    </button>
                  </div>
                  <pre className="p-4 rounded-xl bg-[#0F172A] text-sky-200 font-mono text-[11px] overflow-x-auto">
                    {activeArticle.codeSnippet}
                  </pre>
                </div>
              )}

              {activeArticle.tags.length > 0 && (
                <div className="pt-3 border-t border-[#E2E8F0] flex flex-wrap items-center gap-2 text-[11px] text-[#64748B]">
                  <Tag className="w-3.5 h-3.5" />
                  <span className="font-mono">{activeArticle.tags.join(' · ')}</span>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* Add KB Article Modal */}
      {isAddOpen && (
        <div
          className="fixed inset-0 z-50 bg-[#0F172A]/40 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => setIsAddOpen(false)}
        >
          <div
            className="bg-white rounded-2xl border border-[#E8EBF0] w-full max-w-2xl overflow-hidden shadow-[0_24px_64px_-16px_rgba(16,24,40,0.18)] flex flex-col max-h-[90vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-white px-6 py-4 border-b border-[#ECEEF2] flex items-center justify-between gap-4 shrink-0">
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-[#F4F2FF] border border-[#E4DEFF] text-[#6347F5] flex items-center justify-center shrink-0">
                  <BookOpen className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-[16px] font-bold text-[#111827] tracking-tight leading-tight">
                    Publish Knowledge Base Article
                  </h3>
                  <p className="text-xs text-[#6B7280] mt-0.5">
                    Add technical runbooks, schema rules, or release guides for platform teams
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsAddOpen(false)}
                className="w-9 h-9 rounded-xl border border-[#E5E7EB] bg-white hover:bg-[#F8F9FB] text-[#6B7280] hover:text-[#111827] flex items-center justify-center transition cursor-pointer shrink-0"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleAddArticle} className="flex flex-col flex-1 overflow-hidden">
              <div className="p-6 overflow-y-auto flex-1 bg-[#F8F9FB]">
                <div className="bg-white rounded-xl border border-[#E8EBF0] p-4 space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label className="block text-xs font-semibold text-[#374151] mb-1.5">Category</label>
                      <select
                        value={draftCategory}
                        onChange={(e) => setDraftCategory(e.target.value as KnowledgeBaseArticle['category'])}
                        className="w-full px-3 py-2 rounded-xl border border-[#E5E7EB] bg-white text-xs text-[#111827] outline-none focus:border-[#6347F5] focus:ring-2 focus:ring-[#6347F5]/15 transition"
                      >
                        {KB_CATEGORIES.filter((c) => c !== 'All').map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#374151] mb-1.5">Tags (comma-separated)</label>
                      <input
                        type="text"
                        value={draftTags}
                        onChange={(e) => setDraftTags(e.target.value)}
                        placeholder="ird, billing, migration"
                        className="w-full px-3 py-2 rounded-xl border border-[#E5E7EB] bg-white text-xs text-[#111827] outline-none focus:border-[#6347F5] focus:ring-2 focus:ring-[#6347F5]/15 transition"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#374151] mb-1.5">
                      Article Title <span className="text-[#DC2626]">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      value={draftTitle}
                      onChange={(e) => setDraftTitle(e.target.value)}
                      placeholder="e.g. Configuring Multi-Branch Spare Part Requisitions"
                      className="w-full px-3 py-2 rounded-xl border border-[#E5E7EB] bg-white text-xs text-[#111827] outline-none focus:border-[#6347F5] focus:ring-2 focus:ring-[#6347F5]/15 transition"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#374151] mb-1.5">Short Summary</label>
                    <input
                      type="text"
                      value={draftSummary}
                      onChange={(e) => setDraftSummary(e.target.value)}
                      placeholder="1-sentence overview shown in search results"
                      className="w-full px-3 py-2 rounded-xl border border-[#E5E7EB] bg-white text-xs text-[#111827] outline-none focus:border-[#6347F5] focus:ring-2 focus:ring-[#6347F5]/15 transition"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#374151] mb-1.5">
                      Documentation Body <span className="text-[#DC2626]">*</span>
                    </label>
                    <textarea
                      rows={4}
                      required
                      value={draftBody}
                      onChange={(e) => setDraftBody(e.target.value)}
                      placeholder="Write clear steps, schema rules, or troubleshooting guidance..."
                      className="w-full px-3 py-2 rounded-xl border border-[#E5E7EB] bg-white text-xs text-[#111827] outline-none focus:border-[#6347F5] focus:ring-2 focus:ring-[#6347F5]/15 transition"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#374151] mb-1.5">
                      Code / Schema Snippet (Optional)
                    </label>
                    <textarea
                      rows={2}
                      value={draftCode}
                      onChange={(e) => setDraftCode(e.target.value)}
                      placeholder="Optional curl, SQL, or TypeScript snippet"
                      className="w-full px-3 py-2 rounded-xl border border-[#E5E7EB] bg-white font-mono text-xs text-[#111827] outline-none focus:border-[#6347F5] focus:ring-2 focus:ring-[#6347F5]/15 transition"
                    />
                  </div>
                </div>
              </div>
              <div className="bg-white border-t border-[#ECEEF2] px-6 py-4 flex items-center justify-end gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setIsAddOpen(false)}
                  className="h-9 px-4 rounded-xl border border-[#E5E7EB] bg-white hover:bg-[#F8F9FB] text-xs font-semibold text-[#374151] transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="h-9 px-5 rounded-xl bg-[#6347F5] hover:bg-[#5236E0] text-white text-xs font-semibold shadow-xs transition cursor-pointer"
                >
                  Publish Article
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

// ============================================================================
// MODULE 07: FEATURE FLAG MANAGEMENT
// ============================================================================

interface FeatureFlagManagerViewProps {
  tenants: TenantRecord[];
  onSaveTenantModules: (tenant: TenantRecord, nextModules: TenantModuleKey[]) => Promise<void>;
}

export const FeatureFlagManagerView: React.FC<FeatureFlagManagerViewProps> = ({
  tenants,
  onSaveTenantModules,
}) => {
  const [savingTenantId, setSavingTenantId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  const filteredTenants = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return tenants;
    return tenants.filter(
      (t) =>
        t.companyName.toLowerCase().includes(q) ||
        t.subdomain.toLowerCase().includes(q) ||
        (t.city || '').toLowerCase().includes(q)
    );
  }, [tenants, searchQuery]);

  const handleToggleModule = async (tenant: TenantRecord, modKey: TenantModuleKey) => {
    const current =
      tenant.enabledModules && tenant.enabledModules.length > 0
        ? [...tenant.enabledModules]
        : [...DEFAULT_ENABLED_MODULES];
    const next = toggleTenantModuleWithDependencies(current, modKey);
    if (
      next.length === current.length &&
      next.every((m, i) => m === current[i])
    ) {
      return;
    }

    setSavingTenantId(tenant.id);
    try {
      await onSaveTenantModules(tenant, next);
    } finally {
      setSavingTenantId(null);
    }
  };

  const handleApplyPreset = async (tenant: TenantRecord, modules: TenantModuleKey[]) => {
    setSavingTenantId(tenant.id);
    try {
      await onSaveTenantModules(tenant, enforceModuleDependencies(modules));
    } finally {
      setSavingTenantId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Preset Reference Strip */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        {FEATURE_FLAG_PRESETS.map((preset) => (
          <div key={preset.id} className="bg-white rounded-xl border border-[#E2E8F0] p-4 space-y-1.5">
            <div className="flex items-center gap-1.5 text-xs font-bold text-[#0F172A]">
              <Layers className="w-3.5 h-3.5 text-[#0284C7]" />
              <span>{preset.name}</span>
            </div>
            <p className="text-[11px] text-[#64748B] leading-relaxed">{preset.description}</p>
            <p className="text-[10px] font-mono text-[#2450e6] pt-1">
              {preset.modules.length} modules enabled
            </p>
          </div>
        ))}
      </div>

      {/* Filter Bar */}
      <div className="bg-white rounded-xl border border-[#E2E8F0] p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-[#0F172A]">Per-Tenant Module & Feature Flag Matrix</h3>
          <p className="text-xs text-[#64748B]">
            Toggle individual ERP modules live per workshop or apply a bundle preset in one click. Changes sync immediately to Firestore.
          </p>
        </div>
        <div className="relative min-w-[220px]">
          <Search className="w-3.5 h-3.5 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter workshop tenant..."
            className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-[#CBD5E1] text-xs"
          />
        </div>
      </div>

      {/* Per-Tenant Feature Flag Cards */}
      <div className="space-y-4">
        {filteredTenants.map((tenant) => {
          const activeModules =
            tenant.enabledModules && tenant.enabledModules.length > 0
              ? tenant.enabledModules
              : DEFAULT_ENABLED_MODULES;
          const isSaving = savingTenantId === tenant.id;

          return (
            <div key={tenant.id} className="bg-white rounded-xl border border-[#E2E8F0] p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#E2E8F0]">
                <div>
                  <div className="flex items-center gap-2">
                    <h4 className="text-sm font-bold text-[#0F172A]">{tenant.companyName}</h4>
                    <span className="text-[11px] font-mono text-[#64748B]">
                      {tenant.subdomain}.{APP_ROOT_DOMAIN}
                    </span>
                    {isSaving && (
                      <span className="inline-flex items-center gap-1 text-[11px] text-[#0284C7] font-semibold">
                        <Loader2 className="w-3 h-3 animate-spin" />
                        Syncing...
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-[#64748B] mt-0.5 font-mono tabular-nums">
                    {activeModules.length} of {ALL_TENANT_MODULES.length} ERP modules active ·{' '}
                    <span className={activeModules.includes('billing') ? 'text-[#0284C7] font-semibold' : 'text-[#B45309] font-semibold'}>
                      {activeModules.includes('billing')
                        ? 'CBMS / IRD Tax + GL Mode'
                        : 'Non-IRD Sales & Billing Mode'}
                    </span>
                  </p>
                </div>

                {/* Quick Presets */}
                <div className="flex flex-wrap items-center gap-1.5">
                  {FEATURE_FLAG_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      disabled={isSaving}
                      onClick={() => handleApplyPreset(tenant, preset.modules)}
                      className="px-2.5 py-1 rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] hover:bg-sky-50 hover:border-[#0EA5E9] text-[11px] font-semibold text-[#0F172A] transition cursor-pointer whitespace-nowrap disabled:opacity-50"
                    >
                      {preset.name}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {ALL_TENANT_MODULES.map((mod) => {
                  const enabled = activeModules.includes(mod.key);
                  const isMandatory = Boolean(mod.isMandatory);
                  const isAutoLockedGl =
                    mod.key === 'accounting' && activeModules.includes('billing');
                  const isLocked = isMandatory || isAutoLockedGl;
                  return (
                    <button
                      key={mod.key}
                      type="button"
                      disabled={isSaving || isLocked}
                      onClick={() => handleToggleModule(tenant, mod.key)}
                      title={
                        isMandatory
                          ? 'Job Cards & Bays is mandatory by default'
                          : isAutoLockedGl
                          ? 'GL & VAT Ledger is auto-enabled while Invoicing & IRD Tax is active'
                          : undefined
                      }
                      className={`text-left p-3 rounded-lg border transition flex items-start justify-between gap-2 disabled:opacity-75 ${
                        isLocked ? 'cursor-default' : 'cursor-pointer'
                      } ${
                        enabled
                          ? 'bg-sky-50/60 border-[#0EA5E9]'
                          : 'bg-[#F8FAFC] border-[#E2E8F0] hover:bg-white'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <p className="text-xs font-bold text-[#0F172A] truncate">{mod.label}</p>
                          {isMandatory && (
                            <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-[#2450e6] text-white">
                              Default
                            </span>
                          )}
                          {isAutoLockedGl && (
                            <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-sky-100 text-[#0369A1]">
                              IRD Linked
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-[#64748B] mt-0.5 line-clamp-2">{mod.description}</p>
                      </div>
                      {enabled ? (
                        <ToggleRight className="w-5 h-5 text-[#0284C7] shrink-0" />
                      ) : (
                        <ToggleLeft className="w-5 h-5 text-[#94A3B8] shrink-0" />
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center justify-end text-[11px] text-[#16A34A] gap-1">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Workspace navigation updates automatically for {tenant.companyName} users</span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
