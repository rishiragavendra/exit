import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ChildProcess } from 'node:child_process';
import type { Address, Hex } from 'viem';
import type { Deployment } from '@exit/config';
import {
  encodeAddExitKey,
  encodeCancelRecovery,
  encodeExecuteApp,
  encodeExitWithdraw,
  encodeProveExit,
  escrowClaimCall,
  findKeyIndex,
  readAccountStatus,
  readKeys,
  tokenTransferCall,
  waitForUserOp,
} from '@exit/sdk';
import { APP_ORIGIN, Client, SoftPasskey, increaseTime, makeTestApp, signedOp, startAnvil, submitIndependently } from './harness';
import type { Deps } from '../src/context';

const RIYA = '+919000000001';
const ARJUN = '+919000043210';

let anvil: ChildProcess;
let rpcUrl: string;
let deps: Deps;
let deployment: Deployment;
let riya: Client;
let arjun: Client;
let app: Awaited<ReturnType<typeof makeTestApp>>['app'];
let riyaAccount: Address;
let arjunAccount: Address;
const riyaApp = new SoftPasskey(APP_ORIGIN, 'app.localhost');
const riyaExit = new SoftPasskey('http://exit.localhost:5174', 'exit.localhost');
const riyaNewPhone = new SoftPasskey(APP_ORIGIN, 'app.localhost');
const arjunApp = new SoftPasskey(APP_ORIGIN, 'app.localhost');

const status = () => readAccountStatus(deps.chain.publicClient, riyaAccount, deployment.token);

async function claimViaSponsor(client: Client, account: Address, key: SoftPasskey, keyIndex: bigint, claimId: Hex, secret: Hex) {
  const att = await client.req('POST', '/api/claims/attest', { claimId, linkSecret: secret });
  if (att.status !== 200) return { attest: att, outcome: null };
  const op = await signedOp(deps, account, encodeExecuteApp([escrowClaimCall(deployment.escrow, claimId, BigInt(att.json.deadline), att.json.attestation)]), keyIndex, key);
  const sub = await client.sponsor(op);
  expect(sub.status).toBe(200);
  return { attest: att, outcome: await waitForUserOp(deps.chain.publicClient, sub.json.txHash) };
}

function linkParts(link: string): { claimId: Hex; secret: Hex } {
  const u = new URL(link);
  return { claimId: u.pathname.split('/').pop() as Hex, secret: `0x${u.hash.slice(3)}` as Hex };
}

beforeAll(async () => {
  const port = 18_545 + Math.floor(Math.random() * 1000);
  ({ proc: anvil, rpcUrl } = await startAnvil(port));
  ({ app, deps, deployment } = await makeTestApp(rpcUrl));
  riya = new Client(app);
  arjun = new Client(app);
}, 60_000);

afterAll(async () => {
  anvil?.kill();
  await deps?.db.close();
});

describe('EXIT API against a real local chain', () => {
  it('reports healthy dependencies', async () => {
    const r = await riya.req('GET', '/api/health');
    expect(r.status).toBe(200);
    expect(r.json.ok).toBe(true);
    expect(r.json.checks.chain.verifierMatchesDeployment).toBe(true);
  });

  it('runs the synthetic OTP lifecycle', async () => {
    const bad = await riya.req('POST', '/api/auth/otp/request', { phone: '9876543210' });
    expect(bad.status).toBe(400);
    const r = await riya.req('POST', '/api/auth/otp/request', { phone: '90000 00001' });
    expect(r.status).toBe(200);
    expect(r.json.testCode).toMatch(/^\d{6}$/);
    const cooldown = await riya.req('POST', '/api/auth/otp/request', { phone: '90000 00001' });
    expect(cooldown.status).toBe(429);
    const wrongCode = r.json.testCode === '000000' ? '111111' : '000000';
    const wrong = await riya.req('POST', '/api/auth/otp/verify', { challengeId: r.json.challengeId, code: wrongCode });
    expect(wrong.status).toBe(400);
    expect(wrong.json.error.message).toMatch(/attempts? left/);
    const ok = await riya.req('POST', '/api/auth/otp/verify', { challengeId: r.json.challengeId, code: r.json.testCode });
    expect(ok.status).toBe(200);
    expect(ok.json.user.phone).toBe(RIYA);
    expect(riya.cookie).toMatch(/^exit_session=/);
    const reuse = await new Client(app).req('POST', '/api/auth/otp/verify', { challengeId: r.json.challengeId, code: r.json.testCode });
    expect(reuse.status).toBe(400);
    const me = await riya.req('GET', '/api/auth/me');
    expect(me.json.user.phone).toBe(RIYA);
  });

  it('blocks cross-site writes', async () => {
    const noHeader = await riya.req('POST', '/api/auth/logout', {}, { 'x-exit-client': '' });
    expect(noHeader.status).toBe(403);
    const evil = await riya.req('POST', '/api/auth/logout', {}, { origin: 'https://evil.example' });
    expect(evil.status).toBe(403);
    const anon = await new Client(app).req('POST', '/api/wallet', { credentialId: 'x'.repeat(20), x: '1', y: '2' });
    expect(anon.status).toBe(401);
  });

  it('creates the wallet for the first everyday passkey (idempotent)', async () => {
    const r = await riya.req('POST', '/api/wallet', { credentialId: riyaApp.credentialId, x: riyaApp.x.toString(), y: riyaApp.y.toString(), displayName: 'Riya' });
    expect(r.status).toBe(200);
    riyaAccount = r.json.user.account;
    expect(riyaAccount).toMatch(/^0x[0-9a-fA-F]{40}$/);
    const again = await riya.req('POST', '/api/wallet', { credentialId: riyaApp.credentialId, x: riyaApp.x.toString(), y: riyaApp.y.toString() });
    expect(again.json.user.account).toBe(riyaAccount);
    const other = new SoftPasskey(APP_ORIGIN, 'app.localhost');
    const clash = await riya.req('POST', '/api/wallet', { credentialId: other.credentialId, x: other.x.toString(), y: other.y.toString() });
    expect(clash.status).toBe(409);
    const s = await status();
    expect(s.deployed).toBe(true);
    expect(s.hasExitKey).toBe(false);
    expect(s.dailyLimit).toBe(25_000_000n);
  });

  it('receives a starter payment by phone before backup is set up', async () => {
    const send = await riya.req('POST', '/api/claims/demo-send', { phone: RIYA, amount: '20' });
    expect(send.status).toBe(200);
    const { claimId, secret } = linkParts(send.json.link);
    const meta = await riya.req('GET', `/api/claims/${claimId}/meta`);
    expect(meta.json.senderLabel).toMatch(/Asha/);
    const wrongSecret = await riya.req('POST', '/api/claims/attest', { claimId, linkSecret: `0x${'ab'.repeat(32)}` });
    expect(wrongSecret.status).toBe(403);
    const { outcome } = await claimViaSponsor(riya, riyaAccount, riyaApp, 0n, claimId, secret);
    expect(outcome?.status).toBe('success');
    expect((await status()).balance).toBe(20_000_000n);
    const twice = await riya.req('POST', '/api/claims/attest', { claimId, linkSecret: secret });
    expect(twice.status).toBe(400);
  });

  it('keeps a larger first payment in escrow until backup exists (contract-enforced)', async () => {
    const send = await riya.req('POST', '/api/claims/demo-send', { phone: RIYA, amount: '100' });
    const { claimId, secret } = linkParts(send.json.link);
    const { outcome } = await claimViaSponsor(riya, riyaAccount, riyaApp, 0n, claimId, secret);
    expect(outcome?.status).toBe('failed');
    expect(outcome?.reason).toMatch(/backup/i);
    expect((await status()).balance).toBe(20_000_000n);
    (globalThis as any).bigClaim = { claimId, secret };
  });

  it('only relays everyday-key operations for the signed-in wallet, idempotently', async () => {
    const withdraw = await signedOp(deps, riyaAccount, encodeExitWithdraw(deployment.token, riyaAccount, 1n), 0n, riyaApp);
    const r1 = await riya.sponsor(withdraw);
    expect(r1.status).toBe(403);
    await arjun.login(ARJUN);
    const a = await arjun.req('POST', '/api/wallet', { credentialId: arjunApp.credentialId, x: arjunApp.x.toString(), y: arjunApp.y.toString(), displayName: 'Arjun' });
    arjunAccount = a.json.user.account;
    const foreign = await signedOp(deps, riyaAccount, encodeExecuteApp([tokenTransferCall(deployment.token, arjunAccount, 1n)]), 0n, riyaApp);
    expect((await arjun.sponsor(foreign)).status).toBe(403);

    const look = await riya.req('POST', '/api/wallet/recipients/lookup', { phone: '90000 43210' });
    expect(look.json.registered).toBe(true);
    expect(look.json.account).toBe(arjunAccount);
    const pay = await signedOp(deps, riyaAccount, encodeExecuteApp([tokenTransferCall(deployment.token, arjunAccount, 5_000_000n)]), 0n, riyaApp);
    const intent = crypto.randomUUID();
    const s1 = await riya.sponsor(pay, intent);
    expect(s1.status).toBe(200);
    const s2 = await riya.sponsor(pay, intent);
    expect(s2.json.duplicate).toBe(true);
    expect(s2.json.txHash).toBe(s1.json.txHash);
    expect((await waitForUserOp(deps.chain.publicClient, s1.json.txHash)).status).toBe('success');
  });

  it('enforces the starter daily limit on chain', async () => {
    // already spent 5 today; 21 more would make 26 > 25
    const over = await signedOp(deps, riyaAccount, encodeExecuteApp([tokenTransferCall(deployment.token, arjunAccount, 21_000_000n)]), 0n, riyaApp);
    const r = await riya.sponsor(over);
    const outcome = await waitForUserOp(deps.chain.publicClient, r.json.txHash);
    expect(outcome.status).toBe('failed');
    expect(outcome.reason).toMatch(/daily limit/i);
  });

  it('registers the Exit Key and proves it WITHOUT the API (Recovery Drill)', async () => {
    const add = await signedOp(deps, riyaAccount, encodeAddExitKey(riyaExit.x, riyaExit.y), 0n, riyaApp);
    const r = await riya.sponsor(add);
    expect((await waitForUserOp(deps.chain.publicClient, r.json.txHash)).status).toBe('success');
    let s = await status();
    expect(s.hasExitKey).toBe(true);
    expect(s.proofFresh).toBe(false);
    const exitIndex = BigInt(s.exitKeyIndex!);
    // The main API refuses to relay EXIT-key operations...
    const drill = await signedOp(deps, riyaAccount, encodeProveExit(), exitIndex, riyaExit);
    expect((await riya.sponsor(drill)).status).toBe(403);
    // ...so the portal submits it through its own independent route.
    const outcome = await submitIndependently(rpcUrl, deployment, drill);
    expect(outcome.status).toBe('success');
    s = await status();
    expect(s.proofFresh).toBe(true);
    expect(s.dailyLimit).toBe(250_000_000n);
  });

  it('releases the larger escrow payment once backup exists, and notifies', async () => {
    const { claimId, secret } = (globalThis as any).bigClaim;
    const { outcome } = await claimViaSponsor(riya, riyaAccount, riyaApp, 0n, claimId, secret);
    expect(outcome?.status).toBe('success');
    expect((await status()).balance).toBe(115_000_000n);
    const n = await riya.req('GET', '/api/notifications');
    const titles = n.json.notifications.map((x: { title: string }) => x.title);
    expect(titles, JSON.stringify(n.json)).toContain('Backup checked');
    expect(titles).toContain('Backup access registered');
    expect(titles.some((t: string) => t.startsWith('You received')), JSON.stringify(titles)).toBe(true);
    const act = await riya.req('GET', '/api/activity');
    expect(act.json.items.length).toBeGreaterThanOrEqual(3);
    expect(
      act.json.items.some((i: { counterpartyLabel: string }) => i.counterpartyLabel.includes('Arjun')),
      JSON.stringify(act.json.items.map((i: { counterpartyLabel: string }) => i.counterpartyLabel)),
    ).toBe(true);
  });

  it('runs a delayed, cancellable new-phone recovery with quarantine', async () => {
    const req1 = await riya.req('POST', '/api/recovery/request', { credentialId: riyaNewPhone.credentialId, x: riyaNewPhone.x.toString(), y: riyaNewPhone.y.toString() });
    expect(req1.status).toBe(200);
    expect((await status()).dailyLimit).toBe(0n);
    // APP payments pause
    const paused = await signedOp(deps, riyaAccount, encodeExecuteApp([tokenTransferCall(deployment.token, arjunAccount, 1_000_000n)]), 0n, riyaApp);
    expect((await waitForUserOp(deps.chain.publicClient, (await riya.sponsor(paused)).json.txHash)).reason).toMatch(/paused/i);
    // the old phone cancels
    const cancel = await signedOp(deps, riyaAccount, encodeCancelRecovery(), 0n, riyaApp);
    expect((await waitForUserOp(deps.chain.publicClient, (await riya.sponsor(cancel)).json.txHash)).status).toBe('success');
    expect((await status()).pendingRecoveryAfter).toBe(0);

    // request again and let the delay pass
    const req2 = await riya.req('POST', '/api/recovery/request', { credentialId: riyaNewPhone.credentialId, x: riyaNewPhone.x.toString(), y: riyaNewPhone.y.toString() });
    expect(req2.status).toBe(200);
    const early = await riya.req('POST', '/api/recovery/finalize', { which: 'recovery' });
    expect(early.status).toBe(400);
    await increaseTime(rpcUrl, 121);
    const fin = await riya.req('POST', '/api/recovery/finalize', { which: 'recovery' });
    expect(fin.status).toBe(200);
    const keys = await readKeys(deps.chain.publicClient, riyaAccount);
    expect(keys[0]!.quarantined).toBe(true);
    const s = await status();
    expect(s.proofFresh).toBe(false);
    expect(s.dailyLimit).toBe(25_000_000n);
    const sync = await riya.req('POST', '/api/wallet/sync', {});
    expect(sync.json.user.appKey.x).toBe(riyaNewPhone.x.toString());
    const newIdx = BigInt(findKeyIndex(keys, riyaNewPhone.x, riyaNewPhone.y)!);
    const pay = await signedOp(deps, riyaAccount, encodeExecuteApp([tokenTransferCall(deployment.token, arjunAccount, 2_000_000n)]), newIdx, riyaNewPhone);
    expect((await waitForUserOp(deps.chain.publicClient, (await riya.sponsor(pay)).json.txHash)).status).toBe('success');
  });

  it('KILL THE APP: the Exit Key withdraws everything with no API involved', async () => {
    const before = await status();
    const exitIndex = BigInt(before.exitKeyIndex!);
    const dest = '0x000000000000000000000000000000000000dEaD' as Address;
    const op = await signedOp(deps, riyaAccount, encodeExitWithdraw(deployment.token, dest, before.balance), exitIndex, riyaExit);
    const outcome = await submitIndependently(rpcUrl, deployment, op);
    expect(outcome.status).toBe('success');
    expect((await status()).balance).toBe(0n);
  });
});
