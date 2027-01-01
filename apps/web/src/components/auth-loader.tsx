"use client";

import { Loader2 } from "lucide-react";

export function AuthLoader({ label = "Loading…" }: { label?: string }) {
  return (
    <div
      aria-live="polite"
      className="flex min-h-[180px] flex-col items-center justify-center gap-3 py-8 text-[var(--kira-ink-soft)] text-sm"
      role="status"
    >
      <Loader2 aria-hidden="true" className="animate-spin" size={24} />
      <span>{label}</span>
    </div>
  );
}
