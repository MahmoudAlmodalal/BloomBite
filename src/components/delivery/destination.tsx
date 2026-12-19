"use client";

import { usePathname } from "next/navigation";
import { createContext, Suspense, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { api, replaceSession, RequestError, type Session } from "@/components/identity/api";

export type Point = { latitude: string; longitude: string };
export type Entry = Point & { address: string; instructions: string };
export type Destination = Entry & { confirmation: string };
export type SavedAddress = Entry & { id: number; revision: number; name: string; is_default: boolean };
type Choice = Destination | SavedAddress | null;
type Book = { userId?: number; addresses: SavedAddress[] };

type Selection = Book & {
  selection: Choice;
  select: (destination: Choice) => void;
  refresh: () => Promise<void>;
  forgetAddress: (id: number) => void;
  rejectSession: (root: string) => void;
  loading: boolean;
  error: boolean;
};
const DestinationContext = createContext<Selection | null>(null);

// Only load private details where the customer needs them.
function DestinationLoader({ refresh }: Pick<Selection, "refresh">) {
  const pathname = usePathname();
  useEffect(() => {
    const home = /^\/(?:en(?:\/dark)?|ar\/dark)?$/.test(pathname);
    if (home || /\/(account\/addresses|checkout(?:\/payment-failed)?|restaurants\/[^/]+|search|categories)$/.test(pathname)) {
      void refresh();
    }
  }, [pathname, refresh]);
  return null;
}

async function loadBook(): Promise<Book> {
  let session: Session;
  try {
    session = await api<Session>("auth/session");
  } catch (failure) {
    if (failure instanceof RequestError && [401, 403].includes(failure.status)) return { addresses: [] };
    throw failure;
  }
  if (!session.grants.some(g => g.id === session.grant_id && g.role === "customer")) return { addresses: [] };
  const { addresses } = await api<Book>("account/addresses", undefined, session.id);
  return { userId: session.id, addresses };
}

// Only survives client navigation within this tab. Session changes reload the tree.
export function DestinationProvider({ children }: { children: ReactNode }) {
  const [book, setBook] = useState<Book>({ addresses: [] });
  const [selection, select] = useState<Choice>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const request = useRef(0);
  const removed = useRef(new Set<number>());
  const rejectSession = useCallback((root: string) => {
    // Retire in-flight reads too. Another customer could be using this device.
    request.current++;
    setLoading(true);
    setBook({ addresses: [] });
    select(null);
    replaceSession(root + "/sign-in");
  }, []);
  const refresh = useCallback(async () => {
    const current = ++request.current;
    setLoading(true);
    try {
      const next = await loadBook();
      if (current !== request.current) return;
      // A stale replica must not reselect a deleted ID and retrigger coverage.
      next.addresses = next.addresses.filter(row => !removed.current.has(row.id));
      setBook(next);
      select(previous => {
        if (!next.userId) return previous && "confirmation" in previous ? previous : null;
        return next.addresses.find(row => previous && "id" in previous && row.id === previous.id)
          ?? next.addresses.find(row => row.is_default) ?? null;
      });
      setError(false);
    } catch {
      if (current !== request.current) return;
      setError(true);
      setBook({ addresses: [] });
      select(previous => previous && "confirmation" in previous ? previous : null);
    } finally {
      if (current === request.current) setLoading(false);
    }
  }, []);
  const forgetAddress = useCallback((id: number) => {
    removed.current.add(id);
    select(null);
    setBook({ addresses: [] });
    void refresh();
  }, [refresh]);
  return <DestinationContext.Provider value={{ ...book, selection, select, loading, error, refresh, rejectSession, forgetAddress }}>
    <Suspense><DestinationLoader refresh={refresh} /></Suspense>
    {children}
  </DestinationContext.Provider>;
}

export function useDestination() {
  const context = useContext(DestinationContext);
  if (!context) throw new Error("Missing destination provider");
  return context;
}
