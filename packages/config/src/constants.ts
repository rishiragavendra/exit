/** Token amounts are integers in the token's smallest unit (6 decimals for test USDC). */
export const TOKEN_DECIMALS = 6;
export const ONE_USDC = 1_000_000n;

export interface PolicyParams {
  starterLimit: bigint;
  provenLimit: bigint;
  instantExitCap: bigint;
  starterClaimCap: bigint;
  proofTtl: number; // seconds
  exitAddDelay: number; // seconds
  recoveryDelay: number; // seconds
  claimTtl: number; // seconds
}

/** Production-like targets from the blueprint (placeholders, not measured safety thresholds). */
export const PRODUCTION_PARAMS: PolicyParams = {
  starterLimit: 25n * ONE_USDC,
  provenLimit: 250n * ONE_USDC,
  instantExitCap: 25n * ONE_USDC,
  starterClaimCap: 25n * ONE_USDC,
  proofTtl: 90 * 24 * 3600,
  exitAddDelay: 24 * 3600,
  recoveryDelay: 48 * 3600,
  claimTtl: 7 * 24 * 3600,
};

/** Shortened delays for live demos. Always labelled "demo timing" in the UI. */
export const DEMO_PARAMS: PolicyParams = {
  ...PRODUCTION_PARAMS,
  exitAddDelay: 60,
  recoveryDelay: 120,
};

/**
 * Display-only exchange rate. Test USDC has no value; the INR figure is an illustration and is
 * always shown with the asset and the rate source ("demo rate").
 */
export const DEMO_INR_PER_USDC_PAISE = 8450n; // 1 USDC = 84.50 INR (fixed demo rate)

/** Synthetic phone numbers only: +91 90000 00000 .. +91 90000 99999. */
export const SYNTHETIC_PHONE_PREFIX = '+9190000';
export const SYNTHETIC_PHONE_REGEX = /^\+9190000\d{5}$/;
