import type { ReactNode } from 'react';
import { Navigate, createBrowserRouter, useLocation } from 'react-router-dom';
import { useSession } from './state/session';
import { returnTo } from './state/payment-draft';
import { DashboardLayout } from './layouts/DashboardLayout';
import { LandingPage } from './features/landing/LandingPage';
import { HowItWorksPage } from './features/landing/HowItWorksPage';
import { DownloadPage } from './features/landing/DownloadPage';
import { EmailPage } from './features/onboarding/EmailPage';
import { PhonePage } from './features/onboarding/PhonePage';
import { OtpPage } from './features/onboarding/OtpPage';
import { PasskeyPage } from './features/onboarding/PasskeyPage';
import { WelcomeBackPage } from './features/onboarding/WelcomeBackPage';
import { HomePage } from './features/home/HomePage';
import { SendPage } from './features/payments/SendPage';
import { ReviewPage } from './features/payments/ReviewPage';
import { ReceivePage } from './features/payments/ReceivePage';
import { ReceiptPage } from './features/payments/ReceiptPage';
import { ClaimPage } from './features/claims/ClaimPage';
import { ActivityPage } from './features/activity/ActivityPage';
import { SafetyPage } from './features/safety/SafetyPage';
import { BackupAccessPage } from './features/safety/BackupAccessPage';
import { DrillPage } from './features/safety/DrillPage';
import { KeysPage } from './features/safety/KeysPage';
import { RecoveryStartPage } from './features/recovery/RecoveryStartPage';
import { RecoveryStatusPage } from './features/recovery/RecoveryStatusPage';
import { InboxPage } from './features/notifications/InboxPage';
import { SettingsPage } from './features/settings/SettingsPage';
import { HelpPage } from './features/settings/HelpPage';

function RequireAuth({ children }: { children: ReactNode }) {
  const { user } = useSession();
  const loc = useLocation();
  if (!user) {
    returnTo.set(loc.pathname + loc.search + loc.hash);
    return <Navigate to="/start" replace />;
  }
  return <>{children}</>;
}

function RequireWallet({ children }: { children: ReactNode }) {
  const { user } = useSession();
  const loc = useLocation();
  if (!user) {
    returnTo.set(loc.pathname + loc.search + loc.hash);
    return <Navigate to="/start" replace />;
  }
  if (!user.account) return <Navigate to="/secure" replace />;
  return <>{children}</>;
}

function PublicOnly({ children }: { children: ReactNode }) {
  const { user } = useSession();
  if (user?.account) return <Navigate to="/home" replace />;
  return <>{children}</>;
}

export const router = createBrowserRouter([
  { path: '/', element: <PublicOnly><LandingPage /></PublicOnly> },
  { path: '/how', element: <HowItWorksPage /> },
  { path: '/download', element: <DownloadPage /> },
  { path: '/start', element: <EmailPage /> },
  { path: '/verify', element: <OtpPage /> },
  { path: '/phone', element: <RequireAuth><PhonePage /></RequireAuth> },
  { path: '/secure', element: <RequireAuth><PasskeyPage /></RequireAuth> },
  { path: '/welcome-back', element: <RequireWallet><WelcomeBackPage /></RequireWallet> },
  { path: '/claim/:claimId', element: <ClaimPage /> },
  { path: '/recovery', element: <RequireWallet><RecoveryStartPage /></RequireWallet> },
  {
    element: (
      <RequireWallet>
        <DashboardLayout />
      </RequireWallet>
    ),
    children: [
      { path: '/home', element: <HomePage /> },
      { path: '/send', element: <SendPage /> },
      { path: '/send/review', element: <ReviewPage /> },
      { path: '/receive', element: <ReceivePage /> },
      { path: '/activity', element: <ActivityPage /> },
      { path: '/activity/:txHash', element: <ReceiptPage /> },
      { path: '/safety', element: <SafetyPage /> },
      { path: '/safety/backup', element: <BackupAccessPage /> },
      { path: '/safety/drill', element: <DrillPage /> },
      { path: '/safety/keys', element: <KeysPage /> },
      { path: '/recovery/status', element: <RecoveryStatusPage /> },
      { path: '/notifications', element: <InboxPage /> },
      { path: '/settings', element: <SettingsPage /> },
      { path: '/help', element: <HelpPage /> },
    ],
  },
  { path: '*', element: <Navigate to="/" replace /> },
]);
