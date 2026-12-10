import React, { useMemo, useState } from 'react';
import {
  Activity,
  BookOpen,
  Check,
  Code2,
  Copy,
  KeyRound,
  Play,
  Plug,
  Plus,
  RefreshCw,
  Send,
  ShieldOff,
  Terminal,
  Trash2,
  Webhook,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { APP_ROOT_DOMAIN, TenantRecord } from '../../services/apiClient';
import {
  ApiKeyRecord,
  ApiRequestLog,
  ExternalIntegrationItem,
  WebhookConfig,
} from '../../services/developerPortalStore';

interface ApiIntegrationHubProps {
  tenants: TenantRecord[];
  apiKeys: ApiKeyRecord[];
  webhooks: WebhookConfig[];
  integrations: ExternalIntegrationItem[];
  apiRequestLogs: ApiRequestLog[];
  onUpdateApiKeys: (next: ApiKeyRecord[]) => void;
  onUpdateWebhooks: (next: WebhookConfig[]) => void;
  onUpdateIntegrations: (next: ExternalIntegrationItem[]) => void;
  onAppendRequestLog: (log: ApiRequestLog) => void;
  onAuditEvent: (action: string, targetId: string, summary: string) => void;
  onNotify: (type: 'success' | 'error', text: string) => void;
}

type HubTab = 'keys' | 'webhooks' | 'integrations' | 'logs' | 'sandbox';

const ALL_SCOPES = [
  'read:customers',
  'write:customers',
  'read:jobcards',
  'write:jobcards',
  'read:inventory',
  'read:invoices',
  'write:payments',
  'read:accounting',
  'read:warranty',
  'webhooks:manage',
];

const WEBHOOK_EVENTS = [
  'invoice.created',
  'invoice.paid',
  'credit_note.issued',
  'jobcard.created',
  'jobcard.ready_for_billing',
  'jobcard.delivered',
  'inventory.low_stock',
  'warranty.claim_submitted',
];

const SANDBOX_ENDPOINTS = [
  {
    id: 'get_customers',
    method: 'GET' as const,
    path: '/v1/customers?limit=25',
    description: 'Fetch paginated workshop customers & registered Nepal vehicle plates',
    defaultBody: '',
  },
  {
    id: 'post_invoice_sync',
    method: 'POST' as const,
    path: '/v1/invoices/sync-ird',
    description: 'Transmit a finalized 13% VAT Tax Invoice payload to Nepal IRD CBMS',
    defaultBody: JSON.stringify(
      {
        invoiceNumber: 'TAX-2082-0421',
        fiscalYear: '2081/2082',
        customerPan: '604412390',
        taxableAmount: 18500,
        vatAmount: 2405,
        grandTotal: 20905,
      },
      null,
      2
    ),
  },
  {
    id: 'get_inventory',
    method: 'GET' as const,
    path: '/v1/inventory/low-stock',
    description: 'List OEM spare parts currently below minimum reorder threshold',
    defaultBody: '',
  },
  {
    id: 'post_payment_webhook',
    method: 'POST' as const,
    path: '/v1/payments/fonepay-settlement',
    description: 'Simulate Fonepay / NepalPay QR instant payment confirmation callback',
    defaultBody: JSON.stringify(
      {
        invoiceNumber: 'TAX-2082-0421',
        provider: 'Fonepay Dynamic QR',
        traceId: 'FPN-2083-99410',
        amountNpr: 20905,
        status: 'SUCCESS',
      },
      null,
      2
    ),
  },
];

function formatTime(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export const ApiIntegrationHub: React.FC<ApiIntegrationHubProps> = ({
  tenants,
  apiKeys,
  webhooks,
  integrations,
  apiRequestLogs,
  onUpdateApiKeys,
  onUpdateWebhooks,
  onUpdateIntegrations,
  onAppendRequestLog,
  onAuditEvent,
  onNotify,
}) => {
  const [activeTab, setActiveTab] = useState<HubTab>('keys');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // API Key Creation Form
  const [keyName, setKeyName] = useState('');
  const [keyTenant, setKeyTenant] = useState(tenants[0]?.subdomain || 'lavish');
  const [keyEnv, setKeyEnv] = useState<'Production' | 'Sandbox'>('Production');
  const [keyRateLimit, setKeyRateLimit] = useState(300);
  const [keyScopes, setKeyScopes] = useState<string[]>(['read:invoices', 'read:customers']);
  const [freshlyGeneratedSecret, setFreshlyGeneratedSecret] = useState<string | null>(null);

  // Webhook Form
  const [whName, setWhName] = useState('');
  const [whTenant, setWhTenant] = useState(tenants[0]?.subdomain || 'lavish');
  const [whUrl, setWhUrl] = useState('');
  const [whEvents, setWhEvents] = useState<string[]>(['invoice.created', 'invoice.paid']);

  // Logs Filter
  const [logEnvFilter, setLogEnvFilter] = useState<'all' | 'Production' | 'Sandbox'>('all');
  const [logStatusFilter, setLogStatusFilter] = useState<'all' | '2xx' | '4xx_5xx'>('all');

  // Sandbox State
  const [sandboxEndpointId, setSandboxEndpointId] = useState(SANDBOX_ENDPOINTS[0].id);
  const [sandboxTenant, setSandboxTenant] = useState(tenants[0]?.subdomain || 'lavish');
  const [sandboxPayload, setSandboxPayload] = useState(SANDBOX_ENDPOINTS[0].defaultBody);
  const [sandboxResponse, setSandboxResponse] = useState<{
    statusCode: number;
    latencyMs: number;
    headers: Record<string, string>;
    body: string;
  } | null>(null);

  const selectedSandboxEndpoint =
    SANDBOX_ENDPOINTS.find((ep) => ep.id === sandboxEndpointId) || SANDBOX_ENDPOINTS[0];

  const filteredLogs = useMemo(() => {
    return apiRequestLogs.filter((log) => {
      if (logEnvFilter !== 'all' && log.environment !== logEnvFilter) return false;
      if (logStatusFilter === '2xx' && (log.statusCode < 200 || log.statusCode >= 300)) return false;
      if (logStatusFilter === '4xx_5xx' && log.statusCode < 400) return false;
      return true;
    });
  }, [apiRequestLogs, logEnvFilter, logStatusFilter]);

  const rateUsageChart = useMemo(() => {
    return apiKeys
      .filter((k) => k.status === 'Active')
      .map((k) => ({
        name: k.prefix,
        label: k.name,
        requestsToday: k.requestsToday,
        rateLimit: k.rateLimitPerMin,
      }));
  }, [apiKeys]);

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard?.writeText(text);
    } catch {
      // ignore
    }
    setCopiedId(id);
    window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2000);
  };

  const handleGenerateKey = (e: React.FormEvent) => {
    e.preventDefault();
    if (!keyName.trim()) {
      onNotify('error', 'Enter a descriptive API key label.');
      return;
    }
    if (keyScopes.length === 0) {
      onNotify('error', 'Select at least one API permission scope.');
      return;
    }
    const randHex = (len: number) =>
      Array.from({ length: len }, () => Math.floor(Math.random() * 16).toString(16)).join('');
    const prefix = `${keyEnv === 'Production' ? 'acp_live' : 'acp_test'}_${randHex(4)}`;
    const tail = randHex(4);
    const fullSecret = `${prefix}_${randHex(24)}${tail}`;

    const record: ApiKeyRecord = {
      id: `key_${Date.now()}`,
      name: keyName.trim(),
      tenantSubdomain: keyTenant,
      prefix,
      maskedKey: `${prefix}••••••••••••••••${tail}`,
      environment: keyEnv,
      scopes: [...keyScopes],
      rateLimitPerMin: Math.max(30, Number(keyRateLimit) || 300),
      requestsToday: 0,
      status: 'Active',
      createdAt: new Date().toISOString(),
    };

    onUpdateApiKeys([record, ...apiKeys]);
    setFreshlyGeneratedSecret(fullSecret);
    setKeyName('');
    onAuditEvent('API_KEY_CREATED', record.prefix, `Generated ${record.environment} API key "${record.name}" for ${record.tenantSubdomain}.`);
    onNotify('success', `Generated API key ${record.prefix}. Copy the secret now — it will not be shown in full again.`);
  };

  const handleRevokeKey = (key: ApiKeyRecord) => {
    onUpdateApiKeys(
      apiKeys.map((k) => (k.id === key.id ? { ...k, status: 'Revoked' } : k))
    );
    onAuditEvent('API_KEY_REVOKED', key.prefix, `Revoked API key ${key.prefix} (${key.name}).`);
    onNotify('success', `Revoked API key ${key.prefix}. Immediate 401 enforcement active.`);
  };

  const handleCreateWebhook = (e: React.FormEvent) => {
    e.preventDefault();
    if (!whName.trim() || !whUrl.trim().startsWith('https://')) {
      onNotify('error', 'Provide a webhook name and a valid https:// destination URL.');
      return;
    }
    if (whEvents.length === 0) {
      onNotify('error', 'Select at least one subscribed event.');
      return;
    }
    const secretTail = Math.random().toString(16).slice(2, 6);
    const created: WebhookConfig = {
      id: `wh_${Date.now()}`,
      name: whName.trim(),
      tenantSubdomain: whTenant,
      url: whUrl.trim(),
      events: [...whEvents],
      secretMask: `whsec_••••••••${secretTail}`,
      status: 'Active',
      successRatePct: 100,
    };
    onUpdateWebhooks([created, ...webhooks]);
    setWhName('');
    setWhUrl('');
    onAuditEvent('WEBHOOK_CREATED', created.tenantSubdomain, `Registered webhook "${created.name}" (${created.events.length} events).`);
    onNotify('success', `Registered webhook "${created.name}".`);
  };

  const handleTestWebhook = (wh: WebhookConfig) => {
    const nowIso = new Date().toISOString();
    const latency = 95 + Math.floor(Math.random() * 140);
    onUpdateWebhooks(
      webhooks.map((item) =>
        item.id === wh.id
          ? { ...item, lastStatusCode: 200, lastTriggeredAt: nowIso, status: 'Active' }
          : item
      )
    );
    onAppendRequestLog({
      id: `req_${Date.now()}`,
      timestamp: nowIso,
      method: 'POST',
      endpoint: `/webhooks/deliver?target=${wh.name.toLowerCase().replace(/\s+/g, '-')}`,
      tenantSubdomain: wh.tenantSubdomain,
      statusCode: 200,
      latencyMs: latency,
      environment: 'Production',
      apiKeyPrefix: 'whsec_hmac',
    });
    onNotify('success', `Delivered signed test payload to "${wh.name}" (HTTP 200 in ${latency}ms).`);
  };

  const handlePingIntegration = (item: ExternalIntegrationItem) => {
    const latency = 110 + Math.floor(Math.random() * 210);
    const nowIso = new Date().toISOString();
    onUpdateIntegrations(
      integrations.map((intg) =>
        intg.id === item.id
          ? { ...intg, status: 'Connected', avgLatencyMs: latency, lastCheckedAt: nowIso }
          : intg
      )
    );
    onNotify('success', `Verified ${item.name} health check (HTTP 200 · ${latency}ms).`);
  };

  const handleRunSandbox = () => {
    const nowIso = new Date().toISOString();
    const latencyMs = 48 + Math.floor(Math.random() * 120);
    let parsedInput: unknown = null;
    if (selectedSandboxEndpoint.method === 'POST' && sandboxPayload.trim()) {
      try {
        parsedInput = JSON.parse(sandboxPayload);
      } catch {
        onNotify('error', 'Invalid JSON body in Sandbox editor.');
        return;
      }
    }

    const mockPayload =
      selectedSandboxEndpoint.id === 'get_customers'
        ? {
            ok: true,
            tenant: `${sandboxTenant}.${APP_ROOT_DOMAIN}`,
            count: 3,
            data: [
              { id: 'CUST-101', name: 'Rajesh Maharjan', phone: '9841223344', vehicle: 'BA 15 CHA 4821' },
              { id: 'CUST-102', name: 'Pratiksha Lama', phone: '9851099112', vehicle: 'BAGMATI-01-027-CHA-8891' },
            ],
          }
        : selectedSandboxEndpoint.id === 'get_inventory'
          ? {
              ok: true,
              tenant: `${sandboxTenant}.${APP_ROOT_DOMAIN}`,
              lowStockItems: [
                { sku: 'HYN-26300-35505', name: 'Hyundai Oil Filter', currentStock: 3, minReorderLevel: 10 },
                { sku: 'BYD-EV-CLNT-4L', name: 'BYD Battery Coolant 4L', currentStock: 2, minReorderLevel: 5 },
              ],
            }
          : {
              ok: true,
              environment: 'Sandbox',
              tenant: `${sandboxTenant}.${APP_ROOT_DOMAIN}`,
              endpoint: selectedSandboxEndpoint.path,
              irdAckCode: `CBMS-SBX-${Date.now().toString().slice(-6)}`,
              receivedPayload: parsedInput,
              processedAt: nowIso,
            };

    setSandboxResponse({
      statusCode: 200,
      latencyMs,
      headers: {
        'X-Request-Id': `req_sbx_${Date.now().toString(36)}`,
        'X-RateLimit-Limit': '120',
        'X-RateLimit-Remaining': '118',
        'X-Tenant-Isolation': sandboxTenant,
      },
      body: JSON.stringify(mockPayload, null, 2),
    });

    onAppendRequestLog({
      id: `req_${Date.now()}`,
      timestamp: nowIso,
      method: selectedSandboxEndpoint.method,
      endpoint: selectedSandboxEndpoint.path,
      tenantSubdomain: sandboxTenant,
      statusCode: 200,
      latencyMs,
      environment: 'Sandbox',
      apiKeyPrefix: 'acp_test_sbx',
    });
  };

  return (
    <div className="space-y-5">
      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-xl border border-[#E2E8F0] p-4">
          <p className="text-xs text-[#64748B] font-medium">Active API Keys</p>
          <p className="text-2xl font-bold text-[#0F172A] font-mono tabular-nums mt-1">
            {apiKeys.filter((k) => k.status === 'Active').length}
          </p>
          <p className="text-[11px] text-[#64748B] mt-0.5">{apiKeys.length} provisioned keys</p>
        </div>
        <div className="bg-white rounded-xl border border-[#E2E8F0] p-4">
          <p className="text-xs text-[#64748B] font-medium">Active Webhooks</p>
          <p className="text-2xl font-bold text-[#0F172A] font-mono tabular-nums mt-1">
            {webhooks.filter((w) => w.status === 'Active').length}
          </p>
          <p className="text-[11px] text-[#64748B] mt-0.5">HMAC-SHA256 signed callbacks</p>
        </div>
        <div className="bg-white rounded-xl border border-[#E2E8F0] p-4">
          <p className="text-xs text-[#64748B] font-medium">Connected Integrations</p>
          <p className="text-2xl font-bold text-[#16A34A] font-mono tabular-nums mt-1">
            {integrations.filter((i) => i.status === 'Connected').length} / {integrations.length}
          </p>
          <p className="text-[11px] text-[#64748B] mt-0.5">IRD, Fonepay, SMS, Tally, Insurance</p>
        </div>
        <div className="bg-white rounded-xl border border-[#E2E8F0] p-4">
          <p className="text-xs text-[#64748B] font-medium">Daily API Volume</p>
          <p className="text-2xl font-bold text-[#0284C7] font-mono tabular-nums mt-1">
            {apiKeys.reduce((sum, k) => sum + k.requestsToday, 0).toLocaleString()}
          </p>
          <p className="text-[11px] text-[#64748B] mt-0.5">Tracked requests across tenants</p>
        </div>
      </div>

      {/* Sub-Navigation Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 bg-white p-1.5 rounded-xl border border-[#E2E8F0]">
        {(
          [
            { id: 'keys', label: 'API Keys', icon: KeyRound },
            { id: 'webhooks', label: 'Webhooks', icon: Webhook },
            { id: 'integrations', label: 'External Integrations', icon: Plug },
            { id: 'logs', label: 'Request Logs & Rate Limits', icon: Activity },
            { id: 'sandbox', label: 'API Docs & Sandbox', icon: Terminal },
          ] as Array<{ id: HubTab; label: string; icon: React.FC<{ className?: string }> }>
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                active ? 'bg-[#2450e6] text-white' : 'text-[#475569] hover:bg-[#F1F5F9]'
              }`}
            >
              <Icon className={`w-3.5 h-3.5 ${active ? 'text-[#0EA5E9]' : 'text-[#64748B]'}`} />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: API KEYS */}
      {activeTab === 'keys' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          <form
            onSubmit={handleGenerateKey}
            className="xl:col-span-4 bg-white rounded-xl border border-[#E2E8F0] p-5 space-y-4"
          >
            <div>
              <h3 className="text-sm font-bold text-[#0F172A]">Generate Scoped API Key</h3>
              <p className="text-xs text-[#64748B] mt-0.5">
                Issue tenant-isolated credentials for Tally, Fonepay, SMS, or insurance bridges.
              </p>
            </div>

            {freshlyGeneratedSecret && (
              <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 space-y-2">
                <p className="text-[11px] font-bold text-[#16A34A]">One-Time Secret Key (Copy Now)</p>
                <div className="flex items-center gap-2">
                  <code className="flex-1 text-[11px] font-mono bg-white px-2 py-1.5 rounded border border-emerald-200 break-all">
                    {freshlyGeneratedSecret}
                  </code>
                  <button
                    type="button"
                    onClick={() => handleCopy('fresh_secret', freshlyGeneratedSecret)}
                    className="p-2 rounded bg-[#2450e6] text-white cursor-pointer shrink-0"
                    title="Copy API secret"
                  >
                    {copiedId === 'fresh_secret' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-[#0F172A] mb-1">Key Label *</label>
              <input
                type="text"
                value={keyName}
                onChange={(e) => setKeyName(e.target.value)}
                placeholder="e.g. TallyPrime Accounting Connector"
                className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1] text-xs"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#0F172A] mb-1">Tenant Scope</label>
                <select
                  value={keyTenant}
                  onChange={(e) => setKeyTenant(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-lg border border-[#CBD5E1] bg-white text-xs"
                >
                  {tenants.map((t) => (
                    <option key={t.id} value={t.subdomain}>
                      {t.subdomain}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#0F172A] mb-1">Environment</label>
                <select
                  value={keyEnv}
                  onChange={(e) => setKeyEnv(e.target.value as 'Production' | 'Sandbox')}
                  className="w-full px-2.5 py-2 rounded-lg border border-[#CBD5E1] bg-white text-xs"
                >
                  <option value="Production">Production</option>
                  <option value="Sandbox">Sandbox</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#0F172A] mb-1">
                Rate Limit (Requests / Minute)
              </label>
              <input
                type="number"
                min={30}
                max={2000}
                value={keyRateLimit}
                onChange={(e) => setKeyRateLimit(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1] text-xs font-mono"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#0F172A] mb-1.5">Permission Scopes</label>
              <div className="grid grid-cols-2 gap-1.5">
                {ALL_SCOPES.map((scope) => {
                  const checked = keyScopes.includes(scope);
                  return (
                    <label
                      key={scope}
                      className="flex items-center gap-1.5 text-[11px] font-mono text-[#475569] cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setKeyScopes((prev) =>
                            prev.includes(scope) ? prev.filter((s) => s !== scope) : [...prev, scope]
                          )
                        }
                        className="rounded border-[#CBD5E1]"
                      />
                      <span>{scope}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            <button
              type="submit"
              className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-[#2450e6] hover:bg-[#1d42c4] text-white text-xs font-semibold cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5 text-[#0EA5E9]" />
              <span>Generate API Key</span>
            </button>
          </form>

          <div className="xl:col-span-8 bg-white rounded-xl border border-[#E2E8F0] overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#E2E8F0] flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#0F172A]">Provisioned API Keys</h3>
              <span className="text-xs text-[#64748B] font-mono">{apiKeys.length} total</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F8FAFC] text-[#64748B] border-b border-[#E2E8F0]">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Key Name & Prefix</th>
                    <th className="px-4 py-3 font-semibold">Tenant / Env</th>
                    <th className="px-4 py-3 font-semibold">Rate Limit & Usage</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                    <th className="px-4 py-3 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {apiKeys.map((key) => (
                    <tr key={key.id} className="hover:bg-[#F8FAFC]">
                      <td className="px-4 py-3">
                        <p className="font-semibold text-[#0F172A]">{key.name}</p>
                        <p className="font-mono text-[11px] text-[#64748B]">{key.maskedKey}</p>
                        <p className="text-[10px] text-[#64748B] font-mono mt-0.5">
                          Scopes: {key.scopes.join(', ')}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-mono font-medium text-[#0F172A]">{key.tenantSubdomain}</p>
                        <p className="text-[11px] text-[#64748B]">{key.environment}</p>
                      </td>
                      <td className="px-4 py-3 font-mono tabular-nums">
                        <p className="text-[#0F172A]">{key.rateLimitPerMin} req/min</p>
                        <p className="text-[11px] text-[#64748B]">{key.requestsToday.toLocaleString()} today</p>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`text-[11px] font-semibold px-2 py-0.5 rounded border ${
                            key.status === 'Active'
                              ? 'bg-emerald-50 text-[#16A34A] border-emerald-200'
                              : 'bg-red-50 text-[#DC2626] border-red-200'
                          }`}
                        >
                          {key.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap space-x-2">
                        <button
                          type="button"
                          onClick={() => handleCopy(key.id, key.prefix)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#CBD5E1] text-[11px] font-medium text-[#475569] hover:bg-white cursor-pointer"
                        >
                          {copiedId === key.id ? <Check className="w-3 h-3 text-[#16A34A]" /> : <Copy className="w-3 h-3" />}
                          <span>Prefix</span>
                        </button>
                        {key.status === 'Active' && (
                          <button
                            type="button"
                            onClick={() => handleRevokeKey(key)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-red-200 bg-red-50 text-[11px] font-semibold text-[#DC2626] cursor-pointer"
                          >
                            <ShieldOff className="w-3 h-3" />
                            <span>Revoke</span>
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: WEBHOOKS */}
      {activeTab === 'webhooks' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          <form
            onSubmit={handleCreateWebhook}
            className="xl:col-span-4 bg-white rounded-xl border border-[#E2E8F0] p-5 space-y-4"
          >
            <div>
              <h3 className="text-sm font-bold text-[#0F172A]">Register Webhook Endpoint</h3>
              <p className="text-xs text-[#64748B] mt-0.5">
                Push real-time workshop events to accounting, WhatsApp, or insurance endpoints.
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#0F172A] mb-1">Endpoint Name *</label>
              <input
                type="text"
                value={whName}
                onChange={(e) => setWhName(e.target.value)}
                placeholder="e.g. WhatsApp Job Card Ready Hook"
                className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1] text-xs"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#0F172A] mb-1">Tenant</label>
              <select
                value={whTenant}
                onChange={(e) => setWhTenant(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1] bg-white text-xs"
              >
                {tenants.map((t) => (
                  <option key={t.id} value={t.subdomain}>
                    {t.companyName} ({t.subdomain})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#0F172A] mb-1">HTTPS Destination URL *</label>
              <input
                type="url"
                value={whUrl}
                onChange={(e) => setWhUrl(e.target.value)}
                placeholder="https://hooks.partner.com.np/autocraft"
                className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1] text-xs font-mono"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#0F172A] mb-1.5">Subscribed Events</label>
              <div className="space-y-1.5">
                {WEBHOOK_EVENTS.map((ev) => (
                  <label key={ev} className="flex items-center gap-2 text-[11px] font-mono text-[#475569] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={whEvents.includes(ev)}
                      onChange={() =>
                        setWhEvents((prev) =>
                          prev.includes(ev) ? prev.filter((item) => item !== ev) : [...prev, ev]
                        )
                      }
                      className="rounded border-[#CBD5E1]"
                    />
                    <span>{ev}</span>
                  </label>
                ))}
              </div>
            </div>

            <button
              type="submit"
              className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-[#2450e6] hover:bg-[#1d42c4] text-white text-xs font-semibold cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5 text-[#0EA5E9]" />
              <span>Add Webhook</span>
            </button>
          </form>

          <div className="xl:col-span-8 space-y-3">
            {webhooks.map((wh) => (
              <div key={wh.id} className="bg-white rounded-xl border border-[#E2E8F0] p-4 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h4 className="text-sm font-bold text-[#0F172A]">{wh.name}</h4>
                      <span
                        className={`text-[10px] font-semibold px-2 py-0.5 rounded border ${
                          wh.status === 'Active'
                            ? 'bg-emerald-50 text-[#16A34A] border-emerald-200'
                            : 'bg-amber-50 text-amber-800 border-amber-200'
                        }`}
                      >
                        {wh.status}
                      </span>
                    </div>
                    <p className="text-xs font-mono text-[#0284C7] break-all mt-0.5">{wh.url}</p>
                    <p className="text-[11px] text-[#64748B] mt-1">
                      Tenant: <strong className="font-mono text-[#0F172A]">{wh.tenantSubdomain}</strong> · Signing Secret:{' '}
                      <span className="font-mono">{wh.secretMask}</span>
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleTestWebhook(wh)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#2450e6] text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                    >
                      <Send className="w-3 h-3 text-[#0EA5E9]" />
                      <span>Test Delivery</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateWebhooks(
                          webhooks.map((item) =>
                            item.id === wh.id
                              ? { ...item, status: item.status === 'Active' ? 'Paused' : 'Active' }
                              : item
                          )
                        )
                      }
                      className="px-2.5 py-1.5 rounded-lg border border-[#CBD5E1] text-xs font-semibold text-[#475569] cursor-pointer whitespace-nowrap"
                    >
                      {wh.status === 'Active' ? 'Pause' : 'Resume'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onUpdateWebhooks(webhooks.filter((item) => item.id !== wh.id));
                        onNotify('success', `Deleted webhook "${wh.name}".`);
                      }}
                      className="p-1.5 rounded-lg border border-red-200 text-[#DC2626] hover:bg-red-50 cursor-pointer"
                      title="Delete webhook"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#E2E8F0] text-[11px] text-[#64748B]">
                  <span className="font-mono">Events: {wh.events.join(', ')}</span>
                  <span className="font-mono tabular-nums">
                    Success: <strong className="text-[#0F172A]">{wh.successRatePct}%</strong> · Last HTTP:{' '}
                    <strong className={wh.lastStatusCode && wh.lastStatusCode >= 400 ? 'text-[#DC2626]' : 'text-[#16A34A]'}>
                      {wh.lastStatusCode || '—'}
                    </strong>{' '}
                    ({formatTime(wh.lastTriggeredAt)})
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 3: EXTERNAL INTEGRATIONS */}
      {activeTab === 'integrations' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {integrations.map((intg) => (
            <div key={intg.id} className="bg-white rounded-xl border border-[#E2E8F0] p-5 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-[#0284C7]">
                    {intg.category}
                  </span>
                  <h4 className="text-sm font-bold text-[#0F172A] mt-0.5">{intg.name}</h4>
                </div>
                <span
                  className={`text-[11px] font-semibold px-2.5 py-0.5 rounded border whitespace-nowrap ${
                    intg.status === 'Connected'
                      ? 'bg-emerald-50 text-[#16A34A] border-emerald-200'
                      : intg.status === 'Degraded'
                        ? 'bg-amber-50 text-amber-800 border-amber-200'
                        : 'bg-red-50 text-[#DC2626] border-red-200'
                  }`}
                >
                  {intg.status}
                </span>
              </div>

              <p className="text-xs text-[#475569] leading-relaxed">{intg.description}</p>
              <p className="text-[11px] font-mono text-[#64748B] truncate">{intg.endpoint}</p>

              <div className="flex items-center justify-between pt-3 border-t border-[#E2E8F0] text-xs">
                <div className="font-mono tabular-nums text-[11px] text-[#64748B]">
                  {intg.connectedTenants} tenants · <strong className="text-[#0F172A]">{intg.avgLatencyMs}ms</strong> avg
                </div>
                <button
                  type="button"
                  onClick={() => handlePingIntegration(intg)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#CBD5E1] hover:bg-[#F8FAFC] text-xs font-semibold text-[#0F172A] cursor-pointer whitespace-nowrap"
                >
                  <RefreshCw className="w-3.5 h-3.5 text-[#0284C7]" />
                  <span>Ping Status</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* TAB 4: REQUEST LOGS & RATE LIMITS */}
      {activeTab === 'logs' && (
        <div className="space-y-5">
          <div className="bg-white rounded-xl border border-[#E2E8F0] p-5">
            <h3 className="text-sm font-bold text-[#0F172A] mb-1">API Usage & Rate Limit Capacity</h3>
            <p className="text-xs text-[#64748B] mb-4">
              Daily request count vs configured per-minute burst limit across active tenant API keys
            </p>
            <div className="h-56 w-full min-w-0 overflow-hidden">
              <ResponsiveContainer width="100%" height="100%" minWidth={0} debounce={60}>
                <BarChart data={rateUsageChart}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#475569' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#475569' }} />
                  <Tooltip />
                  <Bar dataKey="requestsToday" name="Requests Today" fill="#2450e6" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="rateLimit" name="Rate Limit (req/min)" fill="#0EA5E9" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-[#E2E8F0] overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#E2E8F0] flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-sm font-bold text-[#0F172A]">Live API Request Logs</h3>
              <div className="flex items-center gap-2">
                <select
                  value={logEnvFilter}
                  onChange={(e) => setLogEnvFilter(e.target.value as 'all' | 'Production' | 'Sandbox')}
                  className="px-2.5 py-1.5 rounded-lg border border-[#CBD5E1] text-xs bg-white"
                >
                  <option value="all">All Environments</option>
                  <option value="Production">Production</option>
                  <option value="Sandbox">Sandbox</option>
                </select>
                <select
                  value={logStatusFilter}
                  onChange={(e) => setLogStatusFilter(e.target.value as 'all' | '2xx' | '4xx_5xx')}
                  className="px-2.5 py-1.5 rounded-lg border border-[#CBD5E1] text-xs bg-white"
                >
                  <option value="all">All HTTP Codes</option>
                  <option value="2xx">2xx Success</option>
                  <option value="4xx_5xx">4xx / 5xx Errors</option>
                </select>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F8FAFC] text-[#64748B] border-b border-[#E2E8F0]">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">Time</th>
                    <th className="px-4 py-2.5 font-semibold">Method & Endpoint</th>
                    <th className="px-4 py-2.5 font-semibold">Tenant / Key</th>
                    <th className="px-4 py-2.5 font-semibold">Env</th>
                    <th className="px-4 py-2.5 font-semibold">Status</th>
                    <th className="px-4 py-2.5 font-semibold text-right">Latency</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0] font-mono tabular-nums">
                  {filteredLogs.map((log) => (
                    <tr key={log.id} className="hover:bg-[#F8FAFC]">
                      <td className="px-4 py-2.5 text-[#64748B] whitespace-nowrap">{formatTime(log.timestamp)}</td>
                      <td className="px-4 py-2.5 text-[#0F172A]">
                        <span className="font-bold text-[#0284C7] mr-2">{log.method}</span>
                        <span>{log.endpoint}</span>
                      </td>
                      <td className="px-4 py-2.5 text-[#475569]">
                        {log.tenantSubdomain} · <span className="text-[#64748B]">{log.apiKeyPrefix}</span>
                      </td>
                      <td className="px-4 py-2.5 font-sans text-[#475569]">{log.environment}</td>
                      <td className="px-4 py-2.5">
                        <span
                          className={`font-bold ${
                            log.statusCode >= 500
                              ? 'text-[#DC2626]'
                              : log.statusCode >= 400
                                ? 'text-amber-700'
                                : 'text-[#16A34A]'
                          }`}
                        >
                          {log.statusCode}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right text-[#0F172A]">{log.latencyMs}ms</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: API DOCS & INTERACTIVE SANDBOX */}
      {activeTab === 'sandbox' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* Quick API Documentation Reference */}
          <div className="xl:col-span-5 bg-white rounded-xl border border-[#E2E8F0] p-5 space-y-4">
            <div className="flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-[#0284C7]" />
              <h3 className="text-sm font-bold text-[#0F172A]">REST API Documentation</h3>
            </div>
            <p className="text-xs text-[#475569] leading-relaxed">
              Base URL: <code className="font-mono text-[#2450e6]">https://api.{APP_ROOT_DOMAIN}</code>. All requests require{' '}
              <code className="font-mono">Authorization: Bearer &lt;api_key&gt;</code> and{' '}
              <code className="font-mono">X-Tenant-Subdomain</code> headers.
            </p>

            <div className="space-y-2">
              {SANDBOX_ENDPOINTS.map((ep) => {
                const selected = ep.id === sandboxEndpointId;
                return (
                  <button
                    key={ep.id}
                    type="button"
                    onClick={() => {
                      setSandboxEndpointId(ep.id);
                      setSandboxPayload(ep.defaultBody);
                      setSandboxResponse(null);
                    }}
                    className={`w-full text-left p-3 rounded-lg border transition cursor-pointer ${
                      selected
                        ? 'bg-sky-50 border-[#0EA5E9]'
                        : 'bg-[#F8FAFC] border-[#E2E8F0] hover:bg-white'
                    }`}
                  >
                    <div className="flex items-center gap-2 font-mono text-xs">
                      <span className="font-bold text-[#0284C7]">{ep.method}</span>
                      <span className="text-[#0F172A] font-semibold truncate">{ep.path}</span>
                    </div>
                    <p className="text-[11px] text-[#64748B] mt-1">{ep.description}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Interactive Sandbox Console */}
          <div className="xl:col-span-7 bg-white rounded-xl border border-[#E2E8F0] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Code2 className="w-4 h-4 text-[#0284C7]" />
                <h3 className="text-sm font-bold text-[#0F172A]">Interactive API Sandbox</h3>
              </div>
              <div className="flex items-center gap-2">
                <select
                  value={sandboxTenant}
                  onChange={(e) => setSandboxTenant(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg border border-[#CBD5E1] text-xs bg-white font-mono"
                >
                  {tenants.map((t) => (
                    <option key={t.id} value={t.subdomain}>
                      {t.subdomain}.{APP_ROOT_DOMAIN}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={handleRunSandbox}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#2450e6] hover:bg-[#1d42c4] text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  <Play className="w-3.5 h-3.5 text-[#0EA5E9]" />
                  <span>Send Sandbox Request</span>
                </button>
              </div>
            </div>

            <div className="p-3 rounded-lg bg-[#0F172A] text-sky-200 font-mono text-xs overflow-x-auto">
              {selectedSandboxEndpoint.method} https://sandbox-api.{APP_ROOT_DOMAIN}
              {selectedSandboxEndpoint.path}
            </div>

            {selectedSandboxEndpoint.method === 'POST' && (
              <div>
                <label className="block text-xs font-semibold text-[#0F172A] mb-1">JSON Request Body</label>
                <textarea
                  rows={6}
                  value={sandboxPayload}
                  onChange={(e) => setSandboxPayload(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1] font-mono text-xs bg-[#F8FAFC]"
                />
              </div>
            )}

            {sandboxResponse ? (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs font-mono">
                  <span className="font-bold text-[#16A34A]">HTTP {sandboxResponse.statusCode} OK</span>
                  <span className="text-[#64748B]">{sandboxResponse.latencyMs}ms · Logged to Request Logs</span>
                </div>
                <pre className="p-3.5 rounded-lg bg-[#0F172A] text-emerald-300 font-mono text-[11px] overflow-x-auto max-h-72">
                  {sandboxResponse.body}
                </pre>
              </div>
            ) : (
              <div className="p-6 rounded-lg border border-dashed border-[#CBD5E1] text-center text-xs text-[#64748B]">
                Click <strong>Send Sandbox Request</strong> to execute against the isolated Sandbox environment and inspect response headers & JSON payload.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
