import type { Hex } from 'viem';

/** Payment links this device created (so the sender can re-share or cancel them). Not security data. */
export interface SentLink {
  claimId: Hex;
  link: string;
  to: string;
  amount: string;
  createdAt: number;
}

const KEY = 'exit.sent-links';

export const sentLinks = {
  all(): SentLink[] {
    try {
      return JSON.parse(localStorage.getItem(KEY) ?? '[]') as SentLink[];
    } catch {
      return [];
    }
  },
  add(l: SentLink) {
    const list = sentLinks.all().filter((x) => x.claimId !== l.claimId);
    list.unshift(l);
    localStorage.setItem(KEY, JSON.stringify(list.slice(0, 50)));
  },
  remove(claimId: string) {
    localStorage.setItem(KEY, JSON.stringify(sentLinks.all().filter((x) => x.claimId !== claimId)));
  },
};

export async function shareOrCopy(text: string, title = 'EXIT payment'): Promise<'shared' | 'copied' | 'failed'> {
  try {
    if (navigator.share) {
      await navigator.share({ title, text, url: text.startsWith('http') ? text : undefined });
      return 'shared';
    }
  } catch {
    // fall through to copy
  }
  try {
    await navigator.clipboard.writeText(text);
    return 'copied';
  } catch {
    return 'failed';
  }
}
