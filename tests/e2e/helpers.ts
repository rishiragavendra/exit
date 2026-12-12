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

export function randomTestPhone(): string {
  return `90000${String(Math.floor(Math.random() * 100000)).padStart(5, '0')}`;
}

export async function setTheme(page: Page, theme: 'obsidian-vault' | 'lunar-finance') {
  const label = theme === 'obsidian-vault' ? 'Obsidian Vault' : 'Lunar Finance';
  await page.getByRole('group', { name: 'Visual theme' }).filter({ visible: true }).first().getByTitle(label).click();
  await page.waitForFunction((t) => document.documentElement.dataset.theme === t, theme);
}
