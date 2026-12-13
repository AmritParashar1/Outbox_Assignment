"use client";

import { apiFetch, ApiError } from "@/lib/api";
import { useDebouncedValue } from "@/lib/hooks";
import type { EmailListResponse } from "@/lib/types";
import { useCallback, useEffect, useState } from "react";

export type EmailView = "scheduled" | "sent";

export function useEmailList(view: EmailView, limit = 10) {
  const [query, setQueryState] = useState("");
  const debouncedQuery = useDebouncedValue(query, 350);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<EmailListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const setQuery = useCallback((value: string) => {
    setQueryState(value);
    setPage(1);
  }, []);

  const load = useCallback(
    async (silent = false) => {
      if (silent) setRefreshing(true);
      else setLoading(true);

      try {
        const params = new URLSearchParams({
          view,
          page: String(page),
          limit: String(limit),
        });
        if (debouncedQuery.trim()) params.set("q", debouncedQuery.trim());

        const response = await apiFetch<EmailListResponse>(`/api/emails?${params.toString()}`);
        setData(response);
        setError(null);
      } catch (caught) {
        setError(caught instanceof ApiError ? caught.message : "Could not load emails.");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [view, page, limit, debouncedQuery],
  );

  useEffect(() => {
    void load();
    const interval = setInterval(() => void load(true), 15_000);
    return () => clearInterval(interval);
  }, [load]);

  return {
    query,
    setQuery,
    page,
    setPage,
    data,
    loading,
    refreshing,
    error,
    refresh: load,
  };
}
