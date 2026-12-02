export function isWebAuthnSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.PublicKeyCredential !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    Boolean(navigator.credentials)
  );
}

export function base64UrlToUint8Array(b64url: string): Uint8Array<ArrayBuffer> {
  const padded = b64url.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64url.length + 3) % 4);
  const raw = window.atob(padded);
  const buffer = new ArrayBuffer(raw.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < raw.length; i++) {
    bytes[i] = raw.charCodeAt(i);
  }
  return bytes;
}

export function bufferToBase64Url(buf: ArrayBuffer | ArrayBufferView | null | undefined): string {
  if (!buf) return '';
  const bytes =
    buf instanceof ArrayBuffer
      ? new Uint8Array(buf)
      : new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return window.btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function isWebAuthnIframeBlockedError(err: unknown): boolean {
  const domName = (err as { name?: string })?.name || '';
  return (
    domName === 'SecurityError' ||
    (domName === 'NotAllowedError' && typeof window !== 'undefined' && window.self !== window.top)
  );
}

export interface ServerWebAuthnCreateOptions {
  challenge: string;
  rp: { name: string; id: string };
  user: { id: string; name: string; displayName: string };
  pubKeyCredParams: PublicKeyCredentialParameters[];
  timeout?: number;
  attestation?: AttestationConveyancePreference;
  authenticatorSelection?: AuthenticatorSelectionCriteria;
  excludeCredentials?: { id: string; type: 'public-key'; transports?: AuthenticatorTransport[] }[];
}

export interface SerializedWebAuthnRegistrationPayload {
  id: string;
  rawId: string;
  label: string;
  response: {
    clientDataJSON: string;
    attestationObject: string;
    transports: string[];
    publicKeySpkiBase64?: string;
  };
}

export async function executeWebAuthnRegistration(
  opts: ServerWebAuthnCreateOptions,
  label: string
): Promise<SerializedWebAuthnRegistrationPayload> {
  if (!isWebAuthnSupported()) {
    throw new Error('This browser does not support WebAuthn Passkeys.');
  }

  const publicKeyOptions: PublicKeyCredentialCreationOptions = {
    challenge: base64UrlToUint8Array(opts.challenge),
    rp: opts.rp,
    user: {
      id: base64UrlToUint8Array(opts.user.id),
      name: opts.user.name,
      displayName: opts.user.displayName,
    },
    pubKeyCredParams: opts.pubKeyCredParams,
    timeout: opts.timeout || 120000,
    attestation: opts.attestation || 'none',
    authenticatorSelection: opts.authenticatorSelection,
    excludeCredentials: (opts.excludeCredentials || []).map((c) => ({
      id: base64UrlToUint8Array(c.id),
      type: 'public-key',
      ...(c.transports ? { transports: c.transports } : {}),
    })),
  };

  const credential = (await navigator.credentials.create({
    publicKey: publicKeyOptions,
  })) as PublicKeyCredential | null;

  if (!credential) {
    throw new Error('Passkey creation was cancelled.');
  }

  const attResponse = credential.response as AuthenticatorAttestationResponse;
  const transports =
    typeof attResponse.getTransports === 'function' ? attResponse.getTransports() : ['internal'];
  const rawPubKey =
    typeof attResponse.getPublicKey === 'function' ? attResponse.getPublicKey() : null;

  return {
    id: credential.id,
    rawId: bufferToBase64Url(credential.rawId),
    label: label.trim().slice(0, 64) || 'Studio Passkey',
    response: {
      clientDataJSON: bufferToBase64Url(attResponse.clientDataJSON),
      attestationObject: bufferToBase64Url(attResponse.attestationObject),
      transports,
      ...(rawPubKey ? { publicKeySpkiBase64: bufferToBase64Url(rawPubKey) } : {}),
    },
  };
}

export interface ServerWebAuthnGetOptions {
  challenge: string;
  rpId: string;
  timeout?: number;
  userVerification?: UserVerificationRequirement;
  allowCredentials?: { id: string; type: 'public-key'; transports?: AuthenticatorTransport[] }[];
}

export interface SerializedWebAuthnAssertionPayload {
  id: string;
  rawId: string;
  response: {
    clientDataJSON: string;
    authenticatorData: string;
    signature: string;
    userHandle: string | null;
  };
}

export async function executeWebAuthnAssertion(
  opts: ServerWebAuthnGetOptions
): Promise<SerializedWebAuthnAssertionPayload> {
  if (!isWebAuthnSupported()) {
    throw new Error('This browser does not support WebAuthn Passkeys.');
  }

  const assertion = (await navigator.credentials.get({
    publicKey: {
      challenge: base64UrlToUint8Array(opts.challenge),
      rpId: opts.rpId,
      timeout: opts.timeout || 120000,
      userVerification: opts.userVerification || 'required',
      ...(opts.allowCredentials && opts.allowCredentials.length > 0
        ? {
            allowCredentials: opts.allowCredentials.map((c) => ({
              id: base64UrlToUint8Array(c.id),
              type: 'public-key',
              ...(c.transports ? { transports: c.transports } : {}),
            })),
          }
        : {}),
    },
  })) as PublicKeyCredential | null;

  if (!assertion) {
    throw new Error('Passkey verification was cancelled.');
  }

  const assertRes = assertion.response as AuthenticatorAssertionResponse;
  return {
    id: assertion.id,
    rawId: bufferToBase64Url(assertion.rawId),
    response: {
      clientDataJSON: bufferToBase64Url(assertRes.clientDataJSON),
      authenticatorData: bufferToBase64Url(assertRes.authenticatorData),
      signature: bufferToBase64Url(assertRes.signature),
      userHandle: assertRes.userHandle ? bufferToBase64Url(assertRes.userHandle) : null,
    },
  };
}
