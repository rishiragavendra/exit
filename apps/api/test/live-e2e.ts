/**
 * Live end-to-end check against a deployed EXIT (Base Sepolia). Not part of the unit suite.
 *   npx tsx test/live-e2e.ts https://exit-proof-wallet.vercel.app https://exit-proof-backup.vercel.app <portalRelayerKey>
 * Uses fresh test-mode phone numbers and software passkeys; spends only test ETH.
 * Sign-in is by email code. This script can only read codes from a deployment that shows them on screen
 * (development, no SMTP). A deployment that really emails codes is checked in the browser instead.
 */
import { createHash, generateKeyPairSync, sign as nodeSign, type KeyObject } from 'node:crypto';
import { createWalletClient, http, type Address, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import {
  buildUserOp,
  encodeAccountSignature,
  encodeAddExitKey,
  encodeExecuteApp,
  encodeExitWithdraw,
  encodeProveExit,
  escrowClaimCall,
  getUserOpHash,
  makePublicClient,
  readAccountStatus,
  serializeUserOp,
  submitUserOp,
  toViemChain,
  toWebAuthnAuth,
  tokenTransferCall,
  waitForUserOp,
  type UserOperationV06,
} from '@exit/sdk';

const [APP, PORTAL, PORTAL_KEY] = process.argv.slice(2) as [string, string, Hex];
if (!APP || !PORTAL || !PORTAL_KEY) throw new Error('usage: live-e2e.ts <appOrigin> <portalOrigin> <portalRelayerKey>');

let pass = 0;
let fail = 0;
function check(name: string, ok: boolean, detail = '') {
  if (ok) pass++;
  else fail++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
}

class SoftPasskey {
  private readonly key: KeyObject;
  readonly x: bigint;
  readonly y: bigint;
  constructor(private readonly origin: string) {
    const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    this.key = privateKey;
    const jwk = publicKey.export({ format: 'jwk' });
    this.x = BigInt(`0x${Buffer.from(jwk.x!, 'base64url').toString('hex')}`);
    this.y = BigInt(`0x${Buffer.from(jwk.y!, 'base64url').toString('hex')}`);
  }
  get credentialId() {
    return createHash('sha256').update(this.x.toString()).digest('base64url');
  }
  assert(challenge: Hex) {
    const ch = Buffer.from(challenge.slice(2), 'hex').toString('base64url');
    const clientDataJSON = Buffer.from(JSON.stringify({ type: 'webauthn.get', challenge: ch, origin: this.origin, crossOrigin: false }));
    const authData = Buffer.concat([createHash('sha256').update(new URL(this.origin).hostname).digest(), Buffer.from([0x05, 0, 0, 0, 1])]);
    const der = nodeSign('sha256', Buffer.concat([authData, createHash('sha256').update(clientDataJSON).digest()]), this.key);
    return toWebAuthnAuth({ authenticatorData: authData, clientDataJSON, signatureDer: der });
  }
}

class Client {
  cookie = '';
  async req(method: string, path: string, body?: unknown, extra: Record<string, string> = {}) {
    const res = await fetch(`${APP}${path}`, {
      method,
      headers: {
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        'x-exit-client': 'web',
        origin: APP,
        ...(this.cookie ? { cookie: this.cookie } : {}),
        ...extra,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    for (const c of res.headers.getSetCookie()) this.cookie = c.split(';')[0]!;
    const text = await res.text();
    let json: any = text;
    try {
      json = JSON.parse(text);
    } catch {
      /* not json */
    }
    return { status: res.status, json };
  }
  async login(phone: string) {
    const email = `live.${phone}@example.test`;
    const r = await this.req('POST', '/api/auth/email/request', { email });
    if (r.status !== 200) throw new Error(`email code request ${r.status}: ${JSON.stringify(r.json)}`);
    if (!r.json.devCode) throw new Error('This deployment emails its codes (SMTP is on), so this script cannot read them. Test sign-in in the browser.');
    const v = await this.req('POST', '/api/auth/email/verify', { challengeId: r.json.challengeId, code: r.json.devCode });
    if (v.status !== 200) throw new Error(`email verify ${v.status}: ${JSON.stringify(v.json)}`);
    if (v.json.user.phone) return v.json.user;
    const p = await this.req('POST', '/api/auth/phone/request', { phone });
    const pv = await this.req('POST', '/api/auth/phone/verify', { challengeId: p.json.challengeId, code: p.json.testCode });
    if (pv.status !== 200) throw new Error(`phone verify ${pv.status}: ${JSON.stringify(pv.json)}`);
    return pv.json.user;
  }
  sponsor(op: UserOperationV06, intentId: string = crypto.randomUUID()) {
    return this.req('POST', '/api/sponsor/userop', { intentId, userOp: serializeUserOp(op) });
  }
}

function linkParts(link: string): { claimId: Hex; secret: Hex } {
  const u = new URL(link);
  return { claimId: u.pathname.split('/').pop() as Hex, secret: `0x${u.hash.slice(3)}` as Hex };
}

async function main() {
  const cfg = (await (await fetch(`${APP}/api/config`)).json()) as any;
  const d = cfg.deployment;
  const chainId: number = cfg.chainId;
  const pc = makePublicClient(chainId, cfg.rpcUrl);
  const status = (a: Address) => readAccountStatus(pc, a, d.token);
  const signed = async (sender: Address, callData: Hex, keyIndex: bigint, key: SoftPasskey) => {
    const op = await buildUserOp(pc, d.entryPoint, sender, callData);
    op.signature = encodeAccountSignature(keyIndex, key.assert(getUserOpHash(op, d.entryPoint, chainId)));
    return op;
  };
  const wait = (tx: Hex) => waitForUserOp(pc, tx);
  const portalWallet = createWalletClient({ account: privateKeyToAccount(PORTAL_KEY), chain: toViemChain(chainId, cfg.rpcUrl), transport: http(cfg.rpcUrl) });
  const viaPortal = async (op: UserOperationV06) => wait(await submitUserOp({ publicClient: pc, walletClient: portalWallet, entryPoint: d.entryPoint, op }));

  const tag = String(Date.now()).slice(-5);
  const A_PHONE = `90000${tag}`;
  const B_PHONE = `90000${String((Number(tag) + 1) % 100000).padStart(5, '0')}`;
  console.log(`live e2e on ${APP} (chain ${chainId}); users +91 ${A_PHONE}, +91 ${B_PHONE}`);

  // 1. frontends
  for (const [u, name] of [[`${APP}/`, 'main app page'], [`${APP}/home`, 'deep link /home'], [`${PORTAL}/`, 'Exit Portal page']] as const) {
    const r = await fetch(u);
    const t = await r.text();
    check(name, r.status === 200 && t.includes('<div id='), `HTTP ${r.status}`);
  }
  const health = (await (await fetch(`${APP}/api/health`)).json()) as any;
  check('health ok (db + chain + contracts + verifier)', health.ok && health.checks.chain.contractsDeployed && health.checks.chain.verifierMatchesDeployment);

  // 2. auth + security
  const a = new Client();
  const bad = await a.req('POST', '/api/auth/email/request', { email: 'not-an-email' });
  check('rejects invalid email addresses', bad.status === 400);
  const userA = await a.login(A_PHONE);
  check('email OTP sign-in sets a session', !!userA && a.cookie.includes('exit_session'), a.cookie.split('=')[0]);
  check('session cookie works (/auth/me)', (await a.req('GET', '/api/auth/me')).json?.user?.phone?.endsWith(A_PHONE));
  check('blocks cross-site writes (bad Origin)', (await a.req('POST', '/api/auth/logout', {}, { origin: 'https://evil.example' })).status === 403);
  check('blocks writes without client header', (await a.req('POST', '/api/auth/logout', {}, { 'x-exit-client': '' })).status === 403);

  // 3. wallet
  const aApp = new SoftPasskey(APP);
  const w = await a.req('POST', '/api/wallet', { credentialId: aApp.credentialId, x: aApp.x.toString(), y: aApp.y.toString(), displayName: 'Live Test A' });
  const A = w.json?.user?.account as Address;
  check('creates smart wallet on chain', w.status === 200 && /^0x[0-9a-fA-F]{40}$/.test(A ?? ''), A);
  let s = await status(A);
  check('wallet deployed with 25 USDC starter limit', s.deployed && s.dailyLimit === 25_000_000n);

  // 4. receive-first claim
  const send = await a.req('POST', '/api/claims/demo-send', { phone: A_PHONE, amount: '20' });
  check('demo payment link created', send.status === 200, send.status !== 200 ? JSON.stringify(send.json) : '');
  const { claimId, secret } = linkParts(send.json.link);
  const att = await a.req('POST', '/api/claims/attest', { claimId, linkSecret: secret });
  check('claim attestation issued', att.status === 200);
  const claimOp = await signed(A, encodeExecuteApp([escrowClaimCall(d.escrow, claimId, BigInt(att.json.deadline), att.json.attestation)]), 0n, aApp);
  const cs = await a.sponsor(claimOp);
  const co = cs.status === 200 ? await wait(cs.json.txHash) : null;
  check('claim relayed and mined', co?.status === 'success', co?.reason ?? JSON.stringify(cs.json));
  check('balance is 20 USDC', (await status(A)).balance === 20_000_000n);

  // 5. pay another user
  const b = new Client();
  await b.login(B_PHONE);
  const bApp = new SoftPasskey(APP);
  const B = (await b.req('POST', '/api/wallet', { credentialId: bApp.credentialId, x: bApp.x.toString(), y: bApp.y.toString(), displayName: 'Live Test B' })).json.user.account as Address;
  const look = await a.req('POST', '/api/wallet/recipients/lookup', { phone: B_PHONE });
  check('recipient lookup by phone', look.json?.registered === true && look.json?.account === B);
  const pay = await signed(A, encodeExecuteApp([tokenTransferCall(d.token, B, 5_000_000n)]), 0n, aApp);
  const intent = crypto.randomUUID();
  const p1 = await a.sponsor(pay, intent);
  const p2 = await a.sponsor(pay, intent);
  check('duplicate submit is idempotent', p2.json?.duplicate === true && p2.json?.txHash === p1.json?.txHash);
  check('payment of 5 USDC mined', (await wait(p1.json.txHash)).status === 'success');
  check('recipient received 5 USDC', (await status(B)).balance === 5_000_000n);
  check("relayer refuses another user's operation", (await b.sponsor(await signed(A, encodeExecuteApp([tokenTransferCall(d.token, B, 1n)]), 0n, aApp))).status === 403);

  // 6. limits
  const over = await a.sponsor(await signed(A, encodeExecuteApp([tokenTransferCall(d.token, B, 21_000_000n)]), 0n, aApp));
  const oo = await wait(over.json.txHash);
  check('starter daily limit enforced on chain', oo.status === 'failed' && /daily limit/i.test(oo.reason ?? ''), oo.reason);

  // 7. backup key + drill through the portal's independent route
  const aExit = new SoftPasskey(PORTAL);
  const add = await a.sponsor(await signed(A, encodeAddExitKey(aExit.x, aExit.y), 0n, aApp));
  check('backup (Exit) key added', (await wait(add.json.txHash)).status === 'success');
  s = await status(A);
  const exitIdx = BigInt(s.exitKeyIndex!);
  const drill = await signed(A, encodeProveExit(), exitIdx, aExit);
  check('main API refuses to relay Exit-key ops', (await a.sponsor(drill)).status === 403);
  check('Recovery Drill mined via portal relayer (no API)', (await viaPortal(drill)).status === 'success');
  s = await status(A);
  check('limit raised to 250 USDC after drill', s.proofFresh && s.dailyLimit === 250_000_000n);

  // 8. notifications / activity
  const notes = await a.req('GET', '/api/notifications');
  check('notifications endpoint', notes.status === 200, `${Array.isArray(notes.json?.items) ? notes.json.items.length : '?'} items`);
  const act = await a.req('GET', '/api/activity');
  check('activity endpoint', act.status === 200, `${Array.isArray(act.json?.items) ? act.json.items.length : '?'} items`);

  // 9. KILL THE APP: withdraw everything with the Exit key, no API at all
  const dest = privateKeyToAccount(`0x${createHash('sha256').update(`dest${tag}`).digest('hex')}`).address;
  const bal = (await status(A)).balance;
  const wd = await viaPortal(await signed(A, encodeExitWithdraw(d.token, dest, bal), exitIdx, aExit));
  check('KILL THE APP: Exit key withdrew all funds without the API', wd.status === 'success' && (await status(A)).balance === 0n, `${Number(bal) / 1e6} USDC -> ${dest}`);

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}

main().catch((e) => {
  console.error('ABORTED:', e?.message ?? e);
  console.log(`\n${pass} passed, ${fail} failed (aborted)`);
  process.exit(2);
});
