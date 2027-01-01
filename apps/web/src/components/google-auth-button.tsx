"use client";

import { useCallback, useState } from "react";
import { toast } from "sonner";
import { authClient } from "@/lib/auth-client";
import {
  buildGoogleCallbackPath,
  buildGoogleErrorCallbackPath,
} from "@/lib/oauth-query";

export function GoogleAuthButton() {
  const [busy, setBusy] = useState(false);

  const handleGoogleSignIn = useCallback(async () => {
    setBusy(true);
    try {
      const search =
        typeof window === "undefined" ? "" : window.location.search;
      const origin =
        typeof window === "undefined" ? "" : window.location.origin;
      const callbackPath = buildGoogleCallbackPath(search, "/");
      const errorCallbackPath = buildGoogleErrorCallbackPath(search, "/");

      const result = await authClient.signIn.social({
        callbackURL: origin ? `${origin}${callbackPath}` : callbackPath,
        errorCallbackURL: origin
          ? `${origin}${errorCallbackPath}`
          : errorCallbackPath,
        provider: "google",
      });
      if (result?.error) {
        toast.error(
          result.error.message ||
            result.error.statusText ||
            "Could not sign in with Google."
        );
        setBusy(false);
      }
    } catch (caught) {
      toast.error(
        caught instanceof Error
          ? caught.message
          : "Could not sign in with Google."
      );
      setBusy(false);
    }
  }, []);

  return (
    <button
      className="auth-google-btn"
      disabled={busy}
      onClick={handleGoogleSignIn}
      type="button"
    >
      <svg aria-hidden="true" height="17" viewBox="0 0 24 24" width="17">
        <path
          d="M21.8 12.23c0-.78-.07-1.53-.2-2.25H12v4.26h5.5a4.7 4.7 0 0 1-2.04 3.08v2.56h3.3c1.93-1.78 3.04-4.4 3.04-7.65Z"
          fill="#4285F4"
        />
        <path
          d="M12 22c2.76 0 5.07-.91 6.76-2.47l-3.3-2.56c-.91.61-2.08.97-3.46.97-2.66 0-4.91-1.8-5.71-4.21H2.88v2.64A10 10 0 0 0 12 22Z"
          fill="#34A853"
        />
        <path
          d="M6.29 13.73A6.01 6.01 0 0 1 5.97 12c0-.6.11-1.18.32-1.73V7.63H2.88A10 10 0 0 0 2 12c0 1.61.39 3.14 1.08 4.37l3.21-2.64Z"
          fill="#FBBC05"
        />
        <path
          d="M12 6.06c1.5 0 2.85.52 3.91 1.53l2.93-2.93C17.06 2.99 14.76 2 12 2A10 10 0 0 0 2.88 7.63l3.41 2.64C7.09 7.86 9.34 6.06 12 6.06Z"
          fill="#EA4335"
        />
      </svg>
      <span>{busy ? "Redirecting…" : "Continue with Google"}</span>
    </button>
  );
}
