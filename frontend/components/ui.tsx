import type { EmailStatus } from "@/lib/types";
import clsx from "clsx";
import { ChevronLeft, ChevronRight, Loader2, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={clsx("h-4 w-4 animate-spin", className)} />;
}

const STATUS_STYLE: Record<
  EmailStatus,
  { label: string; className: string; dot: string }
> = {
  SCHEDULED: {
    label: "Scheduled",
    className: "bg-brand-50 text-brand-700 ring-1 ring-brand-100",
    dot: "bg-brand-500",
  },
  RESCHEDULED: {
    label: "Rate limited",
    className: "bg-amber-50 text-amber-700 ring-1 ring-amber-100",
    dot: "bg-amber-500",
  },
  PROCESSING: {
    label: "Sending",
    className: "bg-sky-50 text-sky-700 ring-1 ring-sky-100",
    dot: "bg-sky-500",
  },
  SENT: {
    label: "Sent",
    className: "bg-gray-100 text-gray-600 ring-1 ring-gray-200",
    dot: "bg-gray-400",
  },
  FAILED: {
    label: "Failed",
    className: "bg-red-50 text-red-700 ring-1 ring-red-100",
    dot: "bg-red-500",
  },
  CANCELLED: {
    label: "Cancelled",
    className: "bg-gray-100 text-gray-500 ring-1 ring-gray-200",
    dot: "bg-gray-400",
  },
};

export function StatusBadge({ status }: { status: EmailStatus }) {
  const style = STATUS_STYLE[status] ?? STATUS_STYLE.SCHEDULED;
  return (
    <span
      className={clsx(
        "inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[10px] font-semibold",
        style.className,
      )}
    >
      <span className={clsx("h-1.5 w-1.5 rounded-full", style.dot)} />
      {style.label}
    </span>
  );
}

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between animate-fade-up">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-gray-900">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-gray-500">{subtitle}</p>}
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </div>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-20 text-center">
      <span className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-brand-50 text-brand-600">
        <Icon className="h-5 w-5" />
      </span>
      <p className="text-sm font-semibold text-gray-800">{title}</p>
      <p className="mt-1 max-w-sm text-sm text-gray-500">{description}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function Pagination({
  page,
  pages,
  total,
  onPageChange,
}: {
  page: number;
  pages: number;
  total: number;
  onPageChange: (page: number) => void;
}) {
  if (total === 0) return null;
  return (
    <div className="flex items-center justify-between border-t border-gray-100 px-2 py-4">
      <p className="text-xs text-gray-500">
        Page {page} of {pages} · {total} email{total === 1 ? "" : "s"}
      </p>
      <div className="flex items-center gap-1">
        <button
          type="button"
          className="icon-btn"
          onClick={() => onPageChange(page - 1)}
          disabled={page <= 1}
          aria-label="Previous page"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
        <button
          type="button"
          className="icon-btn"
          onClick={() => onPageChange(page + 1)}
          disabled={page >= pages}
          aria-label="Next page"
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
