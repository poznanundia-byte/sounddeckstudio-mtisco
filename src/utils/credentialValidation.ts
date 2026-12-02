export type OAuthVaultSuite = 'spotify' | 'meta' | 'youtube' | 'x' | 'tiktok';

export type CredentialFieldKind = 'clientId' | 'clientSecret' | 'apiKey';

export interface FieldFormatRule {
  label: string;
  placeholder: string;
  formatSummary: string;
  exampleMask: string;
  minLength: number;
  maxLength: number;
  pattern: RegExp;
  errorHint: string;
}

export interface CredentialServiceSpec {
  suite: OAuthVaultSuite;
  name: string;
  shortLabel: string;
  subtitle: string;
  developerPortalUrl: string;
  portalName: string;
  clientId: FieldFormatRule;
  clientSecret: FieldFormatRule;
  apiKey: FieldFormatRule;
}

export interface FieldValidationResult {
  field: CredentialFieldKind;
  provided: boolean;
  valid: boolean;
  normalizedValue: string;
  length: number;
  message: string;
  checks: Array<{
    id: string;
    label: string;
    passed: boolean;
  }>;
}

export interface SuiteCredentialValidationResult {
  suite: OAuthVaultSuite;
  valid: boolean;
  hasAnyInput: boolean;
  summary: string;
  fields: Record<CredentialFieldKind, FieldValidationResult>;
  crossFieldErrors: string[];
}

const URL_LIKE_RE = /^https?:\/\//i;
const WHITESPACE_RE = /\s/;
const PRINTABLE_ASCII_RE = /^[\x21-\x7E]+$/;
const PLACEHOLDER_RE =
  /^(your[_-]|paste[_-]|enter[_-]|example|placeholder|changeme|dummy|sample|undefined|null|none|client[_-]?id|client[_-]?secret|api[_-]?key)/i;

export const CREDENTIAL_SERVICE_SPECS: Record<OAuthVaultSuite, CredentialServiceSpec> = {
  spotify: {
    suite: 'spotify',
    name: 'Spotify for Developers',
    shortLabel: 'Spotify',
    subtitle: 'Artist Catalog, Top Tracks & OAuth Sync',
    developerPortalUrl: 'https://developer.spotify.com/dashboard',
    portalName: 'Spotify Developer Dashboard',
    clientId: {
      label: 'Spotify Client ID',
      placeholder: 'Paste 32-character hexadecimal Client ID',
      formatSummary: '32 hexadecimal characters (0-9, a-f)',
      exampleMask: '32 hex chars (e.g. a1b2c3...90ef)',
      minLength: 32,
      maxLength: 32,
      pattern: /^[a-fA-F0-9]{32}$/,
      errorHint:
        'Spotify Client ID must be an exact 32-character hexadecimal string from your Spotify App Settings.',
    },
    clientSecret: {
      label: 'Spotify Client Secret',
      placeholder: 'Paste 32-character hexadecimal Client Secret',
      formatSummary: '32 hexadecimal characters (0-9, a-f)',
      exampleMask: '32 hex chars',
      minLength: 32,
      maxLength: 32,
      pattern: /^[a-fA-F0-9]{32}$/,
      errorHint:
        'Spotify Client Secret must be an exact 32-character hexadecimal string from your Spotify App Settings.',
    },
    apiKey: {
      label: 'Spotify API / App Token (Optional)',
      placeholder: 'Paste supplementary Spotify API token (optional)',
      formatSummary: '16–256 non-whitespace ASCII characters',
      exampleMask: '16+ ASCII token chars',
      minLength: 16,
      maxLength: 256,
      pattern: /^[!-~]{16,256}$/,
      errorHint: 'Spotify API / App Token must be 16–256 non-whitespace characters.',
    },
  },
  meta: {
    suite: 'meta',
    name: 'Meta Developers (FB · IG · WA)',
    shortLabel: 'Meta',
    subtitle: 'Facebook Pages, Instagram Graph & WhatsApp Business',
    developerPortalUrl: 'https://developers.facebook.com/apps/',
    portalName: 'Meta for Developers',
    clientId: {
      label: 'Meta App ID (Client ID)',
      placeholder: 'Paste numeric Meta App ID (10–24 digits)',
      formatSummary: '10–24 numeric digits (0-9)',
      exampleMask: '15–16 digit numeric App ID',
      minLength: 10,
      maxLength: 24,
      pattern: /^\d{10,24}$/,
      errorHint:
        'Meta App ID must contain 10 to 24 numeric digits only (found in App Dashboard > Basic Settings).',
    },
    clientSecret: {
      label: 'Meta App Secret (Client Secret)',
      placeholder: 'Paste 32-character hexadecimal App Secret',
      formatSummary: '32 hexadecimal characters (0-9, a-f)',
      exampleMask: '32 hex chars',
      minLength: 32,
      maxLength: 32,
      pattern: /^[a-fA-F0-9]{32}$/,
      errorHint:
        'Meta App Secret must be a 32-character hexadecimal string from Meta App Basic Settings.',
    },
    apiKey: {
      label: 'Meta Graph / API Key (Optional)',
      placeholder: 'Paste Graph token (e.g. EAA...) or App API key',
      formatSummary: '16–256 non-whitespace ASCII characters',
      exampleMask: 'EAA... or App API token',
      minLength: 16,
      maxLength: 256,
      pattern: /^[!-~]{16,256}$/,
      errorHint: 'Meta Graph / API Key must be 16–256 non-whitespace characters.',
    },
  },
  youtube: {
    suite: 'youtube',
    name: 'YouTube / Google Cloud',
    shortLabel: 'YouTube',
    subtitle: 'Channel Profile, Uploads & Data API v3',
    developerPortalUrl: 'https://console.cloud.google.com/apis/credentials',
    portalName: 'Google Cloud Credentials',
    clientId: {
      label: 'Google OAuth Client ID',
      placeholder: '1234567890-abc...apps.googleusercontent.com',
      formatSummary: 'Must end with .apps.googleusercontent.com',
      exampleMask: '...apps.googleusercontent.com',
      minLength: 28,
      maxLength: 160,
      pattern: /^[0-9A-Za-z._-]{8,120}\.apps\.googleusercontent\.com$/,
      errorHint:
        'Google / YouTube OAuth Client ID must end with .apps.googleusercontent.com.',
    },
    clientSecret: {
      label: 'Google OAuth Client Secret',
      placeholder: 'GOCSPX-... or 24+ char Google secret',
      formatSummary: 'Starts with GOCSPX- (or 24–128 char token)',
      exampleMask: 'GOCSPX-...',
      minLength: 20,
      maxLength: 128,
      pattern: /^(GOCSPX-[A-Za-z0-9_-]{16,80}|[A-Za-z0-9._-]{24,128})$/,
      errorHint:
        'Google Client Secret must start with GOCSPX- or be a valid 24–128 character secret string.',
    },
    apiKey: {
      label: 'YouTube Data API v3 Key (Optional)',
      placeholder: 'AIzaSy... (39-character Google API key)',
      formatSummary: 'Starts with AIza (34–48 characters)',
      exampleMask: 'AIzaSy... (39 chars)',
      minLength: 34,
      maxLength: 48,
      pattern: /^AIza[0-9A-Za-z_-]{30,44}$/,
      errorHint:
        'YouTube Data API v3 Key must start with "AIza" followed by 30–44 valid characters.',
    },
  },
  x: {
    suite: 'x',
    name: 'X (Twitter) Developer Portal',
    shortLabel: 'X (Twitter)',
    subtitle: 'OAuth 2.0 Handle & Post Feed Sync',
    developerPortalUrl: 'https://developer.x.com/en/portal/dashboard',
    portalName: 'X Developer Portal',
    clientId: {
      label: 'X OAuth 2.0 Client ID',
      placeholder: 'Paste X OAuth 2.0 Client ID (18–96 chars)',
      formatSummary: '18–96 Base64/alphanumeric characters',
      exampleMask: '20–36 char OAuth 2.0 ID',
      minLength: 18,
      maxLength: 96,
      pattern: /^[a-zA-Z0-9._=-]{18,96}$/,
      errorHint:
        'X OAuth 2.0 Client ID must be 18–96 alphanumeric, underscore, dot, hyphen, or "=" characters.',
    },
    clientSecret: {
      label: 'X OAuth 2.0 Client Secret',
      placeholder: 'Paste X OAuth 2.0 Client Secret (24–128 chars)',
      formatSummary: '24–128 non-whitespace ASCII characters',
      exampleMask: '24+ char secret string',
      minLength: 24,
      maxLength: 128,
      pattern: /^[!-~]{24,128}$/,
      errorHint: 'X Client Secret must be 24–128 non-whitespace ASCII characters.',
    },
    apiKey: {
      label: 'X API Key / Bearer Token (Optional)',
      placeholder: 'Paste X API Key or Bearer token',
      formatSummary: '20–256 non-whitespace ASCII characters',
      exampleMask: '20+ ASCII token chars',
      minLength: 20,
      maxLength: 256,
      pattern: /^[!-~]{20,256}$/,
      errorHint: 'X API Key / Bearer Token must be 20–256 non-whitespace ASCII characters.',
    },
  },
  tiktok: {
    suite: 'tiktok',
    name: 'TikTok for Developers',
    shortLabel: 'TikTok',
    subtitle: 'Login Kit & Creator Video Sync',
    developerPortalUrl: 'https://developers.tiktok.com/apps/',
    portalName: 'TikTok for Developers',
    clientId: {
      label: 'TikTok Client Key',
      placeholder: 'Paste TikTok Client Key (12–48 chars)',
      formatSummary: '12–48 alphanumeric characters (e.g. aw...)',
      exampleMask: '12–48 alphanumeric chars',
      minLength: 12,
      maxLength: 48,
      pattern: /^[a-zA-Z0-9_-]{12,48}$/,
      errorHint: 'TikTok Client Key must be 12–48 alphanumeric, "_" or "-" characters.',
    },
    clientSecret: {
      label: 'TikTok Client Secret',
      placeholder: 'Paste TikTok Client Secret (20–128 chars)',
      formatSummary: '20–128 non-whitespace ASCII characters',
      exampleMask: '20+ char secret string',
      minLength: 20,
      maxLength: 128,
      pattern: /^[!-~]{20,128}$/,
      errorHint: 'TikTok Client Secret must be 20–128 non-whitespace ASCII characters.',
    },
    apiKey: {
      label: 'TikTok API Key (Optional)',
      placeholder: 'Paste supplementary TikTok API Key',
      formatSummary: '16–256 non-whitespace ASCII characters',
      exampleMask: '16+ ASCII token chars',
      minLength: 16,
      maxLength: 256,
      pattern: /^[!-~]{16,256}$/,
      errorHint: 'TikTok API Key must be 16–256 non-whitespace ASCII characters.',
    },
  },
};

export const CREDENTIAL_SERVICE_LIST: CredentialServiceSpec[] = [
  CREDENTIAL_SERVICE_SPECS.spotify,
  CREDENTIAL_SERVICE_SPECS.meta,
  CREDENTIAL_SERVICE_SPECS.youtube,
  CREDENTIAL_SERVICE_SPECS.x,
  CREDENTIAL_SERVICE_SPECS.tiktok,
];

export function stripSurroundingQuotes(raw: string): string {
  return raw.trim().replace(/^['"]+|['"]+$/g, '');
}

export function validateCredentialField(
  suite: OAuthVaultSuite,
  field: CredentialFieldKind,
  rawValue: string
): FieldValidationResult {
  const spec = CREDENTIAL_SERVICE_SPECS[suite];
  const rule = spec[field];
  const trimmed = stripSurroundingQuotes(rawValue);

  if (!trimmed) {
    return {
      field,
      provided: false,
      valid: true,
      normalizedValue: '',
      length: 0,
      message: `${rule.label} is empty.`,
      checks: [],
    };
  }

  const noUrl = !URL_LIKE_RE.test(trimmed);
  const noWhitespace = !WHITESPACE_RE.test(trimmed) && PRINTABLE_ASCII_RE.test(trimmed);
  const notPlaceholder = !PLACEHOLDER_RE.test(trimmed);
  const validLength = trimmed.length >= rule.minLength && trimmed.length <= rule.maxLength;
  const matchesPattern = rule.pattern.test(trimmed);

  const checks = [
    {
      id: 'hygiene',
      label: 'No URLs, spaces, or placeholder text',
      passed: noUrl && noWhitespace && notPlaceholder,
    },
    {
      id: 'length',
      label:
        rule.minLength === rule.maxLength
          ? `Exact length (${rule.minLength} chars)`
          : `Length ${rule.minLength}–${rule.maxLength} chars`,
      passed: validLength,
    },
    {
      id: 'pattern',
      label: `${spec.shortLabel} ${
        field === 'clientId' ? 'ID' : field === 'clientSecret' ? 'Secret' : 'Key'
      } format (${rule.formatSummary})`,
      passed: matchesPattern,
    },
  ];

  let message = `${rule.label} format verified.`;
  if (!noUrl) {
    message = `${rule.label} cannot be a URL — paste the raw developer key, not a redirect URI.`;
  } else if (!noWhitespace) {
    message = `${rule.label} contains whitespace or invalid control characters.`;
  } else if (!notPlaceholder) {
    message = `${rule.label} appears to be placeholder text — paste your real credential.`;
  } else if (!validLength || !matchesPattern) {
    message = rule.errorHint;
  }

  const valid = noUrl && noWhitespace && notPlaceholder && validLength && matchesPattern;

  return {
    field,
    provided: true,
    valid,
    normalizedValue: trimmed,
    length: trimmed.length,
    message,
    checks,
  };
}

export function validateCredentialSuite(
  suite: OAuthVaultSuite,
  values: {
    clientId: string;
    clientSecret: string;
    apiKey?: string;
  },
  options?: {
    requirePairOrExistingSecret?: boolean;
    hasExistingClientId?: boolean;
    hasExistingClientSecret?: boolean;
  }
): SuiteCredentialValidationResult {
  const idRes = validateCredentialField(suite, 'clientId', values.clientId);
  const secretRes = validateCredentialField(suite, 'clientSecret', values.clientSecret);
  const apiKeyRes = validateCredentialField(suite, 'apiKey', values.apiKey || '');

  const crossFieldErrors: string[] = [];
  const hasAnyInput = idRes.provided || secretRes.provided || apiKeyRes.provided;

  if (!hasAnyInput) {
    crossFieldErrors.push(
      `Enter at least a ${CREDENTIAL_SERVICE_SPECS[suite].clientId.label} and ${CREDENTIAL_SERVICE_SPECS[suite].clientSecret.label} (or an API Key) before verifying.`
    );
  }

  if (
    idRes.provided &&
    secretRes.provided &&
    idRes.normalizedValue === secretRes.normalizedValue
  ) {
    crossFieldErrors.push(
      'Client ID and Client Secret cannot be the exact same string. Paste your distinct Client Secret.'
    );
  }

  if (
    options?.requirePairOrExistingSecret &&
    idRes.provided &&
    !secretRes.provided &&
    !apiKeyRes.provided &&
    !options?.hasExistingClientSecret
  ) {
    crossFieldErrors.push(
      `${CREDENTIAL_SERVICE_SPECS[suite].shortLabel} requires your Client Secret alongside the Client ID (or an API Key) to complete encrypted vault verification.`
    );
  }

  if (
    options?.requirePairOrExistingSecret &&
    secretRes.provided &&
    !idRes.provided &&
    !options?.hasExistingClientId
  ) {
    crossFieldErrors.push(
      `Include your ${CREDENTIAL_SERVICE_SPECS[suite].clientId.label} when saving a new Client Secret.`
    );
  }

  const allFieldsValid = idRes.valid && secretRes.valid && apiKeyRes.valid;
  const valid = hasAnyInput && allFieldsValid && crossFieldErrors.length === 0;

  let summary = '';
  if (!hasAnyInput) {
    summary = 'Paste credentials to run format verification.';
  } else if (valid) {
    const verifiedParts: string[] = [];
    if (idRes.provided) verifiedParts.push('Client ID');
    if (secretRes.provided) verifiedParts.push('Client Secret');
    if (apiKeyRes.provided) verifiedParts.push('API Key');
    summary = `Format verified for ${CREDENTIAL_SERVICE_SPECS[suite].shortLabel} (${verifiedParts.join(' + ')}). Ready to encrypt & save to Firebase.`;
  } else {
    summary =
      crossFieldErrors[0] ||
      (!idRes.valid ? idRes.message : !secretRes.valid ? secretRes.message : apiKeyRes.message);
  }

  return {
    suite,
    valid,
    hasAnyInput,
    summary,
    fields: {
      clientId: idRes,
      clientSecret: secretRes,
      apiKey: apiKeyRes,
    },
    crossFieldErrors,
  };
}
