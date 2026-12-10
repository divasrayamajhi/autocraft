import { Customer } from '../types';

const UID_PREFIX = 'ACP-UID-';

function hashToFiveDigits(seed: string): string {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const num = (Math.abs(hash) % 90000) + 10000;
  return String(num);
}

/**
 * Generates a unique, human-readable Passenger / Customer UID (e.g. ACP-UID-10001)
 * avoiding collisions with all existing customers in the tenant workspace.
 */
export function generatePassengerUid(
  existingCustomers: Array<Pick<Customer, 'customerUid'>> = []
): string {
  const existingSet = new Set(
    (existingCustomers || [])
      .map((c) => (c?.customerUid || '').trim().toUpperCase())
      .filter(Boolean)
  );

  let maxSeq = 10000;
  for (const uid of existingSet) {
    const match = uid.match(/^ACP-UID-(\d+)$/);
    if (match) {
      const n = parseInt(match[1], 10);
      if (Number.isFinite(n) && n > maxSeq) {
        maxSeq = n;
      }
    }
  }

  let candidate = `${UID_PREFIX}${String(maxSeq + 1).padStart(5, '0')}`;
  let attempts = 0;
  while (existingSet.has(candidate) && attempts < 1000) {
    maxSeq += 1;
    candidate = `${UID_PREFIX}${String(maxSeq + 1).padStart(5, '0')}`;
    attempts += 1;
  }

  if (existingSet.has(candidate)) {
    const rand = String(Math.floor(100000 + Math.random() * 899999));
    return `${UID_PREFIX}${rand}`;
  }

  return candidate;
}

/**
 * Ensures a customer object always has a stable `customerUid`.
 * Preserves existing UIDs untouched; derives a deterministic fallback for legacy records.
 */
export function ensureCustomerUid<T extends Partial<Customer>>(customer: T): T {
  if (!customer) return customer;
  const existing = typeof customer.customerUid === 'string' ? customer.customerUid.trim() : '';
  if (existing) {
    return existing === customer.customerUid ? customer : { ...customer, customerUid: existing };
  }
  const seed = `${customer.id || ''}|${customer.phone || ''}|${customer.name || 'CUSTOMER'}`;
  return {
    ...customer,
    customerUid: `${UID_PREFIX}${hashToFiveDigits(seed)}`,
  };
}

/**
 * Compresses an uploaded vehicle image file into a lightweight JPEG Data URL
 * suitable for Customer Garage profiles and Firestore persistence.
 */
export function compressVehicleImageFile(
  file: File,
  maxDimension = 960,
  quality = 0.78
): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file) {
      reject(new Error('No image file provided.'));
      return;
    }
    if (!file.type.startsWith('image/')) {
      reject(new Error('Please select a valid image file (JPG, PNG, or WebP).'));
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      reject(new Error('Image exceeds the 10 MB upload limit.'));
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.onload = () => {
      const rawDataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!rawDataUrl) {
        reject(new Error('Empty image data.'));
        return;
      }

      if (typeof Image === 'undefined' || typeof document === 'undefined') {
        resolve(rawDataUrl);
        return;
      }

      const img = new Image();
      img.onerror = () => reject(new Error('Unable to decode image file.'));
      img.onload = () => {
        try {
          let width = img.naturalWidth || img.width;
          let height = img.naturalHeight || img.height;

          if (width > maxDimension || height > maxDimension) {
            const ratio = Math.min(maxDimension / width, maxDimension / height);
            width = Math.max(1, Math.round(width * ratio));
            height = Math.max(1, Math.round(height * ratio));
          }

          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(rawDataUrl);
            return;
          }
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, width, height);
          ctx.drawImage(img, 0, 0, width, height);
          const compressed = canvas.toDataURL('image/jpeg', quality);
          resolve(compressed);
        } catch {
          resolve(rawDataUrl);
        }
      };
      img.src = rawDataUrl;
    };
    reader.readAsDataURL(file);
  });
}
