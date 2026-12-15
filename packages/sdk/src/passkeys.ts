import { base64UrlDecode, base64UrlEncode, bytesToHex, randomBytes } from './bytes';
import { attestationObjectToXY, parseDerSignature, spkiToXY, toWebAuthnAuth, type WebAuthnAuth } from './webauthn-encoding';
import type { Hex } from 'viem';

export class PasskeyError extends Error {
  constructor(
    public readonly code: 'unsupported' | 'cancelled' | 'not-allowed' | 'invalid-domain' | 'failed',
    message: string,
  ) {
    super(message);
    this.name = 'PasskeyError';
  }
}

export interface CreatedPasskey {
  credentialId: string; // base64url
  x: bigint;
  y: bigint;
  /** Hex of the 32 or 20 byte user handle stored in the credential. */
  userHandle: Hex;
}

export interface PasskeyAssertion {
  credentialId: string;
  userHandle: Hex | null;
  auth: WebAuthnAuth;
  raw: { authenticatorData: Uint8Array; clientDataJSON: Uint8Array; signatureDer: Uint8Array };
}

export function passkeysSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    window.isSecureContext &&
    typeof window.PublicKeyCredential === 'function' &&
    !!navigator.credentials
  );
}

function mapError(e: unknown): PasskeyError {
  const err = e as { name?: string; message?: string };
  if (err?.name === 'NotAllowedError' || err?.name === 'AbortError') {
    return new PasskeyError('cancelled', 'The fingerprint, face or PIN prompt was cancelled or timed out. Nothing was signed.');
  }
  if (err?.name === 'SecurityError') {
    return new PasskeyError('invalid-domain', 'This website address cannot use passkeys. Use the official HTTPS address.');
  }
  if (err?.name === 'InvalidStateError') {
    return new PasskeyError('not-allowed', 'A passkey for this account already exists on this device.');
  }
  if (err?.name === 'NotSupportedError') {
    return new PasskeyError('unsupported', 'This device or browser does not support the required passkey type (P-256).');
  }
  return new PasskeyError('failed', err?.message || 'The passkey operation failed.');
}

/**
 * Creates a discoverable P-256 passkey bound to `rpId` with user verification required.
 * No attestation is requested; only the public key is used (to register it on chain).
 */
export async function createPasskey(opts: {
  rpId: string;
  rpName: string;
  userName: string;
  userDisplayName: string;
  userHandle: Uint8Array;
  excludeCredentialIds?: string[];
}): Promise<CreatedPasskey> {
  if (!passkeysSupported()) throw new PasskeyError('unsupported', 'Passkeys need a secure (HTTPS) page in a supported browser.');
  let cred: PublicKeyCredential | null;
  try {
    cred = (await navigator.credentials.create({
      publicKey: {
        // Prefer this device's own unlock (Windows Hello PIN / fingerprint / face, or the phone's screen
        // lock) over the external security-key screen. A hint only: people can still pick a phone or key.
        hints: ['client-device'],
        rp: { id: opts.rpId, name: opts.rpName },
        user: { id: opts.userHandle as BufferSource, name: opts.userName, displayName: opts.userDisplayName },
        challenge: randomBytes(32) as BufferSource,
        pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
        authenticatorSelection: { residentKey: 'required', requireResidentKey: true, userVerification: 'required' },
        attestation: 'none',
        timeout: 120_000,
        excludeCredentials: (opts.excludeCredentialIds ?? []).map((id) => ({
          type: 'public-key' as const,
          id: base64UrlDecode(id) as BufferSource,
        })),
      } as PublicKeyCredentialCreationOptions,
    })) as PublicKeyCredential | null;
  } catch (e) {
    throw mapError(e);
  }
  if (!cred) throw new PasskeyError('cancelled', 'No passkey was created.');
  const resp = cred.response as AuthenticatorAttestationResponse;
  let xy: { x: bigint; y: bigint };
  const spki = typeof resp.getPublicKey === 'function' ? resp.getPublicKey() : null;
  if (spki) {
    if (typeof resp.getPublicKeyAlgorithm === 'function' && resp.getPublicKeyAlgorithm() !== -7) {
      throw new PasskeyError('unsupported', 'The authenticator did not create a P-256 key.');
    }
    xy = spkiToXY(new Uint8Array(spki));
  } else {
    xy = attestationObjectToXY(new Uint8Array(resp.attestationObject));
  }
  return {
    credentialId: base64UrlEncode(new Uint8Array(cred.rawId)),
    x: xy.x,
    y: xy.y,
    userHandle: bytesToHex(opts.userHandle),
  };
}

/** Asks the authenticator to sign `challenge` (a UserOperation hash) with user verification. */
export async function signWithPasskey(opts: {
  rpId: string;
  challenge: Uint8Array;
  credentialIds?: string[];
}): Promise<PasskeyAssertion> {
  if (!passkeysSupported()) throw new PasskeyError('unsupported', 'Passkeys need a secure (HTTPS) page in a supported browser.');
  let cred: PublicKeyCredential | null;
  try {
    cred = (await navigator.credentials.get({
      publicKey: {
        // Same preference when signing: this device's PIN / fingerprint / face first.
        hints: ['client-device'],
        rpId: opts.rpId,
        challenge: opts.challenge as BufferSource,
        userVerification: 'required',
        timeout: 120_000,
        allowCredentials: (opts.credentialIds ?? []).map((id) => ({
          type: 'public-key' as const,
          id: base64UrlDecode(id) as BufferSource,
        })),
      } as PublicKeyCredentialRequestOptions,
    })) as PublicKeyCredential | null;
  } catch (e) {
    throw mapError(e);
  }
  if (!cred) throw new PasskeyError('cancelled', 'Nothing was signed.');
  const resp = cred.response as AuthenticatorAssertionResponse;
  const raw = {
    authenticatorData: new Uint8Array(resp.authenticatorData),
    clientDataJSON: new Uint8Array(resp.clientDataJSON),
    signatureDer: new Uint8Array(resp.signature),
  };
  return {
    credentialId: base64UrlEncode(new Uint8Array(cred.rawId)),
    userHandle: resp.userHandle ? bytesToHex(new Uint8Array(resp.userHandle)) : null,
    auth: toWebAuthnAuth(raw),
    raw,
  };
}

/**
 * Verifies a raw assertion against a known public key with WebCrypto. Used by the Exit Portal to
 * confirm the unlocked credential really is the EXIT key registered on chain, before signing anything.
 */
export async function verifyAssertionLocally(
  raw: PasskeyAssertion['raw'],
  x: bigint,
  y: bigint,
): Promise<boolean> {
  const toBytes32 = (n: bigint) => {
    const out = new Uint8Array(32);
    for (let i = 31; i >= 0; i--) {
      out[i] = Number(n & 0xffn);
      n >>= 8n;
    }
    return out;
  };
  const point = new Uint8Array(65);
  point[0] = 4;
  point.set(toBytes32(x), 1);
  point.set(toBytes32(y), 33);
  const key = await crypto.subtle.importKey('raw', point as BufferSource, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  const clientHash = new Uint8Array(await crypto.subtle.digest('SHA-256', raw.clientDataJSON as BufferSource));
  const msg = new Uint8Array(raw.authenticatorData.length + 32);
  msg.set(raw.authenticatorData);
  msg.set(clientHash, raw.authenticatorData.length);
  // WebCrypto wants IEEE P1363 (r||s), not DER.
  const { r, s } = parseDerSignature(raw.signatureDer);
  const sig = new Uint8Array(64);
  sig.set(toBytes32(r));
  sig.set(toBytes32(s), 32);
  return crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, sig as BufferSource, msg as BufferSource);
}
