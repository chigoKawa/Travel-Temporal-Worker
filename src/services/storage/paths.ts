const BASE_PREFIX = process.env.S3_BASE_PREFIX || '';

function joinPrefix(...parts: string[]): string {
  const clean = parts
    .filter(Boolean)
    .map((p) => p.replace(/^\/+|\/+$/g, ''))
    .filter((p) => p.length > 0);
  return clean.join('/') + (clean.length && clean[clean.length - 1].includes('.') ? '' : '/');
}

export function getBasePrefix(): string {
  const p = BASE_PREFIX.trim();
  if (!p) return '';
  return p.endsWith('/') ? p : p + '/';
}

// product can be 'flights' | 'hotels' | ...; default 'flights' for v1
export function getVoucherKey(bookingId: number | string, itemId: number | string, product: string = 'flights'): string {
  const base = getBasePrefix();
  const prefix = joinPrefix(base, 'bookings', product, String(bookingId), String(itemId));
  return `${prefix}voucher.pdf`;
}
