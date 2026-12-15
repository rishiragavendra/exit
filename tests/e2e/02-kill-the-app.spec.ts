import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { APP, EXIT, addAuthenticator, addPhone, getCredentials, randomTestEmail, randomTestPhone, setTheme, type VirtualCredential } from './helpers';

const here = dirname(fileURLToPath(import.meta.url));
const shots = join(here, '..', 'screenshots');
mkdirSync(shots, { recursive: true });
const snap = async (page: import('@playwright/test').Page, name: string) => {
  await page.waitForTimeout(350);
  await page.screenshot({ path: join(shots, `${name}.png`), fullPage: false });
};

test('KILL THE APP: sign up by email + phone, claim, enroll backup, drill, pay, then withdraw with the app and API off', async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  const appAuth = await addAuthenticator(page);
  const phone = randomTestPhone();

  // ---- landing + theme switching without reload
  await page.goto(APP);
  await expect(page.getByRole('heading', { name: /Your money\.\s*Always yours\./ })).toBeVisible();
  await setTheme(page, 'obsidian-vault');
  await snap(page, '01-landing-obsidian');
  const marker = await page.evaluate(() => ((window as any).__exitMarker = Math.random()));
  await setTheme(page, 'lunar-finance');
  expect(await page.evaluate(() => (window as any).__exitMarker)).toBe(marker); // no reload
  await snap(page, '01-landing-lunar');

  // ---- email + OTP (theme switch must not clear the form), then the test-mode phone step
  const email = randomTestEmail('kill');
  await page.getByRole('button', { name: 'Get started' }).click();
  await page.getByLabel('Email address').fill(email);
  await setTheme(page, 'obsidian-vault');
  await expect(page.getByLabel('Email address')).toHaveValue(email);
  await snap(page, '02-email-obsidian');
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('heading', { name: "Confirm it's you." })).toBeVisible();
  const code = (await page.locator('.test-code b').innerText()).trim();
  expect(code).toMatch(/^\d{6}$/);
  await page.locator('#otp').fill(code);
  await setTheme(page, 'lunar-finance');
  await expect(page.locator('#otp')).toHaveValue(code);
  await snap(page, '03-otp-lunar');
  await page.getByRole('button', { name: 'Verify code' }).click();
  await addPhone(page, phone);

  // ---- passkey + wallet creation
  await expect(page.getByRole('heading', { name: 'Make it yours.' })).toBeVisible();
  await page.getByLabel('What should we call you?').fill('Riya');
  await snap(page, '04-passkey-lunar');
  await page.getByRole('button', { name: 'Secure my account' }).click();
  await page.waitForURL(/\/home/, { timeout: 60_000 });
  await expect(page.getByRole('heading', { name: /Hi, Riya/ })).toBeVisible();
  await expect(page.getByText('Backup not set up')).toBeVisible();
  expect((await getCredentials(appAuth)).length).toBe(1);

  // ---- receive-first: demo sender links 20 test USDC, claimed before backup
  await page.getByLabel('Amount').selectOption('20');
  await page.getByRole('button', { name: 'Send me a link' }).click();
  await page.waitForURL(/\/claim\//);
  await expect(page.getByText(/sent you/)).toBeVisible();
  await expect(page.locator('.amount-big')).toHaveText('₹1,690');
  await snap(page, '05-claim-lunar');
  await page.getByRole('button', { name: 'Claim money' }).click();
  await expect(page.getByRole('heading', { name: 'Added to your wallet' })).toBeVisible({ timeout: 60_000 });
  await page.getByRole('button', { name: 'Go to my wallet' }).click();
  await expect(page.locator('.balance-amount')).toHaveText('₹1,690', { timeout: 30_000 });
  await setTheme(page, 'obsidian-vault');
  await snap(page, '06-home-obsidian');
  await setTheme(page, 'lunar-finance');
  await snap(page, '06-home-lunar');

  // ---- enroll the independent Exit Key on the separate origin (popup)
  await page.goto(`${APP}/safety/backup`);
  await expect(page.getByRole('heading', { name: 'One extra layer.' })).toBeVisible();
  const popupPromise = page.waitForEvent('popup');
  await page.getByRole('button', { name: 'Set up backup' }).click();
  const portal = await popupPromise;
  const exitAuth = await addAuthenticator(portal);
  await portal.waitForLoadState();
  expect(new URL(portal.url()).hostname).toBe('exit.localhost');
  await portal.getByRole('button', { name: 'Create backup passkey' }).click();
  await expect(portal.getByRole('heading', { name: 'Backup passkey created' })).toBeVisible();
  const exitCreds: VirtualCredential[] = await getCredentials(exitAuth);
  expect(exitCreds).toHaveLength(1);
  expect(exitCreds[0]!.rpId).toBe('exit.localhost');
  expect((await getCredentials(appAuth))[0]!.rpId).toBe('app.localhost');
  await portal.close();
  await page.getByRole('button', { name: 'Confirm backup' }).click();
  await expect(page.getByRole('heading', { name: 'Backup access registered' })).toBeVisible({ timeout: 60_000 });

  // ---- Recovery Drill: EXIT key signs proveExit on the portal; app watches the chain
  await page.goto(`${APP}/safety/drill`);
  await expect(page.getByText('25 USDC')).toBeVisible();
  const drillPromise = page.waitForEvent('popup');
  await page.getByRole('button', { name: 'Practise the exit' }).click();
  const drill = await drillPromise;
  await addAuthenticator(drill, exitCreds);
  await drill.waitForLoadState();
  await snap(drill, '07-portal-drill');
  await drill.getByRole('button', { name: 'Practise the exit' }).click();
  await expect(drill.getByRole('heading', { name: 'Backup verified' })).toBeVisible({ timeout: 90_000 });
  await snap(drill, '08-portal-drill-verified');
  await drill.close();
  await expect(page.getByRole('heading', { name: 'Backup verified' })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText(/250 USDC/)).toBeVisible();

  // ---- Safety Centre reflects chain state
  await page.goto(`${APP}/safety`);
  await expect(page.getByText('Backup verified').first()).toBeVisible();
  await snap(page, '09-safety-lunar');
  await setTheme(page, 'obsidian-vault');
  await snap(page, '09-safety-obsidian');

  // ---- send a payment link to a new number (approve + escrow deposit, limit enforced on chain)
  await page.goto(`${APP}/send`);
  await page.getByLabel('To').fill(randomTestPhone());
  await page.getByLabel('Amount', { exact: true }).fill('500');
  await snap(page, '10-send-obsidian');
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByText('New to EXIT')).toBeVisible();
  await snap(page, '11-review-obsidian');
  await page.getByRole('button', { name: 'Confirm payment' }).click();
  await expect(page.getByRole('heading', { name: 'Payment link ready' })).toBeVisible({ timeout: 60_000 });
  await expect(page.locator('.amount-big')).toHaveText('₹500');
  await expect(page.locator('.card.mono')).toContainText('/claim/0x');
  await snap(page, '12-link-ready-obsidian');

  // ---- KILL THE APP: stop only the main web app + API
  execFileSync(process.execPath, [join(here, '..', '..', 'scripts', 'kill-demo.mjs')], { stdio: 'inherit' });
  await expect(async () => {
    const r = await fetch(`${APP}/`).catch(() => null);
    expect(r === null || !r.ok).toBeTruthy();
  }).toPass({ timeout: 15_000 });

  // ---- independent withdrawal from the Exit Portal (fresh tab, backup passkey only)
  const exitTab = await context.newPage();
  await addAuthenticator(exitTab, exitCreds);
  await exitTab.goto(EXIT);
  await snap(exitTab, '13-portal-intro');
  await exitTab.getByRole('button', { name: 'Continue with emergency access' }).click();
  await exitTab.getByRole('button', { name: 'Unlock with backup' }).click();
  await expect(exitTab.getByText('Available balance')).toBeVisible({ timeout: 30_000 });
  await snap(exitTab, '14-portal-wallet');
  await exitTab.getByRole('button', { name: 'Withdraw funds' }).click();
  await exitTab.getByLabel('Destination address').fill('0x000000000000000000000000000000000000dEaD');
  await exitTab.getByRole('button', { name: 'Review withdrawal' }).click();
  await exitTab.getByRole('button', { name: 'Confirm with backup passkey' }).click();
  await expect(exitTab.getByRole('heading', { name: 'Withdrawal confirmed' })).toBeVisible({ timeout: 90_000 });
  await snap(exitTab, '15-portal-withdrawn');
  await context.close();
});
