import { DEMO_INR_PER_USDC_PAISE, ONE_USDC, SYNTHETIC_PHONE_REGEX, TOKEN_DECIMALS } from '@exit/config';

/** 12_500_000n -> "12.50" (2 dp, truncated; never rounds up money). */
export function formatUsdc(amount: bigint, dp = 2): string {
  const neg = amount < 0n;
  const a = neg ? -amount : amount;
  const whole = a / ONE_USDC;
  const frac = (a % ONE_USDC).toString().padStart(TOKEN_DECIMALS, '0').slice(0, dp);
  const s = dp > 0 ? `${whole.toLocaleString('en-IN')}.${frac}` : whole.toLocaleString('en-IN');
  return neg ? `-${s}` : s;
}

/** Strict decimal parser: "12.5" -> 12_500_000n. Rejects negatives, exponents and > 6 decimals. */
export function parseUsdc(input: string): bigint {
  const s = input.trim().replace(/,/g, '');
  if (!/^\d+(\.\d{0,6})?$/.test(s)) throw new Error('Enter an amount like 12.50');
  const [w, f = ''] = s.split('.');
  return BigInt(w ?? '0') * ONE_USDC + BigInt(f.padEnd(TOKEN_DECIMALS, '0') || '0');
}

/** Token units -> paise at the fixed demo rate (integer math, rounded down). */
export function usdcToInrPaise(amount: bigint, ratePaise = DEMO_INR_PER_USDC_PAISE): bigint {
  return (amount * ratePaise) / ONE_USDC;
}

/**
 * Paise -> token units at the fixed demo rate, rounded UP to the next micro-USDC so that converting
 * back shows exactly the rupee amount the user typed (the difference is < 0.000001 USDC).
 */
export function inrPaiseToUsdc(paise: bigint, ratePaise = DEMO_INR_PER_USDC_PAISE): bigint {
  return (paise * ONE_USDC + ratePaise - 1n) / ratePaise;
}

/** Strict rupee parser: "1,500.50" -> 150050n paise. */
export function parseInrToPaise(input: string): bigint {
  const s = input.trim().replace(/,/g, '').replace(/^₹/, '');
  if (!/^\d+(\.\d{0,2})?$/.test(s)) throw new Error('Enter an amount like 1,500');
  const [w, f = ''] = s.split('.');
  return BigInt(w ?? '0') * 100n + BigInt(f.padEnd(2, '0') || '0');
}

export function formatInrPaise(paise: bigint, opts: { decimals?: boolean } = {}): string {
  const neg = paise < 0n;
  const p = neg ? -paise : paise;
  const rupees = p / 100n;
  const rem = (p % 100n).toString().padStart(2, '0');
  const body = rupees.toLocaleString('en-IN');
  const s = opts.decimals === false || (opts.decimals === undefined && rem === '00') ? `₹${body}` : `₹${body}.${rem}`;
  return neg ? `-${s}` : s;
}

export function formatInrFromUsdc(amount: bigint, opts?: { decimals?: boolean }): string {
  return formatInrPaise(usdcToInrPaise(amount), opts);
}

export function rateLabel(ratePaise = DEMO_INR_PER_USDC_PAISE): string {
  return `1 test USDC ≈ ${formatInrPaise(ratePaise)} (fixed demo rate)`;
}

/** "9000000001" / "+91 90000 00001" -> "+919000000001". Only Indian 10-digit numbers. */
export function normalizePhone(input: string): string | null {
  const digits = input.replace(/[^\d+]/g, '');
  let d = digits.startsWith('+') ? digits.slice(1) : digits;
  if (d.length === 10) d = `91${d}`;
  if (!/^91\d{10}$/.test(d)) return null;
  return `+${d}`;
}

export function isSyntheticPhone(e164: string): boolean {
  return SYNTHETIC_PHONE_REGEX.test(e164);
}

export function maskPhone(e164: string): string {
  const d = e164.replace(/\D/g, '');
  return `+91 ••••• ${d.slice(-5)}`;
}

export function prettyPhone(e164: string): string {
  const d = e164.replace(/\D/g, '').slice(-10);
  return `+91 ${d.slice(0, 5)} ${d.slice(5)}`;
}

export function shortAddress(a: string): string {
  return a.length > 12 ? `${a.slice(0, 6)}…${a.slice(-4)}` : a;
}

export function formatDuration(seconds: number): string {
  if (seconds <= 0) return '0m';
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s.toString().padStart(2, '0')}s`;
  return `${s}s`;
}
