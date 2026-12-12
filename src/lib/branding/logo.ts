const SAFE_DATA_IMAGE_REGEX =
  /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i;

const MAX_LOGO_LENGTH = 450_000;

export function sanitizeLogoDataUrl(raw: unknown): {
  valid: boolean;
  value: string | null;
  error?: string;
} {
  if (raw === null || raw === undefined || raw === '') {
    return { valid: true, value: null };
  }

  if (typeof raw !== 'string') {
    return {
      valid: false,
      value: null,
      error: 'Formato de imagem inválido para o logotipo.',
    };
  }

  const trimmed = raw.trim();
  if (!trimmed) {
    return { valid: true, value: null };
  }

  if (trimmed.length > MAX_LOGO_LENGTH) {
    return {
      valid: false,
      value: null,
      error: 'A imagem do logotipo excede o tamanho máximo permitido (250 KB).',
    };
  }

  if (SAFE_DATA_IMAGE_REGEX.test(trimmed)) {
    return { valid: true, value: trimmed };
  }

  return {
    valid: false,
    value: null,
    error: 'Use uma imagem PNG, JPG ou WEBP válida para o logotipo.',
  };
}

export function getSafeLogoSrc(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_LOGO_LENGTH) return null;
  if (SAFE_DATA_IMAGE_REGEX.test(trimmed)) return trimmed;
  return null;
}

export function getInitials(name: string | null | undefined): string {
  const clean = (name ?? '').trim();
  if (!clean) return 'IA';
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[parts.length - 1][0] ?? ''}`.toUpperCase();
}
