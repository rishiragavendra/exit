import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import type { Address, Hex } from 'viem';
import { Alert, Button, Icon, StatusBadge } from '@exit/ui';
import {
  buildClaimLink,
  computeIdHash,
  encodeExecuteApp,
  escrowApproveCall,
  escrowDepositCall,
  formatInrFromUsdc,
  formatUsdc,
  inrPaiseToUsdc,
  maskPhone,
  newClaimId,
  newLinkSecret,
  normalizePhone,
  parseInrToPaise,
  prettyPhone,
  tokenTransferCall,
  type UserOpOutcome,
} from '@exit/sdk';
import { ExplorerLink, PageHead, Processing, SuccessMark } from '../../components/common';
import { api, errorMessage } from '../../lib/api';
import { useAppSigner, type SignPhase } from '../../lib/signer';
import { clearDraft, usePaymentDraft } from '../../state/payment-draft';
import { useSession } from '../../state/session';
import { publicAppOrigin } from '../../lib/public-origin';
import { useWallet } from '../../state/wallet';
import { sentLinks, shareOrCopy } from './payments';

interface Recipient {
  phone: string;
  masked: string;
  registered: boolean;
  account: Address | null;
  displayName: string | null;
  isSelf: boolean;
}

export function ReviewPage() {
  const navigate = useNavigate();
  const draft = usePaymentDraft();
  const { config } = useSession();
  const { refresh } = useWallet();
  const sign = useAppSigner();
  const [recipient, setRecipient] = useState<Recipient | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [phase, setPhase] = useState<SignPhase | null>(null);
  const [outcome, setOutcome] = useState<UserOpOutcome | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [shareMsg, setShareMsg] = useState<string | null>(null);
  // The draft is cleared after a successful payment; the result screen keeps what was actually sent.
  const [sentAmount, setSentAmount] = useState<bigint | null>(null);

  const phone = normalizePhone(draft.phone);
  let amount: bigint | null = sentAmount;
  if (amount === null) {
    try {
      amount = draft.inr ? inrPaiseToUsdc(parseInrToPaise(draft.inr)) : null;
    } catch {
      amount = null;
    }
  }

  useEffect(() => {
    if (!phone) return;
    api<Recipient>('/wallet/recipients/lookup', { body: { phone } })
      .then(setRecipient)
      .catch((e) => setLookupError(errorMessage(e)));
  }, [phone]);

  if (!outcome && (!phone || !amount || amount <= 0n)) return <Navigate to="/send" replace />;

  const confirm = async () => {
    if (!config || !recipient || !amount || !phone) return;
    setError(null);
    const { token, escrow } = config.deployment;
    try {
      let callData: Hex;
      let pendingLink: { claimId: Hex; link: string } | null = null;
      if (recipient.registered && recipient.account) {
        callData = encodeExecuteApp([tokenTransferCall(token, recipient.account, amount)]);
      } else {
        const claimId = newClaimId();
        const secret = newLinkSecret();
        const idHash = computeIdHash(phone, secret);
        pendingLink = { claimId, link: buildClaimLink(publicAppOrigin(config), claimId, secret) };
        callData = encodeExecuteApp([escrowApproveCall(token, escrow, amount), escrowDepositCall(escrow, claimId, amount, idHash)]);
      }
      const r = await sign(callData, setPhase);
      setSentAmount(amount);
      setOutcome(r);
      if (r.status === 'success') {
        if (pendingLink) {
          sentLinks.add({ claimId: pendingLink.claimId, link: pendingLink.link, to: maskPhone(phone), amount: amount.toString(), createdAt: Date.now() });
          setLink(pendingLink.link);
        }
        clearDraft();
        void refresh();
      }
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setPhase(null);
    }
  };

  if (phase) {
    return (
      <div className="narrow" style={{ paddingTop: 40 }}>
        <Processing phase={phase} title={`Sending ${amount ? formatInrFromUsdc(amount) : ''}`} />
      </div>
    );
  }

  if (outcome) {
    const ok = outcome.status === 'success';
    return (
      <div className="narrow stack" style={{ paddingTop: 24 }}>
        <div className="result">
          <SuccessMark fail={!ok} />
          <h2>{ok ? (link ? 'Payment link ready' : 'Payment complete') : 'Payment not completed'}</h2>
          {ok ? (
            <>
              <div className="amount-big tabular">{amount ? formatInrFromUsdc(amount) : ''}</div>
              <p className="muted" style={{ margin: 0 }}>
                {link ? 'Locked in escrow until they claim it with their phone number.' : 'Transaction confirmed on the test network.'}
              </p>
            </>
          ) : (
            <Alert tone="danger">{outcome.reason ?? 'The network did not accept this payment. No money moved.'}</Alert>
          )}
        </div>
        {link ? (
          <div className="stack">
            <div className="card card-tight mono" style={{ fontSize: 12.5 }}>
              {link}
            </div>
            <Button
              icon="share"
              onClick={async () => {
                const r = await shareOrCopy(link);
                setShareMsg(r === 'copied' ? 'Link copied' : r === 'shared' ? 'Shared' : 'Copy failed');
              }}
            >
              Share link with {recipient?.masked}
            </Button>
            {shareMsg ? <span className="hint center">{shareMsg}</span> : null}
            <Alert tone="warning">
              Anyone with this link who also verifies that phone number can claim it. If it isn't claimed in 7 days you can get it back. You can cancel it anytime from Activity.
            </Alert>
          </div>
        ) : null}
        <div className="kv">
          <div>
            <span className="k">Status</span>
            <span className="v">{ok ? 'Confirmed' : 'Failed'}</span>
          </div>
          <div>
            <span className="k">Transaction</span>
            <span className="v">
              <ExplorerLink hash={outcome.txHash} />
            </span>
          </div>
        </div>
        <div className="two-col">
          {ok ? (
            <Button variant="secondary" onClick={() => navigate(`/activity/${outcome.txHash}`)}>
              View receipt
            </Button>
          ) : (
            <Button variant="secondary" onClick={() => setOutcome(null)}>
              Try again
            </Button>
          )}
          <Button onClick={() => navigate('/home')}>Done</Button>
        </div>
      </div>
    );
  }

  const via = recipient ? (recipient.registered ? 'Directly to their EXIT wallet' : 'Payment link (they claim with their phone)') : 'Checking recipient…';
  return (
    <div className="narrow">
      <PageHead title="Review payment" back="/send" />
      <div className="stack">
        <div className="recipient">
          <span className="avatar">{(recipient?.displayName ?? 'R').slice(0, 1).toUpperCase()}</span>
          <div>
            <div style={{ fontWeight: 750 }}>{recipient?.displayName ?? (phone ? prettyPhone(phone) : '')}</div>
            <div className="hint">{recipient?.masked ?? ''}</div>
          </div>
          {recipient ? (
            <span style={{ marginLeft: 'auto' }}>
              <StatusBadge tone={recipient.registered ? 'success' : 'info'}>{recipient.registered ? 'On EXIT' : 'New to EXIT'}</StatusBadge>
            </span>
          ) : null}
        </div>
        <div className="amount-box">
          <div className="amount-input tabular">{amount ? formatInrFromUsdc(amount) : ''}</div>
          <div className="sub tabular">{amount ? `${formatUsdc(amount, 6)} test USDC` : ''} · fixed demo rate</div>
        </div>
        <div className="kv">
          <div>
            <span className="k">How</span>
            <span className="v">{via}</span>
          </div>
          <div>
            <span className="k">Network</span>
            <span className="v">{config?.chainLabel}</span>
          </div>
          <div>
            <span className="k">Paid in</span>
            <span className="v">test USDC</span>
          </div>
          <div>
            <span className="k">Processing fee</span>
            <span className="v">₹0 (sponsored demo)</span>
          </div>
        </div>
        {lookupError ? <Alert tone="danger">{lookupError}</Alert> : null}
        {recipient?.isSelf ? <Alert tone="danger">You can't send money to yourself.</Alert> : null}
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <Button block onClick={confirm} disabled={!recipient || recipient.isSelf} icon="fingerprint">
          Confirm payment
        </Button>
        <p className="hint center" style={{ margin: 0 }}>
          You'll confirm with your fingerprint, face or PIN.{' '}
          {draft.request?.inr ? <span className="muted">Amount set by the payment request.</span> : <Link className="link" to="/send">Change</Link>}
        </p>
        <div className="row" style={{ justifyContent: 'center', gap: 6 }}>
          <Icon name="lock" size={14} />
          <span className="hint">Your device signs this payment. EXIT's servers cannot.</span>
        </div>
      </div>
    </div>
  );
}
