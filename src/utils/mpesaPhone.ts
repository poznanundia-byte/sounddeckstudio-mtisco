/**
 * Normalizes Kenyan Safaricom M-Pesa phone numbers into the 12-digit E.164 format
 * expected by Safaricom Daraja (e.g. 2547XXXXXXXX or 2541XXXXXXXX).
 *
 * Accepts:
 * - 07XXXXXXXX / 01XXXXXXXX (10 digits)
 * - +2547XXXXXXXX / +2541XXXXXXXX
 * - 2547XXXXXXXX / 2541XXXXXXXX (12 digits)
 * - +25407XXXXXXXX / +25401XXXXXXXX (accidental leading 0 after country code)
 * - 7XXXXXXXX / 1XXXXXXXX (9 digits)
 */
export function normalizeKenyanMpesaPhone(rawPhone?: string | null): string | null {
  const digits = (rawPhone || '').trim().replace(/[^0-9]/g, '');
  if (!digits) return null;

  if (/^254[17]\d{8}$/.test(digits)) {
    return digits;
  }
  if (/^2540[17]\d{8}$/.test(digits)) {
    return `254${digits.slice(4)}`;
  }
  if (/^0[17]\d{8}$/.test(digits)) {
    return `254${digits.slice(1)}`;
  }
  if (/^[17]\d{8}$/.test(digits)) {
    return `254${digits}`;
  }

  return null;
}

export const MPESA_PHONE_HINT =
  'Enter a valid Safaricom M-Pesa number starting with 07, 01, or +254 (e.g. 0712345678, 0142590695, or +254142590695).';
