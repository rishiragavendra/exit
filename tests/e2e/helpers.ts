import type { CDPSession, Page } from '@playwright/test';

export const APP = process.env.APP_URL ?? 'http://app.localhost:5173';
export const EXIT = process.env.EXIT_URL ?? 'http://exit.localhost:5174';

export interface VirtualCredential {
  credentialId: string;
  isResidentCredential: boolean;
  rpId: string;
  privateKey: string;
  userHandle?: string;
  signCount: number;
}

/** Attaches a CTAP2 platform-style virtual authenticator with user verification to a page. */
export async function addAuthenticator(page: Page, creds: VirtualCredential[] = []): Promise<{ cdp: CDPSession; id: string }> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  const { authenticatorId } = (await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  })) as { authenticatorId: string };
  for (const c of creds) await cdp.send('WebAuthn.addCredential', { authenticatorId, credential: c });
  return { cdp, id: authenticatorId };
}

export async function getCredentials(a: { cdp: CDPSession; id: string }): Promise<VirtualCredential[]> {
  const { credentials } = (await a.cdp.send('WebAuthn.getCredentials', { authenticatorId: a.id })) as { credentials: VirtualCredential[] };
  return credentials;
}

export function randomTestEmail(tag = 'e2e'): string {
  return `${tag}.${Date.now().toString(36)}${Math.floor(Math.random() * 1e6)}@example.test`;
}

/** After the email code: the test-mode phone step (any number; code shown on screen). */
export async function addPhone(page: Page, phone: string) {
  await page.getByRole('heading', { name: 'Add your phone number.' }).waitFor();
  await page.getByLabel('Mobile number').fill(phone);
  await page.getByRole('button', { name: 'Continue' }).click();
  const code = (await page.locator('.test-code b').innerText()).trim();
  await page.locator('#phone-otp').fill(code);
  await page.getByRole('button', { name: 'Verify number' }).click();
}

/** Any number works in test mode; use ordinary-looking 10-digit numbers. */
export function randomTestPhone(): string {
  return `98${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
}

export async function setTheme(page: Page, theme: 'obsidian-vault' | 'lunar-finance') {
  const label = theme === 'obsidian-vault' ? 'Obsidian Vault' : 'Lunar Finance';
  await page.getByRole('group', { name: 'Visual theme' }).filter({ visible: true }).first().getByTitle(label).click();
  await page.waitForFunction((t) => document.documentElement.dataset.theme === t, theme);
}
