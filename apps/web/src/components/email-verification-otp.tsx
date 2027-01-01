"use client";

import { MailCheck, RefreshCw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { authClient } from "@/lib/auth-client";
import { hasSignedOAuthQuery } from "@/lib/oauth-query";
import { resolveSafeNextPath } from "@/lib/safe-redirect";

function maskEmailAddress(email: string): string {
  const atIndex = email.indexOf("@");
  if (atIndex <= 1) {
    return email;
  }
  const local = email.slice(0, atIndex);
  const domain = email.slice(atIndex + 1);
  const visible = local.slice(0, Math.min(2, local.length));
  return `${visible}${"•".repeat(Math.max(2, local.length - visible.length))}@${domain}`;
}

const NON_DIGITS_RE = /\D/g;

export function EmailVerificationOtp({
  email,
  nextPath,
  onBack,
}: {
  email: string;
  nextPath?: string | null;
  onBack?: () => void;
}) {
  const router = useRouter();
  const [otp, setOtp] = useState("");
  const [verifying, setVerifying] = useState(false);
  const [resending, setResending] = useState(false);
  const [cooldown, setCooldown] = useState(60);

  useEffect(() => {
    if (cooldown <= 0) {
      return;
    }
    const timer = window.setInterval(() => {
      setCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldown]);

  const handleOtpChange = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      const digitsOnly = event.target.value
        .replace(NON_DIGITS_RE, "")
        .slice(0, 6);
      setOtp(digitsOnly);
    },
    []
  );

  const handleVerify = useCallback(
    async (event: React.FormEvent) => {
      event.preventDefault();
      const cleaned = otp.trim();
      if (cleaned.length !== 6) {
        toast.error("Enter the 6-digit verification code.");
        return;
      }

      setVerifying(true);
      try {
        const { data, error } = await authClient.emailOtp.verifyEmail({
          email,
          otp: cleaned,
        });
        if (error) {
          toast.error(
            error.message || error.statusText || "Invalid or expired code."
          );
          return;
        }
        const payload = data as { redirect?: boolean; url?: string } | null;
        if (payload?.redirect && typeof payload.url === "string") {
          toast.success("Email verified! Continuing sign-in…");
          window.location.assign(payload.url);
          return;
        }
        if (hasSignedOAuthQuery(window.location.search)) {
          toast.success("Email verified! Continuing sign-in…");
          const continued = await authClient.oauth2.continue({ created: true });
          const nextUrl = (continued.data as { url?: string } | null)?.url;
          if (nextUrl) {
            window.location.assign(nextUrl);
          }
          return;
        }
        const destination = resolveSafeNextPath(nextPath ?? null, "/");
        toast.success("Email verified! Welcome to Kira.");
        router.push(destination as "/");
        router.refresh();
      } catch (caught) {
        toast.error(
          caught instanceof Error
            ? caught.message
            : "Could not verify your email."
        );
      } finally {
        setVerifying(false);
      }
    },
    [email, nextPath, otp, router]
  );

  const handleResend = useCallback(async () => {
    if (cooldown > 0 || resending) {
      return;
    }
    setResending(true);
    try {
      const { error } = await authClient.emailOtp.sendVerificationOtp({
        email,
        type: "email-verification",
      });
      if (error) {
        toast.error(
          error.message || error.statusText || "Could not resend code."
        );
        return;
      }
      setCooldown(60);
      toast.success("A new 6-digit code was sent to your email.");
    } catch (caught) {
      toast.error(
        caught instanceof Error ? caught.message : "Could not resend code."
      );
    } finally {
      setResending(false);
    }
  }, [cooldown, email, resending]);

  let resendLabel = "Resend code";
  if (cooldown > 0) {
    resendLabel = `Resend code in ${cooldown}s`;
  } else if (resending) {
    resendLabel = "Sending…";
  }

  return (
    <div className="auth-form">
      <div className="flex justify-center">
        <div className="auth-verify-badge">
          <MailCheck aria-hidden="true" size={16} />
          <span>Email verification</span>
        </div>
      </div>
      <h1>Check your inbox</h1>
      <p className="auth-copy">
        We sent a 6-digit verification code to{" "}
        <strong>{maskEmailAddress(email)}</strong>. Enter it below to unlock
        your Kira account.
      </p>

      <form className="auth-fields" onSubmit={handleVerify}>
        <div className="auth-field">
          <label htmlFor="kira-otp-code">6-digit code</label>
          <input
            autoComplete="one-time-code"
            className="auth-otp-input"
            id="kira-otp-code"
            inputMode="numeric"
            maxLength={6}
            onChange={handleOtpChange}
            pattern="\d{6}"
            placeholder="000000"
            required
            value={otp}
          />
        </div>

        <button
          className="auth-submit"
          disabled={verifying || otp.length !== 6}
          type="submit"
        >
          {verifying ? "Verifying…" : "Verify & continue"}
        </button>
      </form>

      <div className="auth-verify-actions">
        <button
          className="button button-secondary"
          disabled={cooldown > 0 || resending}
          onClick={handleResend}
          type="button"
        >
          <RefreshCw aria-hidden="true" size={14} />
          <span>{resendLabel}</span>
        </button>

        {onBack ? (
          <button className="auth-switch-button" onClick={onBack} type="button">
            Use a different email
          </button>
        ) : null}
      </div>
    </div>
  );
}
