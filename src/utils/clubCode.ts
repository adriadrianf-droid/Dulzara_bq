/**
 * Club Dulzara code helpers (pure, zero network).
 * The store never validates or burns these codes: they are only attached to the
 * WhatsApp order so the owner validates them when confirming payment.
 */
export const CLUB_CODE_REGEX = /^[A-Z0-9-]{3,32}$/;

export type ClubCodeKind = 'canje' | 'bestie' | 'dul' | 'reference';

export interface ParsedClubCode {
  code: string;
  kind: ClubCodeKind;
  label: string;
  helperText: string;
}

export function normalizeClubCode(raw: string): string {
  return String(raw || '').trim().toUpperCase().replace(/\s+/g, '');
}

export function parseClubDulzaraCode(raw: string): ParsedClubCode | null {
  const code = normalizeClubCode(raw);
  if (!CLUB_CODE_REGEX.test(code)) return null;
  if (code.startsWith('CANJE-')) {
    return {
      code,
      kind: 'canje',
      label: 'Canje Club Dulzara',
      helperText: 'Se adjuntará en tu pedido de WhatsApp para validarlo antes del pago (no se quema ahora).',
    };
  }
  if (code.startsWith('BESTIE-')) {
    return {
      code,
      kind: 'bestie',
      label: 'Código Bestie Club Dulzara',
      helperText: 'Se adjuntará en tu pedido de WhatsApp para aplicarlo al confirmar tu compra.',
    };
  }
  if (code.startsWith('DUL-')) {
    return {
      code,
      kind: 'dul',
      label: 'Código de referida Club Dulzara',
      helperText: 'Se adjuntará en tu pedido de WhatsApp para registrarlo con tu compra.',
    };
  }
  return {
    code,
    kind: 'reference',
    label: 'Código promocional / referencia',
    helperText: 'Se adjuntará en tu pedido de WhatsApp para que Dulzara lo valide al confirmar.',
  };
}
