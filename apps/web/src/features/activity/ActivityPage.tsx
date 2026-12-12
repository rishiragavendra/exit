import { useCallback, useEffect, useState } from 'react';
import type { Hex } from 'viem';
import { Alert, Button, Card } from '@exit/ui';
import { ClaimStatus, encodeExecuteApp, escrowCancelCall, formatInrFromUsdc, readClaim } from '@exit/sdk';
import { PageHead, TxRow, Toast } from '../../components/common';
import { api, errorMessage } from '../../lib/api';
import type { ActivityItem } from '../../lib/types';
import { useAppSigner } from '../../lib/signer';
import { useSession } from '../../state/session';
import { useWallet } from '../../state/wallet';
import { sentLinks, shareOrCopy, type SentLink } from '../payments/payments';

export function ActivityPage() {
  const [items, setItems] = useState<ActivityItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { status } = useWallet();

  useEffect(() => {
    api<{ items: ActivityItem[] }>('/activity')
      .then((r) => setItems(r.items))
      .catch((e) => setError(errorMessage(e)));
  }, [status?.balance]);

  return (
    <>
      <PageHead title="Activity" />
      <div className="home-grid">
        <section className="card">
          <div className="section-title">All payments</div>
          {error ? <Alert tone="warning">{error}</Alert> : null}
          {items === null && !error ? <div className="skeleton" style={{ height: 160 }} /> : null}
          {items && items.length === 0 ? <div className="empty">No payments yet.</div> : null}
          {items && items.length ? (
            <div className="tx-list">
              {items.map((a) => (
                <TxRow key={`${a.txHash}-${a.logIndex}`} item={a} />
              ))}
            </div>
          ) : null}
        </section>
        <PendingLinks />
      </div>
    </>
  );
}

/** Links this device created that may still be waiting in escrow. State is read from chain. */
function PendingLinks() {
  const { config, publicClient } = useSession();
  const { refresh } = useWallet();
  const sign = useAppSigner();
  const [links, setLinks] = useState<(SentLink & { status: ClaimStatus })[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!config || !publicClient) return;
    const all = sentLinks.all();
    const withStatus = await Promise.all(
      all.map(async (l) => {
        try {
          const c = await readClaim(publicClient, config.deployment.escrow, l.claimId);
          return { ...l, status: c.status };
        } catch {
          return { ...l, status: ClaimStatus.NONE };
        }
      }),
    );
    setLinks(withStatus.filter((l) => l.status === ClaimStatus.OPEN));
  }, [config, publicClient]);

  useEffect(() => {
    void load();
  }, [load]);

  const cancel = async (claimId: Hex) => {
    if (!config) return;
    setBusy(claimId);
    try {
      const r = await sign(encodeExecuteApp([escrowCancelCall(config.deployment.escrow, claimId)]));
      setMsg(r.status === 'success' ? 'Payment cancelled. Money is back in your wallet.' : r.reason ?? 'Could not cancel.');
      if (r.status === 'success') {
        sentLinks.remove(claimId);
        void refresh();
      }
      await load();
    } catch (e) {
      setMsg(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="card">
      <div className="section-title">Waiting to be claimed</div>
      {links === null ? <div className="skeleton" style={{ height: 80 }} /> : null}
      {links && links.length === 0 ? <div className="empty">No open payment links.</div> : null}
      <div className="stack">
        {links?.map((l) => (
          <Card tight key={l.claimId}>
            <div className="spread">
              <div>
                <div style={{ fontWeight: 750 }}>{formatInrFromUsdc(BigInt(l.amount))} to {l.to}</div>
                <div className="hint">{new Date(l.createdAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</div>
              </div>
            </div>
            <div className="two-col" style={{ marginTop: 12, gap: 10 }}>
              <Button size="sm" variant="secondary" icon="share" onClick={async () => setMsg((await shareOrCopy(l.link)) === 'copied' ? 'Link copied' : 'Shared')}>
                Share again
              </Button>
              <Button size="sm" variant="danger" loading={busy === l.claimId} onClick={() => cancel(l.claimId)}>
                Cancel payment
              </Button>
            </div>
          </Card>
        ))}
      </div>
      <Toast message={msg} onDone={() => setMsg(null)} />
    </section>
  );
}
