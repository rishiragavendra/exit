import { useEffect, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import type { Hex } from 'viem';
import { Alert, Art, Button, Icon } from '@exit/ui';
import {
  ClaimStatus,
  encodeExecuteApp,
  escrowClaimCall,
  formatInrFromUsdc,
  formatUsdc,
  isClaimId,
  parseClaimFragment,
  readClaim,
  type ClaimInfo,
  type UserOpOutcome,
} from '@exit/sdk';
import { FlowLayout } from '../../layouts/FlowLayout';
import { ExplorerLink, Processing, SuccessMark } from '../../components/common';
import { api, errorMessage } from '../../lib/api';
import { useAppSigner, type SignPhase } from '../../lib/signer';
import { useSession } from '../../state/session';
import { useWallet } from '../../state/wallet';
import { returnTo } from '../../state/payment-draft';

export function ClaimPage() {
  const { claimId } = useParams();
  const loc = useLocation();
  const navigate = useNavigate();
  const { user, config, publicClient } = useSession();
  const { status, refresh } = useWallet();
  const sign = useAppSigner();
  const [claim, setClaim] = useState<ClaimInfo | null>(null);
  const [sender, setSender] = useState<string>('Someone');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [phase, setPhase] = useState<SignPhase | null>(null);
  const [outcome, setOutcome] = useState<UserOpOutcome | null>(null);
  const [error, setError] = useState<string | null>(null);
  const secret = parseClaimFragment(loc.hash);

  useEffect(() => {
    if (!claimId || !isClaimId(claimId) || !config || !publicClient) {
      setLoadError('This payment link is not valid.');
      return;
    }
    readClaim(publicClient, config.deployment.escrow, claimId)
      .then(setClaim)
      .catch(() => setLoadError('Could not read this payment from the test network.'));
    api<{ senderLabel: string }>(`/claims/${claimId}/meta`)
      .then((m) => setSender(m.senderLabel))
      .catch(() => undefined);
  }, [claimId, config, publicClient]);

  const cap = config ? BigInt(config.deployment.params.starterClaimCap) : 0n;
  const now = Math.floor(Date.now() / 1000);
  const needsBackup = !!claim && claim.amount > cap && !status?.hasExitKey;

  const doClaim = async () => {
    if (!claim || !secret || !config) return;
    setError(null);
    if (!user) {
      returnTo.set(loc.pathname + loc.hash);
      navigate('/start');
      return;
    }
    if (!user.account) {
      returnTo.set(loc.pathname + loc.hash);
      navigate('/secure');
      return;
    }
    try {
      setPhase('preparing');
      const att = await api<{ deadline: string; attestation: Hex }>('/claims/attest', { body: { claimId: claim.claimId, linkSecret: secret } });
      const r = await sign(encodeExecuteApp([escrowClaimCall(config.deployment.escrow, claim.claimId, BigInt(att.deadline), att.attestation)]), setPhase);
      setOutcome(r);
      if (r.status === 'success') void refresh();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setPhase(null);
    }
  };

  if (phase) {
    return (
      <FlowLayout art="gift">
        <Processing phase={phase} title="Claiming your money" />
      </FlowLayout>
    );
  }

  if (outcome) {
    const ok = outcome.status === 'success';
    return (
      <FlowLayout art="gift" footer={<Button block onClick={() => navigate('/home')}>Go to my wallet</Button>}>
        <div className="result">
          <SuccessMark fail={!ok} />
          <h2>{ok ? 'Added to your wallet' : 'Claim not completed'}</h2>
          {claim && ok ? <div className="amount-big tabular">{formatInrFromUsdc(claim.amount)}</div> : null}
          {ok ? (
            <p className="muted" style={{ margin: 0 }}>Confirmed on {config?.chainLabel}.</p>
          ) : (
            <Alert tone="danger">{outcome.reason ?? 'No money moved.'}</Alert>
          )}
          <ExplorerLink hash={outcome.txHash} />
        </div>
        {ok && !status?.hasExitKey ? (
          <Alert tone="warning" title="Backup not set up yet">
            Your wallet has no independent way out yet. Set up backup access in Safety Centre.
          </Alert>
        ) : null}
      </FlowLayout>
    );
  }

  let blocker: string | null = null;
  if (loadError) blocker = loadError;
  else if (!secret) blocker = 'This link is incomplete. Ask the sender to share the full link.';
  else if (claim?.status === ClaimStatus.NONE) blocker = 'This payment link does not exist on this network.';
  else if (claim?.status === ClaimStatus.CLAIMED) blocker = 'This payment has already been claimed.';
  else if (claim?.status === ClaimStatus.CANCELLED) blocker = 'The sender cancelled this payment.';
  else if (claim?.status === ClaimStatus.REFUNDED) blocker = 'This payment expired and was returned to the sender.';
  else if (claim && claim.expiry < now) blocker = 'This payment link has expired. The sender can get a refund.';

  return (
    <FlowLayout
      art="gift"
      back={user?.account ? '/home' : '/'}
      footer={
        !blocker && claim ? (
          needsBackup && user?.account ? (
            <Button
              block
              icon="key"
              onClick={() => {
                returnTo.set(loc.pathname + loc.hash);
                navigate('/safety/backup');
              }}
            >
              Set up backup to receive this
            </Button>
          ) : (
            <>
              <Button block onClick={doClaim} icon="gift">
                {user?.account ? 'Claim money' : 'Claim money'}
              </Button>
              <div className="fine">{user?.account ? 'Confirm with your fingerprint, face or PIN.' : "You'll set up your wallet in one quick step."}</div>
            </>
          )
        ) : (
          <Button block variant="secondary" onClick={() => navigate(user?.account ? '/home' : '/')}>
            Close
          </Button>
        )
      }
    >
      <div className="center">
        <Art name="gift" width={150} float />
      </div>
      {claim && !loadError ? (
        <div className="center stack" style={{ gap: 6 }}>
          <div style={{ fontSize: 22, fontWeight: 750 }}>{sender} sent you</div>
          <div className="amount-big tabular" style={{ fontSize: 46, fontWeight: 800, letterSpacing: '-0.02em' }}>
            {formatInrFromUsdc(claim.amount)}
          </div>
          <div className="hint">{formatUsdc(claim.amount)} test USDC · USDC equivalent · Test wallet</div>
        </div>
      ) : !blocker ? (
        <div className="skeleton" style={{ height: 120 }} />
      ) : null}
      {claim && !blocker ? (
        <div className="kv">
          <div>
            <span className="k row" style={{ gap: 8 }}>
              <Icon name="bolt" /> Fee
            </span>
            <span className="v">₹0 (sponsored demo)</span>
          </div>
          <div>
            <span className="k row" style={{ gap: 8 }}>
              <Icon name="user" /> From
            </span>
            <span className="v">{sender}</span>
          </div>
          <div>
            <span className="k row" style={{ gap: 8 }}>
              <Icon name="clock" /> Claim before
            </span>
            <span className="v">{new Date(claim.expiry * 1000).toLocaleDateString('en-IN', { dateStyle: 'medium' })}</span>
          </div>
        </div>
      ) : null}
      {needsBackup ? (
        <Alert tone="warning" title="Backup needed for this amount">
          Payments above {formatInrFromUsdc(cap)} ({formatUsdc(cap)} test USDC) stay safely in escrow until your wallet has independent backup access. It is never split.
        </Alert>
      ) : null}
      {blocker ? <Alert tone="warning">{blocker}</Alert> : null}
      {error ? <Alert tone="danger">{error}</Alert> : null}
    </FlowLayout>
  );
}
