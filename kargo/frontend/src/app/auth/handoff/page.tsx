"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

export default function AuthHandoffPage() {
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const savedTheme = localStorage.getItem("kargo-theme");
    if (savedTheme) document.documentElement.dataset.theme = savedTheme;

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

  if (!error) return <div className="min-h-screen bg-canvas" />;

  return (
    <div className="min-h-screen flex items-center justify-center bg-canvas text-ink p-6">
      <div className="panel max-w-sm w-full p-6 text-center space-y-3">
        <p className="text-sm font-medium text-crit">Sign-in handoff failed</p>
        <p className="text-xs text-muted">{error}</p>
        <a href="/login" className="btn inline-flex">Return to Login</a>
      </div>
    </div>
  );
}
