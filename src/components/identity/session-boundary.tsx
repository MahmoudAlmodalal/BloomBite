"use client";

import { useEffect } from "react";
import { clearDevice, sessionChannel } from "./api";

export function SessionBoundary() {
  useEffect(() => {
    // A suspended tab can miss storage events. Compare the last session
    // change it saw before restoring its cart or checkout receipt.
    function synchronize() {
      try {
        const current = localStorage.getItem(sessionChannel);
        if (!current || current === sessionStorage.getItem(sessionChannel)) return;
        sessionStorage.setItem(sessionChannel, current);
      } catch {
        return;
      }
      clearDevice();
      document.body.hidden = true;
      window.location.reload();
    }
    function changed(event: StorageEvent) {
      if (event.key === sessionChannel) synchronize();
    }
    function restored(event: PageTransitionEvent) {
      if (event.persisted) window.location.reload();
      else synchronize();
    }
    function hide() {
      document.body.hidden = true;
    }
    window.addEventListener("storage", changed);
    window.addEventListener("pagehide", hide);
    window.addEventListener("pageshow", restored);
    synchronize();
    return () => {
      window.removeEventListener("storage", changed);
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("pageshow", restored);
    };
  }, []);
  return null;
}
