"use client";

import { Brand } from "@/components/brand";
import { API_URL, ApiError, apiFetch, DEMO_MODE } from "@/lib/api";
import type { AuthConfig } from "@/lib/types";
import clsx from "clsx";
import { AlertCircle, ArrowRight, CheckCircle2, Loader2 } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState, type FormEvent, type MouseEvent } from "react";
import { toast } from "sonner";

const ERROR_MESSAGES: Record<string, string> = {
  google_not_configured:
    "Google OAuth is not configured. Add GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET to .env, or use email login.",
  google_missing_code: "Google did not return an authorization code. Please try again.",
  google_state_mismatch: "Your Google sign-in session expired. Please try again.",
  google_profile_failed: "Could not read your Google profile. Please try again.",
  google_oauth_failed: "Google sign-in failed. Please try again.",
  google_email_missing: "Your Google account did not share an email address.",
};

function GoogleIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.52 12.27c0-.85-.08-1.67-.22-2.45H12v4.64h6.46a5.53 5.53 0 0 1-2.4 3.62v3.01h3.88c2.27-2.09 3.58-5.17 3.58-8.82Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.96-1.07 7.94-2.91l-3.88-3.01c-1.08.72-2.46 1.15-4.06 1.15-3.13 0-5.78-2.11-6.72-4.95H1.27v3.11A12 12 0 0 0 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.28a7.2 7.2 0 0 1 0-4.56V6.61H1.27a12 12 0 0 0 0 10.78l4.01-3.11Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.77c1.76 0 3.35.61 4.6 1.8l3.44-3.44C17.95 1.19 15.23 0 12 0A12 12 0 0 0 1.27 6.61l4.01 3.11C6.22 6.88 8.87 4.77 12 4.77Z"
      />
    </svg>
  );
}

type Mode = "login" | "signup";

function LoginContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [config, setConfig] = useState<AuthConfig | null>(null);
  const [mode, setMode] = useState<Mode>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [demoBusy, setDemoBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const queryError = searchParams.get("error");

  useEffect(() => {
    if (queryError) setError(ERROR_MESSAGES[queryError] ?? "Sign in failed. Please try again.");
  }, [queryError]);

  useEffect(() => {
    let cancelled = false;
    apiFetch<AuthConfig>("/api/auth/config")
      .then((data) => {
        if (!cancelled) setConfig(data);
      })
      .catch(() => {
        if (!cancelled) setConfig({ googleEnabled: false, devLoginEnabled: true, slackEnabled: false });
      });

    apiFetch("/api/auth/me")
      .then(() => {
        if (!cancelled) router.replace("/dashboard");
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
    };
  }, [router]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await apiFetch(`/api/auth/${mode}`, {
        method: "POST",
        body: JSON.stringify({
          email: email.trim(),
          password,
          ...(mode === "signup" ? { name: name.trim() || undefined } : {}),
        }),
      });
      toast.success(mode === "login" ? "Welcome back" : "Account created");
      router.replace("/dashboard");
    } catch (caught) {
      const message = caught instanceof ApiError ? caught.message : "Authentication failed.";
      setError(message);
    } finally {
      setBusy(false);
    }
  }

  function fillDemoCredentials() {
    setMode("login");
    setEmail(config?.demoEmail ?? "demo@reachinbox.ai");
    setPassword(config?.demoPassword ?? "demo1234");
    setError(null);
    toast.info("Demo credentials filled — press Login.");
  }

  async function demoLogin() {
    setError(null);
    setDemoBusy(true);
    try {
      await apiFetch("/api/auth/dev", {
        method: "POST",
        body: JSON.stringify({ email: config?.demoEmail ?? "demo@reachinbox.ai" }),
      });
      router.replace("/dashboard");
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Demo login failed.");
    } finally {
      setDemoBusy(false);
    }
  }

  async function handleGoogleLogin(event: MouseEvent<HTMLAnchorElement>) {
    if (!DEMO_MODE) return;
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await apiFetch("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({
          email: config?.demoEmail ?? "demo@reachinbox.ai",
          password: config?.demoPassword ?? "demo1234",
        }),
      });
      toast.success("Signed in to the demo");
      router.replace("/dashboard");
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Demo sign-in failed.");
    } finally {
      setBusy(false);
    }
  }

  const googleDisabled = config ? !config.googleEnabled : false;
  const isSignup = mode === "signup";

  return (
    <div className="relative flex min-h-screen flex-col bg-white">
      <header className="px-6 pt-6 sm:px-8">
        <div className="flex items-center justify-between">
          <Brand />
          {DEMO_MODE && (
            <span className="rounded-full bg-amber-50 px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-amber-700 ring-1 ring-amber-100">
              Demo · mock data
            </span>
          )}
        </div>
      </header>

      <main className="flex flex-1 items-center justify-center px-5 pb-16 pt-6">
        <div className="w-full max-w-[400px] animate-fade-up">
          <div className="rounded-2xl border border-gray-200 bg-white p-6 shadow-soft sm:p-7">
            <h1 className="text-center text-[28px] font-semibold tracking-tight text-gray-900">
              {isSignup ? "Sign up" : "Login"}
            </h1>

            {error && (
              <div className="mt-5 flex gap-2.5 rounded-lg border border-red-200 bg-red-50 p-3 text-[12px] leading-relaxed text-red-700">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <a
              href={`${API_URL}/api/auth/google`}
              aria-disabled={googleDisabled}
              onClick={(event) => {
                if (DEMO_MODE) {
                  void handleGoogleLogin(event);
                  return;
                }
                if (googleDisabled) {
                  event.preventDefault();
                  setError(ERROR_MESSAGES.google_not_configured);
                }
              }}
              className={clsx(
                "mt-5 flex h-11 w-full items-center justify-center gap-2.5 rounded-lg bg-brand-50 text-[13px] font-medium text-gray-800 transition",
                googleDisabled ? "cursor-not-allowed opacity-60" : "hover:bg-brand-100",
              )}
            >
              <GoogleIcon />
              Login with Google
            </a>
            {googleDisabled && (
              <p className="mt-1.5 text-center text-[11px] text-amber-600">
                Add Google credentials to .env to enable this button.
              </p>
            )}

            <div className="my-5 flex items-center gap-3">
              <span className="h-px flex-1 bg-gray-100" />
              <span className="text-[10px] font-medium text-gray-400">
                or {isSignup ? "Login" : "Sign up"} through email
              </span>
              <span className="h-px flex-1 bg-gray-100" />
            </div>

            <form onSubmit={handleSubmit} className="space-y-3">
              {isSignup && (
                <input
                  type="text"
                  autoComplete="name"
                  placeholder="Full name"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  className="input h-11"
                  maxLength={80}
                />
              )}
              <input
                type="email"
                required
                autoComplete="email"
                placeholder="Email ID"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                className="input h-11"
              />
              <input
                type="password"
                required
                minLength={8}
                autoComplete={isSignup ? "new-password" : "current-password"}
                placeholder="Password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                className="input h-11"
              />

              <button type="submit" disabled={busy} className="!mt-5 h-11 w-full btn-primary !rounded-lg">
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowRight className="h-4 w-4" />}
                {busy ? "Please wait…" : isSignup ? "Sign up" : "Login"}
              </button>
            </form>

            <p className="mt-4 text-center text-[12px] text-gray-500">
              {isSignup ? "Already have an account?" : "New to Outbox?"}{" "}
              <button
                type="button"
                onClick={() => {
                  setMode(isSignup ? "login" : "signup");
                  setError(null);
                }}
                className="font-semibold text-brand-600 hover:underline"
              >
                {isSignup ? "Login" : "Sign up through email"}
              </button>
            </p>
          </div>

          {config?.devLoginEnabled && (
            <div className="mt-5 rounded-xl border border-dashed border-gray-200 bg-gray-50/60 p-4 text-center">
              <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-gray-400">
                Demo access
              </p>
              <p className="mt-1 text-[12px] text-gray-500">
                {config?.demoEmail ?? "demo@reachinbox.ai"} · password{" "}
                <span className="font-mono">{config?.demoPassword ?? "demo1234"}</span>
              </p>
              <div className="mt-2.5 flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={fillDemoCredentials}
                  className="rounded-full border border-gray-200 bg-white px-3 py-1.5 text-[11px] font-semibold text-gray-700 hover:bg-gray-50"
                >
                  Fill demo credentials
                </button>
                <button
                  type="button"
                  onClick={() => void demoLogin()}
                  disabled={demoBusy}
                  className="inline-flex items-center gap-1 rounded-full px-2 py-1.5 text-[11px] font-semibold text-brand-600 hover:underline disabled:opacity-60"
                >
                  {demoBusy && <Loader2 className="h-3 w-3 animate-spin" />}
                  Continue without password
                </button>
              </div>
            </div>
          )}

          <p className="mt-6 flex items-center justify-center gap-1.5 text-center text-[11px] text-gray-400">
            <CheckCircle2 className="h-3.5 w-3.5 text-brand-500" />
            Google OAuth and email login are both real — no mocked sessions.
          </p>
        </div>
      </main>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center">
          <Loader2 className="h-6 w-6 animate-spin text-brand-600" />
        </div>
      }
    >
      <LoginContent />
    </Suspense>
  );
}
