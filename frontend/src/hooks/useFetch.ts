"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiClientError } from "@/lib/api/client";

interface FetchState<T> {
  data: T | null;
  isLoading: boolean;
  error: string | null;
  reload: () => void;
}

/** Standard loading/error/data pattern used by every data-dependent screen (docs/13 §3, §40-42). */
export function useFetch<T>(fetcher: () => Promise<{ data: T }>, deps: unknown[] = []): FetchState<T> {
  const [data, setData] = useState<T | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;

  const hasData = useRef(false);

  useEffect(() => {
    let cancelled = false;
    // Background refreshes (e.g. realtime-triggered reloads) keep showing the current data
    // instead of flashing a skeleton; only the first load shows the loading state.
    if (!hasData.current) setIsLoading(true);
    setError(null);

    fetcherRef
      .current()
      .then((res) => {
        if (!cancelled) {
          hasData.current = true;
          setData(res.data);
        }
      })
      .catch((err) => {
        if (cancelled) return;
        const message = err instanceof ApiClientError ? err.message : "The connection may be unavailable.";
        setError(message);
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, reloadKey]);

  const reload = useCallback(() => setReloadKey((k) => k + 1), []);

  return { data, isLoading, error, reload };
}
