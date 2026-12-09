import React, { useCallback, useEffect, useState } from "react";
import { api } from "./api/client";
import { Layout, type NavTab } from "./components/Layout";
import { useAuth } from "./context/AuthContext";
import { AuthPage } from "./pages/AuthPage";
import { DashboardPage } from "./pages/DashboardPage";
import { EmailLogsPage } from "./pages/EmailLogsPage";
import { ManualReceiptPage } from "./pages/ManualReceiptPage";
import { OwnerApprovalsPage } from "./pages/OwnerApprovalsPage";
import { PendingApprovalPage } from "./pages/PendingApprovalPage";
import { PublicReceiptPage } from "./pages/PublicReceiptPage";
import { ReceiptDesignerPage } from "./pages/ReceiptDesignerPage";
import { SmartOcrPage } from "./pages/SmartOcrPage";
import { VendorProfilePage } from "./pages/VendorProfilePage";
import type { AnalyticsOverview, AppUser, EmailLog, Transaction, VendorProfile } from "./types";

export const App: React.FC = () => {
  const receiptPathMatch =
    typeof window !== "undefined"
      ? window.location.pathname.match(/^\/receipt\/(\d+)\/?$/)
      : null;
  if (receiptPathMatch) {
    return <PublicReceiptPage transactionId={Number(receiptPathMatch[1])} />;
  }

  const { user, loading: authLoading, firebaseReady, logout } = useAuth();
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [localBypass, setLocalBypass] = useState(false);

  const [appUser, setAppUser] = useState<AppUser | null>(null);
  const [syncingUser, setSyncingUser] = useState<boolean>(false);
  const [syncError, setSyncError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<NavTab>("dashboard");
  const [vendorProfile, setVendorProfile] = useState<VendorProfile | null>(null);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [analytics, setAnalytics] = useState<AnalyticsOverview | null>(null);
  const [emailLogs, setEmailLogs] = useState<EmailLog[]>([]);
  const [pendingVendors, setPendingVendors] = useState<AppUser[]>([]);
  const [loading, setLoading] = useState<boolean>(false);

  const ownerUid = user?.uid || "default-vendor";

  const syncCurrentUser = useCallback(async () => {
    if (!user || !user.email) {
      setAppUser(null);
      return;
    }
    setSyncingUser(true);
    setSyncError(null);
    try {
      const synced = await api.syncUser({
        firebase_uid: user.uid,
        email: user.email,
        display_name: user.displayName,
      });
      setAppUser(synced);
    } catch (err) {
      setSyncError((err as Error).message);
    } finally {
      setSyncingUser(false);
    }
  }, [user]);

  useEffect(() => {
    if (user) {
      syncCurrentUser();
    } else {
      setAppUser(null);
      setVendorProfile(null);
      setTransactions([]);
      setAnalytics(null);
      setEmailLogs([]);
      setPendingVendors([]);
    }
  }, [user, syncCurrentUser]);

  const isApprovedUser =
    !user ||
    (appUser !== null &&
      (appUser.role === "OWNER" ||
        (appUser.first_login_accepted && appUser.approval_status === "APPROVED")));

  const isOwner = appUser?.role === "OWNER";

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const requests: [
        Promise<VendorProfile>,
        Promise<Transaction[]>,
        Promise<AnalyticsOverview>,
        Promise<EmailLog[]>,
        Promise<AppUser[]>
      ] = [
        api.getVendorProfile(ownerUid),
        api.listTransactions({ owner_uid: ownerUid }),
        api.getAnalyticsOverview(ownerUid),
        api.listEmailLogs(ownerUid),
        isOwner && user ? api.listVendorsForOwner(user.uid) : Promise.resolve([]),
      ];
      const [profile, txs, ov, logs, vendorsList] = await Promise.all(requests);
      setVendorProfile(profile);
      setTransactions(txs);
      setAnalytics(ov);
      setEmailLogs(logs);
      setPendingVendors(vendorsList);
    } catch (err) {
      console.error("Failed to sync PayGen AI backend:", err);
    } finally {
      setLoading(false);
    }
  }, [ownerUid, isOwner, user]);

  useEffect(() => {
    if ((user && isApprovedUser) || (!user && localBypass)) {
      loadAll();
    }
  }, [user, isApprovedUser, localBypass, loadAll]);

  if (authLoading || (user && syncingUser && !appUser)) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F5F8FC] text-sm font-semibold text-[#091E53]">
        Loading...
      </div>
    );
  }

  // Require login when Firebase is configured, or allow Auth screen with Local Mode fallback when unconfigured
  if ((!user && firebaseReady) || showAuthModal || (!user && !localBypass)) {
    return (
      <AuthPage
        onContinueWithoutAuth={
          !firebaseReady
            ? () => {
                setLocalBypass(true);
                setShowAuthModal(false);
              }
            : undefined
        }
      />
    );
  }

  if (user && syncError && !appUser) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F5F8FC] px-4">
        <div className="corporate-card p-6 max-w-md w-full space-y-4 text-center">
          <h2 className="text-base font-bold text-[#091E53]">Unable to Verify Account Status</h2>
          <p className="text-xs text-[#174EA6]">{syncError}</p>
          <div className="flex gap-3 justify-center">
            <button onClick={() => syncCurrentUser()} className="corporate-btn-primary text-xs">
              Retry
            </button>
            <button
              onClick={async () => {
                await logout();
                setLocalBypass(false);
              }}
              className="corporate-btn-secondary text-xs"
            >
              Logout
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Gate dashboard access for unapproved vendors until one-time first-time acceptance
  if (user && appUser && !isApprovedUser) {
    return (
      <PendingApprovalPage
        appUser={appUser}
        checking={syncingUser}
        onRecheck={syncCurrentUser}
        onLogout={async () => {
          await logout();
          setAppUser(null);
          setLocalBypass(false);
        }}
      />
    );
  }

  const defaultCurrency = vendorProfile?.default_currency || "INR";
  const pendingVendorCount = pendingVendors.filter((v) => v.approval_status === "PENDING").length;

  return (
    <Layout
      activeTab={activeTab}
      onSelectTab={setActiveTab}
      alertCount={analytics?.reconciliation_alerts?.length ?? 0}
      pendingVendorCount={pendingVendorCount}
      isOwner={isOwner}
      vendorProfile={vendorProfile}
      userEmail={user?.email}
      userName={user?.displayName || vendorProfile?.shop_name}
      isAuthenticated={Boolean(user)}
      onLogout={async () => {
        await logout();
        setAppUser(null);
        setVendorProfile(null);
        setTransactions([]);
        setAnalytics(null);
        setEmailLogs([]);
        setPendingVendors([]);
        setLocalBypass(false);
      }}
      onOpenAuth={() => setShowAuthModal(true)}
    >
      {activeTab === "dashboard" && (
        <DashboardPage
          analytics={analytics}
          transactions={transactions}
          defaultCurrency={defaultCurrency}
          loading={loading}
          onRefresh={loadAll}
        />
      )}
      {activeTab === "create" && (
        <ManualReceiptPage
          ownerUid={ownerUid}
          vendorProfile={vendorProfile}
          onCreated={loadAll}
        />
      )}
      {activeTab === "ocr" && (
        <SmartOcrPage
          ownerUid={ownerUid}
          vendorProfile={vendorProfile}
          onExpenseSaved={loadAll}
          onSwitchToManual={() => setActiveTab("create")}
        />
      )}
      {activeTab === "designer" && (
        <ReceiptDesignerPage
          ownerUid={ownerUid}
          transactions={transactions}
          vendorProfile={vendorProfile}
          onRefresh={loadAll}
        />
      )}
      {activeTab === "emails" && (
        <EmailLogsPage logs={emailLogs} transactions={transactions} onRefresh={loadAll} />
      )}
      {activeTab === "vendor" && (
        <VendorProfilePage
          ownerUid={ownerUid}
          profile={vendorProfile}
          onSaved={(updated) => setVendorProfile(updated)}
        />
      )}
      {activeTab === "approvals" && isOwner && user && (
        <OwnerApprovalsPage
          ownerUid={user.uid}
          vendors={pendingVendors}
          loading={loading}
          onRefresh={loadAll}
        />
      )}
    </Layout>
  );
};

export default App;
