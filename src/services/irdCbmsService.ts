/**
 * Nepal IRD CBMS Real-Time Client Service
 *
 * Formats official Nepal IRD CBMS JSON payloads for:
 * - Sales Tax Invoices -> POST /api/ird/cbms/sync-bill        (IRD /api/bill)
 * - Sales Returns / Credit Notes -> POST /api/ird/cbms/sync-bill-return (IRD /api/billreturn)
 *
 * All outbound calls pass through the server-side proxy so IRD credentials never enter the browser.
 */

import { auth } from '../firebase';
import type { CbmsSubmissionLog, Invoice, WorkshopProfile } from '../types';
import { generateUniqueId, isCreditNoteInvoice, round2 } from '../utils/accountingEngine';
import { adToBs, getNepalFiscalYearFromAd } from '../utils/nepaliDate';

export interface IrdCbmsGatewayConfig {
  environment: 'uat' | 'production';
  endpointBase: string;
  billEndpoint: string;
  billReturnEndpoint: string;
  credentialsConfigured: boolean;
  mode: 'uat' | 'production' | 'uat_validation';
}

export interface IrdBillPayload {
  environment: 'uat' | 'production';
  seller_pan: string;
  buyer_pan: string;
  fiscal_year: string;
  buyer_name: string;
  invoice_number: string;
  invoice_date: string;
  total_sales: number;
  taxable_sales_vat: number;
  vat: number;
  excisable_amount: number;
  excise: number;
  taxable_sales_hst: number;
  hst: number;
  amount_for_esf: number;
  esf: number;
  export_sales: number;
  tax_exempted_sales: number;
  isrealtime: boolean;
  datetimeClient: string;
}

export interface IrdBillReturnPayload {
  environment: 'uat' | 'production';
  seller_pan: string;
  buyer_pan: string;
  fiscal_year: string;
  buyer_name: string;
  ref_invoice_number: string;
  credit_note_number: string;
  credit_note_date: string;
  reason_for_return: string;
  total_sales: number;
  taxable_sales_vat: number;
  vat: number;
  excisable_amount: number;
  excise: number;
  taxable_sales_hst: number;
  hst: number;
  amount_for_esf: number;
  esf: number;
  export_sales: number;
  tax_exempted_sales: number;
  isrealtime: boolean;
  datetimeClient: string;
}

/**
 * Converts fiscal year strings like "2083/84" or "2083/2084" into official Nepal IRD CBMS format "2083.084".
 */
export function formatIrdFiscalYear(fiscalYear?: string, adDate?: string): string {
  const raw = (fiscalYear || getNepalFiscalYearFromAd(adDate) || '2083/84').trim();
  const match = raw.match(/(\d{4})\D+(\d{2,4})/);
  if (match) {
    const startYear = match[1];
    const endPart = match[2].slice(-2);
    return `${startYear}.0${endPart}`;
  }
  return '2083.084';
}

/**
 * Formats an invoice date into official Nepal IRD CBMS Bikram Sambat format "YYYY.MM.DD".
 */
export function formatIrdBsDate(adDate?: string, bsDate?: string): string {
  const cleanBs = (bsDate || '').trim();
  if (/^\d{4}[-./]\d{2}[-./]\d{2}$/.test(cleanBs)) {
    return cleanBs.replace(/[-/]/g, '.');
  }
  const bs = adToBs((adDate || '').slice(0, 10) || undefined);
  return bs.formatted.replace(/-/g, '.');
}

function normalizePan(pan?: string, fallback = '302849182'): string {
  const digits = (pan || '').replace(/\D/g, '');
  if (digits.length === 9) return digits;
  return fallback;
}

function normalizeBuyerPan(pan?: string): string {
  const digits = (pan || '').replace(/\D/g, '');
  return digits.length === 9 ? digits : '';
}

export function buildIrdCbmsPayload(
  inv: Invoice,
  profile?: WorkshopProfile,
  environment: 'uat' | 'production' = profile?.irdCbmsEnvironment || 'uat',
  isRealtime = true
): { endpoint: '/api/bill' | '/api/billreturn'; payload: IrdBillPayload | IrdBillReturnPayload } {
  const isCN = isCreditNoteInvoice(inv);
  const sellerPan = normalizePan(inv.irdCompliance?.sellerPan || profile?.panVatNumber);
  const buyerPan = normalizeBuyerPan(inv.customerPan || inv.customerPanVat);
  const adDate = (inv.date || inv.createdAt || new Date().toISOString()).slice(0, 10);
  const bsDateIrd = formatIrdBsDate(adDate, inv.bsDate);
  const fiscalYearIrd = formatIrdFiscalYear(inv.fiscalYear || profile?.fiscalYear, adDate);

  const taxable = round2(Math.abs(Number(inv.taxableAmount ?? inv.totalTaxableAmount ?? inv.subTotal ?? 0)));
  const vat = round2(Math.abs(Number(inv.vatAmount ?? inv.totalVatAmount ?? 0)));
  const exempt = round2(Math.abs(Number(inv.totalNonTaxableAmount ?? 0)));
  const totalSales = round2(Math.abs(Number(inv.grandTotal ?? round2(taxable + vat + exempt))));
  const buyerName = (inv.billedToType === 'Company' && inv.companyName ? inv.companyName : inv.customerName || 'Walk-in Customer').slice(0, 200);

  if (isCN) {
    const returnPayload: IrdBillReturnPayload = {
      environment,
      seller_pan: sellerPan,
      buyer_pan: buyerPan,
      fiscal_year: fiscalYearIrd,
      buyer_name: buyerName,
      ref_invoice_number: inv.originalInvoiceNumber || inv.originalInvoiceId || inv.invoiceNumber,
      credit_note_number: inv.invoiceNumber,
      credit_note_date: bsDateIrd,
      reason_for_return: (inv.creditNoteReason || 'Sales Return / Tax Adjustment').slice(0, 250),
      total_sales: totalSales,
      taxable_sales_vat: taxable,
      vat,
      excisable_amount: 0,
      excise: 0,
      taxable_sales_hst: 0,
      hst: 0,
      amount_for_esf: 0,
      esf: 0,
      export_sales: 0,
      tax_exempted_sales: exempt,
      isrealtime: isRealtime,
      datetimeClient: new Date().toISOString(),
    };
    return { endpoint: '/api/billreturn', payload: returnPayload };
  }

  const billPayload: IrdBillPayload = {
    environment,
    seller_pan: sellerPan,
    buyer_pan: buyerPan,
    fiscal_year: fiscalYearIrd,
    buyer_name: buyerName,
    invoice_number: inv.invoiceNumber,
    invoice_date: bsDateIrd,
    total_sales: totalSales,
    taxable_sales_vat: taxable,
    vat,
    excisable_amount: 0,
    excise: 0,
    taxable_sales_hst: 0,
    hst: 0,
    amount_for_esf: 0,
    esf: 0,
    export_sales: 0,
    tax_exempted_sales: exempt,
    isrealtime: isRealtime,
    datetimeClient: new Date().toISOString(),
  };
  return { endpoint: '/api/bill', payload: billPayload };
}

async function getOptionalAuthHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  try {
    const user = auth?.currentUser;
    if (user) {
      const token = await user.getIdToken();
      if (token) headers.Authorization = `Bearer ${token}`;
    }
  } catch {
    // Allow unauthenticated UAT schema validation mode when running demo sandbox
  }
  return headers;
}

export async function fetchIrdCbmsGatewayConfig(): Promise<IrdCbmsGatewayConfig> {
  try {
    const res = await fetch('/api/ird/cbms/config', { method: 'GET' });
    if (res.ok) {
      return (await res.json()) as IrdCbmsGatewayConfig;
    }
  } catch {
    // Fallback if static preview without backend
  }
  return {
    environment: 'uat',
    endpointBase: 'https://cbapi.ird.gov.np',
    billEndpoint: 'https://cbapi.ird.gov.np/api/bill',
    billReturnEndpoint: 'https://cbapi.ird.gov.np/api/billreturn',
    credentialsConfigured: false,
    mode: 'uat_validation',
  };
}

export interface IrdCbmsSyncOutcome {
  success: boolean;
  updatedInvoice: Invoice;
  log: CbmsSubmissionLog;
  mode: 'uat' | 'production' | 'uat_validation';
  endpoint: '/api/bill' | '/api/billreturn';
  payload: IrdBillPayload | IrdBillReturnPayload;
}

export function isBrowserOnline(): boolean {
  if (typeof navigator === 'undefined') return true;
  return navigator.onLine !== false;
}

export function buildOfflineQueuedCbmsLog(
  inv: Invoice,
  profile?: WorkshopProfile,
  environment: 'uat' | 'production' = profile?.irdCbmsEnvironment || 'uat'
): CbmsSubmissionLog {
  const isCN = isCreditNoteInvoice(inv);
  const { endpoint, payload } = buildIrdCbmsPayload(inv, profile, environment, false);
  return {
    id: generateUniqueId('CBMS-Q'),
    timestamp: new Date().toISOString(),
    invoiceId: inv.id,
    invoiceNumber: inv.invoiceNumber,
    documentType: isCN ? 'Credit Note' : 'Tax Invoice',
    action: 'Sync',
    status: 'Pending Retry',
    httpStatus: 0,
    errorCode: 'OFFLINE_QUEUED',
    message: `Device offline — ${inv.invoiceNumber} queued for automatic IRD CBMS sync (isrealtime=false) when connection returns.`,
    endpoint,
    environment,
    rawResponseCode: 'OFFLINE_QUEUED',
    requestPayloadSummary: `${endpoint} · FY ${payload.fiscal_year} · PAN ${payload.seller_pan} · VAT NPR ${payload.vat} · Queued Offline`,
  };
}

export async function transmitDocumentToIrdCbms(
  inv: Invoice,
  profile?: WorkshopProfile,
  environment: 'uat' | 'production' = profile?.irdCbmsEnvironment || 'uat',
  isRealtime = !inv.cbmsQueuedAt
): Promise<IrdCbmsSyncOutcome> {
  const isCN = isCreditNoteInvoice(inv);
  const { endpoint, payload } = buildIrdCbmsPayload(inv, profile, environment, isRealtime);
  const proxyRoute = endpoint === '/api/billreturn' ? '/api/ird/cbms/sync-bill-return' : '/api/ird/cbms/sync-bill';
  const headers = await getOptionalAuthHeaders();

  let status: CbmsSubmissionLog['status'] = 'Failed';
  let httpStatus = 500;
  let cbmsAckNumber: string | undefined;
  let rawResponseCode = 'ERROR';
  let message = 'CBMS transmission failed.';
  let mode: 'uat' | 'production' | 'uat_validation' = environment;

  if (!isBrowserOnline()) {
    status = 'Pending Retry';
    httpStatus = 0;
    rawResponseCode = 'OFFLINE_QUEUED';
    message = `Offline — ${inv.invoiceNumber} queued for automatic CBMS sync when connectivity returns.`;
  } else {
    try {
      const res = await fetch(proxyRoute, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as {
        status?: CbmsSubmissionLog['status'];
        httpStatus?: number;
        cbmsAckNumber?: string;
        rawResponseCode?: string;
        message?: string;
        mode?: 'uat' | 'production' | 'uat_validation';
      };

      status = data.status || (res.ok ? 'Success' : 'Failed');
      httpStatus = data.httpStatus || res.status;
      cbmsAckNumber = data.cbmsAckNumber;
      rawResponseCode = data.rawResponseCode || String(httpStatus);
      message = data.message || (res.ok ? 'Transmitted to IRD CBMS.' : 'IRD CBMS rejected document.');
      mode = data.mode || environment;
    } catch {
      status = 'Pending Retry';
      httpStatus = 503;
      rawResponseCode = 'NETWORK_UNREACHABLE';
      message = `Server CBMS proxy unreachable for ${inv.invoiceNumber}. Queued for automatic retry.`;
    }
  }

  const success = status === 'Success';
  const syncedAt = new Date().toISOString();
  const fiscalYearTag = inv.fiscalYear || profile?.fiscalYear || '2083/84';
  const sellerPan = payload.seller_pan;

  const updatedInvoice: Invoice = success
    ? {
        ...inv,
        isLocked: true,
        cbmsStatus: 'Synced',
        isRealtimeSynced: isRealtime,
        irdSyncDetails: {
          isSynced: true,
          syncedAt,
          cbmsAckNumber: cbmsAckNumber || inv.irdSyncDetails?.cbmsAckNumber || `CBMS-${inv.invoiceNumber}`,
          fiscalYear: fiscalYearTag,
        },
        irdCompliance: {
          isTransmittedToCbms: true,
          cbmsSyncTimestamp: syncedAt,
          irdAcknowledgementCode: cbmsAckNumber || inv.irdCompliance?.irdAcknowledgementCode,
          fiscalYearTag,
          sellerPan,
        },
      }
    : {
        ...inv,
        isLocked: true,
        cbmsStatus: status === 'Pending Retry' ? 'Pending' : 'Failed',
        isRealtimeSynced: false,
        cbmsQueuedAt: inv.cbmsQueuedAt || syncedAt,
      };

  const log: CbmsSubmissionLog = {
    id: generateUniqueId('CBMS'),
    timestamp: syncedAt,
    invoiceId: inv.id,
    invoiceNumber: inv.invoiceNumber,
    documentType: isCN ? 'Credit Note' : 'Tax Invoice',
    action: inv.irdSyncDetails?.isSynced ? 'Verify' : 'Sync',
    status,
    cbmsAckNumber,
    httpStatus,
    errorCode: success ? undefined : rawResponseCode,
    message,
    endpoint,
    environment: mode,
    rawResponseCode,
    requestPayloadSummary: `${endpoint} · FY ${payload.fiscal_year} · PAN ${payload.seller_pan} · VAT NPR ${payload.vat} · ${isRealtime ? 'Real-Time' : 'Offline Replay'}`,
  };

  return {
    success,
    updatedInvoice,
    log,
    mode,
    endpoint,
    payload,
  };
}
