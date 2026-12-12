import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import type { Hex } from 'viem';
import { Alert, Button, StatusBadge } from '@exit/ui';
import { formatInrFromUsdc, formatUsdc } from '@exit/sdk';
import { ExplorerLink, PageHead, SuccessMark } from '../../components/common';
import { api, errorMessage } from '../../lib/api';
import type { ActivityItem } from '../../lib/types';
import { useSession } from '../../state/session';

/** Receipt built from confirmed chain data (receipt + block) and the labelled activity feed. */
export function ReceiptPage() {
  const { txHash } = useParams();
  const navigate = useNavigate();
  const { publicClient, config } = useSession();
  const [items, setItems] = useState<ActivityItem[] | null>(null);
  const [chain, setChain] = useState<{ status: string; block: bigint; time: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!txHash || !/^0x[0-9a-fA-F]{64}$/.test(txHash) || !publicClient) {
      setError('Invalid transaction reference.');
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const [activity, receipt] = await Promise.all([
          api<{ items: ActivityItem[] }>('/activity'),
          publicClient.getTransactionReceipt({ hash: txHash as Hex }),
        ]);
        const block = await publicClient.getBlock({ blockNumber: receipt.blockNumber });
        if (cancelled) return;
        setItems(activity.items.filter((i) => i.txHash.toLowerCase() === txHash.toLowerCase()));
        setChain({ status: receipt.status, block: receipt.blockNumber, time: Number(block.timestamp) });
      } catch (e) {
        if (!cancelled) setError(errorMessage(e));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [txHash, publicClient]);

  const item = items?.[0];
  return (
    <div className="narrow">
      <PageHead title="Receipt" back="/activity" />
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {!chain && !error ? <div className="skeleton" style={{ height: 240 }} /> : null}
      {chain ? (
        <div className="stack">
          <div className="result">
            <SuccessMark fail={chain.status !== 'success'} />
            <h2>{item ? (item.direction === 'in' ? 'Money received' : 'Payment complete') : 'Wallet operation'}</h2>
            {item ? <div className="amount-big tabular">{formatInrFromUsdc(BigInt(item.amount))}</div> : null}
            <StatusBadge tone={chain.status === 'success' ? 'success' : 'danger'} icon={chain.status === 'success' ? 'check' : 'x'}>
              {chain.status === 'success' ? 'Confirmed on testnet' : 'Reverted'}
            </StatusBadge>
          </div>
          <div className="kv">
            {item ? (
              <>
                <div>
                  <span className="k">{item.direction === 'in' ? 'From' : 'To'}</span>
                  <span className="v">{item.counterpartyLabel}</span>
                </div>
                <div>
                  <span className="k">Amount</span>
                  <span className="v tabular">{formatUsdc(BigInt(item.amount), 6)} test USDC</span>
                </div>
              </>
            ) : (
              <div>
                <span className="k">Type</span>
                <span className="v">Security or account update (no money moved)</span>
              </div>
            )}
            <div>
              <span className="k">Time</span>
              <span className="v">{new Date(chain.time * 1000).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</span>
            </div>
            <div>
              <span className="k">Network</span>
              <span className="v">{config?.chainLabel}</span>
            </div>
            <div>
              <span className="k">Fee</span>
              <span className="v">₹0 (sponsored demo)</span>
            </div>
          </div>
          <details className="advanced card card-tight">
            <summary>Transaction details</summary>
            <div className="stack" style={{ marginTop: 10 }}>
              <div className="mono">{txHash}</div>
              <div className="hint">Block {chain.block.toString()}</div>
              <ExplorerLink hash={txHash!} />
            </div>
          </details>
          <Button onClick={() => navigate('/home')}>Done</Button>
        </div>
      ) : null}
    </div>
  );
}
