"use client";
import { useCallback, useEffect, useState } from "react";
import { api, ApiError } from "./api";
import type { ApiResult } from "./types";
export function useResource<T>(path: string | null) {
  const [state, setState] = useState<{
    path: string;
    version: number;
    result: ApiResult<T> | null;
    error: ApiError | null;
  } | null>(null);
  const [version, setVersion] = useState(0);
  const refresh = useCallback(() => setVersion((v) => v + 1), []);
  useEffect(() => {
    if (!path) return;
    let active = true;
    api<T>(path)
      .then((v) => {
        if (active) {
          setState({ path, version, result: v, error: null });
        }
      })
      .catch((e) => {
        if (active)
          setState({
            path,
            version,
            result: null,
            error:
              e instanceof ApiError
                ? e
                : new ApiError(0, "NETWORK_ERROR", "Request failed"),
          });
      });
    return () => {
      active = false;
    };
  }, [path, version]);
  const current =
    state?.path === path && state.version === version ? state : null;
  return {
    data: current?.result?.data,
    pagination: current?.result?.pagination,
    error: current?.error ?? null,
    loading: Boolean(path && !current),
    refresh,
  };
}
