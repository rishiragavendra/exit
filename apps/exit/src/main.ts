import './styles.css';
import { getAddress, isAddress, type Address } from 'viem';
import {
  createPasskey,
  encodeCancelRecovery,
  encodeExitWithdraw,
  encodeProveExit,
  formatDuration,
  formatInrFromUsdc,
  formatUsdc,
  hexToBytes,
  parseUsdc,
  passkeysSupported,
  shortAddress,
  type UserOpOutcome,
} from '@exit/sdk';
import keyObsidian from '@exit/ui/assets/obsidian/key.webp';
import keyLunar from '@exit/ui/assets/lunar/key.webp';
import shieldObsidian from '@exit/ui/assets/obsidian/shield-ring.webp';
import shieldLunar from '@exit/ui/assets/lunar/shield-check.webp';
import { PORTAL } from './config';
import { alertBox, button, h, icon, setBusy } from './dom';
import { deployment, lastKnown, relayLabel, remember, session, signAndSubmit, status, targetFor, unlockWithBackup, type Phase } from './chain';

const root = document.getElementById('portal')!;

// ------------------------------------------------------------------ helpers
function route(): { path: string; q: URLSearchParams } {
  const raw = window.location.hash.replace(/^#/, '') || '/';
  const [path, query = ''] = raw.split('?');
  return { path: path || '/', q: new URLSearchParams(query) };
}

function go(path: string) {
  window.location.hash = path;
}

function accountParam(q: URLSearchParams): Address | null {
  const a = q.get('account');
  return a && isAddress(a) ? getAddress(a) : null;
}

function art(kind: 'key' | 'shield') {
  const [o, l] = kind === 'key' ? [keyObsidian, keyLunar] : [shieldObsidian, shieldLunar];
  return h('div', { class: 'art-wrap anim-float', 'aria-hidden': 'true' }, h('img', { class: 'art-o', src: o, alt: '' }), h('img', { class: 'art-l', src: l, alt: '' }));
}

function themeToggle() {
  const b = h('button', { class: 'btn btn-ghost btn-sm', type: 'button', 'aria-label': 'Switch theme' }) as HTMLButtonElement;
  const render = () => {
    b.replaceChildren(icon(document.documentElement.dataset.theme === 'obsidian-vault' ? 'sun' : 'moon', 18));
  };
  render();
  b.addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'obsidian-vault' ? 'lunar-finance' : 'obsidian-vault';
    document.documentElement.dataset.theme = next;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', next === 'lunar-finance' ? '#F4F3ED' : '#080B0D');
    try {
      localStorage.setItem('exit.portal.theme', next);
    } catch {
      // ignore
    }
    render();
  });
  return b;
}

function shell(...children: (Node | null | false)[]) {
  const card = h(
    'main',
    { class: 'portal-card anim-rise' },
    h(
      'div',
      { class: 'portal-top' },
      h('div', { class: 'portal-logo' }, 'exit', h('span', { class: 'brand-dot' }, '.')),
      h('div', { class: 'row' }, h('span', { class: 'portal-badge' }, icon('lock', 14), 'Exit Portal'), themeToggle()),
    ),
    ...children.filter((c): c is Node => !!c),
    h('div', { class: 'fine' }, `Independent site · ${PORTAL.chainLabel} · no EXIT app or server needed`),
  );
  root.replaceChildren(card);
}

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : 'Something went wrong.';
}

const PHASE_TEXT: Record<Phase, string> = {
  signing: 'Confirm with your backup passkey…',
  submitting: 'Sending through the independent route…',
  confirming: 'Waiting for the network to confirm…',
};

function resultView(outcome: UserOpOutcome, okTitle: string, okText: string, next: () => void) {
  const ok = outcome.status === 'success';
  const mark = h('div', { class: `result-mark anim-pop ${ok ? '' : 'fail'}` }, icon(ok ? 'check' : 'x', 42));
  const explorer = PORTAL.explorerUrl ? h('a', { class: 'linkish', href: `${PORTAL.explorerUrl}/tx/${outcome.txHash}`, target: '_blank', rel: 'noopener noreferrer' }, 'View on block explorer') : null;
  shell(
    mark,
    h('h1', {}, ok ? okTitle : 'Not completed'),
    h('p', { class: 'lead' }, ok ? okText : (outcome.reason ?? 'The network did not accept this. Nothing moved.')),
    h('div', { class: 'kv' }, h('div', {}, h('span', { class: 'k' }, 'Status'), h('span', { class: 'v' }, ok ? 'Confirmed on chain' : 'Failed')), h('div', {}, h('span', { class: 'k' }, 'Transaction'), h('span', { class: 'v mono' }, shortAddress(outcome.txHash)))),
    explorer,
    button('Done', next),
  );
}

// ------------------------------------------------------------------ pages
function introPage() {
  const last = lastKnown();
  const how = h(
    'details',
    {},
    h('summary', {}, 'How does this work?'),
    h(
      'p',
      { class: 'muted', style: 'font-size:14px' },
      'This site is separate from the EXIT app. Your backup passkey is registered here and in your wallet contract. Unlocking checks your passkey against the key on chain, then lets you withdraw or prove your backup, sending through a route that does not use EXIT servers.',
    ),
  );
  shell(
    art('key'),
    h('h1', {}, 'Your money is still yours.'),
    h('p', { class: 'lead' }, 'This is the independent exit site. Use your backup access to withdraw your funds, even if the main app is unavailable.'),
    !passkeysSupported() ? alertBox('danger', 'Passkeys need a secure page in a supported browser.') : null,
    !PORTAL.deployment ? alertBox('danger', `This portal build has no EXIT contracts for chain ${PORTAL.chainId}.`) : null,
    button('Continue with emergency access', () => go(`/unlock${last ? `?account=${last.account}` : ''}`), { icon: 'arrow' }),
    how,
  );
}

function registerPage(q: URLSearchParams) {
  const account = accountParam(q);
  const origin = q.get('origin') ?? '';
  const trustedOpener = !!window.opener && PORTAL.appOrigins.includes(origin);
  const msg = h('div', {});
  const btn = button('Create backup passkey', () => void run(), { icon: 'key' });
  const run = async () => {
    msg.replaceChildren();
    if (!account) return msg.append(alertBox('danger', 'Open this page from Safety Centre in the EXIT app.'));
    setBusy(btn, true, 'Waiting for your passkey…');
    try {
      const st = await status(account);
      if (!st.deployed) throw new Error('This wallet does not exist on this network.');
      if (st.hasExitKey) throw new Error('This wallet already has backup access registered.');
      const pk = await createPasskey({
        rpId: window.location.hostname,
        rpName: 'EXIT Exit Portal',
        userName: `EXIT backup · ${shortAddress(account)}`,
        userDisplayName: `EXIT backup access · ${shortAddress(account)}`,
        userHandle: hexToBytes(account),
      });
      remember({ account, credentialId: pk.credentialId });
      if (trustedOpener) {
        (window.opener as Window).postMessage({ type: 'exit:key-registered', account, x: pk.x.toString(), y: pk.y.toString(), credentialId: pk.credentialId }, origin);
        shell(
          h('div', { class: 'result-mark anim-pop' }, icon('check', 42)),
          h('h1', {}, 'Backup passkey created'),
          h('p', { class: 'lead' }, 'Go back to the EXIT app and confirm it with your everyday fingerprint, face or PIN. It is not active until the network records it.'),
          button('Close this window', () => window.close(), { variant: 'secondary' }),
        );
      } else {
        shell(
          h('h1', {}, 'Backup passkey created'),
          alertBox('warning', 'This window was not opened by the EXIT app, so the key could not be handed back automatically. Start again from Safety Centre in the app.'),
          h('details', {}, h('summary', {}, 'Public key (advanced)'), h('div', { class: 'mono' }, `x=${pk.x.toString()}`), h('div', { class: 'mono' }, `y=${pk.y.toString()}`)),
        );
      }
    } catch (e) {
      setBusy(btn, false, 'Create backup passkey');
      msg.replaceChildren(alertBox('danger', errorText(e)));
    }
  };
  shell(
    art('key'),
    h('h1', {}, 'One extra layer.'),
    h('p', { class: 'lead' }, 'Create your backup passkey on this separate site. It can withdraw your money even if the EXIT app is gone.'),
    account ? h('div', { class: 'kv' }, h('div', {}, h('span', { class: 'k' }, 'Wallet'), h('span', { class: 'v mono' }, shortAddress(account)))) : null,
    alertBox('info', 'If you can, save this passkey to a different device, account or security key than your everyday one, so one lost account cannot lose both.'),
    btn,
    msg,
  );
}

function unlockPage(q: URLSearchParams) {
  const expected = accountParam(q);
  const msg = h('div', {});
  const btn = button('Unlock with backup', () => void run(), { icon: 'key' });
  const run = async () => {
    msg.replaceChildren();
    setBusy(btn, true, 'Waiting for your passkey…');
    try {
      await unlockWithBackup(expected);
      go('/wallet');
    } catch (e) {
      setBusy(btn, false, 'Unlock with backup');
      msg.replaceChildren(alertBox('danger', errorText(e)));
    }
  };
  shell(
    art('key'),
    h('h1', {}, 'Your money is still yours.'),
    h('p', { class: 'lead' }, 'Independent access to your test funds. No main API required.'),
    btn,
    msg,
    h('button', { class: 'linkish', type: 'button', onclick: () => go('/') }, 'Back'),
  );
}

async function walletPage() {
  const u = session.get();
  if (!u) return go('/unlock');
  shell(h('div', { class: 'skeleton', style: 'height:180px' }));
  let st;
  try {
    st = await status(u.account);
  } catch (e) {
    return shell(alertBox('danger', `Could not read your wallet from the network: ${errorText(e)}`), button('Try again', () => void walletPage()));
  }
  const now = Math.floor(Date.now() / 1000);
  const msg = h('div', {});
  const cancelBtn = st.pendingRecoveryAfter
    ? button('Cancel the new-phone request', () => void doCancel(), { variant: 'danger', icon: 'x' })
    : null;
  const doCancel = async () => {
    if (!cancelBtn) return;
    setBusy(cancelBtn, true);
    try {
      const out = await signAndSubmit(encodeCancelRecovery(), (p) => setBusy(cancelBtn, true, PHASE_TEXT[p]));
      resultView(out, 'Request cancelled', 'The new-phone request was cancelled on chain. Payments from your current phone are active again.', () => void walletPage());
    } catch (e) {
      setBusy(cancelBtn, false, 'Cancel the new-phone request');
      msg.replaceChildren(alertBox('danger', errorText(e)));
    }
  };
  shell(
    h('div', { class: 'balance' }, h('div', { class: 'muted' }, 'Available balance'), h('div', { class: 'big' }, formatInrFromUsdc(st.balance)), h('div', { class: 'hint' }, `${formatUsdc(st.balance)} test USDC · ${shortAddress(u.account)}`)),
    h(
      'div',
      { class: 'kv' },
      h('div', {}, h('span', { class: 'k' }, 'Backup check'), h('span', { class: 'v' }, st.proofFresh ? 'Fresh' : st.lastProofAt ? 'Expired / reset' : 'Never checked')),
      h('div', {}, h('span', { class: 'k' }, 'Everyday daily limit'), h('span', { class: 'v' }, `${formatUsdc(st.dailyLimit, 0)} USDC`)),
      h('div', {}, h('span', { class: 'k' }, 'Backup withdrawal limit'), h('span', { class: 'v' }, 'None (full access)')),
    ),
    st.pendingRecoveryAfter
      ? alertBox('danger', `Someone asked to move this wallet to a new phone. ${formatDuration(Math.max(0, st.pendingRecoveryAfter - now))} left. If this was not you, cancel it.`, 'New phone request')
      : null,
    cancelBtn,
    button('Withdraw funds', () => go('/withdraw'), { icon: 'out' }),
    button('Practise the exit (Recovery Drill)', () => go(`/drill?account=${u.account}`), { variant: 'secondary', icon: 'shield' }),
    msg,
    h(
      'button',
      {
        class: 'linkish',
        type: 'button',
        onclick: () => {
          session.set(null);
          go('/');
        },
      },
      'Lock',
    ),
  );
}

function drillPage(q: URLSearchParams) {
  const account = accountParam(q) ?? session.get()?.account ?? lastKnown()?.account ?? null;
  const origin = q.get('origin') ?? '';
  const msg = h('div', {});
  const btn = button('Practise the exit', () => void run(), { icon: 'shield' });
  const run = async () => {
    msg.replaceChildren();
    if (!account) return go('/unlock');
    setBusy(btn, true, 'Preparing…');
    try {
      const before = await status(account);
      const target = await targetFor(account);
      const out = await signAndSubmit(encodeProveExit(), (p) => setBusy(btn, true, PHASE_TEXT[p]), target);
      const after = await status(account);
      const proven = out.status === 'success' && after.proofFresh && after.lastProofAt > before.lastProofAt;
      if (proven && window.opener && PORTAL.appOrigins.includes(origin)) {
        (window.opener as Window).postMessage({ type: 'exit:drill-complete', account }, origin);
      }
      resultView(
        proven ? out : { ...out, status: 'failed', reason: out.reason ?? 'The proof was not recorded.' },
        'Backup verified',
        `Your backup key signed a zero-value proof and the network recorded it (ExitProven). No money moved. Everyday daily limit: ${formatUsdc(after.dailyLimit, 0)} USDC.`,
        () => (window.opener ? window.close() : go('/wallet')),
      );
    } catch (e) {
      setBusy(btn, false, 'Practise the exit');
      msg.replaceChildren(alertBox('danger', errorText(e)));
    }
  };
  shell(
    art('shield'),
    h('h1', {}, 'Check your backup'),
    h('p', { class: 'lead' }, 'Make sure your emergency access works. Your backup passkey signs a zero-value proof; nothing moves.'),
    account ? h('div', { class: 'kv' }, h('div', {}, h('span', { class: 'k' }, 'Wallet'), h('span', { class: 'v mono' }, shortAddress(account))), h('div', {}, h('span', { class: 'k' }, 'Route'), h('span', { class: 'v' }, relayLabel()))) : null,
    btn,
    msg,
  );
}

async function withdrawPage() {
  const u = session.get();
  if (!u) return go('/unlock');
  const st = await status(u.account).catch(() => null);
  if (!st) return shell(alertBox('danger', 'Could not read your balance from the network.'), button('Back', () => go('/wallet')));
  const dest = h('input', { class: 'input mono', id: 'dest', placeholder: '0x… destination wallet address', autocomplete: 'off', spellcheck: 'false' }) as HTMLInputElement;
  const amt = h('input', { class: 'input', id: 'amt', inputmode: 'decimal', value: formatUsdc(st.balance, 6).replace(/,/g, '') }) as HTMLInputElement;
  const msg = h('div', {});
  const btn = button('Review withdrawal', () => void review(), { icon: 'arrow' });
  const review = async () => {
    msg.replaceChildren();
    const to = dest.value.trim();
    if (!isAddress(to)) return msg.append(alertBox('danger', 'Enter a valid 0x… address on this test network.'));
    if (to.toLowerCase() === u.account.toLowerCase()) return msg.append(alertBox('danger', 'That is this wallet. Choose a different destination.'));
    let amount: bigint;
    try {
      amount = parseUsdc(amt.value);
    } catch (e) {
      return msg.append(alertBox('danger', errorText(e)));
    }
    if (amount <= 0n || amount > st.balance) return msg.append(alertBox('danger', 'Amount must be above zero and at most your balance.'));
    const confirmBtn = button('Confirm with backup passkey', () => void submit(), { icon: 'key' });
    const submit = async () => {
      setBusy(confirmBtn, true);
      try {
        const out = await signAndSubmit(encodeExitWithdraw(deployment().token, getAddress(to), amount), (p) => setBusy(confirmBtn, true, PHASE_TEXT[p]));
        resultView(out, 'Withdrawal confirmed', `${formatUsdc(amount)} test USDC left your EXIT wallet for ${shortAddress(to)}.`, () => go('/wallet'));
      } catch (e) {
        setBusy(confirmBtn, false, 'Confirm with backup passkey');
        msg.replaceChildren(alertBox('danger', errorText(e)));
      }
    };
    shell(
      h('h1', {}, 'Review withdrawal'),
      h(
        'div',
        { class: 'kv' },
        h('div', {}, h('span', { class: 'k' }, 'From'), h('span', { class: 'v mono' }, shortAddress(u.account))),
        h('div', {}, h('span', { class: 'k' }, 'To'), h('span', { class: 'v mono' }, to)),
        h('div', {}, h('span', { class: 'k' }, 'Amount'), h('span', { class: 'v' }, `${formatUsdc(amount, 6)} test USDC (${formatInrFromUsdc(amount)})`)),
        h('div', {}, h('span', { class: 'k' }, 'Network'), h('span', { class: 'v' }, PORTAL.chainLabel)),
        h('div', {}, h('span', { class: 'k' }, 'Route'), h('span', { class: 'v' }, relayLabel())),
      ),
      alertBox('warning', 'Withdrawals cannot be undone. Check the address carefully.'),
      confirmBtn,
      msg,
      h('button', { class: 'linkish', type: 'button', onclick: () => void withdrawPage() }, 'Change'),
    );
  };
  shell(
    h('h1', {}, 'Withdraw funds'),
    h('p', { class: 'lead' }, `Available: ${formatUsdc(st.balance)} test USDC (${formatInrFromUsdc(st.balance)})`),
    h('div', { class: 'field' }, h('label', { class: 'field-label', for: 'dest' }, 'Destination address'), dest),
    h('div', { class: 'field' }, h('label', { class: 'field-label', for: 'amt' }, 'Amount (test USDC)'), amt),
    btn,
    msg,
    h('button', { class: 'linkish', type: 'button', onclick: () => go('/wallet') }, 'Back'),
  );
}

// ------------------------------------------------------------------ router
function render() {
  const { path, q } = route();
  switch (path) {
    case '/register':
      return registerPage(q);
    case '/unlock':
      return unlockPage(q);
    case '/wallet':
      return void walletPage();
    case '/drill':
      return drillPage(q);
    case '/withdraw':
      return void withdrawPage();
    default:
      return introPage();
  }
}

window.addEventListener('hashchange', render);
render();
