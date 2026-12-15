import { describe, expect, it } from 'vitest';
import { generateKeyPairSync, sign as nodeSign, createHash } from 'node:crypto';
import { decodeAbiParameters, encodePacked, keccak256 } from 'viem';
import {
  P256_N,
  base64UrlDecode,
  base64UrlEncode,
  computeIdHash,
  encodeAccountSignature,
  formatInrPaise,
  formatUsdc,
  inrPaiseToUsdc,
  normalizePhone,
  normalizeS,
  parseClaimFragment,
  parseDerSignature,
  parseInrToPaise,
  parseUsdc,
  spkiToXY,
  toWebAuthnAuth,
  usdcToInrPaise,
  buildClaimLink,
  getUserOpHash,
  isSyntheticPhone,
  maskPhone,
} from './index';

describe('amounts', () => {
  it('parses and formats test USDC without floating point', () => {
    expect(parseUsdc('12.5')).toBe(12_500_000n);
    expect(parseUsdc('0.000001')).toBe(1n);
    expect(parseUsdc('1,000')).toBe(1_000_000_000n);
    expect(() => parseUsdc('-1')).toThrow();
    expect(() => parseUsdc('1e6')).toThrow();
    expect(() => parseUsdc('1.0000001')).toThrow();
    expect(formatUsdc(12_345_678n)).toBe('12.34');
    expect(formatUsdc(250_000_000n)).toBe('250.00');
  });

  it('converts INR at the fixed demo rate and round-trips the typed rupee amount', () => {
    expect(usdcToInrPaise(1_000_000n)).toBe(8450n);
    expect(formatInrPaise(usdcToInrPaise(25_000_000n))).toBe('₹2,112.50');
    expect(parseInrToPaise('₹1,500')).toBe(150_000n);
    expect(inrPaiseToUsdc(8450n)).toBe(1_000_000n);
    expect(inrPaiseToUsdc(150_000n)).toBe(17_751_480n); // ceil: at most 1 micro-USDC above
    for (const inr of ['1', '499', '500', '1500', '2112.50', '99999.99']) {
      const paise = parseInrToPaise(inr);
      expect(usdcToInrPaise(inrPaiseToUsdc(paise))).toBe(paise);
    }
  });
});

describe('phones', () => {
  it('normalizes and masks synthetic numbers', () => {
    expect(normalizePhone('90000 00001')).toBe('+919000000001');
    expect(normalizePhone('+91 90000-00001')).toBe('+919000000001');
    expect(normalizePhone('12345')).toBeNull();
    // test mode: any 6-15 digit number; +91 assumed; existing 10-digit numbers unchanged
    expect(normalizePhone('98765 43210')).toBe('+919876543210');
    expect(normalizePhone('873882348')).toBe('+91873882348');
    expect(normalizePhone('98877665544')).toBe('+9198877665544');
    expect(normalizePhone('919876543210')).toBe('+919876543210');
    expect(normalizePhone('+1 415 555 0100')).toBe('+14155550100');
    expect(normalizePhone('+123')).toBeNull();
    expect(normalizePhone('1234567890123456')).toBeNull();
    expect(isSyntheticPhone('+919000000001')).toBe(true);
    expect(isSyntheticPhone('+919876543210')).toBe(false);
    expect(maskPhone('+919000043210')).toBe('+91 ••••• 43210');
  });
});

describe('escrow ids', () => {
  it('matches Solidity keccak256(abi.encodePacked(string, bytes32))', () => {
    const secret = `0x${'00'.repeat(31)}2a` as const;
    expect(computeIdHash('+919000000001', secret)).toBe(keccak256(encodePacked(['string', 'bytes32'], ['+919000000001', secret])));
  });

  it('keeps the link secret in the fragment', () => {
    const claimId = `0x${'11'.repeat(32)}` as const;
    const secret = `0x${'ab'.repeat(32)}` as const;
    const link = buildClaimLink('https://app.example/', claimId, secret);
    expect(link).toBe(`https://app.example/claim/${claimId}#k=${'ab'.repeat(32)}`);
    expect(parseClaimFragment(new URL(link).hash)).toBe(secret);
  });
});

describe('webauthn encoding', () => {
  it('round-trips base64url', () => {
    const b = new Uint8Array([0, 255, 62, 63, 1, 2, 3]);
    expect(base64UrlDecode(base64UrlEncode(b))).toEqual(b);
  });

  it('extracts P-256 keys from SPKI and normalizes s', () => {
    const { publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const spki = new Uint8Array(publicKey.export({ format: 'der', type: 'spki' }));
    const jwk = publicKey.export({ format: 'jwk' });
    const { x, y } = spkiToXY(spki);
    expect(x).toBe(BigInt(`0x${Buffer.from(jwk.x!, 'base64url').toString('hex')}`));
    expect(y).toBe(BigInt(`0x${Buffer.from(jwk.y!, 'base64url').toString('hex')}`));
    expect(normalizeS(P256_N - 5n)).toBe(5n);
    expect(normalizeS(5n)).toBe(5n);
  });

  it('builds the account signature from a real P-256 assertion', () => {
    const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const challenge = Buffer.alloc(32, 7);
    const clientDataJSON = Buffer.from(
      JSON.stringify({ type: 'webauthn.get', challenge: challenge.toString('base64url'), origin: 'https://app.localhost' }),
    );
    const authData = Buffer.concat([createHash('sha256').update('app.localhost').digest(), Buffer.from([0x05, 0, 0, 0, 1])]);
    const msg = Buffer.concat([authData, createHash('sha256').update(clientDataJSON).digest()]);
    const der = nodeSign('sha256', msg, privateKey);
    const auth = toWebAuthnAuth({ authenticatorData: authData, clientDataJSON, signatureDer: der });
    expect(auth.typeIndex).toBe(1n);
    expect(clientDataJSON.toString().slice(Number(auth.challengeIndex), Number(auth.challengeIndex) + 13)).toBe('"challenge":"');
    expect(auth.s <= P256_N / 2n).toBe(true);
    const { r } = parseDerSignature(der);
    expect(auth.r).toBe(r);
    const sig = encodeAccountSignature(3n, auth);
    const [idx] = decodeAbiParameters([{ type: 'uint256' }, { type: 'bytes' }], sig);
    expect(idx).toBe(3n);
  });

  it('hashes v0.6 user operations deterministically', () => {
    const op = {
      sender: '0x1111111111111111111111111111111111111111' as const,
      nonce: 0n,
      initCode: '0x' as const,
      callData: '0x1234' as const,
      callGasLimit: 1n,
      verificationGasLimit: 2n,
      preVerificationGas: 3n,
      maxFeePerGas: 0n,
      maxPriorityFeePerGas: 0n,
      paymasterAndData: '0x' as const,
      signature: '0x' as const,
    };
    const a = getUserOpHash(op, '0x5FF137D4b0FDCD49DcA30c7CF57E578a026d2789', 84532);
    const b = getUserOpHash({ ...op, signature: '0xdead' }, '0x5FF137D4b0FDCD49DcA30c7CF57E578a026d2789', 84532);
    const c = getUserOpHash(op, '0x5FF137D4b0FDCD49DcA30c7CF57E578a026d2789', 31337);
    expect(a).toBe(b); // signature is not part of the hash
    expect(a).not.toBe(c); // chain id is
  });
});
