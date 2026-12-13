"use client";

import clsx from "clsx";
import { RefreshCw, Search, SearchCheck } from "lucide-react";

export function ListToolbar({
  query,
  onQueryChange,
  placeholder,
  onRefresh,
  refreshing,
  source,
}: {
  query: string;
  onQueryChange: (value: string) => void;
  placeholder: string;
  onRefresh: () => void;
  refreshing: boolean;
  source?: "postgres" | "elasticsearch";
}) {
  return (
    <div className="flex items-center gap-2">
      <div className="relative w-full max-w-2xl">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
        <input
          type="search"
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
          placeholder={placeholder}
          className="h-11 w-full rounded-full border border-transparent bg-[#f3f4f6] pl-10 pr-4 text-[13px] text-gray-900 outline-none transition placeholder:text-gray-400 focus:border-brand-200 focus:bg-white focus:ring-2 focus:ring-brand-500/10"
        />
      </div>

      {query.trim().length > 0 && source && (
        <span
          className={clsx(
            "hidden items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-semibold sm:inline-flex",
            source === "elasticsearch"
              ? "bg-sky-50 text-sky-600"
              : "bg-gray-100 text-gray-500",
          )}
          title={
            source === "elasticsearch"
              ? "Results provided by Elasticsearch"
              : "Elasticsearch unavailable — results from PostgreSQL"
          }
        >
          <SearchCheck className="h-3 w-3" />
          {source === "elasticsearch" ? "Elasticsearch" : "Postgres"}
        </span>
      )}

      <button
        type="button"
        onClick={onRefresh}
        disabled={refreshing}
        className="icon-btn ml-auto shrink-0"
        title="Refresh"
        aria-label="Refresh"
      >
        <RefreshCw className={clsx("h-4 w-4", refreshing && "animate-spin")} />
      </button>
    </div>
  );
}
