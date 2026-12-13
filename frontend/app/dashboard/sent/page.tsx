"use client";

import { EmailDetailModal } from "@/components/email-detail";
import { EmailListRow } from "@/components/email-list-row";
import { ListToolbar } from "@/components/list-toolbar";
import { EmptyState, Pagination } from "@/components/ui";
import { useEmailList } from "@/lib/use-email-list";
import type { EmailRow } from "@/lib/types";
import { PenSquare, Send } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

export default function SentPage() {
  const { query, setQuery, page, setPage, data, loading, refreshing, error, refresh } =
    useEmailList("sent");
  const [selected, setSelected] = useState<EmailRow | null>(null);

  return (
    <div>
      <h1 className="mb-3 text-lg font-semibold text-gray-900 sm:hidden">Sent</h1>

      <ListToolbar
        query={query}
        onQueryChange={setQuery}
        placeholder="Search sent emails…"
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
                variant="sent"
                onOpen={setSelected}
              />
            ))}
          </div>
        ) : (
          <EmptyState
            icon={Send}
            title={query ? "No matching sent emails" : "No sent emails yet"}
            description={
              query
                ? "Try another phrase — full-text search covers recipients, subjects and bodies."
                : "Emails delivered through Ethereal will appear here with a preview link."
            }
            action={
              <Link href="/dashboard" className="btn-outline">
                <PenSquare className="h-4 w-4" />
                Schedule an email
              </Link>
            }
          />
        )}
      </div>

      {data && <Pagination page={page} pages={data.pages} total={data.total} onPageChange={setPage} />}

      <EmailDetailModal
        email={selected}
        variant="sent"
        onClose={() => setSelected(null)}
      />
    </div>
  );
}
