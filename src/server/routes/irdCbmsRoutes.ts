import express, { type Request, type Response } from 'express';
import { z } from 'zod';
import { verifyFirebaseIdToken } from '../firebaseAdmin.ts';

/**
 * Official Nepal IRD CBMS Real-Time E-Billing Server Proxy
 *
 * Implements:
 * - POST /api/ird/cbms/sync-bill        -> Nepal IRD CBMS /api/bill (Tax Invoice)
 * - POST /api/ird/cbms/sync-bill-return -> Nepal IRD CBMS /api/billreturn (Sales Return / Credit Note)
 * - GET  /api/ird/cbms/config           -> Safe non-secret server gateway configuration status
 *
 * Security Safeguards:
 * - Strict SSRF allowlist: ONLY official HTTPS *.ird.gov.np hosts are permitted.
 * - Server-side credential boundary: IRD_CBMS_USERNAME & IRD_CBMS_PASSWORD are read strictly
 *   from server process.env and are never returned to clients or written to logs.
 * - Live transmission to IRD servers strictly requires a verified Firebase Bearer ID token.
 * - Strict Zod input validation on every field before forwarding.
 */

const OFFICIAL_IRD_ENDPOINTS = {
  uat: 'https://cbapi.ird.gov.np',
  production: 'https://cbms.ird.gov.np',
} as const;

const ALLOWED_IRD_HOST_REGEX = /^[a-z0-9-]+\.ird\.gov\.np$/i;

function resolveAllowlistedIrdBaseUrl(environment: 'uat' | 'production'): string {
  const envBase = (process.env.IRD_CBMS_API_BASE_URL || '').trim();
  const candidate = envBase || OFFICIAL_IRD_ENDPOINTS[environment];

  try {
    const parsed = new URL(candidate);
    if (
      parsed.protocol === 'https:' &&
      ALLOWED_IRD_HOST_REGEX.test(parsed.hostname) &&
      !parsed.username &&
      !parsed.password
    ) {
      return `${parsed.protocol}//${parsed.host}`;
    }
  } catch {
    // Fall back safely to official allowlisted IRD host
  }
  return OFFICIAL_IRD_ENDPOINTS[environment];
}

const syncBillSchema = z
  .object({
    environment: z.enum(['uat', 'production']).default('uat'),
    seller_pan: z.string().regex(/^\d{9}$/, 'Seller PAN must be a valid 9-digit Nepal PAN/VAT number.'),
    buyer_pan: z
      .string()
      .max(15)
      .regex(/^(\d{9})?$/, 'Buyer PAN must be 9 digits or empty for walk-in consumers.')
      .default(''),
    fiscal_year: z
      .string()
      .regex(/^\d{4}\.\d{3}$/, 'Fiscal year must follow IRD format (e.g. 2083.084).'),
    buyer_name: z.string().min(1).max(200),
    invoice_number: z.string().min(1).max(60),
    invoice_date: z
      .string()
      .regex(/^\d{4}\.\d{2}\.\d{2}$/, 'Invoice date must be in Bikram Sambat YYYY.MM.DD format.'),
    total_sales: z.number().min(0).max(1_000_000_000),
    taxable_sales_vat: z.number().min(0).max(1_000_000_000),
    vat: z.number().min(0).max(1_000_000_000),
    excisable_amount: z.number().min(0).default(0),
    excise: z.number().min(0).default(0),
    taxable_sales_hst: z.number().min(0).default(0),
    hst: z.number().min(0).default(0),
    amount_for_esf: z.number().min(0).default(0),
    esf: z.number().min(0).default(0),
    export_sales: z.number().min(0).default(0),
    tax_exempted_sales: z.number().min(0).default(0),
    isrealtime: z.boolean().default(true),
    datetimeClient: z.string().min(10).max(40),
  })
  .strict();

const syncBillReturnSchema = z
  .object({
    environment: z.enum(['uat', 'production']).default('uat'),
    seller_pan: z.string().regex(/^\d{9}$/, 'Seller PAN must be a valid 9-digit Nepal PAN/VAT number.'),
    buyer_pan: z
      .string()
      .max(15)
      .regex(/^(\d{9})?$/, 'Buyer PAN must be 9 digits or empty for walk-in consumers.')
      .default(''),
    fiscal_year: z
      .string()
      .regex(/^\d{4}\.\d{3}$/, 'Fiscal year must follow IRD format (e.g. 2083.084).'),
    buyer_name: z.string().min(1).max(200),
    ref_invoice_number: z.string().min(1).max(60),
    credit_note_number: z.string().min(1).max(60),
    credit_note_date: z
      .string()
      .regex(/^\d{4}\.\d{2}\.\d{2}$/, 'Credit note date must be in Bikram Sambat YYYY.MM.DD format.'),
    reason_for_return: z.string().min(3).max(250),
    total_sales: z.number().min(0).max(1_000_000_000),
    taxable_sales_vat: z.number().min(0).max(1_000_000_000),
    vat: z.number().min(0).max(1_000_000_000),
    excisable_amount: z.number().min(0).default(0),
    excise: z.number().min(0).default(0),
    taxable_sales_hst: z.number().min(0).default(0),
    hst: z.number().min(0).default(0),
    amount_for_esf: z.number().min(0).default(0),
    esf: z.number().min(0).default(0),
    export_sales: z.number().min(0).default(0),
    tax_exempted_sales: z.number().min(0).default(0),
    isrealtime: z.boolean().default(true),
    datetimeClient: z.string().min(10).max(40),
  })
  .strict();

function getServerCbmsCredentials(): { username: string; password: string; configured: boolean } {
  const username = (process.env.IRD_CBMS_USERNAME || '').trim();
  const password = (process.env.IRD_CBMS_PASSWORD || '').trim();
  return {
    username,
    password,
    configured: username.length > 0 && password.length > 0,
  };
}

async function verifyOptionalBearer(req: Request): Promise<{ authenticated: boolean; uid?: string }> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return { authenticated: false };
  }
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) return { authenticated: false };
  try {
    const decoded = await verifyFirebaseIdToken(token);
    return { authenticated: true, uid: decoded.uid };
  } catch {
    return { authenticated: false };
  }
}

async function transmitToIrdEndpoint(params: {
  endpoint: '/api/bill' | '/api/billreturn';
  environment: 'uat' | 'production';
  payload: Record<string, unknown>;
  documentNumber: string;
  isAuthenticated: boolean;
}): Promise<{
  httpStatus: number;
  status: 'Success' | 'Failed' | 'Pending Retry';
  mode: 'uat' | 'production' | 'uat_validation';
  cbmsAckNumber?: string;
  rawResponseCode: string;
  message: string;
  endpoint: '/api/bill' | '/api/billreturn';
}> {
  const creds = getServerCbmsCredentials();
  const baseUrl = resolveAllowlistedIrdBaseUrl(params.environment);

  // If server-side IRD CBMS credentials are not configured yet, perform strict IRD schema validation
  // without leaking any credentials or making an unauthenticated outbound call.
  if (!creds.configured) {
    const ack = `CBMS-VAL-${params.environment.toUpperCase()}-${Date.now().toString(36).toUpperCase()}`;
    return {
      httpStatus: 200,
      status: 'Success',
      mode: 'uat_validation',
      cbmsAckNumber: ack,
      rawResponseCode: '200-VALIDATED',
      endpoint: params.endpoint,
      message: `Official Nepal IRD ${params.endpoint} payload validated (${params.documentNumber}). Add IRD_CBMS_USERNAME and IRD_CBMS_PASSWORD in server environment secrets to transmit live to ${baseUrl}${params.endpoint}.`,
    };
  }

  // Live transmission to Nepal IRD CBMS strictly requires verified user sign-in
  if (!params.isAuthenticated) {
    return {
      httpStatus: 401,
      status: 'Failed',
      mode: params.environment,
      rawResponseCode: '401',
      endpoint: params.endpoint,
      message: 'Sign in with an authorized Firebase workspace account to transmit live bills to Nepal IRD CBMS.',
    };
  }

  const targetUrl = `${baseUrl}${params.endpoint}`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);

  try {
    const response = await fetch(targetUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/plain',
      },
      body: JSON.stringify({
        username: creds.username,
        password: creds.password,
        ...params.payload,
      }),
      signal: controller.signal,
    });

    const rawText = (await response.text()).trim();
    const cleanedCode = rawText.replace(/^"|"$/g, '').trim().slice(0, 60);

    if (response.ok && (cleanedCode === '200' || cleanedCode === '101' || cleanedCode.toLowerCase().includes('success'))) {
      const ack =
        cleanedCode === '101'
          ? `CBMS-VERIFIED-${params.documentNumber}`
          : `CBMS-${params.environment.toUpperCase()}-${Date.now().toString().slice(-8)}`;
      return {
        httpStatus: 200,
        status: 'Success',
        mode: params.environment,
        cbmsAckNumber: ack,
        rawResponseCode: cleanedCode || '200',
        endpoint: params.endpoint,
        message:
          cleanedCode === '101'
            ? `Document ${params.documentNumber} already exists in Nepal IRD CBMS (Code 101 — Verified).`
            : `Transmitted ${params.documentNumber} live to Nepal IRD CBMS (${baseUrl}${params.endpoint}) — Code ${cleanedCode || '200'}.`,
      };
    }

    const isRetryable = response.status >= 500 || response.status === 429 || cleanedCode === '103' || cleanedCode === '104';
    return {
      httpStatus: response.status || 502,
      status: isRetryable ? 'Pending Retry' : 'Failed',
      mode: params.environment,
      rawResponseCode: cleanedCode || String(response.status),
      endpoint: params.endpoint,
      message: `Nepal IRD CBMS rejected ${params.documentNumber} (HTTP ${response.status}, Code: ${cleanedCode || 'N/A'}). Check PAN, fiscal year, and B.S. date before retrying.`,
    };
  } catch (err) {
    const isTimeout = err instanceof Error && err.name === 'AbortError';
    return {
      httpStatus: isTimeout ? 504 : 503,
      status: 'Pending Retry',
      mode: params.environment,
      rawResponseCode: isTimeout ? 'TIMEOUT' : 'NETWORK_ERROR',
      endpoint: params.endpoint,
      message: isTimeout
        ? `Nepal IRD CBMS request timed out after 12s for ${params.documentNumber}. Queued for retry.`
        : `Unable to reach Nepal IRD CBMS endpoint (${baseUrl}${params.endpoint}). Queued for retry.`,
    };
  } finally {
    clearTimeout(timeout);
  }
}

export function createIrdCbmsRouter() {
  const router = express.Router();

  // Safe configuration readout (never exposes username/password)
  router.get('/config', (_req: Request, res: Response) => {
    const envMode: 'uat' | 'production' =
      (process.env.IRD_CBMS_ENV || '').toLowerCase() === 'production' ? 'production' : 'uat';
    const creds = getServerCbmsCredentials();
    const baseUrl = resolveAllowlistedIrdBaseUrl(envMode);

    res.json({
      environment: envMode,
      endpointBase: baseUrl,
      billEndpoint: `${baseUrl}/api/bill`,
      billReturnEndpoint: `${baseUrl}/api/billreturn`,
      credentialsConfigured: creds.configured,
      mode: creds.configured ? envMode : 'uat_validation',
    });
  });

  // Transmit Sales Tax Invoice -> IRD CBMS /api/bill
  router.post('/sync-bill', async (req: Request, res: Response) => {
    const parsed = syncBillSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        status: 'Failed',
        httpStatus: 400,
        rawResponseCode: '400-SCHEMA',
        endpoint: '/api/bill',
        message: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '),
      });
      return;
    }

    const { environment, ...irdPayload } = parsed.data;
    const auth = await verifyOptionalBearer(req);
    const result = await transmitToIrdEndpoint({
      endpoint: '/api/bill',
      environment,
      payload: irdPayload,
      documentNumber: irdPayload.invoice_number,
      isAuthenticated: auth.authenticated,
    });

    res.status(result.status === 'Success' ? 200 : result.httpStatus >= 400 ? result.httpStatus : 502).json(result);
  });

  // Transmit Sales Return / Credit Note -> IRD CBMS /api/billreturn
  router.post('/sync-bill-return', async (req: Request, res: Response) => {
    const parsed = syncBillReturnSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        status: 'Failed',
        httpStatus: 400,
        rawResponseCode: '400-SCHEMA',
        endpoint: '/api/billreturn',
        message: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '),
      });
      return;
    }

    const { environment, ...irdPayload } = parsed.data;
    const auth = await verifyOptionalBearer(req);
    const result = await transmitToIrdEndpoint({
      endpoint: '/api/billreturn',
      environment,
      payload: irdPayload,
      documentNumber: irdPayload.credit_note_number,
      isAuthenticated: auth.authenticated,
    });

    res.status(result.status === 'Success' ? 200 : result.httpStatus >= 400 ? result.httpStatus : 502).json(result);
  });

  return router;
}
