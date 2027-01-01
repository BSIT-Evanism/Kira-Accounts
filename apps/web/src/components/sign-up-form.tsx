// biome-ignore-all lint/performance/noJsxPropsBind: existing TanStack field handlers adapt event values to form state.
"use client";

import { useForm } from "@tanstack/react-form";
import { useCallback, useRef, useState } from "react";
import { toast } from "sonner";
import z from "zod";

import { ErrorBanner, FieldError } from "@/components/error-banner";
import { authClient } from "@/lib/auth-client";

import { EmailVerificationOtp } from "./email-verification-otp";
import { GoogleAuthButton } from "./google-auth-button";

export function SignUpForm({
  onSwitchToSignIn,
}: {
  onSwitchToSignIn: () => void;
}) {
  const [pendingEmail, setPendingEmail] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState("");
  const [honeypot, setHoneypot] = useState("");
  const mountedAtRef = useRef(Date.now());
  const formRef = useRef<HTMLFormElement>(null);

  const handleBackToSignUp = useCallback(() => {
    setPendingEmail(null);
  }, []);

  const handleDismissError = useCallback(() => {
    setSubmitError("");
  }, []);

  const handleHoneypotChange = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      setHoneypot(event.target.value);
    },
    []
  );

  const form = useForm({
    defaultValues: {
      email: "",
      name: "",
      password: "",
    },
    onSubmit: async ({ value }) => {
      setSubmitError("");
      await authClient.signUp.email(
        {
          email: value.email,
          name: value.name,
          password: value.password,
        },
        {
          headers: {
            "x-kira-form-ts": String(mountedAtRef.current),
            ...(honeypot ? { "x-kira-hp": honeypot } : {}),
          },
          onError: (error) => {
            if (!error.error.status || error.error.status >= 500) {
              setSubmitError(
                "Kira accounts is having trouble right now. Please try again in a moment."
              );
              return;
            }
            const message =
              error.error.message ||
              error.error.statusText ||
              "Could not create your account.";
            toast.error(message);
            setSubmitError(message);
          },
          onSuccess: () => {
            setPendingEmail(value.email.trim());
            toast.success(
              "Account created! Enter the 6-digit verification code sent to your email."
            );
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
        name: z.string().min(2, "Name must be at least 2 characters"),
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
        onBack={handleBackToSignUp}
      />
    );
  }

  return (
    <div className="auth-form">
      <h1>Create your account</h1>
      <p className="auth-copy">One Kira account for every Kira app.</p>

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
            title="Couldn't create account"
          />
        ) : null}

        <input
          aria-hidden="true"
          autoComplete="off"
          className="auth-hp-field"
          name="website"
          onChange={handleHoneypotChange}
          tabIndex={-1}
          type="text"
          value={honeypot}
        />

        <form.Field name="name">
          {(field) => (
            <div className="auth-field">
              <label htmlFor={field.name}>Name</label>
              <input
                aria-invalid={field.state.meta.errors.length > 0}
                autoComplete="name"
                id={field.name}
                name={field.name}
                onBlur={field.handleBlur}
                onChange={(e) => field.handleChange(e.target.value)}
                value={field.state.value}
              />
              {field.state.meta.errors.map((error) => (
                <FieldError key={error?.message} message={error?.message} />
              ))}
            </div>
          )}
        </form.Field>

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
                autoComplete="new-password"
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
              {isSubmitting ? "Creating account…" : "Create account"}
            </button>
          )}
        </form.Subscribe>
      </form>

      <div className="auth-switch">
        <button
          className="auth-switch-button"
          onClick={onSwitchToSignIn}
          type="button"
        >
          Already have an account? Sign in
        </button>
      </div>
    </div>
  );
}
