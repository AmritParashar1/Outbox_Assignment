"use client";

import { useAuth } from "@/components/auth-context";
import { PageHeader, Spinner } from "@/components/ui";
import { API_URL, ApiError, apiFetch, DEMO_MODE } from "@/lib/api";
import type { SlackState } from "@/lib/types";
import clsx from "clsx";
import {
  AlertTriangle,
  BellRing,
  CheckCircle2,
  ExternalLink,
  Link2,
  Loader2,
  MessageSquare,
  PlugZap,
  Send,
  ShieldCheck,
  Slack as SlackIcon,
  Unplug,
} from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";

interface SlackStatusResponse extends SlackState {
  oauthEnabled: boolean;
  scopes: string;
}

const REASON_MESSAGES: Record<string, string> = {
  not_configured:
    "Slack OAuth is not configured. Add SLACK_CLIENT_ID and SLACK_CLIENT_SECRET to .env, then restart the API.",
  state_expired: "The Slack connect session expired. Please try again.",
  access_denied: "Slack authorization was cancelled.",
  oauth_failed: "Slack did not approve the authorization.",
  exchange_failed: "Could not exchange the Slack authorization code.",
  missing_code_or_state: "Slack returned an incomplete response. Please retry.",
};

function SlackContent() {
  const { refresh: refreshAuth } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const handledQuery = useRef(false);

  const [status, setStatus] = useState<SlackStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<"connect" | "disconnect" | "test" | "webhook" | null>(null);
  const [showWebhook, setShowWebhook] = useState(false);
  const [webhookUrl, setWebhookUrl] = useState("");

  const load = useCallback(async () => {
    try {
      const response = await apiFetch<SlackStatusResponse>("/api/slack/status");
      setStatus(response);
    } catch (caught) {
      toast.error(caught instanceof ApiError ? caught.message : "Could not load Slack status.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (handledQuery.current) return;
    const result = searchParams.get("slack");
    if (!result) return;
    handledQuery.current = true;

    if (result === "connected") {
      toast.success("Slack connected", {
        description: "Rate-limit alerts will now be delivered to your workspace.",
      });
      void load();
      void refreshAuth();
    } else if (result === "error") {
      const reason = searchParams.get("reason") ?? "unknown";
      toast.error(REASON_MESSAGES[reason] ?? "Slack connection failed. Please try again.");
    }

    router.replace("/dashboard/slack");
  }, [searchParams, router, load, refreshAuth]);

  async function handleConnect() {
    if (DEMO_MODE) {
      setBusy("connect");
      try {
        await apiFetch("/api/slack/webhook", {
          method: "POST",
          body: JSON.stringify({ webhookUrl: "https://hooks.slack.com/demo" }),
        });
        toast.success("Slack connected (demo)", {
          description: "Demo mode simulates the OAuth flow in your browser.",
        });
        await load();
        await refreshAuth();
      } catch (caught) {
        toast.error(caught instanceof ApiError ? caught.message : "Could not connect Slack.");
      } finally {
        setBusy(null);
      }
      return;
    }

    if (!status?.oauthEnabled) {
      toast.error("Slack OAuth is not configured on the server.", {
        description: "Set SLACK_CLIENT_ID, SLACK_CLIENT_SECRET and SLACK_REDIRECT_URI in .env.",
      });
      return;
    }
    setBusy("connect");
    window.location.href = `${API_URL}/api/slack/install`;
  }

  async function handleDisconnect() {
    if (!window.confirm("Disconnect Slack? Rate-limit alerts will stop until you reconnect.")) return;
    setBusy("disconnect");
    try {
      await apiFetch("/api/slack/disconnect", { method: "POST" });
      toast.success("Slack disconnected");
      await load();
      await refreshAuth();
    } catch (caught) {
      toast.error(caught instanceof ApiError ? caught.message : "Could not disconnect Slack.");
    } finally {
      setBusy(null);
    }
  }

  async function handleTest() {
    setBusy("test");
    try {
      await apiFetch("/api/slack/test", { method: "POST" });
      toast.success("Test message sent", {
        description: "Check your Slack channel for the confirmation.",
      });
    } catch (caught) {
      toast.error(caught instanceof ApiError ? caught.message : "Slack test failed.");
      await load();
    } finally {
      setBusy(null);
    }
  }

  async function handleWebhook(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy("webhook");
    try {
      await apiFetch("/api/slack/webhook", {
        method: "POST",
        body: JSON.stringify({ webhookUrl: webhookUrl.trim() }),
      });
      toast.success("Webhook connected", { description: "A test message was posted to Slack." });
      setWebhookUrl("");
      setShowWebhook(false);
      await load();
      await refreshAuth();
    } catch (caught) {
      toast.error(caught instanceof ApiError ? caught.message : "Could not connect the webhook.");
    } finally {
      setBusy(null);
    }
  }

  const connected = Boolean(status?.connected);

  return (
    <div>
      <PageHeader
        title="Slack alerts"
        subtitle="Get a real message in Slack the moment a sender hits its hourly limit."
      />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="space-y-4">
          <div className="card animate-fade-up p-5 sm:p-6">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
              <div className="flex items-start gap-3.5">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#4A154B] text-white shadow-lg shadow-fuchsia-900/20">
                  <SlackIcon className="h-5 w-5" />
                </span>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-base font-semibold text-slate-900">Slack integration</h2>
                    {loading ? (
                      <span className="chip bg-slate-100 text-slate-500">
                        <Loader2 className="h-3 w-3 animate-spin" /> Checking
                      </span>
                    ) : connected ? (
                      <span className="chip bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100">
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                        Connected
                      </span>
                    ) : (
                      <span className="chip bg-slate-100 text-slate-500 ring-1 ring-slate-200">
                        <span className="h-1.5 w-1.5 rounded-full bg-slate-400" />
                        Not connected
                      </span>
                    )}
                  </div>
                  <p className="mt-1 max-w-xl text-sm leading-relaxed text-slate-500">
                    {connected
                      ? "This workspace will receive a live Slack message whenever one of your senders spends its hourly send quota."
                      : "Authorize Slack once. The backend stores a token per user and uses it for every rate-limit alert — no redeploys needed."}
                  </p>
                </div>
              </div>
            </div>

            {connected && (
              <div className="mt-5 grid gap-3 rounded-xl border border-slate-100 bg-slate-50/60 p-3.5 sm:grid-cols-3">
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">
                    Workspace
                  </p>
                  <p className="mt-1 truncate text-sm font-medium text-slate-800">
                    {status?.teamName ?? "Slack"}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">
                    Channel
                  </p>
                  <p className="mt-1 truncate text-sm font-medium text-slate-800">
                    {status?.channelName ? `#${status.channelName.replace(/^#/, "")}` : "Incoming webhook"}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">
                    Method
                  </p>
                  <p className="mt-1 text-sm font-medium text-slate-800">
                    {status?.method === "webhook" ? "Incoming webhook" : "OAuth bot token"}
                  </p>
                </div>
              </div>
            )}

            <div className="mt-5 flex flex-wrap items-center gap-2">
              {connected ? (
                <>
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => void handleTest()}
                    disabled={busy !== null}
                  >
                    {busy === "test" ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Send className="h-4 w-4" />
                    )}
                    Send test message
                  </button>
                  <button
                    type="button"
                    className="btn-danger"
                    onClick={() => void handleDisconnect()}
                    disabled={busy !== null}
                  >
                    {busy === "disconnect" ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Unplug className="h-4 w-4" />
                    )}
                    Disconnect
                  </button>
                  <button
                    type="button"
                    className="btn-ghost text-xs"
                    onClick={() => void handleConnect()}
                    disabled={busy !== null || !status?.oauthEnabled}
                  >
                    Reconnect via OAuth
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    className="btn-primary"
                    onClick={() => void handleConnect()}
                    disabled={busy !== null || loading}
                  >
                    {busy === "connect" ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <SlackIcon className="h-4 w-4" />
                    )}
                    Connect Slack
                  </button>
                  <button
                    type="button"
                    className="btn-secondary text-xs"
                    onClick={() => setShowWebhook((current) => !current)}
                  >
                    <Link2 className="h-3.5 w-3.5" />
                    Use a webhook instead
                  </button>
                </>
              )}
            </div>

            {!status?.oauthEnabled && !loading && (
              <div className="mt-4 flex gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-[12px] leading-relaxed text-amber-800">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  Slack OAuth isn&apos;t configured on this deployment. Add{" "}
                  <code className="rounded bg-amber-100 px-1 font-mono text-[10px]">SLACK_CLIENT_ID</code>,{" "}
                  <code className="rounded bg-amber-100 px-1 font-mono text-[10px]">SLACK_CLIENT_SECRET</code>{" "}
                  and the redirect URL to <code className="font-mono text-[10px]">.env</code> and restart
                  the API. The webhook fallback works today.
                </span>
              </div>
            )}

            {showWebhook && !connected && (
              <form
                onSubmit={handleWebhook}
                className="mt-4 space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/60 p-4"
              >
                <label htmlFor="webhook" className="label mb-0">
                  Incoming webhook URL
                </label>
                <input
                  id="webhook"
                  type="url"
                  required
                  placeholder="https://hooks.slack.com/services/T000/B000/XXXX"
                  className="input !bg-white text-xs"
                  value={webhookUrl}
                  onChange={(event) => setWebhookUrl(event.target.value)}
                />
                <div className="flex items-center justify-between gap-3">
                  <p className="text-[10px] leading-relaxed text-slate-400">
                    A test message is sent before the webhook is saved.
                  </p>
                  <button type="submit" className="btn-primary !px-3 !py-2 text-xs" disabled={busy !== null}>
                    {busy === "webhook" ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <PlugZap className="h-3.5 w-3.5" />
                    )}
                    Connect webhook
                  </button>
                </div>
              </form>
            )}
          </div>

          <div className="card animate-fade-up p-5">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <MessageSquare className="h-4 w-4 text-slate-400" />
              What the alert looks like
            </h3>
            <div className="mt-3 rounded-xl bg-[#1a1d21] p-4 text-[13px] text-slate-300">
              <div className="flex items-start gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-600 text-sm">
                  🚦
                </span>
                <div className="min-w-0 flex-1">
                  <p className="font-bold text-white">Hourly email limit reached</p>
                  <div className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1.5 text-[11px]">
                    <p>
                      <span className="text-slate-500">Sender</span>
                      <br />
                      <span className="text-slate-200">Ava · ava@ethereal.email</span>
                    </p>
                    <p>
                      <span className="text-slate-500">Limit</span>
                      <br />
                      <span className="text-slate-200">200 emails / hour</span>
                    </p>
                    <p>
                      <span className="text-slate-500">Window</span>
                      <br />
                      <span className="text-slate-200">14:00–15:00 UTC</span>
                    </p>
                    <p>
                      <span className="text-slate-500">Status</span>
                      <br />
                      <span className="text-amber-300">Delayed to next window</span>
                    </p>
                  </div>
                  <p className="mt-2.5 text-[10px] text-slate-500">
                    Sent automatically by the ReachInbox scheduler • no emails were dropped.
                  </p>
                </div>
              </div>
            </div>
            <p className="mt-3 text-[11px] leading-relaxed text-slate-500">
              Alerts fire exactly once per sender per hourly window, even with several workers running.
            </p>
          </div>

          <div className="card animate-fade-up p-5">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <ShieldCheck className="h-4 w-4 text-slate-400" />
              How it&apos;s wired
            </h3>
            <ul className="mt-3 space-y-2.5 text-[12px] leading-relaxed text-slate-500">
              {[
                "Connect uses the real Slack OAuth v2 authorize flow with a state token stored in Redis.",
                "The backend stores the bot token / incoming webhook per user in PostgreSQL — tokens never reach the browser.",
                "When a sender's Redis hourly counter is exhausted, the worker posts the alert before parking the job in the next window.",
                "A Redis SET NX guard de-duplicates alerts per sender + window across all workers.",
                "No Slack connection? Notifications are skipped safely. Connect later and alerts start immediately.",
              ].map((item) => (
                <li key={item} className="flex gap-2.5">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="space-y-4">
          <div className="card animate-fade-up p-5">
            <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.12em] text-slate-500">
              <BellRing className="h-3.5 w-3.5" />
              Alert triggers
            </h3>
            <div className="mt-3 space-y-3">
              <div className="rounded-xl border border-slate-100 p-3">
                <p className="text-[11px] font-semibold text-slate-800">Hourly quota exhausted</p>
                <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500">
                  The first job rejected in a sender&apos;s window sends the Slack message.
                </p>
              </div>
              <div className="rounded-xl border border-slate-100 p-3">
                <p className="text-[11px] font-semibold text-slate-800">Automatic recovery</p>
                <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500">
                  Jobs are delayed to the next window, not failed. Once reconnected, alerts keep flowing.
                </p>
              </div>
            </div>
            <a
              href="https://api.slack.com/apps"
              target="_blank"
              rel="noreferrer"
              className="mt-4 inline-flex items-center gap-1.5 text-[11px] font-semibold text-brand-600 hover:underline"
            >
              Open Slack app settings
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>

          <div className="card animate-fade-up p-5">
            <h3 className="text-xs font-semibold uppercase tracking-[0.12em] text-slate-500">
              Required scopes
            </h3>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {(status?.scopes ?? "chat:write,incoming-webhook,channels:read,team:read")
                .split(",")
                .map((scope) => (
                  <code
                    key={scope}
                    className="rounded-lg bg-slate-100 px-2 py-1 font-mono text-[10px] text-slate-600"
                  >
                    {scope.trim()}
                  </code>
                ))}
            </div>
            <p className="mt-3 text-[11px] leading-relaxed text-slate-500">
              Configure these in your Slack app under <strong>OAuth &amp; Permissions</strong>, with
              redirect URL{" "}
              <code className="break-all rounded bg-slate-100 px-1 font-mono text-[10px]">
                {API_URL}/api/slack/callback
              </code>
              .
            </p>
          </div>

          <div className={clsx("card p-5", !connected && "border-dashed")}>
            <div className="flex items-center gap-2">
              {loading ? (
                <Spinner className="text-brand-600" />
              ) : connected ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-500" />
              ) : (
                <SlackIcon className="h-4 w-4 text-slate-400" />
              )}
              <p className="text-xs font-semibold text-slate-700">
                {loading ? "Checking connection…" : connected ? "Alerts are live" : "Alerts are paused"}
              </p>
            </div>
            <p className="mt-1.5 text-[11px] leading-relaxed text-slate-500">
              {connected
                ? "Disconnecting removes the stored token and stops alerts immediately."
                : "Connect Slack to receive real, verifiable rate-limit messages during your demo."}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function SlackPage() {
  return (
    <Suspense
      fallback={
        <div className="flex items-center justify-center py-24 text-slate-400">
          <Loader2 className="h-5 w-5 animate-spin" />
        </div>
      }
    >
      <SlackContent />
    </Suspense>
  );
}
