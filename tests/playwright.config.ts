import { defineConfig } from '@playwright/test';

/**
 * End-to-end tests run against the stack started by windows\run.bat (anvil + API + app + Exit Portal).
 * They use Chromium's virtual WebAuthn authenticator (CDP), which creates real P-256 passkeys and
 * real signatures. This is not a physical-device test.
 */
export default defineConfig({
  testDir: './e2e',
  timeout: 240_000,
  expect: { timeout: 30_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  outputDir: '../test-results',
  use: {
    channel: process.env.PW_CHANNEL ?? 'msedge',
    headless: process.env.HEADED ? false : true,
    viewport: { width: 1360, height: 900 },
    actionTimeout: 30_000,
    trace: 'retain-on-failure',
  },
});
