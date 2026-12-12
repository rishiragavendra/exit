import { randomUUID } from 'node:crypto';
import { decodeEventLog, getAbiItem, type Address, type Hex, type Log } from 'viem';
import { claimEscrowAbi, exitAccountAbi, mockUsdcAbi } from '@exit/config';
import { ClaimStatus, formatInrFromUsdc, formatUsdc, maskPhone, readClaim } from '@exit/sdk';
import type { Deps, UserRow } from '../context';

const CHUNK = 5_000n;
const MAX_LOOKBACK = 200_000n;

async function getLogsChunked(
  deps: Deps,
  params: { address: Address; events?: readonly unknown[]; event?: unknown; args?: Record<string, unknown> },
  fromBlock: bigint,
  toBlock: bigint,
): Promise<Log[]> {
  const out: Log[] = [];
  for (let start = fromBlock; start <= toBlock; start += CHUNK) {
    const end = start + CHUNK - 1n > toBlock ? toBlock : start + CHUNK - 1n;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const logs = await deps.chain.publicClient.getLogs({ ...(params as any), fromBlock: start, toBlock: end });
    out.push(...(logs as Log[]));
  }
  return out;
}

const ACCOUNT_EVENTS = [
  'KeyAdded',
  'KeyQuarantined',
  'ExitKeyPending',
  'ExitProven',
  'ProofReset',
  'RecoveryStarted',
  'RecoveryCancelled',
  'RecoveryFinalized',
] as const;

function startBlock(user: UserRow, latest: bigint): bigint {
  const created = user.created_block != null ? BigInt(user.created_block) : latest > MAX_LOOKBACK ? latest - MAX_LOOKBACK : 0n;
  const synced = user.events_synced_block != null ? BigInt(user.events_synced_block) + 1n : created;
  const floor = latest > MAX_LOOKBACK ? latest - MAX_LOOKBACK : 0n;
  return synced > floor ? synced : floor;
}

/** Reads new account and token events since the last sync and stores them as deduplicated notifications. */
export async function syncNotifications(deps: Deps, user: UserRow): Promise<void> {
  if (!user.account) return;
  const account = user.account as Address;
  const latest = await deps.chain.publicClient.getBlockNumber({ cacheTime: 0 });
  const from = startBlock(user, latest);
  if (from > latest) return;
  const accountLogs = await getLogsChunked(
    deps,
    { address: account, events: ACCOUNT_EVENTS.map((name) => getAbiItem({ abi: exitAccountAbi, name })) },
    from,
    latest,
  );
  const incoming = await getLogsChunked(
    deps,
    { address: deps.chain.deployment.token, event: getAbiItem({ abi: mockUsdcAbi, name: 'Transfer' }), args: { to: account } },
    from,
    latest,
  );
  const items: { ref: string; kind: string; title: string; body: string; tx: Hex | null }[] = [];
  for (const log of accountLogs as (Log & { eventName?: string; args?: Record<string, unknown> })[]) {
    const ref = `${log.transactionHash}:${log.logIndex}`;
    const a = log.args ?? {};
    switch (log.eventName) {
      case 'KeyAdded':
        if (Number(a.role) === 2) items.push({ ref, kind: 'backup', title: 'Backup access registered', body: 'Your independent backup key is now registered. Check it once to raise your daily limit.', tx: log.transactionHash });
        else if (Number(a.index) > 0) items.push({ ref, kind: 'security', title: 'New everyday key added', body: 'A new device key was added to your wallet.', tx: log.transactionHash });
        break;
      case 'ExitKeyPending':
        items.push({ ref, kind: 'security', title: 'Backup registration waiting', body: 'Backup access will activate after the safety delay. If this was not you, cancel it in Safety Centre.', tx: log.transactionHash });
        break;
      case 'ExitProven':
        items.push({ ref, kind: 'backup', title: 'Backup checked', body: 'Your backup access worked. Your higher daily limit is active.', tx: log.transactionHash });
        break;
      case 'ProofReset':
        items.push({ ref, kind: 'security', title: 'Check your backup again', body: `Your backup check was reset (${String(a.reason ?? 'key change')}). Your daily limit is back to the starter amount.`, tx: log.transactionHash });
        break;
      case 'RecoveryStarted':
        items.push({ ref, kind: 'alert', title: 'New phone request', body: 'Someone asked to move this wallet to a new phone. If this was not you, cancel it now in Safety Centre.', tx: log.transactionHash });
        break;
      case 'RecoveryCancelled':
        items.push({ ref, kind: 'security', title: 'New phone request cancelled', body: 'The request was cancelled. Payments are active again.', tx: log.transactionHash });
        break;
      case 'RecoveryFinalized':
        items.push({ ref, kind: 'alert', title: 'Wallet moved to a new phone', body: 'Old everyday keys were quarantined. Check your backup again to restore the higher limit.', tx: log.transactionHash });
        break;
      case 'KeyQuarantined':
        items.push({ ref, kind: 'security', title: 'Old device key quarantined', body: 'An old everyday key can no longer sign for this wallet.', tx: log.transactionHash });
        break;
    }
  }
  for (const log of incoming as (Log & { args?: { from?: Address; amount?: bigint } })[]) {
    const v = log.args?.amount ?? 0n;
    if (v === 0n) continue;
    items.push({
      ref: `${log.transactionHash}:${log.logIndex}`,
      kind: 'payment',
      title: `You received ${formatInrFromUsdc(v)}`,
      body: `${formatUsdc(v)} test USDC arrived in your wallet.`,
      tx: log.transactionHash,
    });
  }
  for (const n of items) {
    await deps.db.query(
      `INSERT INTO notifications (id, user_id, ref, kind, title, body, tx_hash) VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (user_id, ref) DO NOTHING`,
      [randomUUID(), user.id, n.ref, n.kind, n.title, n.body, n.tx],
    );
  }
  await deps.db.query(`UPDATE users SET events_synced_block = $1 WHERE id = $2`, [latest.toString(), user.id]);
}

export interface ActivityItem {
  txHash: Hex;
  logIndex: number;
  blockNumber: string;
  timestamp: number;
  direction: 'in' | 'out';
  amount: string;
  counterparty: Address;
  counterpartyLabel: string;
}

/** Token movements in and out of the account, labelled for people (newest first). */
export async function readActivity(deps: Deps, user: UserRow, limit = 50): Promise<ActivityItem[]> {
  if (!user.account) return [];
  const account = user.account as Address;
  const latest = await deps.chain.publicClient.getBlockNumber({ cacheTime: 0 });
  const from = user.created_block != null ? BigInt(user.created_block) : latest > MAX_LOOKBACK ? latest - MAX_LOOKBACK : 0n;
  const floor = latest > MAX_LOOKBACK ? latest - MAX_LOOKBACK : 0n;
  const start = from > floor ? from : floor;
  const transfer = getAbiItem({ abi: mockUsdcAbi, name: 'Transfer' });
  const token = deps.chain.deployment.token;
  const [ins, outs] = await Promise.all([
    getLogsChunked(deps, { address: token, event: transfer, args: { to: account } }, start, latest),
    getLogsChunked(deps, { address: token, event: transfer, args: { from: account } }, start, latest),
  ]);
  type TLog = Log & { args: { from: Address; to: Address; amount: bigint } };
  const rows = [
    ...(ins as TLog[]).map((l) => ({ l, direction: 'in' as const, cp: l.args.from })),
    ...(outs as TLog[]).map((l) => ({ l, direction: 'out' as const, cp: l.args.to })),
  ]
    .filter((r) => r.l.args.amount > 0n)
    .sort((a, b) => Number((b.l.blockNumber ?? 0n) - (a.l.blockNumber ?? 0n)) || (b.l.logIndex ?? 0) - (a.l.logIndex ?? 0))
    .slice(0, limit);

  const blockTimes = new Map<bigint, number>();
  for (const r of rows) {
    const bn = r.l.blockNumber ?? 0n;
    if (!blockTimes.has(bn)) {
      const b = await deps.chain.publicClient.getBlock({ blockNumber: bn });
      blockTimes.set(bn, Number(b.timestamp));
    }
  }
  const relayer = deps.chain.relayer.account.address.toLowerCase();
  const escrow = deps.chain.deployment.escrow.toLowerCase();

  // Escrow movements: find the claim in the same transaction to name the real other party.
  const escrowParty = new Map<string, { party: string; note: string }>();
  for (const r of rows) {
    if (r.cp.toLowerCase() !== escrow) continue;
    const key = `${r.l.transactionHash}:${r.l.logIndex}`;
    try {
      const receipt = await deps.chain.publicClient.getTransactionReceipt({ hash: r.l.transactionHash as Hex });
      for (const log of receipt.logs) {
        if (log.address.toLowerCase() !== escrow) continue;
        let ev;
        try {
          ev = decodeEventLog({ abi: claimEscrowAbi, data: log.data, topics: log.topics });
        } catch {
          continue;
        }
        const claimId = (ev.args as { claimId?: Hex }).claimId;
        if (!claimId) continue;
        const claim = await readClaim(deps.chain.publicClient, deps.chain.deployment.escrow, claimId);
        if (ev.eventName === 'Claimed') escrowParty.set(key, { party: claim.sender, note: 'payment link' });
        else if (ev.eventName === 'Deposited')
          escrowParty.set(key, claim.status === ClaimStatus.CLAIMED ? { party: claim.recipient, note: 'payment link, claimed' } : { party: '', note: claim.status === ClaimStatus.OPEN ? 'Payment link (waiting to be claimed)' : 'Payment link (returned)' });
        else if (ev.eventName === 'Cancelled' || ev.eventName === 'Refunded') escrowParty.set(key, { party: '', note: 'Payment link returned to you' });
      }
    } catch {
      // keep the generic label
    }
  }

  const cps = [...new Set([...rows.map((r) => r.cp.toLowerCase()), ...[...escrowParty.values()].map((p) => p.party.toLowerCase()).filter(Boolean)])];
  const labels = new Map<string, string>();
  if (cps.length) {
    const placeholders = cps.map((_, i) => `$${i + 1}`).join(', ');
    const found = await deps.db.query<{ account: string; display_name: string | null; phone: string }>(
      `SELECT account, display_name, phone FROM users WHERE lower(account) IN (${placeholders})`,
      cps,
    );
    for (const f of found) labels.set(f.account.toLowerCase(), f.display_name ? `${f.display_name} · ${maskPhone(f.phone)}` : maskPhone(f.phone));
  }
  const nameOf = (addr: string) => {
    const a = addr.toLowerCase();
    if (a === relayer) return 'Asha (EXIT demo sender)';
    return labels.get(a) ?? `${addr.slice(0, 6)}…${addr.slice(-4)}`;
  };
  return rows.map((r) => {
    const cp = r.cp.toLowerCase();
    let label: string;
    if (cp === escrow) {
      const p = escrowParty.get(`${r.l.transactionHash}:${r.l.logIndex}`);
      label = !p ? (r.direction === 'in' ? 'Payment link' : 'Payment link (waiting to be claimed)') : p.party ? `${nameOf(p.party)} (${p.note})` : p.note;
    } else {
      label = nameOf(cp);
    }
    return {
      txHash: r.l.transactionHash as Hex,
      logIndex: r.l.logIndex ?? 0,
      blockNumber: (r.l.blockNumber ?? 0n).toString(),
      timestamp: blockTimes.get(r.l.blockNumber ?? 0n) ?? 0,
      direction: r.direction,
      amount: r.l.args.amount.toString(),
      counterparty: r.cp,
      counterpartyLabel: label,
    };
  });
}
