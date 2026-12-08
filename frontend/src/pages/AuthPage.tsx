import React, { useState } from "react";
import { AlertCircle, CheckCircle2, KeyRound, Lock, Mail, User as UserIcon } from "lucide-react";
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
    <div className="min-h-screen flex flex-col justify-between bg-[#F5F8FC] text-[#091E53] px-4 py-8">
      <div className="my-auto mx-auto w-full max-w-md space-y-5">
        <div className="text-center">
          <img
            src="/ai-samrat-logo.png"
            alt="AI Samrat"
            className="h-14 sm:h-16 w-auto mx-auto object-contain"
          />
        </div>

        <div className="corporate-card p-6 space-y-5">
          {!firebaseReady && (
            <div className="rounded-xl border border-[#2476D2]/40 bg-[#F5F8FC] p-3.5 text-xs space-y-2">
              <div className="font-bold text-[#091E53] flex items-center gap-1.5">
                <KeyRound className="h-4 w-4 text-[#2476D2]" />
                Firebase Auth Configuration Required
              </div>
              <p className="text-[#174EA6]">
                Add your Firebase Web App keys in <code>frontend/.env</code> (<code>VITE_FIREBASE_API_KEY</code>, <code>VITE_FIREBASE_AUTH_DOMAIN</code>, <code>VITE_FIREBASE_PROJECT_ID</code>, <code>VITE_FIREBASE_APP_ID</code>) and restart Vite.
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

          <h2 className="text-base font-bold text-[#091E53]">
            {mode === "login"
              ? "Sign In"
              : mode === "register"
              ? "Register Account"
              : "Reset Password"}
          </h2>

          {error && (
            <div className="rounded-lg border border-[#091E53] bg-[#F5F8FC] p-3 text-xs text-[#091E53] flex items-start gap-2">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {notice && (
            <div className="rounded-lg border border-[#00C2E8] bg-[#00C2E8]/10 p-3 text-xs text-[#091E53] flex items-start gap-2">
              <CheckCircle2 className="h-4 w-4 text-[#00C2E8] shrink-0 mt-0.5" />
              <span>{notice}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === "register" && (
              <div>
                <label className="block text-xs font-semibold text-[#091E53] mb-1">
                  Vendor / Full Name
                </label>
                <div className="relative">
                  <UserIcon className="h-4 w-4 text-[#174EA6] absolute left-3 top-2.5" />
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
              <label className="block text-xs font-semibold text-[#091E53] mb-1">
                Email Address
              </label>
              <div className="relative">
                <Mail className="h-4 w-4 text-[#174EA6] absolute left-3 top-2.5" />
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
                <label className="block text-xs font-semibold text-[#091E53] mb-1">Password</label>
                <div className="relative">
                  <Lock className="h-4 w-4 text-[#174EA6] absolute left-3 top-2.5" />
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
                      className="text-xs font-semibold text-[#2476D2] hover:text-[#174EA6] hover:underline transition"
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
                    className="text-xs font-semibold text-[#2476D2] hover:text-[#174EA6] hover:underline transition"
                  >
                    Register
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => switchMode("login")}
                    className="text-xs font-semibold text-[#2476D2] hover:text-[#174EA6] hover:underline transition"
                  >
                    Back to Sign In
                  </button>
                )}
              </div>
            </div>
          </form>

          {mode !== "forgot" && (
            <>
              <div className="relative text-center text-xs text-[#174EA6]">
                <span className="bg-[#FFFFFF] px-2 relative z-10">or</span>
                <div className="absolute inset-x-0 top-1/2 border-t border-[#D5DFEA]" />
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

      <footer className="text-center text-xs text-[#174EA6] pt-6">
        &copy; {new Date().getFullYear()} AI Samrat Private Limited. All rights reserved.
      </footer>
    </div>
  );
};
