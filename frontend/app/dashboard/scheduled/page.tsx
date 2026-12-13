"use client";

import { EmailDetailModal } from "@/components/email-detail";
import { EmailListRow } from "@/components/email-list-row";
import { ListToolbar } from "@/components/list-toolbar";
import { EmptyState, Pagination } from "@/components/ui";
import { ApiError, apiFetch } from "@/lib/api";
import type { EmailRow } from "@/lib/types";
import { useEmailList } from "@/lib/use-email-list";
import { CalendarClock, PenSquare } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";

export default function ScheduledPage() {
  const { query, setQuery, page, setPage, data, loading, refreshing, error, refresh } =
    useEmailList("scheduled");
  const [selected, setSelected] = useState<EmailRow | null>(null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);

  async function handleCancel(row: EmailRow) {
    if (!window.confirm(`Cancel the email to ${row.to}?`)) return;
    setCancellingId(row.id);
    try {
      await apiFetch(`/api/emails/${row.id}`, { method: "DELETE" });
      toast.success("Email cancelled");
      setSelected(null);
      await refresh(true);
    } catch (caught) {
      toast.error(caught instanceof ApiError ? caught.message : "Could not cancel the email.");
    } finally {
      setCancellingId(null);
    }
  }

  return (
    <div>
      <h1 className="mb-3 text-lg font-semibold text-gray-900 sm:hidden">Scheduled</h1>

      <ListToolbar
        query={query}
        onQueryChange={setQuery}
        placeholder="Search scheduled emails…"
        onRefresh={() => void refresh(true)}
        refreshing={refreshing}
        source={data?.source}
      />

      {error && (
        <div className="mt-3 rounded-lg border border-red-100 bg-red-50 px-3.5 py-2.5 text-[12px] text-red-700">
          {error}
        </div>
      )}

      <div className="mt-4">
        {loading && !data ? (
          <div className="space-y-1">
            {Array.from({ length: 6 }).map((_, index) => (
              <div key={index} className="flex items-center gap-4 border-b border-gray-100 py-4">
                <div className="skeleton h-3.5 w-32" />
                <div className="skeleton h-5 w-24 rounded" />
                <div className="flex-1 space-y-2">
                  <div className="skeleton h-3 w-2/3" />
                  <div className="skeleton h-2.5 w-1/3" />
                </div>
              </div>
            ))}
          </div>
        ) : data && data.items.length > 0 ? (
          <div className="border-t border-gray-100">
            {data.items.map((email) => (
              <EmailListRow
                key={email.id}
                email={email}
                variant="scheduled"
                onOpen={setSelected}
                onCancel={handleCancel}
                cancelling={cancellingId === email.id}
              />
            ))}
          </div>
        ) : (
          <EmptyState
            icon={CalendarClock}
            title={query ? "No matching scheduled emails" : "Nothing scheduled yet"}
            description={
              query
                ? "Try a different phrase — search covers recipients, subjects and message bodies."
                : "Compose an email and pick a time. It becomes a BullMQ delayed job until then."
            }
            action={
              <Link href="/dashboard" className="btn-outline">
                <PenSquare className="h-4 w-4" />
                Compose email
              </Link>
            }
          />
        )}
      </div>

      {data && <Pagination page={page} pages={data.pages} total={data.total} onPageChange={setPage} />}

      <EmailDetailModal
        email={selected}
        variant="scheduled"
        onClose={() => setSelected(null)}
        onCancel={handleCancel}
        cancelling={cancellingId === selected?.id}
      />
    </div>
  );
}
