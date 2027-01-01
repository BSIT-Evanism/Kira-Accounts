// biome-ignore-all lint/performance/noJsxPropsBind: existing TanStack field handlers adapt event values to form state.
"use client";

import { useForm } from "@tanstack/react-form";
import { useRouter } from "next/navigation";
import { useCallback, useRef, useState } from "react";
import { toast } from "sonner";
import z from "zod";

import { ErrorBanner, FieldError } from "@/components/error-banner";
import { authClient } from "@/lib/auth-client";
import { hasSignedOAuthQuery } from "@/lib/oauth-query";
import { resolveSafeNextPath } from "@/lib/safe-redirect";

import { EmailVerificationOtp } from "./email-verification-otp";
import { GoogleAuthButton } from "./google-auth-button";

export function SignInForm({
  onSwitchToSignUp,
}: {
  onSwitchToSignUp: () => void;
}) {
  const router = useRouter();
  const [pendingEmail, setPendingEmail] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState("");
  const formRef = useRef<HTMLFormElement>(null);

  const handleBackToSignIn = useCallback(() => {
    setPendingEmail(null);
  }, []);

  const handleDismissError = useCallback(() => {
    setSubmitError("");
  }, []);

  const form = useForm({
    defaultValues: {
      email: "",
      password: "",
    },
    onSubmit: async ({ value }) => {
      setSubmitError("");
      await authClient.signIn.email(
        {
          email: value.email,
          password: value.password,
        },
        {
          onError: (error) => {
            const msg = error.error.message || error.error.statusText || "";
            const { code } = error.error as { code?: string };
            if (
              error.error.status === 403 ||
              code === "EMAIL_NOT_VERIFIED" ||
              msg.toLowerCase().includes("verify")
            ) {
              setPendingEmail(value.email.trim());
              toast.info(
                "Please verify your email. We sent a 6-digit code to your inbox."
              );
              return;
            }
            if (!error.error.status || error.error.status >= 500) {
              setSubmitError(
                "Kira accounts is having trouble right now. Please try again in a moment."
              );
              return;
            }
            const message = msg || "Invalid email or password.";
            toast.error(message);
            setSubmitError(message);
          },
          onSuccess: async (ctx) => {
            const payload = ctx.data as {
              redirect?: boolean;
              url?: string;
            } | null;
            if (payload?.redirect && typeof payload.url === "string") {
              toast.success("Sign in successful");
              window.location.assign(payload.url);
              return;
            }
            if (hasSignedOAuthQuery(window.location.search)) {
              toast.success("Sign in successful");
              const continued = await authClient.oauth2.continue({
                selected: true,
              });
              const nextUrl = (continued.data as { url?: string } | null)?.url;
              if (nextUrl) {
                window.location.assign(nextUrl);
              }
              return;
            }
            const nextParam =
              typeof window === "undefined"
                ? null
                : new URLSearchParams(window.location.search).get("next");
            const destination = resolveSafeNextPath(nextParam, "/");
            toast.success("Sign in successful");
            router.push(destination as "/");
            router.refresh();
          },
        }
      );
    },
    onSubmitInvalid: () => {
      requestAnimationFrame(() => {
        const firstInvalid = formRef.current?.querySelector<HTMLElement>(
          '[aria-invalid="true"]'
        );
        firstInvalid?.focus();
      });
    },
    validators: {
      onSubmit: z.object({
        email: z.email("Invalid email address"),
        password: z.string().min(8, "Password must be at least 8 characters"),
      }),
    },
  });

  const handleSubmit = useCallback(
    (event: React.FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      event.stopPropagation();
      form.handleSubmit();
    },
    [form]
  );

  if (pendingEmail) {
    const nextParam =
      typeof window === "undefined"
        ? null
        : new URLSearchParams(window.location.search).get("next");
    return (
      <EmailVerificationOtp
        email={pendingEmail}
        nextPath={nextParam}
        onBack={handleBackToSignIn}
      />
    );
  }

  return (
    <div className="auth-form">
      <h1>Welcome back</h1>
      <p className="auth-copy">Sign in to your Kira account to continue.</p>

      <GoogleAuthButton />

      <div className="auth-divider">
        <span>or</span>
      </div>

      <form
        className="auth-fields"
        noValidate
        onSubmit={handleSubmit}
        ref={formRef}
      >
        {submitError ? (
          <ErrorBanner
            message={submitError}
            onDismiss={handleDismissError}
            title="Sign in failed"
          />
        ) : null}

        <form.Field name="email">
          {(field) => (
            <div className="auth-field">
              <label htmlFor={field.name}>Email</label>
              <input
                aria-invalid={field.state.meta.errors.length > 0}
                autoComplete="email"
                id={field.name}
                name={field.name}
                onBlur={field.handleBlur}
                onChange={(e) => field.handleChange(e.target.value)}
                type="email"
                value={field.state.value}
              />
              {field.state.meta.errors.map((error) => (
                <FieldError key={error?.message} message={error?.message} />
              ))}
            </div>
          )}
        </form.Field>

        <form.Field name="password">
          {(field) => (
            <div className="auth-field">
              <label htmlFor={field.name}>Password</label>
              <input
                aria-invalid={field.state.meta.errors.length > 0}
                autoComplete="current-password"
                id={field.name}
                name={field.name}
                onBlur={field.handleBlur}
                onChange={(e) => field.handleChange(e.target.value)}
                type="password"
                value={field.state.value}
              />
              {field.state.meta.errors.map((error) => (
                <FieldError key={error?.message} message={error?.message} />
              ))}
            </div>
          )}
        </form.Field>

        <form.Subscribe
          selector={(state) => ({
            canSubmit: state.canSubmit,
            isSubmitting: state.isSubmitting,
          })}
        >
          {({ canSubmit, isSubmitting }) => (
            <button
              className="auth-submit"
              disabled={!canSubmit || isSubmitting}
              type="submit"
            >
              {isSubmitting ? "Signing in…" : "Sign in"}
            </button>
          )}
        </form.Subscribe>
      </form>

      <div className="auth-switch">
        <button
          className="auth-switch-button"
          onClick={onSwitchToSignUp}
          type="button"
        >
          New here? Create an account
        </button>
      </div>
    </div>
  );
}
