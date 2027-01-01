"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { SignInForm } from "@/components/sign-in-form";
import { SignUpForm } from "@/components/sign-up-form";
import {
  formatAuthError,
  resolveInitialAuthMode,
  stripAuthErrorParam,
} from "@/lib/oauth-query";

export function LoginForms({
  initialMode = "signin",
}: {
  initialMode?: "signin" | "signup";
}) {
  const [showSignIn, setShowSignIn] = useState(initialMode === "signin");

  useEffect(() => {
    const { search } = window.location;
    setShowSignIn(resolveInitialAuthMode(search) === "signin");

    const params = new URLSearchParams(search);
    const authError = params.get("error");
    if (authError) {
      toast.error(formatAuthError(authError));
      const nextSearch = stripAuthErrorParam(search);
      const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ""}`;
      window.history.replaceState({}, "", nextUrl);
    }
  }, []);

  const switchToSignIn = useCallback(() => setShowSignIn(true), []);
  const switchToSignUp = useCallback(() => setShowSignIn(false), []);

  return (
    <main className="auth-page">
      <div className="auth-card">
        {showSignIn ? (
          <SignInForm onSwitchToSignUp={switchToSignUp} />
        ) : (
          <SignUpForm onSwitchToSignIn={switchToSignIn} />
        )}
      </div>
    </main>
  );
}
