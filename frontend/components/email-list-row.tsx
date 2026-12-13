"use client";

import { StatusBadge } from "@/components/ui";
import { DEMO_MODE } from "@/lib/api";
import { displayNameFromEmail, formatBadgeTime, stripHtml } from "@/lib/format";
import type { EmailRow } from "@/lib/types";
import clsx from "clsx";
import { CalendarClock, ExternalLink, Trash2 } from "lucide-react";

interface EmailListRowProps {
  email: EmailRow;
  variant: "scheduled" | "sent";
  onOpen: (email: EmailRow) => void;
  onCancel?: (email: EmailRow) => void;
  cancelling?: boolean;
}

export function EmailListRow({
  email,
  variant,
  onOpen,
  onCancel,
  cancelling,
}: EmailListRowProps) {
  const when = variant === "scheduled" ? email.scheduledAt : email.sentAt;
  const snippet = stripHtml(email.body ?? "").slice(0, 140);

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => onOpen(email)}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onOpen(email);
        }
      }}
      className="group flex cursor-pointer items-start gap-3 border-b border-gray-100 px-2 py-3.5 text-left transition hover:bg-gray-50/80 sm:items-center sm:gap-4"
    >
      <div className="min-w-0 flex-1 sm:w-[168px] sm:flex-none">
        <p className="truncate text-[13px] font-semibold text-gray-900">
          To {displayNameFromEmail(email.to)}
        </p>
        <p className="truncate text-[11px] text-gray-400 sm:hidden">{email.to}</p>
      </div>

      <div className="hidden shrink-0 sm:block">
        <span className="inline-flex items-center gap-1 rounded-md bg-orange-50 px-2 py-1 text-[10px] font-semibold text-orange-500">
          <CalendarClock className="h-3 w-3" />
          {formatBadgeTime(when)}
        </span>
      </div>

      <div className="min-w-0 flex-[2]">
        <p className="truncate text-[13px] leading-5">
          <span className="font-semibold text-gray-800">{email.subject}</span>
          {snippet && (
            <span className="text-gray-500"> — {snippet}</span>
          )}
        </p>
        <div className="mt-1 flex flex-wrap items-center gap-1.5">
          <span className="sm:hidden inline-flex items-center gap-1 rounded bg-orange-50 px-1.5 py-0.5 text-[9px] font-semibold text-orange-500">
            <CalendarClock className="h-2.5 w-2.5" />
            {formatBadgeTime(when)}
          </span>
          <StatusBadge status={email.status} />
          {email.status === "RESCHEDULED" && email.nextAttemptAt && (
            <span className="text-[10px] text-amber-600">
              retry {formatBadgeTime(email.nextAttemptAt)}
            </span>
          )}
          <span className="hidden text-[10px] text-gray-400 md:inline">
            {email.sender?.email}
          </span>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1">
        {variant === "scheduled" && onCancel && (
          <button
            type="button"
            title="Cancel email"
            disabled={cancelling || email.status === "PROCESSING"}
            onClick={(event) => {
              event.stopPropagation();
              onCancel(email);
            }}
            className={clsx(
              "icon-btn !h-8 !w-8 opacity-0 transition group-hover:opacity-100",
              "hover:!bg-red-50 hover:!text-red-600",
            )}
          >
            <Trash2 className="h-4 w-4" />
          </button>
        )}
        {variant === "sent" && email.previewUrl && !DEMO_MODE && (
          <a
            href={email.previewUrl}
            target="_blank"
            rel="noreferrer"
            title="Open Ethereal preview"
            onClick={(event) => event.stopPropagation()}
            className="icon-btn !h-8 !w-8 hover:!text-brand-600"
          >
            <ExternalLink className="h-4 w-4" />
          </a>
        )}
      </div>
    </div>
  );
}
