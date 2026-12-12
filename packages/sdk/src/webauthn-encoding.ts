import { encodeAbiParameters, type Hex } from 'viem';
import { bytesToBigInt, bytesToHex, indexOfBytes } from './bytes';

export const P256_N = 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n;

/** Parses an ASN.1 DER ECDSA signature (SEQUENCE { INTEGER r, INTEGER s }). */
export function parseDerSignature(der: Uint8Array): { r: bigint; s: bigint } {
  let p = 0;
  const expect = (tag: number) => {
    if (der[p] !== tag) throw new Error('bad DER signature');
    p++;
  };
  const readLen = (): number => {
    const first = der[p++];
    if (first === undefined) throw new Error('bad DER length');
    if (first < 0x80) return first;
    const n = first & 0x7f;
    let len = 0;
    for (let i = 0; i < n; i++) len = (len << 8) | (der[p++] ?? 0);
    return len;
  };
  expect(0x30);
  readLen();
  expect(0x02);
  const rLen = readLen();
  const r = bytesToBigInt(der.slice(p, p + rLen));
  p += rLen;
  expect(0x02);
  const sLen = readLen();
  const s = bytesToBigInt(der.slice(p, p + sLen));
  return { r, s };
}

/** The account (webauthn-sol) rejects high-s signatures; flip to the equivalent low-s form. */
export function normalizeS(s: bigint): bigint {
  return s > P256_N / 2n ? P256_N - s : s;
}

/**
 * Extracts the uncompressed P-256 point from a SubjectPublicKeyInfo DER (what
 * AuthenticatorAttestationResponse.getPublicKey() returns for ES256).
 */
export function spkiToXY(spki: Uint8Array): { x: bigint; y: bigint } {
  // The point is the last 65 bytes: 0x04 || X(32) || Y(32).
  if (spki.length < 65) throw new Error('public key too short');
  const point = spki.slice(spki.length - 65);
  if (point[0] !== 0x04) throw new Error('expected an uncompressed P-256 key');
  return { x: bytesToBigInt(point.slice(1, 33)), y: bytesToBigInt(point.slice(33, 65)) };
}

// ---------------------------------------------------------------- minimal CBOR (COSE key fallback)
type Cbor = number | bigint | string | Uint8Array | Cbor[] | Map<Cbor, Cbor> | boolean | null;

export function decodeCbor(data: Uint8Array, start = 0): { value: Cbor; end: number } {
  let p = start;
  const readUint = (info: number): number => {
    if (info < 24) return info;
    let n = 0;
    const bytes = info === 24 ? 1 : info === 25 ? 2 : info === 26 ? 4 : info === 27 ? 8 : -1;
    if (bytes < 0) throw new Error('unsupported CBOR length');
    for (let i = 0; i < bytes; i++) n = n * 256 + (data[p++] ?? 0);
    return n;
  };
  const item = (): Cbor => {
    const ib = data[p++];
    if (ib === undefined) throw new Error('truncated CBOR');
    const major = ib >> 5;
    const info = ib & 0x1f;
    switch (major) {
      case 0:
        return readUint(info);
      case 1:
        return -1 - readUint(info);
      case 2: {
        const len = readUint(info);
        const v = data.slice(p, p + len);
        p += len;
        return v;
      }
      case 3: {
        const len = readUint(info);
        const v = new TextDecoder().decode(data.slice(p, p + len));
        p += len;
        return v;
      }
      case 4: {
        const len = readUint(info);
        const arr: Cbor[] = [];
        for (let i = 0; i < len; i++) arr.push(item());
        return arr;
      }
      case 5: {
        const len = readUint(info);
        const m = new Map<Cbor, Cbor>();
        for (let i = 0; i < len; i++) {
          const k = item();
          m.set(k, item());
        }
        return m;
      }
      case 7:
        if (info === 20) return false;
        if (info === 21) return true;
        if (info === 22) return null;
        throw new Error('unsupported CBOR simple value');
      default:
        throw new Error('unsupported CBOR type');
    }
  };
  const value = item();
  return { value, end: p };
}

/** Extracts the P-256 key from an attestationObject (fallback for browsers without getPublicKey()). */
export function attestationObjectToXY(attestationObject: Uint8Array): { x: bigint; y: bigint } {
  const { value } = decodeCbor(attestationObject);
  if (!(value instanceof Map)) throw new Error('bad attestation object');
  const authData = value.get('authData');
  if (!(authData instanceof Uint8Array)) throw new Error('missing authData');
  const flags = authData[32] ?? 0;
  if (!(flags & 0x40)) throw new Error('no attested credential data');
  let p = 37 + 16; // rpIdHash(32) flags(1) signCount(4) aaguid(16)
  const credLen = ((authData[p] ?? 0) << 8) | (authData[p + 1] ?? 0);
  p += 2 + credLen;
  const { value: cose } = decodeCbor(authData, p);
  if (!(cose instanceof Map)) throw new Error('bad COSE key');
  const x = cose.get(-2);
  const y = cose.get(-3);
  if (!(x instanceof Uint8Array) || !(y instanceof Uint8Array)) throw new Error('not an EC2 key');
  return { x: bytesToBigInt(x), y: bytesToBigInt(y) };
}

// ---------------------------------------------------------------- account signature encoding
export interface WebAuthnAuth {
  authenticatorData: Hex;
  clientDataJSON: string;
  challengeIndex: bigint;
  typeIndex: bigint;
  r: bigint;
  s: bigint;
}

const enc = new TextEncoder();

/** Builds the struct base/webauthn-sol verifies, from a raw WebAuthn assertion. */
export function toWebAuthnAuth(a: {
  authenticatorData: Uint8Array;
  clientDataJSON: Uint8Array;
  signatureDer: Uint8Array;
}): WebAuthnAuth {
  const challengeIndex = indexOfBytes(a.clientDataJSON, enc.encode('"challenge":"'));
  const typeIndex = indexOfBytes(a.clientDataJSON, enc.encode('"type":"webauthn.get"'));
  if (challengeIndex < 0 || typeIndex < 0) throw new Error('unexpected clientDataJSON from the authenticator');
  const { r, s } = parseDerSignature(a.signatureDer);
  return {
    authenticatorData: bytesToHex(a.authenticatorData),
    clientDataJSON: new TextDecoder().decode(a.clientDataJSON),
    challengeIndex: BigInt(challengeIndex),
    typeIndex: BigInt(typeIndex),
    r,
    s: normalizeS(s),
  };
}

const WEBAUTHN_AUTH_TUPLE = {
  type: 'tuple',
  components: [
    { name: 'authenticatorData', type: 'bytes' },
    { name: 'clientDataJSON', type: 'string' },
    { name: 'challengeIndex', type: 'uint256' },
    { name: 'typeIndex', type: 'uint256' },
    { name: 'r', type: 'uint256' },
    { name: 's', type: 'uint256' },
  ],
} as const;

/** ExitAccount signature = abi.encode(uint256 keyIndex, bytes abi.encode(WebAuthnAuth)). */
export function encodeAccountSignature(keyIndex: bigint, auth: WebAuthnAuth): Hex {
  const inner = encodeAbiParameters([WEBAUTHN_AUTH_TUPLE], [auth]);
  return encodeAbiParameters([{ type: 'uint256' }, { type: 'bytes' }], [keyIndex, inner]);
}
