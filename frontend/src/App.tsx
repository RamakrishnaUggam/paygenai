import React, { Suspense, lazy, useCallback, useEffect, useState } from "react";
import { api } from "./api/client";
import { Layout, type NavTab } from "./components/Layout";
import { useAuth } from "./context/AuthContext";
import { AuthPage } from "./pages/AuthPage";
import type { AnalyticsOverview, AppUser, EmailLog, Transaction, VendorProfile } from "./types";

const DashboardPage = lazy(() =>
  import("./pages/DashboardPage").then((m) => ({ default: m.DashboardPage }))
);
const ManualReceiptPage = lazy(() =>
  import("./pages/ManualReceiptPage").then((m) => ({ default: m.ManualReceiptPage }))
);
const SmartOcrPage = lazy(() =>
  import("./pages/SmartOcrPage").then((m) => ({ default: m.SmartOcrPage }))
);
const ReceiptDesignerPage = lazy(() =>
  import("./pages/ReceiptDesignerPage").then((m) => ({ default: m.ReceiptDesignerPage }))
);
const EmailLogsPage = lazy(() =>
  import("./pages/EmailLogsPage").then((m) => ({ default: m.EmailLogsPage }))
);
const VendorProfilePage = lazy(() =>
  import("./pages/VendorProfilePage").then((m) => ({ default: m.VendorProfilePage }))
);
const ProductsCatalogPage = lazy(() =>
  import("./pages/ProductsCatalogPage").then((m) => ({ default: m.ProductsCatalogPage }))
);
const OwnerApprovalsPage = lazy(() =>
  import("./pages/OwnerApprovalsPage").then((m) => ({ default: m.OwnerApprovalsPage }))
);
const PendingApprovalPage = lazy(() =>
  import("./pages/PendingApprovalPage").then((m) => ({ default: m.PendingApprovalPage }))
);
const PublicReceiptPage = lazy(() =>
  import("./pages/PublicReceiptPage").then((m) => ({ default: m.PublicReceiptPage }))
);

const TabLoader: React.FC<{ label?: string }> = ({ label = "Loading..." }) => (
  <div className="corporate-card p-8 flex items-center justify-center text-sm font-semibold text-[#174EA6]">
    {label}
  </div>
);

export const App: React.FC = () => {
  const receiptPathMatch =
    typeof window !== "undefined"
      ? window.location.pathname.match(/^\/receipt\/(\d+)\/?$/)
      : null;
  if (receiptPathMatch) {
    return (
      <Suspense fallback={<TabLoader label="Loading receipt..." />}>
        <PublicReceiptPage transactionId={Number(receiptPathMatch[1])} />
      </Suspense>
    );
  }

  const { user, loading: authLoading, firebaseReady, logout } = useAuth();
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [localBypass, setLocalBypass] = useState(false);

  const [appUser, setAppUser] = useState<AppUser | null>(null);
  const [syncingUser, setSyncingUser] = useState<boolean>(false);
  const [syncError, setSyncError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<NavTab>("dashboard");
  const [preselectedDesignId, setPreselectedDesignId] = useState<number | null>(null);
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
    const cacheKey = `paygen_cache_${ownerUid}`;
    try {
      const cachedRaw = sessionStorage.getItem(cacheKey);
      if (cachedRaw) {
        const cached = JSON.parse(cachedRaw);
        if (cached.profile) setVendorProfile(cached.profile);
        if (cached.txs) setTransactions(cached.txs);
        if (cached.ov) setAnalytics(cached.ov);
      }
    } catch {
      // ignore invalid session cache
    }

    // Stream updates independently so fast endpoints render immediately
    const pProfile = api.getVendorProfile(ownerUid).then((profile) => {
      setVendorProfile(profile);
      return profile;
    });
    const pTxs = api.listTransactions({ owner_uid: ownerUid }).then((txs) => {
      setTransactions(txs);
      return txs;
    });
    const pOv = api.getAnalyticsOverview(ownerUid).then((ov) => {
      setAnalytics(ov);
      return ov;
    });
    const pLogs = api.listEmailLogs(ownerUid).then((logs) => {
      setEmailLogs(logs);
      return logs;
    });
    const pVendors =
      isOwner && user
        ? api.listVendorsForOwner(user.uid).then((vendorsList) => {
            setPendingVendors(vendorsList);
            return vendorsList;
          })
        : Promise.resolve([] as AppUser[]);

    try {
      const [profile, txs, ov] = await Promise.all([pProfile, pTxs, pOv, pLogs, pVendors]);
      try {
        sessionStorage.setItem(cacheKey, JSON.stringify({ profile, txs, ov }));
      } catch {
        // ignore storage quota errors
      }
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
      <div className="min-h-screen flex items-center justify-center bg-[#F5F8FC] dark:bg-[#071126] text-sm font-semibold text-[#091E53] dark:text-[#F1F5F9]">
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
      <div className="min-h-screen flex items-center justify-center bg-[#F5F8FC] dark:bg-[#071126] px-4">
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
      <Suspense fallback={<TabLoader />}>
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
      </Suspense>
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
      <Suspense fallback={<TabLoader />}>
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
            preselectedDesignId={preselectedDesignId}
            onOpenCatalog={() => setActiveTab("catalog")}
            onCreated={loadAll}
          />
        )}
        {activeTab === "catalog" && (
          <ProductsCatalogPage ownerUid={ownerUid} currency={defaultCurrency} />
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
            vendorProfile={vendorProfile}
            onUseSavedDesign={(designId) => {
              setPreselectedDesignId(designId);
              setActiveTab("create");
            }}
          />
        )}
        {activeTab === "emails" && (
          <EmailLogsPage logs={emailLogs} transactions={transactions} onRefresh={loadAll} />
        )}
        {activeTab === "vendor" && (
          <VendorProfilePage
            ownerUid={ownerUid}
            isOwner={isOwner}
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
      </Suspense>
    </Layout>
  );
};

export default App;
