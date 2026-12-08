import React, { useState } from "react";
import {
  AlertCircle,
  BarChart3,
  CheckCircle2,
  Info,
  KeyRound,
  Lock,
  Mail,
  Palette,
  QrCode,
  ScanLine,
  ShieldCheck,
  User as UserIcon,
  X,
} from "lucide-react";
import { ThemeToggle } from "../components/ThemeToggle";
import { useAuth } from "../context/AuthContext";

type AuthMode = "login" | "register" | "forgot";

interface AuthPageProps {
  onContinueWithoutAuth?: () => void;
}

export const AuthPage: React.FC<AuthPageProps> = ({ onContinueWithoutAuth }) => {
  const { firebaseReady, login, register, loginWithGoogle, resetPassword } = useAuth();
  const [mode, setMode] = useState<AuthMode>("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showAbout, setShowAbout] = useState(false);

  const switchMode = (nextMode: AuthMode) => {
    setMode(nextMode);
    setError(null);
    setNotice(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      if (mode === "login") {
        await login(email, password);
      } else if (mode === "register") {
        await register(name, email, password);
      } else {
        await resetPassword(email);
        setNotice("Password reset email sent. Check your inbox.");
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleGoogle = async () => {
    setBusy(true);
    setError(null);
    try {
      await loginWithGoogle();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="app-shell min-h-screen flex flex-col justify-between bg-[radial-gradient(circle_at_top_right,_#DBEAFE_0%,_#F5F8FC_48%,_#E0F2FE_100%)] dark:bg-[radial-gradient(circle_at_top_right,_#172E62_0%,_#071126_55%,_#040B1A_100%)] text-[#091E53] dark:text-[#F1F5F9] px-4 py-6">
      {/* Top-right Controls: Theme Toggle + About */}
      <div className="w-full max-w-6xl mx-auto flex justify-end items-center gap-2.5">
        <ThemeToggle />
        <button
          type="button"
          onClick={() => setShowAbout(true)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#D5DFEA] dark:border-[#1E3A6E] bg-[#FFFFFF]/90 dark:bg-[#13264D]/90 px-3 py-1.5 text-xs font-semibold text-[#091E53] dark:text-[#F1F5F9] hover:border-[#2476D2] dark:hover:border-[#38BDF8] shadow-sm transition"
        >
          <Info className="h-3.5 w-3.5 text-[#0EA5E9] dark:text-[#38BDF8]" />
          <span>About</span>
        </button>
      </div>

      <div className="my-auto mx-auto w-full max-w-md space-y-5 py-4">
        <div className="text-center">
          <img
            src="/ai-samrat-logo.png"
            alt="AI Samrat"
            className="h-14 sm:h-16 w-auto mx-auto object-contain drop-shadow-sm"
          />
        </div>

        <div className="corporate-card p-6 space-y-5 border-t-4 border-t-[#0EA5E9]">
          {!firebaseReady && (
            <div className="rounded-xl border border-[#2476D2]/40 bg-[#F5F8FC] dark:bg-[#13264D] p-3.5 text-xs space-y-2">
              <div className="font-bold text-[#091E53] dark:text-[#F1F5F9] flex items-center gap-1.5">
                <KeyRound className="h-4 w-4 text-[#2476D2] dark:text-[#38BDF8]" />
                Firebase Auth Configuration Required
              </div>
              <p className="text-[#174EA6] dark:text-[#94A3B8]">
                Add your Firebase Web App keys in <code>frontend/.env</code> (
                <code>VITE_FIREBASE_API_KEY</code>, <code>VITE_FIREBASE_AUTH_DOMAIN</code>,{" "}
                <code>VITE_FIREBASE_PROJECT_ID</code>, <code>VITE_FIREBASE_APP_ID</code>) and restart Vite.
              </p>
              {onContinueWithoutAuth && (
                <button
                  type="button"
                  onClick={onContinueWithoutAuth}
                  className="corporate-btn-secondary w-full text-xs"
                >
                  Continue to Workspace (Local Mode)
                </button>
              )}
            </div>
          )}

          <h2 className="text-base font-bold text-[#091E53] dark:text-[#F1F5F9]">
            {mode === "login"
              ? "Sign In to PayGen AI"
              : mode === "register"
              ? "Register Account"
              : "Reset Password"}
          </h2>

          {error && (
            <div className="rounded-lg border border-[#091E53] dark:border-[#38BDF8] bg-[#F5F8FC] dark:bg-[#13264D] p-3 text-xs text-[#091E53] dark:text-[#F1F5F9] flex items-start gap-2">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {notice && (
            <div className="rounded-lg border border-[#00C2E8] bg-[#00C2E8]/10 p-3 text-xs text-[#091E53] dark:text-[#F1F5F9] flex items-start gap-2">
              <CheckCircle2 className="h-4 w-4 text-[#00C2E8] shrink-0 mt-0.5" />
              <span>{notice}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === "register" && (
              <div>
                <label className="block text-xs font-semibold text-[#091E53] dark:text-[#F1F5F9] mb-1">
                  Vendor / Full Name
                </label>
                <div className="relative">
                  <UserIcon className="h-4 w-4 text-[#174EA6] dark:text-[#38BDF8] absolute left-3 top-2.5" />
                  <input
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Rajesh Sharma"
                    className="corporate-input pl-9"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-[#091E53] dark:text-[#F1F5F9] mb-1">
                Email Address
              </label>
              <div className="relative">
                <Mail className="h-4 w-4 text-[#174EA6] dark:text-[#38BDF8] absolute left-3 top-2.5" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="vendor@company.com"
                  className="corporate-input pl-9"
                />
              </div>
            </div>

            {mode !== "forgot" && (
              <div>
                <label className="block text-xs font-semibold text-[#091E53] dark:text-[#F1F5F9] mb-1">
                  Password
                </label>
                <div className="relative">
                  <Lock className="h-4 w-4 text-[#174EA6] dark:text-[#38BDF8] absolute left-3 top-2.5" />
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="corporate-input pl-9"
                  />
                </div>
                {mode === "login" && (
                  <div className="flex justify-end mt-1.5">
                    <button
                      type="button"
                      onClick={() => switchMode("forgot")}
                      className="text-xs font-semibold text-[#2476D2] dark:text-[#38BDF8] hover:underline transition"
                    >
                      Forgot Password?
                    </button>
                  </div>
                )}
              </div>
            )}

            <div>
              <button
                type="submit"
                disabled={busy || !firebaseReady}
                className="corporate-btn-primary w-full py-2.5"
              >
                {busy
                  ? "Please wait..."
                  : mode === "login"
                  ? "Sign In"
                  : mode === "register"
                  ? "Create Account"
                  : "Send Reset Link"}
              </button>
              <div className="flex justify-end mt-2">
                {mode === "login" ? (
                  <button
                    type="button"
                    onClick={() => switchMode("register")}
                    className="text-xs font-semibold text-[#2476D2] dark:text-[#38BDF8] hover:underline transition"
                  >
                    Register
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => switchMode("login")}
                    className="text-xs font-semibold text-[#2476D2] dark:text-[#38BDF8] hover:underline transition"
                  >
                    Back to Sign In
                  </button>
                )}
              </div>
            </div>
          </form>

          {mode !== "forgot" && (
            <>
              <div className="relative text-center text-xs text-[#174EA6] dark:text-[#94A3B8]">
                <span className="bg-[#FFFFFF] dark:bg-[#0D1B38] px-2 relative z-10">or</span>
                <div className="absolute inset-x-0 top-1/2 border-t border-[#D5DFEA] dark:border-[#1E3A6E]" />
              </div>
              <button
                type="button"
                disabled={busy || !firebaseReady}
                onClick={handleGoogle}
                className="corporate-btn-secondary w-full py-2.5"
              >
                Continue with Google
              </button>
            </>
          )}
        </div>
      </div>

      <footer className="text-center text-xs text-[#174EA6] dark:text-[#94A3B8] pt-4">
        &copy; {new Date().getFullYear()} AI Samrat Private Limited. All rights reserved.
      </footer>

      {/* About PayGen AI Modal */}
      {showAbout && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#071126]/70 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-label="About PayGen AI"
        >
          <div className="corporate-card max-w-lg w-full p-6 space-y-5 relative border-[#2476D2]/40 dark:border-[#38BDF8]/40">
            <div className="flex items-start justify-between gap-4 border-b border-[#D5DFEA] dark:border-[#1E3A6E] pb-3.5">
              <div>
                <h3 className="text-lg font-bold text-[#091E53] dark:text-[#F1F5F9]">
                  About PayGen AI
                </h3>
                <p className="text-xs text-[#174EA6] dark:text-[#94A3B8]">
                  Intelligent Receipt Generation, OCR & Financial Management
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAbout(false)}
                className="rounded-lg p-1.5 text-[#174EA6] dark:text-[#94A3B8] hover:bg-[#F5F8FC] dark:hover:bg-[#13264D] transition"
                aria-label="Close About dialog"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs leading-relaxed">
              <div className="flex items-start gap-3 rounded-xl bg-[#F5F8FC] dark:bg-[#13264D] p-3 border border-[#D5DFEA] dark:border-[#1E3A6E]">
                <Palette className="h-4 w-4 text-[#2476D2] dark:text-[#38BDF8] shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold text-[#091E53] dark:text-[#F1F5F9]">
                    Prompt-Driven AI Receipt Designer
                  </div>
                  <p className="text-[#475569] dark:text-[#94A3B8]">
                    Describe any color palette, layout, or business theme to generate custom ReportLab PDFs and save reusable templates.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3 rounded-xl bg-[#F5F8FC] dark:bg-[#13264D] p-3 border border-[#D5DFEA] dark:border-[#1E3A6E]">
                <ScanLine className="h-4 w-4 text-[#2476D2] dark:text-[#38BDF8] shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold text-[#091E53] dark:text-[#F1F5F9]">
                    Smart OCR Bill Scanning
                  </div>
                  <p className="text-[#475569] dark:text-[#94A3B8]">
                    Upload vendor bills (PNG, JPG, WEBP, PDF) to extract line items and GSTINs via LlamaParse v2 and local OCR fallback.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3 rounded-xl bg-[#F5F8FC] dark:bg-[#13264D] p-3 border border-[#D5DFEA] dark:border-[#1E3A6E]">
                <ShieldCheck className="h-4 w-4 text-[#2476D2] dark:text-[#38BDF8] shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold text-[#091E53] dark:text-[#F1F5F9]">
                    Python Decimal Math Validation
                  </div>
                  <p className="text-[#475569] dark:text-[#94A3B8]">
                    Independently recalculates every line item, tax, discount, and grand total in Python to catch invoice discrepancies.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3 rounded-xl bg-[#F5F8FC] dark:bg-[#13264D] p-3 border border-[#D5DFEA] dark:border-[#1E3A6E]">
                <QrCode className="h-4 w-4 text-[#2476D2] dark:text-[#38BDF8] shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold text-[#091E53] dark:text-[#F1F5F9]">
                    Dynamic UPI Billing & Automated Receipts
                  </div>
                  <p className="text-[#475569] dark:text-[#94A3B8]">
                    Generates Scan-to-Pay UPI QR codes on pending bills, removes QR codes once marked paid, and emails verified PDFs over HTTPS.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3 rounded-xl bg-[#F5F8FC] dark:bg-[#13264D] p-3 border border-[#D5DFEA] dark:border-[#1E3A6E]">
                <BarChart3 className="h-4 w-4 text-[#2476D2] dark:text-[#38BDF8] shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold text-[#091E53] dark:text-[#F1F5F9]">
                    Financial Analytics & Reconciliation
                  </div>
                  <p className="text-[#475569] dark:text-[#94A3B8]">
                    Separates revenue and expenses with real-time trends, duplicate invoice checks, and vendor approval controls.
                  </p>
                </div>
              </div>
            </div>

            <div className="flex justify-end pt-2 border-t border-[#D5DFEA] dark:border-[#1E3A6E]">
              <button
                type="button"
                onClick={() => setShowAbout(false)}
                className="corporate-btn-primary text-xs px-5"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
