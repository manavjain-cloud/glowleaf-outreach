"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";

/**
 * Polls one cheap aggregate endpoint while the tab is visible and only re-renders the page when
 * the campaign's event version changes (no per-invitation polling). The endpoint also runs due actions.
 */
export function LiveRefresher({ campaignId, intervalMs = 8000 }: { campaignId: string; intervalMs?: number }) {
  const router = useRouter();
  const version = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      if (stopped) return;
      if (document.visibilityState === "visible") {
        try {
          const res = await fetch(`/api/campaigns/${campaignId}/status`, { cache: "no-store" });
          if (res.ok) {
            const j = (await res.json()) as { version: string | null };
            if (version.current !== undefined && j.version !== version.current) router.refresh();
            version.current = j.version;
          }
        } catch {
          /* transient network issue — try again next tick */
        }
      }
      timer = setTimeout(tick, intervalMs);
    };
    tick();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [campaignId, intervalMs, router]);
  return null;
}
