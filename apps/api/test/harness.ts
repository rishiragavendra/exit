import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createHash, generateKeyPairSync, sign as nodeSign, type KeyObject } from 'node:crypto';
import { createWalletClient, http, type Address, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import type { Deployment } from '@exit/config';
import {
  buildUserOp,
  encodeAccountSignature,
  getUserOpHash,
  makePublicClient,
  serializeUserOp,
  submitUserOp,
  toViemChain,
  toWebAuthnAuth,
  waitForUserOp,
  type UserOperationV06,
} from '@exit/sdk';
import { deployAll } from '../../../scripts/deploy-contracts.mjs';
import { ANVIL_KEYS } from '../../../scripts/lib/local-keys.mjs';
import { loadEnv } from '../src/env';
import { openDb } from '../src/db/client';
import { makeChainCtx } from '../src/services/chain';
import { makeLogger } from '../src/log';
import { createApp } from '../src/app';
import type { Deps } from '../src/context';

export const APP_ORIGIN = 'http://app.localhost:5173';

function anvilBin(): string {
  const exe = process.platform === 'win32' ? 'anvil.exe' : 'anvil';
  const local = join(homedir(), '.foundry', 'bin', exe);
  return process.env.ANVIL_BIN ?? (existsSync(local) ? local : exe);
}

export async function startAnvil(port: number): Promise<{ proc: ChildProcess; rpcUrl: string }> {
  const proc = spawn(anvilBin(), ['--port', String(port), '--host', '127.0.0.1', '--silent'], { stdio: 'ignore' });
  const rpcUrl = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100; i++) {
    try {
      const r = await fetch(rpcUrl, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_chainId', params: [] }) });
      if (r.ok) return { proc, rpcUrl };
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  proc.kill();
  throw new Error('anvil did not start (is Foundry installed?)');
}

export async function rpc(rpcUrl: string, method: string, params: unknown[] = []) {
  const r = await fetch(rpcUrl, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
  return (await r.json()) as { result: unknown };
}

export async function increaseTime(rpcUrl: string, seconds: number) {
  await rpc(rpcUrl, 'evm_increaseTime', [seconds]);
  await rpc(rpcUrl, 'evm_mine', []);
}

export async function makeTestApp(rpcUrl: string, extraEnv: Record<string, string> = {}) {
  const verifierAddress = privateKeyToAccount(ANVIL_KEYS.verifier).address;
  const deployment = (await deployAll({ network: 'local', rpcUrl, deployerKey: ANVIL_KEYS.deployer, verifierAddress, write: false, log: () => {} })) as Deployment;
  const env = loadEnv({
    NODE_ENV: 'test',
    CHAIN_ID: '31337',
    RPC_URL: rpcUrl,
    VERIFIER_PRIVATE_KEY: ANVIL_KEYS.verifier,
    RELAYER_PRIVATE_KEY: ANVIL_KEYS.relayer,
    SESSION_SECRET: 'test-session-secret-test-session-secret-0123',
    APP_ORIGIN,
    EXIT_ORIGIN: 'http://exit.localhost:5174',
    DEMO_SENDER: 'true',
    LOG_LEVEL: 'error',
    ...extraEnv,
  });
  const db = await openDb({ dataDir: '', memory: true });
  const deps: Deps = { env, db, chain: makeChainCtx(env, deployment), log: makeLogger('error') };
  return { app: createApp(deps), deps, deployment };
}

/** A software P-256 "passkey" producing the same assertion format a browser authenticator does. */
export class SoftPasskey {
  private readonly key: KeyObject;
  readonly x: bigint;
  readonly y: bigint;
  constructor(private readonly origin: string, private readonly rpId: string) {
    const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    this.key = privateKey;
    const jwk = publicKey.export({ format: 'jwk' });
    this.x = BigInt(`0x${Buffer.from(jwk.x!, 'base64url').toString('hex')}`);
    this.y = BigInt(`0x${Buffer.from(jwk.y!, 'base64url').toString('hex')}`);
  }
  get credentialId(): string {
    return createHash('sha256').update(this.x.toString()).digest('base64url');
  }
  assert(challenge: Hex, flags = 0x05) {
    const ch = Buffer.from(challenge.slice(2), 'hex').toString('base64url');
    const clientDataJSON = Buffer.from(JSON.stringify({ type: 'webauthn.get', challenge: ch, origin: this.origin, crossOrigin: false }));
    const authData = Buffer.concat([createHash('sha256').update(this.rpId).digest(), Buffer.from([flags, 0, 0, 0, 1])]);
    const msg = Buffer.concat([authData, createHash('sha256').update(clientDataJSON).digest()]);
    const der = nodeSign('sha256', msg, this.key);
    return toWebAuthnAuth({ authenticatorData: authData, clientDataJSON, signatureDer: der });
  }
}

export async function signedOp(deps: Deps, sender: Address, callData: Hex, keyIndex: bigint, key: SoftPasskey): Promise<UserOperationV06> {
  const op = await buildUserOp(deps.chain.publicClient, deps.chain.deployment.entryPoint, sender, callData);
  const hash = getUserOpHash(op, deps.chain.deployment.entryPoint, deps.chain.chainId);
  op.signature = encodeAccountSignature(keyIndex, key.assert(hash));
  return op;
}

/** Submits an op WITHOUT the API (as the Exit Portal does), from an independent funded EOA. */
export async function submitIndependently(rpcUrl: string, deployment: Deployment, op: UserOperationV06) {
  const chain = toViemChain(31337, rpcUrl);
  const publicClient = makePublicClient(31337, rpcUrl);
  const walletClient = createWalletClient({ account: privateKeyToAccount(ANVIL_KEYS.exitRelayer), chain, transport: http(rpcUrl) });
  const txHash = await submitUserOp({ publicClient, walletClient, entryPoint: deployment.entryPoint, op });
  return waitForUserOp(publicClient, txHash);
}

/** Tiny cookie-aware client for the Hono app. */
export class Client {
  cookie = '';
  constructor(private readonly app: ReturnType<typeof createApp>) {}
  async req(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
    const res = await this.app.request(path, {
      method,
      headers: {
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        'x-exit-client': 'web',
        origin: APP_ORIGIN,
        ...(this.cookie ? { cookie: this.cookie } : {}),
        ...headers,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const set = res.headers.get('set-cookie');
    if (set) {
      const first = set.split(';')[0]!;
      this.cookie = first.endsWith('=') ? '' : first;
    }
    const text = await res.text();
    let json: any = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = text;
    }
    return { status: res.status, json };
  }
  /** Email sign-in (code shown on screen: tests run without SMTP), then links the phone in test mode. */
  async login(phone: string, email = `u${phone.replace(/\D/g, '')}@example.test`) {
    const r = await this.req('POST', '/api/auth/email/request', { email });
    if (r.status !== 200) throw new Error(`email code request failed: ${JSON.stringify(r.json)}`);
    const v = await this.req('POST', '/api/auth/email/verify', { challengeId: r.json.challengeId, code: r.json.devCode });
    if (v.status !== 200) throw new Error(`email verify failed: ${JSON.stringify(v.json)}`);
    if (v.json.user.phone) return v.json.user;
    const p = await this.req('POST', '/api/auth/phone/request', { phone });
    if (p.status !== 200) throw new Error(`phone code request failed: ${JSON.stringify(p.json)}`);
    const pv = await this.req('POST', '/api/auth/phone/verify', { challengeId: p.json.challengeId, code: p.json.testCode });
    if (pv.status !== 200) throw new Error(`phone verify failed: ${JSON.stringify(pv.json)}`);
    return pv.json.user;
  }
  async sponsor(op: UserOperationV06, intentId = crypto.randomUUID()) {
    return this.req('POST', '/api/sponsor/userop', { intentId, userOp: serializeUserOp(op) });
  }
}
