"use client";
import {
  createContext,
  useContext,
  useEffect,
  useState,
  useCallback,
  useRef,
} from "react";
import { api, ApiError } from "../api";
import type { Book } from "../types";
export interface User {
  id: string;
  name: string;
  email: string;
  role: string;
  preferredLocale: string;
  theme: string;
  image?: string | null;
  readingGoal?: number;
}
export interface Me {
  user: User;
  statistics: { completed: number; reading: number; favorites: number };
  history: {
    id: string;
    bookId: string;
    book: Book;
    progressPercent: number;
    lastReadAt: string;
  }[];
}
const SessionContext = createContext<{
  me: Me | null;
  loading: boolean;
  error: ApiError | null;
  favorites: Set<string>;
  refresh: () => Promise<boolean>;
}>({
  me: null,
  loading: true,
  error: null,
  favorites: new Set(),
  refresh: async () => false,
});
export function SessionProvider({ children }: { children: React.ReactNode }) {
  const [me, setMe] = useState<Me | null>(null),
    [loading, setLoading] = useState(true),
    [error, setError] = useState<ApiError | null>(null),
    [favorites, setFavorites] = useState(new Set<string>());
  const mounted = useRef(false);
  const requestVersion = useRef(0);
  const latestRefresh = useRef<Promise<boolean> | null>(null);
  const refresh = useCallback((): Promise<boolean> => {
    const version = ++requestVersion.current;
    const request = (async () => {
      try {
        const result = await api<Me>("/api/me");
        const fav = await api<{ bookId: string }[]>("/api/favorites");
        if (!mounted.current) return false;
        if (version !== requestVersion.current)
          return latestRefresh.current ?? false;
        setMe(result.data);
        setFavorites(new Set(fav.data.map((entry) => entry.bookId)));
        setError(null);
        return true;
      } catch (failure) {
        if (!mounted.current) return false;
        if (version !== requestVersion.current)
          return latestRefresh.current ?? false;
        const apiFailure =
          failure instanceof ApiError
            ? failure
            : new ApiError(0, "NETWORK_ERROR", "Request failed");
        if (apiFailure.status === 401) {
          setMe(null);
          setFavorites(new Set());
          setError(null);
          return false;
        }
        // A transient failure must not turn a signed-in reader into a guest.
        setError(apiFailure);
        return false;
      } finally {
        if (mounted.current && version === requestVersion.current)
          setLoading(false);
      }
    })();
    latestRefresh.current = request;
    return request;
  }, []);
  useEffect(() => {
    mounted.current = true;
    void refresh();
    return () => {
      mounted.current = false;
    };
  }, [refresh]);
  return (
    <SessionContext.Provider value={{ me, loading, error, favorites, refresh }}>
      {children}
    </SessionContext.Provider>
  );
}
export const useSession = () => useContext(SessionContext);
