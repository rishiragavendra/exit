import { randomUUID } from 'node:crypto';
import { decodeEventLog, getAbiItem, type Address, type Hex, type Log } from 'viem';
import { claimEscrowAbi, exitAccountAbi, mockUsdcAbi } from '@exit/config';
import { ClaimStatus, formatInrFromUsdc, formatUsdc, maskPhone, readClaim } from '@exit/sdk';
import type { Deps, UserRow } from '../context';

/**
 * Chain history is indexed incrementally into the chain_logs table instead of being re-read on every
 * request. Public RPCs cap eth_getLogs ranges (Base Sepolia's public endpoint allows 200 blocks), so
 * the indexer learns the allowed range from the RPC's error, scans in pieces of that size, and keeps a
 * cursor so each request only scans blocks it has not seen yet.
 */
const MAX_LOOKBACK = 200_000n;
/** Base Sepolia's public RPC allows 200; providers with a lower cap are learned from their error. */
const DEFAULT_RANGE = 200n;
const MAX_CHUNKS_PER_CALL = 60;
const CONCURRENCY = 8;
/**
 * Stop starting new waves after this long. Every finished wave is saved at once (logs + cursor), so the
 * next request always continues from where this one stopped, even if the server is paused right after
 * responding (serverless). Usually the catch-up is a few hundred blocks and takes well under a second.
 */
const TIME_BUDGET_MS = 2_500;
let logRange = DEFAULT_RANGE;
let inflight: Promise<bigint> | null = null;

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

const min = (a: bigint, b: bigint) => (a < b ? a : b);

function rangeLimitFrom(err: unknown): bigint | null {
  const e = err as { details?: string; shortMessage?: string; message?: string };
  const msg = `${e?.details ?? ''} ${e?.shortMessage ?? ''} ${e?.message ?? String(err)}`;
  const m = /limited to a (\d+) range/i.exec(msg) ?? /(?:block range|range) (?:is )?(?:limited|too large|exceeds?)[^\d]*(\d+)/i.exec(msg);
  if (m) return BigInt(m[1]!);
  return /block range|range too large|exceed.*range|too many blocks|query returned more than/i.test(msg) ? 0n : null;
}

type LogQuery = { address?: Address; events?: readonly unknown[]; event?: unknown };

/** eth_getLogs over [from, to]; on a range-limit error it shrinks the learned range and splits. */
async function getLogsAdaptive(deps: Deps, q: LogQuery, from: bigint, to: bigint): Promise<Log[]> {
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return (await deps.chain.publicClient.getLogs({ ...(q as any), fromBlock: from, toBlock: to })) as Log[];
  } catch (err) {
    const limit = rangeLimitFrom(err);
    if (limit === null || to <= from) throw err;
    const span = to - from + 1n;
    const next = limit > 0n ? min(limit, span - 1n) : span / 2n;
    logRange = next > 0n ? next : 1n;
    const out: Log[] = [];
    for (let s = from; s <= to; s += logRange) out.push(...(await getLogsAdaptive(deps, q, s, min(s + logRange - 1n, to))));
    return out;
  }
}

function jsonArgs(args: unknown): string {
  return JSON.stringify(args ?? {}, (_k, v) => (typeof v === 'bigint' ? v.toString() : v));
}

async function readCursor(deps: Deps): Promise<bigint | null> {
  const rows = await deps.db.query<{ block: string | number }>(`SELECT block FROM indexer_state WHERE name = 'logs'`);
  return rows[0] ? BigInt(rows[0].block) : null;
}

/**
 * Scans new blocks (token transfers + EXIT account events) into chain_logs and returns the last block
 * that is fully indexed. Bounded per call; later calls continue where this one stopped.
 */
export function indexChain(deps: Deps): Promise<bigint> {
  // One scan at a time per instance: parallel requests (notifications + activity) share it.
  inflight ??= runIndex(deps).finally(() => {
    inflight = null;
  });
  return inflight;
}

/** For request handlers: run this request's bounded share of the catch-up. Never loses progress. */
export async function indexForRequest(deps: Deps): Promise<bigint | null> {
  try {
    return await indexChain(deps);
  } catch (e) {
    deps.log.warn('index.failed', { err: String(e).slice(0, 300) });
    return readCursor(deps);
  }
}

type DecodedLog = Log & { eventName?: string; args?: Record<string, unknown> };

/** Stores one wave's logs (100 rows per INSERT) and then moves the cursor to the wave's last block. */
async function saveWave(deps: Deps, logs: DecodedLog[], through: bigint): Promise<void> {
  const rows: unknown[][] = [];
  for (const log of logs) {
    if (!log.eventName || log.transactionHash == null || log.blockNumber == null) continue;
    const a = log.args ?? {};
    const isTransfer = log.eventName === 'Transfer';
    rows.push([
      log.transactionHash,
      log.logIndex ?? 0,
      log.blockNumber.toString(),
      log.address.toLowerCase(),
      log.eventName,
      isTransfer ? String(a.from ?? '').toLowerCase() : null,
      isTransfer ? String(a.to ?? '').toLowerCase() : null,
      jsonArgs(a),
    ]);
  }
  for (let i = 0; i < rows.length; i += 100) {
    const chunk = rows.slice(i, i + 100);
    const values = chunk.map((_, r) => `(${Array.from({ length: 8 }, (_, c) => `$${r * 8 + c + 1}`).join(',')})`).join(',');
    await deps.db.query(
      `INSERT INTO chain_logs (tx_hash, log_index, block_number, address, event, from_addr, to_addr, args)
       VALUES ${values} ON CONFLICT (tx_hash, log_index) DO NOTHING`,
      chunk.flat(),
    );
  }
  // Only after the logs are stored: the cursor never runs ahead of the data.
  await deps.db.query(
    `INSERT INTO indexer_state (name, block) VALUES ('logs', $1)
     ON CONFLICT (name) DO UPDATE SET block = GREATEST(indexer_state.block, EXCLUDED.block)`,
    [through.toString()],
  );
}

async function runIndex(deps: Deps): Promise<bigint> {
  const started = Date.now();
  const latest = await deps.chain.publicClient.getBlockNumber({ cacheTime: 0 });
  const cursor = await readCursor(deps);
  const floor = latest > MAX_LOOKBACK ? latest - MAX_LOOKBACK : 0n;
  const deployed = BigInt(deps.chain.deployment.blockNumber ?? 0);
  let from = cursor != null ? cursor + 1n : deployed > floor ? deployed : floor;
  if (from < floor) from = floor;
  if (from > latest) return latest;

  const token = deps.chain.deployment.token;
  const transfer = getAbiItem({ abi: mockUsdcAbi, name: 'Transfer' });
  const accountEvents = ACCOUNT_EVENTS.map((name) => getAbiItem({ abi: exitAccountAbi, name }));
  const fetchRange = async (s: bigint, e: bigint) => {
    const [t, acc] = await Promise.all([
      getLogsAdaptive(deps, { address: token, event: transfer }, s, e),
      getLogsAdaptive(deps, { events: accountEvents }, s, e),
    ]);
    return [...t, ...acc];
  };

  const target = min(latest, from + logRange * BigInt(MAX_CHUNKS_PER_CALL) - 1n);
  const ranges: [bigint, bigint][] = [];
  for (let s = from; s <= target; s += logRange) ranges.push([s, min(s + logRange - 1n, target)]);
  // Waves run in order and each is saved before the next starts, so progress is never lost.
  let done = from - 1n;
  for (let i = 0; i < ranges.length; i += CONCURRENCY) {
    if (i > 0 && Date.now() - started > TIME_BUDGET_MS) break;
    const slice = ranges.slice(i, i + CONCURRENCY);
    const wave = await Promise.all(slice.map(([s, e]) => fetchRange(s, e)));
    const through = slice[slice.length - 1]![1];
    await saveWave(deps, wave.flat() as DecodedLog[], through);
    done = through;
  }
  return done;
}

interface StoredLog {
  tx_hash: string;
  log_index: number;
  block_number: string | number;
  address: string;
  event: string;
  from_addr: string | null;
  to_addr: string | null;
  args: string;
}

/** Turns newly indexed account and token events into deduplicated notifications. */
export async function syncNotifications(deps: Deps, user: UserRow): Promise<void> {
  if (!user.account) return;
  const acct = user.account.toLowerCase();
  const indexed = await indexForRequest(deps);
  if (indexed == null) return;
  const created = user.created_block != null ? BigInt(user.created_block) : 0n;
  const from = user.events_synced_block != null ? BigInt(user.events_synced_block) + 1n : created;
  if (from > indexed) return;
  const logs = await deps.db.query<StoredLog>(
    `SELECT * FROM chain_logs
      WHERE block_number >= $1 AND block_number <= $2
        AND ((address = $3 AND event <> 'Transfer') OR (event = 'Transfer' AND address = $4 AND (to_addr = $3 OR from_addr = $3)))
      ORDER BY block_number, log_index`,
    [from.toString(), indexed.toString(), acct, deps.chain.deployment.token.toLowerCase()],
  );
  // Names for people this account paid directly (EXIT users), for "You sent ..." notifications.
  const escrow = deps.chain.deployment.escrow.toLowerCase();
  const paidTo = [...new Set(logs.filter((l) => l.event === 'Transfer' && l.from_addr === acct && l.to_addr && l.to_addr !== escrow).map((l) => l.to_addr!))];
  const names = new Map<string, string>();
  if (paidTo.length) {
    const rows = await deps.db.query<{ account: string; display_name: string | null; phone: string | null }>(
      `SELECT account, display_name, phone FROM users WHERE lower(account) = ANY($1::text[])`,
      [paidTo],
    );
    for (const r of rows) {
      const masked = r.phone ? maskPhone(r.phone) : null;
      names.set(r.account.toLowerCase(), r.display_name ? `${r.display_name}${masked ? ` (${masked})` : ''}` : (masked ?? 'an EXIT user'));
    }
  }
  const items: { ref: string; kind: string; title: string; body: string; tx: Hex | null }[] = [];
  for (const log of logs) {
    const ref = `${log.tx_hash}:${log.log_index}`;
    const tx = log.tx_hash as Hex;
    const a = JSON.parse(log.args) as Record<string, string | undefined>;
    switch (log.event) {
      case 'KeyAdded':
        if (Number(a.role) === 2) items.push({ ref, kind: 'backup', title: 'Backup access registered', body: 'Your independent backup key is now registered. Check it once to raise your daily limit.', tx });
        else if (Number(a.index) > 0) items.push({ ref, kind: 'security', title: 'New everyday key added', body: 'A new device key was added to your wallet.', tx });
        break;
      case 'ExitKeyPending':
        items.push({ ref, kind: 'security', title: 'Backup registration waiting', body: 'Backup access will activate after the safety delay. If this was not you, cancel it in Safety Centre.', tx });
        break;
      case 'ExitProven':
        items.push({ ref, kind: 'backup', title: 'Backup checked', body: 'Your backup access worked. Your higher daily limit is active.', tx });
        break;
      case 'ProofReset':
        items.push({ ref, kind: 'security', title: 'Check your backup again', body: `Your backup check was reset (${String(a.reason ?? 'key change')}). Your daily limit is back to the starter amount.`, tx });
        break;
      case 'RecoveryStarted':
        items.push({ ref, kind: 'alert', title: 'New phone request', body: 'Someone asked to move this wallet to a new phone. If this was not you, cancel it now in Safety Centre.', tx });
        break;
      case 'RecoveryCancelled':
        items.push({ ref, kind: 'security', title: 'New phone request cancelled', body: 'The request was cancelled. Payments are active again.', tx });
        break;
      case 'RecoveryFinalized':
        items.push({ ref, kind: 'alert', title: 'Wallet moved to a new phone', body: 'Old everyday keys were quarantined. Check your backup again to restore the higher limit.', tx });
        break;
      case 'KeyQuarantined':
        items.push({ ref, kind: 'security', title: 'Old device key quarantined', body: 'An old everyday key can no longer sign for this wallet.', tx });
        break;
      case 'Transfer': {
        const v = BigInt(a.amount ?? '0');
        if (v === 0n) break;
        if (log.to_addr === acct && log.from_addr !== acct) {
          items.push({ ref, kind: 'payment', title: `You received ${formatInrFromUsdc(v)}`, body: `${formatUsdc(v)} test USDC arrived in your wallet.`, tx });
        } else if (log.from_addr === acct && log.to_addr !== acct) {
          if (log.to_addr === escrow) {
            items.push({ ref, kind: 'payment', title: `You sent ${formatInrFromUsdc(v)} as a payment link`, body: `${formatUsdc(v)} test USDC is held safely until they claim it with their phone number. You can cancel it from Activity.`, tx });
          } else {
            const who = names.get(log.to_addr ?? '') ?? 'another wallet';
            items.push({ ref, kind: 'payment', title: `You sent ${formatInrFromUsdc(v)}`, body: `${formatUsdc(v)} test USDC went to ${who}.`, tx });
          }
        }
        break;
      }
    }
  }
  for (const n of items) {
    await deps.db.query(
      `INSERT INTO notifications (id, user_id, ref, kind, title, body, tx_hash) VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (user_id, ref) DO NOTHING`,
      [randomUUID(), user.id, n.ref, n.kind, n.title, n.body, n.tx],
    );
  }
  await deps.db.query(`UPDATE users SET events_synced_block = $1 WHERE id = $2`, [indexed.toString(), user.id]);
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
  const acct = account.toLowerCase();
  try {
    await indexForRequest(deps);
  } catch (e) {
    // Show what is already indexed rather than failing the whole view.
    deps.log.warn('activity.index_failed', { err: String(e).slice(0, 500) });
  }
  const created = user.created_block != null ? BigInt(user.created_block) : 0n;
  const stored = await deps.db.query<StoredLog>(
    `SELECT * FROM chain_logs
      WHERE event = 'Transfer' AND address = $1 AND (from_addr = $2 OR to_addr = $2) AND block_number >= $3
      ORDER BY block_number DESC, log_index DESC LIMIT $4`,
    [deps.chain.deployment.token.toLowerCase(), acct, created.toString(), limit * 2],
  );
  type TLog = { transactionHash: Hex; logIndex: number; blockNumber: bigint; args: { from: Address; to: Address; amount: bigint } };
  const rows: { l: TLog; direction: 'in' | 'out'; cp: Address }[] = [];
  for (const s of stored) {
    const a = JSON.parse(s.args) as { from: Address; to: Address; amount: string };
    const l: TLog = { transactionHash: s.tx_hash as Hex, logIndex: Number(s.log_index), blockNumber: BigInt(s.block_number), args: { from: a.from, to: a.to, amount: BigInt(a.amount ?? '0') } };
    if (l.args.amount <= 0n) continue;
    if (s.to_addr === acct) rows.push({ l, direction: 'in', cp: a.from });
    if (s.from_addr === acct) rows.push({ l, direction: 'out', cp: a.to });
  }
  rows.splice(limit);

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
    const found = await deps.db.query<{ account: string; display_name: string | null; phone: string | null }>(
      `SELECT account, display_name, phone FROM users WHERE lower(account) IN (${placeholders})`,
      cps,
    );
    for (const f of found) labels.set(f.account.toLowerCase(), f.display_name ? `${f.display_name} · ${f.phone ? maskPhone(f.phone) : 'EXIT'}` : f.phone ? maskPhone(f.phone) : 'EXIT user');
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
