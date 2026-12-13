"use client";

import { StatusBadge } from "@/components/ui";
import { DEMO_MODE } from "@/lib/api";
import { formatDateTime, stripHtml } from "@/lib/format";
import type { EmailRow } from "@/lib/types";
import {
  CalendarClock,
  ExternalLink,
  Mail,
  Send,
  Trash2,
  User,
  X,
} from "lucide-react";
import { useEffect, type ReactNode } from "react";

function sanitizeHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/\son\w+\s*=\s*"[^"]*"/gi, "")
    .replace(/\son\w+\s*=\s*'[^']*'/gi, "")
    .replace(/javascript:/gi, "");
}

function Field({ icon, label, value }: { icon: ReactNode; label: string; value: ReactNode }) {
  return (
    <div className="flex items-start gap-2.5">
      <span className="mt-0.5 text-gray-400">{icon}</span>
      <div className="min-w-0">
        <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-gray-400">
          {label}
        </p>
        <div className="mt-0.5 break-words text-[13px] text-gray-800">{value}</div>
      </div>
    </div>
  );
}

export function EmailDetailModal({
  email,
  variant,
  onClose,
  onCancel,
  cancelling,
}: {
  email: EmailRow | null;
  variant: "scheduled" | "sent";
  onClose: () => void;
  onCancel?: (email: EmailRow) => void;
  cancelling?: boolean;
}) {
  useEffect(() => {
    if (!email) return;
    const handler = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [email, onClose]);

  if (!email) return null;

  const hasHtml = /<[a-z][\s\S]*>/i.test(email.body ?? "");
  const when = variant === "scheduled" ? email.scheduledAt : email.sentAt;

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center p-0 sm:items-center sm:p-6">
      <button
        type="button"
        aria-label="Close"
        className="absolute inset-0 bg-gray-900/30 backdrop-blur-sm"
        onClick={onClose}
      />
      <div className="relative flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl bg-white shadow-popover animate-pop-in sm:rounded-2xl">
        <div className="flex items-start justify-between gap-4 border-b border-gray-100 px-5 py-4">
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-gray-400">
              {variant === "scheduled" ? "Scheduled email" : "Sent email"}
            </p>
            <h2 className="mt-0.5 truncate text-lg font-semibold text-gray-900">
              {email.subject}
            </h2>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <StatusBadge status={email.status} />
            <button type="button" onClick={onClose} className="icon-btn" aria-label="Close">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="grid gap-3 border-b border-gray-100 px-5 py-4 sm:grid-cols-2">
          <Field icon={<User className="h-4 w-4" />} label="From" value={email.sender?.email ?? "—"} />
          <Field icon={<Mail className="h-4 w-4" />} label="To" value={email.to} />
          <Field
            icon={<CalendarClock className="h-4 w-4" />}
            label={variant === "scheduled" ? "Scheduled for" : "Sent at"}
            value={formatDateTime(when)}
          />
          <Field
            icon={<Send className="h-4 w-4" />}
            label="Sender"
            value={email.sender?.name ?? "—"}
          />
        </div>

        <div className="min-h-[160px] flex-1 overflow-y-auto px-5 py-4">
          {hasHtml ? (
            <div
              className="text-[13px] leading-6 text-gray-700 [&_a]:text-brand-600 [&_a]:underline [&_li]:ml-4 [&_ol]:list-decimal [&_ul]:list-disc"
              dangerouslySetInnerHTML={{ __html: sanitizeHtml(email.body ?? "") }}
            />
          ) : (
            <p className="whitespace-pre-wrap text-[13px] leading-6 text-gray-700">
              {stripHtml(email.body ?? "")}
            </p>
          )}

          {email.lastError && (
            <p className="mt-4 rounded-lg border border-red-100 bg-red-50 px-3 py-2 text-[11px] text-red-600">
              {email.lastError}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 px-5 py-3">
          <p className="text-[11px] text-gray-400">
            {email.attempts ? `${email.attempts} send attempt${email.attempts === 1 ? "" : "s"}` : "No attempts yet"}
          </p>
          <div className="flex items-center gap-2">
            {variant === "sent" && email.previewUrl && !DEMO_MODE && (
              <a
                href={email.previewUrl}
                target="_blank"
                rel="noreferrer"
                className="btn-secondary !py-2 text-xs"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Ethereal preview
              </a>
            )}
            {variant === "scheduled" && onCancel && (
              <button
                type="button"
                disabled={cancelling || email.status === "PROCESSING"}
                onClick={() => onCancel(email)}
                className="btn-danger !border-red-200 !py-2 text-xs"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {cancelling ? "Cancelling…" : "Cancel email"}
              </button>
            )}
            <button type="button" onClick={onClose} className="btn-secondary !py-2 text-xs">
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
