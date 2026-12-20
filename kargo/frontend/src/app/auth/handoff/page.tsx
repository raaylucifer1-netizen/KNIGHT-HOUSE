"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

export default function AuthHandoffPage() {
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const hash = window.location.hash.startsWith("#")
          ? window.location.hash.slice(1)
          : window.location.hash;
        const params = new URLSearchParams(hash);
        const access_token = params.get("access_token");
        const refresh_token = params.get("refresh_token");
        const next = params.get("next") || "/";

        if (!access_token || !refresh_token) {
          window.location.replace("/login");
          return;
        }

        const supabase = createClient();
        const { error: sessionErr } = await supabase.auth.setSession({
          access_token,
          refresh_token,
        });

        if (sessionErr) {
          if (!cancelled) setError(sessionErr.message);
          return;
        }

        // Clear hash from history and navigate to the role home
        window.location.replace(next.startsWith("/") ? next : "/");
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Session handoff failed");
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#09090b] text-zinc-200 p-6">
      <div className="max-w-sm w-full border border-zinc-800 bg-zinc-950 rounded-xl p-6 text-center space-y-3">
        {error ? (
          <>
            <p className="text-sm font-medium text-red-400">Sign-in handoff failed</p>
            <p className="text-xs text-zinc-400">{error}</p>
            <a
              href="/login"
              className="inline-block mt-2 px-4 py-2 text-xs font-medium rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-100"
            >
              Return to Login
            </a>
          </>
        ) : (
          <>
            <div className="w-5 h-5 mx-auto border-2 border-emerald-500 border-t-transparent rounded-full animate-spin" />
            <p className="text-sm font-medium text-zinc-100">Connecting your workspace...</p>
            <p className="text-xs text-zinc-500">Completing secure session handoff</p>
          </>
        )}
      </div>
    </div>
  );
}
