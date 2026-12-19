"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  api,
  RequestError,
  serverCartResetEvent,
  sessionChannel,
  type Session,
} from "@/components/identity/api";
import type { Point } from "@/lib/discovery";
import {
  decodeFavorites,
  favoriteKey,
  favoritesPath,
  type FavoriteEntry,
  type FavoriteTargetType,
} from "@/lib/favorites";

export type FavoriteFailure = {
  action: "save" | "remove";
  targetType: FavoriteTargetType;
  targetId: string;
  code: string;
};

export function useFavorites(point?: Point) {
  const [loading, setLoading] = useState(true);
  const [userId, setUserId] = useState<number | null>(null);
  const [items, setItems] = useState<FavoriteEntry[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busyKeys, setBusyKeys] = useState<Record<string, boolean>>({});
  const [failedWrites, setFailedWrites] = useState<Record<string, FavoriteFailure>>({});
  const generationRef = useRef(0);
  const itemsRef = useRef<FavoriteEntry[]>([]);
  itemsRef.current = items;

  const clearState = useCallback(() => {
    generationRef.current += 1;
    setUserId(null);
    setItems([]);
    setBusyKeys({});
    setFailedWrites({});
    setError(null);
    setLoading(false);
  }, []);

  const load = useCallback(async () => {
    const generation = ++generationRef.current;
    setLoading(true);
    setError(null);
    try {
      const session = await api<Session>("auth/session");
      if (generation !== generationRef.current) return;
      const isCustomer = session.grants.some(
        (grant) => grant.id === session.grant_id && grant.role === "customer",
      );
      if (!isCustomer) {
        setUserId(null);
        setItems([]);
        setFailedWrites({});
        return;
      }
      const path = favoritesPath(point);
      if (!path) {
        setError("invalid_location");
        return;
      }
      const body = await api<unknown>(path, undefined, session.id);
      if (generation !== generationRef.current) return;
      const decoded = decodeFavorites(body);
      if (!decoded) {
        setError("invalid_response");
        return;
      }
      setUserId(session.id);
      setItems(decoded);
      setFailedWrites({});
    } catch (failure) {
      if (generation !== generationRef.current) return;
      if (failure instanceof RequestError && (failure.status === 401 || failure.status === 403)) {
        setUserId(null);
        setItems([]);
        setFailedWrites({});
      } else {
        setError("load_failed");
      }
    } finally {
      if (generation === generationRef.current) setLoading(false);
    }
  }, [point]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const onReset = () => clearState();
    const onStorage = (event: StorageEvent) => {
      if (event.key === sessionChannel) {
        clearState();
        void load();
      }
    };
    window.addEventListener(serverCartResetEvent, onReset);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(serverCartResetEvent, onReset);
      window.removeEventListener("storage", onStorage);
    };
  }, [clearState, load]);

  const savedKeys = useMemo(() => {
    const next = new Set<string>();
    for (const entry of items) {
      next.add(favoriteKey(entry.target_type, entry.target_id));
    }
    return next;
  }, [items]);

  const mutate = useCallback(
    async (
      action: "save" | "remove",
      targetType: FavoriteTargetType,
      targetId: string,
    ): Promise<"ok" | "unauthenticated" | "failed"> => {
      const id = targetId.toLowerCase();
      const key = favoriteKey(targetType, id);
      if (!userId) return "unauthenticated";
      if (busyKeys[key]) return "ok";

      const generation = generationRef.current;
      const snapshot = itemsRef.current;
      setBusyKeys((prev) => ({ ...prev, [key]: true }));
      setFailedWrites((prev) => {
        if (!(key in prev)) return prev;
        const copy = { ...prev };
        delete copy[key];
        return copy;
      });

      // Optimistically reflect the requested state, keeping snapshot for rollback.
      if (action === "remove") {
        setItems((prev) =>
          prev.filter((entry) => favoriteKey(entry.target_type, entry.target_id) !== key),
        );
      } else if (!snapshot.some((entry) => favoriteKey(entry.target_type, entry.target_id) === key)) {
        setItems((prev) => [
          {
            target_type: targetType,
            target_id: id,
            available: false,
            target: null,
            created_at: new Date().toISOString(),
          },
          ...prev,
        ]);
      }

      try {
        const body = await api<unknown>(
          "account/favorites",
          { action, target_type: targetType, target_id: id },
          userId,
        );
        if (generation !== generationRef.current) return "unauthenticated";
        const decoded = decodeFavorites(body);
        if (!decoded) throw new Error("invalid_response");
        setItems(decoded);
        return "ok";
      } catch (failure) {
        if (generation !== generationRef.current) return "unauthenticated";
        if (failure instanceof RequestError && (failure.status === 401 || failure.status === 403)) {
          clearState();
          return "unauthenticated";
        }
        // Restore prior saved state and record recovery action.
        setItems(snapshot);
        setFailedWrites((prev) => ({
          ...prev,
          [key]: {
            action,
            targetType,
            targetId: id,
            code: failure instanceof RequestError ? failure.message : "failed",
          },
        }));
        return "failed";
      } finally {
        if (generation === generationRef.current) {
          setBusyKeys((prev) => {
            const copy = { ...prev };
            delete copy[key];
            return copy;
          });
        }
      }
    },
    [busyKeys, clearState, userId],
  );

  const save = useCallback(
    (targetType: FavoriteTargetType, targetId: string) => mutate("save", targetType, targetId),
    [mutate],
  );

  const remove = useCallback(
    (targetType: FavoriteTargetType, targetId: string) => mutate("remove", targetType, targetId),
    [mutate],
  );

  const toggle = useCallback(
    (targetType: FavoriteTargetType, targetId: string) => {
      const key = favoriteKey(targetType, targetId);
      return mutate(savedKeys.has(key) ? "remove" : "save", targetType, targetId);
    },
    [mutate, savedKeys],
  );

  const clearFailure = useCallback((targetType: FavoriteTargetType, targetId: string) => {
    const key = favoriteKey(targetType, targetId);
    setFailedWrites((prev) => {
      if (!(key in prev)) return prev;
      const copy = { ...prev };
      delete copy[key];
      return copy;
    });
  }, []);

  return {
    loading,
    authenticated: userId !== null,
    userId,
    items,
    savedKeys,
    error,
    busyKeys,
    failedWrites,
    refresh: load,
    save,
    remove,
    toggle,
    clearFailure,
  };
}
