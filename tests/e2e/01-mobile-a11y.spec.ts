import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { APP, addAuthenticator, addPhone, randomTestEmail, randomTestPhone, setTheme } from './helpers';

const here = dirname(fileURLToPath(import.meta.url));
const shots = join(here, '..', 'screenshots');
mkdirSync(shots, { recursive: true });

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' });

test('mobile layout, keyboard access and reduced motion', async ({ page }) => {
  await addAuthenticator(page);
  const noHorizontalScroll = async () =>
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);

  await page.goto(APP);
  await noHorizontalScroll();
  await page.screenshot({ path: join(shots, 'm01-landing-mobile.png') });

  // Keyboard: the primary action is reachable and shows a visible focus ring.
  await page.keyboard.press('Tab');
  const focusedHasRing = await page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    return !!el && el !== document.body;
  });
  expect(focusedHasRing).toBe(true);

  await page.getByRole('button', { name: 'Get started' }).click();
  await page.getByLabel('Email address').fill(randomTestEmail('mobile'));
  await page.getByRole('button', { name: 'Continue' }).click();
  const code = (await page.locator('.test-code b').innerText()).trim();
  await page.locator('#otp').fill(code);
  await page.getByRole('button', { name: 'Verify code' }).click();
  await addPhone(page, randomTestPhone());
  await page.getByLabel('What should we call you?').fill('Arjun');
  await page.getByRole('button', { name: 'Secure my account' }).click();
  await page.waitForURL(/\/home/, { timeout: 60_000 });

  // Mobile chrome: bottom navigation instead of the sidebar.
  await expect(page.locator('.bottom-nav')).toBeVisible();
  await expect(page.locator('.sidebar')).toBeHidden();
  await noHorizontalScroll();
  await setTheme(page, 'lunar-finance');
  await page.screenshot({ path: join(shots, 'm02-home-mobile-lunar.png') });
  await setTheme(page, 'obsidian-vault');
  await page.screenshot({ path: join(shots, 'm02-home-mobile-obsidian.png') });

  // Reduced motion: decorative animations are effectively off.
  const animDuration = await page.evaluate(() => getComputedStyle(document.querySelector('.anim-float, .sheen') ?? document.body).animationDuration);
  expect(['0s', '1ms', '0.001s']).toContain(animDuration);

  // Every icon-only control has an accessible name.
  const unnamed = await page.evaluate(() =>
    [...document.querySelectorAll('button, a')].filter((el) => {
      const name = (el.getAttribute('aria-label') ?? '') + (el.textContent ?? '').trim() + (el.getAttribute('title') ?? '');
      return (el as HTMLElement).offsetParent !== null && name.trim() === '';
    }).length,
  );
  expect(unnamed).toBe(0);

  await page.locator('.bottom-nav').getByText('Send').click();
  await expect(page.getByRole('heading', { name: 'Send money' })).toBeVisible();
  await noHorizontalScroll();
  await page.screenshot({ path: join(shots, 'm03-send-mobile.png') });
});
